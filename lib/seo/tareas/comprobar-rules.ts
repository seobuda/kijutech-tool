// SEO · comprobar una tarea al momento (28 dic 2026; docs/seo/ADELANTAR-Y-COMPROBAR.md). PURO: recibe páginas ya leídas y dice si está
// bien, qué falta exactamente o por qué no se puede saber. Nunca da por malo lo que no se puede ver.
import { extractPage, hamming, sameSite } from '@/lib/core/crawl-extract';
import { auditCrawl, deWordPress, isIndexable, isOrgNode, jsonldNodes, sameUrl, type AuditPage } from '@/lib/seo/salud/audit-rules';
import { claveUrl, enlacesDelTexto, path } from '@/lib/seo/tareas/rules';

/** Una página recién leída. `error`: no respondió o no se pudo leer. */
export type Leida = { url: string; finalUrl: string; status: number; html: string | null; contentType: string | null; xRobots: string | null; error: string | null };
export type Enlace = { url: string; anchor: string };
/** `bien` todo visto y correcto · `falta` algo no está · `sin_ver` Brain no puede saberlo ahora · `sin_leer` la web no respondió. */
export type Resultado = { estado: 'bien' | 'falta' | 'sin_ver' | 'sin_leer'; resumen: string; faltan: string[]; /** Puntos del checklist que no están bien: solo esos se desmarcan. */ mal?: { key: string; nota: string }[] };

const n = (x: number, uno: string, varios: string) => (x === 1 ? uno : `${x} ${varios}`);
const lista = (xs: string[], max = 3) => `${xs.slice(0, max).join(', ')}${xs.length > max ? ` y ${xs.length - max} más` : ''}`;

/** Misma página para un enlace: da igual http o https, «www» y la barra final. */
export function mismaPagina(a: string, b: string): boolean {
  const norm = (u: string) => {
    try {
      const x = new URL(u);
      return `${x.hostname.toLowerCase().replace(/^www\./, '')}${decodeURI(x.pathname).replace(/\/+$/, '')}${x.search}`;
    } catch {
      return u;
    }
  };
  return norm(a) === norm(b);
}

export { enlacesDelTexto };
/** La búsqueda que se encargó reforzar. */
export const busquedaDelTexto = (text: string): string | null => text.match(/^Búsqueda: «(.+)»\s*$/m)?.[1] ?? null;

const llana = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** ¿Está cada enlace en su página? Un texto distinto no suspende: se dice. */
export function comprobarEnlaces(destino: string, enlaces: Enlace[], leidas: Map<string, Leida>): Resultado & { puestos: string[] } {
  const faltan: string[] = [];
  const sinLeer: string[] = [];
  const puestos: string[] = [];
  const mal: { key: string; nota: string }[] = [];
  let otroTexto = 0;
  const hacia = path(destino);
  for (const e of enlaces) {
    const p = leidas.get(e.url);
    const de = path(e.url);
    if (!p || p.error || p.status === 0 || p.status === 429 || p.status >= 500 || p.status === 401 || p.status === 403) {
      sinLeer.push(de);
      continue;
    }
    if (p.status >= 400 || !p.html) {
      faltan.push(`${de} ${p.status >= 400 ? `no se abre (responde ${p.status})` : 'ya no es una página de la web'}. Ahí no se puede poner el enlace: elige otra página.`);
      mal.push({ key: claveUrl(e.url), nota: 'Esta página ya no se abre: elige otra.' });
      continue;
    }
    const page = extractPage(p.html, p.finalUrl);
    const suyos = page.links.filter((l) => mismaPagina(l.url, destino));
    const buenos = suyos.filter((l) => !l.nofollow);
    if (buenos.length) {
      puestos.push(e.url);
      if (!buenos.some((l) => llana(l.anchor) === llana(e.anchor))) otroTexto++;
    } else if (suyos.length) {
      faltan.push(`En ${de}, quítale el «nofollow» al enlace: así Google no lo cuenta.`);
      mal.push({ key: claveUrl(e.url), nota: 'El enlace está, pero lleva «nofollow»: quítaselo.' });
    } else if (page.maybeJsRendered) sinLeer.push(de);
    else {
      faltan.push(`En ${de}, con el texto «${e.anchor}».`);
      mal.push({ key: claveUrl(e.url), nota: 'Brain no encuentra este enlace en la página.' });
    }
  }
  const total = enlaces.length;
  const vistos = `${puestos.length} de ${n(total, '1 enlace', 'enlaces')}`;
  if (faltan.length) return { estado: 'falta', resumen: `Están ${vistos} hacia ${hacia}. Falta:`, faltan, puestos, mal };
  if (sinLeer.length) return { estado: 'sin_leer', resumen: `Están ${vistos}. No se ha podido leer ${lista(sinLeer)}.`, faltan, puestos };
  return { estado: 'bien', resumen: `${total === 1 ? 'El enlace está puesto' : `Los ${total} enlaces están puestos`}.${otroTexto ? ` ${n(otroTexto, 'Uno lleva', 'llevan')} un texto distinto del propuesto; también vale.` : ''}`, faltan, puestos };
}

