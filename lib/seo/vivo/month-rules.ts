// SEO · meses de Search Console (SEO v2, 26 dic 2026). PURO.
// La descarga del histórico guarda como 0 los días que Google devuelve vacíos (propiedad dada de alta después). Una web con
// Search Console tiene impresiones: un mes entero con 0 impresiones es «sin datos», nunca «cero visitas».
export type GscMonth = { month: string; clicks: number; impressions: number };

export function monthsWithData(rows: GscMonth[]): GscMonth[] {
  return rows.filter((r) => r.impressions > 0);
}
