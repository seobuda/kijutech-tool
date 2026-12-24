// Google Ads v2 · palabras y lectura de las pantallas de una cuenta (Resumen, Por qué, Campañas, Búsquedas y Revisión).
// PURO: sin base de datos ni servidor. R9: el vocabulario sale del tipo de cuenta; sin tipo no se dice ni «leads» ni
// «ventas». La cadena de causas es la de siempre (lib/ads/why-rules.ts): aquí solo se escribe en lenguaje llano.
import { money, num, pct } from '@/lib/ads/format';
import type { WhyLink, WhyView } from '@/lib/ads/why-rules';

export type TipoCuenta = 'contactos' | 'tienda' | null;

export type Palabras = {
  /** «ventas», «leads» o, sin tipo, «conversiones». */
  muchas: string;
  una: string;
  Muchas: string;
  coste: string;
  tipo: string;
  /** Tercer factor: de cada 100 clics, cuántos compran o dejan sus datos. */
  porClic: string;
};

const PALABRAS: Record<'contactos' | 'tienda' | 'sin', Palabras> = {
  tienda: { muchas: 'ventas', una: 'venta', Muchas: 'Ventas', coste: 'Coste por venta', tipo: 'tienda online', porClic: 'De cada 100 clics, compran' },
  contactos: { muchas: 'leads', una: 'lead', Muchas: 'Leads', coste: 'Coste por lead', tipo: 'contactos', porClic: 'De cada 100 clics, dejan sus datos' },
  sin: { muchas: 'conversiones', una: 'conversión', Muchas: 'Conversiones', coste: 'Coste por conversión', tipo: 'tipo de cuenta sin elegir', porClic: 'De cada 100 clics, convierten' }
};
/** No es la de `palabras-tipo.ts`: comparten vocabulario, pero esta devuelve otros campos (`tipo`, `porClic`) y aquella, `costeUno`. */
export const palabras = (tipo: TipoCuenta | undefined): Palabras => PALABRAS[tipo ?? 'sin'];
export const cuantas = (n: number, p: Palabras): string => `${num(n)} ${num(n) === '1' ? p.una : p.muchas}`;

// --- Cambios -----------------------------------------------------------------------------------------------------------

/** Por debajo de esto un porcentaje engaña (de 4 a 2 es «−50 %»): se dan solo las dos cifras. */
export const MIN_PARA_PORCENTAJE = 10;

export type Cambio = { dir: 'sube' | 'baja' | 'igual'; pct: number | null };
export function cambio(antes: number | null, ahora: number | null): Cambio | null {
  if (antes === null || ahora === null) return null;
  const dir = Math.abs(ahora - antes) < 0.05 ? 'igual' : ahora > antes ? 'sube' : 'baja';
  return { dir, pct: antes > 0 ? ahora / antes - 1 : null };
}
/** «▼ 19 % · antes 72». El símbolo y el texto dicen lo mismo que el color. */
export function cambioTexto(antes: number | null, ahora: number | null, fmt: (v: number) => string = (v) => num(v), conPct = true): string {
  const c = cambio(antes, ahora);
  if (!c || antes === null || ahora === null) return 'sin datos de antes';
  // «Igual» es que se lea la misma cifra. Un margen fijo no vale: las tasas van en tanto por uno (0,064 → 0,038 es una caída).
  if (fmt(antes) === fmt(ahora)) return `igual que antes (${fmt(antes)})`;
  const flecha = ahora > antes ? '▲' : '▼';
  return conPct && c.pct !== null && Math.abs(c.pct) >= 0.005 ? `${flecha} ${pct(Math.abs(c.pct))} · antes ${fmt(antes)}` : `${flecha} antes ${fmt(antes)}`;
}

// --- Factores ----------------------------------------------------------------------------------------------------------

export type Factor = { clave: string; etiqueta: string; antes: string; ahora: string; frase: string; nota: string; tono: 'bien' | 'mal' | 'neutro'; pesa: boolean; masPesa: boolean };

const de100 = (v: number | null) => (v === null ? 'sin datos' : num(v * 100));
const peso = (l: WhyLink) => (l.before && l.after && l.before > 0 && l.after > 0 ? Math.abs(Math.log(l.after / l.before)) : 0);

