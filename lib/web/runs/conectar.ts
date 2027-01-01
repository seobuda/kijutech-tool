import 'server-only';

// Módulo Web · conectar una web en tres pasos (30 dic 2026): instalar el plugin, pegar un código y comprobar. El código lleva la
// clave; se enseña una vez y se guarda cifrada.
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, webSites, type WebSite } from '@/lib/db/schema';
import { normalizeDomain } from '@/lib/web/rules';
import { connection, connectorFor, createSite, findSiteByDomain, getSite, getWebSettings, logOperation, rotateConnectorSecret, WebError } from '@/lib/web/store';
import type { HttpFn } from '@/lib/web/http';
import { ConectorError, leerSitio, type Entorno } from '@/lib/web/runs/protocolo';
import { envDe } from '@/lib/web/runs/entorno';
import { RECETAS } from '@/lib/web/runs/recetas';
import { webDeProyecto } from '@/lib/web/runs/register';

/** Lo que se pega en el plugin: `kiju2_` y, en base64url, la clave y quién la usa (el plugin lo enseña). */
export const codigoDe = (k: { keyId: string; secret: string }, origen: string): string => `kiju2_${Buffer.from(JSON.stringify({ k: k.keyId, s: k.secret, o: origen })).toString('base64url')}`;
const BRAIN = 'https://brain.kijutech.com';
const otraW = (d: string) => (d.startsWith('www.') ? d.slice(4) : `www.${d}`);

