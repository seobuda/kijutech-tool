'use client';

// Google Ads · embudo por etapas — piezas de presentación (ADS-17-STAGEUI, 17 dic 2026). Sin estado de servidor: reciben
// el agregado (stageReport), el borrador o el impacto y devuelven marcado. Sin ids de oportunidad, contacto ni subcuenta.
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import type { StageReport, StageStep } from '@/lib/ads/stages';
import { num, pct } from '@/lib/ads/format';
import {
  BLOCKED_TEXT,
  IMPACT_SCOPE_TEXT,
  IMPACT_STATE_TEXT,
  KIND_LABEL,
  KIND_SHORT,
  blockingErrors,
  configFrom,
  draftErrors,
  fixPair,
  impactCautions,
  impactDefaultPair,
  impactRows,
  pairCell,
  pairRateText,
  pairTargets,
  pairView,
  stageCautions,
  stageFigures,
  stageRows,
  type KindChoice,
  type PairChoice,
  type StageDraft,
  type StageImpactResult,
  type StagePipelineOption
} from './stages-rules';

export const SELECT = 'h-8 w-full min-w-0 rounded-md border bg-background px-2 text-sm disabled:opacity-50';
const KIND_TONE: Record<StageStep['kind'], 'neutral' | 'info' | 'success'> = { step: 'neutral', qualified: 'info', won: 'success' };

