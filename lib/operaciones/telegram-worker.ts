// Proceso de fondo de Telegram. Lo arranca instrumentation.ts una vez al iniciar el
// servidor de Next, dentro del propio contenedor (sin servicios nuevos):
//   - Escucha: consulta periódica larga (getUpdates) para recibir mensajes en local.
//   - Planificador (cada 30 s): envía avisos pendientes, reintenta fallidos y comprueba qué
//     personas han llegado a su hora de entrada para su resumen diario, vigila ClickUp
//     (tareas creadas o asignadas allí) y envía los recordatorios de encargos sin empezar.
// Solo UN proceso escucha el bot: un candado de PostgreSQL (advisory lock) elige al líder.
// Si Telegram responde 409 (otro oyente con el mismo bot, p. ej. otro entorno), se anota en
// la configuración y Ajustes lo muestra.
import postgres from 'postgres';
import { eq, ne } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsTelegramConfig, type OpsTelegramConfig } from '@/lib/db/schema';
import { tg, TelegramError, type TgUpdate } from '@/lib/operaciones/telegram';
import { decodeBotToken } from '@/lib/operaciones/telegram-config';
import { handleUpdate } from '@/lib/operaciones/telegram-handler';
import { processNotifications, runDailySummaries } from '@/lib/operaciones/notifications';
import { processOutbox } from '@/lib/operaciones/outbox';
import { runDigests } from '@/lib/operaciones/digest';
import { runReminders } from '@/lib/operaciones/reminders';
import { runWatch } from '@/lib/operaciones/watch';
import { runActivityDaily } from '@/lib/operaciones/client-activity';
import { sendStartupNotice, writeHeartbeat } from '@/lib/operaciones/startup';
import { retriageStaleBlockers } from '@/lib/operaciones/blockers';
import { runEmailInterpretations } from '@/lib/operaciones/email-agent';
import { runHealthChecks } from '@/lib/operaciones/health';
import { retryFailedSyncs } from '@/lib/operaciones/sync';
import { runJornada } from '@/lib/operaciones/jornada-worker';
import { runOwnerSla } from '@/lib/operaciones/owner-queue';
import { runReports } from '@/lib/operaciones/reports';
import { runAutopilot } from '@/lib/operaciones/autopilot';
import { runAiWatch } from '@/lib/operaciones/ai-watch';
import { runInfraWatch } from '@/lib/operaciones/infra-watch';
import { runSystemDigest } from '@/lib/operaciones/system-report';
import { runRetentionCleanup } from '@/lib/operaciones/retention';
import { runScheduled } from '@/lib/core/capabilities';
import { runApprovals } from '@/lib/operaciones/approvals';
import { runActionVerify } from '@/lib/operaciones/verify';
import { runKbVideoQueue } from '@/lib/operaciones/kb-videos';

const LOCK_KEY = 74200126; // identifica "oyente de Telegram de Kijutech"
const POLL_TIMEOUT_S = 50;
const SCHEDULER_EVERY_MS = 30_000;

export type WorkerState = {
  started: boolean;
  role: 'starting' | 'leader' | 'standby';
  since: number;
  lockConn?: ReturnType<typeof postgres>;
  webhookCleared: Set<string>;
  startupSent?: boolean;
  /** «Sistema en marcha» ya enviado (por cuenta) e intentos hechos: se reintenta unas pocas vueltas si falla (D13). */
  startupDone?: Set<string>;
  startupTries?: number;
};

const g = globalThis as unknown as { __opsTgWorker?: WorkerState };

