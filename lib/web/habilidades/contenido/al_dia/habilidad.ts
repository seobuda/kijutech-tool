import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { aniosPasados, tituloPasado } from '@/lib/core/fechado';
import { abrirTextos, filas, norm, ruta, SIN_REPASAR, trasRepaso, txt, web } from '@/lib/web/habilidades/comun';
import { desmarcar, MARCA, marcar, sinMarcas } from '@/lib/web/habilidades/comun/marcas';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { quitarAnio, repasar } from '@/lib/web/runs/ia';
import type { Op, Segmento } from '@/lib/web/runs/protocolo';
import { promesasNuevas } from '@/lib/web/runs/rules';

type Pieza = { id: string; que: string; viejo: string; etiquetas: string[]; seg?: Segmento };
/** Lo que el plugin de SEO cambia al pintar: «%%sep%% %%sitename%%» (Yoast), «%sep%» (Rank Math). La IA solo ve marcas. */
const VARIABLE = /%%?[a-z_]+(?:\([^)%]*\))?%%?/gi;
const sinVariables = (t: string) => { const etiquetas: string[] = []; return { texto: t.replace(VARIABLE, (v) => `⟦${etiquetas.push(v)}⟧`), etiquetas }; };
const conVariables = (t: string, etiquetas: string[]) => t.replace(MARCA, (m) => etiquetas[Number(m.slice(1, -1)) - 1] ?? '');
/** Sin espacios: «<b>clara</b>, que» se pinta con la coma pegada, se lea como se lea. */
const junto = (s: string) => norm(s).replace(/\s+/g, '');
const cifras = (s: string) => (sinMarcas(s).match(/\d[\d.,]*/g) ?? []).map((x) => x.replace(/[.,]+$/, ''));
const AHORA = /\b(este año|aquest any|actualizad[oa]s?|actualitzad[ae]s?|recién|novísim[oa]s?)\b/i;
/** Null: vale. Si no, qué falla. */
export function pegaDe(viejo: string, nuevo: string, /** Los años del título: los únicos que pueden irse. */ anios: ReadonlySet<string>): string | null {
  if (!sinMarcas(nuevo)) return 'faltaba un texto';
  if (/[<>{}]/.test(nuevo)) return 'llevaba código';
  if ((nuevo.match(MARCA) ?? []).join() !== (viejo.match(MARCA) ?? []).join()) return 'se perdía un enlace o una negrita';
  if (nuevo === viejo) return null;
  const quedan = cifras(nuevo);
  const tenia = cifras(viejo);
  if (quedan.some((c) => !tenia.includes(c))) return 'ponía un año o un número que no estaba';
  if (tenia.some((c) => !anios.has(c) && !quedan.includes(c))) return 'se perdía un número';
  if (AHORA.test(nuevo) && !AHORA.test(viejo)) return 'decía que está actualizado';
  const [a, b] = [sinMarcas(viejo).length, sinMarcas(nuevo).length];
  if (b < a * 0.4 || b > a * 1.3 + 10) return 'cambiaba demasiado el texto';
  const [promesa] = promesasNuevas(sinMarcas(nuevo), sinMarcas(viejo));
  return promesa ? `añadía «${promesa}»` : null;
}
const MAX = 30;
const YA = 'El título ya no lleva un año pasado.';

