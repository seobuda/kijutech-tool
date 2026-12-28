import 'server-only';

// Estrategia SEO · objetivo (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §6). El objetivo es del cliente y lo guarda
// Estrategia por el núcleo (clientGoals): SEO no tiene tabla propia. La marca en las notas dice cuál es el de SEO.
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, seoCycleLines, seoCycles, seoStrategyProposals, type SeoCycle, type StrategyDoc, type StrategyGoal } from '@/lib/db/schema';
import { clientGoals, kpiProvider, type ClientGoal, type KpiInfo } from '@/lib/core/capabilities';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { addVersion, currentDoc, docOfCycle, type StrategyTx } from '@/lib/seo/estrategia/versiones';

/** Lo que da hoy la cifra de un objetivo: 28 días hasta `asOf`. */
export type GoalNow = { value: number; asOf: string };
export type GoalInput = { objectiveId?: string | null; title: string; kpiKey: string | null; baseline: number | null; low: number | null; target: number | null; high: number | null; dueOn: string; provisional: boolean };

const MARK = '[Estrategia SEO]';
const OPEN = ['pendiente', 'cambios'];
const PROVISIONAL = '[Estrategia SEO · provisional]';
const SEO_SOURCES = ['gsc', 'ga4', 'gbp'];
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const toGoal = (g: ClientGoal): StrategyGoal => ({ objectiveId: g.id, provisional: Boolean(g.notes?.includes(PROVISIONAL)), title: g.title, kpiKey: g.kpiKey, baseline: g.baseline, low: g.low, target: g.target, high: g.high, dueOn: g.dueDate });

async function clientOf(tenantId: string, projectId: string): Promise<string | null> {
  const [p] = await db.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new StrategyError('Proyecto no encontrado.');
  return p.clientId;
}

/** Cifras que puede medir un objetivo de SEO (las da Rendimiento por el núcleo). */
export const goalKpis = (): KpiInfo[] => (kpiProvider()?.list() ?? []).filter((k) => SEO_SOURCES.includes(k.source));

/** Es de SEO si lleva la marca o si mide algo que solo mueve SEO. Una conversión de Analytics puede ser de otro equipo. */
const marked = (g: ClientGoal) => Boolean(g.notes?.includes(MARK) || g.notes?.includes(PROVISIONAL));
const isSeo = (g: ClientGoal) => marked(g) || goalKpis().some((k) => k.key === g.kpiKey && (k.source !== 'ga4' || ['ga4_organic', 'ga4_ai'].includes(k.key)));

/** Objetivos de SEO vigentes del cliente, el marcado primero. Los de otros equipos ni se enseñan ni se tocan. */
export async function listGoals(tenantId: string, projectId: string, now = new Date()): Promise<StrategyGoal[]> {
  const clientId = await clientOf(tenantId, projectId);
  const goals = clientId ? await clientGoals()?.list(tenantId, clientId) : null;
  const rank = (g: ClientGoal) => (marked(g) ? 0 : 1);
  return (goals ?? [])
    .filter((g) => isSeo(g) && g.dueDate >= ymd(now))
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? b.updatedAt.localeCompare(a.updatedAt) : a.priority - b.priority || a.dueDate.localeCompare(b.dueDate)))
    .map(toGoal);
}

export async function getGoal(tenantId: string, projectId: string): Promise<StrategyGoal | null> {
  return (await listGoals(tenantId, projectId))[0] ?? null;
}

/** Cifra de los 28 días que acaban en el último día con datos (o en `until`, si es anterior). */
async function last28(tenantId: string, clientId: string, kpiKey: string, until: string | null = null): Promise<GoalNow | null> {
  const kpi = kpiProvider();
  let last = await kpi?.lastDay(tenantId, clientId, kpiKey).catch(() => null);
  if (!kpi || !last) return null;
  if (until && last > until) last = until;
  const [value] = await kpi.values(tenantId, clientId, kpiKey, [{ from: ymd(new Date(Date.parse(last) - 27 * 86_400_000)), to: last }]).catch(() => [null]);
  return value == null ? null : { value, asOf: last };
}

