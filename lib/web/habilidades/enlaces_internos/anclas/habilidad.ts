import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrirTextos, anclaVacia, direccion, filas, listaWeb, norm, ruta, SIN_REPASAR, textoDe, trasRepaso, txt, web } from '@/lib/web/habilidades/comun';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { proponerAnclas, repasar } from '@/lib/web/runs/ia';
import { resolver, type Segmento } from '@/lib/web/runs/protocolo';
import { contarPalabras, datosInventados, decodificar, escapar, mismaUrl, palabrasClave, promesasNuevas, raiz } from '@/lib/web/runs/rules';

type Enlace = { id: string; seg: Segmento; to: string; viejo: string; /** Dónde está su texto dentro del código del párrafo. */ de: number; a: number };
const MAX = 20;
const plana = (html: string) => decodificar(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
/** Los enlaces de un párrafo hacia esas páginas cuyo texto no dice nada. Los que llevan dentro una imagen o un formato no se tocan. */
function enPagina(segmentos: Segmento[], base: string, to: string[]): Enlace[] {
  const out: Enlace[] = [];
  for (const seg of segmentos) {
    if (!seg.editable) continue;
    for (const m of seg.html.matchAll(/(<a\b[^>]*>)([^<]*)<\/a>/gi)) {
      const h = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[1]);
      const url = direccion(decodificar(h?.[1] ?? h?.[2] ?? ''), base);
      const viejo = plana(m[2]);
      const hacia = url && viejo && anclaVacia(viejo) ? to.find((t) => mismaUrl(url, t)) : null;
      if (hacia) out.push({ id: `e${out.length + 1}`, seg, to: hacia, viejo, de: m.index + m[1].length, a: m.index + m[1].length + m[2].length });
    }
  }
  return out.slice(0, MAX);
}
const con = (e: Enlace, texto: string) => `${e.seg.html.slice(0, e.de)}${texto}${e.seg.html.slice(e.a)}`;
/** La frase en la que está, para leerla sin el resto del párrafo. */
function frase(e: Enlace, texto: string): string {
  const t = plana(con(e, `\u0001${escapar(texto)}\u0002`));
  const i = t.indexOf('\u0001');
  const de = Math.max(0, ...['. ', '? ', '! '].map((s) => t.lastIndexOf(s, i) + 1));
  const fin = /[.?!](\s|$)/.exec(t.slice(t.indexOf('\u0002')));
  return t.slice(de, fin ? t.indexOf('\u0002') + fin.index + 1 : undefined).trim();
}
const limpia = (s: string) => s.replace(/[\u0001\u0002]/g, '');
const vacios = (html: string, url: string, to: string[]) => extractPage(html, url).links.filter((l) => l.anchor && anclaVacia(l.anchor) && to.some((t) => mismaUrl(l.url, t))).length;
const raices = (s: string) => palabrasClave(s).map(raiz);

