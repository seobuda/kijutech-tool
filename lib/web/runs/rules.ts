// Módulo Web · reglas puras de las ejecuciones (30 dic 2026; docs/web/DISENO-EJECUCIONES.md). Sin base de datos ni red.
import { createHash } from 'node:crypto';
import type { ExecCounts, ExecState } from '@/lib/core/executions';
import type { Leido, Segmento } from '@/lib/web/runs/protocolo';

// --- Estados ---------------------------------------------------------------------------------------------------------

/** De dónde a dónde puede pasar un trabajo. Lo que no esté aquí no pasa: tests/web-runs.test.ts la fija. */
export const PASOS: Record<ExecState, readonly ExecState[]> = {
  programada: ['preparando', 'aplicando', 'cancelada'],
  preparando: ['lista', 'por_revisar', 'pausada', 'cancelada'],
  lista: ['aplicando', 'cancelada'],
  aplicando: ['por_revisar', 'pausada'],
  pausada: ['preparando', 'aplicando', 'por_revisar', 'deshaciendo', 'cancelada'],
  por_revisar: ['aceptada', 'deshaciendo', 'preparando', 'aplicando'],
  deshaciendo: ['deshecha', 'pausada'],
  aceptada: ['deshaciendo'],
  deshecha: [],
  cancelada: [],
  fallida: []
};
export const puedePasar = (de: ExecState, a: ExecState): boolean => PASOS[de]?.includes(a) ?? false;
/** Trabajando ahora: lo mueve el motor, no una persona. */
export const EN_MARCHA: readonly ExecState[] = ['preparando', 'aplicando', 'deshaciendo'];

/**
 * pendiente → preparado → aplicando → comprobado | falta. `omitido`: no hacía falta o no procedía. `manual`: lo tiene que
 * hacer una persona. `descartado`: una persona lo quitó antes de aplicarlo. Tras revisar: aceptado o deshecho.
 */
export type ItemState = 'pendiente' | 'preparado' | 'aplicando' | 'comprobado' | 'falta' | 'omitido' | 'manual' | 'descartado' | 'aceptado' | 'deshecho';
export const POR_HACER: readonly ItemState[] = ['pendiente', 'preparado', 'aplicando'];

export type ItemMin = { status: string; doubtful: boolean };
export function contar(items: ItemMin[]): ExecCounts {
  const c = (f: (i: ItemMin) => boolean) => items.filter(f).length;
  return {
    total: items.length,
    hechos: c((i) => i.status === 'comprobado' || i.status === 'aceptado'),
    dudosos: c((i) => i.status === 'comprobado' && i.doubtful),
    omitidos: c((i) => i.status === 'omitido' || i.status === 'descartado'),
    fallidos: c((i) => i.status === 'falta' || i.status === 'manual')
  };
}

type ItemEnlaces = { status: string; input: Record<string, unknown>; changes: Record<string, unknown>[]; payload: Record<string, unknown> };
/** «3 páginas, 7 enlaces»: lo ya cambiado o, antes de publicar, lo que va a cambiar. Lo de toda la web se cambia en su plantilla: no es una página. */
export function cuentaEnlaces(items: ItemEnlaces[]): string | null {
  const de = (i: ItemEnlaces) => (i.status === 'preparado' ? ((i.payload.vista as unknown[] | undefined)?.length ?? 0) : i.changes.filter((c) => !c.deshecho).length);
  const con = items.filter((i) => de(i) > 0);
  const paginas = con.filter((i) => i.input.fijo !== true).length;
  const enlaces = con.reduce((n, i) => n + de(i), 0);
  const donde = [paginas ? `${paginas} ${paginas === 1 ? 'página' : 'páginas'}` : '', con.length > paginas ? 'la plantilla' : ''].filter(Boolean).join(' y ');
  return enlaces ? `${donde}, ${enlaces} ${enlaces === 1 ? 'enlace' : 'enlaces'}` : null;
}

export const PRUEBA = 5;
export const FALLOS_SEGUIDOS = 3;
/**
 * ¿Hay que parar? Tres fallos seguidos, o más de uno de cada cinco en la prueba. `resultados`: lo aplicado hasta ahora, en
 * orden. Lo omitido y lo manual no cuentan: no son fallos.
 */
