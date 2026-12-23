import 'server-only';
// Google Ads v2 · cargas de Búsquedas (de una cuenta y de todas). Consultas agrupadas: el número de lecturas no crece con el
// número de cuentas. Quien llama ya comprobó el permiso. Sin llamadas a Google ni a la IA.
import { and, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsDailyCampaign, adsTermAccounts, adsTermBatches, adsTermDaily, adsTermProposals, adsTerms } from '@/lib/db/schema';
import { fichaFor } from '@/lib/ads/audit';
import { classifyTerm } from '@/lib/ads/audit-rules';
import { familias, palabraDe, plano, porMoneda, sinResultado, MAX_SIN_RESULTADO, MIN_GASTO_BUSQUEDA, type BusquedaIn, type Familia, type PropuestaIn } from '@/lib/ads/familias';

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
type Rango = { from: string; to: string };

/** Lo pendiente de decidir de los lotes abiertos, de una cuenta o de todas las seguidas. */
async function pendientes(tenantId: string, accountId?: string, ids?: string[]): Promise<PropuestaIn[]> {
  const rows = await db
    .select({ id: adsTermProposals.id, accountId: adsTermProposals.accountId, motive: adsTermProposals.motive, text: adsTermProposals.text, evidence: adsTermProposals.evidence, normas: adsTermProposals.termNorms, gasto: adsTermProposals.cost })
    .from(adsTermProposals)
    .innerJoin(adsTermBatches, eq(adsTermBatches.id, adsTermProposals.batchId))
    .innerJoin(adsAccounts, eq(adsAccounts.id, adsTermProposals.accountId))
    .where(and(eq(adsTermProposals.tenantId, tenantId), eq(adsTermBatches.tenantId, tenantId), eq(adsTermBatches.status, 'abierto'), eq(adsTermProposals.kind, 'negativa'), eq(adsTermProposals.decision, 'pendiente'), isNull(adsTermProposals.appliedAt), ids ? inArray(adsTermProposals.id, ids) : undefined, accountId ? eq(adsTermProposals.accountId, accountId) : eq(adsAccounts.tracked, true)));
  return rows.map((r) => ({ id: r.id, accountId: r.accountId, motive: r.motive, text: r.text, reason: String((r.evidence as { reason?: unknown } | null)?.reason ?? ''), normas: r.normas ?? [], gasto: n(r.gasto) }));
}

/** Todas las búsquedas que tocan a esas propuestas (las propuestas y las que llevan la misma palabra), por cuenta. */
async function busquedasDe(tenantId: string, ps: readonly PropuestaIn[], r: Rango): Promise<Map<string, BusquedaIn[]>> {
  const out = new Map<string, BusquedaIn[]>();
  if (!ps.length) return out;
  const normas = [...new Set(ps.flatMap((p) => p.normas))].slice(0, 20_000);
  const palabras = [...new Set(ps.flatMap((p) => palabraDe(p) ?? []).map(plano))];
  const conPalabra = palabras.map((w) => sql`(' ' || ${adsTermDaily.termNorm} || ' ') like ${`% ${w.replace(/[\\%_]/g, '\\$&')} %`}`);
  const filtro = or(...(normas.length ? [inArray(adsTermDaily.termNorm, normas)] : []), ...conPalabra);
  if (!filtro) return out;
  const rows = await db
    .select({ accountId: adsTermDaily.accountId, norm: adsTermDaily.termNorm, texto: sql<string>`min(${adsTermDaily.term})`, clics: sql<string>`sum(${adsTermDaily.clicks})`, gasto: sql<string>`sum(${adsTermDaily.cost})`, conv: sql<string>`sum(${adsTermDaily.conversions})` })
    .from(adsTermDaily)
    .where(and(eq(adsTermDaily.tenantId, tenantId), inArray(adsTermDaily.accountId, [...new Set(ps.map((p) => p.accountId))]), eq(adsTermDaily.source, 'busqueda'), gte(adsTermDaily.day, r.from), lte(adsTermDaily.day, r.to), filtro))
    .groupBy(adsTermDaily.accountId, adsTermDaily.termNorm);
  for (const x of rows) out.set(x.accountId, [...(out.get(x.accountId) ?? []), { norm: x.norm, texto: x.texto, clics: n(x.clics), gasto: n(x.gasto), resultados: n(x.conv) }]);
  return out;
}

