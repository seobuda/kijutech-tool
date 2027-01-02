import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { esRotuloComentarios } from '@/lib/core/h1';
import { filas, txt, web } from '@/lib/web/habilidades/comun';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { llamar } from '@/lib/web/runs/protocolo';

const h1De = (html: string, url: string) => extractPage(html, url).h1.map((x) => x.trim()).filter(Boolean);

export const comentarios: Receta = {
  key: 'comentarios',
  area: 'contenido',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Quitar el H1 de los comentarios',
  necesita: ['comentarios.titulo'],
  antes: true, aspecto: true,
  alcance: 'web',
  sigueViva: true,
  siNoSeVe: 'quitar',
  // Con una página basta para verlo: el cambio es el mismo en todas.
  entradas: (i) => filas(i.pages).map((p) => txt(p.url)).filter(web).slice(0, 1).map((url) => ({ url, clave: 'comentarios', etiqueta: 'Rótulo de los comentarios', datos: {} })),
  planificar: async (ctx, e) => {
    const { comentarios: hay } = await llamar<{ comentarios?: { activo: boolean; hash: string } }>(ctx.http, ctx.sitio, '/ajustes', {});
    if (!hay) return { tipo: 'manual', motivo: 'El plugin de esa web todavía no sabe cambiar ese rótulo.' };
    const html = await ctx.publica(e.url);
    if (!html) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página de ejemplo: mira si la web funciona y vuelve a pedirlo.' };
    const h1 = h1De(html, e.url);
    const suyo = h1.find(esRotuloComentarios);
    if (!suyo) return { tipo: 'ya', motivo: 'Los comentarios ya no llevan un H1.' };
    if (hay.activo) return { tipo: 'manual', motivo: 'Esta web pinta los comentarios de otra forma: cambia ese H1 en la plantilla del tema.' };
    if (h1.every(esRotuloComentarios)) return { tipo: 'manual', motivo: 'La página se quedaría sin ningún H1: pon antes uno que diga de qué trata.' };
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: null, ops: [{ op: 'comentarios.titulo', hash: hay.hash, activo: true }] }],
      vista: [{ etiqueta: 'Encima de los comentarios, en todas las entradas', antes: `H1: ${suyo}`, despues: `H2: ${suyo}`, contexto: 'El texto es el mismo. El tamaño de la letra puede cambiar un poco: mira la captura.' }],
      espera: {}
    };
  },
  comprobar: (p) => {
    const h1 = h1De(p.html ?? '', p.finalUrl);
    return h1.some(esRotuloComentarios) ? 'El rótulo de los comentarios sigue siendo un H1.' : h1.length ? null : 'La página se ha quedado sin H1.';
  }
};
