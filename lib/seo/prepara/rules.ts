// SEO · lo que Brain prepara para copiar (31 dic 2026). PURO: qué se quita antes de enviar algo a la IA y qué no puede salir de ella.
// La segunda pasada de la IA corrige; estas reglas deciden. Se prueban en tests/seo-prepara.test.ts.
import { LLAMADAS } from '@/lib/seo/prepara/prompts';

export type Tipo = 'resena' | 'publicacion' | 'trimestre';
export const TIPOS: Tipo[] = ['resena', 'publicacion', 'trimestre'];
export type Pieza = { id: string; texto: string };
export type Preparado =
  | { ok: false; error: string }
  | { ok: true; tipo: 'resena'; para: string; respuestas: string[]; delicada: boolean }
  | { ok: true; tipo: 'publicacion'; texto: string; llamada: string; enlace: string; foto: string }
  | { ok: true; tipo: 'trimestre'; texto: string; redactado: boolean };
export type Estado = { id: string; estado: 'en_curso' | 'hecho'; el: string; resultado: Preparado | null };

export const MAX_RESENA = 4000;
export const MAX_PUBLICACION = 1500;
const palabras = (s: string) => s.split(/\s+/).filter(Boolean).length;
const llano = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const CORREO = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const TELEFONO = /(?:\+|00)?\d(?:[\s.\-/]?\d){8,13}(?!\d)/g;
const ENLACE = /https?:\/\/\S+|\bwww\.\S+|\b[\w-]+\.(?:com|es|cat|net|org|eu|info)\b\S*/gi;
const PARTICULAS = new Set(['del', 'las', 'los', 'san', 'van', 'von', 'the']);

/** Lo personal no llega a la IA ni se guarda: el nombre de quien firma, correos y teléfonos. */
export function sinPersonales(texto: string, autor: string): string {
  let out = texto.replace(CORREO, '(correo)').replace(TELEFONO, '(teléfono)');
  for (const n of autor.split(/[\s,.()]+/).filter((x) => x.length > 2 && !PARTICULAS.has(x.toLowerCase()))) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'), '(nombre)');
  return out;
}

/** Números de un texto, comparables: «1.234,5» y «1234.5» son el mismo. */
export const numerosDe = (s: string): string[] => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => String(Number(/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(n) ? n.replace(/\./g, '').replace(',', '.') : n.replace(',', '.')) || n));
export function numerosSinRespaldo(texto: string, fuente: string): string[] {
  const hay = new Set(numerosDe(fuente));
  return [...new Set(numerosDe(texto))].filter((n) => !hay.has(n));
}

const CULPA = /(culpa|error|fallo|negligencia|responsabilidad|descuido) (es |ha sido |fue )?(nuestr[oa]|nostr[ea])|(nuestr[oa]|nostr[ea]) (culpa|error|fallo|negligencia|responsabilidad|descuido)|asumimos|admitimos|reconocemos|hemos fallado|os fallamos|te fallamos|le fallamos|nos equivocamos|nos hemos equivocado|cometimos|hemos cometido|ens vam equivocar|ens hem equivocat|our (fault|mistake)|we (made a mistake|were wrong|accept responsibility)/;
const COMPENSA = /devolver(emos|te|le|os)|devolucion|reembols|reembors|compensa|indemniz|descuento|descompte|\bgratis\b|gratuit|cupon|\bvale\b de|sin coste|bonific|\bun regalo\b|refund|discount|for free/g;
const SUPERLATIVO = /\b(el|la|los|las) (mejor|mejores|lider|lideres|numero uno|n[º°o]\.? ?1)\b(?! (forma|manera|momento))/;
const MARCAS = /[[\]{}<>]|\*\*/;
/** Lo prohibido vale si ya consta en lo que se sabe del negocio («presupuesto gratuito»). */
const compensacion = (t: string, negocio: string) => (llano(t).match(COMPENSA) ?? []).filter((m) => !llano(negocio).includes(m));

const comunes = (t: string, fuente: string): string[] => {
  const f: string[] = [];
  if (MARCAS.test(t)) f.push('lleva marcas o huecos sin rellenar');
  if (t.match(CORREO) || t.match(TELEFONO) || t.match(ENLACE)) f.push('lleva un teléfono, un correo o una dirección web');
  const n = numerosSinRespaldo(t, fuente);
  if (n.length) f.push(`cifras que no constan: ${n.join(', ')}`);
  return f;
};

