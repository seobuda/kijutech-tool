import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { redirigir } from '@/lib/web/habilidades/tecnico/redirigir/habilidad';
import { abrirTextos, anclaVacia, comoEnlace, direccion, filas, pedidaEn, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Ctx, Entrada, Plan, Receta } from '@/lib/web/habilidades/tipos';
import { resolver } from '@/lib/web/runs/protocolo';
import { elegirDestino, mismaUrl, parecidas } from '@/lib/web/runs/rules';

/** Adónde llevarla: la página publicada más parecida o, si no hay, la sección de la que colgaba. */
async function destinoDe(ctx: Ctx, url: string, titulo: string | null): Promise<{ url: string; titulo: string; exacta: boolean; seccion?: true } | 'ninguna' | 'varias'> {
  const d = elegirDestino(url, titulo, await ctx.publicadas());
  if (d !== 'ninguna') return d;
  const u = new URL(url);
  const madre = u.pathname.replace(/\/+$/, '').replace(/[^/]+$/, '');
  if (madre.length < 2) return 'ninguna';
  const v = await ctx.estado(`${u.origin}${madre}`);
  return v.status === 200 && mismaUrl(v.finalUrl, `${u.origin}${madre}`) ? { url: `${u.origin}${madre}`, titulo: '', exacta: false, seccion: true } : 'ninguna';
}
const enlacesA = (html: string, url: string, urls: string[]) => extractPage(html, url).links.filter((l) => urls.some((x) => mismaUrl(l.url, x))).length;
/** Una página que enlaza a direcciones que no existen ni tienen adónde ir: se quita el enlace y queda el texto. */
async function quitarEnlaces(ctx: Ctx, e: Entrada): Promise<Plan> {
  const a = await abrirTextos(ctx, e.url);
  if ('plan' in a) return a.plan;
  if (a.html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver sus enlaces.' };
  const perdidas: string[] = [];
  for (const url of e.datos.rotos as string[]) {
    const v = await ctx.estado(url);
    if (v.status !== 404 || !mismaUrl(v.finalUrl, url)) continue;
    const [de] = await resolver(ctx.http, ctx.sitio, [url]);
    if (de?.objeto && de.estado === 'publish') continue;
    if ((await destinoDe(ctx, url, de?.titulo ?? null)) === 'ninguna') perdidas.push(url);
  }
  if (!perdidas.length) return { tipo: 'omitir', motivo: 'Sus enlaces volverán a funcionar cuando se redirija la dirección.' };
  const p = a.pagina;
  const suyos = p.enlaces.flatMap((l) => { const url = direccion(l.url, p.url); return url && perdidas.some((x) => mismaUrl(x, url)) ? [{ l, url }] : []; }).slice(0, 50);
  const hay = enlacesA(a.html, e.url, perdidas);
  if (!suyos.length) return hay ? { tipo: 'manual', motivo: 'El enlace roto no está en los textos: lo pone el menú, el pie o el tema. Quítalo allí, en WordPress.' } : { tipo: 'ya', motivo: 'Esos enlaces ya no están en la página.' };
  const quedan = Math.max(0, hay - suyos.length);
  const suelto = suyos.find((x) => anclaVacia(x.l.texto));
  return {
    tipo: 'cambiar',
    peticiones: [{ objeto: p.objeto, ops: suyos.map(({ l }) => ({ op: 'enlace.editar', ref: l.ref, hash: l.hash, quitar: true })) }],
    vista: suyos.map(({ l, url }) => ({ etiqueta: 'Se quita el enlace y queda el texto', antes: ruta(url), despues: l.texto || 'Sin texto' })),
    dudoso: suelto ? `Al quitar el enlace queda «${suelto.l.texto || 'nada'}» suelto: mira si la frase se entiende.` : quedan ? 'Queda alguno fuera de los textos: en el menú, el pie o el tema.' : null,
    espera: { urls: perdidas, quedan }
  };
}

/** Direcciones que dan 404. Se redirigen si hay adónde; si no, se quitan los enlaces que llevan a ellas. Sin IA. */
export const rotas: Receta = {
  key: 'rotas',
  area: 'tecnico',
  version: 2,
  fase: 'probada',
  piensa: 'codigo',
  accion: 'Arreglar las direcciones rotas',
  necesita: ['redireccion.crear', 'enlace.editar'],
  antes: true,
  sigueViva: false,
  entradas: (i) => {
    const origenes = filas(i.origenes).map((p) => ({ url: txt(p.url), rotos: (Array.isArray(p.rotos) ? p.rotos : []).map((x) => txt(x)).filter(web) })).filter((p) => web(p.url) && p.rotos.length);
    const enlazadas = new Set(origenes.flatMap((p) => p.rotos));
    return [
      ...filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Dirección que no existe', datos: { enlazada: enlazadas.has(txt(p.url)) } })),
      ...origenes.map((p) => ({ url: p.url, clave: `enlaces:${p.url}`.slice(0, 300), etiqueta: 'Enlaces a páginas que no existen', datos: { rotos: p.rotos } }))
    ];
  },
  planificar: async (ctx, e) => {
    if (e.datos.rotos) return quitarEnlaces(ctx, e);
    const manual = (motivo: string): Plan => ({ tipo: 'manual', motivo });
    const u = new URL(e.url);
    if (ruta(e.url) === '/') return manual('La portada no se redirige.');
    if (u.search || /\.(?!html?$|php$)[a-z0-9]{2,5}$/i.test(u.pathname)) return manual('Es un archivo o una dirección con parámetros: hay que mirarla a mano.');
    const v = await ctx.estado(e.url);
    if (!v.status) return manual('Brain no ha podido abrir la dirección para comprobarla.');
    if (v.status < 300) return ruta(v.finalUrl) === '/' ? manual('Ahora lleva a la portada: es mejor llevarla a una página parecida.') : { tipo: 'ya', motivo: 'La dirección ya no da error.' };
    if (v.status !== 404) return manual(v.status < 400 ? 'Sus redirecciones no llegan a ninguna página: hay que arreglarlas a mano.' : `Contesta con un error ${v.status}, no con un 404: hay que mirarlo a mano.`);
    if (!mismaUrl(v.finalUrl, e.url)) return manual('Ya tiene una redirección, pero lleva a una página que no existe: cámbiala en WordPress.');
    const [de] = await resolver(ctx.http, ctx.sitio, [e.url]);
    if (de?.objeto && de.estado === 'publish') return manual('WordPress la tiene publicada, pero no se abre: hay que ver por qué.');
    // Si quien revisa escribe otra dirección de la misma web, manda la suya.
    const pedida = ctx.nota ? pedidaEn(ctx.nota, ctx.origen) : null;
    const falta = (motivo: string): Plan => ({ tipo: 'manual', motivo, elige: true });
    if (ctx.nota && !pedida) return falta('Tiene que ser una página de esta web: escribe su dirección.');
    const d = pedida ? { url: pedida, titulo: '', exacta: true } : await destinoDe(ctx, e.url, de?.titulo ?? null);
    if (d === 'ninguna' && e.datos.enlazada) return { tipo: 'omitir', motivo: 'Nada se le parece, así que está bien que no exista. Brain quita los enlaces que llevan a ella.' };
    if (d === 'ninguna') return falta('Ninguna página publicada se parece lo bastante: elige tú a cuál llevarla.');
    if (d === 'varias') return falta(`Se parecen varias: ${parecidas(e.url, de?.titulo ?? null, await ctx.publicadas()).slice(0, 2).map((x) => ruta(x.url)).join(' y ')}. Elige tú.`);
    const a = await ctx.estado(d.url);
    if (a.status !== 200 || !mismaUrl(a.finalUrl, d.url)) return falta(pedida ? 'La página que has escrito no se abre bien.' : 'La página más parecida no se abre bien: elige tú a cuál llevarla.');
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: null, ops: [{ op: 'redireccion.crear', desde: u.pathname, hasta: comoEnlace(ctx, d.url), codigo: 301 }] }],
      vista: [{ etiqueta: 'Redirección', antes: ruta(e.url), despues: ruta(d.url), ...(d.titulo ? { contexto: d.titulo } : {}) }],
      dudoso: de?.objeto ? 'WordPress la guarda sin publicar: quizá sea mejor volver a publicarla.' : 'seccion' in d ? 'No hay una página parecida: se lleva a la sección de la que colgaba.' : d.exacta ? null : 'Se parecen, pero no son iguales: mira si tratan de lo mismo.',
      espera: { to: d.url }
    };
  },
  sigueTocando: async (ctx, url, espera) => {
    if (espera.urls) return null;
    const { status } = await ctx.estado(url);
    if (status === 404) return null;
    if (status >= 200 && status < 300) return { hecho: true, motivo: 'Ya no da error: no hacía falta redirigirla.' };
    return { hecho: false, motivo: 'Brain no ha podido comprobar la dirección: la web no responde bien.' };
  },
  comprobar: (p, espera, url) => {
    if (!espera.urls) return redirigir.comprobar(p, espera, url);
    if (p.status !== 200 || !p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    return enlacesA(p.html, url, espera.urls as string[]) > Number(espera.quedan) ? 'El enlace roto sigue en la página.' : null;
  }
};
