import 'server-only';

import { abrir, filas, filasTexto, ruta, SIN_REPASAR, trasRepaso, txt, web } from '@/lib/web/habilidades/comun';
import { comoPagina, conMas, enHtml, parrafosDe, pegaDe, perdidos, seVen, sinHtml } from '@/lib/web/habilidades/comun/tienda';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { escribirFicha, repasar } from '@/lib/web/runs/ia';
import { contarPalabras } from '@/lib/web/runs/rules';

/** La tabla de características de WooCommerce. El resto de la página enseña otros productos. */
const caracteristicasDe = (html: string) => [...html.matchAll(/<table\b[^>]*\bwoocommerce-product-attributes\b[^>]*>([\s\S]*?)<\/table>/gi)].map((m) => sinHtml(m[1].replace(/<\/tr>/gi, ' · </tr>'))).join(' ');
const EDITORES = new Set(['clasico', 'gutenberg']);

export const ficha_producto: Receta = {
  key: 'ficha_producto',
  area: 'tienda',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'alto',
  accion: 'Mejorar la ficha del producto',
  necesita: ['producto.campos'],
  antes: true, aspecto: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Ficha del producto', datos: { busqueda: txt(p.busqueda, 200) || null } })),
  planificar: async (ctx, e) => {
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const x = p.extras?.producto;
    if (!x) return { tipo: 'omitir', motivo: 'No es un producto de la tienda.' };
    if (conMas(x.descripcion_corta)) return { tipo: 'manual', motivo: 'La descripción corta lleva imágenes o enlaces que se perderían: cámbiala en WordPress.' };
    const html = await ctx.publica(e.url);
    if (!html) return { tipo: 'manual', motivo: 'Brain no ha podido abrir el producto.' };
    const conLarga = EDITORES.has(p.editor) && !conMas(x.descripcion);
    const [corta, larga, caracteristicas] = [sinHtml(x.descripcion_corta), sinHtml(x.descripcion), caracteristicasDe(html)];
    // Lo del negocio no vale aquí: que la tienda venda roble no dice de qué es esta mesa.
    const ficha = [p.titulo, corta, larga, caracteristicas, ctx.nota].filter(Boolean).join(' · ');
    if (contarPalabras(`${corta} ${larga} ${caracteristicas}`) < 8) return { tipo: 'manual', elige: true, motivo: 'La ficha no dice casi nada del producto. Escribe aquí sus datos: qué es, medidas, material y para qué sirve.' };
    const busqueda = txt(e.datos.busqueda, 200) || null;
    const total = (textos: string[]) => { const van = perdidos([corta, conLarga ? larga : ''].join(' '), `${textos.join(' ')} ${caracteristicas} ${conLarga ? '' : larga}`); return van.length ? `perdía datos que ya estaban: ${van.join(', ')}` : ''; };
    const cabe = (id: string, t: string) => id !== 'corta' || (contarPalabras(t) >= 8 && contarPalabras(t) <= 60);
    let pega = '';
    for (let intento = 0; intento < 3; intento++) {
      const ia = await escribirFicha(ctx.q, { nombre: p.titulo, ruta: ruta(e.url), corta, larga, caracteristicas, busqueda, conLarga }, [ctx.nota, pega && `La versión anterior no valía: ${pega}`].filter(Boolean).join('. ') || null);
      ctx.gasto(ia.usd);
      const v = (ia.valor ?? {}) as Record<string, unknown>;
      if (v.ya === true && corta && larga) return { tipo: 'omitir', motivo: 'La ficha ya se entiende bien.', bien: true };
      const faltan = filasTexto(v.faltan);
      const nueva = txt(v.corta, 1000).replace(/\s+/g, ' ');
      if (!nueva && faltan.length) return { tipo: 'manual', elige: true, motivo: `Faltan datos del producto: ${faltan.join(', ')}.` };
      const piezas = [
        { id: 'corta', que: 'Descripción corta, junto al botón de comprar', antes: corta || null, texto: nueva },
        ...(conLarga ? [...parrafosDe(v.parrafos, 4).map((texto, i) => ({ id: `d${i + 1}`, que: 'Párrafo de la descripción', antes: null, texto })), ...parrafosDe(v.puntos, 6).filter((t) => Array.isArray(v.puntos) && t.length <= 200).map((texto, i) => ({ id: `c${i + 1}`, que: 'Característica, en una lista', antes: null, texto }))] : [])
      ];
      const parrafos = piezas.filter((y) => y.id.startsWith('d'));
      pega = !cabe('corta', nueva) ? `la corta tenía ${contarPalabras(nueva)} palabras` : conLarga && !parrafos.length ? 'faltaba la descripción' : contarPalabras(parrafos.map((y) => y.texto).join(' ')) > 260 ? 'la descripción era demasiado larga' : piezas.map((y) => pegaDe(y.texto, ficha)).find(Boolean) || total(piezas.map((y) => y.texto));
      if (pega) continue;
      const rep = await repasar(ctx.q, 'ficha_producto', `Reescribir la ficha de este producto solo con lo que ya consta en ella. ${ctx.nota ?? ''}`.trim(), comoPagina(p, [['nombre', p.titulo], ['descripción corta', corta], ['descripción', larga], ['características', caracteristicas]]), piezas);
      ctx.gasto(rep.usd);
      const t = trasRepaso(rep.valor, piezas, (y, s) => cabe(y.id, s) && !pegaDe(s, ficha));
      const de = (letra: string) => t.quedan.filter((y) => y.id.startsWith(letra) && y.id !== 'corta').map((y) => y.texto);
      const [corta2, ps, cs] = [t.quedan.find((y) => y.id === 'corta')?.texto, de('d'), de('c')];
      pega = !corta2 || (conLarga && !ps.length) ? t.fuera[0] || 'no quedaba nada tras repasarla' : total([corta2, ...ps, ...cs]);
      if (pega || !corta2) continue;
      const lista = cs.map((y) => `· ${y}`).join('\n');
      return {
        tipo: 'cambiar',
        peticiones: [{ objeto: p.objeto, ops: [{ op: 'producto.campos', hash: x.hash, descripcion_corta: enHtml([corta2]), ...(conLarga ? { descripcion: enHtml(ps, cs) } : {}) }] }],
        vista: [{ etiqueta: 'Descripción corta', antes: corta || null, despues: corta2 }, ...(conLarga ? [{ etiqueta: 'Descripción', antes: larga || null, despues: [...ps, lista].filter(Boolean).join('\n\n') }] : [])],
        dudoso: t.sinRepasar ? SIN_REPASAR : faltan.length ? `En la ficha no consta: ${faltan.join(', ')}.` : null,
        espera: { textos: [corta2, ...ps, ...cs] }
      };
    }
    return { tipo: 'manual', elige: true, motivo: `Brain no ha dado con una ficha que valga (${pega}). Escribe algún dato más del producto y Brain lo intenta otra vez.` };
  },
  comprobar: (p, espera) => seVen(p.html, espera.textos as string[], 'Los textos nuevos no se ven en la página del producto.')
};