/** Lo leído, con la forma que esperan las reglas de Salud. La dirección es la original, sin el parámetro contra la caché. */
export function comoAuditada(p: Leida): AuditPage & { js: boolean } {
  const e = p.html ? extractPage(p.html, p.url) : null;
  return {
    url: p.url, urlHash: p.url, statusCode: p.status || null, redirectTo: p.finalUrl !== p.url ? p.finalUrl : null, contentType: p.contentType, title: e?.title ?? null, metaDescription: e?.metaDescription ?? null, h1: e?.h1 ?? null,
    canonical: e?.canonical ?? null, robotsMeta: e?.robotsMeta ?? null, xRobots: p.xRobots, wordCount: e?.wordCount ?? null, contentHash: e?.contentHash ?? null, simhash: e?.simhash ?? null, depth: null, inSitemap: false,
    jsonld: e?.jsonld ?? null, schemaTypes: e?.schemaTypes ?? null, imagesWithoutAlt: e?.imagesWithoutAlt ?? null, error: p.error, js: e?.maybeJsRendered ?? false
  };
}

/** Hallazgos que se ven mirando solo su propia página, con lo que se le dice a quien lo arregla. */
const PROPIA: Record<string, (p: AuditPage) => string> = {
  'seo.title_missing': () => 'sigue sin título',
  'seo.title_long': (p) => `el título tiene ${p.title?.trim().length ?? 0} caracteres; el tope es 65`,
  'seo.meta_description_missing': () => 'sigue sin meta descripción',
  'seo.h1_missing': () => 'sigue sin H1',
  'seo.h1_multiple': (p) => `tiene ${p.h1?.filter((h) => h.trim()).length ?? 0} H1; deja solo uno`,
  'seo.thin_content': (p) => `tiene ${p.wordCount ?? 0} palabras; hacen falta al menos 200`,
  'seo.images_without_alt': (p) => `quedan ${n(p.imagesWithoutAlt ?? 0, 'una imagen', 'imágenes')} sin texto alternativo`,
  'seo.schema_faq': () => 'sigue el marcado de preguntas frecuentes',
  'seo.schema_self_reviews': () => 'siguen las valoraciones propias en los datos estructurados',
  'seo.schema_org_missing': () => 'siguen sin estar los datos estructurados del negocio',
  'seo.schema_fields_missing': () => 'a los datos estructurados del negocio les faltan campos'
};
const REPETIDO: Record<string, string> = { 'seo.title_duplicate': 'el mismo título', 'seo.meta_description_duplicate': 'la misma meta descripción', 'seo.duplicate_content': 'el mismo texto', 'seo.near_duplicate': 'casi el mismo texto' };
const RESPUESTA = new Set(['seo.http_5xx', 'seo.http_4xx']);
const CANONICAL = new Set(['seo.canonical_other', 'seo.canonical_broken']);

export type Hallazgo = { kind: string; url: string | null; evidence: Record<string, unknown> };
/** Páginas que hay que leer para comprobar un hallazgo. Vacío: no se ve en una página, espera al rastreo. */
export function paginasDe(h: Hallazgo): string[] {
  if (h.kind in REPETIDO) {
    const e = h.evidence ?? {};
    const urls = [h.url, ...(Array.isArray(e.urls) ? e.urls : []), e.other].filter((u): u is string => typeof u === 'string' && /^https?:/i.test(u));
    return urls.length > 1 ? [...new Set(urls)] : [];
  }
  return h.url && (h.kind in PROPIA || RESPUESTA.has(h.kind) || CANONICAL.has(h.kind)) ? [h.url] : [];
}

