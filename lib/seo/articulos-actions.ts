'use server';

// SEO v2 · acciones de los artículos (26 dic 2026). Permiso «edit» en el servidor; cada función filtra por la cuenta del usuario.
// Ninguna publica: lo más que se crea es una entrada NUEVA en borrador en la web del cliente.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import type { AlPublicar, Categorias, Elegido, Portadas } from '@/lib/core/entradas';
import { advanceArticle, assignArticle, coverChoices, createDraft, markPublished, planArticle, prepareImages, publishArticle, recheck, regenerateImage, reviewPublish, rewriteArticle, saveArticleHtml, setAlt, setCover, startArticle, tareasAlDia, unpublishArticle, withdrawArticle } from '@/lib/seo/articulos/articulos';
import { blockers } from '@/lib/seo/articulos/rules';

type Res = { ok: true; message: string } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const valid = (id: unknown): id is string => typeof id === 'string' && UUID.test(id);
const MISSING = { ok: false as const, error: 'Artículo no encontrado' };
const refresh = () => {
  revalidatePath('/dashboard/seo', 'layout');
  revalidatePath('/dashboard/projects/[projectId]/articulos', 'layout');
};
const summary = (checks: { ok: boolean; blocking: boolean; label: string }[]) => {
  const n = blockers(checks).length;
  return n ? `Control hecho: ${n === 1 ? 'falta una cosa' : `faltan ${n} cosas`}.` : 'Control pasado.';
};

/** Empieza, o sigue donde se quedó. */
export async function advanceArticleAction(articleId: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(articleId)) return MISSING;
    await startArticle(user.tenantId, articleId, user.name || user.email);
    const r = await advanceArticle(user.tenantId, articleId, user.name || user.email);
    refresh();
    return { ok: true, message: r.note ?? 'En marcha.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo avanzar el artículo') };
  }
}

export async function withdrawArticleAction(articleId: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(articleId)) return MISSING;
    await withdrawArticle(user.tenantId, articleId, user.name || user.email);
    refresh();
    return { ok: true, message: 'Retirado. Está en Propuestas, en «Descartadas».' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo retirar') };
  }
}

export async function rewriteArticleAction(articleId: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(articleId)) return MISSING;
    await rewriteArticle(user.tenantId, articleId, user.name || user.email);
    refresh();
    return { ok: true, message: 'Redactando. Tarda un par de minutos.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo pedir el texto') };
  }
}

export async function assignArticleAction(articleId: string, personId: string | null): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(articleId) || (personId !== null && !valid(personId))) return MISSING;
    await assignArticle(user.tenantId, articleId, personId);
    refresh();
    return { ok: true, message: 'Responsable cambiado.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo asignar') };
  }
}

export async function planArticleAction(articleId: string, date: string | null): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(articleId)) return MISSING;
    await planArticle(user.tenantId, articleId, date ? String(date) : null);
    refresh();
    return { ok: true, message: 'Fecha guardada.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar la fecha') };
  }
}

export async function saveArticleHtmlAction(articleId: string, input: { title: string; html: string; version: string }): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(articleId)) return MISSING;
    const r = await saveArticleHtml(user.tenantId, articleId, { title: String(input?.title ?? ''), html: String(input?.html ?? ''), version: String(input?.version ?? '') }, user.name || user.email);
    refresh();
    return { ok: true, message: `Guardado. ${summary(r.checks)}` };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar el texto') };
  }
}

export async function recheckArticleAction(articleId: string, relink: boolean): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(articleId)) return MISSING;
    const checks = await recheck(user.tenantId, articleId, { relink: relink === true });
    refresh();
    return { ok: true, message: summary(checks) };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo comprobar') };
  }
}

export async function prepareImagesAction(articleId: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(articleId)) return MISSING;
    await prepareImages(user.tenantId, articleId);
    refresh();
    return { ok: true, message: 'Imágenes preparadas.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudieron preparar las imágenes') };
  }
}

export async function regenerateImageAction(imageId: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(imageId)) return MISSING;
    await regenerateImage(user.tenantId, imageId);
    refresh();
    return { ok: true, message: 'Imagen nueva.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo generar la imagen') };
  }
}

