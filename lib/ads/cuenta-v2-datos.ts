import 'server-only';
// Google Ads v2 · lecturas propias de las pantallas de una cuenta (Resumen, Por qué, Campañas y Búsquedas). Solo lo que no
// daban las cargas de siempre: búsquedas sumadas por texto, reparto con y sin marca, y los días que aún no cuentan (hoy, por
// la lectura por horas ya guardada). Quien llama ya comprobó el permiso. Sin llamadas a Google.
import { and, asc, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsBudgets, adsCampaigns, adsDailyCampaign, adsHourlyCampaign, adsTermDaily } from '@/lib/db/schema';
import { fichaFor } from '@/lib/ads/audit';
import { terminosDesde } from '@/lib/ads/backfill';
import { classifyTerm } from '@/lib/ads/audit-rules';
import { redCampana, tramos, type MesEnCurso, type Tramo } from '@/lib/ads/cuenta-v2';
import { coveredDaysByAccount, dailyTotalsByAccount } from '@/lib/ads/findings-store';
import { changeRowText } from '@/lib/ads/glossary';
import { diasSinContar, lecturaDe, type CifrasDia, type DiaReciente, type HoyCuenta, type Lectura } from '@/lib/ads/dias-frescos';
import { maturePeriod } from '@/lib/ads/periodo';
import { previsionDelMes } from '@/lib/ads/prevision-mes';
import { loadAccountData } from '@/lib/ads/revision';
import type { TipoCuenta } from '@/lib/ads/cuenta-v2';
import { addDays, daysBetween, zonedParts } from '@/lib/ads/rules';
import { getAccount, getSyncState } from '@/lib/ads/store';
import * as rs from '@/lib/ads/revision-store';
import * as ts from '@/lib/ads/term-store';

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
type Rango = { from: string; to: string };

export type Termino = { norm: string; texto: string; clics: number; gasto: number; resultados: number; clase: 'marca' | 'competidor' | 'generico' };
export type TerminosPeriodo = {
  lista: Termino[];
  /** ¿Las búsquedas descargadas cubren todo el periodo? Si no, no se afirma nada de lo que falta. */
  cubierto: boolean;
  ultimoDia: string | null;
  /** Marca de la ficha; vacía = no se puede separar lo que lleva el nombre de la marca. */
  marcas: string[];
  hayCompetidores: boolean;
};

/** Las búsquedas de un periodo, una fila por texto. Solo la red de Búsqueda: de Pmax Google enseña una parte. */
export async function terminosPeriodo(tenantId: string, accountId: string, r: Rango, now: Date = new Date()): Promise<TerminosPeriodo | null> {
  const [acc] = await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.id, accountId)));
  if (!acc) return null;
  const [rows, st, ficha, desde] = await Promise.all([
    db
      .select({ norm: adsTermDaily.termNorm, texto: sql<string>`min(${adsTermDaily.term})`, clics: sql<string>`sum(${adsTermDaily.clicks})`, gasto: sql<string>`sum(${adsTermDaily.cost})`, conv: sql<string>`sum(${adsTermDaily.conversions})` })
      .from(adsTermDaily)
      .where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId), eq(adsTermDaily.source, 'busqueda'), gte(adsTermDaily.day, r.from), lte(adsTermDaily.day, r.to)))
      .groupBy(adsTermDaily.termNorm),
    ts.termAccount(tenantId, accountId),
    fichaFor(tenantId, acc, now),
    terminosDesde(tenantId, accountId)
  ]);
  const marcas = (ficha?.brands ?? []).filter((b) => b.trim().length >= 4);
  return {
    lista: rows.map((x) => ({ norm: x.norm, texto: x.texto, clics: n(x.clics), gasto: n(x.gasto), resultados: n(x.conv), clase: classifyTerm(x.norm, marcas, ficha?.competitors ?? []) })).sort((a, b) => b.gasto - a.gasto),
    cubierto: Boolean(desde && desde <= r.from && st?.lastDataDate && st.lastDataDate >= r.to),
    ultimoDia: st?.lastDataDate ?? null,
    marcas,
    hayCompetidores: Boolean(ficha?.competitors.length)
  };
}

