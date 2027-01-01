// Módulo Web · cliente del protocolo 2 del conector de WordPress (30 dic 2026; docs/web/PROTOCOLO-CONECTOR-2.md).
import { signedHeaders } from '@/lib/web/hmac';
import { parseJson, WebHttpError, type HttpFn } from '@/lib/web/http';
import type { ConnectorSite } from '@/lib/web/connector';

export type Objeto = { tipo: string; id: number; subtipo?: string; idioma?: string | null };
export type Entorno = { protocolo: number; version: string; wp: string; php: string; nombre: string; url: string; hora: number | string; capacidades: string[]; solo_lectura: boolean; entorno: Record<string, unknown> };
export type Segmento = { ref: string; tipo: string; html: string; texto: string; hash: string; enlazable: boolean; editable: boolean };
export type Leido = {
  objeto: Objeto;
  url: string;
  titulo: string;
  slug: string;
  estado: string;
  editor: string;
  /** Si es false, sus textos no se tocan: `motivo` dice por qué. */
  editable?: boolean;
  motivo?: string | null;
  huella: string;
  segmentos: Segmento[];
  imagenes: { ref: string; src: string; alt: string; medio_id: number | null; hash: string }[];
  enlaces: { ref: string; url: string; texto: string; rel: string | null; hash: string }[];
  meta: { titulo: string | null; descripcion: string | null; canonical: string | null; noindex: boolean; fuente: string; hash: string; /** Lo puesto en esta página, sin lo que venga de un ajuste general. */ guardado?: { titulo: string | null; descripcion: string | null; canonical: string | null; noindex: boolean | null } };
  extracto?: string | null;
  h1?: string | null;
  /** Los que puso Brain en esa página, no los de otros plugins. */
  datos_estructurados?: Record<string, unknown> | null;
  /** Solo en categorías y etiquetas. */
  descripcion?: string | null;
  hash_campos?: string;
  /** Título, nombre en la dirección y fecha de entradas, páginas y productos. */
  campos_hash?: string;
  extras?: { /** Solo en entradas, páginas y productos, por cada clase de categoría. */ terminos?: Record<string, { terminos: number[]; hash: string }>; /** Solo en entradas y páginas, desde el plugin 2.2. */ portada?: { imagen: { id: number; url: string; alt: string } | null; hash: string }; hreflang?: { idiomas: { codigo: string; url: string }[] | null; hash: string }; producto?: { descripcion: string; descripcion_corta: string; hash: string } };
};
export type Op = { op: string } & Record<string, unknown>;
export type Cambio = { id: string | number; op: string; ref?: string | null; antes: unknown; despues: unknown; objeto?: Objeto | null };
export type Resultado = { ok: boolean; simulado?: boolean; repetido?: boolean; cambios: Cambio[]; errores?: string[]; url?: string; purgado?: string[]; objeto?: Objeto };
export type Resuelto = { url: string; objeto: Objeto | null; estado?: string; titulo?: string; editor?: string; editable?: boolean; motivo?: string | null };

export type Contenido = { objeto: Objeto; url: string; titulo: string; estado: string };

/** Un fallo del conector con su código. `red`: la web no contestó como el plugin (caída, cortafuegos, caché). */
export class ConectorError extends Error {
  constructor(public readonly status: number, public readonly code: string | null, message: string, public readonly red = false) {
    super(message);
    this.name = 'ConectorError';
  }
}
const TEXTOS: Record<string, string> = {
  kiju_no_objeto: 'No encuentro esa página en WordPress.',
  kiju_no_editable: 'Esta parte de la página no se puede cambiar desde fuera.',
  kiju_cambiada: 'Alguien ha editado la página mientras tanto.',
  kiju_ocupada: 'Si alguien tiene la página abierta en WordPress, que la cierre. Después, inténtalo otra vez.',
  kiju_solo_lectura: 'La web está en solo lectura en los ajustes del plugin.',
  kiju_sin_capacidad: 'El plugin de esa web todavía no sabe hacer esto.',
  kiju_valor: 'WordPress no acepta ese valor.',
  kiju_no_encontrado: 'El texto ya no está en la página.',
  kiju_bucle: 'Esa redirección haría un bucle.',
  kiju_guardado_distinto: 'WordPress guardó algo distinto y se ha dejado como estaba.',
  kiju_a_medias: 'Algo falló al guardar y puede haber quedado a medias. Mira primero si la web se abre; después, la página, los borradores y las redirecciones en WordPress.',
  kiju_sin_configurar: 'Falta pegar el código de conexión en el plugin.',
  kiju_caducada: 'El reloj del servidor de esa web va mal: la firma caduca.'
};

