/** Con la medición rota la nota habla de otras acciones («sin datos para afirmar»), no del fallo: no se enseña. */
export const notaMedicion = (r: { measurement: string; measurementNote: string | null } | null | undefined): string | null =>
  r && r.measurement !== 'rota' ? r.measurementNote : null;

export function MeasurementHelp({ note }: { note?: string | null }) {
  return (
    <details className="min-w-0 max-w-full">
      <summary className="cursor-pointer font-medium text-brand underline underline-offset-2">Ver medición</summary>
      <div className="mt-2 max-w-prose space-y-2 break-words rounded-lg border bg-card p-3 text-foreground">
        <p>Brain necesita comprobar que Google Ads registra bien las conversiones antes de preparar cambios.</p>
        {note && <p className="text-muted-foreground">{note}</p>}
        <p>Compara los resultados reales con las conversiones de Google Ads en las mismas fechas. Si faltan datos o las cifras no cuadran, pide al responsable de medición que revise el seguimiento.</p>
        <p>Puedes seguir revisando oportunidades sin aplicar cambios.</p>
      </div>
    </details>
  );
}
