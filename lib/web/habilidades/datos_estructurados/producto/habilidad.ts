import 'server-only';

import { abrir, filas, norm, txt, web } from '@/lib/web/habilidades/comun';
import { comprobarNodos, enLaPagina, igual, juntar, tiposDe, type Nodo } from '@/lib/web/habilidades/comun/jsonld';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { decodificar } from '@/lib/web/runs/rules';

/** Lo que se lee en la página, sin menús, pies ni columnas: allí salen precios de otros productos. */
export function visible(html: string): string {
  const cuerpo = html.replace(/<(script|style|noscript|template|nav|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  return decodificar(cuerpo.replace(/<\/?(span|bdi|sup|sub|strong|b|em|small)\b[^>]*>/gi, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
}
/** Los precios en euros que se ven, sin repetir. «1.250,50 €» → 1250.50. */
export function precios(texto: string): string[] {
  const out = [...texto.matchAll(/(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?\s*(?:€|euros?\b|EUR\b)/gi)].map((m) => `${Number(m[1].replace(/\./g, ''))}.${(m[2] ?? '').padEnd(2, '0')}`);
  // El carrito vacío de la cabecera pone «0,00 €».
  return [...new Set(out)].filter((x) => Number(x) > 0);
}

export const producto: Receta = {
  key: 'producto',
  area: 'datos_estructurados',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Poner los datos de los productos',
  necesita: ['datos_estructurados'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Datos del producto', datos: {} })),
  planificar: async (ctx, e) => {
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const html = await ctx.publica(e.url);
    if (!html) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver qué datos lleva ya.' };
    const { ajenos, suyos } = enLaPagina(html, e.url);
    // También los que van en etiquetas del propio HTML, sin JSON-LD.
    if (ajenos.some((x) => tiposDe(x).some((t) => /^Product(Group)?$/.test(t))) || /itemtype=["']https?:\/\/schema\.org\/Product/i.test(html)) return { tipo: 'ya', motivo: 'La tienda ya pone los datos del producto.' };
    const texto = visible(html);
    const ps = precios(texto);
    if (!ps.length) return { tipo: 'manual', motivo: 'En la página no se ve ningún precio en euros: ponlo en la ficha del producto.' };
    if (ps.length > 1 || /\b(desde|a partir de|des de)\s+\d/i.test(texto)) return { tipo: 'manual', motivo: 'En la página se ve más de un precio y Brain no sabe cuál es el bueno.' };
    const nombre = decodificar(p.h1 ?? p.segmentos.find((s) => s.tipo === 'h1')?.texto ?? p.titulo).replace(/\s+/g, ' ').trim();
    if (nombre.length < 3 || !norm(texto).includes(norm(nombre))) return { tipo: 'manual', motivo: 'La página no tiene un título con el nombre del producto.' };
    const foto = p.imagenes.map((i) => i.src).find((s) => /^https:\/\//i.test(s) && html.includes(s));
    const descripcion = (p.segmentos.find((s) => s.tipo === 'p' && s.texto.trim().length > 60)?.texto ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
    const agotado = /\b(agotado|sin existencias|sin stock|esgotat)\b/i.test(texto);
    const hay = /\b(en stock|hay existencias|disponible en tienda)\b/i.test(texto);
    const nodo: Nodo = {
      '@type': 'Product', '@id': `${e.url}#producto`, name: nombre, url: e.url, ...(descripcion ? { description: descripcion } : {}), ...(foto ? { image: foto } : {}),
      offers: { '@type': 'Offer', url: e.url, price: ps[0], priceCurrency: 'EUR', ...(agotado !== hay ? { availability: `https://schema.org/${hay ? 'InStock' : 'OutOfStock'}` } : {}) }
    };
    if (suyos.some((s) => igual(s, nodo))) return { tipo: 'ya', motivo: 'Los datos del producto ya estaban puestos.' };
    const ver = (x: Nodo) => { const o = (x.offers ?? {}) as Nodo; return [x.name, `${String(o.price ?? '').replace('.', ',')} €`, o.availability && (String(o.availability).endsWith('InStock') ? 'Hay existencias' : 'Agotado'), x.description, x.image && 'Con su foto'].filter(Boolean).join('\n'); };
    const antes = suyos.find((x) => tiposDe(x).includes('Product'));
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: [{ op: 'datos_estructurados', jsonld: juntar(p.datos_estructurados ?? null, [nodo]) }] }],
      vista: [{ etiqueta: 'Datos que leerá Google', antes: antes ? ver(antes) : null, despues: ver(nodo) }],
      espera: { nodos: [nodo] }
    };
  },
  comprobar: (p, espera, url) => comprobarNodos(p.html, url, espera.nodos as Nodo[])
};
