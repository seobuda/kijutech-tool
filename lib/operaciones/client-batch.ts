import 'server-only';

// «Completar fichas desde internet» en bloque (16 dic 2026, docs/DISENO-INVESTIGAR-FICHA.md §Lote), lado de Operaciones.
//   - Un administrador elige en Clientes las fichas (como mucho BATCH_MAX_CLIENTS) y un presupuesto ESTIMADO, y lanza el
//     lote. No es un tope duro: la última investigación puede costar más de lo estimado (el duro es el de IA de la cuenta).
//   - El lote es una cadena de trabajos «ops.fichas_lote» (uno abierto a la vez por cuenta). Cada vuelta: pasa a la ficha
//     las investigaciones terminadas, y si no hay ninguna en marcha y queda presupuesto, lanza la siguiente con el
//     trabajo de siempre («agt.ficha_investigar», de Agentes, encolado por su nombre). Una a una: el coste no se dispara.
//   - Pasar a la ficha = reglas de client-batch-rules.ts (identidad fiable, procedencia comprobada por dato, solo campos
//     descriptivos) + escritura del núcleo fillClientGaps: UNA transacción con el candado del lote (el mismo que toma
//     cancelar), la fila del investigación bloqueada (una sola vez: idempotente), la ficha bloqueada y cada hueco
//     releído bajo el candado. Si algo falla se deshace todo y queda «fallida»; nada a medias figura como aplicado.
//   - Cancelar toma el mismo candado: tras cancelar ya no se escribe en ninguna ficha ni se encola otra investigación.
//   - Sin tablas nuevas: el estado vive en `jobs` (la carga del lote y el resultado de cada investigación, al que se le
//     añade `lote_estado` y `lote_detalle`) y la cancelación en ops_settings.
//   - Abrir Clientes no gasta nada: solo lee `jobs` y la ficha.
import { randomUUID } from 'crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clientLocations, clients as coreClients, jobs, opsSettings } from '@/lib/db/schema';
import { registerJobKind, type JobContext } from '@/lib/core/jobs';
import { checkBudget } from '@/lib/ai/budget';
import { domainOf } from '@/lib/core/client-rules';
import { fillClientGaps, getClientSheet, isGap, type ClientTx, type GapFillResult, type GapProfileKey } from '@/lib/core/clients';
import { reportError } from '@/lib/core/errors';
import { logEvent } from '@/lib/operaciones/events';
import { getServices, listClients } from '@/lib/operaciones/clients';
import { enqueueResearch, latestResearch, RESEARCH_JOB_KIND } from '@/lib/operaciones/client-research';
import {
  assessIdentity,
  AUTO_KEYS,
  BATCH_EST_USD,
  BATCH_MAX_CLIENTS,
  BATCH_MAX_USD,
  BATCH_MIN_USD,
  batchSpend,
  evidencedInput,
  FIELD_LABEL,
  planBatchStep,
  readResearchResult,
  RECENT_RESEARCH_DAYS,
  retryableClients,
  retryBudget,
  type BatchChild,
  type BatchPayload
} from '@/lib/operaciones/client-batch-rules';

export const BATCH_JOB = 'ops.fichas_lote';
const CANCEL_KEY = 'fichas_lote_cancelado';
/** Tope de vueltas de un lote (una cada 20-30 s): un lote nunca se queda dando vueltas para siempre. */
const MAX_STEPS = 3000;

export type ItemState = 'en_espera' | 'en_cola' | 'investigando' | 'aplicada' | 'revisar' | 'sin_cambios' | 'fallida' | 'omitida';
export type BatchItemView = {
  clientId: string;
  name: string;
  state: ItemState;
  /** Por qué se revisa a mano, se omitió o falló (nunca la lista de lo que no se encontró). */
  reason: string | null;
  fields: string[];
  provenance: { field: string; kind: 'web' | 'google'; url: string }[];
  /** Lo que la investigación propuso pero solo se aplica a mano (queda en la ficha). */
  pending: string[];
  doubts: string[];
  costUsd: number | null;
};
export type BatchView = {
  id: string;
  startedAt: string;
  actor: string;
  maxUsd: number;
  spentUsd: number;
  active: boolean;
  cancelled: boolean;
  stopReason: string | null;
  items: BatchItemView[];
  retryable: number;
};
export type BatchCandidate = {
  clientId: string;
  name: string;
  status: string;
  /** Huecos que la investigación puede rellenar (nombres para la pantalla). */
  gaps: string[];
  /** Servicios contratados con la agencia: los dice Operaciones (fuente interna), nunca la web. */
  contracted: string[];
  lastResearch: { days: number; state: string } | null;
  open: boolean;
  recommended: boolean;
};