export function getWorkerState(): WorkerState | undefined {
  return g.__opsTgWorker;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function startTelegramWorkers() {
  if (g.__opsTgWorker?.started) return; // por si Next ejecutara register() más de una vez
  const state: WorkerState = {
    started: true,
    role: 'starting',
    since: Date.now(),
    webhookCleared: new Set()
  };
  g.__opsTgWorker = state;
  void leaderLoop(state);
  void pollLoop(state);
  void schedulerLoop(state);
  console.log('[telegram] procesos de fondo arrancados');
}

// --- Candado de líder -------------------------------------------------------

async function ensureLeader(state: WorkerState): Promise<boolean> {
  const url = process.env.POSTGRES_URL;
  if (!url) return false;
  try {
    // Conexión propia y permanente: el candado vive mientras viva esta sesión.
    state.lockConn ??= postgres(url, { max: 1, idle_timeout: 0, max_lifetime: null, onnotice: () => undefined });
    const conn = state.lockConn;
    // ¿Sigo teniendo el candado? (si la conexión se renovó, se pierde sin avisar)
    const [held] = await conn`
      select exists(
        select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and objid = ${LOCK_KEY}
      ) as held`;
    if (held.held) {
      setRole(state, 'leader');
      return true;
    }
    const [got] = await conn`select pg_try_advisory_lock(${LOCK_KEY}) as ok`;
    setRole(state, got.ok ? 'leader' : 'standby');
    return Boolean(got.ok);
  } catch (e) {
    console.error('[telegram] candado de líder:', e instanceof Error ? e.message : e);
    // Cerrar la sesión vieja: si siguiera viva, retendría el candado y este proceso quedaría
    // en espera para siempre.
    const old = state.lockConn;
    state.lockConn = undefined;
    if (old) void old.end({ timeout: 0 }).catch(() => undefined);
    setRole(state, 'standby');
    return false;
  }
}

function setRole(state: WorkerState, role: WorkerState['role']) {
  if (state.role !== role) {
    console.log(`[telegram] este proceso pasa a: ${role}`);
    state.role = role;
    state.since = Date.now();
  }
}

async function leaderLoop(state: WorkerState) {
  for (;;) {
    await ensureLeader(state);
    await sleep(15_000);
  }
}

// --- Escucha (long polling) -------------------------------------------------

async function recordError(tenantId: string, message: string | null) {
  await db
    .update(opsTelegramConfig)
    .set(
      message === null
        ? { lastError: null, lastErrorAt: null, lastPollAt: new Date() }
        : { lastError: message, lastErrorAt: new Date() }
    )
    .where(eq(opsTelegramConfig.tenantId, tenantId))
    .catch(() => undefined);
}

async function pollOnce(state: WorkerState, cfg: OpsTelegramConfig, longPoll: boolean): Promise<'ok' | 'wait'> {
  const token = decodeBotToken(cfg);

  // Al empezar a escuchar, se asegura de que no quede un webhook activo (impide getUpdates).
  if (!state.webhookCleared.has(cfg.tenantId)) {
    await tg(token, 'deleteWebhook', { drop_pending_updates: false });
    state.webhookCleared.add(cfg.tenantId);
  }

  const timeout = longPoll ? POLL_TIMEOUT_S : 0;
  const updates = await tg<TgUpdate[]>(
    token,
    'getUpdates',
    {
      offset: cfg.lastUpdateId + 1,
      timeout,
      allowed_updates: ['message', 'callback_query']
    },
    (timeout + 15) * 1000
  );

  let last = cfg.lastUpdateId;
  for (const u of updates) {
    try {
      await handleUpdate(cfg.tenantId, token, u);
    } catch (e) {
      console.error('[telegram] error procesando una actualización:', e instanceof Error ? e.message : e);
    }
    last = Math.max(last, u.update_id);
  }
  await db
    .update(opsTelegramConfig)
    .set({ lastUpdateId: last, lastPollAt: new Date(), lastError: null, lastErrorAt: null })
    .where(eq(opsTelegramConfig.tenantId, cfg.tenantId));
  return 'ok';
}

async function pollLoop(state: WorkerState) {
  for (;;) {
    try {
      if (state.role !== 'leader') {
        await sleep(5_000);
        continue;
      }
      const configs = await db.select().from(opsTelegramConfig).where(eq(opsTelegramConfig.receiveMode, 'polling'));
      if (configs.length === 0) {
        await sleep(10_000);
        continue;
      }
      for (const cfg of configs) {
        try {
          await pollOnce(state, cfg, configs.length === 1);
        } catch (e) {
          const err = e instanceof TelegramError ? e : null;
          if (err?.code === 409) {
            // Otro oyente con el mismo token (u otro proceso) está leyendo las actualizaciones.
            await recordError(
              cfg.tenantId,
              `CONFLICTO: Telegram indica que otro proceso está escuchando este bot (${err.message}). Solo puede haber uno.`
            );
            state.webhookCleared.delete(cfg.tenantId);
            await sleep(30_000);
          } else if (err?.code === 401) {
            await recordError(cfg.tenantId, 'El token del bot no es válido (Telegram respondió 401).');
            await sleep(60_000);
          } else {
            await recordError(cfg.tenantId, e instanceof Error ? e.message : 'Error desconocido al escuchar');
            await sleep(15_000);
          }
        }
      }
    } catch (e) {
      console.error('[telegram] bucle de escucha:', e instanceof Error ? e.message : e);
      await sleep(15_000);
    }
  }
}

// --- Planificador -----------------------------------------------------------

const STARTUP_TRIES = 5;

async function step(name: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error(`[telegram] planificador (${name}):`, e instanceof Error ? e.message : e);
  }
}

