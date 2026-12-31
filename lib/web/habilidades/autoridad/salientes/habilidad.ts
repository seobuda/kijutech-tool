import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrirTextos, anclaVacia, direccion, filas, mismoDominio, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Ctx, Receta } from '@/lib/web/habilidades/tipos';

type Destino = { url: string; dns: boolean };
type Decision = { hace: 'cambiar'; url: string } | { hace: 'quitar' } | { hace: 'nada'; motivo: string; vivo?: boolean };
/** Qué pasa de verdad con una dirección de otra web. Un 403 o un 429 no es un enlace roto. */
async function mirar(ctx: Ctx, d: Destino): Promise<Decision> {
  const v = await ctx.estado(d.url);
  if (v.status === 404 || v.status === 410) return { hace: 'quitar' };
  // SEO ya vio en dos repasos que el dominio no existe, y sigue sin contestar.
  if (!v.status) return d.dns ? { hace: 'quitar' } : { hace: 'nada', motivo: 'La otra web no contesta. Puede ser pasajero: pruébalo más tarde.' };
  if (v.status !== 200) return { hace: 'nada', motivo: v.status < 400 ? 'Sus redirecciones no llegan a ninguna página: ábrelo tú.' : `La otra web no deja comprobarlo (error ${v.status}): ábrelo tú.` };
  const fin = direccion(v.finalUrl) ?? v.finalUrl;
  if (fin === d.url) return { hace: 'nada', motivo: 'El enlace ya funciona.', vivo: true };
  if (!mismoDominio(fin, d.url)) return { hace: 'nada', motivo: 'Ahora lleva a una web distinta: decide si sigue valiendo.' };
  if (ruta(fin) === '/' && ruta(d.url) !== '/') return { hace: 'nada', motivo: 'Ahora lleva a la portada de la otra web: busca la página nueva o quita el enlace.' };
  return fin.startsWith('https:') ? { hace: 'cambiar', url: fin } : { hace: 'nada', motivo: 'La página nueva no tiene conexión segura: decide si la enlazas.' };
}
const cuantos = (html: string, url: string, urls: string[]) => extractPage(html, url).links.filter((l) => urls.includes(l.url)).length;

export const salientes: Receta = {
  key: 'salientes',
  area: 'autoridad',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Arreglar los enlaces a otras webs',
  necesita: ['enlace.editar'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).map((p) => ({ url: txt(p.url), rotos: filas(p.rotos).map((r) => ({ url: direccion(txt(r.url)) ?? '', dns: r.dns === true })).filter((r) => web(r.url)) })).filter((p) => web(p.url) && p.rotos.length).map((p) => ({ url: p.url, clave: p.url, etiqueta: 'Enlaces a otras webs', datos: { rotos: p.rotos } })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    if (a.html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver sus enlaces.' };
    const enPagina = (e.datos.rotos as Destino[]).filter((d) => cuantos(a.html!, e.url, [d.url]));
    if (!enPagina.length) return { tipo: 'ya', motivo: 'Esos enlaces ya no están en la página.' };
    const suyos = p.enlaces.flatMap((l) => { const url = direccion(l.url, p.url); return url && enPagina.some((d) => d.url === url) ? [{ l, url }] : []; }).slice(0, 50);
    if (!suyos.length) return { tipo: 'manual', motivo: 'El enlace no está en los textos: lo pone el menú, el pie o el tema. Cámbialo allí, en WordPress.' };
    const decidido = new Map<string, Decision>();
    for (const d of enPagina) if (suyos.some((x) => x.url === d.url)) decidido.set(d.url, await mirar(ctx, d));
    const cambian = suyos.flatMap(({ l, url }) => { const d = decidido.get(url)!; return d.hace === 'nada' ? [] : [{ l, url, d }]; });
    const nada = [...decidido.values()].flatMap((d) => (d.hace === 'nada' ? [d] : []));
    if (!cambian.length) return nada.every((d) => d.vivo) ? { tipo: 'ya', motivo: 'El enlace ya funciona.' } : { tipo: 'manual', motivo: nada.find((d) => !d.vivo)!.motivo };
    const urls = [...new Set(cambian.map((x) => x.url))];
    const quedan = Math.max(0, cuantos(a.html, e.url, urls) - cambian.length);
    const suelto = cambian.find((x) => x.d.hace === 'quitar' && anclaVacia(x.l.texto));
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: cambian.map(({ l, d }) => ({ op: 'enlace.editar', ref: l.ref, hash: l.hash, ...(d.hace === 'cambiar' ? { url: `${d.url}${new URL(l.url, p.url).hash}` } : { quitar: true }) })) }],
      vista: cambian.map(({ l, url, d }) => (d.hace === 'cambiar' ? { etiqueta: 'Dirección nueva', antes: url, despues: d.url, contexto: `Texto del enlace: «${l.texto || 'sin texto'}»` } : { etiqueta: 'Se quita el enlace y queda el texto', antes: url, despues: l.texto || 'Sin texto' })),
      dudoso: suelto ? `Al quitar el enlace queda «${suelto.l.texto || 'nada'}» suelto: mira si la frase se entiende.` : nada.find((d) => !d.vivo)?.motivo ?? (quedan ? 'Queda alguno fuera de los textos: en el menú, el pie o el tema.' : null),
      espera: { urls, quedan }
    };
  },
  comprobar: (p, espera, url) => (!p.html ? 'Brain no ha podido abrir la página para comprobarlo.' : cuantos(p.html, url, espera.urls as string[]) > Number(espera.quedan) ? 'El enlace roto sigue en la página.' : null)
};
