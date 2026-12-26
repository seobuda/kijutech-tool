import 'server-only';

// Núcleo · conexiones del cliente con herramientas externas (27 nov 2026; docs/DISENO-SEO-CIERRE.md §C con la auditoría
// Opus). Decisión de Enric: WordPress en el núcleo (lo usarán SEO, Webs y Ads) y GoHighLevel para los leads.
// Seguridad:
// - El secreto va cifrado (lib/ai/encryption.ts) y nunca sale de aquí (la pantalla recibe solo un resumen enmascarado).
// - WordPress: lista blanca de permisos (solo «Colaborador»), comprobada al conectar Y antes de cada borrador; https, host
//   de una web del cliente, sin seguir redirecciones (publicFetch); cambiar la URL o el usuario obliga a escribir la
//   contraseña otra vez; solo se CREAN entradas en borrador, nunca se edita nada existente.
// - GoHighLevel: host fijo, solo lectura (forms.readonly). De cada lead, lo mínimo (lib/core/leads-rules.ts).
// - Nunca se registran cabeceras ni cuerpos de respuesta en los errores.
import { and, desc, eq, gte, inArray, lt, sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clientConnections, clientLeads, clients, type ClientConnection } from '@/lib/db/schema';
import { decrypt, encrypt } from '@/lib/ai/encryption';
import { publicFetch } from '@/lib/core/net';
import { ensureScheduleIfMissing, registerJobKind, registerProcess } from '@/lib/core/jobs';
import { maskTail, siteHost, WP_MEDIA_ENABLED, wpBaseUrl, wpEditUrl, wpUserProblem } from '@/lib/core/connections-rules';
import { createHash } from 'node:crypto';
import {
  cleanFormRoutes,
  collectGhlForms,
  formsOfDetail,
  GHL_LEADS_PAGE_LIMIT,
  leadClickData,
  leadsSyncMessage,
  makeLeadsCursor,
  nextLeadsStep,
  parseGhlSubmission,
  planLeadsWindow,
  readFormRouting,
  readLeadsCursor,
  readLeadsPage,
  ROUTING_CONSUMER,
  type FormRoute,
  type FormRouting,
  type GhlForm,
  type GhlLeadsStep,
  type GhlLeadsSyncState,
  type LeadChannel
} from '@/lib/core/leads-rules';
import { leadSinks, type NewLeadClick } from '@/lib/core/capabilities';

export class ConnectionError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
  }
}

export type ConnectionView = { kind: 'wordpress' | 'gohighlevel'; baseUrl: string | null; externalId: string | null; username: string | null; secretHint: string; status: string; lastOkAt: string | null; lastError: string | null; lastSyncAt: string | null; detail: Record<string, unknown> };

async function getConn(tenantId: string, clientId: string, kind: 'wordpress' | 'gohighlevel'): Promise<ClientConnection | null> {
  const [c] = await db.select().from(clientConnections).where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.clientId, clientId), eq(clientConnections.kind, kind))).limit(1);
  return c ?? null;
}
const secretOf = (c: ClientConnection) => decrypt(c.secretEncrypted, c.secretIv);

async function ownClient(tenantId: string, clientId: string): Promise<boolean> {
  const [c] = await db.select({ id: clients.id }).from(clients).where(and(eq(clients.id, clientId), eq(clients.tenantId, tenantId))).limit(1);
  return Boolean(c);
}

export async function listConnections(tenantId: string, clientId: string): Promise<ConnectionView[]> {
  const rows = await db.select().from(clientConnections).where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.clientId, clientId)));
  return rows.map((r) => {
    let hint = '••••';
    try {
      hint = maskTail(secretOf(r));
    } catch {}
    return { kind: r.kind as ConnectionView['kind'], baseUrl: r.baseUrl, externalId: r.externalId, username: r.username, secretHint: hint, status: r.status, lastOkAt: r.lastOkAt?.toISOString() ?? null, lastError: r.lastError, lastSyncAt: r.lastSyncAt?.toISOString() ?? null, detail: r.detail };
  });
}

export async function deleteConnection(tenantId: string, clientId: string, kind: 'wordpress' | 'gohighlevel'): Promise<void> {
  await db.delete(clientConnections).where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.clientId, clientId), eq(clientConnections.kind, kind)));
}

async function save(tenantId: string, clientId: string, kind: 'wordpress' | 'gohighlevel', v: { baseUrl: string | null; externalId: string | null; username: string | null; secret: string; detail: Record<string, unknown>; by: string }, createOnly = false) {
  const { encrypted, iv } = encrypt(v.secret);
  const values = { baseUrl: v.baseUrl, externalId: v.externalId, username: v.username, secretEncrypted: encrypted, secretIv: iv, status: 'ok', detail: v.detail, lastOkAt: new Date(), lastError: null, updatedAt: new Date() };
  const insert = db
    .insert(clientConnections)
    .values({ tenantId, clientId, kind, createdBy: v.by.slice(0, 120), ...values });
  if (createOnly) {
    const [saved] = await insert.onConflictDoNothing().returning({ id: clientConnections.id });
    if (!saved) throw new ConnectionError('Ya existe una conexión. Recarga la página.');
    return;
  }
  await insert.onConflictDoUpdate({ target: [clientConnections.tenantId, clientConnections.clientId, clientConnections.kind], set: values });
}

