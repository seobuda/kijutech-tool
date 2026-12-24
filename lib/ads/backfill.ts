import 'server-only';

// Módulo Google Ads · relleno de fondo (24 dic 2026). SOLO LECTURA de Google Ads. Trabajo «ads.relleno».
//
// Completa hacia atrás lo que la descarga diaria no trae: en una cuenta nueva, 28 días por horas y 92 de grupos, palabras y anuncios;
// en todas, 13 meses de búsquedas y palabras clave. Reglas (el cálculo de tramos, en backfill-rules.ts):
//  - una cuenta y un tramo cada vez (máximo 31 días y 50.000 filas en memoria), primero lo urgente de las cuentas nuevas;
//  - lo antiguo va con la clase de cupo «fondo» y su tope propio (300 al día); lo urgente de una cuenta nueva, con la «diaria»;
//  - sin cupo no se mueve el cursor (si lo gastado es solo el de fondo, sigue con lo urgente de otras cuentas nuevas);
//    un fallo se reintenta tres veces y luego al día siguiente. No cuenta como fallo de
//    ninguna fuente: es un extra, y la salud de la cuenta la dan las descargas de cada día;
//  - solo guarda filas. No evalúa reglas, no crea lotes ni avisos y no usa IA ni embeddings. El lote de términos empieza donde
//    empezó su propia descarga (terms.ts, `historyFrom`) y de lo anterior solo usa las conversiones, para proteger.
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsCampaigns, adsDailyAd, adsDailyAdGroup, adsDailyKeyword, adsHourlyCampaign, adsTermDaily, type AdsAccount } from '@/lib/db/schema';
import { AdsApiError, runQuery, type AdsConnection, type QuotaOpts } from '@/lib/ads/client';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { BACKFILL_OPS_PER_DAY } from '@/lib/ads/quota';
import { parseCampaignHourlyRange, Q, type AdsQuery, type ApiRow } from '@/lib/ads/queries';
import { DQX, parseDetailDaily } from '@/lib/ads/detail-queries';
import { parseTermsDaily, parseTermsPmax, TQ } from '@/lib/ads/term-queries';
import { effectiveDetailSince } from '@/lib/ads/perf-rules';
import { replaceDetailFacts, upsertDetailEntities } from '@/lib/ads/detail-store';
import { replaceTermDays, termAccount } from '@/lib/ads/term-store';
import { connectionFor } from '@/lib/ads/settings';
import { DETAIL_FIRST_DAYS, snapshotDetail } from '@/lib/ads/sync';
import * as store from '@/lib/ads/store';
import { patchSettingsState } from '@/lib/ads/findings-store';
import { reportError } from '@/lib/core/errors';
import { avanzar, DIAS_DETALLE, DIAS_FONDO, DIAS_HORAS, esCuentaNueva, esUrgente, fallar, MAX_FILAS_TRAMO, nuevaEtapa, partir, quedaUrgente, siguienteEtapa, todoHecho, tramoDe, type CursorMetricas, type EtapaRelleno, type Relleno } from '@/lib/ads/backfill-rules';

export type RellenoOpts = { now?: Date; signal?: AbortSignal; heartbeat?: () => Promise<void>; /** Tiempo por vuelta (240 s). */ maxMs?: number; /** Tope de tramos (pruebas). */ maxTramos?: number };
export type RellenoResumen = { tramos: number; filas: number; parado: 'tiempo' | 'cupo' | 'conexion' | null; motivo?: string };

const esCupo = (e: unknown) => e instanceof AdsApiError && (e.code === 'cupo_dia' || e.code === 'cupo_propio');
/** Fallos que afectan a todas las cuentas: no tiene sentido seguir con otra. */
const esConexion = (e: unknown) => e instanceof AdsApiError && ['auth', 'auth_revocada', 'token_desarrollador', 'proyecto', 'ritmo'].includes(e.code);
const cursorDe = (s: { cursor: unknown } | null | undefined) => (s?.cursor ?? {}) as CursorMetricas;

