import 'server-only';

// SEO · Salud técnica: datos de la pantalla del proyecto (Hito 1, 23 nov 2026). Solo lectura, sin llamadas externas:
// lo que pinta sale de la base (rastreo, hallazgos, propiedades de Search Console y ficha del cliente).
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, crawlPages, jobs, projects, seoPlanItems } from '@/lib/db/schema';
import { detectTech, SEO_PLUGIN_LABEL, type Tech } from '@/lib/seo/salud/audit-rules-2b';
import { KIND_TECHNIQUE, NO_PROPOSAL } from '@/lib/seo/plan/rules';
import { findingKind, listFindings, openFindingCounts, type Severity } from '@/lib/core/findings';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { latestProjectCrawl, projectWebUrl } from '@/lib/seo/salud/audit';
import type { JsonLdOutput } from '@/lib/seo/salud/jsonld';
import { DE_LA_WEB, DE_SEO } from '@/lib/seo/salud/origenes';
import { resumenIndexacion } from '@/lib/seo/indexacion/indexacion';
import type { Resumen as ResumenIndexacion } from '@/lib/seo/indexacion/rules';
import { datosNegocio } from '@/lib/seo/salud/negocio';

export type SaludFinding = {
  id: string;
  kind: string;
  severity: Severity;
  status: string;
  url: string | null;
  /** La búsqueda de Google de la que habla, si la hay. */
  query: string | null;
  metric: string | null;
  value: number | null;
  evidence: Record<string, unknown>;
  firstSeen: string;
  dismissReason: string | null;
  /** Propuesta del plan de mejora en la que va (pendiente de aprobar, aprobada con su encargo o hecha). */
  plan: { title: string; status: string; requestUrl: string | null } | null;
  /** Su tipo genera propuestas en el plan (si no, es solo informativo). */
  plannable: boolean;
  /** Cómo se llama y qué es, si lo ha visto otro módulo (el diagnóstico de la web conectada). */
  tipo: { title: string; explain: string } | null;
};

export type SaludView = {
  project: { id: string; name: string; clientId: string | null; clientName: string | null };
  /** Tipo de negocio usado en el JSON-LD y el guardado en la ficha del cliente (null = sin elegir). */
  businessType: string;
  savedBusinessType: string | null;
  web: string | null;
  crawl: { id: string; status: string; pagesDone: number; maxPages: number; createdAt: string; finishedAt: string | null; error: string | null } | null;
  /** La auditoría (o el plan que va detrás) está en la cola o en marcha. */
  auditPending: boolean;
  /** Si el último trabajo de auditoría de este rastreo falló, su error (para decirlo en la pantalla). */
  auditError: string | null;
  counts: Record<Severity, number>;
  open: SaludFinding[];
  decided: SaludFinding[];
  gsc: { siteUrl: string; status: string; firstDate: string | null; lastDate: string | null; lastError: string | null }[];
  /** Qué dice Google de las páginas que deben salir. Null: aún no se ha mirado. */
  indexacion: ResumenIndexacion | null;
  jsonld: JsonLdOutput;
  /** Tecnología detectada en el último rastreo (indicio: solo lo que deja huella en el HTML, CSS o JS). */
  tech: (Tech & { seoPluginLabels: string[] }) | null;
};

type PlanRef = SaludFinding['plan'];
const tipoDe = (f: { source: string; kind: string }): SaludFinding['tipo'] => {
  if (f.source !== DE_LA_WEB) return null;
  const k = findingKind(f.kind);
  return { title: k?.title ?? 'Por revisar en la web', explain: k?.explain ?? '' };
};
const toFinding = (f: Awaited<ReturnType<typeof listFindings>>[number], planOf: Map<string, NonNullable<PlanRef>> = new Map()): SaludFinding => ({
  tipo: tipoDe(f),
  plan: planOf.get(f.id) ?? null,
  plannable: Boolean(KIND_TECHNIQUE[f.kind]) && !NO_PROPOSAL.has(f.kind),
  id: f.id,
  kind: f.kind,
  severity: f.severity as Severity,
  status: f.status,
  url: f.url,
  query: f.query,
  metric: f.metric,
  value: f.value,
  evidence: (f.evidence ?? {}) as Record<string, unknown>,
  firstSeen: f.firstSeen.toISOString(),
  dismissReason: f.dismissReason
});

