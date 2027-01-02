// SEO v2 · artículos (26 dic 2026; docs/seo/SEO-V2-ESPECIFICACION.md §6). PURO.
// El paso NO se guarda: se calcula del brief y de lo que lleva el artículo, para no tener dos verdades (auditoría G4).
// Sin imports de Node: lo usan también componentes del navegador.
import { countWords, frasesDeVenta, sanitizeArticleHtml } from '@/lib/seo/contenido/article-rules';

export const ARTICLE_STEPS = ['propuesta', 'brief', 'articulo', 'enlaces', 'imagenes', 'control', 'borrador', 'medicion'] as const;
export type ArticleStep = (typeof ARTICLE_STEPS)[number];
export const STEP_LABEL: Record<ArticleStep, string> = { propuesta: 'Propuesta', brief: 'Brief', articulo: 'Artículo', enlaces: 'Enlaces', imagenes: 'Imágenes', control: 'Control', borrador: 'Borrador', medicion: 'Medición' };
export const KIND_LABEL: Record<string, string> = { nuevo: 'Nuevo', actualizar: 'Actualizar', fusionar: 'Unir' };

export type StepInput = {
  decision: string;
  /** null = sin brief todavía. */
  briefStatus: string | null;
  hasArticle: boolean;
  hasFinalHtml: boolean;
  images: { total: number; ready: number };
  /** Sin proveedor o sin tope: las imágenes las pone una persona y no frenan el artículo. */
  imagesOff: boolean;
  /** Ya pasó por el control: unas imágenes que no salieron (tope, fallo) no lo dejan atascado en «Imágenes». */
  checked?: boolean;
  wpPostId: number | null;
};
export function articleStep(i: StepInput): ArticleStep {
  if (i.decision !== 'aprobada') return 'propuesta';
  if (i.briefStatus === 'usado') return 'medicion';
  if (i.wpPostId && i.wpPostId > 0) return 'borrador';
  if (!i.briefStatus || i.briefStatus === 'preparando' || i.briefStatus === 'fallido' || i.briefStatus === 'archivado') return 'brief';
  if (!i.hasArticle) return 'articulo';
  if (!i.hasFinalHtml) return 'enlaces';
  if (!i.checked && !i.imagesOff && (i.images.total === 0 || i.images.ready < i.images.total)) return 'imagenes';
  return 'control';
}

/** ¿Las imágenes las pone una persona? Lo simulado no cuesta, así que no necesita tope. */
export const imagesOff = (s: { imageProvider: string; imageBudgetUsd: string | number } | null | undefined): boolean =>
  !s || s.imageProvider === 'ninguno' || !(Number(s.imageBudgetUsd) > 0 || s.imageProvider === 'simulado');

// --- Texto ------------------------------------------------------------------------------------------------------------

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** Como queda en el texto ya limpio: las comillas no se escapan. */
const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
export const plainText = (html: string) => unesc(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
/** Minúsculas y sin acentos conservando la longitud: las posiciones valen también en el original. */
const fold = (s: string) =>
  [...s]
    .map((c) => {
      const f = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      return f.length === c.length ? f : c;
    })
    .join('');
const isWord = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
const STOP = new Set('para como con del las los una uno unos unas por que sus son mas muy sin sobre entre desde hasta cual cuales cuando donde quien este esta estos estas ese esa eso the and for with'.split(' '));
const words = (s: string) =>
  new Set(
    fold(s)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 3 && !STOP.has(w))
      .map((w) => (/[lrndj]es$/.test(w) ? w.slice(0, -2) : w.replace(/s$/, '')))
  );
function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / (a.size + b.size - n);
}
const clip = (s: string, max: number) => {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return (cut.lastIndexOf(' ') > max * 0.6 ? cut.slice(0, cut.lastIndexOf(' ')) : cut).replace(/[\s,;:.-]+$/, '');
};
export const headingsOf = (html: string): string[] => [...html.matchAll(/<h2>([\s\S]*?)<\/h2>/gi)].map((m) => plainText(m[1])).filter(Boolean);

// --- Plan de imágenes -------------------------------------------------------------------------------------------------

