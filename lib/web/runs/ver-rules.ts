// Módulo Web · qué ha empeorado a la vista entre el antes y el después (1 ene 2027). Puro, sin base de datos.
import type { PaginaVista, TextoIlegible } from '@/lib/core/capabilities';

/** Las cifras de una captura: lo que queda cuando la imagen se borra. */
export type Cifras = Pick<PaginaVista, 'ilegibles' | 'pesoKb' | 'saltos' | 'lcpMs'> & { entera?: boolean };
/** Cuántas páginas de un trabajo se miran: Google tarda hasta un minuto en cada una. */
export const MAX_VISTAS = 3;
/** Lo que se espera por una captura. Después se sigue sin ella y se dice. */
export const ESPERA_MS = 3 * 60_000;

// Por su texto y sus colores: al añadir una sección, todo lo de debajo cambia de sitio y parecería nuevo.
const clave = (t: TextoIlegible) => `${t.texto.toLowerCase()}|${t.color}|${t.fondo}`;
export function ilegiblesNuevos(antes: Cifras | null, despues: Cifras | null): TextoIlegible[] {
  // Sin un antes con el que comparar no se sabe qué es de ahora.
  if (!antes?.ilegibles || !despues?.ilegibles) return [];
  const habia = new Set(antes.ilegibles.map(clave));
  const vistos = new Set<string>();
  return despues.ilegibles.filter((t) => !habia.has(clave(t)) && !vistos.has(clave(t)) && vistos.add(clave(t)));
}
/** Lo que Brain no ha podido, junto cuando se repite: 38 tarjetas con la misma frase son un solo aviso. Lo que pide algo a alguien va suelto. */
export function porMotivo<T extends { estado: string; motivo: string | null; elige: boolean; tocada: boolean }>(cs: T[], desde = 3): { sueltas: T[]; grupos: { motivo: string; paginas: T[] }[] } {
  const m = new Map<string, T[]>();
  for (const c of cs) if (c.estado === 'manual' && c.motivo && !c.elige && !c.tocada) m.set(c.motivo, [...(m.get(c.motivo) ?? []), c]);
  const grupos = [...m].filter(([, v]) => v.length >= desde).map(([motivo, paginas]) => ({ motivo, paginas })).sort((a, b) => b.paginas.length - a.paginas.length);
  const dentro = new Set(grupos.flatMap((g) => g.paginas));
  return { sueltas: cs.filter((c) => !dentro.has(c)), grupos };
}
const mb = (kb: number) => `${(kb / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
/** Lo que una persona tiene que mirar. Los segundos no avisan: entre dos medidas iguales ya bailan. */
export function avisosDe(antes: Cifras | null, despues: Cifras | null): string[] {
  if (!antes || !despues) return [];
  const malos = ilegiblesNuevos(antes, despues);
  const out: string[] = [];
  if (malos.length) {
    const t = malos.find((x) => x.texto)?.texto;
    out.push(`${t ? `«${t.length > 60 ? `${t.slice(0, 59).trimEnd()}…` : t}»` : 'Un texto'} se confunde con el fondo${malos.length > 1 ? `, y ${malos.length - 1} ${malos.length === 2 ? 'texto más' : 'textos más'}` : ''}.`);
  }
  if (antes.pesoKb && despues.pesoKb && despues.pesoKb - antes.pesoKb > 500 && despues.pesoKb > antes.pesoKb * 1.2) out.push(`La página pesa más: de ${mb(antes.pesoKb)} a ${mb(despues.pesoKb)}.`);
  if (antes.saltos !== null && despues.saltos !== null && despues.saltos > 0.1 && despues.saltos - antes.saltos > 0.08) out.push('La página da más saltos al cargar.');
  return out;
}

/** Cuánto puede cambiar de media un punto entre dos capturas iguales (compresión de la imagen). */
const RUIDO = 6;
/** Primera fila en que dos capturas del mismo ancho dejan de ser iguales; nulo si no cambia nada. Datos RGBA. */
export function primeraFilaDistinta(a: ArrayLike<number>, b: ArrayLike<number>, ancho: number): number | null {
  const fila = ancho * 4;
  const altoA = Math.floor(a.length / fila), altoB = Math.floor(b.length / fila);
  for (let y = 0; y < Math.min(altoA, altoB); y++) {
    let s = 0;
    for (let i = y * fila; i < (y + 1) * fila; i++) s += Math.abs(a[i] - b[i]);
    if (s / fila >= RUIDO) return y;
  }
  return altoA === altoB ? null : Math.min(altoA, altoB);
}
