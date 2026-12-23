// Google Ads v2 · familias de búsquedas (R6; ESPECIFICACION §5.6 y §5.13). PURO. Las propuestas de un lote se juntan por
// cuenta, motivo y palabra, y se juzgan con TODAS las búsquedas que llevan esa palabra, no solo con las propuestas: así se
// ve si la familia vende antes de excluirla.
import { money, num } from '@/lib/ads/format';
import type { Palabras } from '@/lib/ads/cuenta-v2';
import type { Confianza } from '@/lib/ads/tareas-v2';

/** PROVISIONAL (decisión de Enric, ESPECIFICACION §11): clics que debe sumar una familia antes de proponer excluirla. */
export const MIN_CLICS_FAMILIA = 30;
/** Por debajo, una búsqueda sin resultado no se enseña como dinero perdido. */
export const MIN_GASTO_BUSQUEDA = 5;
/** «Lo que más gasta sin resultado» enseña como mucho estas. La cuenta y la cartera usan la misma lista. */
export const MAX_SIN_RESULTADO = 5;

export type BusquedaIn = { norm: string; texto: string; clics: number; gasto: number; resultados: number };
export type PropuestaIn = { id: string; accountId: string; motive: string; text: string; reason: string; normas: string[]; gasto: number };
export type Familia = {
  clave: string;
  accountId: string;
  motive: string;
  palabra: string | null;
  ids: string[];
  /** Búsquedas propuestas para excluir y lo que gastaron. */
  propuestas: number;
  gastoPropuesto: number;
  /** Toda la familia en el periodo. */
  clics: number;
  gasto: number;
  resultados: number;
  principal: BusquedaIn | null;
  lista: BusquedaIn[];
};

/** La palabra que hizo saltar la propuesta, tal como la guardó la regla. null = familia por motivo, sin palabra. */
export function palabraDe(p: Pick<PropuestaIn, 'motive' | 'text' | 'reason'>): string | null {
  if (p.motive === 'ngrama') return p.text;
  if (p.motive === 'fuera_zona') return p.reason.match(/nombra ([^,]+),/)?.[1]?.trim() ?? null;
  if (!['gratis', 'empleo_curso', 'no_ofrece', 'informativo'].includes(p.motive)) return null;
  const w = p.reason.match(/«([^»]+)»/)?.[1]?.trim();
  return w && !w.includes('…') ? w : null;
}

/** Minúsculas y sin tildes, como guarda Brain las búsquedas (la eñe se conserva). */
export const plano = (s: string) => s.toLowerCase().replace(/[áàä]/g, 'a').replace(/[éèë]/g, 'e').replace(/[íìï]/g, 'i').replace(/[óòö]/g, 'o').replace(/[úùü]/g, 'u').replace(/\s+/g, ' ').trim();
const lleva = (norm: string, palabra: string) => ` ${norm} `.includes(` ${plano(palabra)} `);

export function familias(propuestas: readonly PropuestaIn[], busquedas: ReadonlyMap<string, readonly BusquedaIn[]>): Familia[] {
  const grupos = new Map<string, { palabra: string | null; ps: PropuestaIn[] }>();
  for (const p of propuestas) {
    const palabra = palabraDe(p);
    const clave = `${p.accountId}:${p.motive}:${palabra ? plano(palabra) : ''}`;
    const g = grupos.get(clave) ?? { palabra, ps: [] };
    g.ps.push(p);
    grupos.set(clave, g);
  }
  return [...grupos]
    .map(([clave, { palabra, ps }]) => {
      const normas = new Set(ps.flatMap((p) => p.normas));
      const lista = (busquedas.get(ps[0].accountId) ?? []).filter((b) => normas.has(b.norm) || (palabra !== null && lleva(b.norm, palabra))).sort((a, b) => b.clics - a.clics || b.gasto - a.gasto);
      const suma = (k: 'clics' | 'gasto' | 'resultados') => lista.reduce((s, b) => s + b[k], 0);
      const conResultado = lista.filter((b) => b.resultados >= 0.5).sort((a, b) => b.resultados - a.resultados)[0];
      return { clave, accountId: ps[0].accountId, motive: ps[0].motive, palabra, ids: ps.map((p) => p.id), propuestas: Math.max(normas.size, ps.length), gastoPropuesto: ps.reduce((s, p) => s + p.gasto, 0), clics: suma('clics'), gasto: suma('gasto'), resultados: suma('resultados'), principal: conResultado ?? lista[0] ?? null, lista };
    })
    .sort((a, b) => b.gasto - a.gasto);
}

/** Medio resultado o más: excluirla quitaría leads o ventas, así que no se ofrece (ni lo acepta el servidor). */
export const daResultados = (f: Pick<Familia, 'resultados'>): boolean => f.resultados >= 0.5;

export type Juicio = { valor: 'no_excluir' | 'excluir' | 'por_comprobar' | 'sin_pruebas'; confianza: Confianza; chip: string; texto: string };