function etiqueta(clave: string, p: Palabras): string {
  switch (clave) {
    case 'elegibles': return 'Búsquedas en las que podía salir';
    case 'cuota': return 'De cada 100, los anuncios salen en';
    case 'impresiones': return 'Veces que se vio un anuncio';
    case 'ctr': return 'De cada 100 que los ven, pinchan';
    case 'cr': return p.porClic;
    case 'cpc': return 'Lo que cuesta cada clic';
    default: return clave;
  }
}

/** Los factores de la cadena (sin el resultado), con el que más pesa marcado. Solo pesa lo que supera el ruido normal. */
export function factores(chain: readonly WhyLink[], p: Palabras, moneda: string | null): Factor[] {
  const causas = chain.slice(1);
  const mayor = [...causas].filter((l) => l.significant).sort((a, b) => peso(b) - peso(a))[0]?.key ?? null;
  return causas.map((l) => {
    const cuenta = l.key === 'elegibles' || l.key === 'impresiones';
    const fmt = (v: number | null) => (v === null ? 'sin datos' : l.key === 'cpc' ? money(v, moneda) : cuenta ? num(v, 0) : de100(v));
    const c = cambio(l.before, l.after);
    const mismo = c !== null && fmt(l.before) === fmt(l.after);
    const frase = c === null ? 'sin datos' : cuenta ? (c.pct === null ? fmt(l.after) : mismo ? 'igual' : `un ${pct(Math.abs(c.pct))} ${c.dir === 'sube' ? 'más' : 'menos'}`) : `${fmt(l.before)} → ${fmt(l.after)}`;
    const base = mismo ? 'igual que antes' : cambioTexto(l.before, l.after, (v) => fmt(v), cuenta);
    return {
      clave: l.key, etiqueta: etiqueta(l.key, p), antes: fmt(l.before), ahora: fmt(l.after), frase,
      nota: l.key === mayor ? `${base} · lo que más pesa` : l.significant ? base : `${base} · dentro de lo normal`,
      tono: !l.significant || l.good === null ? 'neutro' : l.good ? 'bien' : 'mal', pesa: l.significant, masPesa: l.key === mayor
    };
  });
}

const LECTURA: Record<string, { sube: string; baja: string }> = {
  elegibles: { sube: 'hay más gente buscando esto que antes', baja: 'hay menos gente buscando esto que antes; puede ser la época' },
  cuota: { sube: 'los anuncios salen en más búsquedas de las posibles', baja: 'los anuncios salen en menos búsquedas de las posibles, por presupuesto o por posición' },
  impresiones: { sube: 'los anuncios se ven más veces', baja: 'los anuncios se ven menos veces' },
  ctr: { sube: 'más gente pincha al ver los anuncios', baja: 'menos gente pincha al ver los anuncios' },
  cpc: { sube: 'cada clic cuesta más', baja: 'cada clic cuesta menos' }
};
function lee(clave: string, dir: 'sube' | 'baja', p: Palabras): string {
  if (clave === 'cr') return dir === 'sube' ? `de cada 100 clics salen más ${p.muchas}` : `de cada 100 clics salen menos ${p.muchas}`;
  return LECTURA[clave]?.[dir] ?? '';
}

export type Lectura = { texto: string; confianza: 'probable' | 'por_comprobar' };
/** Una o dos frases. Es una lectura de las cifras, nunca una causa confirmada (R1): como mucho, «Probable». */
export function lectura(view: Pick<WhyView, 'chain'>, p: Palabras): Lectura {
  const causas = view.chain.slice(1);
  if (!causas.length || causas.some((l) => l.before === null || l.after === null)) return { texto: 'Faltan cifras de alguno de los dos periodos: todavía no se puede leer qué ha pasado.', confianza: 'por_comprobar' };
  const [a, b] = causas.filter((l) => l.significant).sort((x, y) => peso(y) - peso(x));
  if (!a) return { texto: 'Ninguna de las cifras cambia más de lo normal: la diferencia puede ser casualidad.', confianza: 'por_comprobar' };
  const dir = (l: WhyLink) => (l.after! > l.before! ? 'sube' as const : 'baja' as const);
  const primera = lee(a.key, dir(a), p);
  return { texto: `Lo que más pesa: ${primera}.${b ? ` También cuenta que ${lee(b.key, dir(b), p)}.` : ''}`, confianza: 'probable' };
}