export const al_dia: Receta = {
  key: 'al_dia',
  area: 'contenido',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'medio',
  accion: 'Quitar del artículo un año ya pasado',
  necesita: ['texto.sustituir', 'meta', 'contenido.campos'],
  antes: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Artículo con un año pasado', datos: {} })),
  planificar: async (ctx, e) => {
    const hoy = new Date();
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const { pagina: p, html } = a;
    if (html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página: mira si la web funciona y vuelve a pedirlo.' };
    const g = p.meta.guardado ?? p.meta;
    const h1 = p.segmentos.filter((s) => s.tipo === 'h1');
    if (![p.titulo, g.titulo ?? '', ...h1.map((s) => s.texto)].some((t) => tituloPasado(t, hoy))) return { tipo: 'ya', motivo: YA };
    if (!p.campos_hash) return { tipo: 'manual', motivo: 'El plugin de Brain de esta web es antiguo. Actualízalo en WordPress y vuelve a pedirlo.' };
    const anios = new Set([p.titulo, g.titulo ?? '', ...h1.map((s) => s.texto)].flatMap((t) => (tituloPasado(t, hoy) ? aniosPasados(t, hoy) : [])));
    const con = (t: string | null | undefined) => Boolean(t && aniosPasados(t, hoy).some((x) => anios.has(x)));
    const suelta = (id: string, que: string, t: string | null | undefined): Pieza[] => { if (!con(t)) return []; const v = sinVariables(t!.replace(/\s+/g, ' ').trim()); return [{ id, que, viejo: v.texto, etiquetas: v.etiquetas }]; };
    const fechados = p.segmentos.filter((s) => con(s.texto));
    const abiertos = fechados.filter((s) => s.editable);
    const piezas: Pieza[] = [
      ...suelta('titulo', 'Título', p.titulo), ...suelta('gt', 'Título en Google', g.titulo), ...suelta('gd', 'Descripción en Google', g.descripcion),
      ...abiertos.slice(0, MAX).map((seg, i): Pieza => { const m = marcar(seg.html); return { id: `t${i + 1}`, que: /^h\d$/.test(seg.tipo) ? 'Encabezado' : 'Texto', viejo: m.texto, etiquetas: m.etiquetas, seg }; })
    ];
    const listas = new Map<string, string>();
    const pegas = new Map<string, string>();
    let sinRepasar = false;
    for (let intento = 0; intento < 2 && listas.size < piezas.length; intento++) {
      const quedan = piezas.filter((x) => !listas.has(x.id));
      const ia = await quitarAnio(ctx.q, p, quedan.map((x) => ({ id: x.id, que: x.que, texto: x.viejo })), [ctx.nota, ...quedan.flatMap((x) => (pegas.has(x.id) ? [`En ${x.id}, la versión anterior ${pegas.get(x.id)}`] : []))].filter(Boolean).join('. ') || null);
      ctx.gasto(ia.usd);
      const dicho = new Map(filas((ia.valor as Record<string, unknown> | null)?.textos).map((x) => [txt(x.id, 20), txt(x.texto, 10_000).replace(/\s+/g, ' ')]));
      // El título tiene que cambiar; una frase que cuenta algo de ese año puede quedarse igual.
      const mal = (x: Pieza, t: string) => pegaDe(x.viejo, t, anios) ?? (!x.seg && con(t) ? 'seguía llevando el año' : null);
      const buenas = quedan.flatMap((x) => { const t = dicho.get(x.id) ?? ''; const f = mal(x, t); if (f) pegas.set(x.id, f); return f ? [] : [{ x, id: x.id, que: x.que, antes: x.viejo, texto: t }]; });
      const nuevas = buenas.filter((b) => b.texto !== b.x.viejo);
      for (const b of buenas) if (b.texto === b.x.viejo) listas.set(b.id, b.texto);
      if (!nuevas.length) continue;
      const rep = await repasar(ctx.q, 'al_dia', `Quitar de estos textos un año que ya pasó, sin poner otro y sin decir nada que el "antes" no diga. Es un fallo que la frase no se lea natural o cambie de sentido.`, p, nuevas.map(({ id, que, antes, texto }) => ({ id, que, antes, texto })));
      ctx.gasto(rep.usd);
      const t = trasRepaso(rep.valor, nuevas, (b, s) => !mal(b.x, s));
      sinRepasar ||= t.sinRepasar;
      for (const b of nuevas) if (!t.quedan.some((q) => q.id === b.id)) pegas.set(b.id, 'no pasó la segunda revisión');
      for (const b of t.quedan) listas.set(b.id, b.texto);
    }
    const sale = piezas.filter((x) => listas.has(x.id) && listas.get(x.id) !== x.viejo);
    const falla = piezas.find((x) => !listas.has(x.id));
    // El título sin lo demás, o al revés, dejaría la página diciendo dos cosas.
    if (falla) return { tipo: 'manual', elige: true, motivo: `Brain no ha sabido quitar el año de «${sinMarcas(falla.viejo).slice(0, 60)}». Motivo: ${pegas.get(falla.id) ?? 'faltaba un texto'}. Escribe cómo lo dirías y lo intenta otra vez.` };
    if (!sale.length) return { tipo: 'manual', motivo: 'El año cuenta algo que pasó entonces. Decide si el artículo se reescribe o se queda así.' };
    const titulo = listas.get('titulo') ?? p.titulo;
    const gemela = (await ctx.publicadas()).find((c) => c.objeto.id !== p.objeto.id && norm(c.titulo) === norm(titulo));
    if (gemela) return { tipo: 'manual', motivo: `Sin el año se llamaría igual que ${ruta(gemela.url)}. Si tratan de lo mismo, júntalas.` };
    const entera = (id: string) => conVariables(listas.get(id)!, piezas.find((x) => x.id === id)!.etiquetas);
    const meta = { ...(listas.has('gt') ? { titulo: entera('gt') } : {}), ...(listas.has('gd') ? { descripcion: entera('gd') } : {}) };
    const ops: Op[] = [
      ...(Object.keys(meta).length ? [{ op: 'meta', hash: p.meta.hash, ...meta }] : []),
      ...sale.flatMap((x): Op[] => (x.seg ? [{ op: 'texto.sustituir', ref: x.seg.ref, hash: x.seg.hash, html: desmarcar(listas.get(x.id)!, x.etiquetas) }] : [])),
      ...(listas.has('titulo') ? [{ op: 'contenido.campos', hash: p.campos_hash, titulo }] : [])
    ];
    const cerrado = fechados.find((s) => !s.editable);
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops }],
      vista: sale.map((x) => ({ etiqueta: x.que, antes: sinMarcas(x.viejo), despues: sinMarcas(listas.get(x.id)!) })),
      dudoso: sinRepasar ? SIN_REPASAR : cerrado ? `Brain no puede cambiar «${cerrado.texto.trim().slice(0, 80)}», que también lleva el año. Quítalo en WordPress.` : abiertos.length > MAX ? `${abiertos.length - MAX === 1 ? 'Queda un texto' : `Quedan ${abiertos.length - MAX} textos`} con el año. Quítalo en WordPress.` : /\b(precios?|cu[aá]nto cuesta|preus?)\b/i.test(titulo) ? 'Habla de precios: mira que las cifras sigan valiendo.' : null,
      espera: { titulo: listas.has('titulo') ? titulo : null, google: listas.has('gt') ? listas.get('gt')!.split(MARCA).map((x) => x.trim()).filter((x) => x.length > 2) : null, textos: sale.filter((x) => x.seg).map((x) => sinMarcas(listas.get(x.id)!).slice(0, 80)) }
    };
  },
  comprobar: (p, espera) => {
    if (!p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    const page = extractPage(p.html, p.finalUrl);
    const visible = junto(p.html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ''));
    if (Array.isArray(espera.google) ? !espera.google.every((x) => junto(page.title ?? '').includes(junto(String(x)))) : espera.titulo && !visible.includes(junto(String(espera.titulo)))) return 'El título nuevo no se ve en la página. Vacía la caché en WordPress.';
    const faltan = (espera.textos as string[]).filter((t) => !visible.includes(junto(t)));
    return faltan.length ? `${faltan.length === 1 ? 'Un texto nuevo no se ve' : `${faltan.length} textos nuevos no se ven`} en la página.` : null;
  }
};
