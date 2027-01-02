import 'server-only';

import { extractPage, hamming } from '@/lib/core/crawl-extract';
import { abrir, direccion, filas, mismoDominio, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Plan, Receta } from '@/lib/web/habilidades/tipos';

/** La misma dirección para Google: aquí sí cuentan «www» y https; la barra final, no. */
const igual = (a: string | null, b: string | null) => Boolean(a && b) && direccion(a!)?.replace(/\/+(?=\?|$)/, '') === direccion(b!)?.replace(/\/+(?=\?|$)/, '');
const etiquetas = (html: string) => new Set((html.match(/<link\b[^>]*\brel=["']?canonical\b[^>]*>/gi) ?? []).map((t) => /href=["']?([^"'\s>]+)/i.exec(t)?.[1] ?? '')).size;
/** Con menos letras distintas en su huella, dos páginas dicen lo mismo. */
const COPIA = 3;
const PARECIDA = 10;

export const canonical: Receta = {
  key: 'canonical',
  area: 'tecnico',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'codigo',
  accion: 'Corregir qué página es la buena',
  necesita: ['meta'],
  antes: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Canonical', datos: {} })),
  planificar: async (ctx, e) => {
    const manual = (motivo: string): Plan => ({ tipo: 'manual', motivo });
    const v = await ctx.estado(e.url);
    const html = v.status === 200 ? await ctx.publica(e.url) : null;
    if (!html) return manual(v.status >= 400 ? `La página da un error ${v.status}: arréglalo primero.` : 'Brain no ha podido abrir la página.');
    if (!igual(v.finalUrl, e.url)) return { tipo: 'omitir', motivo: 'Esta dirección ya lleva a otra página.' };
    const suya = extractPage(html, e.url);
    if (!suya.canonical || igual(suya.canonical, e.url)) return { tipo: 'ya', motivo: 'La página ya no señala a otra.' };
    const hacia = suya.canonical;
    // «/blog/page/2/?et_blog»: la segunda página de un listado. No hay nada que corregir a mano.
    if (/\/page\/\d+\/?$/.test(new URL(e.url).pathname)) return { tipo: 'omitir', motivo: 'Es otra página de un listado: está bien así.', bien: true };
    if (new URL(e.url).search) return igual(hacia, e.url.replace(/\?.*$/, '')) ? { tipo: 'omitir', motivo: 'Es una variante de la página que señala: está bien así.', bien: true } : manual('Es una dirección con parámetros: hay que mirarla a mano.');
    if (/noindex|none/i.test(suya.robotsMeta ?? '')) return { tipo: 'omitir', motivo: 'La página está oculta a Google: su canonical no cuenta.' };
    if (suya.signatures.length > 1 || etiquetas(html) > 1) return manual('Hay dos plugins poniendo el canonical: deja uno solo.');
    // Copia a propósito: ahí señalar a la otra es lo correcto.
    const otra = await ctx.estado(hacia);
    // Señala su dirección de antes, que vuelve aquí: pasa al cambiar enlaces permanentes o de categoría.
    const vuelve = otra.status === 200 && igual(otra.finalUrl, e.url);
    const suHtml = vuelve ? null : otra.status === 200 ? await ctx.publica(hacia) : null;
    if (!vuelve && !suHtml && otra.status !== 404 && otra.status !== 410) return manual('Brain no ha podido abrir la página que señala para compararlas.');
    const ella = suHtml ? extractPage(suHtml, otra.finalUrl) : null;
    const distancia = ella ? (ella.contentHash === suya.contentHash ? 0 : hamming(ella.simhash, suya.simhash)) : 64;
    const copia = distancia <= COPIA;
    if (copia && igual(otra.finalUrl, hacia)) return { tipo: 'omitir', motivo: `Es una copia de ${ruta(hacia)}: está bien que la señale.`, bien: true };
    if (copia && !mismoDominio(otra.finalUrl, e.url)) return manual('Es una copia, pero la dirección que señala lleva ahora a otra web. Decide a cuál debe señalar.');
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    if (!igual(p.url, e.url)) return manual('WordPress usa otra dirección para esta página: hay que mirarla a mano.');
    if (!igual(p.meta.canonical, hacia)) return manual('El canonical no sale del plugin de SEO: lo pone el tema u otro plugin. Corrígelo en sus ajustes.');
    // Una copia sigue señalando a la buena, pero por la dirección que tiene ahora.
    const buena = copia ? otra.finalUrl : p.url;
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: [{ op: 'meta', hash: p.meta.hash, canonical: buena }] }],
      vista: [{ etiqueta: 'Página buena para Google', antes: hacia, despues: buena, contexto: p.titulo }],
      dudoso: copia ? null : distancia <= PARECIDA ? 'Las dos páginas se parecen mucho: mira si una es copia de la otra.' : !mismoDominio(hacia, e.url) ? 'Señalaba a otra web: mira que no sea a propósito.' : null,
      espera: { canonical: buena }
    };
  },
  comprobar: (p, espera) => (p.html && igual(extractPage(p.html, p.finalUrl).canonical, String(espera.canonical)) ? null : 'La página todavía señala a otra.')
};