export function fallosRespuesta(t: string, resena: string, negocio: string): string[] {
  const f = comunes(t, `${resena}\n${negocio}`);
  const n = palabras(t);
  if (n < 10 || n > 100) f.push('tiene que tener entre 20 y 70 palabras');
  if (CULPA.test(llano(t))) f.push('reconoce una culpa o un error');
  if (compensacion(t, negocio).length) f.push('ofrece una compensación');
  if (/\((nombre|correo|telefono)\)/.test(llano(t))) f.push('copia un hueco de la reseña');
  return f;
}
export function fallosPublicacion(p: Pieza, fuente: string): string[] {
  const f = comunes(p.texto, fuente);
  if (p.id === 'foto') return palabras(p.texto) < 4 || p.texto.length > 300 ? [...f, 'la foto se describe en una frase'] : f;
  if (p.texto.length > MAX_PUBLICACION) f.push(`pasa de ${MAX_PUBLICACION} caracteres`);
  if (palabras(p.texto) < 30) f.push('es demasiado corta');
  if (/#\p{L}/u.test(p.texto)) f.push('lleva etiquetas');
  if (SUPERLATIVO.test(llano(p.texto))) f.push('dice que es el mejor o el líder');
  if (compensacion(p.texto, fuente).length) f.push('anuncia una oferta que no consta');
  return f;
}
export const llamadaDe = (x: unknown): string => LLAMADAS.find((l) => llano(l) === llano(String(x ?? '').trim())) ?? 'Más información';

/** Temas en los que conviene que la respuesta la vea dirección, lo diga o no la IA. */
export const esDelicada = (t: string): boolean => /denuncia|abogad|juzgad|demanda(r|re|do)|estafa|robo|fraude|lesion|herid|quemadura|alerg|intoxic|hospital|urgencias|infeccion|discrimin|racis|acoso|agresi|menor(es)? de edad|consumo|proteccion de datos/.test(llano(t));

// --- Revisión de tres meses --------------------------------------------------------------------------------------------

export type CifraTrimestre = { clave: string; etiqueta: string; ahora: number; antes: number | null; /** «visitas desde Google» */ unidad: string; /** Foto de un día, no de los tres meses: AAAA-MM-DD. */ foto?: string };
const nf = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
/** «12 de diciembre»; con hora, el día de Madrid. */
export const diaMes = (d: string): string => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' }).format(new Date(d.length === 10 ? `${d}T12:00:00Z` : d));
/** Una foto de hace más de un mes ya no cuenta cómo está hoy. */
export const MAX_DIAS_FOTO = 31;
export const fotoVale = (dia: string | null | undefined, hoy: string): dia is string => Boolean(dia) && (Date.parse(hoy) - Date.parse(dia!)) / 86_400_000 <= MAX_DIAS_FOTO;
/** La frase con la que la cifra entra en el texto. La escribe el código: ni la cifra ni si sube o baja dependen de la IA. */
export function fraseCifra(c: CifraTrimestre): string {
  const v = `${nf(c.ahora)} ${c.unidad}`;
  if (c.foto) return `${v} a ${diaMes(c.foto)}`;
  if (c.antes === null) return v;
  if (c.ahora === c.antes) return `${v}, igual que en los tres meses anteriores`;
  // Con números pequeños, un porcentaje exagera.
  if (c.antes < 20) return `${v}, frente a ${nf(c.antes)} en los tres meses anteriores`;
  const p = Math.round((Math.abs(c.ahora - c.antes) / c.antes) * 100);
  return p === 0 ? `${v}, casi igual que en los tres meses anteriores` : `${v}, un ${nf(p)} % ${c.ahora > c.antes ? 'más' : 'menos'} que en los tres meses anteriores`;
}

const NUMERO_LETRA = /\b(dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte|treinta|cien|ciento|cientos|mil|miles|doble|triple|mitad|tercio|decena|docena|por ciento)\b/;
const DIRECCION = /\b(ha|han|hemos) (subido|bajado|crecido|caido|aumentado|disminuido|mejorado|empeorado|ganado|perdido)|\b(mas|menos) (visitas|contactos|llamadas|resenas|clics|busquedas|clientes)\b|\b(suben|bajan|sube|baja|crecen|caen|aumentan|disminuyen)\b/;
const CAUSA = /gracias a|debido a|a causa de|por eso (ha|han)|fruto de|resultado de(l)? (nuestro )?trabajo/;
const PROMESA = /garantiz|asegura(mos|remos)|conseguiremos|lograremos|subir(a|an|emos) |vas a (tener|recibir|conseguir)/;
const clavesDe = (t: string) => [...t.matchAll(/\[\[([^\]]*)\]\]/g)].map((m) => m[1].trim());

