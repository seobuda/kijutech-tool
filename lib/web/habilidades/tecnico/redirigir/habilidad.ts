import 'server-only';

import { comoEnlace, filas, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { resolver } from '@/lib/web/runs/protocolo';
import { mismaUrl } from '@/lib/web/runs/rules';

export const redirigir: Receta = {
  key: 'redirigir',
  area: 'tecnico',
  version: 1,
  fase: 'probada',
  piensa: 'codigo',
  accion: 'Redirigir las páginas',
  necesita: ['redireccion.crear', 'contenido.estado'],
  antes: true,
  sigueViva: false,
  entradas: (i) => filas(i.pairs).filter((p) => web(txt(p.from)) && web(txt(p.to))).map((p) => ({ url: txt(p.from), clave: txt(p.from), etiqueta: `Llevar a ${ruta(txt(p.to))}`, datos: { to: txt(p.to) } })),
  planificar: async (ctx, e) => {
    const to = txt(e.datos.to);
    if (ruta(e.url) === '/') return { tipo: 'omitir', motivo: 'La portada no se redirige.' };
    if (mismaUrl(e.url, to)) return { tipo: 'omitir', motivo: 'Llevaría a la misma página.' };
    const [de, a] = await resolver(ctx.http, ctx.sitio, [e.url, to]);
    if (!a?.objeto || (a.estado && a.estado !== 'publish')) return { tipo: 'manual', motivo: 'La página de destino no está publicada en WordPress.' };
    const viva = de?.objeto && de.estado === 'publish';
    return {
      tipo: 'cambiar',
      // Primero la redirección: así la dirección nunca se queda sin respuesta.
      peticiones: [{ objeto: null, ops: [{ op: 'redireccion.crear', desde: new URL(e.url).pathname, hasta: comoEnlace(ctx, to), codigo: 301 }] }, ...(viva ? [{ objeto: de.objeto, ops: [{ op: 'contenido.estado', hash_estado: 'publish', estado: 'draft' }] }] : [])],
      vista: [{ etiqueta: 'Redirección', antes: ruta(e.url), despues: ruta(to), ...(de?.titulo ? { contexto: de.titulo } : {}) }],
      espera: { to }
    };
  },
  comprobar: (p, espera) => (p.status < 400 && mismaUrl(p.finalUrl, String(espera.to)) ? null : 'La dirección antigua todavía no lleva a la nueva.')
};