/** ¿Siguen los problemas? Solo hay «bien» si se ha visto todo y las páginas siguen sirviendo para Google. */
export function comprobarHallazgos(hallazgos: Hallazgo[], leidas: Map<string, Leida>): Resultado {
  const faltan = new Set<string>();
  const mal = new Map<string, string>();
  const malo = (url: string, nota: string) => void mal.set(claveUrl(url), nota);
  const sinLeer = new Set<string>();
  const luego = new Set<string>();
  let bien = 0;
  for (const h of hallazgos) {
    const urls = paginasDe(h);
    if (!urls.length || urls.some((u) => !leidas.has(u))) {
      luego.add(h.url ? path(h.url) : 'la web');
      continue;
    }
    const ps = urls.map((u) => leidas.get(u)!);
    const caidas = ps.filter((p) => p.error || p.status === 0 || p.status === 429 || p.status === 401 || p.status === 403);
    if (caidas.length) {
      caidas.forEach((p) => sinLeer.add(path(p.url)));
      continue;
    }
    if (RESPUESTA.has(h.kind)) {
      const p = ps[0];
      if (p.status < 400) bien++;
      else if (p.status >= 500) {
        faltan.add(`${path(p.url)} sigue dando error (${p.status}).`);
        malo(p.url, `Sigue dando error (${p.status}).`);
      } else luego.add(path(p.url)); // puede estar bien que no exista si ya nadie la enlaza
      continue;
    }
    const roto = ps.find((p) => p.status >= 400);
    if (roto) {
      faltan.add(`${path(roto.url)} no se abre (responde ${roto.status}).`);
      malo(roto.url, `No se abre (responde ${roto.status}).`);
      continue;
    }
    const as = ps.map(comoAuditada);
    if (CANONICAL.has(h.kind)) {
      const p = as[0];
      if (p.redirectTo) luego.add(path(p.url));
      else if (!p.canonical || sameUrl(p.canonical, p.url) || deWordPress(p.url) === 'listado') bien++;
      else {
        faltan.add(`${path(p.url)}: su canonical apunta a ${path(p.canonical)}. Debe apuntar a sí misma.`);
        malo(p.url, `Su canonical apunta a ${path(p.canonical)}.`);
      }
      continue;
    }
    if (h.kind in REPETIDO) {
      // Una que redirige, lleva noindex o cede a otra ya no repite nada.
      const viven = as.filter((p) => !p.redirectTo && isIndexable(p));
      const f = auditCrawl({ rootUrl: as[0].url, pages: viven, inlinks: new Map(), truncated: true }).find((x) => x.kind === h.kind);
      if (as.some((p) => p.js)) luego.add(path(as[0].url));
      else if (!f) bien++;
      else {
        const e = (f.evidence ?? {}) as { urls?: string[]; other?: string };
        const suyas = e.urls ?? [f.url, e.other].filter((u): u is string => Boolean(u));
        faltan.add(`${lista(suyas.map(path))} siguen con ${REPETIDO[h.kind]}.`);
        suyas.forEach((u) => malo(u, `Sigue con ${REPETIDO[h.kind]} que otra página.`));
      }
      continue;
    }
    const p = as[0];
    if (p.js || p.redirectTo || !isIndexable(p)) {
      luego.add(path(p.url));
      continue;
    }
    if (h.kind === 'seo.schema_fields_missing' && !jsonldNodes(p.jsonld).some(isOrgNode)) {
      faltan.add(`${path(p.url)}: ya no están los datos estructurados del negocio.`);
      malo(p.url, 'Ya no están los datos estructurados del negocio.');
      continue;
    }
    const sigue = auditCrawl({ rootUrl: p.url, pages: [p], inlinks: new Map(), truncated: true }).find((x) => x.kind === h.kind);
    if (!sigue) bien++;
    else {
      const campos = (sigue.evidence as { missing?: string[] } | undefined)?.missing;
      const que = `${PROPIA[h.kind](p)}${campos?.length ? ` (${campos.join(', ')})` : ''}.`;
      faltan.add(`${path(p.url)}: ${que}`);
      malo(p.url, que.charAt(0).toUpperCase() + que.slice(1));
    }
  }
  const vistos = `${bien} de ${hallazgos.length} ${hallazgos.length === 1 ? 'arreglo está' : 'arreglos están'} bien.`;
  if (faltan.size) return { estado: 'falta', resumen: vistos, faltan: [...faltan], mal: [...mal].map(([key, nota]) => ({ key, nota })) };
  if (sinLeer.size) return { estado: 'sin_leer', resumen: `${bien ? `${vistos} ` : ''}No se ha podido leer ${lista([...sinLeer])}.`, faltan: [] };
  if (luego.size || !bien) return { estado: 'sin_ver', resumen: `${bien ? `${vistos} El resto se comprueba` : 'Esto se comprueba'} en el próximo repaso de la web.`, faltan: [] };
  return { estado: 'bien', resumen: hallazgos.length === 1 ? 'El problema ya no está.' : `Los ${hallazgos.length} problemas ya no están.`, faltan: [] };
}

