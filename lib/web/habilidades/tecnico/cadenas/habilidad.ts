import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrirTextos, comoEnlace, direccion, filas, listaWeb, mismoDominio, ruta, txt, web } from '@/lib/web/habilidades/comun';
import { admitidos, enlacesFijos } from '@/lib/web/habilidades/comun/plantillas';
import type { Ctx, Entrada, Peticion, Plan, Receta, Vista } from '@/lib/web/habilidades/tipos';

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

/** Los de la cabecera y el pie: un cambio en la plantilla vale para todas las páginas. Se mira en una que los enseña. */
async function enLaWeb(ctx: Ctx, e: Entrada): Promise<Plan> {
  const from = e.datos.from as string[];
  const html = await ctx.publica(e.url);
  if (!html) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver sus enlaces.' };
  const vistos = cuantos(html, e.url, from);
  if (!vistos) return { tipo: 'ya', motivo: 'Esos enlaces ya no están en la página.' };
  const nombres = from.slice(0, 2).map(ruta).join(' y a ');
  // La dirección exacta: el enlace que ya va a «/contacto/» no da el rodeo de «/contacto».
  const fijos = (await enlacesFijos(ctx, from)).map((f) => ({ ...f, suyos: f.suyos.filter(({ l, vieja }) => direccion(l.url, ctx.origen) === vieja) })).filter((f) => f.suyos.length);
  if (!fijos.length) return { tipo: 'manual', motivo: `El enlace a ${nombres} sale en casi toda la web: lo pone el menú o el tema. Cámbialo allí, en WordPress.` };
  const destinos = new Map<string, Awaited<ReturnType<typeof final>>>();
  for (const vieja of new Set(fijos.flatMap((f) => f.suyos.map((x) => x.vieja)))) destinos.set(vieja, await final(ctx, vieja));
  const peticiones: Peticion[] = [];
  const vista: Vista[] = [];
  for (const f of fijos) {
    const ops = await admitidos(ctx, f.objeto, f.suyos.flatMap(({ l, vieja }) => { const d = destinos.get(vieja)!; return 'url' in d ? [{ op: 'enlace.editar', ref: l.ref, hash: l.hash, url: `${d.url}${new URL(l.url, ctx.origen).hash}` }] : []; }));
    if (!ops.length) continue;
    peticiones.push({ objeto: f.objeto, ops });
    for (const { l, vieja } of f.suyos) { const op = ops.find((o) => o.ref === l.ref); if (op) vista.push({ etiqueta: `Enlace directo en ${f.zona}`, antes: vieja, despues: String(op.url), contexto: `Texto del enlace: «${l.texto.trim() || 'sin texto'}»` }); }
  }
  const no = [...destinos].flatMap(([vieja, d]) => ('no' in d ? [`${ruta(vieja)}: ${d.no}`] : []));
  if (!peticiones.length) return { tipo: 'manual', motivo: no[0] ?? `WordPress no deja cambiar el enlace a ${nombres}: hazlo en su plantilla.` };
  // Una plantilla puede no salir en la página de ejemplo: basta con que allí haya menos que antes.
  return { tipo: 'cambiar', peticiones, vista, dudoso: no[0] ?? null, espera: { from, quedan: vistos - 1 } };
}

export const cadenas: Receta = {
  key: 'cadenas',
  area: 'tecnico',
  version: 2,
  fase: 'probada',
  estreno: true,
  piensa: 'codigo',
  accion: 'Quitar los rodeos de los enlaces',
  necesita: ['enlace.editar'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).map((p) => ({ url: txt(p.url), from: listaWeb(p.from), fijo: p.fijo === true })).filter((p) => web(p.url) && p.from.length).map((p) => ({ url: p.url, clave: p.fijo ? `${p.url}#toda-la-web` : p.url, etiqueta: p.fijo ? 'Enlaces de toda la web que dan un rodeo' : 'Enlaces que dan un rodeo', datos: { from: p.from, fijo: p.fijo } })),
  planificar: async (ctx, e) => {
    if (e.datos.fijo) return enLaWeb(ctx, e);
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
