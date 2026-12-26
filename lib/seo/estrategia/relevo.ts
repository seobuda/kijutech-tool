import 'server-only';

// Estrategia SEO · relevo entre trimestres (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §3). Catorce días antes del final se
// propone la siguiente. Si nadie la decide, lo ya aprobado sigue hasta cuatro semanas y no empieza nada nuevo.
import { and, desc, eq, gt, inArray, isNull, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { seoCycleLines, seoCycles, seoCycleSlots, seoStrategyProposals, type SeoCycle } from '@/lib/db/schema';
import { startWaiting } from '@/lib/seo/estrategia/aprobar';
import { syncAlerts, type AlertInput } from '@/lib/seo/estrategia/avisos';
import { handoverNotes, type HandoverNote } from '@/lib/seo/estrategia/cambio';
import { withHandover } from '@/lib/seo/estrategia/cambio-rules';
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

type Next = 'pendiente' | 'cambios' | 'aprobada' | 'rechazada' | null;
/** La propuesta más reciente posterior a esa estrategia. Las que otra sustituyó no cuentan. */
async function nextOf(c: SeoCycle): Promise<Next> {
  const [r] = await db
    .select({ status: seoStrategyProposals.status })
    .from(seoStrategyProposals)
    .where(and(eq(seoStrategyProposals.tenantId, c.tenantId), eq(seoStrategyProposals.projectId, c.projectId), ne(seoStrategyProposals.kind, 'cambio'), ne(seoStrategyProposals.status, 'caducada'), gt(seoStrategyProposals.createdAt, c.createdAt), sql`${seoStrategyProposals.cycleId} IS DISTINCT FROM ${c.id}::uuid`))
    .orderBy(desc(seoStrategyProposals.createdAt))
    .limit(1);
  return (r?.status as Next) ?? null;
}

/** Prepara la siguiente con lo aprendido de esta. Devuelve por qué no se pudo, o nulo si está lista. */
async function propose(c: SeoCycle, now: Date, startsOn?: string): Promise<string | null> {
  const t = await track(c.tenantId, c.projectId, now, c.id);
  const notes = t ? await handoverNotes(t) : [];
  // De una estrategia terminada hace tiempo ya no se continúa ninguna apuesta: se empieza con datos nuevos.
  const recent = madridToday(now) <= addDays(c.extendedUntil ?? c.endsOn, EXTENSION_DAYS);
  const carry = (t?.bets ?? []).filter((b) => recent && b.status === 'activa' && needsMoreTime(b.answers, b.trigger)).map((b) => ({ lineId: b.lineId, bet: b.bet }));
  const drop = notes.filter((n) => n.drop);
  const make = (retire: HandoverNote[]) => proposeStrategy(c.tenantId, c.projectId, 'Brain', { kind: 'siguiente', now, startsOn, carry, ...(retire.length ? { retire } : {}) });
  try {
    await make(drop).catch((e) => {
      // Si sin ella no queda ninguna apuesta posible, se propone con ella y su motivo para retirarla.
      if (e instanceof StrategyError && drop.length) return make([]);
      throw e;
    });
  } catch (e) {
    // Falta algo para poder proponerla (horas, cliente…): se dice en el aviso, no se queda en silencio.
    if (e instanceof StrategyError) return e.userMessage;
    throw e;
  }
  await annotate(c, notes);
  return null;
}

/** Deja escrito en la propuesta por decidir por qué continuar, cambiar o retirar cada apuesta. Lo ya decidido no se toca. */
async function annotate(c: SeoCycle, notes: HandoverNote[]): Promise<void> {
  await db.transaction(async (tx) => {
    const [p] = await tx.select({ id: seoStrategyProposals.id, doc: seoStrategyProposals.doc }).from(seoStrategyProposals).where(and(eq(seoStrategyProposals.tenantId, c.tenantId), eq(seoStrategyProposals.projectId, c.projectId), ne(seoStrategyProposals.kind, 'cambio'), inArray(seoStrategyProposals.status, ['pendiente', 'cambios']))).for('update');
    if (!p) return;
    const doc = withHandover(p.doc, notes);
    if (JSON.stringify(doc) !== JSON.stringify(p.doc)) await tx.update(seoStrategyProposals).set({ doc }).where(eq(seoStrategyProposals.id, p.id));
  });
}

const STOPPED = 'El trabajo de estrategia está parado';
/** Hubo estrategia y ahora no hay ninguna en marcha: el aviso sigue hasta que empiece otra, y si falta la propuesta se reintenta cada día. */
async function idle(last: SeoCycle, now: Date): Promise<{ proposed: boolean; alert: AlertInput }> {
  let next = await nextOf(last);
  // La canceló una persona: Brain no propone otra por su cuenta ni da la alarma. Solo dice cómo seguir.
  if (last.status === 'cancelado' && next !== 'aprobada') {
    const open = next === 'pendiente' || next === 'cambios';
    return { proposed: false, alert: { kind: 'relevo', key: 'relevo:parada', severity: 'info', title: 'No hay estrategia en marcha', detail: `La última se canceló. ${open ? 'La siguiente espera tu decisión.' : 'Cuando quieras seguir, pide otra.'} Mientras tanto, solo hay Arreglos.` } };
  }
  let proposed = false;
  let failed: string | null = null;
  if (!next) {
    failed = await propose(last, now);
    if (!failed) [proposed, next] = [true, 'pendiente'];
  }
  const why = failed ? `No se puede preparar la siguiente. ${failed}` : next === 'rechazada' ? 'La anterior terminó y la propuesta siguiente se rechazó. Pide otra.' : next === 'aprobada' ? 'La siguiente está aprobada, pero no ha podido empezar.' : 'La anterior terminó y la siguiente espera tu decisión.';
  return { proposed, alert: { kind: 'relevo', key: 'relevo:parada', severity: 'grave', title: STOPPED, detail: `${why} Mientras tanto, solo hay Arreglos.` } };
}

/** Propone la siguiente, prorroga, cierra la que terminó y arranca la que espera. Repetirlo el mismo día no cambia nada. */
export async function relayPass(tenantId: string, projectId: string, now = new Date()): Promise<RelayResult> {
  const out: RelayResult = { started: false, proposed: false, extended: false, closed: false };
  let blocked: string | null = null;
  const start = async () => {
    try {
      out.started = Boolean(await startWaiting(tenantId, projectId, now)) || out.started;
    } catch (e) {
      if (!(e instanceof StrategyError)) throw e;
      blocked = e.userMessage;
    }
  };
  await start();
  const today = madridToday(now);
  const c = await activeCycle(tenantId, projectId);
  let alert: AlertInput | null = null;
  let last: SeoCycle | null = null;
  if (!c) [last] = await db.select().from(seoCycles).where(and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), inArray(seoCycles.status, ['cerrado', 'leido', 'cancelado']))).orderBy(desc(seoCycles.seq)).limit(1);
  else {
    const [next, [left]] = await Promise.all([nextOf(c), db.select({ n: sql<number>`count(*)::int` }).from(seoCycleSlots).where(and(eq(seoCycleSlots.tenantId, tenantId), eq(seoCycleSlots.cycleId, c.id), inArray(seoCycleSlots.status, ['previsto', 'aprobado', 'encargado'])))]);
    const step = relayStep({ today, endsOn: c.endsOn, extendedUntil: c.extendedUntil, next, pendingWork: Number(left?.n ?? 0) });
    if (step.propose) {
      const failed = await propose(c, now, addDays(c.endsOn, 1));
      if (failed) step.alert = { severity: today > c.endsOn ? 'grave' : 'aviso', title: 'No se puede preparar la estrategia siguiente', detail: failed };
      else out.proposed = true;
    } else if (next === 'pendiente' || next === 'cambios') {
      // El plazo de una apuesta puede cumplirse con la propuesta ya hecha, y rehacerla borra los motivos: se repasan cada día.
      const t = await track(tenantId, projectId, now);
      if (t) await annotate(c, await handoverNotes(t));
    }
    if (step.extend) out.extended = await extend(c, now);
    if (step.alert) alert = { kind: 'relevo', key: `relevo:${c.id}`, cycleId: c.id, ...step.alert };
    // Si la que espera no puede empezar, la actual no se cierra: sigue hasta que alguien lo arregle.
    if (step.close && !blocked) {
      // Con la siguiente ya aprobada, la prórroga acaba hoy: si no, las dos se pisarían.
      if (c.extendedUntil && c.extendedUntil >= today) await db.update(seoCycles).set({ extendedUntil: addDays(today, -1), updatedAt: now }).where(and(eq(seoCycles.id, c.id), eq(seoCycles.tenantId, tenantId), eq(seoCycles.status, 'activo')));
      await closeCycle(tenantId, c.id, now);
      out.closed = true;
      await start();
      alert = null;
      if (!out.started) last = c;
    }
  }
  if (last) {
    const r = await idle(last, now);
    out.proposed = r.proposed || out.proposed;
    alert = r.alert;
  }
  if (blocked) alert = { kind: 'relevo', key: 'relevo:parada', severity: 'grave', title: 'La estrategia aprobada no ha podido empezar', detail: blocked };
  await syncAlerts(tenantId, projectId, ['relevo'], alert ? [alert] : [], now);
  return out;
}