// --- Veredicto ---------------------------------------------------------------------------------------------------------

export type AntesAhora = { id: string; nombre: string; antes: number; ahora: number };
const paso = (x: AntesAhora) => `${num(x.antes)} → ${num(x.ahora)}`;

/** La frase confirmada del Resumen: cuánto cambia y en qué campaña. Solo cifras: no afirma por qué. */
export function veredicto(antes: number | null, ahora: number | null, campanas: readonly AntesAhora[], tipo: TipoCuenta | undefined): string | null {
  if (ahora === null) return null;
  const p = palabras(tipo);
  const hace = tipo === 'tienda' ? 'Vende' : 'Consigue';
  if (antes === null) return `Ha conseguido ${cuantas(ahora, p)} en este periodo. No hay periodo anterior con el que comparar.`;
  const c = cambio(antes, ahora)!;
  const cifras = `de ${num(antes)} a ${cuantas(ahora, p)}`;
  const que = tipo === 'tienda' ? '' : ` ${p.muchas}`;
  const casiIgual = c.dir === 'igual' || (c.pct !== null && Math.abs(c.pct) < 0.03);
  const cabeza = casiIgual ? `${tipo === 'tienda' ? 'Vende' : 'Consigue'} casi lo mismo que en el periodo anterior: ${cifras}.`
    : antes < MIN_PARA_PORCENTAJE || c.pct === null ? `${hace} ${c.dir === 'sube' ? 'más' : 'menos'}${que} que en el periodo anterior: ${cifras}.`
      : `${hace} un ${pct(Math.abs(c.pct))} ${c.dir === 'sube' ? 'más' : 'menos'}${tipo === 'tienda' ? '' : ` de ${p.muchas}`} que en el periodo anterior: ${cifras}.`;
  if (casiIgual) return cabeza;
  const signo = c.dir === 'sube' ? 1 : -1;
  const orden = [...campanas].filter((x) => x.antes > 0 || x.ahora > 0).sort((x, y) => signo * (y.ahora - y.antes - (x.ahora - x.antes)));
  const manda = orden[0];
  // La campaña se nombra solo si explica al menos la mitad del cambio; si no, está repartido.
  if (!manda || orden.length < 2) return cabeza;
  if (signo * (manda.ahora - manda.antes) < Math.abs(ahora - antes) / 2) return `${cabeza} El cambio está repartido entre varias campañas.`;
  const firme = orden.slice(1).filter((x) => x.antes >= MIN_PARA_PORCENTAJE && Math.abs(x.ahora / x.antes - 1) < 0.1).sort((x, y) => y.antes - x.antes)[0];
  return `${cabeza} ${firme ? `«${firme.nombre}» aguanta (${paso(firme)}). ` : ''}La ${c.dir === 'sube' ? 'subida' : 'bajada'} está en «${manda.nombre}» (${paso(manda)}).`;
}

// --- El mes ------------------------------------------------------------------------------------------------------------

export type MesEnCurso = { resultados: number; diasMaduros: number; diasMes: number; /** Último día maduro: los resultados llegan hasta ahí, el gasto hasta hoy. */ hasta: string } | null;
/** A este ritmo, cuántas acabarán siendo. Regla de tres sobre días maduros; null con menos de 7 (no dice nada). */
export function ritmoResultados(m: MesEnCurso): number | null {
  if (!m || m.diasMaduros < 7) return null;
  return (m.resultados / m.diasMaduros) * m.diasMes;
}

/** Un nombre de campaña o búsqueda por tipo de red de Google, en castellano. */
export function redCampana(canal: string | null): 'busqueda' | 'pmax' | 'otras' {
  return canal === 'SEARCH' ? 'busqueda' : canal === 'PERFORMANCE_MAX' ? 'pmax' : 'otras';
}

export type Tramo = { clave: 'sin_marca' | 'marca' | 'busqueda' | 'pmax' | 'otras'; etiqueta: string; valor: number };
/**
 * De dónde vienen los resultados. Sin la marca o sin las búsquedas de todo el periodo, Búsqueda va en un solo tramo: no se
 * inventa el reparto. Un tramo a cero no se pinta (5.0: un bloque solo si hay con qué llenarlo).
 */
