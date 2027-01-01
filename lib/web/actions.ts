'use server';

// Acciones del panel del módulo Web (11 dic 2026). Todas comprueban el permiso en el servidor antes de nada:
//   - edit: registrar y editar webs, leer el esquema, probar el conector, comprobar el despliegue, crear o cambiar una
//     web PROPIA;
//   - admin: ajustes, tokens, clave del conector, borrar, y crear o cambiar (parche, restaurar) una web de CLIENTE.
// En el panel, pulsar el botón ES la aprobación humana: quien pulsa queda como autor en web_operations.
import { revalidatePath } from 'next/cache';
import { checkPermission, requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import type { DecidedBy } from '@/lib/core/decided-by';
import type { PatchOp } from '@/lib/web/page-schema';
import { normalizeDomain, type Ownership, type SiteKind } from '@/lib/web/rules';
import { probarAhora } from '@/lib/web/correo/prueba';
import { revisarAhora } from '@/lib/web/diagnostico/motor';
import { applyPatchVerified, checkDeployment, listBackups, previewPatch, readPageSchema, restoreBackup, runProvision, testConnector, testCredential } from '@/lib/web/service';
import { createSite, deleteCredential, deleteSite, getSite, getWebSettings, rotateConnectorSecret, saveCredential, saveWebSettings, updateSite, WebError } from '@/lib/web/store';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({ ok: false, error: e instanceof WebError ? e.userMessage : publicError(e, fallback) });
const who = (u: { name: string | null; email: string }) => (u.name || u.email).slice(0, 120);
// Tanda 2: en el panel decide la persona con sesión (ya pasó su guard); el ejecutor de webs de cliente lo exige.
const asPerson = (u: { id: number }): DecidedBy => ({ kind: 'persona', userId: u.id, clickupUserId: null });
const refresh = () => revalidatePath('/dashboard/webs');
const CLIENT_ONLY_ADMIN = 'No tienes permiso: en una web de cliente, este paso lo aprueba el responsable de SEO o un administrador.';
const WEB_MODULE_OFF ='El módulo Web está apagado. Enciéndelo en Clientes → Webs gestionadas → Ajustes para crear webs, aplicar cambios, restaurar copias o generar la clave del conector.';

/**
 * Revisión global (11 dic 2026): las acciones con efectos (crear o registrar una web, aplicar, restaurar, clave del
 * conector) no corren con el módulo apagado. Va DESPUÉS del guard de permiso. Ajustes y tokens siguen funcionando para
 * poder configurarlo antes de encenderlo.
 */
async function moduleOff(tenantId: string): Promise<string | null> {
  return (await getWebSettings(tenantId)).enabled ? null : WEB_MODULE_OFF;
}

export type WebSiteFormInput = { name: string; kind: string; ownership: string; domain: string; clientId: string | null; notes?: string | null; brief?: { tagline?: string; email?: string; heroTitle?: string; heroText?: string } };

const asInput = (i: WebSiteFormInput) => ({
  name: String(i?.name ?? ''),
  kind: (i?.kind === 'wordpress' ? 'wordpress' : i?.kind === 'astro' ? 'astro' : '') as SiteKind,
  ownership: (i?.ownership === 'propia' ? 'propia' : i?.ownership === 'cliente' ? 'cliente' : '') as Ownership,
  domain: String(i?.domain ?? ''),
  clientId: typeof i?.clientId === 'string' && /^[0-9a-f-]{36}$/.test(i.clientId) ? i.clientId : null,
  notes: typeof i?.notes === 'string' ? i.notes : null
});
const cleanBrief = (b: WebSiteFormInput['brief']) => {
  const s = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  return { tagline: s(b?.tagline, 160), email: s(b?.email, 160), heroTitle: s(b?.heroTitle, 200), heroText: s(b?.heroText, 300) };
};

/** Después de requirePermission('edit'): en una web de CLIENTE hace falta además llevar SEO y webs («seo») o ser admin. Devuelve un error o null. */
async function clientSiteNeedsAdmin(tenantId: string, siteId: string): Promise<string | null> {
  const site = await getSite(tenantId, siteId);
  if (!site) return 'Esa web ya no existe.';
  if (site.ownership === 'cliente' && !(await checkPermission('seo')).ok) return CLIENT_ONLY_ADMIN;
  return null;
}

// --- Ajustes y tokens (admin) ---------------------------------------------------------------------------------------

export async function saveWebSettingsAction(input: { enabled: boolean; mode: string; githubOwner: string; templateRepo: string; cloudflareAccountId: string | null }): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    await saveWebSettings(user.tenantId, {
      enabled: input?.enabled === true,
      mode: input?.mode === 'real' ? 'real' : 'simulado',
      githubOwner: String(input?.githubOwner ?? '').trim(),
      templateRepo: String(input?.templateRepo ?? '').trim(),
      cloudflareAccountId: input?.cloudflareAccountId ? String(input.cloudflareAccountId).trim() : null
    });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudieron guardar los ajustes.');
  }
}

