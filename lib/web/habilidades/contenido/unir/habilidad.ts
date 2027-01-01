import 'server-only';

import { abrir, abrirTextos, comoEnlace, esc, filas, filasTexto, norm, ruta, SIN_REPASAR, textoDe, trasRepaso, txt, web } from '@/lib/web/habilidades/comun';
import { repetido } from '@/lib/web/habilidades/comun/pagina-nueva';
import { deLaWeb } from '@/lib/web/habilidades/ia';
import type { Ctx, Receta, Vista } from '@/lib/web/habilidades/tipos';
import { elegirQuePasar, repasar } from '@/lib/web/runs/ia';
import type { Leido, Segmento } from '@/lib/web/runs/protocolo';
import { forma, mismaUrl, rota, soloVisibles } from '@/lib/web/runs/rules';

export type Datos = { url: string; clics: number; impresiones: number; posicion: number | null; enlaces: number };
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
const datosDe = (x: Record<string, unknown>): Datos => ({ url: txt(x.url), clics: num(x.clics), impresiones: num(x.impresiones), posicion: num(x.posicion) || null, enlaces: num(x.enlaces) });
/**
 * Cuál se queda, si está claro: la portada siempre; si no, la que tiene bastantes más clics (o muchas más apariciones, si
 * ninguna tiene clics) sin que la otra tenga más enlaces.
 */
export function elegirQueSeQueda(a: Datos, b: Datos): Datos | null {
  for (const x of [a, b]) if (ruta(x.url) === '/') return x;
  const [m, o] = a.clics > b.clics || (a.clics === b.clics && a.impresiones >= b.impresiones) ? [a, b] : [b, a];
  const gana = m.clics - o.clics >= 5 ? m.clics >= o.clics * 1.5 : m.clics + o.clics < 10 && m.clics >= o.clics && m.impresiones >= 100 && m.impresiones >= o.impresiones * 3;
  return gana && m.enlaces >= o.enlaces ? m : null;
}
/** Lo que ha contestado una persona: la página que nombra se queda, salvo que diga que se quite. */
export function laQueDice(nota: string | null, a: string, b: string): string | null {
  const t = (nota ?? '').replace(/https?:\/\/[^/\s]+/g, ' ');
  const dice = (u: string): 'si' | 'no' | null => {
    const camino = ruta(u).replace(/\/+$/, '');
    if (!camino) return null;
    const m = new RegExp(`(?<![\\w-])${camino.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-]|/\\w)`, 'i').exec(t);
    return !m ? null : /(quita|retira|borra|elimina|redirig|fuera)[^/]{0,25}$/i.test(t.slice(0, m.index)) ? 'no' : 'si';
  };
  const [x, y] = [dice(a), dice(b)];
  if (x === y) return null;
  return x === 'si' || y === 'no' ? a : b;
}
const cuenta = (n: number, uno: string, varios: string) => `${n.toLocaleString('es-ES')} ${n === 1 ? uno : varios}`;
const enDatos = (d: Datos) => `${ruta(d.url)}: ${[cuenta(d.clics, 'clic', 'clics'), d.impresiones ? cuenta(d.impresiones, 'vez vista', 'veces vista') : '', d.posicion ? `puesto ${Math.round(d.posicion)}` : '', cuenta(d.enlaces, 'enlace', 'enlaces')].filter(Boolean).join(', ')}`;

