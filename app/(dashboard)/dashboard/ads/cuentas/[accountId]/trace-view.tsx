'use client';

// Google Ads · Cuenta · Auditoría → «Recorrido de la medición» (ADS-17-TAGS; T04, T06, T09 y T10). Plegado. Tres partes:
//  1) estado por etapa: probado a mano, detectado por un control actual o sin comprobar (nunca «bien» por defecto);
//  2) simulador de escenarios (consentimiento, GTM, GHL, GA4, duplicados, gclid, CRM): razona, no lee ni envía nada;
//  3) evidencia a mano con Tag Assistant: se limpia de datos personales, se queda en esta pantalla y se puede copiar.
// Sin acciones del servidor ni llamadas a la red: no cambia nada en Google Ads, en la web ni en el CRM.
import { useMemo, useState } from 'react';
import { CircleCheck, ClipboardCopy, Route, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import {
  compareWithSimulation,
  DEFAULT_SCENARIO,
  evidenceText,
  MANUAL_RESULT_LABEL,
  MANUAL_RESULTS,
  SCENARIO_KEY_LABEL,
  SCENARIO_KEYS,
  SCENARIO_OPTION_LABEL,
  SCENARIO_OPTIONS,
  signalsFromAudit,
  simulateJourney,
  STAGE_STATE_LABEL,
  TRACE_PRESETS,
  TRACE_STAGE_LABEL,
  TRACE_STAGES,
  traceStatus,
  validateManualEvidence,
  type ManualEvidence,
  type ManualResult,
  type ScenarioKey,
  type StageStatus,
  type StepOutcome,
  type TraceAuditItem,
  type TraceScenario,
  type TraceStage
} from '@/lib/ads/trace';

type Msg = { ok: boolean; text: string } | null;
const todayIso = () => new Date().toISOString().slice(0, 10);
const SELECT = 'h-8 rounded-md border bg-background px-2 text-sm';

const OUTCOME_TONE: Record<StepOutcome, 'success' | 'warning' | 'danger' | 'neutral'> = { ok: 'success', aviso: 'warning', roto: 'danger', no_llega: 'neutral' };
const OUTCOME_LABEL: Record<StepOutcome, string> = { ok: 'bien', aviso: 'ojo', roto: 'roto', no_llega: 'no se llega' };

function StateBadge({ s }: { s: StageStatus }) {
  if (s.conflict) return <Badge tone="danger">no coincide</Badge>;
  if (s.state === 'sin_comprobar') return <Badge tone="neutral">{STAGE_STATE_LABEL.sin_comprobar}</Badge>;
  const tone = s.ok === true ? 'success' : s.ok === false ? 'danger' : 'neutral';
  const what = s.ok === true ? 'bien' : s.ok === false ? 'a corregir' : 'no aplica';
  return <Badge tone={tone}>{`${STAGE_STATE_LABEL[s.state]} · ${what}`}</Badge>;
}

// Aviso en línea (sin copiar otra «function Flash»: trinquete AP-02 de tests/ads-ux-patrones.test.ts).
const inlineMsg = (msg: Msg) =>
  msg && (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-xs text-success' : 'flex items-start gap-1.5 text-xs text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );

function Simulator({ scenario, setScenario }: { scenario: TraceScenario; setScenario: (s: TraceScenario) => void }) {
  const sim = useMemo(() => simulateJourney(scenario), [scenario]);
  const adsText = sim.ads.kind === 'ninguna' ? '0' : sim.ads.kind === 'modelada' ? `${sim.ads.count} modelada${sim.ads.count > 1 ? 's' : ''}` : String(sim.ads.count);
  return (
    <section className="space-y-3" aria-label="Simulador">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted-foreground">Escenario:</span>
        {TRACE_PRESETS.map((p) => (
          <Button key={p.id} type="button" size="sm" variant="outline" onClick={() => setScenario(p.scenario)}>
            {p.label}
          </Button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {SCENARIO_KEYS.map((k: ScenarioKey) => (
          <label key={k} className="flex flex-col gap-1 text-xs">
            {SCENARIO_KEY_LABEL[k]}
            <select className={SELECT} value={scenario[k]} onChange={(e) => setScenario({ ...scenario, [k]: e.target.value } as TraceScenario)}>
              {(SCENARIO_OPTIONS[k] as readonly string[]).map((o) => (
                <option key={o} value={o}>
                  {SCENARIO_OPTION_LABEL[o] ?? o}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-sm">
        <Badge tone={sim.verdict.tone === 'ok' ? 'success' : sim.verdict.tone === 'aviso' ? 'warning' : 'danger'}>simulado</Badge>
        <span>
          Google Ads: <strong>{adsText}</strong>
        </span>
        <span>
          CRM: <strong>{sim.crm.lead ? '1 lead' : '0'}</strong>
        </span>
        <span>
          gclid: <strong>{sim.crm.clickId ? 'sí' : 'no'}</strong>
        </span>
        <span className="basis-full">{sim.verdict.text}</span>
      </div>
      <ol className="divide-y rounded-xl border text-sm">
        {sim.steps.map((s) => (
          <li key={s.stage} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className="min-w-0">
              <span className="font-medium">{TRACE_STAGE_LABEL[s.stage]}</span>
              <span className="block text-xs text-muted-foreground">{s.text}</span>
            </span>
            <Badge tone={OUTCOME_TONE[s.outcome]}>{OUTCOME_LABEL[s.outcome]}</Badge>
          </li>
        ))}
      </ol>
    </section>
  );
}

function EvidenceForm({ onAdd }: { onAdd: (e: ManualEvidence, removed: string[]) => Msg }) {
  const [stage, setStage] = useState<TraceStage>('conversion_ads');
  const [result, setResult] = useState<ManualResult>('visto');
  const [fires, setFires] = useState('');
  const [checkedOn, setCheckedOn] = useState(todayIso());
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        // Solo valida y guarda en esta pantalla: no hay acción del servidor ni envío a ningún sitio.
        e.preventDefault();
        const v = validateManualEvidence({ stage, result, fires: stage === 'conversion_ads' ? fires : null, note, checkedOn }, todayIso());
        if (!v.ok) return setMsg({ ok: false, text: v.error });
        setMsg(onAdd(v.evidence, v.removed));
        setNote('');
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs">
          Etapa
          <select className={SELECT} value={stage} onChange={(e) => setStage(e.target.value as TraceStage)}>
            {TRACE_STAGES.map((s) => (
              <option key={s} value={s}>
                {TRACE_STAGE_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs">
          Resultado
          <select className={SELECT} value={result} onChange={(e) => setResult(e.target.value as ManualResult)}>
            {MANUAL_RESULTS.map((r) => (
              <option key={r} value={r}>
                {MANUAL_RESULT_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        {stage === 'conversion_ads' && (
          <label className="flex w-24 flex-col gap-1 text-xs">
            Disparos
            <Input type="number" min={0} max={9} value={fires} onChange={(e) => setFires(e.target.value)} />
          </label>
        )}
        <label className="flex flex-col gap-1 text-xs">
          Fecha *
          <Input type="date" value={checkedOn} max={todayIso()} onChange={(e) => setCheckedOn(e.target.value)} required />
        </label>
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs">
          Nota (sin correos, teléfonos ni gclid)
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Qué etiqueta y dónde" />
        </label>
        <Button type="submit" size="sm">
          Apuntar
        </Button>
      </div>
      {inlineMsg(msg)}
    </form>
  );
}

export function TraceView({ accountId, items, canEdit }: { accountId: string; items: readonly TraceAuditItem[]; canEdit: boolean }) {
  const [scenario, setScenario] = useState<TraceScenario>(DEFAULT_SCENARIO);
  const [manual, setManual] = useState<ManualEvidence[]>([]);
  const [copied, setCopied] = useState<Msg>(null);
  const today = todayIso();
  const signals = useMemo(() => signalsFromAudit(accountId, items), [accountId, items]);
  const status = useMemo(() => traceStatus({ accountId, signals, manual, today }), [accountId, signals, manual, today]);
  const diffs = useMemo(() => compareWithSimulation(simulateJourney(scenario), manual, today), [scenario, manual, today]);

  return (
    <details className="rounded-xl border p-3">
      <summary className="cursor-pointer text-sm font-medium">
        <Route className="mr-1 inline size-4 align-text-bottom" aria-hidden />
        Recorrido de la medición · {status.counts.probado} probadas, {status.counts.detectado} detectadas, {status.counts.sin_comprobar} sin comprobar
        {status.conflicts > 0 ? ` · ${status.conflicts} no coinciden` : ''}
      </summary>
      <div className="mt-3 space-y-5">
        <section className="space-y-2" aria-label="Estado por etapa">
          <p className="text-xs text-muted-foreground">Detectado: lo dice un control. Probado: lo viste con Tag Assistant.</p>
          <ul className="divide-y rounded-xl border text-sm">
            {status.stages.map((s) => (
              <li key={s.stage} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="min-w-0">
                  <span className="font-medium">{s.label}</span>
                  <span className="block text-xs text-muted-foreground">{s.detail}</span>
                </span>
                <StateBadge s={s} />
              </li>
            ))}
          </ul>
        </section>

        <details>
          <summary className="cursor-pointer text-sm font-medium">Simular un envío</summary>
          <p className="mt-1 text-xs text-muted-foreground">Supuesto, no lectura: no abre la web ni envía el formulario.</p>
          <div className="mt-2">
            <Simulator scenario={scenario} setScenario={setScenario} />
          </div>
          {diffs.length > 0 && (
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-destructive">
              {diffs.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </details>

        <details>
          <summary className="cursor-pointer text-sm font-medium">Apuntar lo visto en Tag Assistant ({manual.length})</summary>
          <div className="mt-2 space-y-2">
            <p className="text-xs text-muted-foreground">Se queda en esta pantalla: no se guarda ni se envía. Cópialo a la tarea.</p>
            {canEdit ? (
              <EvidenceForm
                onAdd={(e, removed) => {
                  setManual((m) => [...m.filter((x) => x.stage !== e.stage), e]);
                  return { ok: true, text: removed.length ? `Apuntado. Quitado de la nota: ${removed.join(', ')}.` : 'Apuntado.' };
                }}
              />
            ) : (
              <p className="text-xs text-muted-foreground">Hace falta permiso de edición para apuntar.</p>
            )}
            {manual.length > 0 && (
              <div className="flex flex-wrap items-start gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(evidenceText(status.stages, manual));
                      setCopied({ ok: true, text: 'Copiado. No se envía a nadie.' });
                    } catch {
                      setCopied({ ok: false, text: 'El navegador no deja copiar.' });
                    }
                  }}
                >
                  <ClipboardCopy aria-hidden /> Copiar evidencia
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setManual((m) => m.slice(0, -1))}>
                  Quitar la última
                </Button>
                {inlineMsg(copied)}
              </div>
            )}
          </div>
        </details>
      </div>
    </details>
  );
}
