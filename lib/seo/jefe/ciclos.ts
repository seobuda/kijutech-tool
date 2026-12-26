import 'server-only';

// SEO · Jefe SEO: propuestas de estrategia del formato antiguo (seo_jefe_proposals, tipo «ciclo»), SOLO LECTURA. Desde el 26 dic
// 2026 las estrategias se proponen y deciden en lib/seo/estrategia/{propuesta,aprobar}.ts. Lo guardado se conserva: las que
// quedaran abiertas no se pueden aprobar ni crean nada, y caducan al llegar la propuesta nueva o aprobarse otro plan.
import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { seoJefeProposals, type SeoJefeProposal } from '@/lib/db/schema';

export type CyclePayload = {
  quarter: number;
  lines: { playbook: string; params: Record<string, unknown>; masterItemId: string; frente: string; title: string }[];
  skipped: { title: string; frente: string; reason: string }[];
  hours: number;
  available: number | null;
  startsOn: string;
  months: number;
  name: string;
  thesis: string;
  planVersion: number;
  pendingCreate?: boolean;
  cycleId?: string;
  auto?: boolean;
  createError?: string;
};
export type CycleProposalView = Pick<SeoJefeProposal, 'id' | 'status' | 'baseVersion' | 'decidedBy' | 'decisionReason' | 'createdAt'> & { payload: CyclePayload };

export async function listCycleProposals(tenantId: string, projectId: string): Promise<CycleProposalView[]> {
  const rows = await db
    .select({ id: seoJefeProposals.id, status: seoJefeProposals.status, baseVersion: seoJefeProposals.baseVersion, decidedBy: seoJefeProposals.decidedBy, decisionReason: seoJefeProposals.decisionReason, createdAt: seoJefeProposals.createdAt, payload: seoJefeProposals.payload })
    .from(seoJefeProposals)
    .where(and(eq(seoJefeProposals.tenantId, tenantId), eq(seoJefeProposals.projectId, projectId), eq(seoJefeProposals.kind, 'ciclo')))
    .orderBy(desc(seoJefeProposals.createdAt))
    .limit(6);
  return rows.map((r) => ({ ...r, payload: r.payload as CyclePayload }));
}
