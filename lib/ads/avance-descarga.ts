// Módulo Google Ads · avance de la descarga de una cuenta recién añadida (24 dic 2026). Contrato entre el relleno (que lo calcula a
// partir de los cursores ya guardados) y las pantallas (que solo lo pintan). Sin porcentajes ni hora estimada: no los sabemos.
import 'server-only';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsAudits, adsSyncState, adsTermAccounts, jobs, type AdsSyncStateRow, type AdsTermAccountRow } from '@/lib/db/schema';
import { DIAS_DETALLE, esCuentaNueva, type CursorMetricas } from '@/lib/ads/backfill-rules';
import { waitsForQuota } from '@/lib/ads/glossary';
import { effectiveDetailSince } from '@/lib/ads/perf-rules';
import { RECENT_HISTORY_MONTHS } from '@/lib/ads/quota';
import { currentCut, cutIsOpen } from '@/lib/ads/quota-breaker';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { getAccount, getSettingsRow } from '@/lib/ads/store';
import { ADS_JOB } from '@/lib/ads/sync';

export type PasoDescarga = 'campanas' | 'busquedas' | 'detalle' | 'cambios' | 'revision';
export type EstadoPaso = 'hecho' | 'descargando' | 'en_cola' | 'sin_cupo' | 'fallo';
export type AvanceDescarga = {
  /** Los cinco pasos, siempre en este orden. */
  pasos: { paso: PasoDescarga; estado: EstadoPaso; /** Meses (o días en `cambios`) ya descargados y objetivo; null si no aplica. */ hecho: number | null; objetivo: number | null }[];
  hechos: number;
  /** Con las campañas del periodo ya descargadas las pantallas enseñan cifras. */
  campanasListas: boolean;
  /** Todo hecho, o cuenta antigua que solo rellena de fondo: el bloque no se enseña. */
  terminado: boolean;
};

const MES = 30.44;
const DIAS_CAMBIOS = 29;
const diasDesde = (day: string | null | undefined, hoy: string) => (day ? Math.max(0, Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000)) : 0);

/** Estado de un paso sin terminar: lo que está en marcha manda; después, el motivo por el que espera. Puro. */
export function estadoPaso(x: { hecho: boolean; enMarcha: boolean; error: string | null; fallos: boolean; corte: boolean }): EstadoPaso {
  if (x.hecho) return 'hecho';
  if (x.enMarcha) return 'descargando';
  if (x.corte || waitsForQuota({ health: 'sin_datos', lastError: x.error })) return 'sin_cupo';
  return x.fallos && x.error ? 'fallo' : 'en_cola';
}

type Fuentes = { metricas?: AdsSyncStateRow; historico?: AdsSyncStateRow; cambios?: AdsSyncStateRow; terminos?: AdsTermAccountRow; auditada: boolean; enMarcha: Set<string>; mesesAjustes: number; corte: boolean };

/** Lo que hace falta de varias cuentas, en seis consultas fijas (no por cuenta). */
async function fuentesDe(tenantId: string, ids: string[], now: Date): Promise<(id: string) => Fuentes> {
  const [estados, terminos, auditorias, ajustes, cut, cola] = await Promise.all([
    db.select().from(adsSyncState).where(and(eq(adsSyncState.tenantId, tenantId), inArray(adsSyncState.scopeKey, ids), inArray(adsSyncState.source, ['metricas', 'historico', 'cambios']))),
    db.select().from(adsTermAccounts).where(and(eq(adsTermAccounts.tenantId, tenantId), inArray(adsTermAccounts.accountId, ids))),
    db.selectDistinct({ id: adsAudits.accountId }).from(adsAudits).where(and(eq(adsAudits.tenantId, tenantId), inArray(adsAudits.accountId, ids), isNull(adsAudits.supersededAt))),
    getSettingsRow(tenantId),
    currentCut(tenantId),
    db.selectDistinct({ kind: jobs.kind, id: jobs.scopeId }).from(jobs).where(and(eq(jobs.tenantId, tenantId), eq(jobs.status, 'en_curso'), or(inArray(jobs.scopeId, ids), eq(jobs.kind, ADS_JOB.relleno))))
  ]);
  // El relleno es un solo trabajo para toda la agencia: cuenta solo para la que está tratando ahora.
  const enRelleno = (ajustes?.state as { rellenoCuenta?: string | null } | null)?.rellenoCuenta ?? null;
  const estado = (id: string, source: string) => estados.find((e) => e.scopeKey === id && e.source === source);
  return (id) => ({
    metricas: estado(id, 'metricas'),
    historico: estado(id, 'historico'),
    cambios: estado(id, 'cambios'),
    terminos: terminos.find((t) => t.accountId === id),
    auditada: auditorias.some((a) => a.id === id),
    enMarcha: new Set(cola.filter((j) => (j.kind === ADS_JOB.relleno ? enRelleno === id : j.id === id)).map((j) => j.kind)),
    mesesAjustes: ajustes?.historyMonths ?? 37,
    corte: cutIsOpen(cut, now)
  });
}

/** Solo lecturas pequeñas (estados guardados y la cola). null si la cuenta no existe en esta empresa. */
export async function avanceDescarga(tenantId: string, accountId: string): Promise<AvanceDescarga | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const now = new Date();
  return calcula(acc.timeZone, (await fuentesDe(tenantId, [acc.id], now))(acc.id), now);
}