export async function setImageAltAction(imageId: string, alt: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(imageId)) return MISSING;
    await setAlt(user.tenantId, imageId, String(alt ?? ''));
    refresh();
    return { ok: true, message: 'Texto guardado.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar el texto') };
  }
}

export async function createArticleDraftAction(articleId: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(articleId)) return MISSING;
    const r = await createDraft(user.tenantId, articleId, user.name || user.email);
    await tareasAlDia(user.tenantId, r.projectId);
    refresh();
    return { ok: true, message: r.created ? 'Borrador creado.' : 'Ya tenía borrador.' };
  } catch (e) {
    refresh(); // el control se ha repetido: que se vea el resultado
    return { ok: false, error: publicError(e, 'No se pudo crear el borrador') };
  }
}

/** Lo que llega del navegador, con su forma. */
const elegido = (p: unknown): Elegido | null => {
  const { hash, poner } = (p ?? {}) as { hash?: unknown; poner?: unknown };
  return typeof hash === 'string' ? { hash, poner: Number.isInteger(poner) && Number(poner) > 0 ? Number(poner) : null } : null;
};
/** Publicar cambia la web de un cliente: pide el mismo permiso que los trabajos en webs. */
export async function reviewArticlePublishAction(articleId: string): Promise<{ ok: true; huella: string; cambiado: boolean; yaPublicado: boolean; portadas: Portadas | null; categorias: Categorias | null } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('seo');
    if (!valid(articleId)) return MISSING;
    return { ok: true, ...(await reviewPublish(user.tenantId, articleId)) };
  } catch (e) {
    refresh(); // si lo han borrado en WordPress, se puede crear otro
    return { ok: false, error: publicError(e, 'No se pudo leer el borrador') };
  }
}
export async function publishArticleAction(articleId: string, huella: string, con: AlPublicar = {}): Promise<Res> {
  try {
    const user = await requirePermission('seo');
    if (!valid(articleId)) return MISSING;
    const r = await publishArticle(user.tenantId, articleId, String(huella ?? ''), user.name || user.email, { portada: elegido(con?.portada), categoria: elegido(con?.categoria) });
    await tareasAlDia(user.tenantId, r.projectId);
    refresh();
    return r.pega ? { ok: false, error: 'Está publicado, pero no se ve bien: mira arriba qué le pasa.' } : { ok: true, message: r.measured ? 'Publicado y comprobado. Brain empieza a medirlo.' : 'Publicado y comprobado.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo publicar. Prueba otra vez.') };
  }
}
export async function articleCoversAction(articleId: string): Promise<{ ok: true; portadas: Portadas } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('seo');
    if (!valid(articleId)) return MISSING;
    const portadas = await coverChoices(user.tenantId, articleId);
    return portadas ? { ok: true, portadas } : { ok: false, error: 'En esta web la portada se pone en WordPress.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudieron ver las fotos') };
  }
}
export async function setArticleCoverAction(articleId: string, portada: Elegido): Promise<Res> {
  try {
    const user = await requirePermission('seo');
    const p = elegido(portada);
    if (!valid(articleId) || !p?.poner) return MISSING;
    await setCover(user.tenantId, articleId, { hash: p.hash, poner: p.poner }, user.name || user.email);
    refresh();
    return { ok: true, message: 'Portada puesta. Ábrela para ver cómo queda.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo poner la portada. Prueba otra vez.') };
  }
}
export async function unpublishArticleAction(articleId: string): Promise<Res> {
  try {
    const user = await requirePermission('seo');
    if (!valid(articleId)) return MISSING;
    await tareasAlDia(user.tenantId, await unpublishArticle(user.tenantId, articleId, user.name || user.email));
    refresh();
    return { ok: true, message: 'Vuelve a ser un borrador.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo quitar. Prueba otra vez.') };
  }
}

export async function markArticlePublishedAction(articleId: string, url: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(articleId)) return MISSING;
    const r = await markPublished(user.tenantId, articleId, String(url ?? '').trim(), user.name || user.email);
    await tareasAlDia(user.tenantId, r.projectId);
    refresh();
    return { ok: true, message: r.measured ? 'Publicado. Brain empieza a medirlo.' : 'Publicado. Sin cliente en el proyecto, no se mide.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo marcar como publicado') };
  }
}
