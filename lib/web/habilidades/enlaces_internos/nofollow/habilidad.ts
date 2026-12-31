import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrirTextos, filas, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { mismaUrl } from '@/lib/web/runs/rules';

/** Los enlaces con «nofollow» hacia unas páginas, tal como los ve la gente. */
const conNofollow = (html: string, url: string, hacia: string[]) => extractPage(html, url).links.filter((l) => l.nofollow && hacia.some((t) => mismaUrl(l.url, t, url))).length;
export const nofollow: Receta = {
  key: 'nofollow',
  area: 'enlaces_internos',
  version: 1,
  fase: 'probada',
  piensa: 'codigo',
  accion: 'Quitar el «nofollow»',
  necesita: ['enlace.editar'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).map((p) => ({ url: txt(p.url), to: Array.isArray(p.to) ? p.to.map((x) => txt(x)).filter(web) : [] })).filter((p) => web(p.url) && p.to.length).map((p) => ({ url: p.url, clave: p.url, etiqueta: 'Enlaces con «nofollow»', datos: { to: p.to } })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const hacia = e.datos.to as string[];
    const suyos = p.enlaces.filter((l) => /\bnofollow\b/i.test(l.rel ?? '') && hacia.some((t) => mismaUrl(l.url, t, p.url))).slice(0, 50);
    const vistos = a.html === null ? null : conNofollow(a.html, e.url, hacia);
    if (vistos === 0) return { tipo: 'ya', motivo: 'Esos enlaces ya no llevan «nofollow».' };
    if (!suyos.length) return { tipo: 'manual', motivo: vistos === null ? 'Brain no ha podido abrir la página para ver sus enlaces.' : 'El «nofollow» no está en el contenido: lo pone el menú, el pie, el tema o un plugin.' };
    const quedan = Math.max(0, (vistos ?? 0) - suyos.length);
    return {
      tipo: 'cambiar',
      // Lo demás que lleve el rel («noopener», «sponsored») se queda.
      peticiones: [{ objeto: p.objeto, ops: suyos.map((l) => ({ op: 'enlace.editar', ref: l.ref, hash: l.hash, rel: l.rel!.toLowerCase().split(/\s+/).filter((x) => x && x !== 'nofollow').join(' ') })) }],
      vista: suyos.map((l) => ({ etiqueta: 'Enlace sin «nofollow»', antes: null, despues: l.texto || 'Enlace sin texto', contexto: `Lleva a ${ruta(new URL(l.url, p.url).toString())}` })),
      dudoso: quedan ? `${quedan === 1 ? 'Queda un enlace' : `Quedan ${quedan} enlaces`} con «nofollow» fuera del contenido: en el menú, el pie o el tema.` : null,
      espera: { to: hacia, quedan }
    };
  },
  comprobar: (p, espera, url) => (!p.html ? 'Brain no ha podido abrir la página para comprobarlo.' : conNofollow(p.html, url, espera.to as string[]) > Number(espera.quedan) ? 'El enlace sigue saliendo con «nofollow».' : null)
};
