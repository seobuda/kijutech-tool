const SOURCES = ['estructura', 'cambios', 'metricas'] as const;
const LABEL: Record<(typeof SOURCES)[number], string> = { estructura: 'estructura', cambios: 'cambios', metricas: 'métricas' };
const validDate = (d: unknown): d is Date => d instanceof Date && Number.isFinite(d.getTime());

export function refreshStatus(rows: { source: string; lastOkAt: Date | null; lastError: string | null }[], since: Date): { done: boolean; message: string } {
  if (!validDate(since)) return { done: false, message: 'No se puede comprobar la actualización porque la fecha de referencia no es válida.' };
  const list = Array.isArray(rows) ? rows : [];
  const pending: string[] = [], failed: string[] = [];
  for (const source of SOURCES) {
    const matches = list.filter(r => r && r.source === source);
    if (matches.length !== 1) { pending.push(LABEL[source]); continue; }
    const { lastOkAt, lastError } = matches[0];
    if (typeof lastError === 'string' && lastError.trim() !== '') failed.push(LABEL[source]);
    else if (lastError !== null && lastError !== undefined && typeof lastError !== 'string') failed.push(LABEL[source]);
    else if (!validDate(lastOkAt) || lastOkAt.getTime() < since.getTime()) pending.push(LABEL[source]);
  }
  if (!pending.length && !failed.length) {
    return { done: true, message: 'Lecturas completadas. Google puede tardar en reflejar cambios. Verifica la acción en el historial. Auditoría y términos se actualizan aparte.' };
  }
  const parts: string[] = [];
  if (failed.length) parts.push(`Con error ${failed.join(', ')}.`);
  if (pending.length) parts.push(`Pendiente ${pending.join(', ')}.`);
  return { done: false, message: `Actualización incompleta. ${parts.join(' ')} Revisa más tarde antes de dar los datos por actualizados.` };
}
