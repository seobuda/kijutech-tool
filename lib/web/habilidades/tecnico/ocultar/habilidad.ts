import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrir, filas, ocultaEnGoogle, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Plan, Receta } from '@/lib/web/habilidades/tipos';
import { mismaUrl } from '@/lib/web/runs/rules';

export const ocultar: Receta = {
  key: 'ocultar',
  area: 'tecnico',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Ocultar a Google',
  necesita: ['meta'],
  antes: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Página que no debe salir en Google', datos: {} })),
  planificar: async (ctx, e) => {
    const NO_ABRE = 'Brain no ha podido abrir la página: mira si la web funciona y vuelve a pedirlo.';
    const manual = (motivo: string): Plan => ({ tipo: 'manual', motivo });
    if (ruta(e.url) === '/') return { tipo: 'omitir', motivo: 'La portada no se oculta.' };
    const v = await ctx.estado(e.url);
    if (!v.status) return manual(NO_ABRE);
    if (v.status === 404 || v.status === 410) return { tipo: 'ya', motivo: 'Ya no existe: Google la quitará solo.' };
    if (v.status !== 200) return manual(`Ahora da un error ${v.status}. Pruébalo más tarde.`);
    if (!mismaUrl(v.finalUrl, e.url)) return { tipo: 'ya', motivo: `Ahora lleva a ${ruta(v.finalUrl)}.` };
    const html = await ctx.publica(e.url);
    if (!html) return manual(NO_ABRE);
    if (ocultaEnGoogle(html, e.url)) return { tipo: 'ya', motivo: 'Ya está oculta a Google.' };
    const origen = `${new URL(ctx.origen).origin}/`;
    const portada = await ctx.publica(origen);
    if (!portada) return manual('Brain no ha podido abrir la portada: mira si la web funciona y vuelve a pedirlo.');
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const enlazada = extractPage(portada, origen).links.some((l) => mismaUrl(l.url, e.url));
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: [{ op: 'meta', hash: p.meta.hash, noindex: true }] }],
      vista: [{ etiqueta: 'En Google', antes: 'Puede salir', despues: 'Oculta. Se sigue abriendo igual', contexto: p.titulo }],
      dudoso: enlazada ? 'La portada la enlaza: mira si es la página buena antes de ocultarla.' : 'Confirma que nadie tiene que encontrarla en Google.',
      espera: {}
    };
  },
  comprobar: (p) => (!p.html ? 'Brain no ha podido abrir la página para comprobarlo.' : ocultaEnGoogle(p.html, p.finalUrl) ? null : 'La página sigue visible para Google. Vacía la caché en WordPress.')
};