export type Medias = { porResultado: number | null; clicsPorResultado: number | null; cpc: number | null };
/** Medias del periodo: lo que cuesta un resultado en toda la cuenta y, en Búsqueda, los clics por resultado y el clic. */
async function mediasDe(tenantId: string, ids: readonly string[], r: Rango): Promise<Map<string, Medias>> {
  if (!ids.length) return new Map();
  const rows = await db
    .select({ accountId: adsDailyCampaign.accountId, canal: adsCampaigns.channelType, gasto: sql<string>`sum(${adsDailyCampaign.cost})`, clics: sql<string>`sum(${adsDailyCampaign.clicks})`, conv: sql<string>`sum(${adsDailyCampaign.conversions})` })
    .from(adsDailyCampaign)
    .innerJoin(adsCampaigns, eq(adsCampaigns.id, adsDailyCampaign.campaignId))
    .where(and(eq(adsDailyCampaign.tenantId, tenantId), inArray(adsDailyCampaign.accountId, [...ids]), gte(adsDailyCampaign.day, r.from), lte(adsDailyCampaign.day, r.to)))
    .groupBy(adsDailyCampaign.accountId, adsCampaigns.channelType);
  return new Map(
    ids.map((id) => {
      const de = rows.filter((x) => x.accountId === id);
      const t = (xs: typeof de, k: 'gasto' | 'clics' | 'conv') => xs.reduce((s, x) => s + n(x[k]), 0);
      const b = de.filter((x) => x.canal === 'SEARCH');
      return [id, { porResultado: t(de, 'conv') >= 0.5 ? t(de, 'gasto') / t(de, 'conv') : null, clicsPorResultado: t(b, 'conv') >= 0.5 ? t(b, 'clics') / t(b, 'conv') : null, cpc: t(b, 'clics') > 0 ? t(b, 'gasto') / t(b, 'clics') : null }];
    })
  );
}

export type Excluida = { norm: string; motive: string | null };
/** Búsquedas que ya están excluidas en Google Ads, según la última descarga. */
export async function excluidasDe(tenantId: string, accountId: string): Promise<Excluida[]> {
  return db.select({ norm: adsTerms.termNorm, motive: adsTerms.motive }).from(adsTerms).where(and(eq(adsTerms.tenantId, tenantId), eq(adsTerms.accountId, accountId), eq(adsTerms.excluded, true))).orderBy(adsTerms.termNorm);
}

export async function familiasCuenta(tenantId: string, accountId: string, r: Rango): Promise<{ familias: Familia[]; medias: Medias }> {
  const ps = await pendientes(tenantId, accountId);
  const [b, m] = await Promise.all([busquedasDe(tenantId, ps, r), mediasDe(tenantId, [accountId], r)]);
  return { familias: familias(ps, b), medias: m.get(accountId)! };
}

/** Las familias de unas propuestas concretas, con todas sus búsquedas: lo que el servidor mira antes de anotar una exclusión. */
export async function familiasDePropuestas(tenantId: string, accountId: string, ids: string[], r: Rango): Promise<Familia[]> {
  const ps = await pendientes(tenantId, accountId, ids);
  return familias(ps, await busquedasDe(tenantId, ps, r));
}

export type DineroSinResultado = { moneda: string | null; accountId: string; cuantas: number; gasto: number; propuesto: number };
export type FamiliasCartera = { familias: Familia[]; medias: Map<string, Medias>; /** Una por moneda, con la moneda de más cuentas primero. */ dinero: DineroSinResultado[]; sinBusquedas: string[] };

export async function familiasCartera(tenantId: string, r: Rango, now: Date = new Date()): Promise<FamiliasCartera> {
  const ps = await pendientes(tenantId);
  const ids = [...new Set(ps.map((p) => p.accountId))];
  const [b, medias, dinero, sin] = await Promise.all([busquedasDe(tenantId, ps, r), mediasDe(tenantId, ids, r), dondeEstaElDinero(tenantId, r, now), sinDescargar(tenantId)]);
  return { familias: familias(ps, b), medias, dinero: dinero.map((x) => ({ ...x, propuesto: ps.filter((p) => p.accountId === x.accountId).reduce((s, p) => s + p.gasto, 0) })), sinBusquedas: sin };
}

