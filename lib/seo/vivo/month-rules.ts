// SEO · meses de Search Console (SEO v2, 26 dic 2026). PURO.
// La descarga del histórico guarda como 0 los días que Google devuelve vacíos (propiedad dada de alta después). Una web con
// Search Console tiene impresiones: un mes entero con 0 impresiones es «sin datos», nunca «cero visitas».
export type GscMonth = { month: string; clicks: number; impressions: number };

/** Propiedades que se pueden sumar: si hay alguna de dominio, solo esas (ya contienen las de prefijo). */
export function countableProperties<T extends { kind: string }>(props: T[]): T[] {
  const d = props.filter((p) => p.kind === 'dominio');
  return d.length ? d : props;
}

/** Primer y último día con datos de una fuente. Nulo: no se sabe. */
export type Cobertura = { desde: string | null; hasta: string | null };
export const cubre = (c: Cobertura, desde: string, hasta: string): boolean => c.desde !== null && c.hasta !== null && c.desde <= desde && c.hasta >= hasta;

export function monthsWithData(rows: GscMonth[]): GscMonth[] {
  return rows.filter((r) => r.impressions > 0);
}