async function markError(id: string, msg: string) {
  await db.update(clientConnections).set({ status: 'error', lastError: msg.slice(0, 300), updatedAt: new Date() }).where(eq(clientConnections.id, id));
}

// --- WordPress -----------------------------------------------------------------------------------------------------

const wpAuth = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass.replace(/\s+/g, ' ').trim()}`).toString('base64')}`;
const WP_UA = 'kijutech-tool/1.0 (+borradores)';

async function wpJson(url: string, init: { method?: string; auth?: string; body?: unknown }): Promise<{ status: number; json: unknown; location: string | null }> {
  const res = await publicFetch(url, {
    method: init.method ?? 'GET',
    headers: { 'user-agent': WP_UA, accept: 'application/json', ...(init.auth ? { authorization: init.auth } : {}), ...(init.body ? { 'content-type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20_000)
  });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json, location: res.headers.get('location') };
}

async function clientWebs(tenantId: string, clientId: string): Promise<string[]> {
  const rows = await db.select({ value: clientAssets.value }).from(clientAssets).where(and(eq(clientAssets.tenantId, tenantId), eq(clientAssets.clientId, clientId), sql`${clientAssets.kind} IN ('web', 'dominio')`));
  return rows.map((r) => r.value ?? '').filter(Boolean);
}

/** Comprueba el usuario (lista blanca). Lanza ConnectionError con el motivo. */
async function wpCheckUser(origin: string, auth: string, opts: { allowMedia?: boolean } = {}): Promise<{ id: number; name: string }> {
  const r = await wpJson(`${origin}/wp-json/wp/v2/users/me?context=edit`, { auth });
  if (r.status >= 300 && r.status < 400) throw new ConnectionError(`La web redirige${r.location ? ` a ${siteHost(r.location) ?? 'otra dirección'}` : ''}: conecta con la dirección final (con o sin www).`);
  if (r.status === 401 || r.status === 403) throw new ConnectionError('WordPress rechazó el usuario o la contraseña de aplicación (o un plugin de seguridad como Wordfence, o el hosting, bloquea las contraseñas de aplicación).');
  if (r.status === 404) throw new ConnectionError('No se encuentra la API de WordPress (/wp-json). ¿Es una web WordPress? ¿Está desactivada la API REST?');
  if (r.status !== 200) throw new ConnectionError(`WordPress respondió ${r.status}.`);
  const me = r.json as { id?: number; name?: string; roles?: unknown; capabilities?: unknown } | null;
  const problem = wpUserProblem(me, opts);
  if (problem) throw new ConnectionError(problem);
  return { id: Number(me!.id), name: String(me!.name ?? '') };
}

/** Conectar (o cambiar) WordPress. Si no se escribe la contraseña, solo vale si la URL y el usuario no cambian. */
export async function connectWordPress(tenantId: string, clientId: string, input: { url: string; username: string; password: string | null }, by: string): Promise<{ user: string }> {
  if (!(await ownClient(tenantId, clientId))) throw new ConnectionError('Cliente no encontrado.');
  const base = wpBaseUrl(input.url, await clientWebs(tenantId, clientId));
  if ('error' in base) throw new ConnectionError(base.error);
  const username = input.username.trim().slice(0, 120);
  if (!username) throw new ConnectionError('Escribe el usuario de WordPress.');
  const prev = await getConn(tenantId, clientId, 'wordpress');
  let password = input.password?.trim() || null;
  if (!password) {
    if (!prev || prev.baseUrl !== base.origin || prev.username !== username) throw new ConnectionError('Escribe la contraseña de aplicación (al cambiar la web o el usuario hay que volver a escribirla).');
    password = secretOf(prev);
  }
  const me = await wpCheckUser(base.origin, wpAuth(username, password));
  await save(tenantId, clientId, 'wordpress', { baseUrl: base.origin, externalId: String(me.id), username, secret: password, detail: { role: 'contributor', displayName: me.name.slice(0, 80) }, by });
  return { user: me.name };
}

/** Crea una entrada NUEVA en borrador. Vuelve a comprobar los permisos antes. Nunca edita nada existente. */
export async function createWordPressDraft(tenantId: string, clientId: string, draft: { title: string; html: string; slug?: string | null; excerpt?: string | null }): Promise<{ postId: number; editUrl: string }> {
  const c = await getConn(tenantId, clientId, 'wordpress');
  if (!c || !c.baseUrl || !c.username) throw new ConnectionError('Este cliente no tiene WordPress conectado (ficha → Webs y cuentas → Conexiones).');
  const auth = wpAuth(c.username, secretOf(c));
  try {
    await wpCheckUser(c.baseUrl, auth);
  } catch (e) {
    if (e instanceof ConnectionError) await markError(c.id, e.userMessage);
    throw e;
  }
  const r = await wpJson(`${c.baseUrl}/wp-json/wp/v2/posts`, { method: 'POST', auth, body: { title: draft.title.slice(0, 200), content: draft.html.slice(0, 100_000), status: 'draft', ...(draft.slug ? { slug: draft.slug.slice(0, 80) } : {}), ...(draft.excerpt ? { excerpt: draft.excerpt.slice(0, 300) } : {}) } });
  const post = r.json as { id?: number; status?: string } | null;
  if (r.status !== 201 || !post?.id) {
    await markError(c.id, `No se pudo crear el borrador (${r.status}).`);
    throw new ConnectionError(`WordPress no creó el borrador (respondió ${r.status}).`);
  }
  await db.update(clientConnections).set({ status: 'ok', lastOkAt: new Date(), lastError: null, updatedAt: new Date() }).where(eq(clientConnections.id, c.id));
  return { postId: post.id, editUrl: wpEditUrl(c.baseUrl, post.id) };
}

const MEDIA_EXT: Record<string, string> = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' };
/**
 * Sube una imagen a la biblioteca de medios y, si se pide, la pone de portada de un borrador nuestro (SEO v2, 26 dic 2026).
 * APAGADO: con WP_MEDIA_ENABLED en false no hace ninguna petición, y nadie lo llama todavía.
 */
export async function uploadWordPressMedia(tenantId: string, clientId: string, file: { data: Buffer; mime: string; name: string; alt: string }, featuredFor?: number): Promise<{ mediaId: number; url: string | null }> {
  if (!WP_MEDIA_ENABLED) throw new ConnectionError('Subir imágenes a WordPress no está activado.');
  const ext = MEDIA_EXT[file.mime];
  if (!ext || file.data.length > 5 * 1024 * 1024) throw new ConnectionError('La imagen no es válida o pesa más de 5 MB.');
  const c = await getConn(tenantId, clientId, 'wordpress');
  if (!c || !c.baseUrl || !c.username) throw new ConnectionError('Este cliente no tiene WordPress conectado (ficha → Webs y cuentas → Conexiones).');
  const auth = wpAuth(c.username, secretOf(c));
  await wpCheckUser(c.baseUrl, auth, { allowMedia: true });
  const name = `${file.name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 60) || 'imagen'}.${ext}`;
  const res = await publicFetch(`${c.baseUrl}/wp-json/wp/v2/media`, {
    method: 'POST',
    headers: { 'user-agent': WP_UA, accept: 'application/json', authorization: auth, 'content-type': file.mime, 'content-disposition': `attachment; filename="${name}"`, 'content-length': String(file.data.length) },
    body: file.data as unknown as string, // el socket admite bytes; el tipo común solo declara texto
    signal: AbortSignal.timeout(60_000)
  });
  const media = (await res.json().catch(() => null)) as { id?: number; source_url?: string } | null;
  if (res.status !== 201 || !media?.id) throw new ConnectionError(`WordPress no guardó la imagen (respondió ${res.status}).`);
  await wpJson(`${c.baseUrl}/wp-json/wp/v2/media/${Math.trunc(media.id)}`, { method: 'POST', auth, body: { alt_text: file.alt.slice(0, 200) } });
  if (featuredFor) {
    // Solo sobre un borrador: nunca se toca una entrada publicada.
    const post = await wpJson(`${c.baseUrl}/wp-json/wp/v2/posts/${Math.trunc(featuredFor)}?context=edit`, { auth });
    if ((post.json as { status?: string } | null)?.status !== 'draft') throw new ConnectionError('La portada solo se pone en un borrador.');
    const r = await wpJson(`${c.baseUrl}/wp-json/wp/v2/posts/${Math.trunc(featuredFor)}`, { method: 'POST', auth, body: { featured_media: media.id } });
    if (r.status !== 200) throw new ConnectionError(`WordPress no puso la portada (respondió ${r.status}).`);
  }
  const url = typeof media.source_url === 'string' && /^https:\/\//.test(media.source_url) && siteHost(media.source_url) === siteHost(c.baseUrl) ? media.source_url : null;
  return { mediaId: media.id, url };
}

/** Estado de una entrada creada por nosotros: si ya está publicada, su URL (solo si es de la web del cliente). */
export async function wordPressPostState(tenantId: string, clientId: string, postId: number): Promise<{ status: string; url: string | null } | null> {
  const c = await getConn(tenantId, clientId, 'wordpress');
  if (!c || !c.baseUrl || !c.username) return null;
  const r = await wpJson(`${c.baseUrl}/wp-json/wp/v2/posts/${Math.trunc(postId)}?context=edit`, { auth: wpAuth(c.username, secretOf(c)) });
  if (r.status === 404 || r.status === 410) return { status: 'borrado', url: null };
  if (r.status !== 200) return null;
  const p = r.json as { status?: string; link?: string } | null;
  const link = typeof p?.link === 'string' && /^https:\/\//.test(p.link) && siteHost(p.link) === siteHost(c.baseUrl) ? p.link : null;
  return { status: String(p?.status ?? ''), url: p?.status === 'publish' ? link : null };
}

export async function hasWordPress(tenantId: string, clientId: string): Promise<boolean> {
  const c = await getConn(tenantId, clientId, 'wordpress');
  return Boolean(c && c.status === 'ok');
}

// --- GoHighLevel (leads, solo lectura) -------------------------------------------------------------------------------

const GHL = 'https://services.leadconnectorhq.com';
const GHL_HEADERS = (token: string) => ({ Authorization: `Bearer ${token}`, Version: '2021-07-28', Accept: 'application/json', 'User-Agent': 'kijutech-tool/1.0' });

async function ghlGet<T>(token: string, path: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${GHL}${path}`, { headers: GHL_HEADERS(token), signal: AbortSignal.timeout(30_000), cache: 'no-store' });
    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 11_000));
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new ConnectionError('GoHighLevel rechazó el token (¿caducado, rotado o sin el permiso forms.readonly?).');
    if (!res.ok) throw new ConnectionError(`GoHighLevel respondió ${res.status}.`);
    return (await res.json()) as T;
  }
}

export async function connectGoHighLevel(tenantId: string, clientId: string, input: { locationId: string; token: string | null }, by: string, initial?: { consumer:string; routes: Record<string,FormRoute> }): Promise<{ forms: number }> {
  if (!(await ownClient(tenantId, clientId))) throw new ConnectionError('Cliente no encontrado.');
  const locationId = input.locationId.trim();
  if (!/^[A-Za-z0-9]{8,40}$/.test(locationId)) throw new ConnectionError('El ID de la subcuenta no es válido (GoHighLevel → Ajustes → Perfil de empresa).');
  const prev = await getConn(tenantId, clientId, 'gohighlevel');
  if (initial && prev) throw new ConnectionError('Ya existe una conexión. Recarga la página.');
  let token = input.token?.trim() || null;
  if (!token) {
    if (!prev || prev.externalId !== locationId) throw new ConnectionError('Escribe el token de la integración privada.');
    token = secretOf(prev);
  }
  const forms = await ghlForms(token, locationId);
  // ADS-17-GHL: al rotar el token de la MISMA subcuenta se conserva el reparto de formularios; con otra subcuenta se
  // descarta (sus formularios ya no son los de antes).
  const keepRouting = prev && prev.externalId === locationId && prev.detail?.formRouting ? { formRouting: prev.detail.formRouting } : {};
  let routing = keepRouting;
  if (initial) {
    const clean = cleanFormRoutes(initial.routes, new Set(forms.forms.map(f=>f.id)), new Set());
    if (!ROUTING_CONSUMER.test(initial.consumer) || !clean.ok || !Object.keys(clean.routes).length)
      throw new ConnectionError('Comprueba el ID del formulario en la subcuenta. No se guardó la conexión.');
    routing = { formRouting: { [initial.consumer]: { version:1, updatedAt:new Date().toISOString(), updatedBy:by.slice(0,120), routes:clean.routes } } };
  }
  await save(tenantId, clientId, 'gohighlevel', { baseUrl: null, externalId: locationId, username: null, secret: token, detail: { forms: forms.forms, formsTruncated: forms.truncated, ...routing }, by }, !!initial);
  // ADS-17-GHL: con otra subcuenta, la fecha de la última descarga era de la anterior; se reinicia para que la nueva baje
  // sus 35 días y no herede la ventana (el punto de control ya se descartó al reescribir `detail`).
  if (prev && prev.externalId !== locationId) {
    await db
      .update(clientConnections)
      .set({ lastSyncAt: null })
      .where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.clientId, clientId), eq(clientConnections.kind, 'gohighlevel'), eq(clientConnections.externalId, locationId)));
  }
  await ensureScheduleIfMissing(tenantId, LEADS_SYNC, '', 1440, new Date(Date.now() + 60_000));
  return { forms: forms.forms.length };
}

/** Todos los formularios de la subcuenta, paginados (ADS-17-GHL). Solo lectura (forms.readonly). */
function ghlForms(token: string, locationId: string): Promise<{ forms: GhlForm[]; truncated: boolean }> {
  return collectGhlForms((skip, limit) => ghlGet<unknown>(token, `/forms/?locationId=${encodeURIComponent(locationId)}&skip=${skip}&limit=${limit}`));
}

/** Guarda la lista de formularios FUSIONANDO con `detail` (nunca pisa el reparto que otra persona guardó a la vez). */
async function mergeFormsDetail(id: string, forms: { forms: GhlForm[]; truncated: boolean }, extra: Partial<typeof clientConnections.$inferInsert> = {}) {
  await db
    .update(clientConnections)
    .set({ ...extra, detail: sql`${clientConnections.detail} || ${JSON.stringify({ forms: forms.forms, formsTruncated: forms.truncated })}::jsonb`, updatedAt: new Date() })
    .where(eq(clientConnections.id, id));
}

// --- Reparto de formularios por consumidor (ADS-17-GHL) -------------------------------------------------------------

export type GhlFormsView = {
  connected: boolean;
  status: 'ok' | 'error' | null;
  forms: GhlForm[];
  formsTruncated: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
};

/** Formularios conocidos de la conexión (sin llamar a GoHighLevel). Nunca devuelve el token ni el id de la subcuenta. */
export async function ghlFormsView(tenantId: string, clientId: string): Promise<GhlFormsView> {
  if (!(await ownClient(tenantId, clientId))) throw new ConnectionError('Cliente no encontrado.');
  const c = await getConn(tenantId, clientId, 'gohighlevel');
  if (!c) return { connected: false, status: null, forms: [], formsTruncated: false, lastSyncAt: null, lastError: null };
  return {
    connected: true,
    status: c.status === 'error' ? 'error' : 'ok',
    forms: formsOfDetail(c.detail),
    formsTruncated: Boolean(c.detail?.formsTruncated),
    lastSyncAt: c.lastSyncAt?.toISOString() ?? null,
    lastError: c.lastError
  };
}

/** Vuelve a pedir la lista de formularios a GoHighLevel (lectura) y la guarda sin tocar el reparto. */
export async function refreshGhlForms(tenantId: string, clientId: string): Promise<{ forms: number; truncated: boolean }> {
  if (!(await ownClient(tenantId, clientId))) throw new ConnectionError('Cliente no encontrado.');
  const c = await getConn(tenantId, clientId, 'gohighlevel');
  if (!c || !c.externalId) throw new ConnectionError('Este cliente no tiene GoHighLevel conectado (ficha → Webs y cuentas → Conexiones).');
  try {
    const forms = await ghlForms(secretOf(c), c.externalId);
    await mergeFormsDetail(c.id, forms, { status: 'ok', lastOkAt: new Date(), lastError: null });
    return { forms: forms.forms.length, truncated: forms.truncated };
  } catch (e) {
    await markError(c.id, e instanceof ConnectionError ? e.userMessage : 'Fallo al leer los formularios.');
    throw e;
  }
}

/** Reparto de un consumidor. null = el cliente no tiene GoHighLevel conectado. */
export async function ghlFormRouting(tenantId: string, clientId: string, consumer: string): Promise<FormRouting | null> {
  if (!ROUTING_CONSUMER.test(consumer)) throw new ConnectionError('Consumidor no válido.');
  const c = await getConn(tenantId, clientId, 'gohighlevel');
  return c ? readFormRouting(c.detail, consumer) : null;
}

/**
 * Guarda el reparto de un consumidor. Comprueba en el servidor que el cliente es de la cuenta, que hay conexión y que cada
 * formulario es de la subcuenta conectada. Concurrencia optimista: si otra persona guardó antes (otra versión) o cambió la
 * subcuenta entre medias, no guarda y pide recargar. Fusiona con `detail` en una sola sentencia.
 */
export async function saveGhlFormRouting(tenantId: string, clientId: string, consumer: string, routes: Record<string, FormRoute>, opts: { expectedVersion: number; by: string }): Promise<FormRouting> {
  if (!ROUTING_CONSUMER.test(consumer)) throw new ConnectionError('Consumidor no válido.');
  if (!(await ownClient(tenantId, clientId))) throw new ConnectionError('Cliente no encontrado.');
  const c = await getConn(tenantId, clientId, 'gohighlevel');
  if (!c || !c.externalId) throw new ConnectionError('Este cliente no tiene GoHighLevel conectado.');
  const cur = readFormRouting(c.detail, consumer);
  if (!Number.isInteger(opts.expectedVersion) || opts.expectedVersion !== cur.version) throw new ConnectionError('Otra persona cambió este reparto mientras lo editabas: recarga la página.');
  const clean = cleanFormRoutes(routes, new Set(formsOfDetail(c.detail).map((f) => f.id)), new Set(Object.keys(cur.routes)));
  if (!clean.ok) throw new ConnectionError(clean.error);
  const next: FormRouting = { version: cur.version + 1, updatedAt: new Date().toISOString(), updatedBy: opts.by.slice(0, 120), routes: clean.routes };
  const done = await db
    .update(clientConnections)
    .set({
      detail: sql`${clientConnections.detail} || jsonb_build_object('formRouting', coalesce(${clientConnections.detail}->'formRouting', '{}'::jsonb) || jsonb_build_object(${consumer}::text, ${JSON.stringify(next)}::jsonb))`,
      updatedAt: new Date()
    })
    .where(
      and(
        eq(clientConnections.id, c.id),
        eq(clientConnections.tenantId, tenantId),
        eq(clientConnections.clientId, clientId),
        eq(clientConnections.externalId, c.externalId),
        sql`coalesce((${clientConnections.detail}->'formRouting'->${consumer}::text->>'version')::int, 0) = ${cur.version}`
      )
    )
    .returning({ id: clientConnections.id });
  if (!done.length) throw new ConnectionError('Otra persona cambió este reparto mientras lo editabas: recarga la página.');
  return next;
}

/**
 * Pasa a los sumideros registrados los leads de una página con su identificador de clic (nunca se guarda aquí). Devuelve
 * false si algún sumidero falló: entonces la descarga no avanza su fecha y la siguiente se los vuelve a pasar.
 */
async function notifyLeadSinks(tenantId: string, clientId: string, raws: unknown[]): Promise<boolean> {
  const sinks = leadSinks();
  if (!sinks.length) return true;
  const parsed = raws.map((raw) => ({ l: parseGhlSubmission(raw), c: leadClickData(raw) })).filter((x): x is { l: NonNullable<ReturnType<typeof parseGhlSubmission>>; c: ReturnType<typeof leadClickData> } => Boolean(x.l));
  if (!parsed.length) return true;
  const ids = await db
    .select({ id: clientLeads.id, externalId: clientLeads.externalId })
    .from(clientLeads)
    .where(and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, clientId), eq(clientLeads.provider, 'gohighlevel'), inArray(clientLeads.externalId, parsed.map((p) => p.l.externalId))));
  const byExt = new Map(ids.map((i) => [i.externalId, i.id]));
  const items: NewLeadClick[] = parsed
    .filter((p) => byExt.has(p.l.externalId))
    .map(({ l, c }) => ({ leadId: byExt.get(l.externalId) as string, externalId: l.externalId, submittedAt: l.submittedAt, formId: l.formId, pageUrl: l.pageUrl, channel: l.channel, gclid: c.gclid, gbraid: c.gbraid, wbraid: c.wbraid, msclkid: c.msclkid, fbclid: c.fbclid, utm: c.utm, consent: c.consent, personalization: c.personalization, clickAt: c.clickAt }));
  if (!items.length) return true;
  let ok = true;
  for (const [key, fn] of sinks) {
    try {
      await fn(tenantId, clientId, items);
    } catch (e) {
      ok = false;
      console.error(`[núcleo] leads: sumidero ${key}:`, e instanceof Error ? e.message : 'error');
    }
  }
  return ok;
}

/**
 * Huella de la subcuenta para el punto de control (ADS-17-GHL): atada a cuenta, cliente y subcuenta, sin guardar el id de
 * la subcuenta en el cursor. Un cursor de otra subcuenta (o copiado de otro cliente) no coincide y se descarta.
 */
const leadsLoc = (tenantId: string, clientId: string, locationId: string) => createHash('sha256').update(`${tenantId}:${clientId}:${locationId}`).digest('hex').slice(0, 32);

/** Filtro de la conexión EXACTA con la que empezó la descarga: si cambian la subcuenta entre medias, ya no coincide. */
const sameConn = (c: ClientConnection, tenantId: string, clientId: string, locationId: string) =>
  and(eq(clientConnections.id, c.id), eq(clientConnections.tenantId, tenantId), eq(clientConnections.clientId, clientId), eq(clientConnections.kind, 'gohighlevel'), eq(clientConnections.externalId, locationId));

export type LeadsSyncResult = { added: number; pages: number; state: GhlLeadsSyncState; complete: boolean };

/**
 * Descarga los envíos de un cliente por ventanas con punto de control (ADS-17-GHL; reglas en lib/core/leads-rules.ts).
 * - Ventana nueva: desde la última descarga completa − 2 días (35 días la primera). A medias: retoma la misma ventana.
 * - Cada página se guarda en una transacción que bloquea la fila de la conexión y comprueba que sigue siendo la misma
 *   subcuenta: si alguien conecta otra entre medias, la descarga se cancela sin guardar ni cursor ni fecha ni formularios.
 * - Si un sumidero falla, la ventana termina «incompleta» y `lastSyncAt` no avanza (la siguiente vuelve a pasar esos envíos).
 */
export async function syncClientLeads(tenantId: string, clientId: string): Promise<LeadsSyncResult> {
  const c = await getConn(tenantId, clientId, 'gohighlevel');
  if (!c || !c.externalId) return { added: 0, pages: 0, state: 'completo', complete: true };
  const locationId = c.externalId;
  const token = secretOf(c);
  const loc = leadsLoc(tenantId, clientId, locationId);
  const w = planLeadsWindow(readLeadsCursor(c.detail, loc), c.lastSyncAt, new Date());
  const where = sameConn(c, tenantId, clientId, locationId);
  const cancelled = (added: number, pages: number): LeadsSyncResult => ({ added, pages, state: 'cancelado', complete: false });
  let added = 0;
  let pages = 0;
  try {
    const forms = await ghlForms(token, locationId);
    const names = new Map(forms.forms.map((f) => [f.id, f.name]));
    let sinkFailed = w.sinkFailed;
    let page = w.startPage;
    let step: GhlLeadsStep;
    for (;;) {
      const r = await ghlGet<unknown>(token, `/forms/submissions?locationId=${encodeURIComponent(locationId)}&startAt=${w.from}&endAt=${w.to}&page=${page}&limit=${GHL_LEADS_PAGE_LIMIT}`);
      pages++;
      // ADS-17-CURSOR: una respuesta 200 inesperada o incoherente no es «vacía». Se valida ANTES de guardar nada y, si no
      // vale, falla cerrada: el catch de abajo marca el error, conserva el cursor anterior y no avanza `lastSyncAt`.
      const pg = readLeadsPage(r, page, GHL_LEADS_PAGE_LIMIT);
      if (!pg.ok) {
        console.error('[núcleo] leads: respuesta de GoHighLevel no válida:', pg.reason);
        throw new ConnectionError('GoHighLevel devolvió una respuesta incompleta o incoherente al descargar los leads: no se ha dado por terminada la descarga.');
      }
      const raws = pg.submissions;
      const leads = raws.map(parseGhlSubmission).filter((x): x is NonNullable<typeof x> => Boolean(x));
      if (leads.length) {
        const ins = await db.transaction(async (tx) => {
          const [still] = await tx.select({ id: clientConnections.id }).from(clientConnections).where(where).for('update');
          if (!still) return null;
          return tx
            .insert(clientLeads)
            .values(leads.map((l) => ({ tenantId, clientId, provider: 'gohighlevel', externalId: l.externalId, formId: l.formId, formName: l.formId ? (names.get(l.formId) ?? null) : null, pageUrl: l.pageUrl, referrer: l.referrer, channel: l.channel, utm: l.utm, hasGclid: l.hasGclid, submittedAt: l.submittedAt })))
            .onConflictDoNothing()
            .returning({ id: clientLeads.id });
        });
        if (!ins) return cancelled(added, pages);
        added += ins.length;
        // 29 nov 2026: sumideros de leads con su identificador de clic (lib/core/capabilities.ts, registerLeadSink). Se
        // les pasan TODOS los leads de la página (también los ya guardados: la ventana se solapa), para que un sumidero
        // que falló una vez los recoja en la siguiente; cada sumidero es idempotente. El núcleo no guarda nada de esto.
        if (!(await notifyLeadSinks(tenantId, clientId, raws))) sinkFailed = true;
      }
      step = nextLeadsStep(page, pages, raws.length, pg.nextPage);
      if (step.kind !== 'next') break;
      page = step.page;
    }

    const now = new Date();
    const formsJson = JSON.stringify({ forms: forms.forms, formsTruncated: forms.truncated });
    let state: GhlLeadsSyncState;
    let set: Partial<Pick<typeof clientConnections.$inferInsert, 'status' | 'lastOkAt' | 'lastError' | 'lastSyncAt'>>;
    let detailExpr: SQL;
    if (step.kind === 'checkpoint' || step.kind === 'stuck') {
      // A medias o atascado: se guarda (o conserva) el punto de control y `lastSyncAt` NO avanza.
      state = step.kind === 'checkpoint' ? 'parcial' : 'atascado';
      const cursor = makeLeadsCursor(loc, w, step.kind === 'checkpoint' ? step.page : Math.max(2, page), sinkFailed);
      const meta = JSON.stringify({ leadsCursor: cursor, leadsSync: { state, at: now.toISOString() } });
      set = {
        ...(state === 'parcial' ? { status: 'ok', lastOkAt: now } : { status: 'error' }),
        lastError: leadsSyncMessage(state, step.kind === 'stuck' ? step.reason : undefined)
      };
      detailExpr = sql`${clientConnections.detail} || ${formsJson}::jsonb || ${meta}::jsonb`;
    } else {
      // Ventana terminada: se borra el cursor. Sin fallos de sumidero, `lastSyncAt` avanza a la hora en que EMPEZÓ la ventana.
      state = sinkFailed ? 'incompleto' : 'completo';
      const meta = JSON.stringify({ leadsSync: { state, at: now.toISOString() } });
      set = { status: 'ok', lastOkAt: now, lastError: leadsSyncMessage(state), ...(sinkFailed ? {} : { lastSyncAt: w.startedAt }) };
      detailExpr = sql`(${clientConnections.detail} - 'leadsCursor') || ${formsJson}::jsonb || ${meta}::jsonb`;
    }
    // ADS-17-GHL: se fusiona con `detail` (no se pisa el reparto guardado durante la descarga) y solo si la conexión sigue
    // siendo la misma subcuenta.
    const done = await db
      .update(clientConnections)
      .set({ ...set, detail: detailExpr, updatedAt: now })
      .where(where)
      .returning({ id: clientConnections.id });
    if (!done.length) return cancelled(added, pages);
    // Retención: 25 meses (los leads de más de dos años ya no sirven para comparar con el año anterior).
    await db.delete(clientLeads).where(and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, clientId), lt(clientLeads.submittedAt, new Date(Date.now() - 25 * 31 * 86_400_000))));
    return { added, pages, state, complete: state === 'completo' };
  } catch (e) {
    // El error solo se apunta en la conexión con la que empezó (no en una subcuenta nueva conectada entre medias). El cursor
    // guardado se conserva: la siguiente pasada retoma sin saltarse nada.
    await db
      .update(clientConnections)
      .set({ status: 'error', lastError: (e instanceof ConnectionError ? e.userMessage : 'Fallo al descargar los leads.').slice(0, 300), updatedAt: new Date() })
      .where(where);
    throw e;
  }
}

export async function syncAllLeads(tenantId: string): Promise<{ clients: number; added: number }> {
  const rows = await db.select({ clientId: clientConnections.clientId }).from(clientConnections).where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.kind, 'gohighlevel')));
  let added = 0;
  for (const r of rows) {
    try {
      added += (await syncClientLeads(tenantId, r.clientId)).added;
    } catch (e) {
      console.error('[núcleo] leads: cliente', r.clientId, e instanceof Error ? e.message : 'error');
    }
  }
  return { clients: rows.length, added };
}

export type LeadsSummary = {
  connected: boolean;
  lastSyncAt: string | null;
  byMonth: { month: string; total: number; organico: number }[];
  byChannel: { channel: LeadChannel; n: number }[];
  byPage: { url: string; n: number; organico: number }[];
  thisMonth: number;
  prevMonth: number;
};

/** Resumen de leads de un cliente (para el panel en vivo y el informe): solo tablas propias, sin llamadas externas. */
export async function leadsSummary(tenantId: string, clientId: string, months = 12): Promise<LeadsSummary> {
  const c = await getConn(tenantId, clientId, 'gohighlevel');
  const since = new Date(Date.now() - months * 31 * 86_400_000);
  const base = and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, clientId), gte(clientLeads.submittedAt, since));
  const [byMonth, byChannel, byPage] = await Promise.all([
    db
      .select({ month: sql<string>`to_char(${clientLeads.submittedAt} AT TIME ZONE 'Europe/Madrid', 'YYYY-MM')`, total: sql<number>`count(*)::int`, organico: sql<number>`count(*) FILTER (WHERE ${clientLeads.channel} = 'organico')::int` })
      .from(clientLeads)
      .where(base)
      .groupBy(sql`1`)
      .orderBy(sql`1`),
    db.select({ channel: clientLeads.channel, n: sql<number>`count(*)::int` }).from(clientLeads).where(and(base, gte(clientLeads.submittedAt, new Date(Date.now() - 90 * 86_400_000)))).groupBy(clientLeads.channel).orderBy(desc(sql`2`)),
    db
      .select({ url: clientLeads.pageUrl, n: sql<number>`count(*)::int`, organico: sql<number>`count(*) FILTER (WHERE ${clientLeads.channel} = 'organico')::int` })
      .from(clientLeads)
      .where(and(base, gte(clientLeads.submittedAt, new Date(Date.now() - 90 * 86_400_000)), sql`${clientLeads.pageUrl} IS NOT NULL`))
      .groupBy(clientLeads.pageUrl)
      .orderBy(desc(sql`2`))
      .limit(15)
  ]);
  const ym = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' }).format(d).slice(0, 7);
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 15);
  return {
    connected: Boolean(c),
    lastSyncAt: c?.lastSyncAt?.toISOString() ?? null,
    byMonth: byMonth.map((r) => ({ month: r.month, total: Number(r.total), organico: Number(r.organico) })),
    byChannel: byChannel.map((r) => ({ channel: r.channel as LeadChannel, n: Number(r.n) })),
    byPage: byPage.map((r) => ({ url: r.url!, n: Number(r.n), organico: Number(r.organico) })),
    thisMonth: Number(byMonth.find((m) => m.month === ym(now))?.total ?? 0),
    prevMonth: Number(byMonth.find((m) => m.month === ym(prev))?.total ?? 0)
  };
}

export const LEADS_SYNC = 'clientes.leads';
let registered = false;
export function registerConnectionJobs(): void {
  if (registered) return;
  registered = true;
  registerJobKind({ kind: LEADS_SYNC, timeoutS: 600, maxConcurrent: 1, maxAttempts: 2, run: async (ctx) => syncAllLeads(ctx.tenantId) });
  registerProcess({ key: LEADS_SYNC, scopeType: 'cuenta', label: 'Clientes: leads de GoHighLevel (formularios de la web)', defaultEveryMinutes: 1440, enqueue: () => ({ kind: LEADS_SYNC, priority: 7 }) });
}