type Trozo = { id: string; detras: Segmento; segs: Segmento[]; motivo: string; texto: string };
/** Solo textos que existen, que la otra no dice ya y que se copian tal cual. */
export function trozosBuenos(crudo: unknown, queda: Leido, seVa: Leido): Trozo[] {
  const suyos = new Map(seVa.segmentos.map((s) => [s.ref, s]));
  const alli = new Map(queda.segmentos.filter((s) => s.editable).map((s) => [s.ref, s]));
  const ya = textoDe(queda);
  const usados = new Set<string>();
  return filas((crudo as { pasar?: unknown } | null)?.pasar).slice(0, 5).flatMap((p): Trozo[] => {
    const detras = alli.get(String(p.detras));
    if (!detras || usados.has(detras.ref)) return [];
    const segs = (Array.isArray(p.refs) ? p.refs : []).slice(0, 8).flatMap((r) => { const s = suyos.get(String(r)); return s && !usados.has(`va:${s.ref}`) && /^(p|h2|h3|li)$/.test(s.tipo) && s.texto.trim() && !norm(ya).includes(norm(s.texto)) && repetido(s.texto, ya) < 0.6 ? [s] : []; });
    if (!segs.some((s) => s.tipo === 'p' || s.tipo === 'li')) return [];
    usados.add(detras.ref);
    segs.forEach((s) => usados.add(`va:${s.ref}`));
    return [{ id: detras.ref, detras, segs, motivo: txt(p.motivo, 160), texto: segs.map((s) => (s.tipo === 'li' ? `• ${s.texto.trim()}` : s.texto.trim())).join('\n') }];
  });
}
const bloquesDe = (segs: Segmento[]) => segs.reduce<{ tipo: string; html?: string; items?: string[] }[]>((out, s) => {
  const html = esc(s.texto.replace(/\s+/g, ' ').trim());
  const ultimo = out.at(-1);
  if (s.tipo !== 'li') out.push({ tipo: s.tipo, html });
  else if (ultimo?.items) ultimo.items.push(html);
  else out.push({ tipo: 'ul', items: [html] });
  return out;
}, []);

/** Retirar una y mandar a la gente a otra que no se abre la dejaría sin ninguna. */
async function noAbre(ctx: Ctx, url: string): Promise<string | null> {
  const v = await ctx.estado(url);
  return v.status === 200 && mismaUrl(v.finalUrl, url) ? null : `La página que se queda (${ruta(url)}) no se abre bien: no se ha tocado nada.`;
}

