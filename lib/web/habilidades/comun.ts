import 'server-only';

// Módulo Web · lo que comparten las habilidades: abrir una página, leer sus textos y entender lo que llega en el encargo.
import { isGenericAnchor } from '@/lib/core/anclas';
import { extractPage, normalizeUrl, sameSite } from '@/lib/core/crawl-extract';
import { leer, resolver, type Leido } from '@/lib/web/runs/protocolo';
import { decodificar, plano, sinAdornos, soloVisibles } from '@/lib/web/runs/rules';
import type { Repaso } from '@/lib/web/habilidades/ia';
import type { Ctx, Plan } from '@/lib/web/habilidades/tipos';

export const txt = (v: unknown, max = 2000): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const filas = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object') : []);
export const web = (u: string) => /^https?:\/\//i.test(u);
export const ruta = (u: string) => {
  try {
    return decodeURI(new URL(u).pathname) || '/';
  } catch {
    return u;
  }
};
/** La dirección exacta, como la guarda el rastreo: aquí sí cuentan http, «www» y la barra final. */
export const direccion = (u: string, base = u): string | null => normalizeUrl(u, base);
/** Direcciones de una lista, sin repetir. */
export const listaWeb = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.flatMap((x) => (web(txt(x)) ? [direccion(txt(x)) ?? ''] : [])).filter(Boolean))] : []);
export const mismoDominio = sameSite;
/** «Aquí», «leer más»… */
export const anclaVacia = isGenericAnchor;
export const norm = (s: string | null | undefined) => plano(sinAdornos(decodificar(s ?? ''))).replace(/\s+/g, ' ').trim();

