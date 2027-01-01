import 'server-only';

import { abrir, txt, web } from '@/lib/web/habilidades/comun';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { llamar } from '@/lib/web/runs/protocolo';
import { mismaUrl } from '@/lib/web/runs/rules';

const QUIEN: Record<string, string> = { rank_math: 'Rank Math', yoast: 'Yoast', tema: 'el tema' };
const visibles = (html: string) => html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');

export const migas: Receta = {
  key: 'migas',
  area: 'estructura',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'codigo',
  accion: 'Poner las migas de pan',
  necesita: ['migas.poner'],
  antes: true, aspecto: true,
  alcance: 'web',
  sigueViva: true,
  // Una página interior: en la portada no salen y no se podría comprobar.
  entradas: (i) => (web(txt(i.url)) ? [{ url: txt(i.url), clave: 'migas', etiqueta: 'Migas de pan', datos: {} }] : []),
  planificar: async (ctx, e) => {
    if (mismaUrl(e.url, ctx.origen)) return { tipo: 'manual', motivo: 'Hace falta una página interior: en la portada no salen.' };
    const [est, aj] = [await llamar<{ migas?: { pone: string | null } }>(ctx.http, ctx.sitio, '/estructura', {}), await llamar<{ migas?: { activo: boolean; hash: string } }>(ctx.http, ctx.sitio, '/ajustes', {})];
    if (!aj.migas || !est.migas) return { tipo: 'manual', motivo: 'El plugin de esa web todavía no sabe poner migas de pan.' };
    if (est.migas.pone) return { tipo: 'ya', motivo: `Las migas de pan ya las pone ${QUIEN[est.migas.pone] ?? 'otro plugin'}.` };
    if (aj.migas.activo) return { tipo: 'ya', motivo: 'Las migas de pan ya estaban puestas.' };
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    if (a.pagina.objeto.tipo !== 'entrada' || a.pagina.extras?.producto) return { tipo: 'manual', motivo: 'En esta página no salen: elige una página o un artículo.' };
    const html = await ctx.publica(e.url);
    if (!html) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver si ya hay migas.' };
    // El plugin mira dos páginas de la web; esta puede llevarlas aunque aquellas no.
    if (/<(?!body)[a-z][^>]*\s(?:class|id|aria-label)=["'][^"']*(?:breadcrumb|migas)/i.test(visibles(html))) return { tipo: 'ya', motivo: 'La página ya lleva migas de pan.' };
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: null, ops: [{ op: 'migas.poner', hash: aj.migas.hash, activo: true }] }],
      vista: [{ etiqueta: 'Arriba en todas las páginas interiores', antes: null, despues: `Inicio › ${a.pagina.titulo}` }],
      espera: {}
    };
  },
  comprobar: (p) => (/<nav[^>]*class="[^"]*\bkiju-migas\b/i.test(p.html ?? '') ? null : 'Las migas de pan no se ven en la página.')
};