export const unir: Receta = {
  key: 'unir',
  area: 'contenido',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'alto',
  accion: 'Unir las páginas',
  necesita: ['texto.insertar', 'redireccion.crear', 'contenido.estado'],
  antes: true, aspecto: true,
  sigueViva: false,
  entradas: (i) => filas(i.grupos).flatMap((g) => {
    const ps = filas(g.paginas).map(datosDe).filter((p, n, todas) => web(p.url) && todas.findIndex((x) => mismaUrl(x.url, p.url)) === n);
    if (ps.length < 2) return [];
    const mejor = ps.reduce((a, b) => elegirQueSeQueda(a, b) ?? (b.clics > a.clics || (b.clics === a.clics && b.enlaces > a.enlaces) ? b : a));
    return ps.filter((p) => p !== mejor).map((p) => ({ url: p.url, clave: `${p.url}>${mejor.url}`, etiqueta: `Unir con ${ruta(mejor.url)}`, datos: { esta: p, otra: mejor, busqueda: txt(g.busqueda, 200) || null } }));
  }),
  planificar: async (ctx, e) => {
    const [esta, otra] = [datosDe(e.datos.esta as Record<string, unknown>), datosDe(e.datos.otra as Record<string, unknown>)];
    const dicha = laQueDice(ctx.nota, esta.url, otra.url);
    const clara = elegirQueSeQueda(esta, otra);
    const queda = dicha ? (dicha === esta.url ? esta : otra) : clara;
    if (!queda) return { tipo: 'manual', elige: true, motivo: `No está claro cuál se queda. ${enDatos(otra)}. ${enDatos(esta)}. Di cuál.` };
    const va = queda === esta ? otra : esta;
    if (ruta(va.url) === '/') return { tipo: 'omitir', motivo: 'La portada no se retira.' };
    const pega = await noAbre(ctx, queda.url);
    if (pega) return { tipo: 'manual', motivo: pega };
    const a = await abrirTextos(ctx, queda.url);
    if ('plan' in a) return a.plan;
    const b = await abrir(ctx, va.url);
    if ('plan' in b) return b.plan;
    const htmlVa = await ctx.publica(va.url);
    const seVa = { ...b.pagina, segmentos: soloVisibles(b.pagina.segmentos, htmlVa) };
    let trozos: Trozo[] = [];
    let choques: string[] = [];
    let sinRepasar = false;
    if (seVa.segmentos.some((s) => s.texto.trim())) {
      const ia = await elegirQuePasar(ctx.q, a.pagina, seVa, e.datos.busqueda as string | null, ctx.nota);
      ctx.gasto(ia.usd);
      if (!ia.valor) return { tipo: 'manual', motivo: 'Brain no ha sabido comparar las dos páginas.' };
      const distintas = txt((ia.valor as { distintas?: unknown }).distintas, 160).replace(/[.\s]+$/, '');
      if (distintas) return { tipo: 'manual', motivo: `Mejor diferenciarlas que unirlas: ${distintas}.` };
      choques = filasTexto((ia.valor as { choques?: unknown }).choques);
      trozos = trozosBuenos(ia.valor, a.pagina, seVa);
      if (trozos.length) {
        const rep = await repasar(ctx.q, 'unir', `Pasar a esta página, tal como están, textos de otra que se retira. Descarta lo que contradiga o repita la página.\n${deLaWeb(`Se retira: ${b.pagina.titulo} (${ruta(va.url)})`)}\n${ctx.nota ?? ''}`.trim(), a.pagina, trozos.map((t) => ({ id: t.id, que: `Texto que entra detrás de: ${t.detras.texto.slice(0, 200)}`, texto: t.texto })));
        ctx.gasto(rep.usd);
        // Se copian tal cual: si habría que corregirlos, no se pasan.
        const r = trasRepaso(rep.valor, trozos, () => false);
        trozos = r.quedan;
        sinRepasar = r.sinRepasar;
      }
    }
    const formulario = (forma(htmlVa)?.formularios ?? 0) > (forma(a.html)?.formularios ?? 0);
    const vista: Vista[] = [
      { etiqueta: 'Se queda', antes: null, despues: enDatos(queda) },
      { etiqueta: 'Se retira y lleva a la otra', antes: ruta(va.url), despues: ruta(queda.url), contexto: `${enDatos(va)}. Pasa a borrador, no se borra.` },
      ...trozos.map((t) => ({ etiqueta: t.motivo || 'Texto que se pasa', antes: null, despues: t.texto })),
      ...(trozos.length ? [] : [{ etiqueta: 'Textos', antes: null, despues: 'No se pasa ninguno: la que se queda ya lo dice.' }])
    ];
    return {
      tipo: 'cambiar',
      // Primero los textos y la redirección: así nada se queda sin sitio ni la dirección sin respuesta.
      peticiones: [
        ...(trozos.length ? [{ objeto: a.pagina.objeto, ops: trozos.map((t) => ({ op: 'texto.insertar', ref: t.detras.ref, hash: t.detras.hash, posicion: 'despues', bloques: bloquesDe(t.segs) })) }] : []),
        { objeto: null, ops: [{ op: 'redireccion.crear', desde: new URL(va.url).pathname, hasta: comoEnlace(ctx, queda.url), codigo: 301 }] },
        { objeto: seVa.objeto, ops: [{ op: 'contenido.estado', hash_estado: 'publish', estado: 'draft' }] }
      ],
      vista,
      dudoso: sinRepasar ? SIN_REPASAR : choques.length ? `No coinciden: ${choques.join(', ')}.` : formulario ? 'La que se retira tiene un formulario que la otra no tiene.' : queda === esta ? `Abre ${ruta(va.url)} y mira que lleva a la otra: Brain solo comprueba la que se queda.` : null,
      espera: { queda: queda.url, textos: trozos.map((t) => t.segs.find((s) => s.tipo !== 'h2' && s.tipo !== 'h3')!.texto.trim().slice(0, 80)) }
    };
  },
  sigueTocando: async (ctx, _url, espera) => {
    const pega = await noAbre(ctx, String(espera.queda));
    return pega ? { hecho: false, motivo: pega } : null;
  },
  comprobar: (p, espera) => {
    if (p.status >= 400 || !p.status || !mismaUrl(p.finalUrl, String(espera.queda))) return 'La dirección antigua todavía no lleva a la que se queda.';
    const mal = rota(p.status, p.html, null, 0);
    if (mal) return mal;
    const visible = norm((p.html ?? '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '));
    return (espera.textos as string[]).some((t) => !visible.includes(norm(t))) ? 'Los textos que se han pasado no se ven en la página.' : null;
  }
};
