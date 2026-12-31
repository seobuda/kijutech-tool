import 'server-only';

import { filas, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { resolver } from '@/lib/web/runs/protocolo';

export const retirar: Receta = {
  key: 'retirar',
  area: 'contenido',
  version: 1,
  fase: 'probada',
  piensa: 'codigo',
  accion: 'Retirar las páginas',
  necesita: ['contenido.estado'],
  antes: true,
  sigueViva: false,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Pasar a borrador', datos: {} })),
  planificar: async (ctx, e) => {
    if (ruta(e.url) === '/') return { tipo: 'omitir', motivo: 'La portada no se retira.' };
    const [r] = await resolver(ctx.http, ctx.sitio, [e.url]);
    if (!r?.objeto) return { tipo: 'manual', motivo: 'No la encuentro en WordPress: puede ser un listado o una página del tema.' };
    if (r.estado !== 'publish') return { tipo: 'ya', motivo: 'Ya no estaba publicada.' };
    return { tipo: 'cambiar', peticiones: [{ objeto: r.objeto, ops: [{ op: 'contenido.estado', hash_estado: 'publish', estado: 'draft' }] }], vista: [{ etiqueta: 'Se retira', antes: r.titulo ?? ruta(e.url), despues: 'Pasa a borrador. No se borra.' }], espera: {} };
  },
  comprobar: (p) => (p.status === 404 || p.status === 410 ? null : 'La página todavía se abre.')
};
