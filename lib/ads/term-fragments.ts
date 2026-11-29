// Módulo Google Ads · vista «fragmentos» del lote de términos (lote 6A, G6 de docs/ads/REVISION-FABLE-29NOV.md). PURO: sin
// red ni base de datos, para que las pruebas usen la misma cuenta que la pantalla.
//
// Tabla de fragmentos de 1 y 2 palabras con su gasto, clics, conversiones y cuántos términos los contienen. La regla de
// n-gramas solo propone los que pasan el umbral; aquí se ven todos (los de más gasto), que es donde una persona ve patrones
// que la regla no. Cada término cuenta una vez por fragmento (aunque el fragmento salga dos veces en él). Sin IA.
import { ngrams } from '@/lib/ads/term-rules';

import type { FragmentRow } from '@/lib/ads/fragment-sort';

export type { FragmentRow };
export type FragmentTable = { rows: FragmentRow[]; total: number; shown: number; termCount: number };

const r2 = (v: number) => Math.round(v * 100) / 100;

/** `lists`: valores normalizados de las listas de la cuenta (para marcar los fragmentos que ya están en una). */
export function fragmentTable(terms: { termNorm: string; cost: number; clicks: number; conversions: number }[], lists: { kind: string; valueNorm: string }[] = [], limit = 200): FragmentTable {
  const acc = new Map<string, { cost: number; clicks: number; conversions: number; terms: number }>();
  for (const t of terms) {
    if (!t.termNorm) continue;
    for (const g of ngrams(t.termNorm, 2)) {
      const e = acc.get(g) ?? { cost: 0, clicks: 0, conversions: 0, terms: 0 };
      e.cost += t.cost;
      e.clicks += t.clicks;
      e.conversions += t.conversions;
      e.terms += 1;
      acc.set(g, e);
    }
  }
  const listOf = (g: string): FragmentRow['list'] => {
    const hit = lists.find((l) => l.valueNorm === g);
    return hit && (hit.kind === 'no_ofrece' || hit.kind === 'protegido') ? hit.kind : null;
  };
  const all = [...acc.entries()]
    .map(([fragment, e]) => ({ fragment, words: (fragment.includes(' ') ? 2 : 1) as 1 | 2, cost: r2(e.cost), clicks: e.clicks, conversions: r2(e.conversions), terms: e.terms, list: listOf(fragment) }))
    // Lo que se repite es lo que enseña un patrón: un fragmento de un solo término ya está en la lista de términos.
    .filter((r) => r.terms >= 2)
    .sort((a, b) => b.cost - a.cost || b.terms - a.terms || a.fragment.localeCompare(b.fragment, 'es'));
  const rows = all.slice(0, Math.max(1, limit));
  return { rows, total: all.length, shown: rows.length, termCount: terms.length };
}
