// Módulo Web · cliente del conector propio de WordPress (11 dic 2026; plugin en
// integrations/wordpress-connector/kijutech-connector). Cada petición va firmada con HMAC-SHA256 (lib/web/hmac.ts) y por
// «?rest_route=» (funciona con o sin enlaces permanentes). Solo las rutas de la lista blanca del plugin.
import { signedHeaders } from '@/lib/web/hmac';
import { parseJson, WebHttpError, type HttpFn } from '@/lib/web/http';
import type { Builder, EditableNode, PatchChange, PatchOp } from '@/lib/web/page-schema';

export type ConnectorSite = { origin: string; keyId: string; secret: string };
export type SiteInfo = { wp: string; php: string; builders: string[]; cache: string[]; connector: string; name: string; url: string };
export type PageSchema = { page_id: number; title: string; url: string; builder: Builder; nodes: EditableNode[] };
export type PatchResponse = { ok: boolean; simulado: boolean; cambios: PatchChange[]; errores?: string[]; copia_id?: string; url?: string; purgado?: string[] };
export type BackupInfo = { id: string; fecha: string; autor: string; builder: string };

const ROUTES = {
  info: () => '/kijutech/v1/sitio',
  schema: (id: number) => `/kijutech/v1/pagina/${id}/esquema`,
  patch: (id: number) => `/kijutech/v1/pagina/${id}/parche`,
  backups: (id: number) => `/kijutech/v1/pagina/${id}/copias`,
  restore: (id: number) => `/kijutech/v1/pagina/${id}/restaurar`,
  purge: () => '/kijutech/v1/cache/purgar'
};

function pageId(n: number): number {
  const id = Math.trunc(Number(n));
  if (!Number.isFinite(id) || id <= 0 || id > 2_147_483_647) throw new WebHttpError(400, 'Id de página no válido.');
  return id;
}

async function call<T>(http: HttpFn, site: ConnectorSite, method: 'GET' | 'POST', route: string, body?: unknown): Promise<T> {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const res = await http({
    method,
    url: `${site.origin.replace(/\/+$/, '')}/?rest_route=${encodeURIComponent(route).replace(/%2F/g, '/')}`,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...signedHeaders({ keyId: site.keyId, secret: site.secret, method, route, body: raw }) },
    body: raw || undefined
  });
  const data = parseJson<T & { code?: string; message?: string }>(res.body);
  if (res.status === 401 || res.status === 403) throw new WebHttpError(res.status, `El conector rechazó la firma (${data?.code ?? res.status}). Revisa la clave de la web o la hora del servidor.`);
  if (res.status === 404 && data?.code === 'rest_no_route') throw new WebHttpError(404, 'El plugin Kijutech Connector no está instalado o activo en esa web.');
  if (res.status >= 400 || !data) throw new WebHttpError(res.status, `El conector respondió ${res.status}${data?.message ? `: ${String(data.message).slice(0, 160)}` : ''}.`);
  return data;
}

export const wpSiteInfo = (http: HttpFn, s: ConnectorSite) => call<SiteInfo>(http, s, 'GET', ROUTES.info());
export const wpPageSchema = (http: HttpFn, s: ConnectorSite, id: number) => call<PageSchema>(http, s, 'GET', ROUTES.schema(pageId(id)));
export const wpPatch = (http: HttpFn, s: ConnectorSite, id: number, ops: PatchOp[], simulate: boolean) =>
  call<PatchResponse>(http, s, 'POST', ROUTES.patch(pageId(id)), { cambios: ops, simular: simulate });
export const wpBackups = (http: HttpFn, s: ConnectorSite, id: number) => call<{ copias: BackupInfo[] }>(http, s, 'GET', ROUTES.backups(pageId(id)));
export const wpRestore = (http: HttpFn, s: ConnectorSite, id: number, backupId: string) => {
  if (!/^[a-z0-9_-]{6,64}$/i.test(backupId)) throw new WebHttpError(400, 'Copia no válida.');
  return call<{ ok: boolean; url?: string }>(http, s, 'POST', ROUTES.restore(pageId(id)), { copia: backupId });
};
export const wpPurge = (http: HttpFn, s: ConnectorSite, id: number) => call<{ purgado: string[] }>(http, s, 'POST', ROUTES.purge(), { pagina: pageId(id) });
