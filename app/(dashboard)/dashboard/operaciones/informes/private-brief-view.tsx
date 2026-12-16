import type { BriefRow } from '@/lib/operaciones/private-brief-core';

const status: Record<BriefRow['status'], string> = {
  closed: 'Cierre recibido',
  missing: 'Sin cierre',
  excused: 'Ausencia prevista',
  unavailable: 'Fuente no disponible',
};

function spanishDate(date: string) {
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', dateStyle: 'medium' }).format(new Date(date + 'T12:00:00Z'));
}

export function PrivateBriefView({ brief }: { brief: { date: string; rows: BriefRow[] } }) {
  return (
    <section aria-labelledby="private-brief-title" className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="private-brief-title" className="text-sm font-semibold">Cierres del equipo</h3>
        <time dateTime={brief.date} className="text-xs text-muted-foreground">{spanishDate(brief.date)}</time>
      </div>
      <ul className="divide-y">
        {brief.rows.map((row) => (
          <li key={row.personId} className="space-y-1 py-2 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium">{row.name}</span>
              <span className="text-xs text-muted-foreground">{status[row.status]}{row.workDate && ' · ' + spanishDate(row.workDate)}</span>
            </div>
            {row.summary && <p className="whitespace-pre-wrap break-words">{row.summary}</p>}
            {row.decision && <p className="break-words font-medium">{row.decision}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