export function hayQueParar(resultados: ('bien' | 'falta')[]): string | null {
  if (resultados.length >= FALLOS_SEGUIDOS && resultados.slice(-FALLOS_SEGUIDOS).every((r) => r === 'falta')) return 'Tres cambios seguidos no han salido bien.';
  const prueba = resultados.slice(0, PRUEBA);
  if (resultados.length === PRUEBA && prueba.filter((r) => r === 'falta').length / PRUEBA > 0.2) return 'En la prueba con las primeras páginas han fallado varias.';
  return null;
}

/** Huella de lo que se aprueba: si algo cambia después de enseñarlo, la aprobación ya no vale. */
export function huellaPlan(items: { id: string; status: string; payload: unknown }[]): string {
  const base = items.filter((i) => i.status === 'preparado').map((i) => [i.id, i.payload]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return createHash('sha256').update(canonico(base)).digest('hex').slice(0, 32);
}
// Postgres reordena las claves de un jsonb: se ordenan aquí para que la huella no cambie al guardar.
function canonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canonico(x)}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

// --- Texto -----------------------------------------------------------------------------------------------------------

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', ccedil: 'ç', agrave: 'à', egrave: 'è', ograve: 'ò', uuml: 'ü', iuml: 'ï', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·', euro: '€', ordf: 'ª', ordm: 'º', deg: '°', iexcl: '¡', iquest: '¿' };
export const decodificar = (s: string): string => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] !== '#') return ENTIDADES[e] ?? m;
  const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
});
export const escapar = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Sin tildes ni mayúsculas, conservando la longitud: las posiciones valen en el original. */
export function plano(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const b = /\s/.test(c) ? ' ' : c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    out += b.length === 1 ? b : c;
  }
  return out;
}
/** WordPress embellece lo escrito al enseñarlo: 45x45 sale 45×45 y l'hivern, l’hivern. Para comparar, como se escribió. */
export const sinAdornos = (s: string): string => s.replace(/(\d\s*)×(?=\s*\d)/g, '$1x').replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"').replace(/[–—]/g, '-').replace(/-{2,}/g, '-').replace(/…/g, '...');
const LETRA = /[\p{L}\p{N}]/u;
const VACIAS = new Set('a al ante con de del el en entre es la las lo los o para por que se sin su sus un una y tu tus nuestro nuestra mas i amb per els les dels una'.split(' '));
/** Lo que comparten «baño» y «baños», «reforma» y «reformas»: para ver si dos palabras hablan de lo mismo. */
export const raiz = (w: string): string => w.replace(/(?<=.{3})[ae]?s?$/, '').slice(0, 5);
export const palabrasClave = (s: string): string[] => plano(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !VACIAS.has(w));
export const contarPalabras = (s: string): number => s.trim().split(/\s+/).filter(Boolean).length;

/** Tramos de texto del segmento que no están dentro de un enlace, ya decodificados: ahí es donde el plugin cuenta. */
export function tramosLibres(html: string): string[] {
  const out: string[] = [];
  let enlace = 0;
  for (const t of html.split(/(<[^>]*>)/)) {
    if (/^<a[\s>]/i.test(t)) enlace++;
    else if (/^<\/a\s*>/i.test(t)) enlace = Math.max(0, enlace - 1);
    else if (t && t[0] !== '<' && !enlace) out.push(decodificar(t));
  }
  return out;
}

