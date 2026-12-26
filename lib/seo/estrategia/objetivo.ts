import 'server-only';

// Estrategia SEO · objetivo (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §6). El objetivo es del cliente y lo guarda
// Estrategia por el núcleo (clientGoals): SEO no tiene tabla propia. La marca en las notas dice cuál es el de SEO.
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, seoStrategyProposals, type StrategyGoal } from '@/lib/db/schema';
import { clientGoals, kpiProvider, type ClientGoal, type KpiInfo } from '@/lib/core/capabilities';
import { StrategyError } from '@/lib/seo/estrategia/contrato';

export type GoalInput = { objectiveId?: string | null; title: string; kpiKey: string | null; baseline: number | null; low: number | null; target: number | null; high: number | null; dueOn: string; provisional: boolean };

const MARK = '[Estrategia SEO]';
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

/** Objetivos vigentes del cliente, el de SEO primero. */
export async function listGoals(tenantId: string, projectId: string, now = new Date()): Promise<StrategyGoal[]> {
  const clientId = await clientOf(tenantId, projectId);
  const goals = clientId ? await clientGoals()?.list(tenantId, clientId) : null;
  const seo = new Set(goalKpis().map((k) => k.key));
  const rank = (g: ClientGoal) => (g.notes?.includes(MARK) || g.notes?.includes(PROVISIONAL) ? 0 : g.kpiKey && seo.has(g.kpiKey) ? 1 : 2);
  return (goals ?? [])
    .filter((g) => g.dueDate >= ymd(now))
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? b.updatedAt.localeCompare(a.updatedAt) : a.priority - b.priority || a.dueDate.localeCompare(b.dueDate)))
    .map(toGoal);
}

export async function getGoal(tenantId: string, projectId: string): Promise<StrategyGoal | null> {
  return (await listGoals(tenantId, projectId))[0] ?? null;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Guarda el objetivo y lo pone en la propuesta que esté por decidir. */
export async function saveGoal(tenantId: string, projectId: string, input: GoalInput, _by: string, userId: number | null, now = new Date()): Promise<StrategyGoal> {
  const clientId = await clientOf(tenantId, projectId);
  if (!clientId) throw new StrategyError('Este proyecto no tiene cliente: asígnaselo en Editar proyecto y vuelve a guardar el objetivo.');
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
  let baseline = num(input.baseline);
  if (baseline == null && kpiKey) {
    const last = await kpiProvider()?.lastDay(tenantId, clientId, kpiKey).catch(() => null);
    if (last) baseline = (await kpiProvider()!.values(tenantId, clientId, kpiKey, [{ from: ymd(new Date(Date.parse(last) - 27 * 86_400_000)), to: last }]).catch(() => [null]))[0] ?? null;
  }
  const notes = [(old?.notes ?? '').replace(PROVISIONAL, '').replace(MARK, '').trim(), input.provisional ? PROVISIONAL : MARK].filter(Boolean).join('\n');
  // Provisional sin meta = hito (un objetivo con cifra exige meta); la cifra elegida se conserva.
  const r = await store.save(tenantId, clientId, { id: old?.id ?? null, title, kind: kpiKey && target != null ? 'kpi' : 'hito', kpiKey, baseline, low, target, high, startDate: old?.startDate ?? today, dueDate: dueOn, priority: old?.priority ?? 2, notes, createdBy: userId });
  if (!r.ok) throw new StrategyError(r.error);
  const goal: StrategyGoal = { objectiveId: r.id, provisional: Boolean(input.provisional), title, kpiKey, baseline, low, target, high, dueOn };
  await db
    .update(seoStrategyProposals)
    .set({ objectiveId: r.id, doc: sql`jsonb_set(${seoStrategyProposals.doc}, '{goal}', ${JSON.stringify(goal)}::text::jsonb)`, updatedAt: new Date() })
    .where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, projectId), ne(seoStrategyProposals.kind, 'cambio'), inArray(seoStrategyProposals.status, ['pendiente', 'cambios'])));
  return goal;
}