async function schedulerLoop(state: WorkerState) {
  for (;;) {
    await sleep(SCHEDULER_EVERY_MS);
    if (state.role !== 'leader') continue;
    try {
      // El entorno de pruebas (modo «simulado») no entra en el planificador: lo mueve solo quien ejecuta las pruebas.
      const configs = await db.select().from(opsTelegramConfig).where(ne(opsTelegramConfig.receiveMode, 'simulado'));
      // «Sistema en marcha»: hasta STARTUP_TRIES vueltas por si el primer intento falla (p. ej. la base de datos aún
      // arrancando). Después, solo el latido: nunca se repite cada 30 s.
      state.startupDone ??= new Set();
      const tries = (state.startupTries = (state.startupTries ?? 0) + 1);
      const sendStartup = !state.startupSent && tries <= STARTUP_TRIES;
      if (tries >= STARTUP_TRIES) state.startupSent = true;
      for (const cfg of configs) {
        const t = cfg.tenantId;
        // Cada paso va aislado: si uno falla (p. ej. ClickUp caído), los demás siguen funcionando.
        // Una vez por arranque: «Sistema en marcha»; en cada vuelta, el latido que mide las paradas.
        await step('arranque/latido', async () => {
          if (sendStartup && !state.startupDone!.has(t)) {
            await sendStartupNotice(t);
            state.startupDone!.add(t);
          } else await writeHeartbeat(t);
        });
        await step('avisos', () => processNotifications(t));
        await step('resúmenes diarios', () => runDailySummaries(t));
        await step('jornada', () => runJornada(t)); // buenos días, reintentos, pausas, fin de horario y cierre automático
        await step('resúmenes de bandeja', () => runDigests(t));
        await step('bandeja de salida', () => processOutbox(t));
        await step('encargos sin enviar', () => retryFailedSyncs(t)); // reintenta solos los «error_sync» (cada 30 min, su primer día)
        await step('vigilancia', () => runWatch(t)); // tareas creadas o asignadas en ClickUp (cada ~2,5 min)
        await step('recordatorios', () => runReminders(t));
        await step('bloqueos pendientes', () => retriageStaleBlockers(t)); // tras un reinicio a mitad del triaje
        await step('correos del agente', () => runEmailInterpretations(t)); // propone respuestas (nunca envía solo)
        await step('salud', () => runHealthChecks(t)); // cada 5 min: colas atascadas y errores (avisa una vez)
        await step('plazos del dueño', () => runOwnerSla(t)); // lo que espera de Enric y pasó su plazo: un recordatorio
        await step('informes', () => runReports(t)); // parte de la mañana, semanal y aviso mensual
        await step('piloto automático', () => runAutopilot(t)); // limpieza semanal y autonomía del agente
        await step('aprobaciones delegadas', () => runApprovals(t)); // agencia, fase 1 (apagado por defecto): asigna, avisa y aplica lo vencido
        await step('verificación de acciones', () => runActionVerify(t)); // agencia, fase 1 (con «confianza»): comprueba lo que hizo un agente
        await step('vigía de IA', () => runAiWatch(t)); // cada 15 min: picos, previsión y umbrales del presupuesto de IA
        await step('servidor y costes', () => runInfraWatch(t)); // cada hora: DigitalOcean (coste del mes y capacidad del servidor)
        await step('parte de sistema', () => runSystemDigest(t)); // una vez al día: el parte del departamento de Sistema (organigrama)
        await step('limpieza de registros', () => runRetentionCleanup(t)); // domingo de madrugada: registros antiguos y textos de IA
        await step('vídeos de conocimiento', () => runKbVideoQueue(t)); // solo encola una tanda (cada hora) si «kb_videos» está encendida
        await step('tareas de módulos', () => runScheduled(t)); // las que registran otros módulos en el núcleo (trabajos de subagentes)
        await step('actividad de clientes', () => runActivityDaily(t)); // una vez al día, de madrugada
      }
    } catch (e) {
      console.error('[telegram] planificador:', e instanceof Error ? e.message : e);
    }
  }
}