/** Una redacción que lleva más que esto se cortó (un reinicio, por ejemplo): se da por fallida. */
export const WRITING_MS = 15 * 60_000;
export const ALT_MAX = 125;
export const MAX_INNER_IMAGES = 3;
export type ImagePlan = { slot: 'portada' | 'interior'; position: number; afterHeading: string | null; prompt: string; alt: string };
/** Apartados donde una imagen no aporta. */
const NO_IMAGE = /^(preguntas frecuentes|faq|conclusi|resumen|en resumen|te puede interesar|bibliograf|fuentes)/;
const STYLE = 'Fotografía editorial realista, luz natural, fondo sencillo, formato horizontal. Sin texto, letras ni números. Sin logotipos ni marcas. Sin rostros reconocibles: si hay personas, de espaldas o solo las manos.';

/** Portada y hasta 3 interiores, repartidas entre los apartados con contenido. */
export function planImages(a: { title: string; keyword: string; html: string }): ImagePlan[] {
  const topic = clip(a.keyword, 120);
  const h2 = headingsOf(a.html).filter((h) => !NO_IMAGE.test(fold(h)));
  const n = Math.min(MAX_INNER_IMAGES, h2.length);
  const chosen = Array.from({ length: n }, (_, i) => h2[Math.floor((i * h2.length) / n)]);
  return [
    { slot: 'portada', position: 0, afterHeading: null, prompt: `${STYLE} Escena que represente: ${topic}.`, alt: clip(a.title, ALT_MAX) },
    ...chosen.map((h, i) => ({ slot: 'interior' as const, position: i + 1, afterHeading: h.slice(0, 300), prompt: `${STYLE} Escena que explique «${clip(h, 160)}», dentro de un artículo sobre ${topic}.`, alt: clip(h.replace(/[¿?¡!]/g, ''), ALT_MAX) }))
  ];
}

// --- Enlaces internos ---------------------------------------------------------------------------------------------------

export type InventoryPage = { id: string; url: string; title: string | null; h1: string | null; mainQuery: string | null; topic: string | null; service: string | null; headings?: string[] };
export type LinkTarget = { url: string; anchors: string[]; label: string; reason: string; /** Solo si el texto la nombra: nunca en la frase final. */ soloEnTexto?: boolean };
export type PlacedLink = { url: string; anchor: string; reason: string; after?: string | null };
export const MAX_LINKS = 6;
export const WORDS_PER_LINK = 150;

const hostOf = (u: string | null | undefined) => {
  try {
    return u ? new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.toLowerCase().replace(/^www\./, '') : null;
  } catch {
    return null;
  }
};
/** Una dirección vale si está tal cual en el inventario del proyecto y es http(s) de su propia web. */
export function allowedUrl(url: string, inventory: ReadonlySet<string>, site: string | null): boolean {
  const own = hostOf(site);
  if (!own || !inventory.has(url)) return false;
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password && !u.port && hostOf(url) === own;
  } catch {
    return false;
  }
}

