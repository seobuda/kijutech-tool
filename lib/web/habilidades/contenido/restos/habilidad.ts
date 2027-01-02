import 'server-only';

import { extractMain } from '@/lib/core/crawl-extract';
import { limpiarTrozos, propiosConEtiqueta, restoDeIA, sinEtiquetaDeIA } from '@/lib/core/restos-ia';
import { abrirTextos, filas, mismoDominio, txt, web } from '@/lib/web/habilidades/comun';
import { admitidos, plantillas, ZONA } from '@/lib/web/habilidades/comun/plantillas';
import type { Ctx, Entrada, Plan, Peticion, Receta, Vista } from '@/lib/web/habilidades/tipos';
import type { Leido, Op } from '@/lib/web/runs/protocolo';
import { decodificar } from '@/lib/web/runs/rules';

/** Con tantas páginas a la vez, lo normal es que los enlaces estén en una plantilla. */
const MUCHAS = 5;
const NO_ABRE = 'Brain no ha podido abrir la página: mira si la web funciona y vuelve a pedirlo.';
const LIMPIA = 'Ya no queda nada de la conversación con la IA.';
const enlacesDe = (p: Leido, origen: string) => p.enlaces.flatMap((l) => { const url = sinEtiquetaDeIA(l.url); return url && mismoDominio(new URL(url, origen).toString(), origen) ? [{ l, url }] : []; }).slice(0, 50);
const cambioDe = ({ l, url }: ReturnType<typeof enlacesDe>[number], donde: string): { op: Op; vista: Vista } => ({
  op: { op: 'enlace.editar', ref: l.ref, hash: l.hash, url },
  vista: { etiqueta: `Enlace sin la etiqueta de la IA${donde}`, antes: l.url, despues: url, contexto: `Texto del enlace: «${l.texto.trim() || 'sin texto'}»` }
});

async function enPlantillas(ctx: Ctx, e: Entrada): Promise<Plan> {
  const html = await ctx.publica(e.url);
  if (!html) return { tipo: 'manual', motivo: NO_ABRE };
  const antes = propiosConEtiqueta(html, e.url).length;
  const peticiones: Peticion[] = [];
  const vista: Vista[] = [];
  for (const p of (antes && (await plantillas(ctx, ['cabecera', 'cuerpo', 'pie', 'lateral', 'otra']))) || []) {
    const cs = enlacesDe(p, ctx.origen).map((x) => cambioDe(x, ` en ${ZONA[p.zona]}`));
    const ops = await admitidos(ctx, p.objeto, cs.map((c) => c.op));
    if (!ops.length) continue;
    peticiones.push({ objeto: p.objeto, ops });
    vista.push(...cs.filter((c) => ops.includes(c.op)).map((c) => c.vista));
  }
  if (!peticiones.length) return { tipo: 'omitir', motivo: 'No están en ninguna plantilla: se miran página a página.' };
  return { tipo: 'cambiar', peticiones, vista, espera: { plantilla: true, enlaces: antes - 1, textos: [] } };
}

