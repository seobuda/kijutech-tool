import 'server-only';

// Agencia autónoma, fase 1 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md, paso 1.6): las propuestas del plan de mejora
// SEO como fuente de aprobaciones del núcleo («seo.plan»). La cola del plan sigue siendo la verdad: aprobar o descartar
// usa approvePlanItem / discardPlanItem de siempre (con su reclamo atómico de «pendiente» a «aprobada»).
// Clase «interno»: aprobar crea un encargo en Operaciones; publicar en la web del cliente lo hace una persona aparte.
// M1: no hay aviso propio del plan al dueño por Telegram, así que no hay aviso doble.
import { and, asc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, projects, seoPlanItems } from '@/lib/db/schema';
import { registerApprovalSource, type ApprovalDecision, type ApprovalItem } from '@/lib/core/capabilities';
import { approvePlanItem, discardPlanItem, PlanError } from '@/lib/seo/plan/plan';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

type Row = { id: string; projectId: string; title: string; createdAt: Date; projectName: string | null; clientId: string | null; clientName: string | null };

function item(r: Row): ApprovalItem {
  const where = [r.clientName, r.projectName].filter(Boolean).join(' · ');
  return {
    sourceKey: 'seo.plan',
    itemId: r.id,
    title: `Plan SEO: ${r.title}`.slice(0, 200),
    summaryHtml: `🔎 <b>${esc(r.title)}</b>${where ? `\n${esc(where)}` : ''}`,
    delegateSummaryHtml: `🔎 Encargar <b>${esc(r.title)}</b>${where ? ` (${esc(where)})` : ''}`,
    clientId: r.clientId,
    tool: null,
    area: 'seo',
    actionClass: 'interno',
    createdAt: r.createdAt,
    href: `/dashboard/projects/${r.projectId}/plan`
  };
}

async function pendingRows(tenantId: string, limit: number, id?: string): Promise<Row[]> {
  const conds = [eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.status, 'pendiente')];
  if (id) conds.push(eq(seoPlanItems.id, id));
  return db
    .select({ id: seoPlanItems.id, projectId: seoPlanItems.projectId, title: seoPlanItems.title, createdAt: seoPlanItems.createdAt, projectName: projects.name, clientId: projects.clientId, clientName: clients.name })
    .from(seoPlanItems)
    .innerJoin(projects, eq(projects.id, seoPlanItems.projectId))
    .leftJoin(clients, eq(clients.id, projects.clientId))
    .where(and(...conds))
    .orderBy(asc(seoPlanItems.createdAt))
    .limit(limit);
}

let wired = false;
export function registerSeoApprovalSource(): void {
  if (wired) return;
  wired = true;
  registerApprovalSource({
    key: 'seo.plan',
    module: 'seo',
    label: 'Plan de mejora SEO',
    delegable: true,
    classes: ['interno'],
    listPending: (tenantId, limit) => pendingRows(tenantId, limit).then((rows) => rows.map(item)),
    getItem: (tenantId, itemId) => pendingRows(tenantId, 1, itemId).then((rows) => (rows[0] ? item(rows[0]) : null)),
    async isPending(tenantId, itemId) {
      return (await pendingRows(tenantId, 1, itemId)).length > 0;
    },
    async decide(tenantId, itemId, d: ApprovalDecision) {
      const [row] = await pendingRows(tenantId, 1, itemId);
      if (!row) return { ok: false, message: 'Esta propuesta ya no está pendiente.' };
      try {
        if (d.decision === 'aprobar') {
          const r = await approvePlanItem(tenantId, row.projectId, itemId, d.byName, d.note ? { note: d.note } : {});
          return { ok: r.ok, message: r.message };
        }
        const done = await discardPlanItem(tenantId, row.projectId, itemId, d.byName, d.note ?? null);
        return done ? { ok: true, message: `Descartada por ${d.byName}.` } : { ok: false, message: 'Otra persona la acaba de decidir.' };
      } catch (e) {
        if (e instanceof PlanError) return { ok: false, message: e.userMessage };
        throw e;
      }
    }
  });
}