/** Título sin el nombre de la web («Implantes | Clínica X»). */
const cleanTitle = (t: string | null) => (t ?? '').split(/\s+[|·–—-]\s+/)[0].trim();
export function linkTarget(p: InventoryPage, reason: string): LinkTarget {
  const anchors = [p.mainQuery, p.service, p.topic, p.h1, cleanTitle(p.title)]
    .map((x) => (x ?? '').replace(/\s+/g, ' ').trim())
    .filter((x) => x.length >= 5 && x.length <= 90)
    .filter((x, i, all) => all.findIndex((y) => fold(y) === fold(x)) === i)
    .sort((a, b) => b.length - a.length);
  const tail = decodeURIComponentSafe(p.url.replace(/\/+$/, '').split('/').pop() ?? '').replace(/[-_]+/g, ' ');
  return { url: p.url, anchors, label: clip(p.h1 || cleanTitle(p.title) || p.mainQuery || tail || 'Más información', 90), reason };
}
function decodeURIComponentSafe(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** La página de contacto se enlaza donde el texto la nombra. */
export const enlaceAContacto = (url: string): LinkTarget => ({ url, anchors: ['página de contacto', 'pàgina de contacte'], label: 'Contacto', reason: 'Página de contacto', soloEnTexto: true });

/** Orden: pilar, servicio, hermanos y páginas afines. Nunca la página que se está escribiendo ni la que se une. */
export function linkTargets(i: { pillar: InventoryPage | null; service: InventoryPage | null; siblings: InventoryPage[]; afines?: InventoryPage[]; exclude: string[] }): LinkTarget[] {
  const seen = new Set(i.exclude);
  const out: LinkTarget[] = [];
  const add = (p: InventoryPage | null, reason: string) => {
    if (!p || seen.has(p.url)) return;
    seen.add(p.url);
    out.push(linkTarget(p, reason));
  };
  add(i.pillar, 'Guía principal del tema');
  add(i.service, 'Página del servicio');
  for (const s of i.siblings) add(s, 'Artículo del mismo tema');
  for (const s of i.afines ?? []) add(s, 'Página que trata algo cercano');
  return out;
}

/** Palabras de título que no dicen de qué va una página. */
const VACIAS = new Set('idea ideas guia tipo tipos consejo consejos mejor mejores claves trucos paso pasos elegir como hacer hogar casa todo nuevo nueva'.split(' '));
const raices = (s: string) => new Set([...words(s)].filter((w) => !VACIAS.has(w) && !/^\d+$/.test(w)).map((w) => w.slice(0, 6)));
export const MAX_AFINES = 4;
/** Palabras que cualquier artículo repite: no dicen de qué va. */
const COMUNES = new Set('antes solo suele conviene cada puede puedes poco empezar empieza decidir frecuente frecuentes opcion opciones pequeno pequena grande tambien aunque todos toda todas otro otra otros mismo misma semana manera forma siempre necesitas quieres tiene tienes hace debe dudas habituales principal principales ser estar'.split(' ').map((w) => w.slice(0, 6)));
/** Lo que el propio texto repite, de más a menos: las quince palabras que más salen, al menos tres veces. */
function repetidas(texto: string): Map<string, number> {
  const veces = new Map<string, number>();
  for (const w of fold(texto).split(/[^\p{L}\p{N}]+/u)) for (const r of w.length >= 4 ? raices(w) : []) if (!COMUNES.has(r)) veces.set(r, (veces.get(r) ?? 0) + 1);
  return new Map([...veces].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 15));
}
/**
 * Esas mismas, enteras: con qué buscar una foto cuando la búsqueda da pocas. `tema` son las que también están en los títulos de
 * las páginas que el artículo enlaza: «terraza» y «jardín» en uno de maceteros. Esas dicen de qué va; «barra», por sí sola, no.
 * `orden` son todas, de más a menos repetida.
 */
export function palabrasRepetidas(html: string, enlazadas: string[] = []): { tema: string[]; otras: string[]; orden: string[] } {
  const texto = fold(html.replace(/<[^>]+>/g, ' '));
  const enteras = texto.split(/[^\p{L}\p{N}]+/u);
  const suyas = raices(enlazadas.join(' '));
  const todas = [...repetidas(texto).keys()].map((r) => ({ r, w: enteras.find((w) => w.length >= 4 && w.startsWith(r)) })).filter((x): x is { r: string; w: string } => Boolean(x.w));
  return { orden: todas.map((x) => x.w), tema: todas.filter((x) => suyas.has(x.r)).map((x) => x.w), otras: todas.slice(0, 8).filter((x) => !suyas.has(x.r)).map((x) => x.w) };
}
/** Lo que puede quedarse una página por detrás de la que mejor encaja. */
const CERCA = 0.6;
/**
 * Con los apartados de cada página (1 ene 2027). Tres palabras en común con la búsqueda o con lo que el texto repite, alguna en
 * su título y que no salga en media web. Y al revés: de lo que trata esa página tiene que hablar el artículo. A uno de maceteros
 * de exterior le salían tres de escaleras de caracol, solo por «exterior».
 */
