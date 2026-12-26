import 'server-only';

// Estrategia SEO · avisos (26 dic 2026). Un aviso por motivo y proyecto: si sigue, se pone al día; si se arregla, se cierra solo; si
// vuelve, se reabre. Solo se ven en Brain: aquí no se manda ningún mensaje.
import { and, desc, eq, inArray, lt, notInArray, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { findings, projects, seoStrategyAlerts } from '@/lib/db/schema';
import { registerProjectAlertListener, type ProjectAlert } from '@/lib/core/capabilities';
import { findingKind } from '@/lib/core/findings';
import { StrategyError, type AlertView } from '@/lib/seo/estrategia/contrato';
import { DIAG_KIND } from '@/lib/seo/medir/diagnostico-rules';

export type AlertKind = 'datos' | 'ejecucion' | 'resultado' | 'caida' | 'relevo' | 'cliente' | 'resenas';
export type AlertInput = { kind: AlertKind; key: string; severity?: 'info' | 'aviso' | 'grave'; title: string; detail: string; cycleId?: string | null; lineId?: string | null };

/** El proyecto es de la cuenta (mismo mensaje si no existe). */
export async function assertProject(tenantId: string, projectId: string): Promise<{ clientId: string | null; status: string }> {
  const [p] = await db.select({ clientId: projects.clientId, status: projects.status }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new StrategyError('Proyecto no encontrado.');
  return p;
}

/** Abre un aviso o pone al día el que ya hay con la misma clave. */
export async function raise(tenantId: string, projectId: string, a: AlertInput, now = new Date()): Promise<void> {
  await assertProject(tenantId, projectId);
  const v = { kind: a.kind, severity: a.severity ?? 'aviso', title: a.title.slice(0, 200), detail: a.detail.slice(0, 2000), cycleId: a.cycleId ?? null, lineId: a.lineId ?? null };
  await db
    .insert(seoStrategyAlerts)
    .values({ tenantId, projectId, dedupeKey: a.key.slice(0, 160), ...v, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [seoStrategyAlerts.projectId, seoStrategyAlerts.dedupeKey],
      // Si vuelve después de resuelto, la fecha es la de esta vez.
      set: { ...v, status: 'abierta', resolvedAt: null, updatedAt: now, createdAt: sql`CASE WHEN ${seoStrategyAlerts.status} = 'resuelta' THEN excluded.created_at ELSE ${seoStrategyAlerts.createdAt} END` }
    });
}

export async function resolve(tenantId: string, projectId: string, key: string, now = new Date()): Promise<void> {
  await db
    .update(seoStrategyAlerts)
    .set({ status: 'resuelta', resolvedAt: now, updatedAt: now })
    .where(and(eq(seoStrategyAlerts.tenantId, tenantId), eq(seoStrategyAlerts.projectId, projectId), eq(seoStrategyAlerts.dedupeKey, key.slice(0, 160)), eq(seoStrategyAlerts.status, 'abierta')));
}

/** Deja abiertos solo los de `wanted` entre los de esos tipos: lo que ya no pasa se cierra solo. */
export async function syncAlerts(tenantId: string, projectId: string, kinds: AlertKind[], wanted: AlertInput[], now = new Date()): Promise<void> {
  for (const a of wanted) await raise(tenantId, projectId, a, now);
  const keys = wanted.map((a) => a.key.slice(0, 160));
  await db
    .update(seoStrategyAlerts)
    .set({ status: 'resuelta', resolvedAt: now, updatedAt: now })
    .where(and(eq(seoStrategyAlerts.tenantId, tenantId), eq(seoStrategyAlerts.projectId, projectId), eq(seoStrategyAlerts.status, 'abierta'), inArray(seoStrategyAlerts.kind, kinds), keys.length ? notInArray(seoStrategyAlerts.dedupeKey, keys) : undefined));
}

/** Dónde se resuelve cada aviso. */
export function alertAction(a: { kind: string; title: string; detail: string }, projectId: string): AlertView['action'] {
  const base = `/dashboard/projects/${projectId}`;
  if (a.kind === 'relevo') {
    const label = /pide otra/i.test(a.detail) ? 'Pedir otra' : /decidir|decisión/i.test(`${a.title} ${a.detail}`) ? 'Decidir' : 'Ver la estrategia';
    return { label, href: `${base}/estrategia${label === 'Decidir' ? '?ver=propuesta#decidir' : ''}` };
  }
  if (a.kind === 'caida') return { label: 'Ver Salud', href: `${base}/salud` };
  if (a.kind === 'resenas') return { label: 'Ver reseñas', href: `${base}/estrategia/resenas` };
  return a.kind === 'datos' ? null : { label: 'Ver el seguimiento', href: `${base}/estrategia/seguimiento` };
}

const BY_SEVERITY = sql`CASE ${seoStrategyAlerts.severity} WHEN 'grave' THEN 0 WHEN 'aviso' THEN 1 ELSE 2 END`;
/** Avisos abiertos de un proyecto o de toda la cuenta (sin los clientes en pausa), lo grave primero. */
export async function listAlerts(tenantId: string, projectId?: string): Promise<(AlertView & { projectId: string })[]> {
  const rows = await db
    .select({ a: seoStrategyAlerts })
    .from(seoStrategyAlerts)
    .innerJoin(projects, eq(projects.id, seoStrategyAlerts.projectId))
    .where(and(eq(seoStrategyAlerts.tenantId, tenantId), eq(seoStrategyAlerts.status, 'abierta'), projectId ? eq(seoStrategyAlerts.projectId, projectId) : eq(projects.status, 'active')))
    .orderBy(BY_SEVERITY, desc(seoStrategyAlerts.createdAt))
    .limit(300);
  return rows.map(({ a }) => ({ id: a.id, projectId: a.projectId, kind: a.kind, severity: a.severity, title: a.title, detail: a.detail, createdAt: a.createdAt.toISOString(), action: alertAction(a, a.projectId) }));
}

// --- Lo urgente: una caída fuerte o la web rota ------------------------------------------------------------------------
/** Lo que detecta la vigilancia y no puede esperar a la pasada diaria. */
const URGENT = [DIAG_KIND, 'seo.site_down', 'seo.home_error', 'seo.home_noindex', 'seo.robots_block_all', 'seo.hacked_queries', 'seo.hacked_pages'];
/** La vigilancia vuelve a mirar a los 30 min antes de dar por cierto un fallo de la web. */
const CONFIRM_MS = 45 * 60_000;

/**
 * Pone al día los avisos de caída con los hallazgos abiertos. `confirmed`: lo llama la vigilancia al confirmar un problema;
 * si no, un fallo de la web recién visto espera a que se confirme.
 */
export async function syncUrgent(tenantId: string, projectId: string, opts: { confirmed?: boolean; now?: Date } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const settled = opts.confirmed ? undefined : or(lt(findings.firstSeen, new Date(now.getTime() - CONFIRM_MS)), eq(findings.kind, DIAG_KIND));
  const rows = await db
    .select({ kind: findings.kind, url: findings.url, evidence: findings.evidence })
    .from(findings)
    .where(and(eq(findings.tenantId, tenantId), eq(findings.projectId, projectId), eq(findings.status, 'abierto'), inArray(findings.kind, URGENT), settled));
  const wanted = [...new Map(rows.map((r) => [r.kind, r])).values()].map((r): AlertInput => {
    if (r.kind !== DIAG_KIND) return { kind: 'caida', key: `caida:${r.kind}`, severity: 'grave', title: findingKind(r.kind)?.title ?? 'La web tiene un problema grave', detail: `${r.url ? `${r.url}. ` : ''}Arréglalo antes que nada: mientras siga así, no se juzga la estrategia.` };
    const ev = r.evidence as { caidaPct?: number; capas?: { texto?: string }[] };
    return { kind: 'caida', key: `caida:${r.kind}`, severity: 'grave', title: `Las visitas desde Google caen${ev.caidaPct ? ` un ${Math.abs(ev.caidaPct)} %` : ''}`, detail: ev.capas?.[0]?.texto ?? 'No hay una causa clara en los datos. Revisa Salud antes de tocar la estrategia.' };
  });
  await syncAlerts(tenantId, projectId, ['caida'], wanted, now);
  return wanted.length;
}

/** Se engancha a los avisos que ya emite la vigilancia: sale al momento, sin otro detector ni otro mensaje. */
export function registerStrategyAlerts(): void {
  registerProjectAlertListener('seo.estrategia', async (a: ProjectAlert) => {
    if (['seo.vigilancia', 'seo.avisos'].includes(a.source)) await syncUrgent(a.tenantId, a.projectId, { confirmed: true });
  });
}