export type Origen = { tramos: Tramo[]; total: number; sinMarcaPorque: string | null };
/** De dónde vienen los resultados del periodo: Búsqueda sin marca y con marca, Pmax y lo demás. */
export async function origenResultados(tenantId: string, accountId: string, r: Rango, terminos: TerminosPeriodo | null): Promise<Origen> {
  const rows = await db
    .select({ canal: adsCampaigns.channelType, conv: sql<string>`coalesce(sum(${adsDailyCampaign.conversions}), 0)` })
    .from(adsDailyCampaign)
    .innerJoin(adsCampaigns, eq(adsCampaigns.id, adsDailyCampaign.campaignId))
    .where(and(eq(adsDailyCampaign.tenantId, tenantId), eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, r.from), lte(adsDailyCampaign.day, r.to)))
    .groupBy(adsCampaigns.channelType);
  const de = (red: ReturnType<typeof redCampana>) => rows.filter((x) => redCampana(x.canal) === red).reduce((s, x) => s + n(x.conv), 0);
  const porque = !terminos?.marcas.length ? 'La ficha del cliente no dice cuál es su marca.' : !terminos.cubierto ? 'Faltan búsquedas por descargar en este periodo.' : null;
  const marca = porque ? null : terminos!.lista.filter((t) => t.clase === 'marca').reduce((s, t) => s + t.resultados, 0);
  const x = { busqueda: de('busqueda'), marca, pmax: de('pmax'), otras: de('otras') };
  return { tramos: tramos(x), total: x.busqueda + x.pmax + x.otras, sinMarcaPorque: x.busqueda > 0 ? porque : null };
}

export type MesResumen = { mes: string; enCurso: MesEnCurso; previstos: number | null };
/** El mes en curso con días maduros y la misma previsión que enseña la pantalla Mes (`previsionDelMes`). */
export async function mesResumen(tenantId: string, accountId: string, today: string): Promise<MesResumen> {
  const mes = `${today.slice(0, 8)}01`;
  const ef = maturePeriod({ p: 'mes' }, today).effective;
  const cuenta = await getAccount(tenantId, accountId);
  const fc = cuenta ? previsionDelMes(await loadAccountData(tenantId, cuenta, new Date()), mes) : null;
  const previstos = fc?.ok ? fc.probable : null;
  if (!ef) return { mes, enCurso: null, previstos };
  const [dias, cubiertos] = await Promise.all([dailyTotalsByAccount([accountId], ef.from, ef.to, tenantId), coveredDaysByAccount([accountId], ef.from, ef.to, tenantId)]);
  const maduros = daysBetween(ef.from, ef.to) + 1;
  // Un día sin descargar no es un cero: sin todos los días no se da la cifra del mes.
  if ((cubiertos.get(accountId)?.size ?? 0) < maduros) return { mes, enCurso: null, previstos };
  const diasMes = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
  return { mes, enCurso: { resultados: dias.reduce((s, d) => s + d.conversions, 0), diasMaduros: maduros, diasMes, hasta: ef.to }, previstos };
}

export type DiaCifras = { day: string; gasto: number | null; resultados: number | null };
/**
 * Los días anteriores a hoy que aún no cuentan. De uno sin cerrar se dan las cifras que haya, marcadas; de uno cerrado sin
 * filas, un 0 de verdad.
 */
export async function diasRecientes(tenantId: string, accountId: string, today: string): Promise<DiaReciente[]> {
  const lista = diasSinContar(today).filter((d) => d < today);
  if (!lista.length) return [];
  const [desde, hasta] = [lista[0], lista[lista.length - 1]];
  const [dias, cubiertos] = await Promise.all([dailyTotalsByAccount([accountId], desde, hasta, tenantId), coveredDaysByAccount([accountId], desde, hasta, tenantId)]);
  return lista.map((d) => {
    const cerrado = cubiertos.get(accountId)?.has(d) ?? false;
    const x = dias.find((y) => y.day === d);
    return { day: d, cerrado, cifras: x ? { gasto: x.cost, clics: x.clicks, resultados: x.conversions } : cerrado ? { gasto: 0, clics: 0, resultados: 0 } : null };
  });
}

const HOY = {
  gasto: sql<string>`coalesce(sum(${adsHourlyCampaign.cost}), 0)`,
  clics: sql<string>`coalesce(sum(${adsHourlyCampaign.clicks}), 0)`,
  resultados: sql<string>`coalesce(sum(${adsHourlyCampaign.conversions}), 0)`
};
const cifrasDe = (r: Record<keyof CifrasDia, string>): CifrasDia => ({ gasto: n(r.gasto), clics: n(r.clics), resultados: n(r.resultados) });
const ZONA = 'Europe/Madrid';