function afinesPorContenido(a: { keyword: string; title: string; texto: string }, pages: (InventoryPage & { clicks?: number | null })[]): InventoryPage[] {
  // Un lateral de «Novedades» repite los mismos titulares en toda la web: «habitación» parecía estar en todas las páginas.
  const veces = new Map<string, number>();
  for (const p of pages) for (const h of new Set((p.headings ?? []).map(fold))) veces.set(h, (veces.get(h) ?? 0) + 1);
  const propio = (h: string) => veces.get(fold(h))! <= Math.max(2, pages.length / 10);
  const suyas = pages.map((p) => {
    const titulo = raices([p.h1, cleanTitle(p.title), p.mainQuery].filter(Boolean).join(' '));
    return { p, titulo, dentro: raices((p.headings ?? []).filter(propio).join(' ')) };
  });
  const pide = new Map([...repetidas(a.texto)].map(([w, n]) => [w, Math.log(1 + n)]));
  for (const w of raices(a.keyword)) pide.set(w, Math.max(pide.get(w) ?? 0, 2.5));
  const raro = new Map([...pide.keys()].flatMap((w) => {
    const n = suyas.filter((x) => x.titulo.has(w) || x.dentro.has(w)).length;
    // En media web: es el pie o el lateral, no lo que trata la página.
    return n && n <= pages.length / 2 ? [[w, Math.log((pages.length + 1) / n)] as const] : [];
  }));
  const articulo = raices(`${a.title} ${a.texto}`);
  const notas = suyas.map((x) => {
    const comunes = [...raro].filter(([w]) => x.titulo.has(w) || x.dentro.has(w));
    // Sin apartados solo queda el título: bastan dos.
    if (comunes.length < (x.dentro.size ? 3 : 2) || !comunes.some(([w, v]) => x.titulo.has(w) && v >= Math.log(5))) return { ...x, n: 0 };
    const trata = [...x.titulo].filter((w) => articulo.has(w)).length / x.titulo.size;
    return { ...x, n: trata * comunes.reduce((s, [w, v]) => s + v * pide.get(w)! * (x.titulo.has(w) ? 1 : 0.4), 0) };
  });
  const mejor = Math.max(0, ...notas.map((x) => x.n));
  return notas
    .filter((x) => x.n > 0 && x.n >= CERCA * mejor)
    .sort((x, y) => y.n - x.n || (y.p.clicks ?? 0) - (x.p.clicks ?? 0) || x.p.url.localeCompare(y.p.url))
    .slice(0, MAX_AFINES)
    .map((x) => x.p);
}
/**
 * Páginas de la web que hablan de lo mismo, aunque nadie haya montado aún un mapa con pilares (1 ene 2027). Cuenta más una
 * palabra que sale en pocas páginas: en una web de decoración, «decorar» no une nada y «dormitorio» sí. Tiene que coincidir algo
 * de la búsqueda: por «medidas» o «evitar», que solo están en el título, salían alfombras y locales comerciales.
 * Si la búsqueda no sale en ninguna («body pump»), cuenta lo que el texto repite y hacen falta dos palabras en común.
 */
export function paginasAfines(a: { keyword: string; title: string; texto?: string }, pages: (InventoryPage & { clicks?: number | null })[]): InventoryPage[] {
  if (a.texto && pages.filter((p) => p.headings?.length).length >= pages.length / 2) return afinesPorContenido({ ...a, texto: a.texto }, pages);
  const suyas = pages.map((p) => ({ p, r: raices([p.h1, cleanTitle(p.title), p.mainQuery].filter(Boolean).join(' ')) }));
  const en = (w: string) => suyas.reduce((n, x) => n + (x.r.has(w) ? 1 : 0), 0);
  const peso = new Map([...raices(`${a.keyword} ${a.title}`)].map((w) => [w, en(w)] as const).filter(([, n]) => n > 0).map(([w, n]) => [w, Math.log((pages.length + 1) / n)] as const));
  const tema = raices(a.keyword);
  const elige = (xs: { p: (typeof pages)[number]; n: number }[]) =>
    xs
      .filter((x) => x.n > 0)
      .sort((x, y) => y.n - x.n || (y.p.clicks ?? 0) - (x.p.clicks ?? 0) || x.p.url.localeCompare(y.p.url))
      .slice(0, MAX_AFINES)
      .map((x) => x.p);
  const porBusqueda = elige(suyas
    .map((x) => {
      const comunes = [...peso].filter(([w]) => x.r.has(w));
      // Al menos una palabra de la búsqueda que esté como mucho en una de cada cinco páginas.
      return { ...x, n: comunes.some(([w, v]) => tema.has(w) && v >= Math.log(5)) ? comunes.reduce((s, [, v]) => s + v, 0) : 0 };
    }));
  if (porBusqueda.length || !a.texto) return porBusqueda;
  const pesos = [...repetidas(a.texto)].flatMap(([w, n]) => {
    const v = Math.log((pages.length + 1) / en(w));
    return en(w) > 0 && v >= Math.log(5) ? [[w, v * Math.log(1 + n)] as const] : [];
  });
  return elige(suyas.map((x) => {
    const comunes = pesos.filter(([w]) => x.r.has(w));
    return { ...x, n: comunes.length >= 2 ? comunes.reduce((s, [, v]) => s + v, 0) : 0 };
  }));
}