// --- Candado del lote -----------------------------------------------------------------------------------------------------

type Exec = Pick<ClientTx, 'select' | 'update' | 'insert' | 'execute'>;

/** Candado por cuenta (hasta el final de la transacción): lanzar, cancelar, pasar a la ficha y encolar lo comparten. */
async function batchLock(tx: Exec, tenantId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`fichas_lote:${tenantId}`}))`);
}

async function isCancelled(tenantId: string, loteId: string, exec: Exec = db): Promise<boolean> {
  const [row] = await exec.select({ value: opsSettings.value }).from(opsSettings).where(and(eq(opsSettings.tenantId, tenantId), eq(opsSettings.key, CANCEL_KEY))).limit(1);
  return row?.value === loteId;
}

// --- Lectura ------------------------------------------------------------------------------------------------------------

export type ChildRow = { id: string; clientId: string; status: string; result: Record<string, unknown> | null; lastError: string | null };

async function childRows(tenantId: string, loteId: string): Promise<ChildRow[]> {
  const rows = await db
    .select({ id: jobs.id, scopeId: jobs.scopeId, status: jobs.status, result: jobs.result, lastError: jobs.lastError })
    .from(jobs)
    .where(and(eq(jobs.tenantId, tenantId), eq(jobs.kind, RESEARCH_JOB_KIND), sql`${jobs.payload}->>'lote' = ${loteId}`));
  return rows.map((r) => ({ id: r.id, clientId: r.scopeId ?? '', status: r.status, result: (r.result as Record<string, unknown> | null) ?? null, lastError: r.lastError }));
}

const toChild = (r: ChildRow): BatchChild => ({
  id: r.id,
  clientId: r.clientId,
  status: r.status,
  settled: typeof r.result?.lote_estado === 'string',
  costUsd: typeof r.result?.costUsd === 'number' ? r.result.costUsd : null
});

/** Carga del lote desde jobs.payload, sin fiarse de su forma. */
export function parsePayload(raw: unknown): BatchPayload | null {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (!o || typeof o.loteId !== 'string' || !Array.isArray(o.clientIds)) return null;
  const ids = o.clientIds.filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)).slice(0, BATCH_MAX_CLIENTS);
  const skipped = o.skipped && typeof o.skipped === 'object' ? Object.fromEntries(Object.entries(o.skipped as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
  const max = Number(o.maxUsd);
  return {
    loteId: o.loteId,
    clientIds: ids,
    actor: typeof o.actor === 'string' ? o.actor.slice(0, 120) : '',
    userId: typeof o.userId === 'number' ? o.userId : null,
    maxUsd: Number.isFinite(max) ? Math.min(BATCH_MAX_USD, Math.max(BATCH_MIN_USD, max)) : BATCH_MIN_USD,
    skipped,
    step: Number.isInteger(o.step) ? Number(o.step) : 0,
    startedAt: typeof o.startedAt === 'string' ? o.startedAt : new Date().toISOString()
  };
}

// --- Pasar una investigación terminada a la ficha ----------------------------------------------------------------------

export type Outcome = 'aplicada' | 'revisar' | 'sin_cambios' | 'fallida';

/**
 * Anota el resultado del lote en la investigación UNA sola vez (solo si aún no tenía `lote_estado`): si dos vueltas o un
 * reintento llegan a la vez, la segunda no pisa a la primera. `seen`: además la marca como vista (no queda nada a mano).
 */
async function markChild(exec: Exec, tenantId: string, jobId: string, state: Outcome, detail: Record<string, unknown>, opts: { seen?: boolean } = {}): Promise<boolean> {
  const patch = JSON.stringify({ lote_estado: state, lote_detalle: detail, ...(opts.seen ? { visto: true } : {}) });
  const rows = await exec
    .update(jobs)
    .set({ result: sql`coalesce(${jobs.result}, '{}'::jsonb) || ${patch}::jsonb` })
    .where(and(eq(jobs.id, jobId), eq(jobs.tenantId, tenantId), eq(jobs.kind, RESEARCH_JOB_KIND), sql`(${jobs.result}->>'lote_estado') IS NULL`))
    .returning({ id: jobs.id });
  return rows.length > 0;
}

const today = () => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());

/** Columna de la ficha → clave de la investigación (para la procedencia) y → nombre en pantalla. */
const KEY_OF_COL = new Map<GapProfileKey, string>(AUTO_KEYS.map(([k, col]) => [col, k]));
/** Datos que solo se aplican a mano → su columna en la ficha (para saber si siguen siendo un hueco). */
const REVIEW_COL: Record<string, keyof NonNullable<Awaited<ReturnType<typeof getClientSheet>>>['client']> = {
  propuesta_valor: 'valueProposition',
  tono_marca: 'brandTone',
  objetivos: 'goals',
  notas: 'notes',
  razon_social: 'legalName',
  cif: 'taxId',
  direccion_fiscal: 'fiscalAddress'
};

/** Líneas legibles de lo que de verdad se escribió (pura). */
export function appliedLines(w: GapFillResult): string[] {
  return [
    ...w.profile.map((c) => `Empresa: ${FIELD_LABEL[KEY_OF_COL.get(c) ?? ''] ?? c}`),
    ...w.locations.map((l) => `Locales: ${l}`),
    ...w.assets.map((a) => `Webs y cuentas: ${a}`)
  ].slice(0, 30);
}

/**
 * Una investigación del lote ya terminada → la ficha (solo huecos con evidencia) o «revisar a mano». Las comprobaciones
 * puras se hacen antes; TODO lo que escribe (ficha, memoria y estado de la investigación) va en una transacción con el
 * candado del lote: si el lote se canceló entretanto, no se escribe nada en la ficha.
 */
export async function settleChild(tenantId: string, p: BatchPayload, row: ChildRow): Promise<Outcome> {
  const r = readResearchResult(row.result);
  const error = typeof row.result?.error === 'string' ? (row.result.error as string) : null;
  if (row.status !== 'hecho' || !r || error) {
    await markChild(db, tenantId, row.id, 'fallida', { motivo: error ?? (row.status === 'cancelado' ? 'Se canceló.' : 'La investigación falló (fuera de tiempo o error de la IA).') });
    return 'fallida';
  }
  const dudas = r.dudas.slice(0, 5);
  const sheet = await getClientSheet(tenantId, row.clientId);
  if (!sheet) {
    await markChild(db, tenantId, row.id, 'fallida', { motivo: 'La ficha ya no existe.' });
    return 'fallida';
  }
  const id = assessIdentity(sheet, r);
  const ev = id.ok ? evidencedInput(r, id) : null;

  return db.transaction(async (tx): Promise<Outcome> => {
    await batchLock(tx, tenantId);
    // La investigación, bloqueada y releída: de esta cuenta, de esta ficha y de ESTE lote.
    const [job] = await tx
      .select({ result: jobs.result })
      .from(jobs)
      .where(and(eq(jobs.id, row.id), eq(jobs.tenantId, tenantId), eq(jobs.kind, RESEARCH_JOB_KIND), eq(jobs.scopeId, row.clientId), sql`${jobs.payload}->>'lote' = ${p.loteId}`))
      .for('update');
    const cur = (job?.result ?? {}) as Record<string, unknown>;
    if (!job) return 'fallida';
    // Ya pasada (otra vuelta o un reintento llegó antes): se respeta lo anotado.
    if (typeof cur.lote_estado === 'string') return cur.lote_estado as Outcome;
    if (await isCancelled(tenantId, p.loteId, tx)) {
      await markChild(tx, tenantId, row.id, 'revisar', { motivo: 'El lote se canceló: revísala en la ficha.', dudas });
      return 'revisar';
    }
    if (cur.visto) {
      await markChild(tx, tenantId, row.id, 'sin_cambios', { motivo: 'Ya se aplicó o se descartó a mano.', dudas });
      return 'sin_cambios';
    }
    if (!id.ok || !ev) {
      // Se queda sin marcar como vista: la ficha la enseña con su vista previa para decidir a mano.
      await markChild(tx, tenantId, row.id, 'revisar', { motivo: id.ok ? null : id.motivo, dudas });
      return 'revisar';
    }
    const written = await fillClientGaps(
      tx,
      tenantId,
      row.clientId,
      {
        ...ev.fill,
        memory: (w) => ({
          kind: 'contexto',
          text: `Ficha completada en bloque desde internet el ${today()} (${appliedLines(w).join('; ')}). Fuente: ${id.domain ? `su web ${id.domain}${id.cids.length ? ' y su ficha de Google' : ''}` : 'su ficha de Google'}; identidad comprobada con ${id.via}.`.slice(0, 1000)
        })
      },
      p.userId
    );
    if (!written) {
      await markChild(tx, tenantId, row.id, 'fallida', { motivo: 'La ficha ya no existe.' });
      return 'fallida';
    }
    // Lo que queda para revisar a mano (datos sensibles o sin procedencia que siguen siendo un hueco): la investigación
    // sigue visible en la ficha con su vista previa de siempre. Si no queda nada, se marca como vista.
    // Locales sin sede clara (p. ej. dos sedes con el mismo nombre): no se tocan y quedan para revisar.
    const pending = [...new Set([...ev.review, ...ev.omitted, ...(written.held.length ? ['locales'] : [])])]
      .filter((k) => {
        const col = REVIEW_COL[k] ?? AUTO_KEYS.find(([a]) => a === k)?.[1];
        // Releído bajo el candado: si alguien lo rellenó a la vez, ya no está pendiente.
        return col ? isGap(written.client[col]) : k === 'locales' || k === 'activos';
      })
      .map((k) => FIELD_LABEL[k] ?? k);
    const any = written.profile.length + written.locations.length + written.assets.length > 0;
    const used = new Set<string>([...written.profile.map((c) => KEY_OF_COL.get(c) ?? c), ...(written.locations.length ? ['locales'] : []), ...(written.assets.length ? ['activos'] : [])]);
    const state: Outcome = any ? 'aplicada' : 'sin_cambios';
    await markChild(
      tx,
      tenantId,
      row.id,
      state,
      {
        campos: appliedLines(written),
        procedencia: ev.procedencia.filter((x) => used.has(x.campo)).map((x) => ({ campo: x.campo, tipo: x.fuente.kind, url: x.fuente.url })),
        pendiente: pending.slice(0, 12),
        dudas
      },
      { seen: pending.length === 0 }
    );
    return state;
  });
}

// --- La vuelta del lote --------------------------------------------------------------------------------------------------

export type LaunchResult = { ok: true } | { skip: string } | { cancelled: true };
export type BatchDeps = {
  isCancelled: (loteId: string) => Promise<boolean>;
  children: (loteId: string) => Promise<ChildRow[]>;
  budgetOk: () => Promise<boolean>;
  settle: (p: BatchPayload, row: ChildRow) => Promise<Outcome>;
  launch: (clientId: string, p: BatchPayload) => Promise<LaunchResult>;
  cancelOpen: (loteId: string) => Promise<void>;
  scheduleNext: (p: BatchPayload, delaySeconds: number) => Promise<void>;
};

/**
 * Lanza la investigación de una ficha del lote, salvo que ya tenga una abierta o sin revisar (no se paga dos veces).
 * Encola DENTRO del candado del lote tras comprobar que no se ha cancelado: cancelar después ya la encuentra y la cancela.
 */
export async function launchChild(tenantId: string, clientId: string, p: BatchPayload): Promise<LaunchResult> {
  return db.transaction(async (tx): Promise<LaunchResult> => {
    await batchLock(tx, tenantId);
    if (await isCancelled(tenantId, p.loteId, tx)) return { cancelled: true };
    const [c] = await tx.select({ id: coreClients.id }).from(coreClients).where(and(eq(coreClients.id, clientId), eq(coreClients.tenantId, tenantId))).limit(1);
    if (!c) return { skip: 'La ficha ya no existe.' };
    const last = await latestResearch(tenantId, clientId);
    if (last.status === 'en_curso') return { skip: 'Ya tenía una investigación en marcha.' };
    if (last.status === 'lista') return { skip: 'Tiene una investigación sin revisar en su ficha.' };
    const job = await enqueueResearch(tenantId, clientId, p.actor || 'Lote de fichas', p.loteId, tx);
    return job.created ? { ok: true } : { skip: 'Ya tenía una investigación en marcha.' };
  });
}

/** Cancela lo pendiente del lote (investigaciones sin empezar y la vuelta siguiente). */
async function cancelOpenJobs(exec: Exec, tenantId: string, loteId: string): Promise<void> {
  await exec
    .update(jobs)
    .set({ status: 'cancelado', finishedAt: new Date() })
    .where(
      and(
        eq(jobs.tenantId, tenantId),
        eq(jobs.status, 'pendiente'),
        sql`((${jobs.kind} = ${RESEARCH_JOB_KIND} AND ${jobs.payload}->>'lote' = ${loteId}) OR (${jobs.kind} = ${BATCH_JOB} AND ${jobs.payload}->>'loteId' = ${loteId}))`
      )
    );
}

/** Dependencias reales de una vuelta (base de datos). Exportadas para las pruebas de extremo a extremo con base ficticia. */
export function batchDepsFor(tenantId: string): BatchDeps {
  return {
    isCancelled: (loteId) => isCancelled(tenantId, loteId),
    children: (loteId) => childRows(tenantId, loteId),
    budgetOk: async () => (await checkBudget(tenantId)).ok,
    // Una ficha que falla al guardarse no para el lote: la transacción se deshizo entera, queda «fallida» (se puede
    // reintentar) y el error, en el registro.
    settle: async (p, row) => {
      try {
        return await settleChild(tenantId, p, row);
      } catch (e) {
        reportError({ error: e, message: 'No se pudo pasar a la ficha una investigación del lote', source: 'operaciones', area: 'lote de fichas', tenantId, severity: 'aviso', context: { jobId: row.id } });
        await markChild(db, tenantId, row.id, 'fallida', { motivo: 'No se pudo guardar en la ficha: no se cambió nada.' }).catch(() => undefined);
        return 'fallida';
      }
    },
    launch: (clientId, p) => launchChild(tenantId, clientId, p),
    cancelOpen: (loteId) => db.transaction(async (tx) => {
      await batchLock(tx, tenantId);
      await cancelOpenJobs(tx, tenantId, loteId);
    }),
    scheduleNext: async (p, delay) => {
      await db.insert(jobs).values({
        tenantId,
        kind: BATCH_JOB,
        payload: p,
        scopeType: 'cuenta',
        priority: 6,
        runAt: new Date(Date.now() + delay * 1000),
        dedupeKey: `${BATCH_JOB}:${p.loteId}:${p.step}`,
        maxAttempts: 2,
        timeoutS: 300
      }).onConflictDoNothing();
    }
  };
}

/** Una vuelta del lote. Devuelve un resumen pequeño (va a jobs.result). */
export async function runBatchStep(raw: unknown, deps: BatchDeps): Promise<Record<string, unknown>> {
  const p = parsePayload(raw);
  if (!p) return { error: 'Lote no válido.' };
  const cancelled = await deps.isCancelled(p.loteId);
  const rows = await deps.children(p.loteId);
  const budgetOk = cancelled ? true : await deps.budgetOk();
  const plan = planBatchStep(p, rows.map(toChild), { cancelled, budgetOk });
  const settled: Record<string, Outcome> = {};
  for (const c of plan.settle) {
    const row = rows.find((r) => r.id === c.id)!;
    settled[c.clientId] = await deps.settle(p, row);
  }
  if (cancelled) await deps.cancelOpen(p.loteId);
  const next: BatchPayload = { ...p, step: p.step + 1 };
  let delay = 20;
  if (plan.launch) {
    const r = await deps.launch(plan.launch, p);
    if ('skip' in r) {
      next.skipped = { ...p.skipped, [plan.launch]: r.skip };
      delay = 1;
    } else if ('cancelled' in r) {
      // Se canceló mientras tanto: no se encoló nada; la vuelta siguiente lo ve y termina.
      delay = 1;
    } else delay = 30;
  }
  const summary = { lote: p.loteId, paso: p.step, gastoUsd: Number(plan.spentUsd.toFixed(4)), pasadas: settled, lanzada: plan.launch };
  if ((plan.finished && !plan.launch) || p.step >= MAX_STEPS) {
    return { ...summary, terminado: true, motivo: plan.stopReason ?? (p.step >= MAX_STEPS ? 'El lote llevaba demasiado tiempo: se paró.' : null) };
  }
  await deps.scheduleNext(next, delay);
  return summary;
}

let registered = false;
export function registerClientBatch(): void {
  if (registered) return;
  registered = true;
  registerJobKind({
    kind: BATCH_JOB,
    timeoutS: 300,
    maxConcurrent: 1,
    maxAttempts: 2,
    run: async (ctx: JobContext, payload) => {
      try {
        return await runBatchStep(payload, batchDepsFor(ctx.tenantId));
      } catch (e) {
        reportError({ error: e, message: 'Una vuelta del lote de fichas falló', source: 'operaciones', area: 'lote de fichas', tenantId: ctx.tenantId, severity: 'aviso' });
        throw e;
      }
    }
  });
}

// --- Lanzar, cancelar y reintentar (administración) ------------------------------------------------------------------------

export type Actor = { id: number; name: string };

export async function startBatch(tenantId: string, actor: Actor, clientIds: string[], maxUsd: number): Promise<{ ok: true; loteId: string; count: number } | { ok: false; error: string }> {
  const ids = [...new Set(clientIds)].slice(0, BATCH_MAX_CLIENTS + 1);
  if (!ids.length) return { ok: false, error: 'Elige al menos una ficha.' };
  if (ids.length > BATCH_MAX_CLIENTS) return { ok: false, error: `Como mucho ${BATCH_MAX_CLIENTS} fichas por lote.` };
  if (!Number.isFinite(maxUsd) || maxUsd < BATCH_MIN_USD || maxUsd > BATCH_MAX_USD) return { ok: false, error: `El presupuesto estimado va de ${BATCH_MIN_USD} a ${BATCH_MAX_USD} $.` };
  // Aislamiento: solo fichas de esta cuenta que no estén de baja.
  const valid = await db
    .select({ id: coreClients.id })
    .from(coreClients)
    .where(and(eq(coreClients.tenantId, tenantId), inArray(coreClients.id, ids), sql`${coreClients.status} <> 'baja'`));
  if (valid.length !== ids.length) return { ok: false, error: 'Alguna ficha no existe o está de baja.' };
  const budget = await checkBudget(tenantId);
  if (!budget.ok) return { ok: false, error: budget.reason };
  const loteId = randomUUID();
  const payload: BatchPayload = { loteId, clientIds: ids, actor: actor.name.slice(0, 120), userId: actor.id, maxUsd, skipped: {}, step: 0, startedAt: new Date().toISOString() };
  const created = await db.transaction(async (tx) => {
    // Un lote a la vez por cuenta, también si dos administradores pulsan a la vez.
    await batchLock(tx, tenantId);
    const [open] = await tx
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.tenantId, tenantId), eq(jobs.kind, BATCH_JOB), inArray(jobs.status, ['pendiente', 'en_curso'])))
      .limit(1);
    if (open) return false;
    await tx.insert(jobs).values({ tenantId, kind: BATCH_JOB, payload, scopeType: 'cuenta', priority: 6, dedupeKey: `${BATCH_JOB}:${loteId}:0`, maxAttempts: 2, timeoutS: 300 });
    return true;
  });
  if (!created) return { ok: false, error: 'Ya hay un lote en marcha: espera a que termine o cancélalo.' };
  await logEvent(tenantId, { actor: { clickupUserId: null, name: actor.name }, type: 'ficha_cliente', payload: { via: 'lote', fichas: ids.length, presupuestoUsd: maxUsd } });
  return { ok: true, loteId, count: ids.length };
}

async function latestBatchJobs(tenantId: string): Promise<{ payload: BatchPayload; open: boolean; finalReason: string | null } | null> {
  const [last] = await db.select({ payload: jobs.payload }).from(jobs).where(and(eq(jobs.tenantId, tenantId), eq(jobs.kind, BATCH_JOB))).orderBy(desc(jobs.createdAt)).limit(1);
  const first = parsePayload(last?.payload);
  if (!first) return null;
  const all = await db
    .select({ status: jobs.status, payload: jobs.payload, result: jobs.result, lastError: jobs.lastError })
    .from(jobs)
    .where(and(eq(jobs.tenantId, tenantId), eq(jobs.kind, BATCH_JOB), sql`${jobs.payload}->>'loteId' = ${first.loteId}`));
  const payloads = all.map((j) => parsePayload(j.payload)).filter((x): x is BatchPayload => Boolean(x));
  const newest = payloads.sort((a, b) => b.step - a.step)[0] ?? first;
  const open = all.some((j) => j.status === 'pendiente' || j.status === 'en_curso');
  const done = all.find((j) => (j.result as Record<string, unknown> | null)?.terminado === true);
  const failed = !open && !done ? all.find((j) => j.status === 'fallido') : undefined;
  const reason = done ? ((done.result as Record<string, unknown>).motivo as string | null) ?? null : failed ? 'El lote se paró por un error: reintenta las que faltan.' : null;
  return { payload: newest, open, finalReason: reason };
}

/**
 * Cancela el lote abierto. Con el candado del lote: marca la cancelación y cancela lo pendiente en la misma transacción,
 * así ninguna vuelta puede escribir en una ficha ni encolar otra investigación después.
 */
export async function cancelBatch(tenantId: string, actorName: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const b = await latestBatchJobs(tenantId);
  if (!b?.open) return { ok: false, error: 'No hay ningún lote en marcha.' };
  await db.transaction(async (tx) => {
    await batchLock(tx, tenantId);
    await tx
      .insert(opsSettings)
      .values({ tenantId, key: CANCEL_KEY, value: b.payload.loteId })
      .onConflictDoUpdate({ target: [opsSettings.tenantId, opsSettings.key], set: { value: b.payload.loteId, updatedAt: new Date() } });
    await cancelOpenJobs(tx, tenantId, b.payload.loteId);
  });
  await logEvent(tenantId, { actor: { clickupUserId: null, name: actorName }, type: 'ficha_cliente', payload: { via: 'lote', cancelado: true } });
  return { ok: true };
}

function itemFromChild(row: ChildRow | undefined, open: boolean, skipped: string | undefined): Pick<BatchItemView, 'state' | 'reason' | 'fields' | 'provenance' | 'pending' | 'doubts' | 'costUsd'> {
  const empty = { fields: [], provenance: [], pending: [], doubts: [], costUsd: null };
  if (!row) return skipped ? { ...empty, state: 'omitida', reason: skipped } : { ...empty, state: 'en_espera', reason: null };
  const res = row.result ?? {};
  const cost = typeof res.costUsd === 'number' ? res.costUsd : null;
  if (row.status === 'pendiente') return { ...empty, state: 'en_cola', reason: null };
  if (row.status === 'en_curso') return { ...empty, state: 'investigando', reason: null };
  const d = (res.lote_detalle && typeof res.lote_detalle === 'object' ? res.lote_detalle : {}) as Record<string, unknown>;
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const provenance = (Array.isArray(d.procedencia) ? d.procedencia : []).flatMap((x) => {
    const o = x as Record<string, unknown>;
    return typeof o?.campo === 'string' && typeof o.url === 'string' && (o.tipo === 'web' || o.tipo === 'google') ? [{ field: FIELD_LABEL[o.campo] ?? o.campo, kind: o.tipo as 'web' | 'google', url: o.url }] : [];
  });
  const state = res.lote_estado;
  if (state === 'aplicada' || state === 'revisar' || state === 'sin_cambios' || state === 'fallida')
    return { state, reason: typeof d.motivo === 'string' ? d.motivo : null, fields: strs(d.campos), provenance, pending: strs(d.pendiente), doubts: strs(d.dudas), costUsd: cost };
  // Terminada pero el lote ya no la va a pasar (cancelado o parado): queda para revisar en la ficha.
  if (!open && row.status === 'hecho') return { ...empty, state: 'revisar', reason: 'Sin pasar a la ficha: revísala allí.', costUsd: cost };
  if (!open) return { ...empty, state: 'fallida', reason: row.lastError ? 'La investigación falló.' : null, costUsd: cost };
  return { ...empty, state: 'investigando', reason: null, costUsd: cost };
}

/** El último lote con el estado de cada ficha (solo lee la base: abrir la pantalla no gasta). */
export async function getBatchView(tenantId: string): Promise<BatchView | null> {
  const b = await latestBatchJobs(tenantId);
  if (!b) return null;
  const rows = await childRows(tenantId, b.payload.loteId);
  const names = new Map(
    (await db.select({ id: coreClients.id, name: coreClients.name }).from(coreClients).where(and(eq(coreClients.tenantId, tenantId), inArray(coreClients.id, b.payload.clientIds.length ? b.payload.clientIds : ['00000000-0000-0000-0000-000000000000'])))).map((r) => [r.id, r.name])
  );
  const items: BatchItemView[] = b.payload.clientIds.map((id) => ({ clientId: id, name: names.get(id) ?? 'Ficha borrada', ...itemFromChild(rows.find((r) => r.clientId === id), b.open, b.payload.skipped[id]) }));
  const outcomes = new Map(items.map((i) => [i.clientId, i.state === 'en_cola' || i.state === 'investigando' ? 'en_curso' : i.state]));
  const cancelled = await isCancelled(tenantId, b.payload.loteId);
  return {
    id: b.payload.loteId,
    startedAt: b.payload.startedAt,
    actor: b.payload.actor,
    maxUsd: b.payload.maxUsd,
    spentUsd: Number(batchSpend(rows.map(toChild)).toFixed(2)),
    active: b.open,
    cancelled,
    stopReason: cancelled && !b.open ? 'Lo canceló un administrador.' : b.finalReason,
    items,
    retryable: b.open ? 0 : retryableClients(b.payload, outcomes).filter((id) => names.has(id)).length
  };
}

/**
 * Reintento: un lote nuevo solo con las fichas que fallaron o no llegaron a lanzarse (nunca las ya pasadas a la ficha).
 * `expected`: el número que el administrador confirmó en pantalla; si la lista cambió entretanto, no se lanza.
 */
export async function retryBatch(tenantId: string, actor: Actor, expected: number): Promise<{ ok: true; loteId: string; count: number } | { ok: false; error: string }> {
  const v = await getBatchView(tenantId);
  if (!v) return { ok: false, error: 'No hay ningún lote.' };
  if (v.active) return { ok: false, error: 'El lote sigue en marcha.' };
  const b = await latestBatchJobs(tenantId);
  const outcomes = new Map(v.items.map((i) => [i.clientId, i.state]));
  const ids = b ? retryableClients(b.payload, outcomes).filter((id) => v.items.some((i) => i.clientId === id && i.name !== 'Ficha borrada')) : [];
  if (!ids.length) return { ok: false, error: 'No hay fichas para reintentar.' };
  if (ids.length !== expected) return { ok: false, error: `Ahora hay ${ids.length} ficha${ids.length === 1 ? '' : 's'} para reintentar: vuelve a confirmarlo.` };
  return startBatch(tenantId, actor, ids, retryBudget(ids.length));
}

// --- Candidatas ----------------------------------------------------------------------------------------------------------

const GAPS: [keyof typeof coreClients.$inferSelect, string][] = [
  ['business', 'A qué se dedica'],
  ['offerings', 'Qué vende'],
  ['audience', 'Público'],
  ['area', 'Zona'],
  ['sector', 'Sector'],
  ['summary', 'Resumen']
];

/** Fichas con huecos que el lote puede rellenar solo, con sus servicios contratados (Operaciones) y su última investigación. */
export async function getBatchCandidates(tenantId: string): Promise<BatchCandidate[]> {
  const [cs, assets, locations, ops, services, research] = await Promise.all([
    db.select().from(coreClients).where(eq(coreClients.tenantId, tenantId)),
    db.select({ clientId: clientAssets.clientId, kind: clientAssets.kind, value: clientAssets.value }).from(clientAssets).where(eq(clientAssets.tenantId, tenantId)),
    db.select({ clientId: clientLocations.clientId, address: clientLocations.address }).from(clientLocations).where(eq(clientLocations.tenantId, tenantId)),
    listClients(tenantId),
    getServices(tenantId),
    db
      .select({ scopeId: jobs.scopeId, status: jobs.status, result: jobs.result, createdAt: jobs.createdAt })
      .from(jobs)
      .where(and(eq(jobs.tenantId, tenantId), eq(jobs.kind, RESEARCH_JOB_KIND)))
      .orderBy(desc(jobs.createdAt))
      .limit(1000)
  ]);
  const label = new Map(services.map((s) => [s.key, s.label]));
  const lastBy = new Map<string, (typeof research)[number]>();
  for (const r of research) if (r.scopeId && !lastBy.has(r.scopeId)) lastBy.set(r.scopeId, r);
  const now = Date.now();
  const out: BatchCandidate[] = [];
  for (const c of cs) {
    if (c.status === 'baja') continue;
    const has = (v: unknown) => typeof v === 'string' && v.trim() !== '';
    const gaps = GAPS.filter(([k]) => !has(c[k])).map(([, l]) => l);
    if (!assets.some((a) => a.clientId === c.id && a.kind === 'web' && domainOf(a.value))) gaps.push('Web');
    if (!locations.some((l) => l.clientId === c.id && has(l.address))) gaps.push('Dirección');
    if (!gaps.length) continue;
    const last = lastBy.get(c.id);
    const open = last ? last.status === 'pendiente' || last.status === 'en_curso' : false;
    const days = last ? Math.floor((now - last.createdAt.getTime()) / 86_400_000) : null;
    const lr = (last?.result ?? {}) as Record<string, unknown>;
    const state = !last ? null : open ? 'en curso' : typeof lr.lote_estado === 'string' ? String(lr.lote_estado).replace('_', ' ') : last.status === 'hecho' && !lr.error ? (lr.visto ? 'revisada' : 'sin revisar') : 'fallida';
    const contracted = (ops.find((o) => o.id === c.id)?.services ?? []).map((s) => label.get(s.serviceKey) ?? s.serviceKey);
    const working = c.status === 'activo' || c.status === 'onboarding';
    out.push({
      clientId: c.id,
      name: c.name,
      status: c.status,
      gaps,
      contracted,
      lastResearch: last && days !== null ? { days, state: state ?? '' } : null,
      open,
      recommended: working && !open && state !== 'sin revisar' && (days === null || days > RECENT_RESEARCH_DAYS)
    });
  }
  return out.sort((a, b) => Number(b.recommended) - Number(a.recommended) || b.gaps.length - a.gaps.length || a.name.localeCompare(b.name, 'es'));
}

/** Para la pantalla: el coste prudente de una investigación y los límites del lote. */
export const BATCH_LIMITS = { maxClients: BATCH_MAX_CLIENTS, estUsd: BATCH_EST_USD, minUsd: BATCH_MIN_USD, maxUsd: BATCH_MAX_USD, recentDays: RECENT_RESEARCH_DAYS };
