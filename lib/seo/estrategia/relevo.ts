import 'server-only';

// Estrategia SEO · relevo entre trimestres (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §3). Catorce días antes del final se
// propone la siguiente. Si nadie la decide, lo ya aprobado sigue hasta cuatro semanas y no empieza nada nuevo.
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { seoCycleLines, seoCycles, seoCycleSlots, seoStrategyProposals, type SeoCycle } from '@/lib/db/schema';
import { startWaiting } from '@/lib/seo/estrategia/aprobar';
import { syncAlerts, type AlertInput } from '@/lib/seo/estrategia/avisos';
import { closeCycle } from '@/lib/seo/estrategia/cierre';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { proposeStrategy } from '@/lib/seo/estrategia/propuesta';
import { track } from '@/lib/seo/estrategia/seguimiento';
import { addDays, needsMoreTime, relayStep, shortDay, EXTENSION_DAYS } from '@/lib/seo/estrategia/seguimiento-rules';
import { addVersion, currentDoc, docOfCycle } from '@/lib/seo/estrategia/versiones';
import { madridToday } from '@/lib/seo/tareas/tareas';

export type RelayResult = { started: boolean; proposed: boolean; extended: boolean; closed: boolean };

async function activeCycle(tenantId: string, projectId: string): Promise<SeoCycle | null> {
  const [c] = await db.select().from(seoCycles).where(and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), eq(seoCycles.status, 'activo'))).limit(1);
  return c ?? null;
}

/** Alarga una sola vez, bajo candado, lo aprobado que queda por hacer. */
async function extend(c: SeoCycle, now: Date): Promise<boolean> {
  const until = addDays(c.endsOn, EXTENSION_DAYS);
  return db.transaction(async (tx) => {
    const r = await tx.update(seoCycles).set({ extendedUntil: until, updatedAt: now }).where(and(eq(seoCycles.id, c.id), eq(seoCycles.tenantId, c.tenantId), eq(seoCycles.status, 'activo'), isNull(seoCycles.extendedUntil))).returning({ id: seoCycles.id });
    if (!r.length) return false;
    const doc = (await currentDoc(c.tenantId, c.id, tx))?.doc ?? docOfCycle(c, await tx.select().from(seoCycleLines).where(eq(seoCycleLines.cycleId, c.id)));
    await addVersion(tx, { tenantId: c.tenantId, projectId: c.projectId, cycleId: c.id, kind: 'prorroga', doc, summary: `Lo aprobado sigue hasta el ${shortDay(until)}. No empieza nada nuevo.`, reason: 'La estrategia siguiente no se decidió a tiempo.', by: 'Brain' });
    return true;
  });
}

/** Propone la siguiente, prorroga, cierra la que terminó y arranca la que espera. Repetirlo el mismo día no cambia nada. */
export async function relayPass(tenantId: string, projectId: string, now = new Date()): Promise<RelayResult> {
  const out: RelayResult = { started: Boolean(await startWaiting(tenantId, projectId, now)), proposed: false, extended: false, closed: false };
  const today = madridToday(now);
  const c = await activeCycle(tenantId, projectId);
  if (!c) {
    const [open] = await db.select({ id: seoStrategyProposals.id }).from(seoStrategyProposals).where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, projectId), eq(seoStrategyProposals.kind, 'siguiente'), inArray(seoStrategyProposals.status, ['pendiente', 'cambios']))).limit(1);
    await syncAlerts(tenantId, projectId, ['relevo'], open ? [{ kind: 'relevo', key: 'relevo:parada', severity: 'grave', title: 'El trabajo de estrategia está parado', detail: 'La anterior terminó y la siguiente espera tu decisión. Jesús sigue solo con Arreglos.' }] : [], now);
    return out;
  }
  const [next, [left]] = await Promise.all([
    db.select({ status: seoStrategyProposals.status, cycleId: seoStrategyProposals.cycleId }).from(seoStrategyProposals).where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, projectId), eq(seoStrategyProposals.kind, 'siguiente'), sql`${seoStrategyProposals.createdAt} >= ${`${c.startsOn}T00:00:00Z`}::timestamp`, sql`${seoStrategyProposals.cycleId} IS DISTINCT FROM ${c.id}::uuid`)).orderBy(desc(seoStrategyProposals.createdAt)),
    db.select({ n: sql<number>`count(*)::int` }).from(seoCycleSlots).where(and(eq(seoCycleSlots.tenantId, tenantId), eq(seoCycleSlots.cycleId, c.id), inArray(seoCycleSlots.status, ['previsto', 'aprobado', 'encargado'])))
  ]);
  const last = next.find((p) => p.status !== 'caducada')?.status ?? null;
  const step = relayStep({ today, endsOn: c.endsOn, extendedUntil: c.extendedUntil, next: last as Parameters<typeof relayStep>[0]['next'], pendingWork: Number(left?.n ?? 0) });

  if (step.propose) {
    const t = await track(tenantId, projectId, now);
    const carry = (t?.bets ?? []).filter((b) => b.status === 'activa' && needsMoreTime(b.answers, b.trigger)).map((b) => ({ lineId: b.lineId, bet: b.bet }));
    try {
      await proposeStrategy(tenantId, projectId, 'Brain', { kind: 'siguiente', now, startsOn: addDays(c.endsOn, 1), carry });
      out.proposed = true;
    } catch (e) {
      // Falta algo para poder proponerla (horas, cliente…): se dice en el aviso, no se queda en silencio.
      if (!(e instanceof StrategyError)) throw e;
      step.alert = { severity: 'aviso', title: 'No se puede preparar la estrategia siguiente', detail: e.userMessage };
    }
  }
  if (step.extend) out.extended = await extend(c, now);
  if (step.close) {
    // Con la siguiente ya aprobada, la prórroga acaba hoy: si no, las dos se pisarían.
    if (c.extendedUntil && c.extendedUntil >= today) await db.update(seoCycles).set({ extendedUntil: addDays(today, -1), updatedAt: now }).where(and(eq(seoCycles.id, c.id), eq(seoCycles.tenantId, tenantId), eq(seoCycles.status, 'activo')));
    await closeCycle(tenantId, c.id, now);
    out.closed = true;
    out.started = Boolean(await startWaiting(tenantId, projectId, now)) || out.started;
  }
  const alert: AlertInput[] = step.alert ? [{ kind: 'relevo', key: `relevo:${c.id}`, cycleId: c.id, ...step.alert }] : [];
  await syncAlerts(tenantId, projectId, ['relevo'], alert, now);
  return out;
}
