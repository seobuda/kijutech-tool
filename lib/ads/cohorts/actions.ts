'use server';

// Acciones web de las cohortes del CRM (ADS-17-CRM). Todas son de LECTURA: comprueban el permiso en el servidor, leen por
// el tenant del usuario y el cliente pedido, y devuelven solo agregados. Ninguna guarda nada, escribe en Google Ads ni
// envía nada a un cliente. La importación de llamadas y WhatsApp se valida y se usa en el momento; no se guarda.
// Sin exportar tipos ni funciones internas (cada export de este archivo es un endpoint).
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { CohortError, cohortView } from '@/lib/ads/cohorts/data';
import { IMPORT_LIMITS, type CohortView } from '@/lib/ads/cohorts/rules';
import { simCohortView, type CohortSimParams } from '@/lib/ads/cohorts/sim';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({ ok: false, error: e instanceof CohortError ? e.userMessage : publicError(e, fallback) });
const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : '');

/** Cohortes del cliente con lo que ya hay en el CRM (lector). */
export async function getCrmCohortsAction(clientId: string): Promise<Ok<{ view: CohortView }>> {
  try {
    const user = await requirePermission('view');
    const view = await cohortView(user.tenantId, uuid(clientId), null);
    return { ok: true, view };
  } catch (e) {
    return fail(e, 'No se pudieron leer las cohortes');
  }
}

/** Vista previa con llamadas y WhatsApp agregados pegados (editor). No guarda la importación. */
export async function previewCrmCohortImportAction(clientId: string, importText: string): Promise<Ok<{ view: CohortView }>> {
  try {
    const user = await requirePermission('edit');
    const text = typeof importText === 'string' ? importText : '';
    if (text.length > IMPORT_LIMITS.maxChars) throw new CohortError(`La importación pasa de ${IMPORT_LIMITS.maxChars} caracteres.`);
    const view = await cohortView(user.tenantId, uuid(clientId), text);
    return { ok: true, view };
  } catch (e) {
    return fail(e, 'No se pudo leer la importación');
  }
}

/** Simulador con datos sintéticos (lector). No toca la base de datos. */
export async function simulateCrmCohortsAction(params: CohortSimParams | null, withImport = true): Promise<Ok<{ view: CohortView }>> {
  try {
    await requirePermission('view');
    return { ok: true, view: simCohortView(new Date(), params ?? undefined, { withImport: withImport !== false }) };
  } catch (e) {
    return fail(e, 'No se pudo simular');
  }
}