export async function prepararConexion(tenantId: string, projectId: string, webUrl: string | null, by: string): Promise<{ siteId: string; codigo: string }> {
  const ajustes = await getWebSettings(tenantId);
  if (!ajustes.enabled || ajustes.mode !== 'real') throw new WebError('Los trabajos en webs están apagados. Los enciende un administrador en Webs → Ajustes.');
  const [p] = await db.select({ name: projects.name, clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new WebError('Ese proyecto ya no existe.');
  const dominio = normalizeDomain(webUrl ?? '');
  if (!dominio) throw new WebError('El proyecto no tiene web: ponla en Editar proyecto.');
  let site: WebSite | null = await webDeProyecto(tenantId, projectId, webUrl);
  if (!site) {
    if ((await findSiteByDomain(tenantId, dominio)) ?? (await findSiteByDomain(tenantId, otraW(dominio)))) throw new WebError('Esa web está registrada como Astro: Brain solo se conecta a WordPress.');
    site = await createSite(tenantId, { name: p.name, kind: 'wordpress', ownership: p.clientId ? 'cliente' : 'propia', domain: dominio, clientId: p.clientId }, by);
  }
  if (site.clientId && p.clientId && site.clientId !== p.clientId) throw new WebError('Esa web está asignada a otro cliente en Webs.');
  const k = await rotateConnectorSecret(tenantId, site.id);
  await db.update(webSites).set({ projectId, clientId: site.clientId ?? p.clientId, checkedAt: null, env: { ...site.env, noEsWordPress: false }, updatedAt: new Date() }).where(and(eq(webSites.id, site.id), eq(webSites.tenantId, tenantId)));
  await logOperation(tenantId, site.id, { kind: 'conectar', status: 'ok', summary: 'Código de conexión nuevo.', by });
  return { siteId: site.id, codigo: codigoDe(k, BRAIN) };
}

/** Lo dice una persona cuando Brain no lo puede ver solo. Se deshace con `no: false` o generando un código. */
export async function marcarSinWordPress(tenantId: string, projectId: string, webUrl: string | null, by: string, no = true): Promise<void> {
  const [p] = await db.select({ name: projects.name, clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  const dominio = normalizeDomain(webUrl ?? '');
  if (!p || !dominio) throw new WebError('El proyecto no tiene web: ponla en Editar proyecto.');
  let site = await webDeProyecto(tenantId, projectId, webUrl);
  if (!site && ((await findSiteByDomain(tenantId, dominio)) ?? (await findSiteByDomain(tenantId, otraW(dominio))))) return;
  if (site?.checkedAt) throw new WebError('Esa web ya está conectada con el plugin de WordPress.');
  if (site?.clientId && p.clientId && site.clientId !== p.clientId) throw new WebError('Esa web está asignada a otro cliente en Webs.');
  site ??= await createSite(tenantId, { name: p.name, kind: 'wordpress', ownership: p.clientId ? 'cliente' : 'propia', domain: dominio, clientId: p.clientId }, by);
  await db.update(webSites).set({ projectId, env: { ...site.env, noEsWordPress: no }, updatedAt: new Date() }).where(and(eq(webSites.id, site.id), eq(webSites.tenantId, tenantId)));
  await logOperation(tenantId, site.id, { kind: 'conectar', status: 'ok', summary: no ? 'Marcada como web que no es WordPress.' : 'Vuelve a ser una web WordPress.', by });
}

/** Pregunta al plugin quién es. Si la web vive con (o sin) www, se corrige sola. */
export async function comprobarConexion(tenantId: string, siteId: string, by: string, deps: { http?: HttpFn; origen?: string } = {}): Promise<Entorno> {
  const site = await getSite(tenantId, siteId);
  const conn = site && connectorFor(site);
  if (!site || !conn) throw new WebError('Falta generar el código de conexión.');
  const c = await connection(tenantId);
  const http = deps.http ?? (c.mode === 'real' ? c.http : null);
  if (!http) throw new WebError('Los trabajos en webs están apagados.');
  let dominio = site.domain;
  const pregunta = (origin: string) => leerSitio(http, { ...conn, origin });
  let e: Entorno;
  try {
    e = await pregunta(deps.origen ?? conn.origin).catch(async (x) => {
      if (deps.origen || !(x instanceof ConectorError) || x.status < 300 || x.status >= 400) throw x;
      const otra = otraW(site.domain);
      if (await findSiteByDomain(tenantId, otra)) throw x;
      const r = await pregunta(`https://${otra}`);
      dominio = otra;
      return r;
    });
  } catch (x) {
    if (x instanceof ConectorError) throw new WebError(x.message);
    throw x;
  }
  if (!(Number(e.protocolo) >= 2)) throw new WebError('El plugin de esa web es antiguo: instala el nuevo.');
  if (!e.capacidades?.length) throw new WebError('El plugin responde, pero tiene todos los permisos apagados en sus ajustes.');
  // Se funde: ahí vive también lo que Brain sabe de la web (su última prueba de correo, el diagnóstico).
  await db.update(webSites).set({ domain: dominio, env: sql`coalesce(${webSites.env}, '{}'::jsonb) || ${JSON.stringify(envDe(e))}::jsonb`, checkedAt: new Date(), lastError: null, status: site.status === 'pausada' ? 'pausada' : 'activa', updatedAt: new Date() }).where(and(eq(webSites.id, site.id), eq(webSites.tenantId, tenantId)));
  await logOperation(tenantId, site.id, { kind: 'conectar', status: 'ok', summary: `Conectada: plugin ${e.version}, WordPress ${e.wp}.`, by });
  return e;
}

/** Solo en una web de pruebas trabajan las habilidades que aún no han pasado su prueba real. */
export async function marcarPruebas(tenantId: string, siteId: string, si: boolean, by: string): Promise<void> {
  const site = await getSite(tenantId, siteId);
  if (!site) throw new WebError('Esa web ya no existe.');
  await db.update(webSites).set({ testSite: si, updatedAt: new Date() }).where(and(eq(webSites.id, site.id), eq(webSites.tenantId, tenantId)));
  await logOperation(tenantId, site.id, { kind: 'ajustes', status: 'ok', summary: si ? 'Marcada como web de pruebas.' : 'Ya no es una web de pruebas.', by });
}

export async function ajustarWeb(tenantId: string, siteId: string, v: { activa: boolean; apagadas: string[] }, by: string): Promise<void> {
  const site = await getSite(tenantId, siteId);
  if (!site) throw new WebError('Esa web ya no existe.');
  await db.update(webSites).set({ execEnabled: v.activa, recipesOff: v.apagadas.filter((r) => Object.hasOwn(RECETAS, r)), updatedAt: new Date() }).where(and(eq(webSites.id, site.id), eq(webSites.tenantId, tenantId)));
  await logOperation(tenantId, site.id, { kind: 'ajustes', status: 'ok', summary: v.activa ? `Brain puede trabajar en esta web${v.apagadas.length ? `, menos: ${v.apagadas.join(', ')}` : ''}.` : 'Trabajos de Brain apagados en esta web.', by });
}
