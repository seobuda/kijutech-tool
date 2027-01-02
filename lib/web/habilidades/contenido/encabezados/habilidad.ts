import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { esRotuloComentarios } from '@/lib/core/h1';
import { abrirTextos, filas, norm, NO_SE_TOCA, txt, web } from '@/lib/web/habilidades/comun';
import type { Receta } from '@/lib/web/habilidades/tipos';

export const encabezados: Receta = {
  key: 'encabezados',
  area: 'contenido',
  version: 1,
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
    if (!h1.length && !ajenos.length) return { tipo: 'manual', motivo: 'La página no tiene H1 y Brain no puede decidir dónde va.' };
    // Solo se bajan todos los del contenido si el de fuera es de verdad el título de la página, no un «0 comentarios».
    const titulo = ajenos.find((x) => [p.titulo, p.h1].some((t) => t && norm(t) === norm(x)));
    const extra = ajenos.find((x) => x !== titulo);
    if (extra && esRotuloComentarios(extra)) return { tipo: 'manual', motivo: `El H1 «${extra}» lo pone el tema en todas las entradas: se quita de una vez con la tarea «Quitar el H1 de los comentarios».` };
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