/** Cómo estaba la página antes de encargarla. */
export type Foto = { title: string | null; h1: string[] | null; meta: string | null; words: number | null; simhash: string | null; contentHash: string | null };
/**
 * Reforzar una página: ¿se ha cambiado de verdad desde el encargo? La calidad del texto la juzga una persona.
 * `siempreSeVe` false: el trabajo pudo ser un botón, un formulario o enlaces, que aquí no se comparan; sin cambios a la vista no se suspende.
 */
export function comprobarCambio(paginas: { leida: Leida; antes: Foto | null }[], busqueda: string | null, siempreSeVe = true): Resultado {
  const faltan: string[] = [];
  const sinLeer: string[] = [];
  const sinVer: string[] = [];
  const cambios: string[] = [];
  const avisos: string[] = [];
  const mal: { key: string; nota: string }[] = [];
  for (const { leida: p, antes } of paginas) {
    const de = path(p.url);
    if (p.error || p.status === 0 || p.status === 429 || p.status >= 500 || p.status === 401 || p.status === 403) {
      sinLeer.push(de);
      continue;
    }
    if (p.status >= 400) {
      faltan.push(`${de} no se abre (responde ${p.status}).`);
      mal.push({ key: claveUrl(p.url), nota: `No se abre (responde ${p.status}).` });
      continue;
    }
    const a = comoAuditada(p);
    if (!isIndexable(a) && !a.redirectTo) {
      faltan.push(`${de} no puede salir en Google: lleva «noindex» o cede a otra página.`);
      mal.push({ key: claveUrl(p.url), nota: 'No puede salir en Google: lleva «noindex» o cede a otra página.' });
      continue;
    }
    if (a.js || a.redirectTo || !antes) {
      sinVer.push(a.js ? `${de} se pinta con JavaScript y Brain no ve su texto.` : a.redirectTo ? `${de} ahora redirige a otra página: que lo mire una persona.` : `No hay una copia anterior de ${de} con la que comparar.`);
      continue;
    }
    const que: string[] = [];
    if (llana(a.title ?? '') !== llana(antes.title ?? '')) que.push('título');
    if (llana((a.h1 ?? []).join(' ')) !== llana((antes.h1 ?? []).join(' '))) que.push('H1');
    if (llana(a.metaDescription ?? '') !== llana(antes.meta ?? '')) que.push('meta descripción');
    const palabras = (a.wordCount ?? 0) - (antes.words ?? 0);
    // Una fecha o un contador no es un cambio: hace falta texto de verdad.
    const texto = Math.abs(palabras) >= 30 || (a.contentHash !== antes.contentHash && Boolean(a.simhash && antes.simhash) && hamming(a.simhash!, antes.simhash!) > 3);
    if (texto) que.push(palabras > 0 ? `texto (${palabras} palabras más)` : 'texto');
    if (!que.length) {
      if (siempreSeVe) {
        faltan.push(`En ${de} no se ve ningún cambio: título, H1 y texto siguen como antes del encargo. ¿Falta publicarlo?`);
        mal.push({ key: claveUrl(p.url), nota: 'No se ve ningún cambio. ¿Falta publicarlo?' });
      } else sinVer.push(`En ${de} el título, el H1 y el texto siguen igual. Si has cambiado otra cosa, Brain no lo ve.`);
      continue;
    }
    cambios.push(`${paginas.length > 1 ? `${de}: ` : ''}${que.join(', ')}`);
    if (busqueda) {
      const lleva = (s: string) => llana(busqueda).split(' ').filter((w) => w.length > 2).every((w) => llana(s).split(' ').some((x) => x.replace(/e?s$/, '') === w.replace(/e?s$/, '')));
      const no = [!lleva(a.title ?? '') && 'el título', !lleva((a.h1 ?? []).join(' ')) && 'el H1'].filter(Boolean);
      if (no.length) avisos.push(`«${busqueda}» no sale en ${no.join(' ni en ')}.`);
    }
  }
  if (faltan.length) return { estado: 'falta', resumen: cambios.length ? `Cambiado: ${cambios.join(' · ')}.` : '', faltan, mal };
  if (sinLeer.length) return { estado: 'sin_leer', resumen: `No se ha podido leer ${lista(sinLeer)}.`, faltan };
  if (sinVer.length) return { estado: 'sin_ver', resumen: `${cambios.length ? `Cambiado: ${cambios.join(' · ')}. ` : ''}${sinVer.slice(0, 3).join(' ')}`, faltan };
  return { estado: 'bien', resumen: `Cambios publicados: ${cambios.join(' · ')}.${avisos.length ? ` Ojo: ${avisos.join(' ')}` : ''}`, faltan };
}

