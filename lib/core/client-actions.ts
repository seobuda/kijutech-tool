'use server';

// Acciones web de la ficha del cliente (NÚCLEO, 14 nov 2026). Todas comprueban permisos en el servidor:
//   - ver y editar la ficha, contactos, locales, webs y cuentas y competencia: «edit» (como antes las fichas);
//   - el contrato (cuota, fechas) y borrar un cliente o un contacto: «admin».
// Los errores al usuario son genéricos salvo los de validación (ClientError), que explican qué corregir.
import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientContacts, clients } from '@/lib/db/schema';
import { setContactSubscriptions } from '@/lib/core/comms';
import { SUBSCRIPTION_KINDS, type SubscriptionKind } from '@/lib/core/comms-rules';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { unirSearchConsole } from '@/lib/projects/scope';
import {
  ClientError,
  createCoreClient,
  deleteAsset,
  deleteCompetitor,
  deleteContact,
  deleteCoreClient,
  deleteLocation,
  saveAsset,
  saveCompetitor,
  saveContact,
  saveLocation,
  setClientStatus,
  updateCoreClient,
  type AssetInput,
  type ClientContractInput,
  type ClientProfileInput,
  type CompetitorInput,
  type ContactInput,
  type LocationInput
} from '@/lib/core/clients';
import { isClientStatus, type ExternalAsset } from '@/lib/core/client-rules';
import { addDirectoryAssets, checkAccess, directoryAssets, suggestAssets } from '@/lib/core/client-directory';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({
  ok: false,
  error: e instanceof ClientError ? e.userMessage : publicError(e, fallback)
});

const refresh = (id?: string) => {
  revalidatePath('/dashboard/clientes');
  if (id) revalidatePath(`/dashboard/clientes/${id}`);
};

export async function createClientAction(input: { name: string; status: string }): Promise<Ok<{ id: string }>> {
  try {
    const user = await requirePermission('edit');
    if (!isClientStatus(input.status)) return { ok: false, error: 'Estado no válido' };
    const id = await createCoreClient(user.tenantId, { name: input.name, status: input.status, startedAt: input.status === 'activo' || input.status === 'onboarding' ? new Date().toISOString().slice(0, 10) : undefined });
    refresh(id);
    return { ok: true, id };
  } catch (e) {
    return fail(e, 'No se pudo crear el cliente');
  }
}

export async function saveClientProfileAction(clientId: string, profile: ClientProfileInput): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    // El estado se cambia con su propia acción (pone fechas de alta y baja).
    const { status: _status, ...rest } = profile;
    await updateCoreClient(user.tenantId, clientId, rest);
    refresh(clientId);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar la ficha');
  }
}

export async function saveClientContractAction(clientId: string, contract: ClientContractInput): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    await updateCoreClient(user.tenantId, clientId, {}, contract);
    refresh(clientId);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar el contrato');
  }
}

export async function setClientStatusAction(clientId: string, status: string, endReason?: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    if (!isClientStatus(status)) return { ok: false, error: 'Estado no válido' };
    await setClientStatus(user.tenantId, clientId, status, endReason);
    refresh(clientId);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo cambiar el estado');
  }
}

export async function deleteClientAction(clientId: string, confirmName?: string): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    await deleteCoreClient(user.tenantId, clientId, typeof confirmName === 'string' ? confirmName.slice(0, 300) : undefined);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo eliminar el cliente');
  }
}

// --- Contactos ----------------------------------------------------------------------------------------------------

export async function saveContactAction(clientId: string, input: ContactInput): Promise<Ok<{ id: string }>> {
  try {
    const user = await requirePermission('edit');
    const id = await saveContact(user.tenantId, clientId, input);
    refresh(clientId);
    return { ok: true, id };
  } catch (e) {
    return fail(e, 'No se pudo guardar el contacto');
  }
}

/** Borrar un contacto de verdad es de administrador; un editor puede marcarlo como inactivo. */
export async function deleteContactAction(clientId: string, contactId: string): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    await deleteContact(user.tenantId, contactId);
    refresh(clientId);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo eliminar el contacto');
  }
}

// --- Locales ------------------------------------------------------------------------------------------------------

export async function saveLocationAction(clientId: string, input: LocationInput): Promise<Ok<{ id: string }>> {
  try {
    const user = await requirePermission('edit');
    const id = await saveLocation(user.tenantId, clientId, input);
    refresh(clientId);
    return { ok: true, id };
  } catch (e) {
    return fail(e, 'No se pudo guardar el local');
  }
}

export async function deleteLocationAction(clientId: string, locationId: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    await deleteLocation(user.tenantId, locationId);
    refresh(clientId);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo eliminar el local');
  }
}

// --- Webs y cuentas -----------------------------------------------------------------------------------------------

