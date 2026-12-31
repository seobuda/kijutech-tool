import 'server-only';

import { abrir, filas, norm, ruta, txt, web } from '@/lib/web/habilidades/comun';
import { comprobarNodos, enLaFicha, enLaPagina, esNegocio, igual, juntar, telefonoEnLaFicha, tiposDe, type Nodo } from '@/lib/web/habilidades/comun/jsonld';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { decodificar } from '@/lib/web/runs/rules';

const NO_ES = /\/(contact|contacte|aviso|legal|privac|cookies|blog|noticias|carrito|cart|cuenta|quienes|sobre-|nosotros|equipo|gracias)/i;

export const servicio: Receta = {
  key: 'servicio',
  area: 'datos_estructurados',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Poner los datos de los servicios',
  necesita: ['datos_estructurados'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Datos del servicio', datos: { negocio: p.negocio ?? null, zona: txt(p.zona, 200) } })),
  planificar: async (ctx, e) => {
    const n = (e.datos.negocio ?? {}) as Nodo;
    if (!n.name) return { tipo: 'manual', motivo: 'Falta el nombre del negocio en la ficha del cliente.' };
    if (!enLaFicha(n.name, ctx.conocido) || (n.telephone && !telefonoEnLaFicha(n.telephone, ctx.conocido))) return { tipo: 'manual', motivo: 'El nombre o el teléfono no coinciden con la ficha del cliente. Vuelve a pedirlo.' };
    if (ruta(e.url) === '/' || NO_ES.test(ruta(e.url))) return { tipo: 'omitir', motivo: 'No es la página de un servicio.' };
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    if (p.objeto.subtipo && p.objeto.subtipo !== 'page') return { tipo: 'omitir', motivo: 'No es la página de un servicio.' };
    const html = await ctx.publica(e.url);
    if (!html) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver qué datos lleva ya.' };
    const { ajenos, suyos } = enLaPagina(html, e.url);
    if (ajenos.some((x) => tiposDe(x).includes('Service'))) return { tipo: 'ya', motivo: 'Otro plugin ya pone los datos del servicio.' };
    if (ajenos.some((x) => tiposDe(x).includes('Product'))) return { tipo: 'omitir', motivo: 'Es la página de un producto, no de un servicio.' };
    const h1 = p.h1 ?? p.segmentos.find((s) => s.tipo === 'h1')?.texto ?? p.titulo;
    const nombre = decodificar(h1).replace(/\s+/g, ' ').trim();
    if (nombre.length < 4 || nombre.length > 120 || !norm(html.replace(/<[^>]+>/g, ' ')).includes(norm(nombre))) return { tipo: 'manual', motivo: 'La página no tiene un título que diga qué servicio es.' };
    const descripcion = (p.meta.descripcion ?? p.segmentos.find((s) => s.tipo === 'p' && s.texto.trim().length > 60)?.texto ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    // Si la página ya dice quién es el negocio con su identificador, se une a él en vez de repetirlo.
    const id = [...ajenos, ...suyos].find((x) => esNegocio(x) && x['@id'])?.['@id'];
    const zona = txt(e.datos.zona, 200);
    const nodo: Nodo = {
      '@type': 'Service', '@id': `${e.url}#servicio`, name: nombre, url: e.url, ...(descripcion ? { description: descripcion } : {}),
      provider: id ? { '@id': id } : { '@type': n['@type'] ?? 'Organization', ...(n['@id'] ? { '@id': n['@id'] } : {}), name: n.name, ...(n.url ? { url: n.url } : {}), ...(n.telephone ? { telephone: n.telephone } : {}), ...(n.address ? { address: n.address } : {}) },
      ...(zona && enLaFicha(zona, ctx.conocido) ? { areaServed: zona } : {})
    };
    if (suyos.some((s) => igual(s, nodo))) return { tipo: 'ya', motivo: 'Los datos del servicio ya estaban puestos.' };
    const ver = (x: Nodo) => [x.name, x.description, `Lo da: ${n.name}`, x.areaServed && `Zona: ${x.areaServed}`].filter(Boolean).join('\n');
    const antes = suyos.find((x) => tiposDe(x).includes('Service'));
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: [{ op: 'datos_estructurados', jsonld: juntar(p.datos_estructurados ?? null, [nodo]) }] }],
      vista: [{ etiqueta: 'Datos que leerá Google', antes: antes ? ver(antes) : null, despues: ver(nodo) }],
      espera: { nodos: [nodo] }
    };
  },
  comprobar: (p, espera, url) => comprobarNodos(p.html, url, espera.nodos as Nodo[])
};