export type Lugar = { ref: string; hash: string; ancla: string; n: number; contexto: string };
/** Busca el texto en la página sin fijarse en tildes ni mayúsculas. Devuelve el literal tal como está escrito. */
export function buscarAncla(segmentos: Segmento[], ancla: string): Lugar | null {
  const aguja = plano(ancla.trim()).replace(/ +/g, ' ');
  if (aguja.length < 3) return null;
  const orden = (s: Segmento) => (s.tipo === 'p' ? 0 : s.tipo === 'li' ? 1 : 2);
  const libres = segmentos.filter((s) => s.enlazable && s.editable).map((s, i) => ({ s, i })).sort((a, b) => orden(a.s) - orden(b.s) || a.i - b.i);
  for (const { s } of libres) {
    const tramos = tramosLibres(s.html);
    for (let t = 0; t < tramos.length; t++) {
      const heno = plano(tramos[t]);
      for (let at = heno.indexOf(aguja); at >= 0; at = heno.indexOf(aguja, at + 1)) {
        const fin = at + aguja.length;
        if ((at && LETRA.test(heno[at - 1])) || (fin < heno.length && LETRA.test(heno[fin]))) continue;
        const literal = tramos[t].slice(at, fin);
        const n = tramos.slice(0, t).reduce((acc, x) => acc + veces(x, literal), 0) + veces(tramos[t].slice(0, at), literal) + 1;
        return { ref: s.ref, hash: s.hash, ancla: literal, n, contexto: contexto(tramos.join(' '), literal) };
      }
    }
  }
  return null;
}
const veces = (en: string, que: string): number => en.split(que).length - 1;
const contexto = (t: string, literal: string): string => {
  const limpio = t.replace(/\s+/g, ' ').trim();
  const at = limpio.indexOf(literal);
  if (limpio.length <= 220 || at < 0) return limpio.slice(0, 220);
  const fin = at + literal.length;
  const resto = limpio.slice(fin);
  return `${cola(limpio.slice(0, at), 90)}${literal}${resto.length <= 90 ? resto : `${resto.slice(0, 90).replace(/\s*\S*$/, '')}…`}`;
};
/** El final de un texto, desde una palabra entera. */
export const cola = (t: string, max: number): string => (t.length <= max ? t : `…${t.slice(-max).replace(/^\S*\s+/, '')}`);

/** Misma página: da igual http o https, «www», la barra final y si la dirección es relativa. */
export function mismaUrl(a: string, b: string, base?: string): boolean {
  const norm = (u: string) => {
    try {
      const x = new URL(u, base);
      return `${x.hostname.toLowerCase().replace(/^www\./, '')}${decodeURI(x.pathname).replace(/\/+$/, '')}${x.search}`;
    } catch {
      return u;
    }
  };
  return norm(a) === norm(b);
}

// --- A qué página lleva una dirección rota --------------------------------------------------------------------------

export type Candidata = { url: string; titulo: string };
/** Por debajo, no se parecen lo bastante. Dos con menos distancia que el margen: decide una persona. */
export const PARECIDO_MIN = 0.75;
export const PARECIDO_MARGEN = 0.1;
/** Palabras que dicen de qué va, sin plurales. Los números cuentan: «silla-10» no es «silla-20». */
const temas = (s: string) => new Set(plano(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w && !VACIAS.has(w)).map((w) => w.replace(/e?s$/, '').replace(/e$/, '') || w));
/** Una contiene a la otra. «reformas-sabadell» y «reformas-terrassa» no: cada una dice algo que la otra no. */
const cabe = (a: Set<string>, b: Set<string>) => [...a].every((w) => b.has(w)) || [...b].every((w) => a.has(w));
const parecido = (a: Set<string>, b: Set<string>) => (a.size && b.size && cabe(a, b) ? (2 * Math.min(a.size, b.size)) / (a.size + b.size) : 0);
function partesDe(url: string): { idioma: string; carpetas: Set<string>; final: string } {
  let camino = new URL(url).pathname;
  try { camino = decodeURI(camino); } catch { /* se compara tal cual */ }
  const p = camino.replace(/\.(html?|php)$/i, '').split('/').filter(Boolean);
  const idioma = p.length && /^[a-z]{2}(-[a-z]{2})?$/i.test(p[0]) ? p.shift()!.toLowerCase() : '';
  const final = p.pop() ?? '';
  return { idioma, carpetas: temas(p.filter((x) => !/^\d+$/.test(x)).join(' ')), final };
}
/** Las páginas publicadas que se parecen, por dirección y título, de más a menos. Nunca la portada ni otro idioma. */
export function parecidas(rota: string, titulo: string | null, candidatas: Candidata[]): { url: string; titulo: string; nota: number; exacta: boolean }[] {
  const r = partesDe(rota);
  const suyos = [r.final, titulo ?? ''].map(temas);
  return candidatas.flatMap((c) => {
    if (mismaUrl(c.url, rota)) return [];
    const x = partesDe(c.url);
    if (!x.final || x.idioma !== r.idioma || !cabe(r.carpetas, x.carpetas)) return [];
    const nota = Math.max(...[x.final, c.titulo].map(temas).flatMap((b) => suyos.map((a) => parecido(a, b))));
    return nota >= PARECIDO_MIN ? [{ url: c.url, titulo: c.titulo, nota, exacta: nota === 1 && x.carpetas.size === r.carpetas.size }] : [];
  }).sort((a, b) => b.nota - a.nota);
}
/** La más parecida. Sin una clara, no se inventa. */
export function elegirDestino(rota: string, titulo: string | null, candidatas: Candidata[]): { url: string; titulo: string; exacta: boolean } | 'ninguna' | 'varias' {
  const [a, b] = parecidas(rota, titulo, candidatas);
  if (!a) return 'ninguna';
  if (b && a.nota - b.nota < PARECIDO_MARGEN) return 'varias';
  return { url: a.url, titulo: a.titulo, exacta: a.exacta };
}

