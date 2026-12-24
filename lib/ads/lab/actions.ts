'use server';

// ADS-17-LAB · acciones web del laboratorio (informe de subastas, experimentos manuales y rentabilidad por servicio).
// Cada una comprueba el permiso en el servidor antes de nada: leer, simular y ver el cuerpo de la API son «view»;
// importar, apuntar, empezar, cerrar, cancelar y guardar son «edit». Ninguna escribe en Google Ads ni llama a su API.
// No se exportan tipos ni funciones internas desde aquí (cada export sería un endpoint público).
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { AdsLabError } from '@/lib/ads/lab/errors';
import {
  cancelLabExperimentFor,
  createLabExperimentFor,
  finishLabExperimentFor,
  importAuctionReport,
  labAuctionImport,
  labPayloadFor,
  labView,
  recordLabArmsFor,
  recordLabWeekFor,
  saveServiceEconomicsFor,
  simulateLabExperimentFor,
  startLabExperimentFor,
  updateLabExperimentDraft
} from '@/lib/ads/lab/service';

const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({ ok: false, error: e instanceof AdsLabError ? e.userMessage : publicError(e, fallback) });
const refresh = (accountId: string) => {
  revalidatePath(`/dashboard/ads/cuentas/${accountId}`);
  revalidatePath(`/dashboard/ads/cuentas/${accountId}/planificacion`);
  revalidatePath(`/dashboard/ads/cuentas/${accountId}/tecnicas`);
};
const str = (v: unknown) => (typeof v === 'string' ? v : '');

export async function getAdsLabViewAction(accountId: string) {
  try {
    const user = await requirePermission('view');
    return { ok: true as const, view: await labView(user.tenantId, str(accountId)) };
  } catch (e) {
    return fail(e, 'No se pudo cargar el laboratorio');
  }
}

export async function importAdsAuctionReportAction(accountId: string, input: { text?: unknown; scope?: unknown; label?: unknown }) {
  try {
    const user = await requirePermission('edit');
    const view = await importAuctionReport(user.tenantId, user.id, str(accountId), input ?? {});
    refresh(str(accountId));
    return { ok: true as const, view, message: `Informe guardado: ${view.rowCount} filas.` };
  } catch (e) {
    return fail(e, 'No se pudo leer el informe de subastas');
  }
}

export async function getAdsAuctionImportAction(accountId: string, importId: string, campaign: string | null = null) {
  try {
    const user = await requirePermission('view');
    return { ok: true as const, view: await labAuctionImport(user.tenantId, str(accountId), str(importId), typeof campaign === 'string' ? campaign : null) };
  } catch (e) {
    return fail(e, 'No se pudo abrir el informe');
  }
}

export async function createAdsLabExperimentAction(accountId: string, input: Record<string, unknown>) {
  try {
    const user = await requirePermission('edit');
    const experiment = await createLabExperimentFor(user.tenantId, user.id, str(accountId), input ?? {});
    refresh(str(accountId));
    return { ok: true as const, experiment, message: 'Experimento guardado como borrador.' };
  } catch (e) {
    return fail(e, 'No se pudo guardar el experimento');
  }
}

export async function updateAdsLabExperimentAction(accountId: string, experimentId: string, input: Record<string, unknown>) {
  try {
    const user = await requirePermission('edit');
    const experiment = await updateLabExperimentDraft(user.tenantId, str(accountId), str(experimentId), input ?? {});
    refresh(str(accountId));
    return { ok: true as const, experiment, message: 'Borrador actualizado.' };
  } catch (e) {
    return fail(e, 'No se pudo actualizar el borrador');
  }
}

export async function startAdsLabExperimentAction(accountId: string, experimentId: string) {
  try {
    const user = await requirePermission('edit');
    const experiment = await startLabExperimentFor(user.tenantId, str(accountId), str(experimentId));
    refresh(str(accountId));
    return { ok: true as const, experiment, message: 'Experimento en curso. Recuerda hacer el cambio a mano en Google Ads.' };
  } catch (e) {
    return fail(e, 'No se pudo empezar el experimento');
  }
}

export async function recordAdsLabWeekAction(accountId: string, experimentId: string, input: { weekStart?: unknown; leads?: unknown; organicClicks?: unknown; profileCalls?: unknown; note?: unknown }) {
  try {
    const user = await requirePermission('edit');
    const experiment = await recordLabWeekFor(user.tenantId, str(accountId), str(experimentId), input ?? {});
    refresh(str(accountId));
    return { ok: true as const, experiment, message: 'Semana apuntada.' };
  } catch (e) {
    return fail(e, 'No se pudo apuntar la semana');
  }
}

export async function recordAdsLabArmsAction(accountId: string, experimentId: string, input: { control?: unknown; test?: unknown }) {
  try {
    const user = await requirePermission('edit');
    const experiment = await recordLabArmsFor(user.tenantId, str(accountId), str(experimentId), input ?? {});
    refresh(str(accountId));
    return { ok: true as const, experiment, message: 'Cifras apuntadas.' };
  } catch (e) {
    return fail(e, 'No se pudieron apuntar las cifras');
  }
}

export async function finishAdsLabExperimentAction(accountId: string, experimentId: string) {
  try {
    const user = await requirePermission('edit');
    const experiment = await finishLabExperimentFor(user.tenantId, str(accountId), str(experimentId));
    refresh(str(accountId));
    return { ok: true as const, experiment, message: `Experimento cerrado: ${experiment.evaluationNow.text}` };
  } catch (e) {
    return fail(e, 'No se pudo cerrar el experimento');
  }
}

export async function cancelAdsLabExperimentAction(accountId: string, experimentId: string, reason: string | null = null) {
  try {
    const user = await requirePermission('edit');
    const experiment = await cancelLabExperimentFor(user.tenantId, str(accountId), str(experimentId), reason);
    refresh(str(accountId));
    return { ok: true as const, experiment, message: 'Experimento cancelado.' };
  } catch (e) {
    return fail(e, 'No se pudo cancelar el experimento');
  }
}

export async function simulateAdsLabExperimentAction(accountId: string, experimentId: string, opts: { runs?: unknown; effectPct?: unknown } = {}) {
  try {
    const user = await requirePermission('view');
    return { ok: true as const, simulation: await simulateLabExperimentFor(user.tenantId, str(accountId), str(experimentId), opts ?? {}) };
  } catch (e) {
    return fail(e, 'No se pudo simular');
  }
}

export async function getAdsLabPayloadAction(accountId: string, experimentId: string) {
  try {
    const user = await requirePermission('view');
    return { ok: true as const, payload: await labPayloadFor(user.tenantId, str(accountId), str(experimentId)) };
  } catch (e) {
    return fail(e, 'No se pudo preparar la vista previa');
  }
}

export async function saveAdsServiceEconomicsAction(accountId: string, input: { reservePct?: unknown; services?: unknown }) {
  try {
    const user = await requirePermission('edit');
    const services = await saveServiceEconomicsFor(user.tenantId, user.id, str(accountId), input ?? {});
    refresh(str(accountId));
    return { ok: true as const, services, message: 'Rentabilidad por servicio guardada.' };
  } catch (e) {
    return fail(e, 'No se pudo guardar la rentabilidad');
  }
}
