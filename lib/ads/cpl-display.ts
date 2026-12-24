// Google Ads · cómo se enseña el CPL y las cifras que pueden faltar (U4 de la revisión del 29 nov). Funciones puras, sin
// dependencias: las usan Cartera (componente de cliente), la ficha de la cuenta y Hoy, y las pruebas.
//
// El principio es el del motor: «cero» y «sin dato» no son lo mismo.
//  - Con gasto y 0 conversiones en 30 días: «sin leads · 800 € gastados», en rojo, y es lo PEOR al ordenar por CPL.
//  - Sin gasto ni conversiones: «sin datos» (no hay nada que medir).
//  - Cuenta sin comprobar (fuentes caídas o días sin completar): un 0 no es un 0 → «—» y «sin comprobar» a la vista.
//    Si la cifra es mayor que 0, se enseña pero con «sin comprobar» debajo (puede estar atrasada).

export type CplCell =
  | { kind: 'cpl'; value: number; ratio: number | null; unchecked: boolean }
  | { kind: 'sin_leads'; spent: number }
  | { kind: 'sin_datos' }
  | { kind: 'no_comprobado'; spent: number };

export type CplInput = { checked: boolean; cpl30: number | null; cost30: number; conv30: number; target: { value: number } | null };

export function cplCell(r: CplInput): CplCell {
  if (r.conv30 > 0 && r.cpl30 !== null) return { kind: 'cpl', value: r.cpl30, ratio: r.target && r.target.value > 0 ? r.cpl30 / r.target.value : null, unchecked: !r.checked };
  if (!r.checked) return { kind: 'no_comprobado', spent: r.cost30 };
  if (r.cost30 > 0) return { kind: 'sin_leads', spent: r.cost30 };
  return { kind: 'sin_datos' };
}

/** Valor para ordenar de peor (mayor) a mejor: gastar sin leads va primero, por gasto; luego el CPL frente a su objetivo. */
export function cplSortValue(c: CplCell): number {
  switch (c.kind) {
    case 'sin_leads':
      return 1e12 + c.spent;
    case 'cpl':
      return c.ratio ?? c.value;
    case 'no_comprobado':
      return -1;
    case 'sin_datos':
      return -2;
  }
}

/** Texto, tono y nota de la celda. `money` formatea en la moneda de la cuenta; una tienda se lee en ventas. */
export function cplText(c: CplCell, money: (v: number) => string, tienda = false): { text: string; tone: 'danger' | 'neutral' | 'muted'; note: string | null } {
  switch (c.kind) {
    case 'cpl':
      return { text: money(c.value), tone: 'neutral', note: c.unchecked ? 'sin comprobar' : null };
    case 'sin_leads':
      return { text: `sin ${tienda ? 'ventas' : 'leads'} · ${money(c.spent)} gastados`, tone: 'danger', note: null };
    case 'sin_datos':
      return { text: 'sin datos', tone: 'muted', note: null };
    case 'no_comprobado':
      return { text: '—', tone: 'muted', note: c.spent > 0 ? `sin comprobar · ${money(c.spent)} gastados` : 'sin comprobar' };
  }
}

/** Cifra de una cuenta que puede estar sin comprobar: un 0 sin comprobar es «—»; lo demás, con la nota si no se comprobó. */
export function checkedCount(value: number, checked: boolean, fmt: (v: number) => string = String): { text: string; note: string | null } {
  if (!checked && value === 0) return { text: '—', note: 'sin comprobar' };
  return { text: fmt(value), note: checked ? null : 'sin comprobar' };
}
