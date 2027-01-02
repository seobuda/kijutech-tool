import 'server-only';

import { abrirTextos, filas, norm, textoDe, txt, web } from '@/lib/web/habilidades/comun';
import { fotoDe } from '@/lib/web/habilidades/comun/foto';
import { fotosMudas, soloCuerpo } from '@/lib/web/habilidades/comun/vista';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { describirImagenes } from '@/lib/web/runs/ia';
import type { Leido, Objeto } from '@/lib/web/runs/protocolo';
import { datosInventados, promesasNuevas } from '@/lib/web/runs/rules';

/** El nombre del archivo sin tamaño ni extensión: la web puede servir otra medida u otro formato. */
const nombre = (src: string) => decodeURIComponent(src.split(/[?#]/)[0].split('/').pop() ?? '').replace(/\.\w+$/, '').replace(/-(\d+x\d+|scaled)$/, '');
const deFuera = (src: string, origen: string) => URL.canParse(src) && new URL(src).hostname.replace(/^www\./, '') !== new URL(origen).hostname.replace(/^www\./, '');
/** ¿Sale esa imagen en la página que ve la gente? */
export const seEnsena = (html: string, src: string): boolean => { const n = nombre(src); return n.length > 0 && !/\.\w{2,5}$/.test(src.split(/[?#]/)[0]) ? html.includes(src) || html.includes(src.replace(/&/g, '&amp;')) : n.length > 0 && [n, encodeURIComponent(n)].some((x) => html.includes(`/${x}.`) || html.includes(`/${x}-`)); };

/** Una imagen sin texto, o con el texto vacío. */
const SIN_TEXTO = /<img\b(?![^>]*\salt\s*=\s*["'][^"'])[^>]*>/i;
/** Como mucho, estas fotos de fuera del texto por página. */
const MAX_TEMA = 3;
export const alt: Receta = {
  key: 'alt',
  area: 'accesibilidad',
  version: 3,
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
    // La foto principal la pone el tema y no está en el texto: su descripción se guarda en la biblioteca.
    const suyas = new Set(p.imagenes.flatMap((x) => [nombre(x.src), ...(x.medio_id ? [String(x.medio_id)] : [])]));
    const sueltas = a.html === null ? [] : fotosMudas(soloCuerpo(a.html), p.url).filter((f) => (f.ancho === null || f.ancho >= 300) && !suyas.has(nombre(f.src)) && !suyas.has(String(f.id)) && (!f.enlace || /\.(jpe?g|png|webp|gif)$/i.test(f.enlace)) && !/logo|icon|avatar/i.test(f.src));
    const delTema: (Leido['imagenes'][number] & { objeto: Objeto })[] = [];
    // Dos artículos pueden llevar la misma foto: la describe el primero.
    const enOtra = new Set((ctx.hermanas ?? []).flatMap((x) => (Array.isArray(x.medios) ? x.medios : [])));
    const ids = [...new Set(sueltas.map((f) => f.id))];
    for (const id of ids.filter((x) => !enOtra.has(x)).slice(0, MAX_TEMA)) {
      const im = await fotoDe(ctx, id);
      if (im && !im.alt.trim()) delTema.push({ ...im, objeto: { tipo: 'medio', id } });
    }
    // Las que están en el editor y no se enseñan no las ve nadie: ni se describen ni se paga por mirarlas.
    const enTexto = a.html === null ? todas : todas.filter((x) => seEnsena(a.html!, x.src));
    const sin: (Leido['imagenes'][number] & { objeto?: Objeto })[] = [...delTema, ...enTexto];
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
    if (!sin.length && ids.some((x) => enOtra.has(x))) return { tipo: 'omitir', motivo: 'Su foto ya se describe en otra página de este trabajo.' };
    if (!sin.length && a.html !== null && !SIN_TEXTO.test(soloCuerpo(a.html))) return { tipo: 'ya', motivo: 'Todas sus imágenes tienen ya texto.' };
    if (!sin.length) return { tipo: 'manual', motivo: 'Las imágenes sin texto no están en el contenido: las pone el tema.' };
    if (!ver.length && sin.every((x) => deFuera(x.src, ctx.origen))) return { tipo: 'manual', motivo: 'Esas imágenes están guardadas en otra web: súbelas a WordPress y cámbialas en la página.' };
    if (!ver.length) return { tipo: 'manual', motivo: 'Brain no puede abrir esas imágenes para describirlas.' };
    const ia = await describirImagenes(ctx.q, p, ver.map((v) => v.u));
    ctx.gasto(ia.usd);
    if (!ia.valor) return { tipo: 'manual', motivo: 'Brain no ha podido describir las imágenes.' };
    // Una imagen puede llevar escrito un teléfono o una promesa: lo que la web no dice no se publica.
    const sabido = `${textoDe(p)} ${ctx.conocido}`;
    const buenas = ver.map((v, i) => ({ ...v, alt: ia.valor![i] })).filter((v) => v.alt.length >= 4 && v.alt.length <= 160 && !/[<>"]/.test(v.alt) && !datosInventados(v.alt, sabido).length && !promesasNuevas(v.alt, sabido).length);
    const pon = (b: (typeof buenas)[number]) => ({ op: 'imagen.alt' as const, ref: b.x.ref, hash: b.x.hash, alt: b.alt });
    if (!buenas.length) return { tipo: 'omitir', motivo: 'Son adornos sin información: no necesitan texto.' };
    return {
      tipo: 'cambiar',
      peticiones: [
        ...(buenas.some((b) => !b.x.objeto) ? [{ objeto: p.objeto, ops: buenas.filter((b) => !b.x.objeto).map(pon) }] : []),
        ...buenas.flatMap((b) => (b.x.objeto ? [{ objeto: b.x.objeto, ops: [pon(b)] }] : []))
      ],
      vista: buenas.map((b) => ({ etiqueta: decodeURIComponent(b.u.split('/').pop() ?? 'Imagen').slice(0, 80), antes: null, despues: b.alt, ...(b.x.objeto ? { contexto: 'La pone el tema: cambia en todos los sitios donde sale.' } : {}) })),
      dudoso: sin.length > buenas.length ? `Quedan ${sin.length - buenas.length} sin texto: son adornos o no se pueden abrir.` : null,
      espera: { alts: buenas.map((b) => b.alt), medios: buenas.flatMap((b) => (b.x.objeto ? [b.x.objeto.id] : [])) }
    };
  },
  comprobar: (p, espera) => {
    const html = norm(p.html);
    const faltan = (espera.alts as string[]).filter((x) => !html.includes(norm(x)));
    return faltan.length ? (faltan.length === 1 ? 'Un texto no se ve en la página.' : `${faltan.length} textos no se ven en la página.`) : null;
  }
};
