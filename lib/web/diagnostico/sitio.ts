// Módulo Web · lo que no se ve en una página sola: el mapa del sitio, los idiomas y las preguntas que la gente busca (31 dic
// 2026). PURO. Solo lo que el repaso de SEO no mira ya: allí están el mapa que falta, sus páginas malas y el hreflang mal puesto.
import { mismaUrl, palabrasClave, raiz } from '@/lib/web/runs/rules';

const plano = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// --- Mapa del sitio ------------------------------------------------------------------------------------------------------
export type Lectura = { status: number; body: string | null };
/** «caido»: seguro que ahí no hay un mapa. Un corte, un bloqueo o un archivo comprimido no dicen nada. */
export function estadoMapa(r: Lectura | null): 'bien' | 'caido' | 'no_se' {
  if (r?.status === 404 || r?.status === 410) return 'caido';
  if (r?.status !== 200 || !r.body) return 'no_se';
  const inicio = r.body.slice(0, 5000);
  return /<(urlset|sitemapindex)[\s>]/i.test(inicio) ? 'bien' : /<html[\s>]/i.test(inicio) ? 'caido' : 'no_se';
}
/** `hreflang`: si los mapas unen los idiomas; null, no se han podido leer todos. */
export type Mapa = { caidos: string[]; vale: boolean; /** Alguno no ha contestado: no se da nada por arreglado. */ dudoso?: boolean; hreflang: boolean | null };