export function tramos(x: { busqueda: number; marca: number | null; pmax: number; otras: number }): Tramo[] {
  const marca = x.marca === null ? null : Math.min(x.marca, x.busqueda);
  const todos: Tramo[] = [
    ...(marca === null
      ? [{ clave: 'busqueda' as const, etiqueta: 'Búsqueda', valor: x.busqueda }]
      : [{ clave: 'sin_marca' as const, etiqueta: 'Sin marca', valor: x.busqueda - marca }, { clave: 'marca' as const, etiqueta: 'Marca', valor: marca }]),
    { clave: 'pmax', etiqueta: 'Pmax', valor: x.pmax },
    { clave: 'otras', etiqueta: 'Otras campañas', valor: x.otras }
  ];
  return todos.filter((t) => t.valor >= 0.05);
}

/** Los textos de `whyExplain` hablan de «conversiones» y «contactos»: aquí, con la palabra del tipo de cuenta. */
export const conPalabras = (t: string, p: Palabras): string =>
  t.replace(/cuántos dejan el contacto/g, `cuántos acaban en ${p.una}`).replace(/ahora ninguna/g, 'ahora 0').replace(/\b(conversiones|contactos)\b/g, p.muchas);

// --- Por qué: barras de antes y ahora, y quién cambió qué ----------------------------------------------------------------

/** Las que más cuentan, de mayor a menor; lo que no llega a medio resultado en ninguno de los dos periodos no se pinta. */
export function barras(items: readonly AntesAhora[], max = 6): { filas: AntesAhora[]; resto: number } {
  const vivos = items.filter((x) => Math.max(x.antes, x.ahora) >= 0.5).sort((a, b) => Math.max(b.antes, b.ahora) - Math.max(a.antes, a.ahora));
  return { filas: vivos.slice(0, max), resto: Math.max(0, vivos.length - max) };
}

const QUIEN: Record<string, string> = { agencia: 'La agencia', cliente: 'El cliente', google: 'Google', herramienta: 'Una herramienta' };
export const quien = (actor: string): string => QUIEN[actor] ?? 'Alguien sin identificar';
const DE_QUIEN: Record<string, string> = { agencia: 'de la agencia', cliente: 'del cliente', google: 'de Google', herramienta: 'de una herramienta' };
const suma = (cs: readonly { actor: string; n: number }[]) => {
  const m = new Map<string, number>();
  for (const c of cs) m.set(c.actor, (m.get(c.actor) ?? 0) + c.n);
  return [...m].sort((a, b) => b[1] - a[1]);
};
const lista = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}` : (xs[0] ?? ''));

/** «La agencia hizo 17 cambios y Google 6». */
export function quienCambio(cs: readonly { actor: string; n: number }[]): string {
  return lista(suma(cs).map(([a, n], i) => (i === 0 ? `${quien(a)} hizo ${num(n)} ${n === 1 ? 'cambio' : 'cambios'}` : `${a === 'google' ? 'Google' : quien(a).toLowerCase()} ${num(n)}`)));
}
/** «23 de la agencia, 9 del cliente y 6 de Google». */
export function repartoCambios(cs: readonly { actor: string; n: number }[]): string {
  return lista(suma(cs).map(([a, n]) => `${num(n)} ${DE_QUIEN[a] ?? 'sin identificar'}`));
}

/** Días con algo que contar, del más nuevo al más viejo. Las actualizaciones del buscador de Google no salen (§5.11). */
export function diasConCambios<D extends { day: string; events: { kind: string; title: string }[]; changes: { actor: string; n: number }[] }>(days: readonly D[]): { day: string; cambios: { actor: string; n: number }[]; eventos: string[] }[] {
  return days
    .map((d) => ({ day: d.day, cambios: d.changes, eventos: d.events.filter((e) => e.kind !== 'google').map((e) => (e.kind === 'festivo' ? `Festivo: ${e.title.replace(/ \(festivo.*$/, '')}` : e.title)) }))
    .filter((d) => d.cambios.length || d.eventos.length)
    .reverse();
}