export const anclas: Receta = {
  key: 'anclas',
  area: 'enlaces_internos',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'medio',
  accion: 'Decir adónde lleva cada enlace',
  necesita: ['texto.sustituir'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).map((p) => ({ url: txt(p.url), to: listaWeb(p.to) })).filter((p) => web(p.url) && p.to.length).map((p) => ({ url: p.url, clave: p.url, etiqueta: 'Enlaces que no dicen adónde llevan', datos: { to: p.to } })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    if (a.html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver sus enlaces.' };
    const to = e.datos.to as string[];
    const vistos = vacios(a.html, e.url, to);
    if (!vistos) return { tipo: 'ya', motivo: 'Los enlaces ya dicen adónde llevan.' };
    const suyos = enPagina(p.segmentos, p.url, to);
    if (!suyos.length) return { tipo: 'manual', motivo: 'Son botones o enlaces que pone el tema: cámbialos en WordPress.' };
    const usados = [...new Set(suyos.map((x) => x.to))];
    const rs = await resolver(ctx.http, ctx.sitio, usados);
    const titulo = new Map(usados.map((u, i) => [u, rs[i]?.titulo || ruta(u)]));
    const ia = await proponerAnclas(ctx.q, p, suyos.map((x) => ({ id: x.id, frase: frase(x, x.viejo).replace('\u0001', '[[').replace('\u0002', ']]'), destino: { titulo: titulo.get(x.to)!, url: x.to } })), ctx.nota);
    ctx.gasto(ia.usd);
    const conocido = `${textoDe(p)} ${[...titulo.values()].join(' ')} ${ctx.conocido} ${ctx.nota ?? ''}`;
    // El mismo texto no puede llevar a dos páginas: tampoco uno que ya esté en la página.
    const lleva = new Map(p.enlaces.map((l) => [norm(l.texto), direccion(l.url, p.url) ?? '']));
    const buenos = suyos.flatMap((x) => {
      const t = ia.valor?.get(x.id) ?? '';
      const n = contarPalabras(t);
      const otra = lleva.get(norm(t));
      const afin = new Set(raices(`${titulo.get(x.to)} ${ruta(x.to).replace(/[-/]/g, ' ')}`));
      if (n < 2 || n > 8 || t.length > 80 || /[<>[\]{}]/.test(t) || anclaVacia(t) || (otra && !mismaUrl(otra, x.to)) || !raices(t).some((w) => afin.has(w)) || datosInventados(t, conocido).length || promesasNuevas(t, conocido).length) return [];
      lleva.set(norm(t), x.to);
      return [{ x, id: x.id, nuevo: t, que: `Frase en la que solo cambia el texto del enlace: antes «${x.viejo}», ahora «${t}». Lleva a «${titulo.get(x.to)}»`, antes: limpia(frase(x, x.viejo)), texto: limpia(frase(x, t)) }];
    });
    const NO = { tipo: 'manual' as const, motivo: 'Brain no ha encontrado un texto que encaje en la frase: reescríbela en WordPress.' };
    if (!buenos.length) return NO;
    const rep = await repasar(ctx.q, 'anclas', `Que cada enlace diga adónde lleva sin tocar el resto de la frase. ${ctx.nota ?? ''}`.trim(), p, buenos.map(({ id, que, antes, texto }) => ({ id, que, antes, texto })));
    ctx.gasto(rep.usd);
    // Corregir la frase movería lo que no se ha pedido: vale entera o no se pone.
    const t = trasRepaso(rep.valor, buenos, () => false);
    if (!t.quedan.length) return NO;
    // Un párrafo con varios enlaces se cambia de una vez, de atrás adelante para no mover los demás.
    const porRef = new Map<string, { seg: Segmento; html: string }>();
    for (const { x, nuevo } of [...t.quedan].sort((m, n) => n.x.de - m.x.de)) {
      const s = porRef.get(x.seg.ref) ?? { seg: x.seg, html: x.seg.html };
      porRef.set(x.seg.ref, { ...s, html: `${s.html.slice(0, x.de)}${escapar(nuevo)}${s.html.slice(x.a)}` });
    }
    const quedan = Math.max(0, vistos - t.quedan.length);
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: [...porRef.values()].map(({ seg, html }) => ({ op: 'texto.sustituir', ref: seg.ref, hash: seg.hash, html })) }],
      vista: t.quedan.map((q) => ({ etiqueta: 'Texto del enlace', antes: q.x.viejo, despues: q.nuevo, contexto: q.texto })),
      dudoso: t.sinRepasar ? SIN_REPASAR : quedan ? `${quedan === 1 ? 'Queda un enlace' : `Quedan ${quedan} enlaces`} sin un texto claro: cámbialo en WordPress.` : null,
      espera: { enlaces: t.quedan.map((q) => ({ to: q.x.to, texto: q.nuevo })) }
    };
  },
  comprobar: (p, espera, url) => {
    if (!p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    const links = extractPage(p.html, url).links;
    return (espera.enlaces as { to: string; texto: string }[]).every((e) => links.some((l) => mismaUrl(l.url, e.to) && norm(l.anchor) === norm(e.texto))) ? null : 'El texto nuevo del enlace no se ve en la página.';
  }
};