/**
 * Lo mismo para una lista de cuentas, con consultas agrupadas. Solo devuelve las recién añadidas (marca de alta de menos de 14 días):
 * las que no salen en el mapa no tienen avance que enseñar. Sin ninguna nueva, cuesta una consulta.
 */
export async function avancesDescarga(tenantId: string, ids: string[]): Promise<Map<string, AvanceDescarga>> {
  const validos = [...new Set(ids)].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!validos.length) return new Map();
  const now = new Date();
  const filas = await db
    .select({ id: adsAccounts.id, timeZone: adsAccounts.timeZone, cursor: adsSyncState.cursor })
    .from(adsAccounts)
    .innerJoin(adsSyncState, and(eq(adsSyncState.tenantId, adsAccounts.tenantId), eq(adsSyncState.accountId, adsAccounts.id), eq(adsSyncState.source, 'metricas')))
    .where(and(eq(adsAccounts.tenantId, tenantId), inArray(adsAccounts.id, validos)));
  const nuevas = filas.filter((f) => esCuentaNueva(f.cursor as CursorMetricas | null, now));
  if (!nuevas.length) return new Map();
  const de = await fuentesDe(tenantId, nuevas.map((f) => f.id), now);
  return new Map(nuevas.map((f) => [f.id, calcula(f.timeZone, de(f.id), now)]));
}

function calcula(timeZone: string | null, f: Fuentes, now: Date): AvanceDescarga {
  const { metricas, historico, cambios, terminos, enMarcha, corte } = f;
  const hoy = zonedParts(now, timeZone || 'Europe/Madrid').date;
  const m = (metricas?.cursor ?? {}) as CursorMetricas;
  const h = (historico?.cursor ?? {}) as { nextTo?: string; done?: boolean; chunks?: number };

  // Campañas: 14 meses, o los que diga Ajustes si son menos.
  const mesesCampanas = Math.min(RECENT_HISTORY_MONTHS, f.mesesAjustes);
  const diasCampanas = metricas?.lastOkAt ? diasDesde(h.nextTo ? addDays(h.nextTo, 1) : addDays(hoy, -9), hoy) : 0;
  const campanas = Boolean(metricas?.lastOkAt) && (Boolean(h.done) || diasCampanas >= Math.floor(mesesCampanas * MES));
  // Búsquedas: 92 días.
  const diasBusquedas = terminos?.lastOkAt ? diasDesde(terminos.historyFrom, hoy) : 0;
  // Grupos, palabras y anuncios: 92 días, o hasta donde haya podido llegar cada etapa del relleno.
  const diasDetalle = diasDesde(effectiveDetailSince(m), hoy);
  const etapas = (['grupo', 'anuncio', 'palabra'] as const).map((k) => m.relleno?.etapas[k]);
  const detalle = diasDetalle >= DIAS_DETALLE || (diasDetalle > 0 && etapas.every((e) => e && (e.hecho || e.siguiente < m.relleno!.corte)));
  const errorDetalle = etapas.find((e) => e && !e.hecho && e.nota)?.nota ?? Object.values(m.detail?.errors ?? {})[0] ?? null;

  const meses = (dias: number, objetivo: number, hecho: boolean) => (hecho ? objetivo : Math.min(objetivo, Math.floor(dias / MES)));
  const paso = (p: PasoDescarga, hecho: boolean, kinds: string[], error: string | null | undefined, fallos: boolean, n: number | null, objetivo: number | null) => ({
    paso: p,
    estado: estadoPaso({ hecho, enMarcha: kinds.some((k) => enMarcha.has(k)), error: error ?? null, fallos, corte }),
    hecho: n,
    objetivo
  });
  const errorCampanas = historico?.lastError ?? metricas?.lastError;
  const pasos = [
    paso('campanas', campanas, [ADS_JOB.sincronizar, ADS_JOB.historico], errorCampanas, Boolean((historico?.consecutiveFailures ?? 0) + (metricas?.consecutiveFailures ?? 0)), meses(diasCampanas, mesesCampanas, campanas), mesesCampanas),
    paso('busquedas', diasBusquedas >= DIAS_DETALLE - 1, [ADS_JOB.terminos], terminos?.lastError, Boolean(terminos?.consecutiveFailures), meses(diasBusquedas, 3, diasBusquedas >= DIAS_DETALLE - 1), 3),
    paso('detalle', detalle, [ADS_JOB.relleno, ADS_JOB.detalle90], errorDetalle, Boolean(errorDetalle), meses(diasDetalle, 3, detalle), 3),
    paso('cambios', Boolean(cambios?.lastOkAt), [ADS_JOB.cambios], cambios?.lastError, Boolean(cambios?.consecutiveFailures), cambios?.lastOkAt ? DIAS_CAMBIOS : 0, DIAS_CAMBIOS),
    paso('revision', f.auditada, [ADS_JOB.auditar], null, false, null, null)
  ];
  const hechos = pasos.filter((p) => p.estado === 'hecho').length;
  return {
    pasos,
    hechos,
    campanasListas: Boolean(metricas?.lastOkAt) && ((h.chunks ?? 0) >= 1 || Boolean(h.done)),
    terminado: hechos === pasos.length || !esCuentaNueva(m, now)
  };
}