/** Hoy en una cuenta: la suma de las horas ya leídas (la misma de Datos, por horas) y cuándo se leyeron. */
export async function hoyDeCuenta(tenantId: string, cuenta: { id: string; timeZone: string | null }, now: Date = new Date()): Promise<Lectura & { cifras: CifrasDia | null }> {
  const tz = cuenta.timeZone || ZONA;
  const [[r], estado] = await Promise.all([
    db
      .select({ ...HOY, filas: sql<string>`count(*)`, at: sql<string | null>`extract(epoch from max(${adsHourlyCampaign.syncedAt}) AT TIME ZONE 'UTC')::text` })
      .from(adsHourlyCampaign)
      .where(and(eq(adsHourlyCampaign.tenantId, tenantId), eq(adsHourlyCampaign.accountId, cuenta.id), eq(adsHourlyCampaign.day, zonedParts(now, tz).date))),
    getSyncState(tenantId, cuenta.id, 'latido')
  ]);
  return { ...lecturaDe(estado, now, tz, r?.at ? new Date(Number(r.at) * 1000) : null), cifras: r && n(r.filas) > 0 ? cifrasDe(r) : null };
}

type CuentaCartera = { id: string; currency: string | null; accountType: TipoCuenta; timeZone: string | null; /** Su última lectura por horas, si está al día. */ lecturaAt: string | null };
/** Hoy en toda la cartera con una sola consulta. Solo entran las cuentas con una lectura de hoy al día. */
export async function hoyDeCartera(tenantId: string, cuentas: readonly CuentaCartera[], now: Date = new Date()): Promise<HoyCuenta[]> {
  const conLectura = cuentas.flatMap((c) => {
    const tz = c.timeZone || ZONA;
    const day = zonedParts(now, tz).date;
    return c.lecturaAt && zonedParts(new Date(c.lecturaAt), tz).date === day ? [{ ...c, at: c.lecturaAt, day }] : [];
  });
  if (!conLectura.length) return [];
  const rows = await db
    .select({ accountId: adsHourlyCampaign.accountId, day: adsHourlyCampaign.day, ...HOY })
    .from(adsHourlyCampaign)
    .where(and(eq(adsHourlyCampaign.tenantId, tenantId), inArray(adsHourlyCampaign.accountId, conLectura.map((c) => c.id)), inArray(adsHourlyCampaign.day, [...new Set(conLectura.map((c) => c.day))])))
    .groupBy(adsHourlyCampaign.accountId, adsHourlyCampaign.day);
  return conLectura.map((c) => {
    const r = rows.find((x) => x.accountId === c.id && x.day === c.day);
    return { moneda: c.currency, tipo: c.accountType, at: c.at, cifras: r ? cifrasDe(r) : null };
  });
}

export type CambioLinea = { at: string; actor: string; texto: string };
/** Los cambios del historial de Google Ads en un periodo, en castellano y sin el correo de quien los hizo. */
export async function cambiosPeriodo(tenantId: string, accountId: string, r: Rango): Promise<CambioLinea[]> {
  const rows = await rs.changesBetween(tenantId, accountId, new Date(`${r.from}T00:00:00Z`), new Date(`${addDays(r.to, 1)}T00:00:00Z`));
  return rows.map((c) => ({ at: c.changeAt.toISOString(), actor: c.actorClass, texto: changeRowText(c.resourceType, c.operation, c.changedFields) }));
}

export type CampanaEstado = { id: string; nombre: string; canal: string | null; activa: boolean; alDia: number | null };
/** Las campañas que existen hoy, con su presupuesto diario (null si es de periodo cerrado o no se sabe). */
export async function campanasHoy(tenantId: string, accountId: string): Promise<CampanaEstado[]> {
  const rows = await db
    .select({ id: adsCampaigns.nativeId, nombre: adsCampaigns.name, canal: adsCampaigns.channelType, status: adsCampaigns.status, importe: adsBudgets.amount, periodo: adsBudgets.period })
    .from(adsCampaigns)
    .leftJoin(adsBudgets, and(eq(adsBudgets.tenantId, tenantId), eq(adsBudgets.accountId, adsCampaigns.accountId), eq(adsBudgets.nativeId, adsCampaigns.budgetNativeId)))
    .where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, accountId), ne(adsCampaigns.status, 'REMOVED')))
    .orderBy(asc(adsCampaigns.name));
  return rows.map((r) => ({ id: r.id, nombre: r.nombre ?? r.id, canal: r.canal, activa: r.status === 'ENABLED', alDia: r.importe && r.periodo !== 'CUSTOM_PERIOD' ? n(r.importe) : null }));
}
