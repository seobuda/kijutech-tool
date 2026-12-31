import 'server-only';

import { redirigir } from '@/lib/web/habilidades/tecnico/redirigir/habilidad';
import { comoEnlace, filas, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Plan, Receta } from '@/lib/web/habilidades/tipos';
import { resolver } from '@/lib/web/runs/protocolo';
import { elegirDestino, mismaUrl, parecidas } from '@/lib/web/runs/rules';

/** La dirección de la misma web que alguien ha escrito en su indicación. */
const pedidaEn = (nota: string, origen: string): string | null => {
  const x = /https?:\/\/[^\s<>"«»]+|(?<![^\s(«"])\/[^\s<>"«»]+/i.exec(nota)?.[0].replace(/[.,;:)]+$/, '');
  try {
    const u = x ? new URL(x, origen) : null;
    return u && u.origin === new URL(origen).origin ? u.toString() : null;
  } catch {
    return null;
  }
};
/** Direcciones que dan 404. Solo se redirigen si hay una página publicada claramente parecida. Sin IA. */
export const rotas: Receta = {
  key: 'rotas',
  area: 'tecnico',
  version: 1,
  fase: 'probada',
  piensa: 'codigo',
  accion: 'Redirigir las direcciones rotas',
  necesita: ['redireccion.crear'],
  antes: true,
  sigueViva: false,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Dirección que no existe', datos: {} })),
  planificar: async (ctx, e) => {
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
    const d = pedida ? { url: pedida, titulo: '', exacta: true } : elegirDestino(e.url, de?.titulo ?? null, await ctx.publicadas());
    if (d === 'ninguna') return falta('Ninguna página publicada se parece lo bastante: elige tú a cuál llevarla.');
    if (d === 'varias') return falta(`Se parecen varias: ${parecidas(e.url, de?.titulo ?? null, await ctx.publicadas()).slice(0, 2).map((x) => ruta(x.url)).join(' y ')}. Elige tú.`);
    const a = await ctx.estado(d.url);
    if (a.status !== 200 || !mismaUrl(a.finalUrl, d.url)) return falta(pedida ? 'La página que has escrito no se abre bien.' : 'La página más parecida no se abre bien: elige tú a cuál llevarla.');
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: null, ops: [{ op: 'redireccion.crear', desde: u.pathname, hasta: comoEnlace(ctx, d.url), codigo: 301 }] }],
      vista: [{ etiqueta: 'Redirección', antes: ruta(e.url), despues: ruta(d.url), ...(d.titulo ? { contexto: d.titulo } : {}) }],
      dudoso: de?.objeto ? 'WordPress la guarda sin publicar: quizá sea mejor volver a publicarla.' : d.exacta ? null : 'Se parecen, pero no son iguales: mira si tratan de lo mismo.',
      espera: { to: d.url }
    };
  },
  sigueTocando: async (ctx, url) => {
    const { status } = await ctx.estado(url);
    if (status === 404) return null;
    if (status >= 200 && status < 300) return { hecho: true, motivo: 'Ya no da error: no hacía falta redirigirla.' };
    return { hecho: false, motivo: 'Brain no ha podido comprobar la dirección: la web no responde bien.' };
  },
  comprobar: redirigir.comprobar
};
