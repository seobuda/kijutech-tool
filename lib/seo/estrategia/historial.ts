import 'server-only';

// Estrategia SEO · historial (26 dic 2026): estrategias terminadas, quién cambió qué y por qué, y dos estrategias lado a lado.
// Solo lee. Nunca lleva costes: lo ve también un editor.
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, seoCycleLines, seoCycles, seoStrategyVersions, type SeoCycle, type SeoCycleLine, type StrategyDoc, type StrategyFigure } from '@/lib/db/schema';
import { VERDICT_LABEL } from '@/lib/seo/estrategia/cierre-rules';
import { StrategyError, type CloseReport, type PastStrategy, type ReadReport, type Verdict, type VersionView } from '@/lib/seo/estrategia/contrato';
import { PLAYBOOKS, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';
import { currentDoc } from '@/lib/seo/estrategia/versiones';

export type ComparisonSide = { cycleId: string; name: string; startsOn: string; endsOn: string; status: string };
export type Comparison = { a: ComparisonSide; b: ComparisonSide; rows: { label: string; a: string; b: string }[] };

async function own(tenantId: string, projectId: string): Promise<void> {
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new StrategyError('Proyecto no encontrado.');
}
const inProject = (tenantId: string, projectId: string) => and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId));

type BetRow = { title: string; verdict: Verdict | null; text: string };
function betsOf(c: SeoCycle, lines: SeoCycleLine[], doc: StrategyDoc | null): BetRow[] {
  const read = c.readReport as unknown as ReadReport | null;
  const close = c.closeReport as unknown as CloseReport | null;
  return lines.map((l, i) => {
    const r = read?.bets[i]?.key === l.playbook ? read.bets[i] : read?.bets.find((b) => b.key === l.playbook);
    const k = close?.bets[i]?.key === l.playbook ? close.bets[i] : close?.bets.find((b) => b.key === l.playbook);
    return {
      title: r?.title ?? k?.title ?? doc?.bets.find((b) => b.key === l.playbook)?.title ?? PLAYBOOKS[l.playbook as PlaybookKey]?.label ?? 'Apuesta',
      verdict: (l.verdict as Verdict | null) ?? null,
      text: r?.text ?? (k ? `${k.done} de ${k.planned} trabajos hechos. ${k.signal}` : l.closeReason ? `Se retiró: ${l.closeReason}` : '')
    };
  });
}

/** Terminadas, leídas y canceladas, de la más reciente a la más antigua. */
export async function listPast(tenantId: string, projectId: string): Promise<PastStrategy[]> {
  await own(tenantId, projectId);
  const cycles = await db.select().from(seoCycles).where(and(inProject(tenantId, projectId), inArray(seoCycles.status, ['cerrado', 'leido', 'cancelado']))).orderBy(desc(seoCycles.seq)).limit(40);
  if (!cycles.length) return [];
  const ids = cycles.map((c) => c.id);
  const [lines, docs] = await Promise.all([
    db.select().from(seoCycleLines).where(and(eq(seoCycleLines.tenantId, tenantId), inArray(seoCycleLines.cycleId, ids))).orderBy(asc(seoCycleLines.sort)),
    db.selectDistinctOn([seoStrategyVersions.cycleId], { cycleId: seoStrategyVersions.cycleId, doc: seoStrategyVersions.doc }).from(seoStrategyVersions).where(and(eq(seoStrategyVersions.tenantId, tenantId), inArray(seoStrategyVersions.cycleId, ids))).orderBy(seoStrategyVersions.cycleId, desc(seoStrategyVersions.n))
  ]);
  const docOf = new Map(docs.map((d) => [d.cycleId, d.doc]));
  return cycles.map((c) => {
    const doc = docOf.get(c.id) ?? null;
    return { cycleId: c.id, name: c.name, startsOn: c.startsOn, endsOn: c.endsOn, status: c.status, goal: doc?.goal ?? null, bets: betsOf(c, lines.filter((l) => l.cycleId === c.id), doc), close: c.closeReport as unknown as CloseReport | null, read: c.readReport as unknown as ReadReport | null, readDueOn: c.status === 'cerrado' ? c.readDueOn : null };
  });
}

