// Módulo Google Ads · avance de la descarga de una cuenta recién añadida (24 dic 2026). Contrato entre el relleno (que lo calcula a
// partir de los cursores ya guardados) y las pantallas (que solo lo pintan). Sin porcentajes ni hora estimada: no los sabemos.
import 'server-only';
import { sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { currentAudit } from '@/lib/ads/audit-store';
import { DIAS_DETALLE, esCuentaNueva, type CursorMetricas } from '@/lib/ads/backfill-rules';
import { waitsForQuota } from '@/lib/ads/glossary';
import { effectiveDetailSince } from '@/lib/ads/perf-rules';
import { RECENT_HISTORY_MONTHS } from '@/lib/ads/quota';
import { currentCut, cutIsOpen } from '@/lib/ads/quota-breaker';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { getAccount, getSettingsRow, getSyncState } from '@/lib/ads/store';
import { ADS_JOB } from '@/lib/ads/sync';
import { termAccount } from '@/lib/ads/term-store';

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

/** Solo lecturas pequeñas (estados guardados y la cola). null si la cuenta no existe en esta empresa. */
export async function avanceDescarga(tenantId: string, accountId: string): Promise<AvanceDescarga | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const [metricas, historico, cambios, terminos, auditoria, ajustes, cut, cola] = await Promise.all([
    getSyncState(tenantId, acc.id, 'metricas'),
    getSyncState(tenantId, acc.id, 'historico'),
    getSyncState(tenantId, acc.id, 'cambios'),
    termAccount(tenantId, acc.id),
    currentAudit(tenantId, acc.id),
    getSettingsRow(tenantId),
    currentCut(tenantId),
    db.execute<{ kind: string }>(sql`SELECT DISTINCT kind FROM jobs WHERE tenant_id = ${tenantId} AND status = 'en_curso' AND (scope_id = ${acc.id} OR kind = ${ADS_JOB.relleno})`)
  ]);
  const now = new Date();
  const hoy = zonedParts(now, acc.timeZone || 'Europe/Madrid').date;
  const enMarcha = new Set([...cola].map((r) => r.kind));
  const corte = cutIsOpen(cut, now);
  const m = (metricas?.cursor ?? {}) as CursorMetricas;
  const h = (historico?.cursor ?? {}) as { nextTo?: string; done?: boolean; chunks?: number };

  // Campañas: 14 meses, o los que diga Ajustes si son menos.
  const mesesCampanas = Math.min(RECENT_HISTORY_MONTHS, ajustes?.historyMonths ?? 37);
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
    paso('revision', Boolean(auditoria), [ADS_JOB.auditar], null, false, null, null)
  ];
  const hechos = pasos.filter((p) => p.estado === 'hecho').length;
  return {
    pasos,
    hechos,
    campanasListas: Boolean(metricas?.lastOkAt) && ((h.chunks ?? 0) >= 1 || Boolean(h.done)),
    terminado: hechos === pasos.length || !esCuentaNueva(m, now)
  };
}
