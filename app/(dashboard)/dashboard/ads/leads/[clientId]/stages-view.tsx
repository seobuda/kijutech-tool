'use client';

// Google Ads · embudo por etapas del CRM en «Leads» de un cliente (ADS-17-STAGEUI, 17 dic 2026).
// Cada cliente tiene sus propios embudos y etapas; «hito de cualificación» es lo que cada negocio configure (demo, visita,
// asistencia…). Los ejemplos (clase gratuita y venta B2B sin clase) son datos inventados calculados en el navegador.
// Real: acciones de lib/ads/stages (permiso, tenant y cliente en el servidor). Todo empieza por un clic: abrir la pantalla
// no llama al servidor, no lee GoHighLevel ni crea secretos.
//  - Lector: estado, informe agregado por periodo, comparación de dos etapas cualesquiera e impacto por campaña y formulario.
//  - Admin: leer embudos y etapas de GoHighLevel (a petición), guardar o borrar la configuración, probarla con datos
//    sintéticos, crear, rotar o revocar el secreto (visible una sola vez) y borrar los eventos. Nada escribe en
//    GoHighLevel ni en Google Ads, ni cambia la marca de un lead.
// Al navegador solo llegan agregados, nombres de etapa, cuenta, campaña y formulario: sin contactos ni subcuentas.
// Aislamiento: todo el estado cuelga de una clave por cliente (otro cliente = pantalla nueva, sin borradores ni secretos
// del anterior). Las confirmaciones abiertas se cierran al cambiar de cliente, de modo o de embudo. Los borradores se
// conservan por embudo (también los nuevos) y se avisa al cambiar de embudo con cambios sin guardar; cualquier borrador
// real marca `data-sin-guardar` para que ViewTabs avise al cambiar de vista. Simulando, el panel de conectar no se monta.
import { useMemo, useRef, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import type { StageReport, StageReportResult, StageView } from '@/lib/ads/stages';
import {
  deleteAdsStageConfigAction,
  deleteAdsStageEventsAction,
  getAdsStageReportAction,
  getAdsStagesAction,
  revokeAdsStageSecretAction,
  rotateAdsStageSecretAction,
  saveAdsStageConfigAction,
  simulateAdsStagesAction
} from '@/lib/ads/stages/actions';
import { listGhlPipelinesAction } from '@/lib/ads/stages/pipeline-actions';
import { getStageImpactAction } from '@/lib/ads/stages/impact-actions';
import { day, num, when } from '@/lib/ads/format';
import { FlashAt, SimBanner, type Msg } from '../leads-ui';
import { ConnectPanel } from './stages-connect';
import { ConfirmInline, ImpactPanel, PairCompare, SELECT, StageConfigEditor, StageReportPanel } from './stages-panels';
import {
  DEFAULT_DAYS,
  DEMO_KEYS,
  REPORT_DAYS,
  blockingErrors,
  configFrom,
  confirmKey,
  demoConfig,
  demoPipeline,
  demoReport,
  draftDirty,
  draftFrom,
  firstPipelineId,
  pipelineOptions,
  pipelineTitle,
  resolveDraft,
  type DemoKey,
  type PairChoice,
  type StageDraft,
  type StageImpactResult,
  type StageMode,
  type StagePipelineOption
} from './stages-rules';

/** Acciones reales; se pueden sustituir en las pruebas. */
export const STAGE_ACTIONS = {
  load: getAdsStagesAction,
  report: getAdsStageReportAction,
  simulate: simulateAdsStagesAction,
  save: saveAdsStageConfigAction,
  remove: deleteAdsStageConfigAction,
  rotate: rotateAdsStageSecretAction,
  revoke: revokeAdsStageSecretAction,
  deleteEvents: deleteAdsStageEventsAction,
  pipelines: listGhlPipelinesAction,
  impact: getStageImpactAction
};
export type StageActions = typeof STAGE_ACTIONS;

type Props = { clientId: string; isAdmin: boolean; actions?: StageActions };
type Fail = { ok: false; error: string; errors?: string[] };
type GhlPipeline = { id: string; name: string; steps: { id: string; label: string }[] };
const GENERIC = 'No se pudo completar. Inténtalo de nuevo.';
const failText = (f: Fail) => (f.errors && f.errors.length > 1 ? `${f.error} ${f.errors.join(' ')}` : f.error);

/** La clave por cliente reinicia todo el estado (borradores, informe, secreto recién creado) al cambiar de cliente. */
export function StagesView(props: Props) {
  return <StagesPanel key={props.clientId} {...props} />;
}

function StagesPanel({ clientId, isAdmin, actions = STAGE_ACTIONS }: Props) {
  const [pending, start] = useTransition();
  const seq = useRef(0);
  const [mode, setMode] = useState<StageMode>('ejemplo');
  const [msg, setMsg] = useState<Msg>(null);
  const [pair, setPair] = useState<PairChoice | null>(null);

  // Ejemplo
  const [demoKey, setDemoKey] = useState<DemoKey>('clase');
  const demoPipe = useMemo(() => demoPipeline(demoKey), [demoKey]);
  const [demoDraft, setDemoDraft] = useState<StageDraft>(() => draftFrom(demoPipeline('clase'), demoConfig('clase')));
  const demo = useMemo(() => demoReport(demoKey, configFrom(demoPipe, demoDraft)), [demoKey, demoPipe, demoDraft]);

  // Real
  const [view, setView] = useState<StageView | null>(null);
  const [ghl, setGhl] = useState<GhlPipeline[] | null>(null);
  const [pipeId, setPipeId] = useState<string | null>(null);
  /** Borradores por embudo (también los nuevos): cambiar de embudo no los pierde. */
  const [drafts, setDrafts] = useState<Record<string, StageDraft>>({});
  const [days, setDays] = useState<number>(DEFAULT_DAYS);
  const [result, setResult] = useState<StageReportResult | null>(null);
  const [sim, setSim] = useState<StageReport | null>(null);
  const [impact, setImpact] = useState<StageImpactResult | null>(null);
  const [fresh, setFresh] = useState<{ secret: string; createdAt: string } | null>(null);

  const opts = useMemo(() => (view ? pipelineOptions(view.configs, ghl) : []), [view, ghl]);
  const pipe = opts.find((o) => o.id === pipeId) ?? null;
  const realDraft = pipe ? resolveDraft(pipe, pipe.saved, drafts[pipe.id]) : null;
  const isDirty = (o: StagePipelineOption) => draftDirty(o, drafts[o.id] ? resolveDraft(o, o.saved, drafts[o.id]) : null);
  const dropDraft = (id: string) =>
    setDrafts((d) => {
      if (!(id in d)) return d;
      const { [id]: _gone, ...rest } = d;
      return rest;
    });

  /** Una llamada por clic; si llega otra después, la respuesta vieja se descarta. */
  const call = <R extends { ok: boolean }>(at: string, fn: () => Promise<R>, onOk: (r: Extract<R, { ok: true }>, t: number) => void | Promise<void>) => {
    const t = ++seq.current;
    start(async () => {
      const r = await fn().catch((): Fail => ({ ok: false, error: GENERIC }));
      if (t !== seq.current) return;
      if (!r.ok) return setMsg({ ok: false, text: failText(r as unknown as Fail), at });
      await onOk(r as Extract<R, { ok: true }>, t);
    });
  };

  /** Cambia de embudo: limpia informe, simulación, impacto y pareja; el borrador de cada embudo se conserva. */
  const applyPipe = (o: StagePipelineOption[], id: string | null): StagePipelineOption | null => {
    const p = o.find((x) => x.id === id) ?? null;
    setPipeId(p?.id ?? null);
    setResult(null);
    setSim(null);
    setImpact(null);
    setPair(null);
    return p;
  };

  /** Informe del periodo. Si falla, se quita el anterior: nunca se muestra otro periodo como si fuera el pedido. */
  const loadReport = async (t: number, id: string, d: number) => {
    const r = await actions.report(clientId, id, d).catch((): Fail => ({ ok: false, error: GENERIC }));
    if (t !== seq.current) return;
    if (r.ok) setResult(r.result);
    else {
      setResult(null);
      setMsg({ ok: false, text: failText(r), at: 'etapas' });
    }
  };

  /** Relee la configuración y, si el embudo elegido está guardado, su informe. */
  const refreshAll = async (t: number, keepId: string | null, ghlList: GhlPipeline[] | null = ghl) => {
    const r = await actions.load(clientId).catch((): Fail => ({ ok: false, error: GENERIC }));
    if (t !== seq.current) return;
    if (!r.ok) return setMsg({ ok: false, text: failText(r), at: 'etapas' });
    setView(r.view);
    const o = pipelineOptions(r.view.configs, ghlList);
    const p = applyPipe(o, keepId && o.some((x) => x.id === keepId) ? keepId : firstPipelineId(o));
    if (p?.saved) await loadReport(t, p.id, days);
  };

  const draftNotice = (o: StagePipelineOption | null): Msg =>
    o && isDirty(o) ? { ok: true, text: `Borrador de «${pipelineTitle(o, opts)}» conservado sin guardar.`, at: 'etapas' } : null;

  const pick = (m: StageMode) => {
    // Pulsar otra vez «Real» sin vista (lectura fallida) reintenta; si no, mismo modo = nada.
    if (m === mode && (m !== 'real' || view)) return;
    seq.current++;
    setMode(m);
    setMsg(m === 'ejemplo' ? draftNotice(pipe) : null);
    setFresh(null);
    setPair(null);
    setSim(null);
    if (m === 'real' && !view) {
      const t = ++seq.current;
      start(() => refreshAll(t, null));
    }
  };

  const choosePipe = (id: string) => {
    seq.current++;
    setMsg(id !== pipeId ? draftNotice(pipe) : null);
    const p = applyPipe(opts, id);
    if (p?.saved) {
      const t = ++seq.current;
      start(() => loadReport(t, p.id, days));
    }
  };

  // El impacto usa todo el histórico conservado: cambiar el periodo no lo toca.
  const changeDays = (d: number) => {
    setDays(d);
    if (!pipe?.saved) return;
    const t = ++seq.current;
    start(() => loadReport(t, pipe.id, d));
  };

  const readGhl = () =>
    call('etapas', () => actions.pipelines(clientId), (r) => {
      setGhl(r.pipelines);
      const o = view ? pipelineOptions(view.configs, r.pipelines) : [];
      // Lo marcado en pantalla se conserva (resolveDraft añade las etapas que ahora se conocen).
      if (!(pipe && o.some((x) => x.id === pipe.id))) applyPipe(o, firstPipelineId(o));
      setMsg({ ok: true, text: r.pipelines.length ? `${r.pipelines.length} embudos leídos de GoHighLevel.` : 'GoHighLevel no devolvió embudos.', at: 'etapas' });
    });

  const save = () => {
    if (!pipe || !realDraft || !isAdmin || sim) return;
    const cfg = configFrom(pipe, realDraft);
    if (blockingErrors(cfg)) return;
    const id = pipe.id;
    call('etapas-config', () => actions.save(clientId, cfg, pipe.saved?.version ?? 0), async (_r, t) => {
      dropDraft(id);
      await refreshAll(t, id);
      if (t === seq.current) setMsg({ ok: true, text: 'Etapas guardadas.', at: 'etapas-config' });
    });
  };

  const removePipe = () => {
    if (!pipe?.saved || !isAdmin || sim) return;
    const id = pipe.id;
    const title = pipelineTitle(pipe, opts);
    call('etapas-config', () => actions.remove(clientId, id), async (_r, t) => {
      dropDraft(id);
      await refreshAll(t, id);
      if (t === seq.current) setMsg({ ok: true, text: `Configuración y eventos de «${title}» borrados.`, at: 'etapas-config' });
    });
  };

  const simulate = () => {
    if (!pipe || !realDraft) return;
    const cfg = configFrom(pipe, realDraft);
    call('etapas-config', () => actions.simulate(clientId, { proposed: cfg }), (r) => {
      setSim(r.result.report);
      setPair(null);
      // Simulando no se conecta: el secreto recién creado deja de mostrarse y el panel se desmonta.
      setFresh(null);
    });
  };

  /** Conectar solo con datos reales, admin y sin simulación (el servidor vuelve a comprobar el permiso). */
  const canConnect = () => mode === 'real' && isAdmin && !sim;

  const backToReal = () => {
    setSim(null);
    setPair(null);
    setMsg({ ok: true, text: 'Simulación cerrada: vuelves a ver los datos reales.', at: 'etapas' });
  };

  const rotate = () => {
    if (!canConnect()) return;
    call('etapas-conectar', () => actions.rotate(clientId), async (r, t) => {
      setFresh({ secret: r.secret, createdAt: r.createdAt });
      await refreshAll(t, pipeId);
    });
  };

  const revoke = () => {
    if (!canConnect()) return;
    call('etapas-conectar', () => actions.revoke(clientId), async (_r, t) => {
      setFresh(null);
      await refreshAll(t, pipeId);
      if (t === seq.current) setMsg({ ok: true, text: 'Secreto revocado.', at: 'etapas-conectar' });
    });
  };

  const deleteEvents = () => {
    if (!canConnect()) return;
    call('etapas-conectar', () => actions.deleteEvents(clientId), async (r, t) => {
      await refreshAll(t, pipeId);
      if (t === seq.current) setMsg({ ok: true, text: `${num(r.deleted)} eventos borrados.`, at: 'etapas-conectar' });
    });
  };

  const loadImpact = () => {
    if (!pipe?.saved || sim) return;
    call('etapas-impacto', () => actions.impact(clientId, pipe.id), (r) => setImpact(r.impact));
  };

  const chooseDemo = (k: DemoKey) => {
    setDemoKey(k);
    setDemoDraft(draftFrom(demoPipeline(k), demoConfig(k)));
    setPair(null);
  };

  // --- Qué se pinta ---
  const real = mode === 'real';
  const simulating = real && !!sim;
  const report: StageReport | null = real ? (sim ?? result?.report ?? null) : demo;
  const editorPipe = real ? pipe : demoPipe;
  const editorDraft = real ? realDraft : demoDraft;
  const dirty = real && !!pipe && isDirty(pipe);
  const title = pipe ? pipelineTitle(pipe, opts) : null;
  const saveReason = !real ? 'El ejemplo no se guarda: recalcula al momento.' : !isAdmin ? 'Solo admin.' : null;
  // Entrar o salir de la simulación también cierra las confirmaciones abiertas.
  const ck = `${confirmKey(clientId, mode, real ? pipeId : null)}|${simulating ? 'sim' : 'datos'}`;
  // Borrador real sin guardar de CUALQUIER embudo (también en «Ejemplo»): ViewTabs avisa antes de cambiar de vista.
  const unsaved = opts.some(isDirty);
  const m = result?.matches;

  return (
    <Section
      title="Embudo por etapas"
      description="Recorrido de cada oportunidad por las etapas que este cliente configure, con su hito de cualificación y su venta. Solo agregados, sin datos de personas. Sin IA."
      summary={real ? (simulating ? 'Simulación' : (title ?? 'Real')) : 'Ejemplo'}
      actions={
        <div role="group" aria-label="Origen del embudo" className="inline-flex rounded-md border p-0.5">
          {(['ejemplo', 'real'] as StageMode[]).map((x) => (
            <Button key={x} size="sm" variant={mode === x ? 'secondary' : 'ghost'} aria-pressed={mode === x} onClick={() => pick(x)}>
              {x === 'ejemplo' ? 'Ejemplo' : 'Real'}
            </Button>
          ))}
        </div>
      }
    >
      <div className="space-y-3" data-stage-mode={simulating ? 'simulacion' : mode} data-sin-guardar={unsaved ? '' : undefined}>
        {!real && <SimBanner text="Datos inventados de dos negocios distintos. No son de este cliente." />}
        {simulating && (
          <div className="space-y-2" data-stage-sim>
            <SimBanner text={`Tu borrador de «${title ?? 'este embudo'}» con datos sintéticos: no es real y no se guarda.`} />
            <Button size="sm" variant="outline" onClick={backToReal}>
              Volver a los datos reales
            </Button>
          </div>
        )}

        {/* Una sola barra: embudo, periodo y lectura de GoHighLevel. */}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {!real ? (
            <select className={`${SELECT} sm:w-72`} value={demoKey} onChange={(e) => chooseDemo(e.target.value as DemoKey)} aria-label="Embudo">
              {DEMO_KEYS.map((k) => (
                <option key={k} value={k}>
                  {demoPipeline(k).name}
                </option>
              ))}
            </select>
          ) : (
            opts.length > 0 && (
              <select className={`${SELECT} sm:w-72`} value={pipeId ?? ''} disabled={pending} onChange={(e) => choosePipe(e.target.value)} aria-label="Embudo">
                {opts.map((o) => (
                  <option key={o.id} value={o.id}>
                    {pipelineTitle(o, opts)}
                    {o.saved ? (o.saved.enabled ? ' · encendido' : ' · apagado') : ' · sin configurar'}
                    {isDirty(o) ? ' · borrador' : ''}
                  </option>
                ))}
              </select>
            )
          )}
          {real && !simulating && pipe?.saved && (
            <select className={`${SELECT} w-32`} value={days} disabled={pending} onChange={(e) => changeDays(Number(e.target.value))} aria-label="Periodo">
              {REPORT_DAYS.map((d) => (
                <option key={d} value={d}>
                  {d} días
                </option>
              ))}
            </select>
          )}
          {real && !simulating && view && isAdmin && (
            <Button size="sm" variant="outline" disabled={pending || !view.connection.connected} onClick={readGhl}>
              {ghl ? 'Volver a leer GoHighLevel' : 'Leer embudos de GoHighLevel'}
            </Button>
          )}
          {pending && <span className="text-muted-foreground">Leyendo…</span>}
        </div>
        <FlashAt msg={msg} at="etapas" />

        {real && view && !opts.length && (
          <p className="text-sm text-muted-foreground" data-stage-state="sin-embudos">
            {isAdmin ? 'Sin embudos configurados. Lee los de GoHighLevel para elegir sus etapas.' : 'Sin embudos configurados. Los configura un admin.'}
          </p>
        )}
        {real && pipe && !pipe.saved && <p className="text-sm text-muted-foreground">Embudo sin configurar: marca sus etapas y guarda.</p>}

        {report && (
          <div aria-busy={pending} className="space-y-3">
            <StageReportPanel report={report} />
            <PairCompare report={report} choice={pair} onChange={setPair} />
          </div>
        )}
        {real && !simulating && result && (
          <p className="text-xs text-muted-foreground">
            {result.days} días · enlace con leads: {num(m?.exacto)} exactos, {num(m?.heredado)} heredados, {num(m?.sin_envio)} sin envío, {num(m?.no_encontrado)} sin lead, {num(m?.ambiguo)} ambiguos
            {result.truncated ? ' · informe recortado: acota el periodo' : ''}
            {pipe?.saved?.lastEventAt ? ` · último evento ${when(pipe.saved.lastEventAt)}` : ''}
          </p>
        )}

        {real && !simulating && pipe?.saved && (
          <details className="text-sm" data-stage-impact>
            <summary className="cursor-pointer font-medium">
              Por campaña y formulario <span className="font-normal text-muted-foreground">· todo el histórico conservado</span>
            </summary>
            <div className="mt-2 space-y-2">
              <Button size="sm" variant="outline" disabled={pending} onClick={loadImpact}>
                {impact ? 'Recalcular' : 'Calcular reparto'}
              </Button>
              <FlashAt msg={msg} at="etapas-impacto" />
              {impact && <ImpactPanel key={ck} impact={impact} />}
            </div>
          </details>
        )}

        {editorPipe && editorDraft && (
          <details className="text-sm" data-stage-config={mode} open={real && !!pipe && !pipe.saved && isAdmin}>
            <summary className="cursor-pointer font-medium">
              Configurar etapas <span className="font-normal text-muted-foreground">· {editorPipe.stages.length}</span> {dirty && <Badge tone="warning">Sin guardar</Badge>}
            </summary>
            <div className="mt-2 space-y-2">
              {real && pipe?.saved && (
                <p className="text-xs text-muted-foreground">
                  Guardado {day(pipe.saved.updatedAt, { year: true })} · {num(pipe.saved.events)} eventos{!pipe.fromGhl && isAdmin ? ' · lee GoHighLevel para ver todas sus etapas' : ''}
                </p>
              )}
              {isAdmin || !real ? (
                <StageConfigEditor
                  pipeline={editorPipe}
                  draft={editorDraft}
                  canSave={real && isAdmin && !simulating}
                  saveBlockedReason={saveReason}
                  pending={pending}
                  simulating={simulating}
                  onChange={(d) => (real ? setDrafts((all) => ({ ...all, [d.pipelineId]: d })) : setDemoDraft(d))}
                  onSave={save}
                  onSimulate={real && isAdmin ? simulate : undefined}
                  extra={
                    real && isAdmin && pipe?.saved && !simulating ? (
                      <ConfirmInline key={`borrar|${ck}`} label="Borrar embudo" warning={`Borra la configuración y todos los eventos de «${title}».`} confirmText="Sí, borrar" pending={pending} onConfirm={removePipe} />
                    ) : null
                  }
                />
              ) : (
                <p className="text-muted-foreground">La configura un admin.</p>
              )}
              <FlashAt msg={msg} at="etapas-config" />
            </div>
          </details>
        )}

        {/* Simulando, el panel no existe: ni secreto, ni rotar o revocar, ni borrar eventos reales, ni confirmaciones abiertas. */}
        {!simulating && (
          <details className="text-sm" data-stage-connect-section>
            <summary className="cursor-pointer font-medium">Conectar y recibir eventos</summary>
            <div className="mt-2 space-y-2">
              <ConnectPanel
                key={ck}
                resetKey={ck}
                clientId={clientId}
                view={real ? view : null}
                isAdmin={isAdmin}
                pending={pending}
                pipelineId={real ? pipeId : null}
                freshSecret={real && isAdmin ? fresh : null}
                onRotate={rotate}
                onRevoke={revoke}
                onDeleteEvents={deleteEvents}
                onDismissSecret={() => setFresh(null)}
              />
              <FlashAt msg={msg} at="etapas-conectar" />
            </div>
          </details>
        )}

        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer text-sm font-medium text-foreground">Cómo se lee</summary>
          <ul className="mt-1 list-disc pl-4">
            <li>Cada oportunidad cuenta aparte, aunque el contacto repita.</li>
            <li>El hito de cualificación lo define cada embudo: una demo, una visita, una asistencia…</li>
            <li>Una venta sin el hito registrado no cuenta como cualificada.</li>
            <li>Al comparar dos etapas, el orden incierto queda fuera de la tasa y marca su máximo.</li>
            <li>El reparto por campaña y formulario usa todo el histórico conservado, no el periodo.</li>
          </ul>
        </details>
      </div>
    </Section>
  );
}