// --- Lo que escribe la IA --------------------------------------------------------------------------------------------

/** Cifras, precios, teléfonos y correos que no están en lo que ya sabemos. Brain nunca publica un dato inventado. */
export function datosInventados(texto: string, conocido: string): string[] {
  // Un teléfono es el mismo con espacios o sin ellos.
  const junto = (s: string) => decodificar(s).replace(/\d(?:[ .\-\u00a0]?\d){8,}/g, (m) => m.replace(/\D/g, ''));
  const nums = (s: string) => new Set((junto(s).match(/\d[\d.,]*/g) ?? []).map((x) => x.replace(/[.,]+$/, '').replace(/\./g, '')));
  const sabe = nums(conocido);
  const out = [...nums(texto)].filter((x) => !sabe.has(x));
  for (const m of texto.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? []) if (!conocido.toLowerCase().includes(m.toLowerCase())) out.push(m);
  return out;
}

/** Promesas que no se ponen nunca sin que las diga el cliente. */
const PROMESAS = /\b(garant[ií]\p{L}*|los? mejore?s|l[ií]der(?:es)?|n[uú]mero uno|gratis|sin compromiso|el m[aá]s barato|certificad[oa]s?|homologad[oa]s?|premiad[oa]s?)\b/giu;
export function promesasNuevas(texto: string, conocido: string): string[] {
  const sabe = plano(conocido);
  return [...new Set((texto.match(PROMESAS) ?? []).filter((p) => !sabe.includes(plano(p))))];
}

export type Frase = { ref: string; frase: string; ancla: string };
/** Una frase nueva con el enlace, detrás de un párrafo que ya existe. Null si no se puede publicar tal cual. */
export function montarFrase(seg: Segmento, f: Frase, url: string, conocido: string): { html: string; frase: string } | null {
  const frase = f.frase.replace(/\s+/g, ' ').trim();
  const ancla = f.ancla.replace(/\s+/g, ' ').trim();
  const at = frase.indexOf(ancla);
  const p = contarPalabras(frase);
  if (at < 0 || !ancla || contarPalabras(ancla) > 8 || p < 5 || p > 32 || /[<>]/.test(frase) || !/[.!?]$/.test(frase)) return null;
  if (/^(aqu[ií]|haz clic|pincha|ver m[aá]s|este enlace)$/i.test(ancla)) return null;
  if (datosInventados(frase, conocido).length || promesasNuevas(frase, conocido).length) return null;
  const enlace = `${escapar(frase.slice(0, at))}<a href="${escapar(url)}">${escapar(ancla)}</a>${escapar(frase.slice(at + ancla.length))}`;
  const fin = seg.html.replace(/(\s|&nbsp;)+$/i, '');
  return { html: `${fin} ${enlace}`, frase };
}

