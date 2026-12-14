import 'server-only';
import { isSeoCovered } from './seo-covered';

// Arranque de un cliente con progreso visible (puesta en marcha, 14 dic 2026). Al activar la vigilancia, o al pulsar
// «Comprobar todo ahora», se ejecutan YA los procesos GRATUITOS del cliente, uno detrás de otro (las cuotas de Google
// lo agradecen), en segundo plano. Nunca lanza los de IA: esos los pide una persona.
//
// Doble ejecución: el planificador corre en el proceso web líder (runScheduled), pero dueRuns lee las vencidas de golpe
// y otro proceso no vería el candado en memoria de runProcess. Por eso cada fila se RECLAMA en la base antes de ejecutarla (se aplaza su próxima hora con una condición), y
// el planificador, que solo coge las vencidas, ya no la toma. runProcess pone después la hora buena.
//
// El progreso sale de la base (last_run_at frente a la hora de arranque), así que lo ve cualquier proceso y sobrevive a
// recargar la página. Si el proceso web se reinicia a medias, lo que no llegó a correr lo hará el planificador más tarde.
import { and, eq, inArray, lte, or, isNull } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { estProcessRuns } from '@/lib/db/schema';
import { PROCESS, isRunnable, type ProcessKey } from '@/lib/estrategia/rules';
import { getClientSettings, syncRuns } from '@/lib/estrategia/store';
import { loadCtx } from '@/lib/estrategia/processes';
import { runProcess } from '@/lib/estrategia/scheduler';

const CLAIM_MS = 2 * 3600_000;
const G = globalThis as unknown as { __kijuKickoff?: Map<string, { startedAt: string; current: string | null; keys: string[] }> };
const state = () => (G.__kijuKickoff ??= new Map());

export type KickoffStep = { key: string; label: string; state: 'hecho' | 'en_marcha' | 'en_cola' | 'error' | 'aviso' | 'omitido' | 'otro_sitio'; summary: string | null };
export type KickoffView = { startedAt: string | null; running: boolean; steps: KickoffStep[] };

// Fuera del arranque: el guardián avisaría al momento de «sin objetivos» o «sin trabajo planificado» en cada alta (lo
// natural en un cliente que empieza). Su primera vuelta llega a su frecuencia (syncRuns), no en la primera hora.
const SKIP = new Set<string>(['guardian']);
const COOLDOWN_MS = 10 * 60_000;

/** Los procesos que entran en el arranque: encendidos, ya construidos, periódicos y gratuitos. */
export function kickoffKeys(processes: { key: string; on: boolean; every: number }[]): ProcessKey[] {
  return processes
    .filter((p) => p.on && p.every > 0 && !SKIP.has(p.key))
    .map((p) => p.key as ProcessKey)
    .filter((k) => PROCESS[k] && PROCESS[k].cost === 'gratis' && isRunnable(k));
}

/**
 * Empieza el arranque (sin esperar a que acabe). Devuelve la hora de arranque y los procesos que va a ejecutar.
 * Si ya hay uno en marcha para este cliente en este proceso, devuelve ese.
 */