/** Confirmación en la página (no la ventana del navegador): primero el botón, luego qué pasa y «Sí». */
export function ConfirmInline({ label, warning, confirmText, pending, disabled, tone = 'destructive', onConfirm }: { label: string; warning: string; confirmText: string; pending: boolean; disabled?: boolean; tone?: 'destructive' | 'default'; onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Button size="sm" variant="outline" disabled={pending || disabled} onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  return (
    <span role="group" aria-label={label} className="inline-flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 px-2 py-1 text-sm">
      <span>{warning}</span>
      <Button
        size="sm"
        variant={tone}
        disabled={pending}
        onClick={() => {
          setOpen(false);
          onConfirm();
        }}
      >
        {confirmText}
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
        Cancelar
      </Button>
    </span>
  );
}

function Cautions({ items, label = 'Cautelas' }: { items: string[]; label?: string }) {
  if (!items.length) return null;
  return (
    <ul className="space-y-0.5 text-warning-strong" aria-label={label}>
      {items.slice(0, 3).map((c) => (
        <li key={c}>{c}</li>
      ))}
      {items.length > 3 && (
        <li>
          <details>
            <summary className="cursor-pointer">{items.length - 3} cautelas más</summary>
            <ul className="mt-1 space-y-0.5">
              {items.slice(3).map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </details>
        </li>
      )}
    </ul>
  );
}

export function StageReportPanel({ report: r }: { report: StageReport }) {
  if (r.blocked) {
    return (
      <p role="status" className="text-sm text-warning-strong" data-stage-state={r.blocked}>
        {BLOCKED_TEXT[r.blocked]}
      </p>
    );
  }
  if (!r.opportunities) return <p className="text-sm text-muted-foreground" data-stage-state="vacio">Sin oportunidades en este embudo y periodo.</p>;
  const rows = stageRows(r);
  return (
    <div className="space-y-3 text-sm" data-stage-state="ok">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stageFigures(r).map((f) => (
          <div key={f.label} className="rounded-lg border px-3 py-2">
            <dt className="truncate text-xs text-muted-foreground">{f.label}</dt>
            <dd className="font-semibold tabular-nums">{f.value}</dd>
          </div>
        ))}
      </dl>
      <div className="overflow-auto">
        <table className="w-full min-w-[560px] text-left">
          <caption className="sr-only">Etapas del embudo en orden, con llegadas y tasas</caption>
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="py-1.5 pr-2 font-medium">Etapa</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Llegan</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Desde la anterior</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Desde la primera</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Siguen aquí</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Saltada</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} className="border-b last:border-b-0" data-stage-row={s.kind}>
                <td className="py-1.5 pr-2">
                  {s.label} {s.kind !== 'step' && <Badge tone={KIND_TONE[s.kind]}>{KIND_SHORT[s.kind]}</Badge>}
                </td>
                <td className="py-1.5 pr-2 tabular-nums">{s.reached}</td>
                <td className="py-1.5 pr-2 tabular-nums">
                  {pct(s.fromPrev)} {s.over && <Badge tone="warning">Entradas a mitad</Badge>}
                </td>
                <td className="py-1.5 pr-2 tabular-nums">{pct(s.fromFirst)}</td>
                <td className="py-1.5 pr-2 tabular-nums">{s.current}</td>
                <td className="py-1.5 pr-2 tabular-nums">{s.skipped || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-muted-foreground">
        {num(r.opportunities)} oportunidades · {num(r.outcome.won)} ventas · {num(r.outcome.lost)} perdidas · {num(r.outcome.open)} abiertas
      </p>
      <Cautions items={stageCautions(r)} />
    </div>
  );
}

/** Compara dos etapas cualesquiera del embudo (origen antes que destino) con la pareja calculada por el modelo. */
export function PairCompare({ report: r, choice, onChange }: { report: StageReport; choice: PairChoice | null; onChange: (c: PairChoice) => void }) {
  if (r.blocked || r.stages.length < 2) return null;
  const c = fixPair(r, choice);
  const v = pairView(r, c);
  if (!c || !v) return null;
  const origins = r.stages.slice(0, -1);
  const targets = pairTargets(r, c.fromId);
  return (
    <div className="space-y-2 rounded-lg border px-3 py-2 text-sm" data-stage-pair={`${v.from.id}>${v.to.id}`}>
      <div className="grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
        <span className="font-medium">Comparar</span>
        <select className={SELECT} value={c.fromId} onChange={(e) => onChange({ fromId: e.target.value, toId: c.toId })} aria-label="Etapa de origen">
          {origins.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <span className="text-muted-foreground" aria-hidden>
          →
        </span>
        <select className={SELECT} value={c.toId} onChange={(e) => onChange({ fromId: c.fromId, toId: e.target.value })} aria-label="Etapa de destino">
          {targets.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div>
          <dt className="text-xs text-muted-foreground">Pasan por el origen</dt>
          <dd className="font-semibold tabular-nums">{num(v.fromCount)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Llegan después</dt>
          <dd className="font-semibold tabular-nums">{num(v.both)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Orden incierto</dt>
          <dd className="font-semibold tabular-nums">{num(v.uncertain)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Tasa{v.uncertain ? ' (mín. – máx.)' : ''}</dt>
          <dd className="font-semibold tabular-nums" data-pair-rate>
            {pairRateText(v)}
          </dd>
        </div>
      </dl>
      <Cautions items={v.cautions} label="Límites de la comparación" />
    </div>
  );
}

export function StageConfigEditor({
  pipeline,
  draft,
  canSave,
  saveBlockedReason,
  pending,
  onChange,
  onSave,
  onSimulate,
  extra,
  simulating = false
}: {
  pipeline: Pick<StagePipelineOption, 'id' | 'name' | 'stages'> & Partial<Pick<StagePipelineOption,'saved'>>;
  draft: StageDraft;
  canSave: boolean;
  saveBlockedReason: string | null;
  pending: boolean;
  onChange: (d: StageDraft) => void;
  onSave?: () => void;
  onSimulate?: () => void;
  extra?: ReactNode;
  /** Simulación activa: no se guarda ni se borra nada hasta volver a los datos reales. */
  simulating?: boolean;
}) {
  const cfg = configFrom(pipeline, draft);
  const errs = draftErrors(cfg);
  const blocked = blockingErrors(cfg);
  if (!pipeline.stages.length) return <p className="text-sm text-muted-foreground">Este embudo no tiene etapas leídas.</p>;
  return (
    <div className="space-y-2 text-sm" data-stage-editor={pipeline.id}>
      <ul className="divide-y rounded-lg border" aria-label={`Etapas de ${pipeline.name}`}>
        {pipeline.stages.map((s) => (
          <li key={s.id} className="grid gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-center">
            <span className="min-w-0 truncate">{s.label}</span>
            <select className={SELECT} value={draft.kinds[s.id] ?? 'fuera'} disabled={pending} onChange={(e) => onChange({ ...draft, kinds: { ...draft.kinds, [s.id]: e.target.value as KindChoice } })} aria-label={`Cómo cuenta ${s.label}`}>
              {(Object.keys(KIND_LABEL) as KindChoice[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      <label className="flex items-center gap-2">
        <input type="checkbox" className="size-4" checked={draft.enabled} disabled={pending} onChange={(e) => onChange({ ...draft, enabled: e.target.checked })} />
        <span>Encendido: recibe y analiza eventos</span>
      </label>
      {errs.length > 0 && (
        <ul className={blocked ? 'text-destructive' : 'text-warning-strong'} aria-label="Revisar la configuración">
          {errs.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2" data-stage-editor-actions={simulating ? 'simulando' : 'real'}>
        {!simulating && (
          <ConfirmInline key={JSON.stringify([cfg,pipeline.saved?.version])}
            label="Guardar etapas" pending={pending} disabled={!canSave || blocked} tone="default"
            warning={cfg.enabled
              ? `Guardar y activar «${pipeline.name}» con ${cfg.steps.length} etapas. Comprobaremos el embudo en GoHighLevel. No se envían conversiones a Google.`
              : `Guardar «${pipeline.name}» con la recepción de eventos desactivada.`}
            confirmText="Confirmar y guardar" onConfirm={()=>onSave?.()}/>
        )}
        {onSimulate && (
          <Button size="sm" variant="outline" disabled={pending || !validCfg(cfg)} onClick={onSimulate}>
            {simulating ? 'Volver a simular' : 'Probar con datos sintéticos'}
          </Button>
        )}
        {!simulating && extra}
        {simulating ? (
          <span className="text-xs text-muted-foreground">Simulando: vuelve a los datos reales para guardar o borrar.</span>
        ) : (
          saveBlockedReason && <span className="text-xs text-muted-foreground">{saveBlockedReason}</span>
        )}
      </div>
    </div>
  );
}

const validCfg = (cfg: ReturnType<typeof configFrom>) => cfg.steps.length > 0 && !blockingErrors({ ...cfg, enabled: false });

/**
 * Impacto por cuenta, campaña y formulario (getStageImpactAction). Solo nombres y agregados. Una pareja de etapas
 * elegible (origen antes que destino) se lee en cada segmento con sus parejas compactadas.
 */
export function ImpactPanel({ impact }: { impact: StageImpactResult }) {
  const [choice, setChoice] = useState<PairChoice | null>(null);
  if (impact.state !== 'ok') return <p className="text-sm text-muted-foreground" data-impact-state={impact.state}>{IMPACT_STATE_TEXT[impact.state]}</p>;
  const rep = impact.report;
  if (rep.blocked) return <p className="text-sm text-warning-strong" data-impact-state={rep.blocked}>{BLOCKED_TEXT[rep.blocked]}</p>;
  const c = rep.total.stages.length >= 2 ? fixPair(rep.total, choice ?? impactDefaultPair(rep)) : null;
  const rows = impactRows(rep, c);
  if (!rows.length) return <p className="text-sm text-muted-foreground" data-impact-state="vacio">Sin oportunidades que repartir todavía.</p>;
  const q = rep.total.outcome.qualifiedTracked;
  const origins = rep.total.stages.slice(0, -1);
  const targets = c ? pairTargets(rep.total, c.fromId) : [];
  return (
    <div className="space-y-2 text-sm" data-impact-state="ok">
      <p className="text-xs text-muted-foreground" data-impact-scope>
        {IMPACT_SCOPE_TEXT}
      </p>
      {c && (
        <div className="grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)_auto] sm:items-center" data-impact-pair={`${c.fromId}>${c.toId}`}>
          <span className="font-medium">Pareja</span>
          <select className={SELECT} value={c.fromId} onChange={(e) => setChoice({ fromId: e.target.value, toId: c.toId })} aria-label="Origen de la pareja">
            {origins.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <span className="text-muted-foreground" aria-hidden>
            →
          </span>
          <select className={SELECT} value={c.toId} onChange={(e) => setChoice({ fromId: c.fromId, toId: e.target.value })} aria-label="Destino de la pareja">
            {targets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <span className="tabular-nums text-muted-foreground" data-impact-pair-total>
            Total {pairCell(rep.total, c)}
          </span>
        </div>
      )}
      <div className="max-h-80 overflow-auto">
        <table className="w-full min-w-[720px] text-left">
          <caption className="sr-only">Oportunidades por cuenta, campaña y formulario</caption>
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="py-1.5 pr-2 font-medium">Cuenta</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Campaña</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Formulario</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Oport.</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Hito</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Ventas</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Hito → venta</th>
              {c && <th scope="col" className="py-1.5 pr-2 font-medium">Pareja</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={r.muted ? 'border-b text-muted-foreground last:border-b-0' : 'border-b last:border-b-0'} data-impact-row={r.key}>
                <td className="max-w-40 truncate py-1.5 pr-2">{r.account}</td>
                <td className="max-w-48 truncate py-1.5 pr-2">{r.campaign}</td>
                <td className="max-w-40 truncate py-1.5 pr-2">{r.form}</td>
                <td className="py-1.5 pr-2 tabular-nums">
                  {num(r.opportunities)} {r.lowVolume && <Badge tone="neutral">Poco volumen</Badge>}
                </td>
                <td className="py-1.5 pr-2 tabular-nums">{q ? r.qualified : '—'}</td>
                <td className="py-1.5 pr-2 tabular-nums">{r.won}</td>
                <td className="py-1.5 pr-2 tabular-nums">{q ? r.rate : '—'}</td>
                {c && (
                  <td className="py-1.5 pr-2 tabular-nums" data-impact-pair-cell>
                    {r.pair}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Cautions items={impactCautions(rep)} label="Cautelas del impacto" />
    </div>
  );
}