const sinUnir = (e: unknown) => console.error('[clientes] Search Console al proyecto:', e instanceof Error ? e.message : e);
export async function saveAssetAction(clientId: string, input: AssetInput): Promise<Ok<{ id: string }>> {
  try {
    const user = await requirePermission('edit');
    const id = await saveAsset(user.tenantId, clientId, input);
    // Solo al añadirla: si alguien la quitó del proyecto a propósito, editar la ficha no la vuelve a poner.
    if (!input.id && input.kind === 'search_console') await unirSearchConsole(user.tenantId, clientId).catch(sinUnir);
    refresh(clientId);
    return { ok: true, id };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function deleteAssetAction(clientId: string, assetId: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    await deleteAsset(user.tenantId, assetId);
    refresh(clientId);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo eliminar');
  }
}

// --- Propiedades de las integraciones (Google) para asignarlas a la ficha (15 nov 2026) ----------------------------

/** Lo que ve la cuenta de Google conectada, para elegir en el formulario (sin escribir identificadores a mano). */
export async function listDirectoryAssetsAction(): Promise<Ok<{ connected: boolean; assets: ExternalAsset[]; errors: string[] }>> {
  try {
    const user = await requirePermission('edit');
    const r = await directoryAssets(user.tenantId);
    return { ok: true, connected: r.connected, assets: r.assets, errors: r.errors };
  } catch (e) {
    return fail(e, 'No se pudo consultar Google');
  }
}

/** Propiedades cuyo dominio coincide con las webs del cliente y aún no están en su ficha. */
export async function suggestClientAssetsAction(clientId: string): Promise<Ok<{ connected: boolean; suggestions: ExternalAsset[]; domains: string[]; errors: string[] }>> {
  try {
    const user = await requirePermission('edit');
    const r = await suggestAssets(user.tenantId, clientId);
    return { ok: true, connected: r.connected, suggestions: r.suggestions, domains: r.domains, errors: r.errors };
  } catch (e) {
    return fail(e, 'No se pudo buscar en Google');
  }
}

export async function addDirectoryAssetsAction(clientId: string, picks: { kind: string; value: string }[]): Promise<Ok<{ added: string[]; skipped: number }>> {
  try {
    const user = await requirePermission('edit');
    if (!Array.isArray(picks)) return { ok: false, error: 'Nada que añadir' };
    const r = await addDirectoryAssets(user.tenantId, clientId, picks.map((p) => ({ kind: String(p?.kind ?? ''), value: String(p?.value ?? '') })));
    if (r.added.length && picks.some((p) => p?.kind === 'search_console')) await unirSearchConsole(user.tenantId, clientId).catch(sinUnir);
    refresh(clientId);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudieron añadir');
  }
}

export async function checkClientAccessAction(clientId: string): Promise<Ok<{ yes: string[]; no: string[]; unchanged: number; errors: string[]; connected: boolean }>> {
  try {
    const user = await requirePermission('edit');
    const r = await checkAccess(user.tenantId, clientId);
    refresh(clientId);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudieron comprobar los accesos');
  }
}

// --- Competencia --------------------------------------------------------------------------------------------------

export async function saveCompetitorAction(clientId: string, input: CompetitorInput): Promise<Ok<{ id: string }>> {
  try {
    const user = await requirePermission('edit');
    const id = await saveCompetitor(user.tenantId, clientId, { ...input, source: input.id ? undefined : 'manual' });
    refresh(clientId);
    return { ok: true, id };
  } catch (e) {
    return fail(e, 'No se pudo guardar el competidor');
  }
}

export async function deleteCompetitorAction(clientId: string, competitorId: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    await deleteCompetitor(user.tenantId, competitorId);
    refresh(clientId);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo eliminar el competidor');
  }
}

// --- Comunicaciones con el cliente (cimientos, 23 nov 2026) -----------------------------------------------------------

/** Qué recibe un contacto (informes, preguntas, avisos, aprobaciones, facturación o todo). */
export async function setContactSubscriptionsAction(clientId: string, contactId: string, kinds: string[]): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    const valid = (Array.isArray(kinds) ? kinds : []).filter((k): k is SubscriptionKind => (SUBSCRIPTION_KINDS as readonly string[]).includes(k));
    const [c] = await db.select({ id: clientContacts.id }).from(clientContacts).where(and(eq(clientContacts.id, String(contactId)), eq(clientContacts.clientId, String(clientId)), eq(clientContacts.tenantId, user.tenantId))).limit(1);
    if (!c) return { ok: false, error: 'Contacto no encontrado' };
    await setContactSubscriptions(user.tenantId, c.id, valid.includes('todo') ? ['todo'] : valid);
    refresh(clientId);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar qué recibe el contacto');
  }
}

/** Si los correos a este cliente pasan por aprobación (solo administración). */
export async function setClientCommsApprovalAction(clientId: string, value: string): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    if (!['heredar', 'siempre', 'nunca'].includes(value)) return { ok: false, error: 'Valor no válido' };
    const rows = await db.update(clients).set({ commsApproval: value, updatedAt: new Date() }).where(and(eq(clients.id, String(clientId)), eq(clients.tenantId, user.tenantId))).returning({ id: clients.id });
    if (!rows.length) return { ok: false, error: 'Cliente no encontrado' };
    refresh(clientId);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo cambiar la aprobación de los correos');
  }
}
