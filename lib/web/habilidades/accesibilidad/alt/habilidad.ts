import 'server-only';

import { abrirTextos, filas, norm, textoDe, txt, web } from '@/lib/web/habilidades/comun';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { describirImagenes } from '@/lib/web/runs/ia';
import { datosInventados, promesasNuevas } from '@/lib/web/runs/rules';

/** El nombre del archivo sin tamaño ni extensión: la web puede servir otra medida u otro formato. */
const nombre = (src: string) => decodeURIComponent(src.split(/[?#]/)[0].split('/').pop() ?? '').replace(/\.\w+$/, '').replace(/-(\d+x\d+|scaled)$/, '');
const deFuera = (src: string, origen: string) => URL.canParse(src) && new URL(src).hostname.replace(/^www\./, '') !== new URL(origen).hostname.replace(/^www\./, '');
/** ¿Sale esa imagen en la página que ve la gente? */
export const seEnsena = (html: string, src: string): boolean => { const n = nombre(src); return n.length > 0 && !/\.\w{2,5}$/.test(src.split(/[?#]/)[0]) ? html.includes(src) || html.includes(src.replace(/&/g, '&amp;')) : n.length > 0 && [n, encodeURIComponent(n)].some((x) => html.includes(`/${x}.`) || html.includes(`/${x}-`)); };

export const alt: Receta = {
  key: 'alt',
  area: 'accesibilidad',
  version: 2,
  fase: 'probada',
  piensa: 'medio',
  accion: 'Describir las imágenes',
  necesita: ['imagen.alt'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Texto de las imágenes', datos: {} })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const todas = p.imagenes.filter((x) => !x.alt.trim());
    // Las que están en el editor y no se enseñan no las ve nadie: ni se describen ni se paga por mirarlas.
    const sin = a.html === null ? todas : todas.filter((x) => seEnsena(a.html!, x.src));
    if (todas.length && !sin.length) return { tipo: 'omitir', motivo: 'Las imágenes sin texto no se enseñan en la página.' };
    // La IA solo mira imágenes públicas de la propia web, en un formato que entiende.
    const ver = sin.flatMap((x) => {
      try {
        const u = new URL(x.src, p.url);
        return u.protocol === 'https:' && u.hostname.replace(/^www\./, '') === new URL(ctx.origen).hostname.replace(/^www\./, '') && /\.(jpe?g|png|webp|gif)$/i.test(u.pathname) ? [{ x, u: u.toString() }] : [];
      } catch {
        return [];
      }
    }).slice(0, 12);
    if (!sin.length) return { tipo: 'manual', motivo: 'Las imágenes sin texto no están en el contenido: las pone el tema.' };
    if (!ver.length && sin.every((x) => deFuera(x.src, ctx.origen))) return { tipo: 'manual', motivo: 'Esas imágenes están guardadas en otra web: súbelas a WordPress y cámbialas en la página.' };
    if (!ver.length) return { tipo: 'manual', motivo: 'Brain no puede abrir esas imágenes para describirlas.' };
    const ia = await describirImagenes(ctx.q, p, ver.map((v) => v.u));
    ctx.gasto(ia.usd);
    if (!ia.valor) return { tipo: 'manual', motivo: 'Brain no ha podido describir las imágenes.' };
    // Una imagen puede llevar escrito un teléfono o una promesa: lo que la web no dice no se publica.
    const sabido = `${textoDe(p)} ${ctx.conocido}`;
    const buenas = ver.map((v, i) => ({ ...v, alt: ia.valor![i] })).filter((v) => v.alt.length >= 4 && v.alt.length <= 160 && !/[<>"]/.test(v.alt) && !datosInventados(v.alt, sabido).length && !promesasNuevas(v.alt, sabido).length);
    if (!buenas.length) return { tipo: 'omitir', motivo: 'Son adornos sin información: no necesitan texto.' };
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: buenas.map((b) => ({ op: 'imagen.alt', ref: b.x.ref, hash: b.x.hash, alt: b.alt })) }],
      vista: buenas.map((b) => ({ etiqueta: decodeURIComponent(b.u.split('/').pop() ?? 'Imagen').slice(0, 80), antes: null, despues: b.alt })),
      dudoso: sin.length > buenas.length ? `Quedan ${sin.length - buenas.length} sin texto: son adornos o no se pueden abrir.` : null,
      espera: { alts: buenas.map((b) => b.alt) }
    };
  },
  comprobar: (p, espera) => {
    const html = norm(p.html);
    const faltan = (espera.alts as string[]).filter((x) => !html.includes(norm(x)));
    return faltan.length ? (faltan.length === 1 ? 'Un texto no se ve en la página.' : `${faltan.length} textos no se ven en la página.`) : null;
  }
};