export const restos: Receta = {
  key: 'restos',
  area: 'contenido',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Quitar los restos de la IA',
  necesita: ['texto.sustituir', 'texto.borrar', 'enlace.editar'],
  antes: true,
  sigueViva: true,
  entradas: (i) => {
    const urls = [...new Set(filas(i.pages).map((p) => txt(p.url)).filter(web))];
    const suyas = urls.map((url) => ({ url, clave: url, etiqueta: 'Restos de la IA', datos: {} }));
    return urls.length >= MUCHAS ? [{ url: urls[0], clave: 'plantilla', etiqueta: 'Enlaces de las plantillas', datos: { plantilla: true } }, ...suyas] : suyas;
  },
  planificar: async (ctx, e) => {
    if (e.datos.plantilla) return enPlantillas(ctx, e);
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    if (a.html === null) return { tipo: 'manual', motivo: NO_ABRE };
    const [seVen, frase] = [propiosConEtiqueta(a.html, e.url).length, restoDeIA(extractMain(a.html).text)];
    const entera = p.segmentos.map((s) => s.texto).join(' ');
    const limpios = limpiarTrozos(p.segmentos.map((s) => s.texto));
    const ops: Op[] = [];
    const vista: Vista[] = [];
    const fuera: string[] = [];
    let aMano: string | null = null;
    const tocados = new Set<string>();
    p.segmentos.forEach((s, i) => {
      const x = limpios[i];
      if (!x) return;
      if (!s.editable) { aMano ??= s.texto; return; }
      if (x.borrar) {
        ops.push({ op: 'texto.borrar', ref: s.ref, hash: s.hash });
        vista.push({ etiqueta: 'Se quita el párrafo', antes: s.texto, despues: 'Nada: sobra entero' });
      } else {
        // Con formato dentro, cada frase se busca tal cual: si no aparece de una pieza, la quita una persona.
        const html = limpiarHtml(s.html, s.texto, x.fuera, entera);
        if (html === null) { aMano ??= x.fuera[0] ?? s.texto; return; }
        ops.push({ op: 'texto.sustituir', ref: s.ref, hash: s.hash, html });
        vista.push({ etiqueta: 'Se quita lo que sobra', antes: s.texto, despues: x.texto });
      }
      tocados.add(s.ref);
      fuera.push(...x.fuera);
    });
    const enlaces = enlacesDe(p, ctx.origen).filter(({ l }) => ![...tocados].some((r) => l.ref.startsWith(`${r}:`)));
    for (const x of enlaces) { const c = cambioDe(x, ''); ops.push(c.op); vista.push(c.vista); }
    const pendiente = aMano ? `Quítalo en WordPress, porque Brain rompería el formato: «${String(aMano).slice(0, 80)}».` : null;
    if (!ops.length) {
      if (pendiente) return { tipo: 'manual', motivo: pendiente };
      if (frase) return { tipo: 'manual', motivo: `Se lee «${frase.slice(0, 80)}». Brain no puede cambiar ese texto: búscalo en WordPress.` };
      if (!seVen) return { tipo: 'ya', motivo: LIMPIA };
      if (ctx.hermanas?.some((x) => x.plantilla === true)) return { tipo: 'omitir', motivo: 'Sus enlaces están en la plantilla: se arreglan una sola vez, para todas.' };
      return { tipo: 'manual', motivo: 'Los enlaces con la etiqueta de la IA los pone el menú, el pie o el tema. Cámbialos allí, en WordPress.' };
    }
    return { tipo: 'cambiar', peticiones: [{ objeto: p.objeto, ops }], vista, dudoso: pendiente, espera: { textos: fuera, enlaces: enlaces.length ? Math.max(0, seVen - enlaces.length) : null } };
  },
  comprobar: (p, espera, url) => {
    if (!p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    const visible = extractMain(p.html).text.replace(/\s+/g, ' ');
    const queda = (espera.textos as string[]).find((t) => visible.includes(t));
    if (queda) return `Todavía se lee «${queda.slice(0, 80)}».`;
    return typeof espera.enlaces === 'number' && propiosConEtiqueta(p.html, url).length > espera.enlaces ? 'Un enlace sigue con la etiqueta de la IA.' : null;
  }
};

/** El mismo trozo con sus etiquetas, sin esas frases. Null: alguna está partida por el formato. */
export function limpiarHtml(html: string, texto: string, fuera: string[], entera = texto): string | null {
  const llana = !/[<&]/.test(html);
  let out = llana ? texto : html;
  for (const f of fuera) {
    const i = out.indexOf(f);
    if (i < 0) return null;
    out = `${out.slice(0, i).trimEnd()} ${out.slice(i + f.length).trimStart()}`.trim();
  }
  const limpio = limpiarTrozos([decodificar(out.replace(/<[^>]*>/g, ''))], entera)[0];
  if (!limpio) return out;
  // Quedan citas o jerga: se cambian sin tocar las etiquetas.
  out = out.split(/(<[^>]*>)/).map((x) => { if (!x || x[0] === '<') return x; const y = limpiarTrozos([x.trim()], entera)[0]; return y && !y.fuera.length ? x.replace(x.trim(), () => y.texto) : x; }).join('');
  return limpiarTrozos([decodificar(out.replace(/<[^>]*>/g, ''))], entera)[0] ? null : out;
}
