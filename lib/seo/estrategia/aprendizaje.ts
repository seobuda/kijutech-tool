import 'server-only';

// Estrategia SEO · aprendizaje entre clientes de la misma cuenta (26 dic 2026). Lee solo estrategias ya leídas a los seis meses.
// De la base sale el cliente para contar y repartir el peso; de aquí no sale ningún nombre, dominio ni cifra.
import { and, eq, isNotNull } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, projects, seoCycleLines, seoCycles, seoStrategyVersions } from '@/lib/db/schema';
import { lessons, track, type Case, type TrackRecord } from '@/lib/seo/estrategia/aprendizaje-rules';
import { StrategyError, type Lesson, type ReadReport, type Verdict } from '@/lib/seo/estrategia/contrato';
import { PLAYBOOKS } from '@/lib/seo/estrategia/playbooks';

export type { TrackRecord } from '@/lib/seo/estrategia/aprendizaje-rules';

async function readLines(tenantId: string) {
  const rows = await db
    .select({ line: seoCycleLines, projectId: projects.id, clientId: projects.clientId, sector: clients.businessType, hours: seoCycles.monthlyHours, report: seoCycles.readReport })
    .from(seoCycleLines)
    .innerJoin(seoCycles, eq(seoCycles.id, seoCycleLines.cycleId))
    .innerJoin(projects, eq(projects.id, seoCycles.projectId))
    .leftJoin(clients, eq(clients.id, projects.clientId))
    .where(and(eq(seoCycleLines.tenantId, tenantId), eq(seoCycles.tenantId, tenantId), eq(projects.tenantId, tenantId), eq(seoCycles.status, 'leido'), isNotNull(seoCycleLines.verdict)));
  // Una apuesta que continuó es un solo caso: cuenta su última lectura.
  const continued = new Set(rows.map((r) => r.line.carriedFrom));
  return rows.filter((r) => !continued.has(r.line.id)).map((r) => ({ ...r, report: r.report as unknown as ReadReport | null, verdict: r.line.verdict as Verdict, client: r.clientId ?? r.projectId }));
}

/** Consejos para la siguiente propuesta de este cliente. Vacío mientras no haya casos suficientes. */
export async function lessonsFor(tenantId: string, projectId: string): Promise<Lesson[]> {
  const [me] = await db.select({ sector: clients.businessType, hours: projects.monthlyHours }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!me) throw new StrategyError('Proyecto no encontrado.');
  const cases: Case[] = (await readLines(tenantId)).map((r) => ({ clientId: r.client, playbook: r.line.playbook, verdict: r.verdict, readOn: r.report?.readOn ?? '', sector: r.sector, monthlyHours: r.hours == null ? null : Number(r.hours) }));
  return lessons(cases, { sector: me.sector, monthlyHours: me.hours == null ? null : Number(me.hours) }, Object.fromEntries(Object.values(PLAYBOOKS).map((p) => [p.key, p.label])));
}

/** Previsto frente a real, y si los consejos acertaron, en toda la cuenta. */
export async function trackRecord(tenantId: string): Promise<TrackRecord> {
  const rows = await readLines(tenantId);
  const approved = await db.select({ cycleId: seoStrategyVersions.cycleId, doc: seoStrategyVersions.doc }).from(seoStrategyVersions).where(and(eq(seoStrategyVersions.tenantId, tenantId), eq(seoStrategyVersions.kind, 'aprobada')));
  const advice = new Map(approved.flatMap((v) => (v.doc.learning ?? []).map((l) => [`${v.cycleId}|${l.bet}`, l.text] as const)));
  return track(
    rows.flatMap((r) => {
      const bet = r.report?.bets.find((b) => b.key === r.line.playbook);
      return bet ? [{ clientId: r.client, verdict: r.verdict, expected: bet.expected, real: bet.real, advice: advice.get(`${r.line.cycleId}|${r.line.playbook}`) ?? null }] : [];
    })
  );
}