/** Por qué WordPress no da la página: sus códigos no se enseñan. */
const SIN_PAGINA: Record<string, string> = {
  otra_web: 'Esa dirección es de otra web: Brain solo cambia páginas de esta.',
  tipo_no_publico: 'WordPress la guarda como un contenido que Brain no puede editar: cámbiala allí.'
};
/** Encuentra la página en WordPress. */
export async function abrir(ctx: Ctx, url: string): Promise<{ pagina: Leido } | { plan: Plan }> {
  const [r] = await resolver(ctx.http, ctx.sitio, [url]);
  if (!r?.objeto) return { plan: { tipo: 'manual', motivo: SIN_PAGINA[r?.motivo ?? ''] ?? 'No la encuentro en WordPress: puede ser un listado o una página del tema.' } };
  if (r.estado && r.estado !== 'publish') return { plan: { tipo: 'omitir', motivo: 'La página ya no está publicada.' } };
  return { pagina: await leer(ctx.http, ctx.sitio, r.objeto) };
}
export const NO_SE_TOCA: Record<string, string> = {
  editor_sin_soporte: 'Brain todavía no sabe cambiar los textos de esta página: está hecha con otro editor.',
  elementor_inactivo: 'La página es de Elementor y Elementor está desactivado en la web.',
  pagina_de_entradas: 'Es la página del blog: su contenido son los artículos.',
  termino_solo_meta: 'Es una categoría o una etiqueta: Brain solo cambia su título y su descripción.'
};
/** La página, si además se pueden tocar sus textos. Si no, se dice por qué sin gastar IA. */
export async function abrirTextos(ctx: Ctx, url: string, yaEsta?: (p: Leido) => Plan | null): Promise<{ pagina: Leido; html: string | null } | { plan: Plan }> {
  const a = await abrir(ctx, url);
  if ('plan' in a) return a;
  const ya = yaEsta?.(a.pagina);
  if (ya) return { plan: ya };
  if (a.pagina.editable === false) return { plan: { tipo: 'manual', motivo: NO_SE_TOCA[a.pagina.motivo ?? ''] ?? 'Brain no puede cambiar los textos de esta página: hazlo en WordPress.' } };
  // Lo que está oculto en el maquetador no lo ve nadie: ni se mejora ni se le ponen enlaces.
  const html = await ctx.publica(url);
  return { pagina: { ...a.pagina, segmentos: soloVisibles(a.pagina.segmentos, html) }, html };
}
export const textoDe = (p: Leido) => [p.titulo, p.h1, p.meta.titulo, p.meta.descripcion, ...p.segmentos.map((s) => s.texto)].filter(Boolean).join(' ');
/** ¿La página pide no salir en Google? Directiva a directiva: «max-image-preview:none» no la oculta. */
export const ocultaEnGoogle = (html: string, url: string) => (extractPage(html, url).robotsMeta ?? '').toLowerCase().split(',').some((d) => ['noindex', 'none'].includes(d.trim()));
/** Direcciones de servicio (carrito, cuenta, gracias, legales, pruebas), por palabras sueltas. No tienen que salir en Google. */
export const PRIVADA = /(^|[/_-])(gracias|gracies|thanks?|thankyou|carrito|cistella|cart|checkout|pago|pagament|pedidos?|order|orders|cuenta|compte|account|login|acceder|register|intranet|privacidad|privacitat|privacy|cookies?|galetes|condiciones|condicions|terminos|terms|resultados|resultats|buscar|buscador|search|busqueda|pruebas?|proves|tests?|testing|demo|staging|borrador|draft|ejemplo|sample|hola-mundo|hello-world|lorem)([/_.-]|$)|(^|\/)([a-z]+-)?legal\/?$|\/(wp-|page\/|author\/|tag\/|feed)/;
/** Mismo dominio y https: el plugin no admite otra cosa. */
export const comoEnlace = (ctx: Ctx, url: string) => {
  const u = new URL(url);
  return `${new URL(ctx.origen).origin}${u.pathname}${u.search}`;
};
/** La dirección de la misma web que alguien ha escrito en su indicación. */
export const pedidaEn = (nota: string, origen: string): string | null => {
  const x = /https?:\/\/[^\s<>"«»]+|(?<![^\s(«"])\/[^\s<>"«»]+/i.exec(nota)?.[0].replace(/[.,;:)]+$/, '');
  try {
    const u = x ? new URL(x, origen) : null;
    return u && u.origin === new URL(origen).origin ? u.toString() : null;
  } catch {
    return null;
  }
};
/** Un dato que falta, para leer de un vistazo: sin aclaraciones, sin punto final y sin cortar palabras. */
export const corto = (s: string) => {
  const x = s.replace(/\s*[(:;].*$/s, '').replace(/[.\s]+$/, '');
  return x.length <= 45 ? x : `${x.slice(0, 45).replace(/\s+\S*$/, '')}…`;
};
export const filasTexto = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => corto(txt(x, 400))).filter(Boolean).slice(0, 3) : []);
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Lo que queda tras la segunda pasada. `buena` vuelve a pasar por el código lo que se haya corregido: quien repasa también se
 * equivoca. Sin respuesta, se publica lo escrito pero alguien tiene que mirarlo.
 */
export function trasRepaso<T extends { id: string; texto: string }>(repaso: Map<string, Repaso> | null, piezas: T[], buena: (p: T, texto: string) => boolean): { quedan: (T & { corregida: boolean })[]; fuera: string[]; sinRepasar: boolean } {
  const quedan: (T & { corregida: boolean })[] = [];
  const fuera: string[] = [];
  let sinRepasar = !repaso;
  for (const p of piezas) {
    const r = repaso?.get(p.id);
    if (!r) sinRepasar = true;
    if (r?.veredicto === 'descartar') { fuera.push(r.motivo); continue; }
    if (r?.veredicto === 'corregir') {
      if (!r.texto || !buena(p, r.texto)) { fuera.push(r.motivo); continue; }
      quedan.push({ ...p, texto: r.texto, corregida: true });
      continue;
    }
    quedan.push({ ...p, corregida: false });
  }
  return { quedan, fuera, sinRepasar };
}
export const SIN_REPASAR = 'No se ha podido repasar: léelo con calma.';