function findAnchor(text: string, anchor: string): number {
  const hay = fold(text);
  const needle = fold(escText(anchor));
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) if (!isWord(text[at - 1]) && text[at - 1] !== '&' && !isWord(text[at + needle.length])) return at;
  return -1;
}
const link = (url: string, inner: string) => `<a href="${esc(url)}">${inner}</a>`;

/**
 * Pone los enlaces en un HTML YA limpio: uno por destino y por párrafo, solo dentro de <p> y nunca en encabezados ni en otro
 * enlace. Los que no tienen sitio van en una frase final. Quien llama solo recibe direcciones validadas.
 */
export function placeLinks(cleanHtml: string, targets: LinkTarget[], allowed: (url: string) => boolean): { html: string; links: PlacedLink[] } {
  const max = Math.min(MAX_LINKS, Math.floor(countWords(cleanHtml) / WORDS_PER_LINK));
  const parts = cleanHtml.split(/(<p>[\s\S]*?<\/p>)/);
  const used = new Set<number>();
  const links: PlacedLink[] = [];
  const left: LinkTarget[] = [];
  const headingBefore = (i: number) => {
    const h = [...parts.slice(0, i).join('').matchAll(/<h[234]>([\s\S]*?)<\/h[234]>/g)].pop();
    return h ? plainText(h[1]).slice(0, 200) : null;
  };
  for (const t of targets.filter((x) => allowed(x.url))) {
    if (links.length >= max) break;
    let done = false;
    for (const anchor of t.anchors) {
      for (let i = 0; i < parts.length && !done; i++) {
        if (used.has(i) || !parts[i].startsWith('<p>') || /<h[1-6]>|<a\b/.test(parts[i])) continue;
        const bits = parts[i].split(/(<[^>]+>)/);
        for (let b = 0; b < bits.length; b++) {
          if (bits[b].startsWith('<')) continue;
          const at = findAnchor(bits[b], anchor);
          if (at < 0) continue;
          const len = escText(anchor).length;
          const inner = bits[b].slice(at, at + len);
          bits[b] = bits[b].slice(0, at) + link(t.url, inner) + bits[b].slice(at + len);
          parts[i] = bits.join('');
          used.add(i);
          links.push({ url: t.url, anchor: unesc(inner), reason: t.reason, after: headingBefore(i) });
          done = true;
          break;
        }
      }
      if (done) break;
    }
    if (!done && !t.soloEnTexto) left.push(t);
  }
  const tail = left.slice(0, Math.max(0, Math.min(3, max - links.length)));
  let html = parts.join('');
  if (tail.length) {
    html += `\n<p>Te puede interesar: ${tail.map((t) => link(t.url, esc(t.label))).join(', ')}.</p>`;
    for (const t of tail) links.push({ url: t.url, anchor: t.label, reason: t.reason, after: 'Al final' });
  }
  return { html, links };
}

export type PlacedImage = { afterHeading: string | null; url: string; alt: string };
/** Imágenes ya subidas a la web del cliente, tras su H2. Hoy no se usa: el borrador va sin imágenes (WP_MEDIA_ENABLED). */
export function placeImages(html: string, images: PlacedImage[], site: string | null): string {
  let out = html;
  for (const im of images) {
    if (!im.afterHeading || !hostOf(site) || !/^https:\/\//.test(im.url) || hostOf(im.url) !== hostOf(site)) continue;
    let done = false;
    out = out.replace(/<h2>([\s\S]*?)<\/h2>/g, (m, inner: string) => {
      if (done || plainText(inner) !== im.afterHeading) return m;
      done = true;
      return `${m}\n<figure><img src="${esc(im.url)}" alt="${esc(im.alt)}"></figure>`;
    });
  }
  return out;
}

/** HTML final: primero la limpieza de siempre y DESPUÉS los enlaces, solo del inventario del proyecto. */
export function composeArticle(i: { html: string; targets: LinkTarget[]; inventory: ReadonlySet<string>; site: string | null }): { html: string; links: PlacedLink[] } {
  return placeLinks(sanitizeArticleHtml(i.html), i.targets, (u) => allowedUrl(u, i.inventory, i.site));
}

/** Para pintarlo: se vuelve a limpiar y solo sobreviven los enlaces del inventario, reescritos por nosotros. */
export function renderFinalHtml(html: string, inventory: ReadonlySet<string>, site: string | null): string {
  const kept: string[] = [];
  const marked = html.replace(/\uE000|\uE001/g, '').replace(/<a href="([^"]*)">([^<]*)<\/a>/g, (_m, href: string, text: string) => {
    const url = unesc(href);
    if (!allowedUrl(url, inventory, site)) return text;
    kept.push(link(url, esc(unesc(text))));
    return `\uE000${kept.length - 1}\uE001`;
  });
  return sanitizeArticleHtml(marked).replace(/\uE000(\d+)\uE001/g, (_m, n: string) => kept[Number(n)] ?? '');
}

