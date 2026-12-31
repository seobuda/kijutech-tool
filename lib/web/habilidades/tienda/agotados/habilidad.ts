import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrir, comoEnlace, esc, filas, norm, pedidaEn, ruta, txt, web } from '@/lib/web/habilidades/comun';
import { conMas, seVen, sinHtml } from '@/lib/web/habilidades/comun/tienda';
import { enlacesVistos, seLee } from '@/lib/web/habilidades/comun/vista';
import { categorias, existencias } from '@/lib/web/habilidades/tienda/agotados/estado';
import type { Ctx, Plan, Receta } from '@/lib/web/habilidades/tipos';
import { resolver } from '@/lib/web/runs/protocolo';
import { decodificar, mismaUrl, palabrasClave, raiz } from '@/lib/web/runs/rules';

type Destino = { url: string; titulo: string };
/** `frase` abre el aviso: por ella se reconoce después para quitarlo. */
const AVISOS: Record<string, { frase: string; mira: string; todo: string; y: string }> = {
  es: { frase: 'Este producto está agotado.', mira: 'Puedes mirar', todo: 'todo lo que hay en', y: 'y' },
  ca: { frase: 'Aquest producte està esgotat.', mira: 'Pots mirar', todo: 'tot el que hi ha a', y: 'i' },
  en: { frase: 'This product is sold out.', mira: 'You can look at', todo: 'everything in', y: 'and' }
};
const PUESTO = new RegExp(`\\s*<p>(?:${Object.values(AVISOS).map((a) => a.frase.replace('.', '\\.')).join('|')})[\\s\\S]*?</p>`, 'g');
const MAX = 3;
/** Cada una se abre para ver si se puede comprar. */
const MIRA = 8;
const raices = (s: string) => new Set(palabrasClave(s).map(raiz));

async function comprable(ctx: Ctx, url: string): Promise<boolean> {
  const html = await ctx.publica(url);
  return html !== null && existencias(html, url) === 'hay';
}
/** Lo que se puede comprar en su categoría: los de nombre parecido, y la categoría entera. */
async function alternativas(ctx: Ctx, html: string, url: string, titulo: string): Promise<{ productos: Destino[]; categoria: Destino } | null> {
  const cats = categorias(html, url);
  const tema = raices(titulo);
  const publicadas = await ctx.publicadas();
  for (const r of cats.length ? await resolver(ctx.http, ctx.sitio, cats) : []) {
    if (r.objeto?.tipo !== 'termino' || !r.titulo) continue;
    const dentro = await ctx.publica(r.url);
    if (!dentro) continue;
    const enlaces = extractPage(dentro.replace(/<(header|nav|footer|aside)\b[\s\S]*?<\/\1>/gi, ' '), r.url).links;
    const suyos = publicadas.filter((p) => !['page', 'post'].includes(p.objeto.subtipo ?? '') && !mismaUrl(p.url, url) && enlaces.some((l) => mismaUrl(l.url, p.url)))
      .map((p) => ({ url: p.url, titulo: decodificar(p.titulo).trim(), puntos: [...raices(decodificar(p.titulo))].filter((x) => tema.has(x)).length })).filter((p) => p.titulo).sort((a, b) => b.puntos - a.puntos).slice(0, MIRA);
    const productos: Destino[] = [];
    let alguno = false;
    for (const s of suyos) {
      if (productos.length === MAX || (alguno && !s.puntos)) break;
      if (!(await comprable(ctx, s.url))) continue;
      alguno = true;
      if (s.puntos) productos.push({ url: s.url, titulo: s.titulo });
    }
    if (alguno) return { productos, categoria: { url: r.url, titulo: decodificar(r.titulo).trim() } };
  }
  return null;
}

