// Módulo Web · textos con enlaces y negritas: la IA ve marcas numeradas en lugar de etiquetas. PURO.
import { esc } from '@/lib/web/habilidades/comun';
import { decodificar } from '@/lib/web/runs/rules';

const TROZO = /<[^>]+>|\[\/?[a-z]\w*[-_][^\]]*\]/gi;
export const MARCA = /⟦\d+⟧/g;
/** El texto sin etiquetas: cada una queda como una marca numerada, y la IA nunca ve ni escribe una dirección. */
export function marcar(html: string): { texto: string; etiquetas: string[] } {
  const etiquetas: string[] = [];
  const texto = decodificar(html.replace(TROZO, (t) => `⟦${etiquetas.push(t)}⟧`)).replace(/\s+/g, ' ').trim();
  return { texto, etiquetas };
}
export const desmarcar = (texto: string, etiquetas: string[]) => texto.split(/(⟦\d+⟧)/).map((x) => (/^⟦\d+⟧$/.test(x) ? etiquetas[Number(x.slice(1, -1)) - 1] ?? '' : esc(x))).join('');
export const sinMarcas = (s: string) => s.replace(MARCA, '').replace(/\s+/g, ' ').trim();
