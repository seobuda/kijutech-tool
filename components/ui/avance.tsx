/** Barra de avance de un trabajo. */
export function Avance({ hechos, total }: { hechos: number; total: number }) {
  return (
    <div role="progressbar" aria-label="Avance" aria-valuemin={0} aria-valuemax={total} aria-valuenow={hechos} className="h-2 overflow-hidden rounded-full bg-muted">
      <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${total ? Math.round((hechos / total) * 100) : 0}%` }} />
    </div>
  );
}