export const agotados: Receta = {
  key: 'agotados',
  area: 'tienda',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Proponer otros productos en los agotados',
  necesita: ['producto.campos'],
  antes: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Producto agotado', datos: {} })),
  planificar: async (ctx, e) => {
    const manual = (motivo: string, elige = false): Plan => ({ tipo: 'manual', motivo, ...(elige ? { elige } : {}) });
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const x = p.extras?.producto;
    if (!x) return { tipo: 'omitir', motivo: 'No es un producto de la tienda.' };
    const html = await ctx.publica(e.url);
    if (!html) return manual('Brain no ha podido abrir el producto.');
    const estado = existencias(html, e.url);
    if (!estado) return manual('En la página no se ve claro si hay existencias: míralo en WordPress.');
    const vieja = x.descripcion_corta;
    const base = vieja.replace(PUESTO, '');
    const puesto = base !== vieja;
    if (estado === 'hay' && !puesto) return { tipo: 'omitir', motivo: 'El producto se puede comprar: no hace falta ningún aviso.' };
    // Lo demás se guarda igual que estaba, y el plugin quita las clases y los estilos.
    if (conMas(base) || /<\w+\s[^>]*=/.test(base)) return manual('La descripción corta lleva imágenes, enlaces o formato propio que se perderían: cámbiala en WordPress.');
    const pon = (nueva: string, espera: Record<string, unknown>, dudoso: string | null = null): Plan => ({
      tipo: 'cambiar', peticiones: [{ objeto: p.objeto, ops: [{ op: 'producto.campos', hash: x.hash, descripcion_corta: nueva }] }],
      vista: [{ etiqueta: 'Descripción corta', antes: sinHtml(vieja) || null, despues: sinHtml(nueva) || 'Sin descripción corta, como antes del aviso.' }], dudoso, espera
    });
    if (estado === 'hay') return pon(base.trim(), { quita: true, enlaces: [] });

    const idioma = /<html[^>]*\slang=["']?([a-z]{2})/i.exec(html)?.[1].toLowerCase() ?? 'es';
    if (!Object.hasOwn(AVISOS, idioma)) return manual('Brain solo escribe este aviso en castellano, catalán o inglés.');
    const t = AVISOS[idioma];
    if (sinHtml(vieja) && seVen(html, [sinHtml(vieja)], 'no')) return manual('La plantilla de la web no enseña la descripción corta: el aviso no se vería.');
    let productos: Destino[] = [];
    let categoria: Destino | null = null;
    const pedida = ctx.nota ? pedidaEn(ctx.nota, ctx.origen) : null;
    if (ctx.nota && !pedida) return manual('Escribe la dirección del producto que quieres proponer.', true);
    if (pedida) {
      const suya = (await ctx.publicadas()).find((c) => mismaUrl(c.url, pedida));
      if (!suya || mismaUrl(pedida, e.url) || !(await comprable(ctx, suya.url))) return manual('Ese producto no está publicado o no se puede comprar. Escribe otro.', true);
      productos = [{ url: suya.url, titulo: decodificar(suya.titulo).trim() }];
    } else {
      if (puesto) {
        const enlaces = extractPage(`<body>${(vieja.match(PUESTO) ?? []).join('')}</body>`, e.url).links;
        const publicadas = await ctx.publicadas();
        const de = enlaces.filter((l) => publicadas.some((c) => mismaUrl(c.url, l.url)));
        const siguen = await Promise.all(de.map((l) => comprable(ctx, l.url)));
        if (de.length && siguen.every(Boolean)) return { tipo: 'ya', motivo: 'Ya propone otros productos que se pueden comprar.' };
      }
      const otras = await alternativas(ctx, html, e.url, p.titulo);
      if (!otras) return manual('Brain no encuentra en su categoría nada que se pueda comprar. Escribe la dirección de otro producto.', true);
      ({ productos, categoria } = otras);
    }
    const enlaces = [...productos, ...(categoria ? [categoria] : [])].map((d) => ({ url: comoEnlace(ctx, d.url), titulo: d.titulo }));
    const partes = enlaces.map((d, i) => `${categoria && i === enlaces.length - 1 ? `${t.todo} ` : ''}<a href="${esc(d.url)}">${esc(d.titulo)}</a>`);
    const aviso = `<p>${t.frase} ${t.mira} ${partes.length > 1 ? `${partes.slice(0, -1).join(', ')} ${t.y} ${partes.at(-1)}` : partes[0]}.</p>`;
    const nueva = [base.trim(), aviso].filter(Boolean).join('\n');
    if (nueva === vieja.trim()) return { tipo: 'ya', motivo: 'El aviso ya estaba puesto.' };
    const plan = pon(nueva, { enlaces, productos: productos.map((d) => d.url), frase: t.frase }, 'Cuando vuelva a haber, pásala otra vez y Brain quitará el aviso.');
    if (plan.tipo === 'cambiar') plan.vista.push({ etiqueta: 'Adónde llevan los enlaces', antes: null, despues: enlaces.map((d) => `${d.titulo}: ${ruta(d.url)}`).join('\n') });
    return plan;
  },
  // Entre que se enseña y se aprueba, las existencias cambian.
  sigueTocando: async (ctx, url, espera) => {
    const html = await ctx.publica(url);
    const estado = html && existencias(html, url);
    if (!estado) return { hecho: false, motivo: 'Brain no ha podido ver si hay existencias: prepáralo otra vez.' };
    if (estado === (espera.quita ? 'agotado' : 'hay')) return { hecho: false, motivo: espera.quita ? 'Se ha vuelto a agotar: el aviso se queda.' : 'Vuelve a haber existencias: ya no hace falta el aviso.' };
    for (const u of (espera.productos as string[] | undefined) ?? []) if (!(await comprable(ctx, u))) return { hecho: false, motivo: `${ruta(u)} ya no se puede comprar: prepáralo otra vez.` };
    return null;
  },
  comprobar: (p, espera, url) => {
    if (!p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    if (espera.quita) return Object.values(AVISOS).some((a) => seLee(p.html!, a.frase)) ? 'El aviso de agotado todavía se ve.' : null;
    const vistos = enlacesVistos(p.html, url);
    return seLee(p.html, espera.frase as string) && (espera.enlaces as Destino[]).every((d) => vistos.some((v) => mismaUrl(v.clave, d.url) && norm(v.texto) === norm(d.titulo))) ? null : 'El aviso no se ve entero: puede que la plantilla no enseñe la descripción corta.';
  }
};
