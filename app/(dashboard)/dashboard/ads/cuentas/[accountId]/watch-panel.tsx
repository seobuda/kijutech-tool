// Google Ads · Resumen de la cuenta · «Vigilancia de la cuenta» (3 dic 2026, pedido de Enric). Las comprobaciones que el
// módulo hace solo en cada descarga (página de destino caída con gasto, medición rota, ritmo de gasto…), arriba y a la
// vista, junto a «En pocas palabras». Antes era el plegado «Reglas» al final de la página.
//  - Un donut con el reparto: con problema (rojo), sin comprobar (naranja) y bien (verde). El color nunca va solo: cada
//    tramo tiene su cifra y su palabra en la leyenda.
//  - La lista, por gravedad: primero los problemas, luego lo no comprobado, luego lo que va bien. A la vista, las 3
//    primeras; el resto se despliega dentro de la tarjeta con su propio scroll (no alarga la página).
// Presentación pura (sin consultas): recibe las reglas ya evaluadas de `accountDetail`.
import { CircleAlert, CircleCheck, CircleHelp, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { when } from '@/lib/ads/format';
import { Panel } from '../../_ui/panel';

export type WatchRule = { rule: string; label: string; outcome: string; reason: string | null; at: string };
type Level = 'mal' | 'sin_comprobar' | 'bien';

const LEVEL_OF = (outcome: string): Level => (outcome === 'hallazgo' ? 'mal' : outcome === 'ok' ? 'bien' : 'sin_comprobar');
const ORDER: Record<Level, number> = { mal: 0, sin_comprobar: 1, bien: 2 };
const WORD: Record<Level, string> = { mal: 'con problema', sin_comprobar: 'sin comprobar', bien: 'bien' };
const TEXT: Record<Level, string> = { mal: 'text-destructive', sin_comprobar: 'text-warning-strong', bien: 'text-success' };
const DOT: Record<Level, string> = { mal: 'bg-destructive', sin_comprobar: 'bg-warning-strong', bien: 'bg-success' };
const ICON: Record<Level, React.ReactNode> = {
  mal: <CircleAlert className="size-4 text-destructive" aria-hidden />,
  sin_comprobar: <CircleHelp className="size-4 text-warning-strong" aria-hidden />,
  bien: <CircleCheck className="size-4 text-success" aria-hidden />
};
/** Comprobaciones a la vista antes de «Ver todas». */
export const WATCH_VISIBLE = 3;

/** Reparto y orden (puro): problemas, sin comprobar y bien. */
export function watchSummary(rules: WatchRule[]) {
  const sorted = rules.map((r) => ({ ...r, level: LEVEL_OF(r.outcome) })).sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  const counts: Record<Level, number> = { mal: 0, sin_comprobar: 0, bien: 0 };
  for (const r of sorted) counts[r.level]++;
  return { sorted, counts, total: sorted.length };
}

function Donut({ counts, total }: { counts: Record<Level, number>; total: number }) {
  const R = 30;
  const C = 2 * Math.PI * R;
  let offset = 0;
  const arcs = (['mal', 'sin_comprobar', 'bien'] as const)
    .filter((l) => counts[l] > 0)
    .map((l) => {
      const len = (counts[l] / total) * C;
      const arc = { l, len, offset };
      offset += len;
      return arc;
    });
  return (
    <svg viewBox="0 0 80 80" className="size-24 shrink-0" role="img" aria-label={`${total} comprobaciones: ${counts.mal} con problema, ${counts.sin_comprobar} sin comprobar y ${counts.bien} bien`}>
      <circle cx="40" cy="40" r={R} fill="none" strokeWidth="10" className="stroke-muted" />
      {arcs.map((a) => (
        <circle key={a.l} cx="40" cy="40" r={R} fill="none" strokeWidth="10" stroke="currentColor" className={TEXT[a.l]} strokeDasharray={`${Math.max(0, a.len - 1.5)} ${C}`} strokeDashoffset={-a.offset} transform="rotate(-90 40 40)" />
      ))}
      <text x="40" y="38" textAnchor="middle" className="fill-foreground text-[18px] font-semibold tabular-nums">
        {total}
      </text>
      <text x="40" y="50" textAnchor="middle" className="fill-muted-foreground text-[7px]">
        comprobaciones
      </text>
    </svg>
  );
}

function Row({ r }: { r: WatchRule & { level: Level } }) {
  return (
    <li className="flex items-start gap-2 py-1.5 text-sm">
      <span className="mt-0.5 shrink-0">{ICON[r.level]}</span>
      <span className="min-w-0 flex-1">
        <span className={cn(r.level === 'mal' && 'font-medium')}>{r.label}</span>
        <span className={cn('ml-1.5 text-xs', TEXT[r.level])}>{WORD[r.level]}</span>
        {r.reason && r.level !== 'bien' && <span className="block text-xs text-muted-foreground">{r.reason}</span>}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">{when(r.at)}</span>
    </li>
  );
}

export function WatchPanel({ rules }: { rules: WatchRule[] }) {
  const { sorted, counts, total } = watchSummary(rules);
  const first = sorted.slice(0, WATCH_VISIBLE);
  const rest = sorted.slice(WATCH_VISIBLE);
  return (
    <div id="reglas" className="scroll-mt-32">
      <Panel
        title="Vigilancia de la cuenta"
        icon={<ShieldCheck />}
        help="Lo que la herramienta comprueba sola después de cada descarga: la página de destino, la medición, el gasto, las campañas paradas… «Con problema» = ha encontrado algo y está en los hallazgos. «Sin comprobar» = faltan datos sanos o días completos: no afirma nada, y eso no es «todo bien»."
      >
        {total === 0 ? (
          <p className="text-sm text-muted-foreground">Aún sin evaluar: las comprobaciones se hacen solas al terminar cada descarga.</p>
        ) : (
          <>
            <div className="flex items-center gap-4">
              <Donut counts={counts} total={total} />
              <ul className="space-y-1 text-sm">
                {(['mal', 'sin_comprobar', 'bien'] as const).map((l) => (
                  <li key={l} className="flex items-center gap-2">
                    <span className={cn('size-2.5 rounded-full', DOT[l])} aria-hidden />
                    <span className="font-semibold tabular-nums">{counts[l]}</span>
                    <span className="text-muted-foreground">{WORD[l]}</span>
                  </li>
                ))}
              </ul>
            </div>
            <ul className="mt-3 divide-y border-t">
              {first.map((r) => (
                <Row key={r.rule} r={r} />
              ))}
            </ul>
            {rest.length > 0 && (
              <details className="group border-t pt-1.5">
                <summary className="cursor-pointer text-xs font-medium text-brand hover:underline">
                  <span className="group-open:hidden">Ver las {total} comprobaciones</span>
                  <span className="hidden group-open:inline">Ver solo las {WATCH_VISIBLE} primeras</span>
                </summary>
                <ul className="mt-1 max-h-64 divide-y overflow-y-auto pr-1">
                  {rest.map((r) => (
                    <Row key={r.rule} r={r} />
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </Panel>
    </div>
  );
}