async function sinDescargar(tenantId: string): Promise<string[]> {
  const rows = await db
    .select({ id: adsAccounts.id })
    .from(adsAccounts)
    .leftJoin(adsTermAccounts, and(eq(adsTermAccounts.accountId, adsAccounts.id), eq(adsTermAccounts.tenantId, tenantId)))
    .where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.tracked, true), isNull(adsTermAccounts.lastDataDate)));
  return rows.map((x) => x.id);
}

/** Por moneda, la cuenta cuyas búsquedas generales gastan más sin un solo resultado. Marca y competencia salen de su ficha. */
async function dondeEstaElDinero(tenantId: string, r: Rango, now: Date): Promise<Omit<DineroSinResultado, 'propuesto'>[]> {
  // Las 20 de más gasto de CADA cuenta: un tope común se podría llenar con las de una sola moneda (o una sola cuenta).
  const q = db
    .select({
      accountId: adsTermDaily.accountId, norm: adsTermDaily.termNorm, texto: sql<string>`min(${adsTermDaily.term})`.as('texto'), clics: sql<string>`sum(${adsTermDaily.clicks})`.as('clics'), gasto: sql<string>`sum(${adsTermDaily.cost})`.as('gasto'),
      puesto: sql<number>`row_number() over (partition by ${adsTermDaily.accountId} order by sum(${adsTermDaily.cost}) desc)`.as('puesto')
    })
    .from(adsTermDaily)
    .innerJoin(adsAccounts, and(eq(adsAccounts.id, adsTermDaily.accountId), eq(adsAccounts.tracked, true)))
    .leftJoin(adsTerms, and(eq(adsTerms.accountId, adsTermDaily.accountId), eq(adsTerms.termNorm, adsTermDaily.termNorm)))
    .where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.source, 'busqueda'), gte(adsTermDaily.day, r.from), lte(adsTermDaily.day, r.to), sql`coalesce(${adsTerms.excluded}, false) = false`))
    .groupBy(adsTermDaily.accountId, adsTermDaily.termNorm)
    .having(sql`sum(${adsTermDaily.conversions}) < 0.05 and sum(${adsTermDaily.cost}) >= ${MIN_GASTO_BUSQUEDA}`)
    .as('q');
  const [rows, cuentas] = await Promise.all([db.select().from(q).where(lte(q.puesto, 20)).orderBy(q.accountId, q.puesto), db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.tracked, true)))]);
  const por = new Map<string, BusquedaIn[]>();
  for (const x of rows) por.set(x.accountId, [...(por.get(x.accountId) ?? []), { norm: x.norm, texto: x.texto, clics: n(x.clics), gasto: n(x.gasto), resultados: 0 }]);
  const total = (id: string) => (por.get(id) ?? []).slice(0, MAX_SIN_RESULTADO).reduce((s, x) => s + x.gasto, 0);
  const mejores = await Promise.all(
    porMoneda(cuentas, (c) => c.currency).map(async ({ moneda, lista }) => {
      // Solo las tres candidatas con más gasto de cada moneda necesitan su ficha: no crece con la cartera.
      const top = lista.filter((c) => por.has(c.id)).sort((a, b) => total(b.id) - total(a.id)).slice(0, 3);
      const vistas = await Promise.all(
        top.map(async (c) => {
          const ficha = await fichaFor(tenantId, c, now);
          const xs = sinResultado(por.get(c.id)!.map((x) => ({ ...x, clase: classifyTerm(x.norm, ficha?.brands ?? [], ficha?.competitors ?? []) })), new Set());
          return { moneda, accountId: c.id, cuantas: xs.length, gasto: xs.reduce((s, x) => s + x.gasto, 0) };
        })
      );
      return vistas.filter((x) => x.cuantas > 0).sort((a, b) => b.gasto - a.gasto).slice(0, 1);
    })
  );
  return mejores.flat();
}