export async function llamar<T>(http: HttpFn, site: ConnectorSite, ruta: string, body?: unknown, plazoMs?: number): Promise<T> {
  const route = `/kijutech/v2${ruta}`;
  const method = body === undefined ? 'GET' : 'POST';
  const raw = body === undefined ? '' : JSON.stringify(body);
  let res: Awaited<ReturnType<HttpFn>>;
  try {
    res = await http({
      method,
      url: `${site.origin.replace(/\/+$/, '')}/?rest_route=${encodeURIComponent(route).replace(/%2F/g, '/')}`,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...signedHeaders({ keyId: site.keyId, secret: site.secret, method, route, body: raw }) },
      ...(plazoMs ? { plazoMs } : {}),
      body: raw || undefined
    });
  } catch (e) {
    throw new ConectorError(0, null, e instanceof WebHttpError ? e.message : 'La web no responde.', true);
  }
  const data = parseJson<T & { code?: string }>(res.body);
  const code = typeof data?.code === 'string' && /^(kiju|rest)_[a-z_]{2,40}$/.test(data.code) ? data.code : null;
  if (res.status >= 300 && res.status < 400) throw new ConectorError(res.status, null, 'La web redirige a otra dirección. Registra el dominio final.', true);
  if (code === 'rest_no_route') throw new ConectorError(404, code, 'El plugin de Brain no está activo en esa web, o es una versión antigua.');
  if (code) throw new ConectorError(res.status, code, TEXTOS[code] ?? 'El plugin no aceptó el cambio.');
  // Sin JSON del plugin: página de error, cortafuegos o mantenimiento.
  if (!data || res.status >= 400) throw new ConectorError(res.status, null, res.status === 403 ? 'El cortafuegos de la web no deja pasar a Brain.' : 'La web no ha respondido bien.', true);
  return data;
}

export const leerSitio = (http: HttpFn, s: ConnectorSite) => llamar<Entorno>(http, s, '/sitio');
export const resolver = async (http: HttpFn, s: ConnectorSite, urls: string[]) => (await llamar<{ resultados: Resuelto[] }>(http, s, '/resolver', { urls })).resultados;
export const leer = (http: HttpFn, s: ConnectorSite, objeto: Objeto) => llamar<Leido>(http, s, '/leer', { objeto });
/** Todo lo que hay en la web, con tope. El plugin da también borradores: quien lo use mira `estado`. */
export async function contenidos(http: HttpFn, s: ConnectorSite, max = 2000): Promise<Contenido[]> {
  const out: Contenido[] = [];
  for (let pagina = 1; out.length < max; pagina++) {
    const r = await llamar<{ total: number; contenidos: Contenido[] }>(http, s, '/contenidos', { pagina, por_pagina: 100 });
    out.push(...r.contenidos);
    if (!r.contenidos.length || out.length >= r.total) break;
  }
  return out;
}
/** Tardan más que un cambio de texto: copiar la base de datos, actualizar, recomprimir. */
const LENTAS = new Set(['copia.crear', 'plugin.actualizar', 'imagen.optimizar', 'imagen.subir']);
export const operar = (http: HttpFn, s: ConnectorSite, clave: string, objeto: Objeto | null, ops: Op[], simular = false) => llamar<Resultado>(http, s, '/operar', { clave, simular, ...(objeto ? { objeto } : {}), ops }, ops.some((o) => LENTAS.has(o.op)) ? 120_000 : undefined);
export const deshacer = (http: HttpFn, s: ConnectorSite, clave: string, cambio: string | number) => llamar<{ ok: boolean; estado: 'deshecho' | 'ya_deshecho' | 'divergido' }>(http, s, '/deshacer', { clave, cambio });
export const comprobarCambios = async (http: HttpFn, s: ConnectorSite, cambios: (string | number)[]) => (await llamar<{ resultados: { id: string | number; estado: string }[] }>(http, s, '/comprobar', { cambios })).resultados;

/** «texto.enlace» vale con «texto.enlace@gutenberg»: basta con que lo sepa hacer en algún editor. */
export const sabe = (capacidades: string[], necesita: string[]): boolean => necesita.every((n) => capacidades.some((c) => c === n || c.startsWith(`${n}@`)));