// --- Idiomas ---------------------------------------------------------------------------------------------------------------
export type FilaIdioma = { url: string; statusCode: number | null; robotsMeta?: string | null; xRobots?: string | null; canonical?: string | null; lang?: string | null; hreflang?: unknown };
export type EnlaceIdioma = { de: string; a: string; texto: string | null };
export type Grupo = { idiomas: { codigo: string; url: string }[] };
const lengua = (l: string | null | undefined) => (l ?? '').toLowerCase().split(/[-_]/)[0];
/** Cómo se llama cada idioma en el selector de una web. */
export const NOMBRE_IDIOMA: Record<string, string> = {
  es: 'es', esp: 'es', espanol: 'es', castellano: 'es', castella: 'es', spanish: 'es', ca: 'ca', cat: 'ca', catala: 'ca', catalan: 'ca', en: 'en', eng: 'en', english: 'en', ingles: 'en', angles: 'en',
  fr: 'fr', fra: 'fr', francais: 'fr', frances: 'fr', french: 'fr', de: 'de', deu: 'de', deutsch: 'de', aleman: 'de', german: 'de', it: 'it', ita: 'it', italiano: 'it', pt: 'pt', por: 'pt', portugues: 'pt', eu: 'eu', eus: 'eu', euskara: 'eu', euskera: 'eu', gl: 'gl', gal: 'gl', galego: 'gl', gallego: 'gl'
};
const buenas = (filas: FilaIdioma[]) => filas.filter((f) => f.statusCode === 200 && f.lang && !/noindex|none/i.test(`${f.robotsMeta ?? ''} ${f.xRobots ?? ''}`) && (!f.canonical || mismaUrl(f.canonical, f.url)));
const declara = (f: FilaIdioma) => new Set((Array.isArray(f.hreflang) ? (f.hreflang as { lang?: string }[]) : []).map((x) => lengua(x.lang)).filter((l) => l && l !== 'x'));
function principalDe(filas: FilaIdioma[], casa: string): string {
  const suya = lengua(filas.find((f) => mismaUrl(f.url, casa))?.lang);
  if (suya) return suya;
  const n = new Map<string, number>();
  for (const f of filas) n.set(lengua(f.lang), (n.get(lengua(f.lang)) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}
/**
 * Páginas que venden y no están en todos los idiomas. `abren`: las que se avisan, solo si lo normal en esa web es que estén.
 * `quedan`: las que no se pueden dar por arregladas. Null: no se ve cómo une sus idiomas y no se sabe.
 */
export function sinTraducir(filas: FilaIdioma[], casa: string, venden: string[]): { abren: { url: string; faltan: string[] }[]; quedan: string[] } | null {
  const todas = buenas(filas);
  const unidas = todas.map(declara).filter((s) => s.size > 1);
  const sitio = [...new Set(unidas.flatMap((s) => [...s]))].filter((l) => unidas.filter((s) => s.has(l)).length * 2 >= unidas.length);
  const principal = principalDe(todas, casa);
  const noLeidas = filas.filter((f) => !f.statusCode || f.statusCode >= 500 || [401, 403, 429].includes(f.statusCode)).map((f) => f.url);
  if (sitio.length < 2) return todas.length && todas.every((f) => lengua(f.lang) === principal) ? { abren: [], quedan: noLeidas } : null;
  const conFaltas = todas.filter((f) => lengua(f.lang) === principal).map((f) => ({ url: f.url, faltan: sitio.filter((l) => l !== principal && !declara(f).has(l)) }));
  const suyas = conFaltas.filter((f) => venden.some((u) => mismaUrl(u, f.url)));
  const faltan = suyas.filter((f) => f.faltan.length);
  const normal = suyas.length - faltan.length >= 3 && faltan.length <= suyas.length * 0.4;
  return { abren: normal ? faltan.slice(0, 20) : [], quedan: [...conFaltas.filter((f) => f.faltan.length).map((f) => f.url), ...noLeidas] };
}
/** Los idiomas de una web que no los une en ninguna página. Vacío: no hay varios, o alguna ya lo hace. */
export function idiomasSueltos(filas: FilaIdioma[], casa: string): string[] {
  const todas = buenas(filas);
  if (filas.some((f) => declara(f).size)) return [];
  const principal = principalDe(todas, casa);
  // El idioma declarado se equivoca a menudo: el otro tiene que estar además en su carpeta (/ca/, /en/).
  const enCarpeta = (f: FilaIdioma) => new RegExp(`^/${lengua(f.lang)}(-[a-z]{2})?(/|$)`, 'i').test(new URL(f.url).pathname);
  const cuantas = (l: string) => todas.filter((f) => lengua(f.lang) === l && (l === principal || enCarpeta(f))).length;
  const otros = [...new Set(todas.map((f) => lengua(f.lang)))].filter((l) => l !== principal && /^[a-z]{2}$/.test(l) && cuantas(l) >= 3);
  return otros.length && cuantas(principal) >= 3 ? [principal, ...otros] : [];
}
/** Qué página es la versión de cuál. Solo si el selector de idioma lleva de una a otra y también de vuelta. */
export function paresDeIdioma(filas: FilaIdioma[], enlaces: EnlaceIdioma[], idiomas: string[]): Grupo[] {
  const de = new Map(buenas(filas).map((f) => [f.url, lengua(f.lang)]));
  const va = new Map<string, Set<string>>();
  for (const e of enlaces) {
    const l = NOMBRE_IDIOMA[plano(e.texto ?? '').trim()];
    if (!l || e.de === e.a || de.get(e.a) !== l || !de.has(e.de) || de.get(e.de) === l) continue;
    va.set(`${e.de}|${l}`, (va.get(`${e.de}|${l}`) ?? new Set()).add(e.a));
  }
  const version = (url: string, l: string) => { const s = va.get(`${url}|${l}`); return s?.size === 1 ? [...s][0] : null; };
  const [principal, ...otros] = idiomas;
  return [...de].filter(([, l]) => l === principal).flatMap(([url]): Grupo[] => {
    const g = [{ codigo: principal, url }, ...otros.flatMap((l) => { const u = version(url, l); return u ? [{ codigo: l, url: u }] : []; })];
    return g.length > 1 && g.every((x) => g.every((y) => x === y || version(x.url, y.codigo) === y.url)) ? [{ idiomas: g }] : [];
  }).slice(0, 50);
}

// --- Preguntas -----------------------------------------------------------------------------------------------------------
export type Busqueda = { url: string; busqueda: string; impresiones: number; posicion: number };
const PREGUNTA = /^(como|que (es|son|significa|diferencia|incluye)|cuant[oa]s?|por que|para que|cual(es)?|com (es|fer|funciona)|que es|quants?|quant[ae]s|quin(a|s|es)?|per que) /;
/** Quien busca esto quiere ir a un sitio, no una explicación. */
const VA = /\b(llegar|contactar|telefono|horario|login|entrar|cita|empleo|arribar)\b/;
const NO_DICEN = new Set('como cuanto cuanta cuantos cuantas cual cuales son significa diferencia incluye cuesta cuestan costar vale valen precio sirve hay puede hacer hace com fer funciona quant quants quanta quantes quin quina quins quines costa per'.split(' '));
export const claves = (q: string): string[] => [...new Set(palabrasClave(q).filter((w) => !NO_DICEN.has(w)).map(raiz))];
/** La pregunta más buscada de cada página, de las que ya salen en Google sin estar las primeras. */
export function preguntasDe(bs: Busqueda[], max = 4): Busqueda[] {
  const out = new Map<string, Busqueda>();
  for (const b of [...bs].sort((x, y) => y.impresiones - x.impresiones)) {
    const q = plano(b.busqueda).replace(/[¿?]/g, '').trim();
    if (out.has(b.url) || !PREGUNTA.test(`${q} `) || VA.test(q) || !claves(q).length) continue;
    if (b.impresiones >= 100 && b.posicion >= 2 && b.posicion <= 20) out.set(b.url, b);
  }
  return [...out.values()].slice(0, max);
}
/** Hay respuesta si uno de los tres primeros párrafos, o un apartado, habla de lo que se pregunta. */
export function yaResponde(bloques: { tipo: string; texto: string }[], pregunta: string): boolean {
  const ks = claves(pregunta);
  const habla = (t: string) => { const hay = new Set(palabrasClave(t).map(raiz)); return ks.every((k) => hay.has(k)); };
  const parrafos = bloques.filter((b) => b.tipo === 'p' && b.texto.split(' ').length >= 15);
  return parrafos.slice(0, 3).some((b) => habla(b.texto)) || bloques.some((b) => /^h[2-6]$/.test(b.tipo) && habla(b.texto));
}