/** Lo que mide hoy un objetivo, para compararlo con su cifra de partida. Nulo si no se mide o si el dato tiene más de 10 días. */
export async function goalNow(tenantId: string, projectId: string, kpiKey: string | null | undefined, now = new Date()): Promise<GoalNow | null> {
  const clientId = kpiKey ? await clientOf(tenantId, projectId) : null;
  const x = clientId ? await last28(tenantId, clientId, kpiKey!) : null;
  return x && Date.parse(ymd(now)) - Date.parse(x.asOf) <= 10 * 86_400_000 ? x : null;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const sameGoal = (a: StrategyGoal, b: StrategyGoal) => (Object.keys(b) as (keyof StrategyGoal)[]).every((k) => a[k] === b[k]);

/**
 * Guarda el objetivo y lo pone donde aún cuenta: la propuesta por decidir, la aprobada que espera y la estrategia en marcha, con
 * versión nueva. En la que está en marcha no se tocan las cifras de partida; lo cerrado conserva el objetivo que tuvo.
 */
export async function saveGoal(tenantId: string, projectId: string, input: GoalInput, by: string, userId: number | null, now = new Date()): Promise<StrategyGoal & { inCourse: boolean }> {
  const clientId = await clientOf(tenantId, projectId);
  if (!clientId) throw new StrategyError('Este proyecto no tiene cliente: asígnaselo en Editar proyecto y vuelve a guardar el objetivo.', 'cliente');
  const store = clientGoals();
  if (!store) throw new StrategyError('Los objetivos del cliente no están disponibles ahora mismo. Inténtalo en unos minutos.');
  const title = String(input.title ?? '').trim().slice(0, 200);
  const today = ymd(now);
  const dueOn = String(input.dueOn ?? '');
  const kpiKey = input.kpiKey || null;
  const [low, target, high] = [num(input.low), num(input.target), num(input.high)];
  if (title.length < 5) throw new StrategyError('Escribe qué busca el cliente (por ejemplo, «más solicitudes de primera visita»).');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueOn) || Number.isNaN(Date.parse(dueOn)) || dueOn <= today) throw new StrategyError('La fecha del objetivo tiene que ser posterior a hoy.');
  if (kpiKey && !goalKpis().some((k) => k.key === kpiKey)) throw new StrategyError('Esa cifra no se puede medir: elige otra.');
  if ([low, target, high].some((v) => v != null && v < 0)) throw new StrategyError('Las cifras del objetivo no pueden ser negativas.');
  if ((low != null && target != null && low > target) || (high != null && target != null && high < target) || (low != null && high != null && low > high)) throw new StrategyError('El mínimo no puede pasar de la meta, ni la meta del máximo.');
  if (!input.provisional && kpiKey && target == null) throw new StrategyError('Falta la meta. Si aún no la sabes, guárdalo como provisional.');
  const old = input.objectiveId ? (await store.list(tenantId, clientId)).find((g) => g.id === input.objectiveId) : null;
  if (input.objectiveId && !old) throw new StrategyError('Ese objetivo ya no está activo: recarga la página.');
  if (old && !isSeo(old)) throw new StrategyError('Ese objetivo no es de SEO y no se cambia desde aquí. Recarga la página y pon uno propio.');
  const active = await activeGoal(db, tenantId, projectId);
  const [open] = await db.select({ id: seoStrategyProposals.id }).from(seoStrategyProposals).where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, projectId), ne(seoStrategyProposals.kind, 'cambio'), inArray(seoStrategyProposals.status, OPEN))).limit(1);
  // Con otra propuesta sobre la mesa, un objetivo distinto es para ella: la que está en marcha conserva el suyo.
  const inCourse = Boolean(active && (!active.doc.goal || !open || (old && active.doc.goal.objectiveId === old.id)));
  const before = inCourse ? active!.doc.goal : null;
  const fixed = before && before.kpiKey === kpiKey ? before.baseline : null;
  let baseline = fixed ?? num(input.baseline);
  if (baseline == null && kpiKey) {
    // Si ya está en marcha, el punto de partida es el de antes de empezar, no el de hoy.
    const eve = inCourse ? ymd(new Date(Date.parse(active!.cycle.startsOn) - 86_400_000)) : null;
    baseline = (await last28(tenantId, clientId, kpiKey, eve))?.value ?? null;
  }
  const notes = [(old?.notes ?? '').replace(PROVISIONAL, '').replace(MARK, '').trim(), input.provisional ? PROVISIONAL : MARK].filter(Boolean).join('\n');
  // Provisional sin meta = hito (un objetivo con cifra exige meta); la cifra elegida se conserva.
  const r = await store.save(tenantId, clientId, { id: old?.id ?? null, title, kind: kpiKey && target != null ? 'kpi' : 'hito', kpiKey, baseline, low, target, high, startDate: old?.startDate ?? today, dueDate: dueOn, priority: old?.priority ?? 2, notes, createdBy: userId });
  if (!r.ok) throw new StrategyError(r.error);
  const goal: StrategyGoal = { objectiveId: r.id, provisional: Boolean(input.provisional), title, kpiKey, baseline, low, target, high, dueOn };
  const json = sql`jsonb_set(${seoStrategyProposals.doc}, '{goal}', ${JSON.stringify(goal)}::text::jsonb)`;
  await db.transaction(async (tx) => {
    // El mismo candado que proponer, aprobar y arrancar: si justo arranca una, este objetivo no se pierde.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`seo_estrategia:${projectId}`}))`);
    const waits = sql`(${seoStrategyProposals.status} IN ('pendiente', 'cambios') OR (${seoStrategyProposals.status} = 'aprobada' AND ${seoStrategyProposals.cycleId} IS NULL AND ${seoStrategyProposals.objectiveId} = ${r.id}::uuid))`;
    await tx.update(seoStrategyProposals).set({ objectiveId: r.id, doc: json, updatedAt: new Date() }).where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, projectId), ne(seoStrategyProposals.kind, 'cambio'), waits));
    const a = inCourse ? await activeGoal(tx, tenantId, projectId) : null;
    if (!a || a.cycle.id !== active!.cycle.id || (a.doc.goal && sameGoal(a.doc.goal, goal))) return;
    await tx.update(seoCycles).set({ objectiveId: r.id, updatedAt: new Date() }).where(eq(seoCycles.id, a.cycle.id));
    // El cambio de apuesta que espere decisión lleva dentro una copia del documento: también se le pone.
    await tx.update(seoStrategyProposals).set({ objectiveId: r.id, doc: json, updatedAt: new Date() }).where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.baseCycleId, a.cycle.id), eq(seoStrategyProposals.kind, 'cambio'), inArray(seoStrategyProposals.status, OPEN)));
    const confirmed = a.doc.goal?.provisional && !goal.provisional;
    await addVersion(tx, { tenantId, projectId, cycleId: a.cycle.id, kind: 'cambio', doc: { ...a.doc, goal }, summary: `Objetivo ${confirmed ? 'confirmado' : 'cambiado'}: ${title}.`, reason: a.doc.goal && a.doc.goal.title !== title ? `Antes: ${a.doc.goal.title}.` : null, by });
  });
  return { ...goal, inCourse };
}

/** La estrategia en marcha y su documento vigente. */
async function activeGoal(q: Pick<StrategyTx, 'select'>, tenantId: string, projectId: string): Promise<{ cycle: SeoCycle; doc: StrategyDoc } | null> {
  const [cycle] = await q.select().from(seoCycles).where(and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), eq(seoCycles.status, 'activo'))).limit(1);
  if (!cycle) return null;
  return { cycle, doc: (await currentDoc(tenantId, cycle.id, q))?.doc ?? docOfCycle(cycle, await q.select().from(seoCycleLines).where(eq(seoCycleLines.cycleId, cycle.id))) };
}
