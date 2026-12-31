import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { comoEnlace, filas, norm, pedidaEn, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Plan, Receta } from '@/lib/web/habilidades/tipos';
import { resolver } from '@/lib/web/runs/protocolo';
import { elegirDestino, mismaUrl } from '@/lib/web/runs/rules';

/** Sin tildes. Frases enteras: un «404» suelto puede ser un coche. */
const NO_HAY = /(pagina no encontrada|no se (ha )?encontr\w+ (la pagina|nada|resultados)|la pagina que buscas no existe|esta pagina no existe|no hay (nada|productos|resultados|entradas)|pagina no trobada|no s['’]ha trobat|aquesta pagina no existeix|page not found|error 404|404 not found|404 error|that page can['’]t be found|nothing (was )?found)/;
const vacia = (html: string, url: string): boolean => {
  const x = extractPage(html, url);
  return x.wordCount < 300 && NO_HAY.test(norm([x.title, ...x.h1, ...x.headings.h2].join(' · ')));
};

export const soft404: Receta = {
  key: 'soft404',
  area: 'tecnico',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Arreglar páginas vacías que parecen buenas',
  necesita: ['redireccion.crear', 'contenido.estado'],
  antes: true,
  sigueViva: false,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Página que dice que no hay nada', datos: {} })),
  planificar: async (ctx, e) => {
    const manual = (motivo: string, elige = false): Plan => ({ tipo: 'manual', motivo, ...(elige ? { elige } : {}) });
    const v = await ctx.estado(e.url);
    if (!v.status) return manual('Brain no ha podido abrir la página.');
    if (v.status === 404 || v.status === 410) return { tipo: 'ya', motivo: 'Ya contesta que no existe.' };
    if (v.status !== 200) return manual(`Contesta con un error ${v.status}: míralo a mano.`);
    if (!mismaUrl(v.finalUrl, e.url)) return { tipo: 'ya', motivo: `Ahora lleva a ${ruta(v.finalUrl)}.` };
    if (ruta(e.url) === '/') return manual('Es la portada: mírala ya.');
    const html = await ctx.publica(e.url);
    if (!html) return manual('Brain no ha podido abrir la página.');
    if (!vacia(html, e.url)) return { tipo: 'ya', motivo: 'La página ya tiene contenido.' };
    const [de] = await resolver(ctx.http, ctx.sitio, [e.url]);
    if (!de?.objeto || de.estado !== 'publish') return manual('No es una página de WordPress: la pone el tema, un listado vacío o el servidor. Se arregla allí.');
    const objeto = de.objeto;
    const retirada = { objeto, ops: [{ op: 'contenido.estado', hash_estado: 'publish', estado: 'draft' }] };
    const nota = norm(ctx.nota);
    const pedida = ctx.nota ? pedidaEn(ctx.nota, ctx.origen) : null;
    if (!pedida && /\b(retira|quita|borra)/.test(nota)) return { tipo: 'cambiar', peticiones: [retirada], vista: [{ etiqueta: 'Se retira', antes: de.titulo ?? ruta(e.url), despues: 'Pasa a borrador. No se borra.' }], espera: {} };
    if (!pedida && /\bcomplet/.test(nota)) return manual('Escribe su contenido en WordPress y vuelve a pasar la revisión.');
    if (ctx.nota && !pedida) return manual('Escribe una página de esta web o «retirar».', true);
    const d = pedida ? { url: pedida, titulo: '', exacta: true } : elegirDestino(e.url, null, await ctx.publicadas());
    if (typeof d === 'string') return manual(`${d === 'varias' ? 'Se parecen varias páginas.' : 'Ninguna página se parece.'} Escribe a cuál llevarla, o «retirar». También puedes completarla.`, true);
    const a = await ctx.estado(d.url);
    const suya = a.status === 200 && mismaUrl(a.finalUrl, d.url) && !mismaUrl(d.url, e.url) ? await ctx.publica(d.url) : null;
    if (!suya || vacia(suya, d.url)) return manual('La página de destino no se abre bien. Escribe otra, o «retirar».', true);
    return {
      tipo: 'cambiar',
      // Primero la redirección: así la dirección nunca se queda sin respuesta.
      peticiones: [{ objeto: null, ops: [{ op: 'redireccion.crear', desde: new URL(e.url).pathname, hasta: comoEnlace(ctx, d.url), codigo: 301 }] }, retirada],
      vista: [{ etiqueta: 'Redirección', antes: ruta(e.url), despues: ruta(d.url), ...(d.titulo ? { contexto: d.titulo } : {}) }],
      dudoso: pedida ? null : 'Si prefieres completarla, no la publiques. Para quitarla, elige la página y escribe «retirar».',
      espera: { to: d.url }
    };
  },
  sigueTocando: async (ctx, url) => {
    const html = await ctx.publica(url);
    if (html) return vacia(html, url) ? null : { hecho: true, motivo: 'Ya tiene contenido: no hacía falta tocarla.' };
    const { status } = await ctx.estado(url);
    return status === 404 || status === 410 ? { hecho: true, motivo: 'Ya contesta que no existe.' } : { hecho: false, motivo: 'Brain no ha podido abrir la página para comprobarla.' };
  },
  comprobar: (p, espera) => (typeof espera.to === 'string' ? (p.status < 400 && mismaUrl(p.finalUrl, espera.to) ? null : 'La dirección todavía no lleva a la página elegida.') : p.status === 404 || p.status === 410 ? null : 'La página todavía se abre.')
};