export async function saveWebTokenAction(provider: string, token: string): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    if (provider !== 'github' && provider !== 'cloudflare') return { ok: false, error: 'Proveedor no válido.' };
    await saveCredential(user.tenantId, provider, String(token ?? ''));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar el token.');
  }
}

export async function deleteWebTokenAction(provider: string): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    if (provider !== 'github' && provider !== 'cloudflare') return { ok: false, error: 'Proveedor no válido.' };
    await deleteCredential(user.tenantId, provider);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo quitar el token.');
  }
}

export async function testWebTokenAction(provider: string): Promise<Ok<{ text: string }>> {
  try {
    const user = await requirePermission('admin');
    if (provider !== 'github' && provider !== 'cloudflare') return { ok: false, error: 'Proveedor no válido.' };
    const text = await testCredential(user.tenantId, provider);
    refresh();
    return { ok: true, text };
  } catch (e) {
    refresh();
    return fail(e, 'La prueba del token falló.');
  }
}

// --- Webs -----------------------------------------------------------------------------------------------------------

export async function createWebSiteAction(input: WebSiteFormInput): Promise<Ok<{ id: string }>> {
  try {
    const user = await requirePermission('edit');
    const off = await moduleOff(user.tenantId);
    if (off) return { ok: false, error: off };
    const site = await createSite(user.tenantId, asInput(input), who(user), { brief: cleanBrief(input?.brief) });
    refresh();
    return { ok: true, id: site.id };
  } catch (e) {
    return fail(e, 'No se pudo registrar la web.');
  }
}

export async function updateWebSiteAction(id: string, input: WebSiteFormInput): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    const next = asInput(input);
    const cur = await getSite(user.tenantId, String(id));
    // La línea roja de webs de cliente cuelga de «ownership», y el conector y el Worker del dominio: cambiar de quién es una
    // web, su cliente o su dominio es de admin.
    const domainChanged = cur ? normalizeDomain(next.domain) !== cur.domain : false;
    if (cur && (cur.ownership !== next.ownership || (cur.clientId ?? null) !== next.clientId || domainChanged) && !(await checkPermission('admin')).ok) return { ok: false, error: 'No tienes permiso: cambiar de quién es una web, su cliente o su dominio lo hace un administrador.' };
    await updateSite(user.tenantId, String(id), next);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar la web.');
  }
}

/** Borra la web de la herramienta (no el repositorio, el Worker ni la web real). Solo admin. */
export async function deleteWebSiteAction(id: string): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    await deleteSite(user.tenantId, String(id));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo borrar la web.');
  }
}

/** Crear (o reanudar) una web Astro. El clic es la aprobación: edit en webs propias, admin en las de cliente. */
export async function provisionWebSiteAction(id: string): Promise<Ok<{ text: string }>> {
  try {
    const user = await requirePermission('edit');
    const denied = (await clientSiteNeedsAdmin(user.tenantId, String(id))) ?? (await moduleOff(user.tenantId));
    if (denied) return { ok: false, error: denied };
    const r = await runProvision(user.tenantId, String(id), who(user));
    refresh();
    return r.ok ? { ok: true, text: r.text } : { ok: false, error: r.text };
  } catch (e) {
    refresh();
    return fail(e, 'No se pudo crear la web.');
  }
}

export async function checkWebSiteAction(id: string): Promise<Ok<{ text: string; live: boolean }>> {
  try {
    const user = await requirePermission('edit');
    const r = await checkDeployment(user.tenantId, String(id), who(user));
    refresh();
    return { ok: true, text: r.text, live: r.ok };
  } catch (e) {
    return fail(e, 'No se pudo comprobar la web.');
  }
}

// --- WordPress ------------------------------------------------------------------------------------------------------

/** Clave nueva del conector: el secreto se enseña UNA vez para pegarlo en el plugin. Responsable de SEO o admin. */
export async function rotateConnectorAction(id: string): Promise<Ok<{ keyId: string; secret: string }>> {
  try {
    const user = await requirePermission('seo');
    const off = await moduleOff(user.tenantId);
    if (off) return { ok: false, error: off };
    const k = await rotateConnectorSecret(user.tenantId, String(id));
    refresh();
    return { ok: true, ...k };
  } catch (e) {
    return fail(e, 'No se pudo generar la clave.');
  }
}

