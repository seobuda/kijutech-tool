// Google Ads · Planificación · ensayo de cambios (ADS-17-EXECUI, 17 dic 2026): presentación del resultado y de la
// comparación. Sin estado ni red: recibe lo que devolvió el motor de vista previa y lo pinta. Se mide en las pruebas.
// No hay botón de aplicar: el ensayo enseña el antes/después, los pasos a mano y la vuelta atrás ensayada.
import type React from 'react';
import { Badge } from '@/components/ui/page';
import type { RehearsalDiff, RehearsalResult } from '@/lib/ads/preview/contract';

export type OkResult = Extract<RehearsalResult, { ok: true }>;

const MODE_TONE: Record<OkResult['mode'], 'success' | 'info' | 'danger' | 'neutral'> = { api: 'success', manual: 'info', bloqueado: 'danger', sin_cambios: 'neutral' };
const RISK_TONE = (r: string): 'neutral' | 'warning' | 'danger' => (r === 'R3' || r === 'RC' ? 'danger' : r === 'R2' ? 'warning' : 'neutral');
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${String(Math.abs(n)).replace('.', ',')} %`;

export function SourceBadge({ source }: { source: OkResult['source'] }) {
  return source === 'ejemplo' ? <Badge tone="brand">Ejemplo ficticio</Badge> : <Badge tone="neutral">Esta cuenta</Badge>;
}

function DiffTable({ rows, label }: { rows: RehearsalDiff[]; label: string }) {
  if (!rows.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" aria-label={label}>
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="py-1 pr-2 font-medium">Qué</th>
            <th className="pr-2 font-medium">Antes</th>
            <th className="pr-2 font-medium">Después</th>
            <th className="text-right font-medium">Cambio</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d, i) => (
            <tr key={`${d.entityName}-${d.fieldLabel}-${i}`} className="border-t align-top">
              <td className="py-1 pr-2">
                {d.fieldLabel}
                <span className="block text-xs text-muted-foreground">{d.entityName}</span>
              </td>
              <td className="pr-2 tabular-nums">{d.before}</td>
              <td className="pr-2 font-medium tabular-nums">{d.after}</td>
              <td className="text-right tabular-nums">{d.deltaPct === null ? '—' : signed(d.deltaPct)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Un ensayo: modo y riesgo, antes/después, motivos, pasos a mano, evidencia y vuelta atrás ensayada. */
export function ResultCard({ r, actions }: { r: OkResult; actions?: React.ReactNode }) {
  const blocking = r.issues.filter((i) => i.severity === 'error');
  const warnings = r.issues.filter((i) => i.severity === 'aviso');
  return (
    <article aria-label={`Ensayo ${r.ref}`} data-ensayo={r.ref} className="space-y-3 rounded-lg border p-3 text-sm">
      <header className="flex flex-wrap items-center gap-2">
        <Badge tone={MODE_TONE[r.mode]}>{r.modeLabel}</Badge>
        <Badge tone={RISK_TONE(r.risk)}>{r.risk}</Badge>
        <SourceBadge source={r.source} />
        <span className="min-w-0 font-medium">
          {r.technique} · {r.techniqueTitle}
        </span>
        <span className="text-xs text-muted-foreground">{r.campaignName}</span>
        {actions && <span className="ml-auto flex gap-2">{actions}</span>}
      </header>

      {r.proposalTitle && <p className="text-xs text-muted-foreground">Propuesta: {r.proposalTitle}</p>}

      <DiffTable rows={r.diffs} label={`Antes y después del ensayo ${r.ref}`} />

      {blocking.length > 0 && (
        <ul className="space-y-1 rounded-md border border-destructive/40 bg-destructive-soft p-2 text-destructive">
          {blocking.map((i) => (
            <li key={i.message}>{i.message}</li>
          ))}
        </ul>
      )}

      <details>
        <summary className="cursor-pointer text-muted-foreground">Por qué este modo ({r.reasons.length + warnings.length})</summary>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {r.reasons.map((x) => (
            <li key={x}>{x}</li>
          ))}
          {warnings.map((i) => (
            <li key={i.message}>Aviso: {i.message}</li>
          ))}
        </ul>
      </details>

      {r.manualSteps.length > 0 && r.mode !== 'bloqueado' && (
        <details>
          <summary className="cursor-pointer text-muted-foreground">Pasos en Google Ads ({r.manualSteps.length})</summary>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            {r.manualSteps.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
        </details>
      )}

      {r.previousSchedules.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Copia del horario anterior: {r.previousSchedules.map((p) => `${p.campaignName}: ${p.slots.join(' · ')}`).join(' / ')}
        </p>
      )}

      {r.evidence.length > 0 && (
        <details>
          <summary className="cursor-pointer text-muted-foreground">Evidencia de la revisión ({r.evidence.length})</summary>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-xs">
            {r.evidence.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </details>
      )}

      <div className="rounded-md bg-muted/40 p-2">
        <p className="font-medium">
          Vuelta atrás{' '}
          {r.revert.check ? <Badge tone={r.revert.check.restores ? 'success' : 'danger'}>{r.revert.check.restores ? 'deja todo como estaba' : 'no lo deja igual'}</Badge> : <Badge tone="neutral">{r.revert.kind === 'no_reversible' ? 'no reversible' : 'a mano'}</Badge>}
        </p>
        <p className="text-xs text-muted-foreground">{r.revert.text}</p>
        {r.revert.check && r.revert.check.diffs.length > 0 && (
          <details className="mt-1">
            <summary className="cursor-pointer text-xs text-muted-foreground">Ensayo de la vuelta atrás · {r.revert.check.modeLabel}</summary>
            <div className="mt-1">
              <DiffTable rows={r.revert.check.diffs} label={`Vuelta atrás del ensayo ${r.ref}`} />
            </div>
          </details>
        )}
      </div>
    </article>
  );
}

/** Comparación de hasta tres ensayos, lado a lado. Sin red: compara lo que ya devolvió el motor. */
export function CompareTable({ results }: { results: OkResult[] }) {
  if (results.length < 2) return null;
  const main = (r: OkResult) => (r.diffs[0] ? `${r.diffs[0].fieldLabel}: ${r.diffs[0].before} → ${r.diffs[0].after}${r.diffs.length > 1 ? ` (+${r.diffs.length - 1})` : ''}` : 'sin cambios');
  const rows: [string, (r: OkResult) => React.ReactNode][] = [
    ['Datos', (r) => <SourceBadge source={r.source} />],
    ['Técnica', (r) => `${r.technique} · ${r.techniqueTitle}`],
    ['Campaña', (r) => r.campaignName],
    ['Modo', (r) => <Badge tone={MODE_TONE[r.mode]}>{r.modeLabel}</Badge>],
    ['Riesgo', (r) => <Badge tone={RISK_TONE(r.risk)}>{r.risk}</Badge>],
    ['Cambio', main],
    ['Barreras', (r) => r.issues.filter((i) => i.severity === 'error').length || '—'],
    ['Vuelta atrás', (r) => (r.revert.check ? (r.revert.check.restores ? 'deja todo igual' : 'no lo deja igual') : r.revert.kind === 'no_reversible' ? 'no reversible' : 'a mano')]
  ];
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm" aria-label="Comparar ensayos">
        <thead className="bg-muted text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">
              <span className="sr-only">Campo</span>
            </th>
            {results.map((r) => (
              <th key={r.ref} className="px-3 py-2 font-medium">
                {r.ref}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, cell]) => (
            <tr key={label} className="border-t align-top">
              <th scope="row" className="px-3 py-1.5 text-left text-xs font-medium text-muted-foreground">
                {label}
              </th>
              {results.map((r) => (
                <td key={r.ref} className="px-3 py-1.5">
                  {cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