/** Unir dos páginas: una tiene que llevar a la otra. */
export function comprobarUnion(a: Leida, b: Leida): Resultado {
  if (mismaPagina(a.finalUrl, b.url) !== mismaPagina(b.finalUrl, a.url)) {
    const buena = mismaPagina(a.finalUrl, b.url) ? b : a;
    if (buena.status >= 200 && buena.status < 300) return { estado: 'bien', resumen: `La página que sobraba ya lleva a ${path(buena.url)}.`, faltan: [] };
  }
  if ([a, b].some((p) => p.error || p.status === 0 || p.status === 429 || p.status >= 500 || p.status === 401 || p.status === 403)) return { estado: 'sin_leer', resumen: 'No se ha podido leer una de las dos páginas.', faltan: [] };
  return { estado: 'falta', resumen: '', faltan: [`Ni ${path(a.url)} ni ${path(b.url)} redirigen a la otra. Falta el 301 de la que sobra.`], mal: [{ key: 'redirigir', nota: 'Ninguna de las dos redirige a la otra todavía.' }] };
}

/** Páginas que había que quitar o redirigir. Con destino, tienen que acabar en él; sin destino, basta con que ya no estén. */
export function comprobarRetirada(urls: string[], destinos: Map<string, string>, leidas: Map<string, Leida>): Resultado & { puestos: string[] } {
  const faltan: string[] = [];
  const sinLeer: string[] = [];
  const puestos: string[] = [];
  const mal: { key: string; nota: string }[] = [];
  const falla = (u: string, nota: string) => {
    faltan.push(`${path(u)}: ${nota}`);
    mal.push({ key: claveUrl(u), nota });
  };
  for (const u of urls) {
    const p = leidas.get(u);
    if (!p || p.error || p.status === 0 || p.status === 429 || p.status >= 500 || p.status === 401 || p.status === 403) {
      sinLeer.push(path(u));
      continue;
    }
    const a = destinos.get(u);
    const seFue = !mismaPagina(p.finalUrl, u);
    const oculta = /noindex/i.test(p.xRobots ?? '') || /<meta[^>]+name=["']robots["'][^>]*noindex/i.test(p.html ?? '');
    if (a) {
      if (seFue && mismaPagina(p.finalUrl, a) && p.status < 400) puestos.push(u);
      else falla(u, p.status >= 400 ? `No se abre. Tiene que llevar a ${path(a)}.` : seFue ? `Lleva a ${path(p.finalUrl)} y debería llevar a ${path(a)}.` : `Todavía no redirige a ${path(a)}.`);
    } else if (p.status === 404 || p.status === 410 || oculta || (seFue && p.status < 400)) puestos.push(u);
    else falla(u, 'Todavía se abre.');
  }
  if (faltan.length) return { estado: 'falta', resumen: '', faltan, mal, puestos };
  if (sinLeer.length) return { estado: 'sin_leer', resumen: `No se ha podido leer ${lista(sinLeer)}.`, faltan: [], puestos };
  return { estado: 'bien', resumen: destinos.size ? (urls.length === 1 ? 'Ya lleva a su página.' : 'Todas llevan a su página.') : urls.length === 1 ? 'Ya no está en la web.' : 'Ya no están en la web.', faltan: [], puestos };
}

/** Texto que queda en el historial: resumen y, debajo, una línea por cada cosa que falta. */
export const notaDe = (r: Resultado): string => [r.resumen || 'Falta algo.', ...r.faltan.map((f) => `- ${f}`)].join('\n').slice(0, 6000);
export function partesDeNota(nota: string | null): { resumen: string; faltan: string[] } {
  const ls = (nota ?? '').split('\n');
  return { resumen: ls.filter((l) => !l.startsWith('- ')).join(' ').trim(), faltan: ls.filter((l) => l.startsWith('- ')).map((l) => l.slice(2)) };
}
export { sameSite };
