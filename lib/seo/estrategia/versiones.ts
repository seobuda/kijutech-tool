import 'server-only';

// Estrategia SEO · versiones (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §3). Cada vez que cambia lo aprobado se guarda
// entero, con quién lo decidió y por qué. El número es correlativo por estrategia, bajo el candado de su fila.
import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { seoCycles, seoStrategyVersions, type SeoCycle, type SeoCycleLine, type StrategyBet, type StrategyDoc } from '@/lib/db/schema';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { PLAYBOOKS, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';

export type StrategyTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type VersionKind = 'aprobada' | 'cambio' | 'tema' | 'orden' | 'prorroga' | 'cierre' | 'lectura';
export type VersionInput = { tenantId: string; projectId: string; cycleId: string; kind: VersionKind; doc: StrategyDoc; summary: string; reason?: string | null; by: string };

/** Guarda la versión siguiente. Siempre dentro de la transacción que cambia la estrategia. Devuelve su número. */
export async function addVersion(tx: StrategyTx, v: VersionInput): Promise<number> {
  const [c] = await tx
    .select({ id: seoCycles.id })
    .from(seoCycles)
    .where(and(eq(seoCycles.id, v.cycleId), eq(seoCycles.projectId, v.projectId), eq(seoCycles.tenantId, v.tenantId)))
    .for('update');
  if (!c) throw new StrategyError('Estrategia no encontrada.');
  const [last] = await tx.select({ n: seoStrategyVersions.n }).from(seoStrategyVersions).where(eq(seoStrategyVersions.cycleId, v.cycleId)).orderBy(desc(seoStrategyVersions.n)).limit(1);
  const n = (last?.n ?? 0) + 1;
  await tx.insert(seoStrategyVersions).values({ tenantId: v.tenantId, projectId: v.projectId, cycleId: v.cycleId, n, kind: v.kind, doc: v.doc, summary: v.summary.slice(0, 400), reason: v.reason?.trim().slice(0, 2000) || null, byName: v.by.slice(0, 120) });
  return n;
}

/** Lo vigente: la última versión de la estrategia. Nulo en las antiguas, que se aprobaron sin documento. */
export async function currentDoc(tenantId: string, cycleId: string, tx: Pick<StrategyTx, 'select'> = db): Promise<{ n: number; doc: StrategyDoc } | null> {
  const [v] = await tx.select({ n: seoStrategyVersions.n, doc: seoStrategyVersions.doc }).from(seoStrategyVersions).where(and(eq(seoStrategyVersions.tenantId, tenantId), eq(seoStrategyVersions.cycleId, cycleId))).orderBy(desc(seoStrategyVersions.n)).limit(1);
  return v ?? null;
}

/** Apuesta mínima de una línea sin documento: dice lo que consta y no inventa el resto. */
export function betOfLine(l: Pick<SeoCycleLine, 'playbook' | 'params' | 'hoursBudget' | 'masterItemId' | 'carriedFrom'>): StrategyBet {
  const pb = PLAYBOOKS[l.playbook as PlaybookKey];
  return { key: l.playbook, playbook: l.playbook, params: l.params, title: pb?.label ?? 'Apuesta', why: '', evidence: [], how: [], brainDoes: '', personDoes: '', checkedBy: '', topics: [], hours: Number(l.hoursBudget), expect: { mode: 'sin_base', metric: '', low: null, mid: null, high: null, unit: '', byDays: null, text: 'Sin previsión guardada.', assumptions: [] }, signals: [], changeIf: '', masterItemId: l.masterItemId, carriedFrom: l.carriedFrom };
}
/** Documento mínimo de una estrategia aprobada antes de guardar versiones. */
export function docOfCycle(c: SeoCycle, lines: SeoCycleLine[]): StrategyDoc {
  const bets = lines.map(betOfLine);
  const total = c.monthlyHours == null ? null : Number(c.monthlyHours) * c.periodMonths;
  return {
    schema: 1, name: c.name, startsOn: c.startsOn, endsOn: c.endsOn, months: c.periodMonths, caseKey: 'sin_datos', caseWhy: 'Se aprobó antes de guardar propuestas.', summary: c.thesis ?? '', goal: null, baseline: [], bets, spare: [], not: [], areas: [], needs: [], risks: [], changeIf: [], recommendations: [],
    hours: { monthly: c.monthlyHours == null ? null : Number(c.monthlyHours), total, bets: Math.round(bets.reduce((a, b) => a + b.hours, 0) * 10) / 10, reserve: total == null ? 0 : Math.round(total * c.reservePct) / 100, recommendations: 0 },
    cost: { aiUsd: null, dataUsd: null, note: '' }, learning: [], generatedAt: c.createdAt.toISOString()
  };
}