export const TITULO_MAX = 60;
export const DESCRIPCION_MAX = 155;
export function validarMeta(m: { titulo?: string | null; descripcion?: string | null }, conocido: string): { titulo: string | null; descripcion: string | null; pegas: string[] } {
  const limpio = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
  const pegas: string[] = [];
  const uno = (s: string, min: number, max: number, que: string): string | null => {
    if (!s) return null;
    if (s.length > max || s.length < min) return pegas.push(`${que}: ${s.length} caracteres`), null;
    if (/[<>{}[\]]/.test(s)) return pegas.push(`${que}: caracteres raros`), null;
    const inv = [...datosInventados(s, conocido), ...promesasNuevas(s, conocido)];
    if (inv.length) return pegas.push(`${que}: «${inv[0]}» no está en la web`), null;
    return s;
  };
  return { titulo: uno(limpio(m.titulo), 15, TITULO_MAX, 'Título'), descripcion: uno(limpio(m.descripcion), 70, DESCRIPCION_MAX, 'Descripción'), pegas };
}

const RELLENO = /^(descubre|conoce|explora|encuentra|descobreix|coneix)$/;
/** Una descripción que empieza como tantas, o como otra del mismo trabajo. Null: empieza por lo suyo. */
export function arranqueVisto(descripcion: string, otras: string[]): string | null {
  const dos = (s: string) => (plano(s).match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 2);
  const suyo = dos(descripcion);
  if (RELLENO.test(suyo[0] ?? '')) return `la descripción empieza por «${suyo[0]}»: empieza por lo concreto de la página`;
  return suyo.length === 2 && otras.some((o) => dos(o).join(' ') === suyo.join(' ')) ? `otra descripción ya empieza por «${suyo.join(' ')}»: empieza de otra forma` : null;
}

export type Edicion = { ref: string; accion: 'sustituir' | 'insertar'; html?: string; bloques?: { tipo: 'p' | 'h2' | 'h3' | 'ul'; texto?: string; items?: string[] }[]; motivo: string };
/** Cada retoque por separado: el que no se puede publicar se cae y los demás siguen. */
export function validarEdiciones(crudo: unknown, pagina: Leido, conocido: string, max = 8): { buenas: Edicion[]; pegas: string[] } {
  const lista = Array.isArray((crudo as { cambios?: unknown })?.cambios) ? (crudo as { cambios: Record<string, unknown>[] }).cambios : [];
  const porRef = new Map(pagina.segmentos.map((s) => [s.ref, s]));
  const buenas: Edicion[] = [];
  const pegas: string[] = [];
  const usados = new Set<string>();
  for (const c of lista.slice(0, 20)) {
    const seg = porRef.get(String(c?.ref ?? ''));
    const accion = c?.accion === 'insertar' ? 'insertar' : 'sustituir';
    const motivo = String(c?.motivo ?? '').replace(/\s+/g, ' ').slice(0, 200);
    if (!seg || !seg.editable || usados.has(seg.ref)) { pegas.push('Apuntaba a un texto que no se puede tocar'); continue; }
    if (accion === 'sustituir') {
      const texto = String(c.texto ?? '').replace(/\s+/g, ' ').trim();
      // Un párrafo con enlaces o formato no se reescribe: se perderían.
      if (/<(a|img|span|iframe|button)\b/i.test(seg.html)) { pegas.push('El párrafo lleva enlaces o formato propio'); continue; }
      if (!texto || /[<>]/.test(texto) || contarPalabras(texto) > 160) { pegas.push('Texto no válido'); continue; }
      const mal = [...datosInventados(texto, conocido), ...promesasNuevas(texto, conocido)];
      if (mal.length) { pegas.push(`«${mal[0]}» no está en la web`); continue; }
      buenas.push({ ref: seg.ref, accion, html: escapar(texto), motivo });
    } else {
      const bloques = (Array.isArray(c.bloques) ? (c.bloques as Record<string, unknown>[]) : []).flatMap((b): NonNullable<Edicion['bloques']> => {
        const tipo = b?.tipo;
        if (tipo === 'ul' && Array.isArray(b.items)) {
          const items = b.items.map((x) => String(x).replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 12);
          return items.length ? [{ tipo, items }] : [];
        }
        const texto = String(b?.texto ?? '').replace(/\s+/g, ' ').trim();
        return (tipo === 'p' || tipo === 'h2' || tipo === 'h3') && texto ? [{ tipo, texto }] : [];
      }).slice(0, 12);
      const todo = bloques.flatMap((b) => [b.texto ?? '', ...(b.items ?? [])]).join(' ');
      if (!bloques.length || /[<>]/.test(todo) || contarPalabras(todo) > 500) { pegas.push('Sección no válida'); continue; }
      const mal = [...datosInventados(todo, conocido), ...promesasNuevas(todo, conocido)];
      if (mal.length) { pegas.push(`«${mal[0]}» no está en la web`); continue; }
      buenas.push({ ref: seg.ref, accion, bloques, motivo });
    }
    usados.add(seg.ref);
    if (buenas.length >= max) break;
  }
  return { buenas, pegas };
}