export async function testConnectorAction(id: string): Promise<Ok<{ text: string }>> {
  try {
    const user = await requirePermission('edit');
    const text = await testConnector(user.tenantId, String(id), who(user));
    refresh();
    return { ok: true, text };
  } catch (e) {
    return fail(e, 'El conector no responde.');
  }
}

/** Pide a la web un correo de prueba a un buzón de Kijutech. No escribe a nadie más. */
export async function probarCorreoAction(id: string): Promise<Ok<{ text: string }>> {
  try {
    const user = await requirePermission('edit');
    const text = await probarAhora(user.tenantId, String(id));
    refresh();
    return { ok: true, text };
  } catch (e) {
    return fail(e, 'No se pudo pedir la prueba.');
  }
}

export async function revisarWebAction(id: string): Promise<Ok<{ text: string }>> {
  try {
    const user = await requirePermission('edit');
    const text = await revisarAhora(user.tenantId, String(id), who(user));
    refresh();
    return { ok: true, text };
  } catch (e) {
    return fail(e, 'No se pudo pedir la revisión.');
  }
}

export async function readPageSchemaAction(id: string, pageId: number): Promise<Ok<{ schema: Awaited<ReturnType<typeof readPageSchema>> }>> {
  try {
    const user = await requirePermission('edit');
    const n = Number(pageId);
    if (!Number.isInteger(n) || n <= 0) return { ok: false, error: 'Id de página no válido.' };
    return { ok: true, schema: await readPageSchema(user.tenantId, String(id), n) };
  } catch (e) {
    return fail(e, 'No se pudo leer la página.');
  }
}

const cleanOps = (ops: PatchOp[]): PatchOp[] =>
  (Array.isArray(ops) ? ops : []).slice(0, 50).map((o) => ({ id: String(o?.id ?? '').slice(0, 120), campo: String(o?.campo ?? '').slice(0, 200), hash_anterior: String(o?.hash_anterior ?? '').slice(0, 32), valor_nuevo: String(o?.valor_nuevo ?? '').slice(0, 20_000) }));

/** Simula el cambio en la web (sin guardar). */
export async function previewPatchAction(id: string, pageId: number, ops: PatchOp[]): Promise<Ok<{ result: Awaited<ReturnType<typeof previewPatch>> }>> {
  try {
    const user = await requirePermission('edit');
    return { ok: true, result: await previewPatch(user.tenantId, String(id), Number(pageId), cleanOps(ops)) };
  } catch (e) {
    return fail(e, 'La web rechazó el cambio.');
  }
}

/** Aplica el cambio (con copia, purga y comprobación). edit en webs propias, admin en las de cliente. */
export async function applyPatchAction(id: string, pageId: number, ops: PatchOp[]): Promise<Ok<{ text: string }>> {
  try {
    const user = await requirePermission('edit');
    const denied = (await clientSiteNeedsAdmin(user.tenantId, String(id))) ?? (await moduleOff(user.tenantId));
    if (denied) return { ok: false, error: denied };
    const r = await applyPatchVerified(user.tenantId, String(id), Number(pageId), cleanOps(ops), who(user), { decidedBy: asPerson(user) });
    refresh();
    return r.ok ? { ok: true, text: r.text } : { ok: false, error: r.text };
  } catch (e) {
    return fail(e, 'No se pudo aplicar el cambio.');
  }
}

export async function listBackupsAction(id: string, pageId: number): Promise<Ok<{ backups: Awaited<ReturnType<typeof listBackups>> }>> {
  try {
    const user = await requirePermission('edit');
    return { ok: true, backups: await listBackups(user.tenantId, String(id), Number(pageId)) };
  } catch (e) {
    return fail(e, 'No se pudieron leer las copias.');
  }
}

export async function restoreBackupAction(id: string, pageId: number, backupId: string): Promise<Ok<{ text: string }>> {
  try {
    const user = await requirePermission('edit');
    const denied = (await clientSiteNeedsAdmin(user.tenantId, String(id))) ?? (await moduleOff(user.tenantId));
    if (denied) return { ok: false, error: denied };
    const b = String(backupId ?? '');
    if (!/^[a-z0-9_-]{6,64}$/i.test(b)) return { ok: false, error: 'Copia no válida.' };
    const r = await restoreBackup(user.tenantId, String(id), Number(pageId), b, who(user), { decidedBy: asPerson(user) });
    refresh();
    return r.ok ? { ok: true, text: r.text } : { ok: false, error: r.text };
  } catch (e) {
    return fail(e, 'No se pudo restaurar.');
  }
}