/** Qué recomienda Brain y por qué. Nunca «Confirmado: excluir»: la decisión la toma una persona. */
export function juicio(f: Pick<Familia, 'motive' | 'clics' | 'gasto' | 'resultados' | 'principal'>, media: number | null, p: Palabras, moneda: string | null): Juicio {
  if (daResultados(f)) {
    const cada = f.gasto / f.resultados;
    const barata = media === null || cada <= media * 1.5;
    const pr = f.principal;
    const dato = pr && pr.resultados >= 0.5 ? `«${pr.texto}» dio ${num(pr.resultados)} ${Math.abs(pr.resultados - 1) < 0.05 ? p.una : p.muchas} con ${num(pr.clics)} clics, a ${money(pr.gasto / pr.resultados, moneda)}.` : `La familia dio ${num(f.resultados)} ${p.muchas}.`;
    return barata
      ? { valor: 'no_excluir', confianza: 'confirmado', chip: 'Recomendado: no excluir', texto: `${dato} Excluirla quitaría ${p.muchas}.` }
      : { valor: 'por_comprobar', confianza: 'por_comprobar', chip: 'Por comprobar', texto: `${dato} Trae ${p.muchas}, pero cada una sale cara: ${money(cada, moneda)}.` };
  }
  if (f.clics < MIN_CLICS_FAMILIA) return { valor: 'sin_pruebas', confianza: 'por_comprobar', chip: 'Sin pruebas todavía', texto: `Suma ${num(f.clics)} clics. Brain espera a tener ${MIN_CLICS_FAMILIA} antes de proponer nada.` };
  if (f.motive === 'fuera_zona') return { valor: 'por_comprobar', confianza: 'por_comprobar', chip: 'Por comprobar', texto: 'Nombran otra zona. Antes de excluir, confirma que el cliente no atiende allí.' };
  if (f.motive === 'competidor') return { valor: 'por_comprobar', confianza: 'por_comprobar', chip: 'Por comprobar', texto: 'Buscan a un competidor. Salir o no ahí es una decisión del cliente, no un fallo.' };
  return { valor: 'excluir', confianza: 'probable', chip: 'Probable: excluir', texto: `${num(f.clics)} clics y ningún resultado en toda la familia.` };
}

/** Las búsquedas generales que más gastan sin un solo resultado (ni marca, ni competencia, ni ya excluidas). */
export function sinResultado<B extends BusquedaIn & { clase: string }>(lista: readonly B[], excluidas: ReadonlySet<string>): B[] {
  return lista.filter((b) => b.clase === 'generico' && b.resultados < 0.05 && b.gasto >= MIN_GASTO_BUSQUEDA && !excluidas.has(b.norm)).sort((a, b) => b.gasto - a.gasto).slice(0, MAX_SIN_RESULTADO);
}

const VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'en', 'y', 'a', 'para', 'por', 'con', 'un', 'una']);
/** Las mismas palabras en otro orden son la misma búsqueda. */
const bolsa = (s: string) => s.split(' ').filter((w) => !VACIAS.has(w)).sort().join(' ');
/** «Qué significa»: cuánto cabría esperar con esos clics y si el clic sale caro. Sin afirmar causas. */
export function queSignifica(b: BusquedaIn, antes: readonly BusquedaIn[], m: { clicsPorResultado: number | null; cpc: number | null }, p: Palabras, moneda: string | null): string {
  const igual = antes.find((x) => bolsa(x.norm) === bolsa(b.norm));
  if (igual) return `Lo mismo que «${igual.texto}».`;
  const cada = b.clics > 0 ? b.gasto / b.clics : null;
  if (cada !== null && m.cpc && cada >= m.cpc * 3) return `Cada clic cuesta ${money(cada, moneda)}, ${num(cada / m.cpc, 0)} veces la media de Búsqueda. Mira por qué se paga tanto.`;
  if (!m.clicsPorResultado) return 'Sin referencia para saber si es mala suerte.';
  const esperado = b.clics / m.clicsPorResultado;
  if (esperado < 1) return `Con ${num(b.clics)} clics aún no se sabe nada.`;
  return `Lo normal serían ${num(esperado, 0)} ${Math.round(esperado) === 1 ? p.una : p.muchas}. Mira el anuncio y la página a la que lleva.`;
}

/** Separa por moneda: importes de monedas distintas no se suman, ni se comparan, ni se ordenan juntos. Primero la que más tiene. */
export function porMoneda<T>(xs: readonly T[], moneda: (x: T) => string | null): { moneda: string | null; lista: T[] }[] {
  const g = new Map<string | null, T[]>();
  for (const x of xs) g.set(moneda(x), [...(g.get(moneda(x)) ?? []), x]);
  return [...g].map(([m, lista]) => ({ moneda: m, lista })).sort((a, b) => b.lista.length - a.lista.length || String(a.moneda).localeCompare(String(b.moneda)));
}
