import 'server-only';
// Google Ads · Cartera y Hoy con el lenguaje del panel de la cuenta (4 dic 2026): la carga de las cifras de la cartera en
// un periodo y en el anterior. Función interna (no es una acción): la página ya comprobó el permiso «view».
//  - Sin llamadas a Google, sin IA y sin escribir nada: solo lee lo que ya se descarga.
//  - DOS consultas agrupadas para toda la cartera (nunca una por cuenta): lo de cada cuenta por día (`ads_daily_campaign`)
//    y sus días con cobertura completa (`ads_daily_coverage`, `complete = true`). Las dos filtran por `tenantId` ADEMÁS de
//    por las cuentas: con el tenant equivocado no sale ni una fila.
//  - El cálculo (sumas, ratios, totales por moneda, serie diaria) vive en lib/ads/cartera-rules.ts, puro y con pruebas.
//  - Cifras maduras (R2): cada cuenta resuelve lo pedido (últimos N días, mes o fechas a mano) con su propio «hoy» y sin
//    los 2 últimos días, igual que en su ficha (`carteraMaturity`). Sin zona horaria guardada, usa la de la agencia.
//  - Las cuentas que aún no tienen ningún día maduro en lo pedido no se consultan: salen como pendientes, no con un 0.
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsDailyCampaign, adsDailyCoverage } from '@/lib/db/schema';
import { accountViews } from '@/lib/ads/access';
import { parsePeriod, type Period, type PeriodKey } from '@/lib/ads/datos';
import type { PeriodQuery, RawPeriodQuery } from '@/lib/ads/periodo';
import { zonedParts } from '@/lib/ads/rules';
import { carteraMaturity } from '@/lib/ads/cartera-maturity';
import { matureCarteraFigures, type CarteraAccountRef, type CarteraDailyRow, type CarteraFigures } from '@/lib/ads/cartera-rules';

/** La zona de la agencia: el «hoy» del selector de la Cartera y el de las cuentas sin zona horaria guardada. */
const CARTERA_TZ = 'Europe/Madrid';

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

/** Hoy (AAAA-MM-DD) en la zona de la agencia: tope del selector de fechas de la Cartera. */
export function carteraToday(now: Date = new Date()): string {
  return zonedParts(now, CARTERA_TZ).date;
}

/**
 * El periodo pedido en la Cartera a partir de lo que trae la URL (ya limpio con `periodQuery`), para el selector. No lleva
 * el recorte de cifras maduras: ese lo aplica `carteraPeriod` cuenta a cuenta.
 */
export function carteraPeriodOf(q: PeriodQuery, now: Date = new Date()): Period {
  return parsePeriod(q, carteraToday(now));
}

type RequestedPeriod = Pick<Period, 'from' | 'to' | 'prevFrom' | 'prevTo' | 'days'> & { key?: PeriodKey; compare?: boolean };

/**
 * Lo pedido como parámetros de URL. Una opción rápida o un mes viaja como opción y no como fechas, para que cada cuenta la
 * resuelva con su «hoy»; las fechas a mano (o un periodo sin `key`) se conservan tal cual.
 */
function requestedQuery(period: RequestedPeriod): RawPeriodQuery {
  const q: RawPeriodQuery = period.key && period.key !== 'custom' ? { p: period.key } : { desde: period.from, hasta: period.to };
  return period.compare === false ? { ...q, comparar: '0' } : q;
}

/**
 * Las cifras maduras del periodo y del anterior de las cuentas dadas (o, sin lista, de las cuentas seguidas del tenant). Si
 * falla, lanza: quien llama decide cómo decirlo (la Cartera y Hoy lo aíslan con `.catch` y siguen pintando el resto).
 * `period` es lo pedido, sin recortar. Con `compare: false` no se lee el periodo anterior.
 */
export async function carteraPeriod(
  tenantId: string,
  period: RequestedPeriod,
  accounts?: CarteraAccountRef[],
  now: Date = new Date()
): Promise<CarteraFigures> {
  const list: CarteraAccountRef[] = accounts ?? (await accountViews(tenantId)).filter((a) => a.tracked).map((a) => ({ id: a.id, currency: a.currency, timeZone: a.timeZone }));
  const todayOf = new Map<string, string>();
  for (const a of list) todayOf.set(a.id, zonedParts(now, a.timeZone || CARTERA_TZ).date);
  const maturity = carteraMaturity(requestedQuery(period), carteraToday(now), todayOf);
  const { span } = maturity;
  // Sin cuentas, o con todas pendientes, no hay nada que leer.
  if (!span) return matureCarteraFigures(list, [], new Map(), maturity);
  const readyIds = Array.from(maturity.readyRanges.keys());
  const [daily, coverage] = await Promise.all([
    db
      .select({
        accountId: adsDailyCampaign.accountId,
        day: adsDailyCampaign.day,
        cost: sql<string>`sum(${adsDailyCampaign.cost})`,
        impressions: sql<string>`sum(${adsDailyCampaign.impressions})`,
        clicks: sql<string>`sum(${adsDailyCampaign.clicks})`,
        conversions: sql<string>`sum(coalesce(${adsDailyCampaign.conversions}, 0))`
      })
      .from(adsDailyCampaign)
      .where(and(eq(adsDailyCampaign.tenantId, tenantId), inArray(adsDailyCampaign.accountId, readyIds), gte(adsDailyCampaign.day, span.from), lte(adsDailyCampaign.day, span.to)))
      .groupBy(adsDailyCampaign.accountId, adsDailyCampaign.day),
    db
      .select({ accountId: adsDailyCoverage.accountId, day: adsDailyCoverage.day })
      .from(adsDailyCoverage)
      .where(and(eq(adsDailyCoverage.tenantId, tenantId), inArray(adsDailyCoverage.accountId, readyIds), gte(adsDailyCoverage.day, span.from), lte(adsDailyCoverage.day, span.to), eq(adsDailyCoverage.complete, true)))
  ]);
  const rows: CarteraDailyRow[] = daily.map((r) => ({ accountId: r.accountId, day: r.day, cost: n(r.cost), impressions: n(r.impressions), clicks: n(r.clicks), conversions: n(r.conversions) }));
  const covered = new Map<string, Set<string>>();
  for (const c of coverage) (covered.get(c.accountId) ?? covered.set(c.accountId, new Set()).get(c.accountId)!).add(c.day);
  return matureCarteraFigures(list, rows, covered, maturity);
}
