import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { esRotuloComentarios } from '@/lib/core/h1';
import { abrirTextos, filas, norm, NO_SE_TOCA, txt, web } from '@/lib/web/habilidades/comun';
import type { Receta } from '@/lib/web/habilidades/tipos';

const VACIAS = new Set(['para', 'como', 'desde', 'hasta', 'sobre', 'entre', 'esta', 'este', 'todo', 'todos', 'nuestra', 'nuestro', 'nuestros', 'mejores', 'page', 'pagina']);
const palabras = (s: string) => new Set(norm(s).split(/[^a-z0-9ñç]+/).filter((w) => w.length > 3 && !VACIAS.has(w)).map((w) => w.slice(0, 6).replace(/e?s$/, '')));
/** La primera cabecera que ve la gente, si habla de lo mismo que la página: se sube a H1. Si no, lo decide una persona. */
function candidata(html: string | null, url: string, titulo: string, segs: { tipo: string; texto: string; editable: boolean; ref: string; hash: string }[]) {
  const x = html && /<(h[2-6])\b[^>]*>([\s\S]*?)<\/\1>/i.exec(html);
  const texto = x ? norm(x[2].replace(/<[^>]*>/g, ' ')) : '';
  const s = texto ? segs.filter((t) => t.editable && /^h[23]$/.test(t.tipo) && norm(t.texto) === texto) : [];
  if (s.length !== 1) return null;
  let dir = '';
  try { dir = decodeURIComponent(new URL(url).pathname).replace(/[/_-]/g, ' '); } catch { /* dirección mal escrita: basta el título */ }
  const tema = palabras(`${titulo} ${dir}`);
  // Una sola palabra puede ser la ciudad o la marca: «Contacta con nosotros en Madrid» no es el título de nada.
  return [...palabras(s[0].texto)].filter((w) => tema.has(w)).length >= 2 ? s[0] : null;
}

export const encabezados: Receta = {
  key: 'encabezados',
  area: 'contenido',
  version: 2,
  fase: 'probada',
  piensa: 'codigo',
  accion: 'Ordenar los encabezados',
  necesita: ['texto.nivel'],
  antes: false, aspecto: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Un solo H1', datos: {} })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan.tipo === 'manual' && a.plan.motivo === NO_SE_TOCA.termino_solo_meta ? { tipo: 'manual', motivo: 'El H1 de una categoría lo pone la plantilla del tema: añade allí el título de la categoría como H1.' } : a.plan;
    const p = a.pagina;
    const h1 = p.segmentos.filter((s) => s.tipo === 'h1');
    // Lo que manda es la página pública: el tema puede pintar el título como H1 y WordPress no lo dice.
    const html = a.html;
    const vistos = html === null ? null : extractPage(html, e.url).h1.map((x) => x.trim()).filter(Boolean);
    const quedan = h1.map((s) => norm(s.texto));
    const ajenos = (vistos ?? (p.h1 ? [p.h1] : [])).filter((x) => {
      const i = quedan.indexOf(norm(x));
      if (i >= 0) quedan.splice(i, 1);
      return i < 0;
    });
    if (vistos?.length === 1) return { tipo: 'ya', motivo: 'La página ya tiene un solo H1.' };
    if (!h1.length && !ajenos.length) {
      const s = candidata(html, e.url, p.titulo, p.segmentos);
      if (!s) return { tipo: 'manual', motivo: 'La página no tiene H1 y su primera cabecera no dice de qué trata: escribe el título en WordPress como H1.' };
      return { tipo: 'cambiar', peticiones: [{ objeto: p.objeto, ops: [{ op: 'texto.nivel', ref: s.ref, hash: s.hash, nivel: 1 }] }], vista: [{ etiqueta: `De ${s.tipo.toUpperCase()} a H1`, antes: null, despues: s.texto.slice(0, 200) }], espera: {} };
    }
    // Solo se bajan todos los del contenido si el de fuera es de verdad el título de la página, no un «0 comentarios».
    const titulo = ajenos.find((x) => [p.titulo, p.h1].some((t) => t && norm(t) === norm(x)));
    const extra = ajenos.find((x) => x !== titulo);
    if (extra && esRotuloComentarios(extra)) return { tipo: 'manual', motivo: `El H1 «${extra}» lo pone el tema en todas las entradas. Se cambia una vez, en su plantilla de comentarios.` };
    if (extra) return { tipo: 'manual', motivo: `El H1 «${extra.length > 60 ? `${extra.slice(0, 60)}…` : extra}» no está en el contenido: suele ponerlo la plantilla del tema.` };
    const sobran = (titulo ? h1 : h1.slice(1)).filter((s) => s.editable);
    if (!sobran.length) return { tipo: 'manual', motivo: 'Brain no puede cambiar el H1 que sobra: cámbialo en WordPress.' };
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: sobran.map((s) => ({ op: 'texto.nivel', ref: s.ref, hash: s.hash, nivel: 2 })) }],
      vista: sobran.map((s) => ({ etiqueta: 'De H1 a H2', antes: null, despues: s.texto.slice(0, 200) })),
      espera: {}
    };
  },
  comprobar: (p) => {
    const n = extractPage(p.html ?? '', p.finalUrl).h1.filter((h) => h.trim()).length;
    return n === 1 ? null : `La página tiene ${n} H1.`;
  }
};
