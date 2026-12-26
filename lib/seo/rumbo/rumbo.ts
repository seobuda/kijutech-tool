import 'server-only';

// SEO v2 · el plan único (26 dic 2026, D7 y D8): lee rumbo (seo_master_plans), trimestre (seo_cycles) y mejoras
// (seo_plan_items) sin fusionar tablas. Aprobar el trimestre solo cambia huecos: los encargos los crea la pasada diaria.
import { getPlanView } from '@/lib/seo/jefe/plan';
import { approveMonth, getCycleView } from '@/lib/seo/estrategia/ciclos';
import { listPlanItems, planSchedule } from '@/lib/seo/plan/plan';

export type Rumbo = {
  plan: { id: string; status: string; thesis: string; startsOn: string; quarters: { n: number; from: string; current: boolean; items: { id: string; title: string; rationale: string }[] }[] } | null;
  cycle: { id: string; name: string; startsOn: string; endsOn: string; hours: number; pending: number; months: { month: string; items: { id: string; title: string; line: string; hours: number; status: string; week: string }[] }[] } | null;
  improvements: { pending: number; hours: number };
  monthlyHours: number | null;
};

export async function getRumbo(tenantId: string, projectId: string, isAdmin: boolean, now = new Date()): Promise<Rumbo> {
  const [pv, cv, items, sched] = await Promise.all([getPlanView(tenantId, projectId, isAdmin), getCycleView(tenantId, projectId), listPlanItems(tenantId, projectId), planSchedule(tenantId, projectId).catch(() => null)]);
  const cur = pv.current;
  const quarters = cur ? Math.max(1, Math.min(8, Math.ceil(cur.horizonMonths / 3))) : 0;
  const start = cur ? new Date(`${cur.startsOn}T00:00:00Z`) : now;
  const at = (q: number) => new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + (q - 1) * 3, 1));
  const monthIds = new Set((sched?.items ?? []).filter((i) => i.month === 0).map((i) => i.id));
  const pendings = items.filter((i) => i.status === 'pendiente');
  return {
    plan: cur
      ? {
          id: cur.id,
          status: cur.status,
          thesis: cur.thesis,
          startsOn: cur.startsOn,
          quarters: Array.from({ length: quarters }, (_, k) => k + 1).map((q) => ({ n: q, from: at(q).toISOString().slice(0, 10), current: now >= at(q) && now < at(q + 1), items: cur.items.filter((i) => i.fromQuarter <= q && i.toQuarter >= q).map((i) => ({ id: i.id, title: i.title, rationale: i.rationale })) }))
        }
      : null,
    cycle: cv.active
      ? {
          id: cv.active.id,
          name: cv.active.name,
          startsOn: cv.active.startsOn,
          endsOn: cv.active.endsOn,
          hours: Math.round(cv.active.months.flatMap((m) => m.slots).filter((s) => s.status !== 'saltado').reduce((a, s) => a + Number(s.estHours), 0) * 10) / 10,
          pending: cv.active.months.reduce((a, m) => a + m.pendingApproval, 0),
          months: cv.active.months.map((m) => ({ month: m.month, items: m.slots.filter((s) => s.status !== 'saltado').map((s) => ({ id: s.id, title: s.title, line: s.line, hours: Number(s.estHours), status: s.status, week: s.dueWeek })) }))
        }
      : null,
    improvements: { pending: pendings.length, hours: Math.round(pendings.filter((i) => monthIds.has(i.id)).reduce((a, i) => a + Number(i.estHours), 0) * 10) / 10 },
    monthlyHours: cv.eligibility.monthlyHours
  };
}

export async function approveQuarter(tenantId: string, projectId: string, by: string): Promise<number> {
  const cv = await getCycleView(tenantId, projectId);
  if (!cv.active) return 0;
  let n = 0;
  for (const m of cv.active.months.filter((x) => x.pendingApproval > 0)) n += await approveMonth(tenantId, projectId, m.month, by);
  return n;
}
