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

const CONNECTOR_CODES: Record<string, string> = {
  kiju_html_filtrado: 'La página tiene HTML que WordPress quitaría al guardar (iframe, script, formulario o bloque HTML): no se toca; hay que cambiarla a mano.',
  kiju_solo_lectura: 'El conector está en solo lectura en esa web.',
  kiju_no_page: 'No existe esa página.',
  kiju_no_backup: 'No existe esa copia.',
  kiju_sin_permiso: 'El usuario del conector no puede editar esa página.',
  kiju_sin_usuario: 'Falta el usuario del conector con el rol «Kijutech Connector».',
  kiju_ocupada: 'Ya se está cambiando esa página: inténtalo en un minuto.',
  kiju_cambiada: 'La página ha cambiado mientras tanto (alguien la ha editado): vuelve a leer los textos.',
  kiju_sin_elementor: 'Elementor no está activo en esa web.'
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
  // Lo que escribe la web no llega al usuario: solo códigos conocidos del plugin, con textos propios.
  const code = typeof data?.code === 'string' && /^(kiju|rest)_[a-z_]{2,40}$/.test(data.code) ? data.code : null;
  if (res.status >= 300 && res.status < 400) throw new WebHttpError(res.status, 'La web redirige a otra dirección: registra el dominio final (las peticiones firmadas no siguen redirecciones).');
  if (res.status === 401 || res.status === 403) throw new WebHttpError(res.status, `El conector rechazó la firma o el acceso${code ? ` (${code})` : ''}. Revisa la clave de la web, el usuario del conector o la hora del servidor.`);
  if (res.status === 404 && code === 'rest_no_route') throw new WebHttpError(404, 'El plugin Kijutech Connector no está instalado o activo en esa web.');
  if (res.status >= 400 || !data) throw new WebHttpError(res.status, (code && CONNECTOR_CODES[code]) || `El conector respondió ${res.status}${code ? ` (${code})` : ''}.`);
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
