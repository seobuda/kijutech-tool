import 'server-only';
// Google Ads · Cartera y Hoy con el lenguaje del panel de la cuenta (4 dic 2026): la carga de las cifras de la cartera en
// un periodo y en el anterior. Función interna (no es una acción): la página ya comprobó el permiso «view».
//  - Sin llamadas a Google, sin IA y sin escribir nada: solo lee lo que ya se descarga.
//  - DOS consultas agrupadas para toda la cartera (nunca una por cuenta): lo de cada cuenta por día (`ads_daily_campaign`)
//    y sus días con cobertura completa (`ads_daily_coverage`, `complete = true`). Las dos filtran por `tenantId` ADEMÁS de
//    por las cuentas: con el tenant equivocado no sale ni una fila.
//  - El cálculo (sumas, ratios, totales por moneda, serie diaria) vive en lib/ads/cartera-rules.ts, puro y con pruebas.
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsDailyCampaign, adsDailyCoverage } from '@/lib/db/schema';
import { accountViews } from '@/lib/ads/access';
import { parsePeriod, type Period } from '@/lib/ads/datos';
import type { PeriodQuery } from '@/lib/ads/periodo';
import { zonedParts } from '@/lib/ads/rules';
import { carteraFigures, type CarteraAccountRef, type CarteraDailyRow, type CarteraFigures } from '@/lib/ads/cartera-rules';

/** La cartera no tiene una sola zona horaria: el «hoy» del periodo es el de la agencia (como el resto de la Cartera). */
const CARTERA_TZ = 'Europe/Madrid';

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

/** Hoy (AAAA-MM-DD) en la zona de la agencia: tope del selector de fechas de la Cartera. */
export function carteraToday(now: Date = new Date()): string {
  return zonedParts(now, CARTERA_TZ).date;
}

/** El periodo de la Cartera a partir de lo que trae la URL (ya limpio con `periodQuery`). */
export function carteraPeriodOf(q: PeriodQuery, now: Date = new Date()): Period {
  return parsePeriod(q, carteraToday(now));
}

/**
 * Las cifras del periodo y del anterior de las cuentas dadas (o, sin lista, de las cuentas seguidas del tenant). Si falla,
 * lanza: quien llama decide cómo decirlo (la Cartera y Hoy lo aíslan con `.catch` y siguen pintando el resto).
 */
export async function carteraPeriod(tenantId: string, period: Pick<Period, 'from' | 'to' | 'prevFrom' | 'prevTo' | 'days'>, accounts?: CarteraAccountRef[]): Promise<CarteraFigures> {
  const range = { from: period.from, to: period.to, prevFrom: period.prevFrom, prevTo: period.prevTo, days: period.days };
  const list: CarteraAccountRef[] = accounts ?? (await accountViews(tenantId)).filter((a) => a.tracked).map((a) => ({ id: a.id, currency: a.currency }));
  const ids = list.map((a) => a.id);
  if (!ids.length) return carteraFigures([], [], new Map(), range);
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
      .where(and(eq(adsDailyCampaign.tenantId, tenantId), inArray(adsDailyCampaign.accountId, ids), gte(adsDailyCampaign.day, range.prevFrom), lte(adsDailyCampaign.day, range.to)))
      .groupBy(adsDailyCampaign.accountId, adsDailyCampaign.day),
    db
      .select({ accountId: adsDailyCoverage.accountId, day: adsDailyCoverage.day })
      .from(adsDailyCoverage)
      .where(and(eq(adsDailyCoverage.tenantId, tenantId), inArray(adsDailyCoverage.accountId, ids), gte(adsDailyCoverage.day, range.prevFrom), lte(adsDailyCoverage.day, range.to), eq(adsDailyCoverage.complete, true)))
  ]);
  const rows: CarteraDailyRow[] = daily.map((r) => ({ accountId: r.accountId, day: r.day, cost: n(r.cost), impressions: n(r.impressions), clicks: n(r.clicks), conversions: n(r.conversions) }));
  const covered = new Map<string, Set<string>>();
  for (const c of coverage) (covered.get(c.accountId) ?? covered.set(c.accountId, new Set()).get(c.accountId)!).add(c.day);
  return carteraFigures(list, rows, covered, range);
}
