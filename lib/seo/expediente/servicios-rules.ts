// SEO · la lista de servicios de un cliente (30 dic 2026; docs/seo/CONTEXTO-Y-PAGINAS.md §4.5). PURO.
// «Escaleras a medida (voladas, de chapa plegada, exteriores)» es un servicio con sus variantes: cortarlo por todas las comas dejaba
// «exteriores)» como si fuera un servicio, y cualquier artículo que dijera «exterior» colgaba de él.
import { normText } from '@/lib/seo/expediente/rules';

const limpia = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s*•·\-–.,;]+/, '').replace(/^(y|e|i)\s+(?=\p{L}{3,})/iu, '').replace(/[\s.,;]+$/, '').trim();

/** Trozos en crudo: por comas, puntos y comas, «·» o líneas, menos dentro de un paréntesis. Uno sin cerrar acaba con su línea. */
export function trozosDe(texto: string): string[] {
  const out: string[] = [];
  for (const linea of texto.split(/\r?\n/)) {
    let dentro = 0;
    let cur = '';
    for (const c of linea) {
      if (c === '(') dentro++;
      else if (c === ')') dentro = Math.max(0, dentro - 1);
      if (!dentro && /[,;·•]/.test(c)) {
        out.push(cur);
        cur = '';
      } else cur += c;
    }
    out.push(cur);
  }
  return out;
}
export const cortaServicios = (texto: string): string[] => trozosDe(texto).map(limpia).filter((x) => x.length >= 2);

const abre = (s: string) => (s.match(/\(/g)?.length ?? 0) - (s.match(/\)/g)?.length ?? 0);
/** Lo que se guardó cortado dentro de un paréntesis vuelve a su sitio. Si el paréntesis no se cierra nunca, no se junta nada. */
export function recomponeServicios(lista: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lista.length; i++) {
    let s = lista[i];
    if (abre(s) > 0) {
      const fin = lista.findIndex((_, j) => j > i && abre(lista.slice(i, j + 1).join(', ')) <= 0);
      if (fin > 0) {
        s = lista.slice(i, fin + 1).join(', ');
        i = fin;
      }
    }
    out.push(s);
  }
  return out;
}

const base = (s: string) => limpia(s.replace(/\([^()]*\)?/g, ' ').replace(/[()]/g, ' '));

/** Los servicios de verdad: la lista recompuesta y sin sus variantes ni repetidos. El orden (la prioridad del cliente) se conserva. */
export function serviciosDe(valor: unknown, max = 20): string[] {
  const lista = Array.isArray(valor) ? recomponeServicios(valor.map(String)) : typeof valor === 'string' ? cortaServicios(valor) : [];
  const out = new Map<string, string>();
  for (const s of lista.map(base)) if (normText(s).length >= 3 && !out.has(normText(s))) out.set(normText(s), s);
  return [...out.values()].slice(0, max);
}

/**
 * Lo que va entre paréntesis de cada servicio, con su nombre delante: «Escaleras a medida (exteriores)» → «Escaleras exteriores».
 * Solo sirven para reconocer de qué trata una página: no son servicios que necesiten la suya.
 */
export function variantesDe(valor: unknown): Record<string, string[]> {
  const lista = Array.isArray(valor) ? recomponeServicios(valor.map(String)) : typeof valor === 'string' ? cortaServicios(valor) : [];
  const out: Record<string, string[]> = {};
  for (const s of lista) {
    const nombre = base(s);
    const cabeza = nombre.split(' ')[0] ?? '';
    const raiz = normText(cabeza).slice(0, 6);
    if (raiz.length < 3) continue;
    const suyas = [...s.matchAll(/\(([^()]*)\)?/g)].flatMap((m) => cortaServicios(m[1])).filter((x) => !/^(etc|entre otr)/i.test(x));
    if (suyas.length) out[nombre] = suyas.map((x) => (normText(x).split(' ').some((w) => w.startsWith(raiz)) ? x : `${cabeza} ${x}`));
  }
  return out;
}
