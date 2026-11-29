// Google Ads · lectura de cifras escritas a la española (U1 de la revisión del 29 nov). Función pura, sin dependencias:
// la usan los formularios del navegador (acuerdo, factura del cierre de mes, valor de una venta) y las pruebas.
//
// Reglas, en este orden:
// - «1.500», «12.000.000», «1.500,25» → punto de millar (grupos de 3 cifras exactas) y coma decimal.
// - «23,5», «0,5», «,5»            → coma decimal.
// - «1500», «1500.25», «1.5»       → número normal (un único punto que NO forma grupos de 3 es decimal).
// - Se toleran espacios y el símbolo € o %; vacío o cualquier otra cosa → null (nunca NaN ni 0 inventado).
// Ambigüedad conocida: «1.500» es mil quinientos (no 1,5) y «1,500» es uno coma cinco. Por eso los formularios enseñan
// debajo del campo el valor interpretado («= 1.500,00 €»).

// Un primer grupo que empieza por 0 nunca es un millar: «0.500» = 0,5 (copiado de una hoja en inglés), no 500.
const THOUSANDS = /^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/;
const COMMA_DECIMAL = /^\d*,\d+$|^\d+,?$/;
const DOT_DECIMAL = /^\d*\.\d+$|^\d+\.?$/;

export function parseEsNumber(input: string | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  let t = String(input).replace(/[\s €%]/g, '');
  if (!t) return null;
  let sign = 1;
  if (t.startsWith('-')) {
    sign = -1;
    t = t.slice(1);
  }
  let norm: string | null = null;
  if (THOUSANDS.test(t)) norm = t.replace(/\./g, '').replace(',', '.');
  else if (COMMA_DECIMAL.test(t)) norm = t.replace(',', '.');
  else if (DOT_DECIMAL.test(t)) norm = t;
  if (norm === null || norm === '.' || norm === '') return null;
  const n = Number(norm.endsWith('.') ? norm.slice(0, -1) : norm);
  return Number.isFinite(n) ? sign * n : null;
}

/** Para volver a poner un número guardado en un campo de texto sin que se relea mal (1.255 no debe leerse 1255). */
export function toEsInput(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  return String(v).replace('.', ',');
}

/** Cifra con punto de millar siempre (también en 4 cifras: es-ES no agrupa «1500») y coma decimal. */
export function formatEs(v: number, minDecimals = 0, maxDecimals = 2): string {
  const neg = v < 0;
  let [int, dec = ''] = Math.abs(v).toFixed(maxDecimals).split('.');
  while (dec.length > minDecimals && dec.endsWith('0')) dec = dec.slice(0, -1);
  int = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-' : ''}${int}${dec ? `,${dec}` : ''}`;
}

/** Texto de «valor interpretado» bajo el campo: «= 1.500,00 €», «= 23,5 %», «= 12». */
export function esEcho(v: number | null, kind: 'money' | 'pct' | 'num', currency?: string | null): string {
  if (v === null) return '';
  if (kind === 'money') {
    const cur = !currency || currency === 'EUR' ? '€' : currency;
    return `= ${formatEs(v, 2, 2)} ${cur}`;
  }
  return kind === 'pct' ? `= ${formatEs(v, 0, 4)} %` : `= ${formatEs(v, 0, 4)}`;
}