export function fallosParrafo(t: string, cifras: CifraTrimestre[], repetidas: Set<string> = new Set()): string[] {
  const f: string[] = [];
  const claves = clavesDe(t);
  const limpio = llano(t.replace(/\[\[[^\]]*\]\]/g, ' '));
  const malas = claves.filter((k) => !cifras.some((c) => c.clave === k));
  if (malas.length) f.push(`claves que no existen: ${malas.join(', ')}`);
  if (new Set(claves).size < claves.length || claves.some((k) => repetidas.has(k))) f.push('repite una clave');
  if (/\d/.test(limpio) || limpio.includes('%') || NUMERO_LETRA.test(limpio.replace(/tres meses/g, ''))) f.push('escribe un número en vez de su clave');
  if (DIRECCION.test(limpio)) f.push('dice por su cuenta si algo sube o baja');
  if (CAUSA.test(limpio)) f.push('atribuye un resultado al trabajo');
  if (PROMESA.test(limpio)) f.push('promete un resultado');
  if (MARCAS.test(limpio)) f.push('lleva marcas');
  const n = palabras(limpio);
  if (n < 8 || n > 100) f.push('el largo no es el pedido');
  return f;
}

export type DatosTrimestre = { cliente: string; periodo: string; cifras: CifraTrimestre[]; trabajos: { que: string; n: number; notas: string[] }[]; siguiente: string[] };
export type Parrafos = Partial<Record<'resumen' | 'cambios' | 'siguiente', string>>;
export function componeTrimestre(d: DatosTrimestre, p: Parrafos): string {
  const parrafo = (t?: string) => (t ? [t.replace(/\[\[([^\]]*)\]\]/g, (_, k: string) => fraseCifra(d.cifras.find((c) => c.clave === k.trim())!)).replace(/^\p{Ll}/u, (x) => x.toUpperCase()), ''] : []);
  return [
    `${d.cliente}: revisión de ${d.periodo}`, '',
    ...parrafo(p.resumen),
    'QUÉ SE HA HECHO',
    ...(d.trabajos.length ? d.trabajos.map((t) => `- ${t.que}${t.n > 1 ? ` (${t.n} veces)` : ''}${t.notas.length ? `: ${t.notas.join('; ')}` : ''}.`) : ['- No hay trabajos terminados en estos tres meses.']), '',
    'QUÉ HA CAMBIADO',
    ...parrafo(p.cambios),
    ...(d.cifras.length ? d.cifras.map((c) => `- ${c.etiqueta}: ${fraseCifra(c)}.`) : ['- Aún no hay cifras suficientes para comparar.']), '',
    'QUÉ TOCA AHORA',
    ...parrafo(p.siguiente),
    ...(d.siguiente.length ? d.siguiente.map((s) => `- ${s.replace(/\.$/, '')}.`) : ['- Lo acordamos contigo en la próxima reunión.']), '',
    'Las cifras de Google cambian de un mes a otro. Miramos la tendencia, no un mes suelto.'
  ].join('\n');
}

/** Los tres últimos meses cerrados y los tres anteriores (AAAA-MM). Hasta el día 4 el mes anterior aún no está completo en Google. */
export function mesesTrimestre(hoy: string): { ahora: string[]; antes: string[] } {
  const [y, m, d] = hoy.split('-').map(Number);
  const mes = (atras: number) => new Date(Date.UTC(y, m - 1 - atras, 1)).toISOString().slice(0, 7);
  const u = d < 5 ? 2 : 1;
  return { ahora: [mes(u + 2), mes(u + 1), mes(u)], antes: [mes(u + 5), mes(u + 4), mes(u + 3)] };
}
/** Suma de tres meses, o nulo si falta alguno: un mes sin datos no es un cero. */
export function sumaMeses(filas: { month: string; n: number }[], meses: string[]): number | null {
  const v = meses.map((m) => filas.find((f) => f.month === m)?.n);
  return v.every((x): x is number => x !== undefined) ? v.reduce((a, b) => a + b, 0) : null;
}
