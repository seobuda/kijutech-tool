// Módulo Google Ads · ¿están al día los leads del CRM? (lote 6A, U32 de docs/ads/REVISION-FABLE-29NOV.md). PURO.
//
// «0 leads» con la descarga de GoHighLevel caída o atrasada no es cero: es «sin dato». Misma vara que las reglas
// (lib/ads/signals.ts → loadCrm): atrasada si la última descarga correcta tiene más del doble de lo esperado (24 h), caída si
// la conexión está en error. Cuando no está al día, el texto lo dice con la fecha de los datos: «Datos del 12 nov: pueden
// faltar leads». Lo usan las pantallas de Leads y lo puede usar el bloque «Leads del CRM» de la cuenta.
import { day, when } from '@/lib/ads/format';

/** Minutos entre descargas de GoHighLevel que se esperan (el mismo valor que CRM_EXPECTED_MINUTES de signals.ts). */
export const CRM_EXPECTED_MINUTES_UI = 1440;

export type CrmFreshness = { state: 'al_dia' | 'atrasado' | 'caido' | 'nunca'; lastOkAt: string | null; text: string };

export function crmFreshness(conn: { status: string | null; lastOkAt: Date | null; lastSyncAt: Date | null } | null, now: Date, expectedMinutes = CRM_EXPECTED_MINUTES_UI): CrmFreshness | null {
  if (!conn) return null;
  const last = conn.lastSyncAt ?? conn.lastOkAt;
  if (!last) return { state: 'nunca', lastOkAt: null, text: 'Sin ninguna descarga del CRM todavía: no se sabe cuántos leads hay.' };
  const age = (now.getTime() - last.getTime()) / 60_000;
  const iso = last.toISOString();
  if (conn.status === 'error') return { state: 'caido', lastOkAt: iso, text: `Datos del ${day(last)}: pueden faltar leads (la descarga del CRM da error).` };
  if (age > 2 * expectedMinutes) return { state: 'atrasado', lastOkAt: iso, text: `Datos del ${day(last)}: pueden faltar leads (la descarga del CRM va atrasada).` };
  return { state: 'al_dia', lastOkAt: iso, text: `Leads del CRM al día (última descarga ${when(last, now)}).` };
}
