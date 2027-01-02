import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrir, filas, ruta, SIN_REPASAR, trasRepaso, txt, web } from '@/lib/web/habilidades/comun';
import { comoPagina, conMas, enHtml, parrafosDe, pegaDe, perdidos, seVen, sinHtml } from '@/lib/web/habilidades/comun/tienda';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { escribirCategoria, repasar } from '@/lib/web/runs/ia';
import type { Contenido } from '@/lib/web/runs/protocolo';
import { contarPalabras, mismaUrl } from '@/lib/web/runs/rules';

const MIN = 40;
/** En el móvil va encima de los productos: más largo, los esconde. Lo que ya había escrito se respeta. */
const MAX = 110;
/** Lo que se enlaza en la propia lista: ni el menú, ni el pie, ni la columna, que enseñan otras cosas. */
function loQueHay(html: string, url: string, publicadas: Contenido[]): string[] {
  const enlaces = extractPage(html.replace(/<(nav|footer|aside)\b[\s\S]*?<\/\1>/gi, ' '), url).links;
  return [...new Set(publicadas.filter((p) => p.objeto.subtipo !== 'page' && enlaces.some((l) => mismaUrl(l.url, p.url))).map((p) => p.titulo.trim()).filter(Boolean))].slice(0, 40);
}

export const categoria: Receta = {
  key: 'categoria',
  area: 'tienda',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'alto',
  accion: 'Escribir la descripción de la categoría',
  necesita: ['termino.campos'],
  antes: true, aspecto: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Descripción de la categoría', datos: { busqueda: txt(p.busqueda, 200) || null } })),
  planificar: async (ctx, e) => {
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    if (p.objeto.tipo !== 'termino') return { tipo: 'omitir', motivo: 'No es una categoría.' };
    if (!p.hash_campos) return { tipo: 'manual', motivo: 'El plugin de esa web todavía no sabe cambiar la descripción de una categoría.' };
    const vieja = p.descripcion ?? '';
    if (conMas(vieja)) return { tipo: 'manual', motivo: 'La descripción lleva imágenes o enlaces que se perderían: cámbiala en WordPress.' };
    const html = await ctx.publica(e.url);
    if (!html) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la categoría.' };
    const actual = sinHtml(vieja);
    if (actual && seVen(html, [actual], 'no')) return { tipo: 'manual', motivo: 'El tema no enseña la descripción: cambiarla no se vería.' };
    const dentro = loQueHay(html, e.url, await ctx.publicadas());
    if (dentro.length < 2) return { tipo: 'manual', motivo: 'Brain ve menos de dos cosas en esta categoría: no hay de qué escribir.' };
    const busqueda = txt(e.datos.busqueda, 200) || null;
    const conocido = [p.titulo, actual, ...dentro, ctx.conocido, ctx.nota].filter(Boolean).join(' · ');
    const falla = (t: string) => {
      const n = contarPalabras(t);
      const faltan = perdidos(actual, t);
      return n < MIN || n > Math.max(MAX, Math.round(contarPalabras(actual) * 1.3)) ? `tenía ${n} palabras` : faltan.length ? `perdía datos que ya estaban: ${faltan.join(', ')}` : pegaDe(t, conocido);
    };
    let pega = '';
    for (let intento = 0; intento < 3; intento++) {
      const ia = await escribirCategoria(ctx.q, { nombre: p.titulo, ruta: ruta(e.url), actual, dentro, busqueda }, [ctx.nota, pega && `La versión anterior no valía: ${pega}`].filter(Boolean).join('. ') || null);
      ctx.gasto(ia.usd);
      const v = (ia.valor ?? {}) as Record<string, unknown>;
      if (v.ya === true && actual) return { tipo: 'omitir', motivo: 'La descripción que tiene ya ayuda a elegir.', bien: true };
      const parrafos = parrafosDe(v.parrafos, 4);
      pega = falla(parrafos.join(' '));
      if (pega) continue;
      const piezas = parrafos.map((texto, i) => ({ id: `d${i + 1}`, que: `Párrafo ${i + 1} de la descripción de la categoría`, texto }));
      const rep = await repasar(ctx.q, 'categoria', `Escribir la descripción de esta categoría. Los títulos son una muestra de lo que hay dentro. ${ctx.nota ?? ''}`.trim(), comoPagina(p, [['descripción actual', actual], ...dentro.map((t): [string, string] => ['hay dentro', t])]), piezas);
      ctx.gasto(rep.usd);
      const t = trasRepaso(rep.valor, piezas, (_, s) => !pegaDe(s, conocido));
      const quedan = t.quedan.map((x) => x.texto);
      pega = falla(quedan.join(' '));
      if (pega) { pega = t.fuera[0] || pega; continue; }
      return {
        tipo: 'cambiar',
        peticiones: [{ objeto: p.objeto, ops: [{ op: 'termino.campos', hash: p.hash_campos, descripcion: enHtml(quedan) }] }],
        vista: [{ etiqueta: 'Descripción', antes: actual || null, despues: quedan.join('\n\n') }],
        dudoso: t.sinRepasar ? SIN_REPASAR : null,
        espera: { textos: quedan }
      };
    }
    return { tipo: 'manual', elige: true, motivo: `Brain no ha dado con una descripción que valga (${pega}). Escribe qué hay en la categoría y Brain lo intenta otra vez.` };
  },
  // Muchos temas (Divi, Elementor) no enseñan la descripción de una categoría.
  siNoSeVe: 'quitar',
  comprobar: (p, espera) => seVen(p.html, espera.textos as string[], 'El tema no enseña la descripción de las categorías.')
};