/** Qué cambió, quién lo decidió y por qué, de lo último a lo primero. */
export async function listVersions(tenantId: string, projectId: string, limit = 50): Promise<VersionView[]> {
  await own(tenantId, projectId);
  const rows = await db
    .select({ v: { id: seoStrategyVersions.id, cycleId: seoStrategyVersions.cycleId, n: seoStrategyVersions.n, kind: seoStrategyVersions.kind, summary: seoStrategyVersions.summary, reason: seoStrategyVersions.reason, byName: seoStrategyVersions.byName, createdAt: seoStrategyVersions.createdAt }, name: seoCycles.name })
    .from(seoStrategyVersions)
    .innerJoin(seoCycles, eq(seoCycles.id, seoStrategyVersions.cycleId))
    .where(and(eq(seoStrategyVersions.tenantId, tenantId), eq(seoStrategyVersions.projectId, projectId)))
    .orderBy(desc(seoStrategyVersions.createdAt), desc(seoStrategyVersions.n))
    .limit(limit);
  return rows.map((r) => ({ ...r.v, cycleName: r.name, createdAt: r.v.createdAt.toISOString() }));
}

/** Estrategias que se pueden comparar: las terminadas y la activa. */
export async function comparable(tenantId: string, projectId: string): Promise<{ id: string; name: string }[]> {
  await own(tenantId, projectId);
  return db.select({ id: seoCycles.id, name: seoCycles.name }).from(seoCycles).where(and(inProject(tenantId, projectId), inArray(seoCycles.status, ['activo', 'cerrado', 'leido', 'cancelado']))).orderBy(desc(seoCycles.seq));
}

const NONE = 'sin dato';
const nf = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 });
async function side(tenantId: string, projectId: string, id: string) {
  const [c] = await db.select().from(seoCycles).where(and(eq(seoCycles.id, id), inProject(tenantId, projectId))).limit(1);
  if (!c) throw new StrategyError('Estrategia no encontrada.');
  const lines = await db.select().from(seoCycleLines).where(and(eq(seoCycleLines.tenantId, tenantId), eq(seoCycleLines.cycleId, id))).orderBy(asc(seoCycleLines.sort));
  const doc = (await currentDoc(tenantId, id))?.doc ?? null;
  const read = c.readReport as unknown as ReadReport | null;
  const close = c.closeReport as unknown as CloseReport | null;
  const figures: { start: StrategyFigure; end: number | null }[] = read?.figures ?? close?.figures ?? (doc?.baseline ?? []).map((start) => ({ start, end: null }));
  return { c, doc, close, figures, bets: betsOf(c, lines, doc) };
}

export async function compareStrategies(tenantId: string, projectId: string, a: string, b: string): Promise<Comparison> {
  if (a === b) throw new StrategyError('Elige dos estrategias distintas.');
  const [x, y] = [await side(tenantId, projectId, a), await side(tenantId, projectId, b)];
  type S = typeof x;
  const row = (label: string, f: (s: S) => string) => ({ label, a: f(x), b: f(y) });
  const figure = (key: string) => (s: S) => {
    const g = s.figures.find((v) => v.start.key === key);
    if (!g || g.start.value == null) return NONE;
    return g.end == null ? `${nf(g.start.value)} al empezar` : `de ${nf(g.start.value)} a ${nf(g.end)}`;
  };
  const labels = new Map([...x.figures, ...y.figures].map((g) => [g.start.key, g.start.label]));
  const head = (s: S): ComparisonSide => ({ cycleId: s.c.id, name: s.c.name, startsOn: s.c.startsOn, endsOn: s.c.endsOn, status: s.c.status });
  return {
    a: head(x),
    b: head(y),
    rows: [
      row('Objetivo', (s) => s.doc?.goal?.title ?? NONE),
      row('Horas de las apuestas', (s) => (s.close ? `${nf(s.close.hoursPlanned)} previstas${s.close.hoursReal != null ? `, ${nf(s.close.hoursReal)} reales` : ''}` : s.doc ? `${nf(s.doc.hours.bets)} previstas` : NONE)),
      ...Array.from({ length: Math.max(x.bets.length, y.bets.length) }, (_, i) => row(`Apuesta ${i + 1}`, (s) => (s.bets[i] ? `${s.bets[i].title}${s.bets[i].verdict ? ` · ${VERDICT_LABEL[s.bets[i].verdict!]}` : ''}` : '—'))),
      ...[...labels].map(([key, label]) => row(label, figure(key))),
      row('Quedó pendiente del cliente', (s) => (s.close ? s.close.pendingClient.join(', ') || 'nada' : '—'))
    ]
  };
}