/** Filas por día guardadas de los últimos 28 días, para medir el primer tramo. */
async function filasPorDia(tenantId: string, accountId: string, key: EtapaRelleno, hoy: string): Promise<number | undefined> {
  if (key === 'horas') return undefined;
  const t = { grupo: adsDailyAdGroup, palabra: adsDailyKeyword, anuncio: adsDailyAd, busquedas: adsTermDaily, pmax: adsTermDaily }[key];
  const origen = key === 'busquedas' ? sql`AND source = 'busqueda'` : key === 'pmax' ? sql`AND source = 'pmax'` : sql``;
  const rows = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM ${t}
    WHERE tenant_id = ${tenantId} AND account_id = ${accountId} AND day >= ${addDays(hoy, -DIAS_HORAS)} AND day < ${hoy} ${origen}`);
  return Number([...rows][0]?.n ?? 0) / DIAS_HORAS || undefined;
}

/** Da de alta las etapas que ya pueden empezar (cada una necesita la primera descarga normal de su dato). */
async function preparar(tenantId: string, acc: AdsAccount, conn: AdsConnection, hoy: string, now: Date, signal?: AbortSignal): Promise<{ r: Relleno; c: CursorMetricas }> {
  let c = cursorDe(await store.getSyncState(tenantId, acc.id, 'metricas'));
  const r: Relleno = c.relleno ?? { creado: hoy, corte: addDays(hoy, -DIAS_DETALLE), etapas: {} };
  const e = r.etapas;
  if (!e.horas) {
    const [h] = await db.select({ d: sql<string | null>`min(${adsHourlyCampaign.day})::text` }).from(adsHourlyCampaign).where(and(eq(adsHourlyCampaign.tenantId, tenantId), eq(adsHourlyCampaign.accountId, acc.id)));
    const objetivo = addDays(hoy, -DIAS_HORAS);
    e.horas = nuevaEtapa(h?.d && h.d <= objetivo ? objetivo : hoy, objetivo);
  }
  // Primera carga de grupos, palabras y anuncios: en una cuenta nueva no espera a la pasada de mediodía. Una vez al día.
  if (!e.grupo && !effectiveDetailSince(c) && !(r.detalleAt && now.getTime() - Date.parse(r.detalleAt) < 86_400_000)) {
    const res = await snapshotDetail(tenantId, acc, conn, hoy, { now, signal, progress: async () => undefined });
    c = cursorDe(await store.getSyncState(tenantId, acc.id, 'metricas'));
    // Aplazada por cupo, o porque la estaba haciendo la pasada normal, no es un intento: se repite en la próxima vuelta.
    if (!('skipped' in res) && !Object.values(res.errors).some((m) => /cupo diario|tope propio/i.test(m))) r.detalleAt = now.toISOString();
  }
  const comun = effectiveDetailSince(c);
  for (const [key, objetivo] of [['grupo', r.corte], ['anuncio', r.corte], ['palabra', addDays(hoy, -DIAS_FONDO)]] as const) {
    const desde = comun ?? (c.detail?.lastOk?.[key] ? addDays(hoy, -DETAIL_FIRST_DAYS) : null);
    if (!e[key] && desde) e[key] = nuevaEtapa(desde, objetivo, await filasPorDia(tenantId, acc.id, key, hoy));
  }
  if (!e.busquedas || !e.pmax) {
    const t = await termAccount(tenantId, acc.id);
    if (t?.lastOkAt && t.historyFrom) {
      const objetivo = addDays(hoy, -DIAS_FONDO);
      e.busquedas ??= nuevaEtapa(t.historyFrom, objetivo, await filasPorDia(tenantId, acc.id, 'busquedas', hoy));
      if (!e.pmax) {
        // Sin ninguna campaña de Performance Max no se gastan diez consultas en preguntar.
        const [p] = await db.select({ id: adsCampaigns.id }).from(adsCampaigns).where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, acc.id), eq(adsCampaigns.channelType, 'PERFORMANCE_MAX'))).limit(1);
        e.pmax = p ? nuevaEtapa(t.historyFrom, objetivo, await filasPorDia(tenantId, acc.id, 'pmax', hoy)) : { ...nuevaEtapa(t.historyFrom, objetivo), hecho: true };
      }
    }
  }
  return { r, c };
}

const consulta = (key: EtapaRelleno, from: string, to: string): AdsQuery => {
  const q = { horas: Q.campaignHourlyRange, grupo: DQX.adGroupDaily, anuncio: DQX.adDaily, palabra: DQX.keywordDaily, busquedas: TQ.daily, pmax: TQ.pmax }[key](from, to);
  return { ...q, gaql: `${q.gaql} LIMIT ${MAX_FILAS_TRAMO + 1}` };
};

async function guardar(tenantId: string, accountId: string, key: EtapaRelleno, from: string, to: string, rows: ApiRow[]): Promise<void> {
  if (key === 'horas') {
    const byDay = parseCampaignHourlyRange(rows);
    const ids = await store.ensureCampaignStubs(tenantId, accountId, [...byDay.values()].flat());
    for (const [day, list] of byDay) await store.upsertHourly(tenantId, accountId, day, list, ids);
  } else if (key === 'busquedas' || key === 'pmax') {
    await replaceTermDays(tenantId, accountId, key === 'pmax' ? 'pmax' : 'busqueda', from, to, key === 'pmax' ? parseTermsPmax(rows) : parseTermsDaily(rows));
  } else {
    const { facts, entities } = parseDetailDaily(key, rows);
    // Lo viejo no pisa el nombre ni el estado de hoy.
    await upsertDetailEntities(tenantId, accountId, entities, { onlyMissing: true });
    await replaceDetailFacts(tenantId, accountId, key, from, to, facts);
  }
}

/** Cuentas con relleno pendiente, por orden: nuevas con algo urgente, después la que ya estaba a medias y las demás. */
async function pendientes(tenantId: string, simulado: boolean, now: Date, soloUrgente: boolean): Promise<AdsAccount[]> {
  const cursores = new Map((await store.listSyncStates(tenantId)).filter((s) => s.source === 'metricas' && s.accountId && s.lastOkAt).map((s) => [s.accountId!, cursorDe(s)]));
  const rango = (id: string) => {
    const c = cursores.get(id)!;
    return esCuentaNueva(c, now) && quedaUrgente(c.relleno) ? 0 : c.relleno ? 1 : 2;
  };
  return (await store.listAccounts(tenantId, { trackedOnly: true, simulated: simulado }))
    .filter((a) => cursores.has(a.id) && !cursores.get(a.id)!.relleno?.hecho && (!soloUrgente || rango(a.id) === 0))
    .sort((a, b) => rango(a.id) - rango(b.id) || a.id.localeCompare(b.id));
}

/**
 * Una vuelta del relleno: tramos hasta agotar el tiempo, el cupo o lo pendiente. Mientras dura, `ads_settings.state.rellenoCuenta`
 * dice qué cuenta se está tratando (el trabajo es uno para toda la agencia; lo lee avance-descarga.ts).
 */
export async function runBackfill(tenantId: string, opts: RellenoOpts = {}): Promise<RellenoResumen | { skipped: string }> {
  try {
    return await vuelta(tenantId, opts);
  } finally {
    await patchSettingsState(tenantId, { rellenoCuenta: null }).catch((e) => console.error('[ads] relleno:', e instanceof Error ? e.message : e));
  }
}

async function vuelta(tenantId: string, opts: RellenoOpts): Promise<RellenoResumen | { skipped: string }> {
  const { conn, reason, row } = await connectionFor(tenantId);
  if (!conn || !row) return { skipped: reason ?? 'Google Ads no está configurado' };
  const empezado = Date.now();
  const out: RellenoResumen = { tramos: 0, filas: 0, parado: null };
  const vistas = new Set<string>();
  let actual = '';
  // Con el cupo de fondo gastado se sigue solo con lo urgente de las cuentas nuevas, que va con la clase «diaria».
  let sinFondo: string | null = null;
  for (;;) {
    if (opts.signal?.aborted || Date.now() - empezado > (opts.maxMs ?? 240_000) || out.tramos >= (opts.maxTramos ?? Infinity)) return { ...out, parado: 'tiempo' };
    const now = opts.now ?? new Date();
    const acc = (await pendientes(tenantId, row.authMode === 'sim', now, sinFondo !== null)).find((a) => !vistas.has(a.id));
    if (!acc) return sinFondo === null ? out : { ...out, parado: 'cupo', motivo: sinFondo };
    if (acc.id !== actual) await patchSettingsState(tenantId, { rellenoCuenta: (actual = acc.id) });
    const hoy = zonedParts(now, acc.timeZone || 'Europe/Madrid').date;
    const { r, c } = await preparar(tenantId, acc, conn, hoy, now, opts.signal);
    const anotar = (extra: Record<string, unknown> = {}) => store.mergeSyncCursor(tenantId, acc.id, 'metricas', { relleno: { ...r, hecho: todoHecho(r) }, ...extra });
    const key = siguienteEtapa(r, now);
    if (!key) {
      await anotar();
      vistas.add(acc.id);
      continue;
    }
    const etapa = r.etapas[key]!;
    const tramo = tramoDe(key, etapa, hoy, r.corte);
    if (!tramo) {
      r.etapas[key] = { ...etapa, hecho: true };
      await anotar();
      continue;
    }
    const cupo: QuotaOpts = esCuentaNueva(c, now) && esUrgente(key, etapa, r.corte) ? { cls: 'diaria', kind: 'relleno' } : { cls: 'fondo', kind: 'relleno', kindCap: BACKFILL_OPS_PER_DAY };
    if (sinFondo !== null && cupo.cls === 'fondo') {
      await anotar();
      vistas.add(acc.id);
      continue;
    }
    try {
      const rows = await runQuery(conn, acc.customerId, consulta(key, tramo.from, tramo.to), { now: opts.now, signal: opts.signal, ...cupo });
      if (rows.length > MAX_FILAS_TRAMO) {
        r.etapas[key] = partir(etapa, tramo);
        await anotar();
        continue;
      }
      await guardar(tenantId, acc.id, key, tramo.from, tramo.to, rows);
      r.etapas[key] = avanzar(etapa, tramo, rows.length, hoy);
      out.tramos++;
      out.filas += rows.length;
      // Con los tres niveles hasta el corte, Rendimiento ya puede enseñar 90 días. Lo que solo tienen las palabras no cuenta.
      const tres = (['grupo', 'anuncio', 'palabra'] as const).every((k) => (r.etapas[k]?.desde ?? hoy) <= r.corte);
      await anotar(tres && c.detail?.since && !(c.backfillSince && c.backfillSince <= r.corte) ? { backfillSince: r.corte } : {});
    } catch (e) {
      if (opts.signal?.aborted) return { ...out, parado: 'tiempo' };
      const msg = e instanceof AdsApiError ? e.message : 'Error interno (detalle en el registro de errores).';
      if (esCupo(e) || esConexion(e)) {
        await anotar();
        if (e instanceof AdsApiError && e.code === 'cupo_propio' && cupo.cls === 'fondo') {
          sinFondo = msg;
          vistas.add(acc.id);
          continue;
        }
        return { ...out, parado: esCupo(e) ? 'cupo' : 'conexion', motivo: msg };
      }
      if (!(e instanceof AdsApiError)) reportError({ source: 'ads', area: 'relleno', tenantId, message: `Google Ads: error interno en el relleno de meses anteriores (${key})`, error: e, severity: 'aviso' });
      const red = e instanceof AdsApiError && e.code === 'red';
      r.etapas[key] = fallar(etapa, msg, now, red ? tramo : undefined);
      await anotar();
      if (red) return { ...out, parado: 'conexion', motivo: msg };
    }
    await opts.heartbeat?.();
  }
}

/** Desde qué día hay búsquedas guardadas, contando lo que ha traído el relleno (para comparar con periodos antiguos). */
export async function terminosDesde(tenantId: string, accountId: string): Promise<string | null> {
  const t = await termAccount(tenantId, accountId);
  const extra = cursorDe(await store.getSyncState(tenantId, accountId, 'metricas')).relleno?.etapas.busquedas?.desde ?? null;
  return extra && t?.historyFrom && extra < t.historyFrom ? extra : (t?.historyFrom ?? null);
}
