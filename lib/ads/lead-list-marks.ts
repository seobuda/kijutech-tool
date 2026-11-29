// Módulo Google Ads · marcas de la lista semanal de leads (lote 6A, U22). PURO (lo usa el navegador y las pruebas).
//
// «Guardar marcas» guarda sin cerrar; «Cerrar la lista» dice cuántos contactos quedan sin marcar. Al volver a abrir la
// pantalla, lo ya guardado manda sobre la propuesta que sale de la respuesta del cliente.
import type { InvalidReason, LeadStage } from '@/lib/ads/lead-rules';

export type ListMark = { stage: LeadStage | ''; reason: InvalidReason | '' };
type Suggestion = { good?: number[]; bad?: number[]; sale?: number[]; outOfZone?: number[]; ambiguous?: number[] };
type Item = { n: number; saved: { stage: LeadStage; invalidReason: InvalidReason | null } | null };

export function initialMarks(items: Item[], suggestion: Record<string, number[]>): Record<number, ListMark> {
  const sug = suggestion as Suggestion;
  const fromSuggestion = (n: number): ListMark =>
    sug.sale?.includes(n) ? { stage: 'venta', reason: '' } : sug.good?.includes(n) ? { stage: 'valido', reason: '' } : sug.outOfZone?.includes(n) ? { stage: 'no_valido', reason: 'fuera_zona' } : sug.bad?.includes(n) ? { stage: 'no_valido', reason: 'otro' } : { stage: '', reason: '' };
  return Object.fromEntries(items.map((i) => [i.n, i.saved ? { stage: i.saved.stage, reason: i.saved.invalidReason ?? '' } : fromSuggestion(i.n)]));
}

/** Contactos de la lista sin marca puesta (lo que dice «Cerrar la lista (quedan N sin marcar)»). */
export function unmarkedCount(items: { n: number }[], marks: Record<number, ListMark>): number {
  return items.filter((i) => !marks[i.n]?.stage).length;
}

/** Lo que se manda al servidor: solo los contactos con etapa elegida. */
export function pickedMarks(marks: Record<number, ListMark>): { n: number; stage: string; invalidReason: string | null }[] {
  return Object.entries(marks)
    .filter(([, m]) => m.stage)
    .map(([n, m]) => ({ n: Number(n), stage: m.stage as string, invalidReason: m.stage === 'no_valido' ? m.reason || 'otro' : null }));
}
