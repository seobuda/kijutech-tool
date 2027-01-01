import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrirTextos, comoEnlace, direccion, filas, listaWeb, mismoDominio, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Ctx, Receta } from '@/lib/web/habilidades/tipos';

const ACCESO = /\/(wp-login\.php|wp-admin|login|acceso|acceder|mi-cuenta|my-account)(\/|$)/i;
/** Dónde acaba una dirección antigua. `no`: por qué no se puede usar. */
async function final(ctx: Ctx, vieja: string): Promise<{ url: string } | { no: string }> {
  const s = await ctx.estado(vieja);
  if (!s.status) return { no: 'Brain no ha podido abrir la dirección antigua.' };
  if (s.status < 400 && s.status >= 300) return { no: 'La redirección da vueltas y no llega a ninguna página: hay que arreglarla en WordPress.' };
  if (s.status !== 200) return { no: `La dirección antigua acaba en un error ${s.status}: cambia el enlace a mano.` };
  if (direccion(s.finalUrl) === vieja) return { no: 'La dirección antigua ya no redirige.' };
  if (!mismoDominio(s.finalUrl, vieja)) return { no: 'La dirección antigua acaba en otra web: decide si el enlace sigue valiendo.' };
  if (ruta(s.finalUrl) === '/' && ruta(vieja) !== '/') return { no: 'La dirección antigua acaba en la portada: elige una página que trate lo mismo.' };
  if (ACCESO.test(ruta(s.finalUrl))) return { no: 'La dirección antigua acaba en una página de acceso: cambia el enlace a mano.' };
  return { url: s.finalUrl.startsWith('https:') ? s.finalUrl : comoEnlace(ctx, s.finalUrl) };
}
const cuantos = (html: string, url: string, desde: string[]) => extractPage(html, url).links.filter((l) => desde.includes(l.url)).length;

export const cadenas: Receta = {
  key: 'cadenas',
  area: 'tecnico',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'codigo',
  accion: 'Quitar los rodeos de los enlaces',
  necesita: ['enlace.editar'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).map((p) => ({ url: txt(p.url), from: listaWeb(p.from) })).filter((p) => web(p.url) && p.from.length).map((p) => ({ url: p.url, clave: p.url, etiqueta: 'Enlaces que dan un rodeo', datos: { from: p.from } })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    if (a.html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver sus enlaces.' };
    const from = e.datos.from as string[];
    const vistos = cuantos(a.html, e.url, from);
    if (!vistos) return { tipo: 'ya', motivo: 'Esos enlaces ya no están en la página.' };
    const suyos = p.enlaces.flatMap((l) => { const vieja = direccion(l.url, p.url); return vieja && from.includes(vieja) ? [{ l, vieja }] : []; }).slice(0, 50);
    if (!suyos.length) return { tipo: 'manual', motivo: `El enlace a ${from.slice(0, 2).map(ruta).join(' y a ')} lo pone el menú, el pie o el tema. Cámbialo allí, en WordPress: vale para todas.` };
    const destinos = new Map<string, Awaited<ReturnType<typeof final>>>();
    for (const vieja of new Set(suyos.map((x) => x.vieja))) destinos.set(vieja, await final(ctx, vieja));
    const cambian = suyos.flatMap(({ l, vieja }) => { const d = destinos.get(vieja)!; return 'url' in d ? [{ l, vieja, url: `${d.url}${new URL(l.url, p.url).hash}` }] : []; });
    const no = [...destinos].flatMap(([vieja, d]) => ('no' in d ? [`${ruta(vieja)}: ${d.no}`] : []));
    if (!cambian.length) return { tipo: 'manual', motivo: no[0] };
    const quedan = Math.max(0, vistos - cambian.length);
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: cambian.map(({ l, url }) => ({ op: 'enlace.editar', ref: l.ref, hash: l.hash, url })) }],
      vista: cambian.map(({ l, vieja, url }) => ({ etiqueta: 'Enlace directo', antes: vieja, despues: url, contexto: `Texto del enlace: «${l.texto || 'sin texto'}»` })),
      dudoso: no[0] ?? (quedan ? `${quedan === 1 ? 'Queda un enlace' : `Quedan ${quedan} enlaces`} con rodeo fuera de los textos: en el menú, el pie o el tema.` : null),
      espera: { from, quedan }
    };
  },
  comprobar: (p, espera, url) => (!p.html ? 'Brain no ha podido abrir la página para comprobarlo.' : cuantos(p.html, url, espera.from as string[]) > Number(espera.quedan) ? 'Un enlace sigue pasando por la dirección antigua.' : null)
};
