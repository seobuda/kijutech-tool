// Módulo Google Ads · orden de la tabla de fragmentos del lote de términos (lote 6A, G6). Sin importaciones: lo usa el
// navegador (rules.ts carga node:crypto y no puede ir al cliente).

export type FragmentRow = { fragment: string; words: 1 | 2; cost: number; clicks: number; conversions: number; terms: number; list: 'no_ofrece' | 'protegido' | null };

export type FragmentSort = 'cost' | 'clicks' | 'conversions' | 'terms' | 'fragment' | 'cpl';

/** Orden de la tabla en el navegador. «cpl»: coste por conversión (sin conversiones va al final, no a cero). */
export function sortFragments(rows: FragmentRow[], by: FragmentSort, dir: 'asc' | 'desc'): FragmentRow[] {
  const k = dir === 'asc' ? 1 : -1;
  const cpl = (r: FragmentRow) => (r.conversions > 0 ? r.cost / r.conversions : null);
  return [...rows].sort((a, b) => {
    if (by === 'fragment') return k * a.fragment.localeCompare(b.fragment, 'es');
    if (by === 'cpl') {
      const x = cpl(a);
      const y = cpl(b);
      if (x === null && y === null) return b.cost - a.cost;
      if (x === null) return 1;
      if (y === null) return -1;
      return k * (x - y);
    }
    return k * (a[by] - b[by]) || b.cost - a.cost;
  });
}