// --- Control ------------------------------------------------------------------------------------------------------------

export type ArticleCheck = { key: string; label: string; ok: boolean; blocking: boolean; detail: string };
export type PublishedPage = { url: string; title: string | null; h1: string | null; headings: string[] };
export type CheckInput = {
  title: string;
  keyword: string;
  finalHtml: string;
  briefWords: number | null;
  inventory: ReadonlySet<string>;
  site: string | null;
  /** Páginas publicadas del proyecto, sin la que se actualiza ni la que se une. */
  others: PublishedPage[];
  images: { slot: string; status: string; alt: string }[];
  /** La web publica artículos y no vende nada. */
  soloPublica?: boolean;
  /** La página que ya trata ese tema, si el artículo es nuevo. */
  suPagina?: string | null;
};
export const SIMILAR_BLOCK = 0.7;

const UNCONFIRMED = /\bsin confirmar\b|\bpor confirmar\b|\bpendientes? de confirmar\b|\[[^\]]+\]|(?<!\bsiglos? )(?<![\p{L}\p{N}])x{2,}(?![\p{L}\p{N}])(?! (?:aniversario|edición|congreso|jornadas))|\blorem ipsum\b|\bTBD\b/giu;
export const unconfirmed = (text: string): string[] => [...new Set([...text.matchAll(UNCONFIRMED)].map((m) => m[0]))];

const pathOf = (u: string) => {
  try {
    return decodeURIComponentSafe(new URL(u).pathname) || '/';
  } catch {
    return u;
  }
};
/** La página publicada que más se parece, por título y por encabezados. */
export function mostSimilar(a: { title: string; headings: string[] }, others: PublishedPage[]): { url: string; score: number } | null {
  const t = words(a.title);
  const h = words(a.headings.join(' '));
  let best: { url: string; score: number } | null = null;
  for (const p of others) {
    const titles = [cleanTitle(p.title), p.h1 ?? ''].map((x) => jaccard(t, words(x)));
    const same = [cleanTitle(p.title), p.h1 ?? ''].some((x) => x && fold(x).trim() === fold(a.title).trim());
    // Un título de una sola palabra con contenido no prueba nada por sí solo.
    const heads = a.headings.length >= 3 && p.headings.length >= 3 ? jaccard(h, words(p.headings.join(' '))) : 0;
    const score = same ? 1 : Math.max(t.size >= 2 ? Math.max(...titles) : 0, heads);
    if (!best || score > best.score) best = { url: p.url, score };
  }
  return best;
}

const LANG: Record<'es' | 'ca' | 'en', Set<string>> = {
  es: new Set('el los las una con para por más que del es son también pero muy se lo como y'.split(' ')),
  ca: new Set('els les amb per més què dels és són també però molt i aquest aquesta pots al'.split(' ')),
  en: new Set('the and of to is are with for this that you your it on from be or can'.split(' '))
};
/** Idioma por palabras de enlace: basta para ver un texto entero, o un párrafo largo, en inglés. */
export function language(text: string): 'es' | 'ca' | 'en' | null {
  const ws = text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  if (ws.length < 12) return null;
  const n = (k: 'es' | 'ca' | 'en') => ws.filter((w) => LANG[k].has(w)).length;
  const top = (['es', 'ca', 'en'] as const).map((k) => [k, n(k)] as const).sort((a, b) => b[1] - a[1])[0];
  return top[1] >= 3 ? top[0] : null;
}