// --- La página, vista desde fuera ----------------------------------------------------------------------------------

export type Forma = { estilos: number; imagenes: number; formularios: number; pie: boolean; menu: boolean };
/** El armazón de la página, sin mirar los textos. */
export function forma(html: string | null): Forma | null {
  if (!html) return null;
  const n = (re: RegExp) => (html.match(re) ?? []).length;
  return { estilos: n(/<link\b[^>]*rel=["']?stylesheet|<style\b/gi), imagenes: n(/<img\b/gi), formularios: n(/<form\b/gi), pie: /<footer\b|role=["']contentinfo|elementor-location-footer|et-l--footer|id=["'](footer|main-footer)["']/i.test(html), menu: /<nav\b|role=["']navigation/i.test(html) };
}
/** ¿Ha perdido una parte que tenía? Ningún trabajo que deja la página viva quita estas cosas a propósito. */
export function deformada(antes: Forma | null | undefined, ahora: Forma | null): string | null {
  if (!antes || !ahora) return null;
  if (antes.estilos >= 2 && ahora.estilos < antes.estilos / 2) return 'La página ha perdido su diseño.';
  if (antes.menu && !ahora.menu) return 'Ha desaparecido el menú.';
  if (antes.pie && !ahora.pie) return 'Ha desaparecido el pie de página.';
  if (ahora.formularios < antes.formularios) return 'Ha desaparecido un formulario.';
  if (antes.imagenes >= 4 && ahora.imagenes < antes.imagenes / 2) return 'Han desaparecido imágenes.';
  return null;
}

/** ¿Se ha roto la página? `antes` y `ahora`: palabras visibles. Lo primero que se mira tras cada cambio. */
export function rota(status: number, html: string | null, antes: number | null, ahora: number): string | null {
  if (status >= 500) return `La página da error (${status}).`;
  if (status >= 400) return `La página ha dejado de abrirse (${status}).`;
  if (/There has been a critical error|Ha habido un error cr[ií]tico|S'ha produ[iï]t un error cr[ií]tic|Error establishing a database connection|Parse error:|Fatal error:/i.test(html ?? '')) return 'WordPress enseña un error en la página.';
  if (antes !== null && antes >= 40 && ahora < antes * 0.8) return `Han desaparecido textos: tenía ${antes} palabras y ahora ${ahora}.`;
  return null;
}

/** Quita los textos que la página pública no enseña (módulos ocultos en Divi o Elementor). Si casi nada coincide, el dudoso es el método: se dejan todos. */
export function soloVisibles<T extends { texto: string }>(segmentos: T[], html: string | null): T[] {
  if (!html) return segmentos;
  const letras = (x: string) => plano(sinAdornos(decodificar(x))).replace(/[^\p{L}\p{N}]+/gu, '');
  const pagina = letras(html.replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' '));
  // Basta con el principio o el final: por medio puede haber un código que la web cambia por otra cosa.
  const visto = segmentos.map((s) => { const t = letras(s.texto); return !t || pagina.includes(t.slice(0, 18)) || pagina.includes(t.slice(-18)); });
  return visto.filter(Boolean).length * 2 < segmentos.length ? segmentos : segmentos.filter((_, i) => visto[i]);
}