export async function startKickoff(tenantId: string, clientId: string): Promise<{ ok: true; startedAt: string; keys: string[] } | { ok: false; message: string }> {
  const prev = state().get(clientId);
  if (prev && prev.current !== null) return { ok: true, startedAt: prev.startedAt, keys: prev.keys };
  if (prev && Date.now() - Date.parse(prev.startedAt) < COOLDOWN_MS) return { ok: false, message: 'Se acaba de comprobar todo: espera unos minutos antes de repetir.' };
  await syncRuns(tenantId, clientId);
  const ctx = await loadCtx(tenantId, clientId, new Date());
  if (!ctx) return { ok: false, message: 'Este cliente no tiene seguimiento automático: actívalo primero.' };
  const settings = await getClientSettings(tenantId, clientId);
  if (settings?.pausedUntil && settings.pausedUntil >= ctx.today) return { ok: false, message: 'El seguimiento de este cliente está en pausa.' };
  const keys = kickoffKeys(ctx.processes);
  if (!keys.length) return { ok: false, message: 'Su seguimiento no tiene comprobaciones gratuitas encendidas.' };
  const startedAt = new Date();
  const s = { startedAt: startedAt.toISOString(), current: keys[0] as string | null, keys };
  state().set(clientId, s);
  void (async () => {
    try {
      for (const k of keys) {
        s.current = k;
        // Reclamo: solo si nadie la ha ejecutado desde el arranque (si el planificador ya la hizo, no se repite).
        const [row] = await db
          .update(estProcessRuns)
          .set({ nextRunAt: new Date(Date.now() + CLAIM_MS) })
          .where(and(eq(estProcessRuns.tenantId, tenantId), eq(estProcessRuns.clientId, clientId), eq(estProcessRuns.process, k), or(isNull(estProcessRuns.lastRunAt), lte(estProcessRuns.lastRunAt, startedAt))))
          .returning({ id: estProcessRuns.id, clientId: estProcessRuns.clientId, process: estProcessRuns.process, errorCount: estProcessRuns.errorCount });
        if (!row) continue;
        await runProcess(tenantId, row).catch((e) => console.error('[estrategia] arranque:', k, e instanceof Error ? e.message : e));
      }
    } catch (e) {
      console.error('[estrategia] arranque (reclamo):', e instanceof Error ? e.message : e);
    } finally {
      s.current = null;
    }
  })();
  return { ok: true, startedAt: s.startedAt, keys };
}

/** Cómo va el arranque de un cliente (desde la base; el «en marcha» exacto, si este proceso lo lanzó). */
export async function kickoffStatus(tenantId: string, clientId: string, since: string | null): Promise<KickoffView> {
  const mem = state().get(clientId);
  const startedAt = since ?? mem?.startedAt ?? null;
  if (!startedAt) return { startedAt: null, running: false, steps: [] };
  const from = new Date(startedAt);
  if (Number.isNaN(from.getTime())) return { startedAt: null, running: false, steps: [] };
  const keys: string[] = mem && mem.startedAt === startedAt ? mem.keys : await loadCtx(tenantId, clientId, new Date()).then((ctx) => (ctx ? kickoffKeys(ctx.processes) : []));
  if (!keys.length) return { startedAt, running: false, steps: [] };
  const rows = await db
    .select({ process: estProcessRuns.process, lastRunAt: estProcessRuns.lastRunAt, status: estProcessRuns.status, summary: estProcessRuns.summary, lastError: estProcessRuns.lastError })
    .from(estProcessRuns)
    .where(and(eq(estProcessRuns.tenantId, tenantId), eq(estProcessRuns.clientId, clientId), inArray(estProcessRuns.process, keys)));
  const by = new Map(rows.map((r) => [r.process, r]));
  const current = mem && mem.startedAt === startedAt ? mem.current : null;
  const steps: KickoffStep[] = keys.map((k) => {
    const r = by.get(k);
    const done = r?.lastRunAt && r.lastRunAt.getTime() >= from.getTime();
    if (done) {
      // «Omitido» (sin Search Console, sin web…) no es «hecho»: no se ha comprobado nada y se dice por qué (Fable).
      // «Lo vigila el módulo SEO…» no es un hueco: esa comprobación se hace en el proyecto SEO (recorrido del 14 dic).
      const elsewhere = isSeoCovered(r!.status, r!.summary);
      const st = r!.status === 'error' ? 'error' : r!.status === 'aviso' ? 'aviso' : elsewhere ? 'otro_sitio' : r!.status === 'omitido' ? 'omitido' : 'hecho';
      return { key: k, label: PROCESS[k as ProcessKey].label, state: st, summary: (r!.lastError ?? r!.summary ?? '').slice(0, 200) || null };
    }
    const running = current === k;
    return { key: k, label: PROCESS[k as ProcessKey].label, state: running ? 'en_marcha' : 'en_cola', summary: null };
  });
  return { startedAt, running: current != null, steps };
}