export function articleChecks(i: CheckInput): ArticleCheck[] {
  const text = plainText(i.finalHtml);
  const out: ArticleCheck[] = [];
  const add = (key: string, label: string, ok: boolean, blocking: boolean, detail: string) => out.push({ key, label, ok, blocking, detail });

  const refs = [...i.finalHtml.matchAll(/<a\b[^>]*>/gi)].map((m) => unesc(m[0].match(/href\s*=\s*"([^"]*)"/i)?.[1] ?? ''));
  const bad = refs.filter((u) => !allowedUrl(u, i.inventory, i.site));
  add('enlaces', bad.length ? 'Hay un enlace que no es de esta web' : 'Enlaces internos válidos', !bad.length, true, bad.length ? bad.slice(0, 3).map((u) => u || 'sin dirección').join(', ') : `${refs.length} en el texto`);
  if (!refs.length) add('sin_enlaces', 'Sin enlaces internos', false, false, 'Brain no ha encontrado páginas cercanas');

  const doubts = unconfirmed(`${i.title} ${text}`);
  add('datos', doubts.length ? 'Datos sin confirmar' : 'Datos confirmados', !doubts.length, true, doubts.length ? doubts.slice(0, 4).join(' · ') : 'Ninguna marca pendiente');

  const sim = mostSimilar({ title: i.title, headings: headingsOf(i.finalHtml) }, i.others);
  const pct = Math.round((sim?.score ?? 0) * 100);
  const clash = Boolean(sim && sim.score >= SIMILAR_BLOCK);
  if (!clash && i.suPagina) add('parecido', 'Ya hay una página de este tema', false, false, `${pathOf(i.suPagina)}. Mejor ampliar esa`);
  else add('parecido', clash ? 'Se parece a otra página' : 'No se pisa con nada', !clash, true, sim && pct ? `${pathOf(sim.url)}, ${pct} %` : 'Ninguna página parecida');
  const vende = i.soloPublica ? frasesDeVenta(text) : [];
  if (vende.length) add('vende', 'Habla como si esta web vendiera', false, false, vende.slice(0, 3).join(' · '));

  const ready = i.images.filter((x) => x.status === 'lista');
  const noAlt = ready.filter((x) => !x.alt.trim() || x.alt.length > ALT_MAX);
  add('alt', noAlt.length ? 'Falta texto alternativo' : 'Texto alternativo correcto', !noAlt.length, true, ready.length ? `${ready.length - noAlt.length} de ${ready.length} imágenes` : 'Sin imágenes que describir');
  add('imagenes', ready.length ? 'Imágenes preparadas' : 'Sin imágenes', ready.length > 0 && ready.length === i.images.length, false, ready.length ? `${ready.length} de ${i.images.length}` : 'Ponlas a mano en WordPress');

  const n = countWords(i.finalHtml);
  const short = i.briefWords != null && n < i.briefWords * 0.6;
  add('extension', short ? 'Texto corto' : 'Extensión suficiente', !short, false, i.briefWords ? `${n} palabras; el brief pide unas ${i.briefWords}` : `${n} palabras`);

  const paras = [...i.finalHtml.matchAll(/<(p|li)>([\s\S]*?)<\/\1>/g)].map((m) => plainText(m[2]));
  const foreign = paras.filter((p) => language(p) === 'en');
  const lang = language(text);
  const langOk = !foreign.length && lang !== 'en' && lang !== null;
  add('idioma', langOk ? 'Idioma correcto' : 'Revisa el idioma', langOk, false, foreign.length ? `«${clip(foreign[0], 60)}…»` : lang === 'ca' ? 'Catalán' : lang === 'es' ? 'Castellano' : 'No se reconoce');

  const k = words(i.keyword);
  const t = words(i.title);
  const inTitle = k.size === 0 || [...k].filter((w) => t.has(w)).length / k.size >= 0.6;
  add('titulo', inTitle ? 'La búsqueda está en el título' : 'La búsqueda no está en el título', inTitle, false, `«${clip(i.keyword, 60)}»`);
  return out;
}

export const blockers = (checks: { ok: boolean; blocking: boolean; label: string }[]) => checks.filter((c) => c.blocking && !c.ok);
/** Único criterio para llegar a WordPress. null = puede pasar; si no, el motivo para la persona. */
export function draftBlock(a: { decision: string; finalHtml: string | null; checkedAt: Date | string | null; checks: { ok: boolean; blocking: boolean; label: string }[] }): string | null {
  if (a.decision !== 'aprobada') return 'Este artículo no está aprobado.';
  if (!a.finalHtml || !a.checkedAt || !a.checks.length) return 'Falta pasar el control del artículo (pestaña Artículos).';
  const b = blockers(a.checks);
  return b.length ? `El control lo impide: ${b.map((c) => c.label.toLowerCase()).join(', ')}.` : null;
}
