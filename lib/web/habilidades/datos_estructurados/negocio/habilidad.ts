import 'server-only';

import { abrir, filas, txt, web } from '@/lib/web/habilidades/comun';
import { comprobarNodos, enLaFicha, enLaPagina, esNegocio, igual, juntar, lista, llevaValoraciones, nodosDe, telefonoEnLaFicha, tiposDe, type Nodo } from '@/lib/web/habilidades/comun/jsonld';
import type { Receta } from '@/lib/web/habilidades/tipos';

const calle = (n: Nodo) => (n.address ?? {}) as Nodo;
/** Lo que Google necesita para reconocer el negocio, con su nombre en cristiano. */
function falta(n: Nodo): string[] {
  const local = !tiposDe(n).includes('Organization');
  return [!n.name && 'el nombre', !n.url && 'la web', local && !calle(n).streetAddress && 'la calle', local && !calle(n).addressLocality && 'la población', local && !n.telephone && 'el teléfono'].filter((x): x is string => Boolean(x));
}
/** Los datos que no coinciden con la ficha: el encargo pudo prepararse con una versión anterior. */
function distintos(n: Nodo, ficha: string): string[] {
  const a = calle(n);
  return [!enLaFicha(n.name, ficha) && 'el nombre', a.streetAddress && !enLaFicha(a.streetAddress, ficha) && 'la calle', a.addressLocality && !enLaFicha(a.addressLocality, ficha) && 'la población', a.postalCode && !enLaFicha(a.postalCode, ficha) && 'el código postal', n.telephone && !telefonoEnLaFicha(n.telephone, ficha) && 'el teléfono'].filter((x): x is string => typeof x === 'string' && Boolean(x));
}
const enTexto = (n: Nodo) => [n.name, [calle(n).streetAddress, calle(n).postalCode, calle(n).addressLocality].filter(Boolean).join(', '), n.telephone, n.url].filter(Boolean).join('\n');

export const negocio: Receta = {
  key: 'negocio',
  area: 'datos_estructurados',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'codigo',
  accion: 'Poner los datos del negocio',
  necesita: ['datos_estructurados'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).slice(0, 1).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Datos del negocio', datos: { jsonld: p.jsonld ?? null } })),
  planificar: async (ctx, e) => {
    const nodos = nodosDe(e.datos.jsonld);
    const n = nodos.find(esNegocio);
    if (!n) return { tipo: 'manual', motivo: 'El encargo no trae los datos del negocio: revisa la ficha del cliente.' };
    const faltan = falta(n);
    if (faltan.length) return { tipo: 'manual', motivo: `En la ficha del cliente falta ${lista(faltan)}.${tiposDe(n).includes('Organization') ? '' : ' Si no tiene local, cambia allí su tipo a «Empresa sin atención al público».'}` };
    if (llevaValoraciones(nodos) || nodos.some((x) => tiposDe(x).includes('FAQPage'))) return { tipo: 'manual', motivo: 'Los datos llevan valoraciones o preguntas frecuentes, y Google no las admite aquí.' };
    if (!ctx.conocido) return { tipo: 'manual', motivo: 'La web no tiene cliente asignado: asígnalo en «Editar proyecto».' };
    const mal = distintos(n, ctx.conocido);
    if (mal.length) return { tipo: 'manual', motivo: `No coincide con la ficha del cliente: ${lista(mal)}. Vuelve a pedirlo.` };
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const html = await ctx.publica(e.url);
    if (!html) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la portada para ver qué datos lleva ya.' };
    const { ajenos, suyos } = enLaPagina(html, e.url);
    const otro = ajenos.find(esNegocio);
    if (otro) {
      const pega = [...falta({ ...otro, '@type': n['@type'] })];
      if (pega.length) return { tipo: 'manual', motivo: `Otro plugin ya pone los datos del negocio, pero falta ${lista(pega)}. Complétalo en sus ajustes.` };
      const choca = distintos(otro, ctx.conocido);
      return choca.length ? { tipo: 'manual', motivo: `Otro plugin ya pone los datos del negocio, pero no coincide ${lista(choca)}. Corrígelo en sus ajustes.` } : { tipo: 'ya', motivo: 'Otro plugin ya pone los datos del negocio y están bien.' };
    }
    // El nombre de la web puede ponerlo ya otro plugin: ese no se repite.
    const pone = nodos.filter((x) => x === n || !ajenos.some((y) => igual(tiposDe(y), tiposDe(x))));
    if (pone.every((x) => suyos.some((s) => igual(s, x)))) return { tipo: 'ya', motivo: 'Los datos del negocio ya estaban puestos.' };
    const antes = suyos.find(esNegocio);
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: a.pagina.objeto, ops: [{ op: 'datos_estructurados', jsonld: juntar(a.pagina.datos_estructurados ?? null, pone) }] }],
      vista: [{ etiqueta: 'Datos que leerá Google', antes: antes ? enTexto(antes) : null, despues: enTexto(n) }],
      espera: { nodos: pone }
    };
  },
  comprobar: (p, espera, url) => comprobarNodos(p.html, url, espera.nodos as Nodo[])
};