/** «override» = tipo elegido solo para ver (lector o vista previa); si no, el de la ficha del cliente. */
export async function getSaludView(tenantId: string, projectId: string, override: string | null): Promise<SaludView | null> {
  const [p] = await db
    .select({ id: projects.id, name: projects.name, clientId: projects.clientId, clientName: clients.name })
    .from(projects)
    .leftJoin(clients, eq(clients.id, projects.clientId))
    .where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId)))
    .limit(1);
  if (!p) return null;

  const [web, crawl, counts, deSeo, deLaWeb, gscProps, indexacion] = await Promise.all([
    projectWebUrl(tenantId, projectId),
    latestProjectCrawl(projectId),
    openFindingCounts(tenantId, projectId),
    listFindings(tenantId, projectId, { status: ['abierto', 'descartado', 'aceptado'], sources: DE_SEO, limit: 3000 }),
    // Aparte: una tienda grande no puede esconder lo demás.
    listFindings(tenantId, projectId, { status: ['abierto', 'descartado', 'aceptado'], sources: [DE_LA_WEB], limit: 2000 }),
    gscPropertiesForProject(tenantId, projectId),
    resumenIndexacion(tenantId, projectId)
  ]);
  const mine = [...deSeo, ...deLaWeb];
  // Estado real de la auditoría en la cola (antes se suponían 4 minutos tras el rastreo).
  const queue = await db
    .select({ kind: jobs.kind, status: jobs.status, error: jobs.lastError, payload: jobs.payload })
    .from(jobs)
    .where(and(eq(jobs.tenantId, tenantId), eq(jobs.scopeId, projectId), inArray(jobs.kind, ['seo.salud.audit', 'seo.plan.regenerate'])))
    .orderBy(desc(jobs.createdAt))
    .limit(10);
  // En qué propuesta del plan va cada hallazgo (para decir en Salud qué pasará con él).
  const planRows = await db
    .select({ title: seoPlanItems.title, status: seoPlanItems.status, requestUrl: seoPlanItems.requestUrl, findingIds: seoPlanItems.findingIds })
    .from(seoPlanItems)
    .where(and(eq(seoPlanItems.projectId, projectId), eq(seoPlanItems.tenantId, tenantId), inArray(seoPlanItems.status, ['pendiente', 'aprobada', 'hecha'])))
    .orderBy(desc(seoPlanItems.updatedAt));
  const planOf = new Map<string, NonNullable<PlanRef>>();
  for (const r of planRows) for (const id of r.findingIds) if (!planOf.has(id)) planOf.set(id, { title: r.title, status: r.status, requestUrl: r.requestUrl });
  const auditPending = queue.some((j) => j.status === 'pendiente' || j.status === 'en_curso');
  const lastAudit = queue.find((j) => j.kind === 'seo.salud.audit' && (j.payload as { runId?: string } | null)?.runId === crawl?.id);
  const auditError = !auditPending && lastAudit?.status === 'fallido' ? (lastAudit.error ?? 'La auditoría falló') : null;

  // Datos de la ficha para el JSON-LD: el cliente, sus locales y los perfiles sociales del alcance (o de la ficha).
  const { jsonld, businessType, savedBusinessType } = await datosNegocio(tenantId, projectId, p.clientId, web, override);

  let tech: SaludView['tech'] = null;
  if (crawl?.status === 'hecho') {
    const rows = await db.select({ facts: crawlPages.facts }).from(crawlPages).where(eq(crawlPages.runId, crawl.id));
    const t = detectTech(rows);
    if (t.cms || t.seoPlugins.length) tech = { ...t, seoPluginLabels: t.seoPlugins.map((s) => SEO_PLUGIN_LABEL[s] ?? s) };
  }

  return {
    tech,
    project: { id: p.id, name: p.name, clientId: p.clientId, clientName: p.clientName },
    businessType,
    savedBusinessType,
    web,
    crawl: crawl
      ? { id: crawl.id, status: crawl.status, pagesDone: crawl.pagesDone, maxPages: crawl.maxPages, createdAt: crawl.createdAt.toISOString(), finishedAt: crawl.finishedAt?.toISOString() ?? null, error: crawl.error }
      : null,
    auditPending,
    auditError,
    counts,
    open: mine.filter((f) => f.status === 'abierto').map((f) => toFinding(f, planOf)),
    decided: mine.filter((f) => f.status !== 'abierto').map((f) => toFinding(f)),
    gsc: gscProps.map((g) => ({ siteUrl: g.siteUrl, status: g.status, firstDate: g.firstDate, lastDate: g.lastDate, lastError: g.lastError })),
    indexacion,
    jsonld
  };
}
