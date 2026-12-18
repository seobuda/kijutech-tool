'use client';
import { RequestReview } from '../../../_piloto/review-request';

// Google Ads · Planificación de una cuenta (paso 10 y paso final). Elementos de la revisión por sección del guion, con su
// evidencia, «qué hacer» (a mano en Google Ads), la predicción si es R2/R3 y las respuestas del gestor; borradores de
// anuncio a petición; ajustes de la cuenta (calidad del lead, capacidades de volumen, sector, motivos de negocio). Quien
// solo puede ver, ve sin botones. Nada escribe en Google Ads.
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { PPC_IDS } from '@/lib/ads/ppc-types';
import { useRouter } from 'next/navigation';
import { BookOpen, CircleCheck, ClipboardCopy, Eye, FlaskConical, PenLine, RefreshCw, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import { createAdsExperimentAction, markAdsPlanReadAction, refreshAdsPlanSourcesAction, requestAdsAdDraftAction, respondAdsPlanItemAction, runAdsPlanNowAction, setAdsLeadQualityAction, setAdsLowVolumeCapAction, setAdsPlanSectorAction, setAdsSeparationReasonAction } from '@/lib/ads/plan-actions';
import { PLAN_RESPONSES, PLAN_RESPONSE_LABEL, PLAN_RESPONSE_NEEDS_REASON, type PlanResponse } from '@/lib/ads/plan-labels';
import type { PlanItemView, PlanView } from '@/lib/ads/plan-views';
import { SECTOR_OPTIONS, sectorKeyFromText, sectorLabel } from '@/lib/ads/sector-options';
import { day, money } from '@/lib/ads/format';
import { humanizeStoredChange } from '@/lib/ads/glossary';
import { canExperiment, canRespond, needsConsult, responseGroups, responseOptions, statusOf } from './plan-rows';
import { GuidanceView } from './guidance-view';

type Msg = { ok: boolean; text: string } | null;

export function Flash({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );
}

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const run = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>, okText?: string) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        setMsg({ ok: true, text: ('message' in r && r.message) || okText || 'Guardado.' });
        router.refresh();
      } else setMsg({ ok: false, text: r.error });
    });
  return { pending, msg, run };
}

export function StatusBadge({ s }: { s: string }) {
  const x = statusOf(s);
  return <Badge tone={x.tone}>{x.label}</Badge>;
}

/**
 * Respuestas de un elemento (ADS-17-PLAN): agrupadas en «Registrar como hecho» (aplicado a mano o borrador aprobado),
 * «Aplazar» y «Descartar» (con motivo), y «Probar en la mitad» donde la regla lo permite. No hay «Ejecutar»: desde
 * Planificación nada se aplica en Google Ads. Se resalta la respuesta ya dada.
 */
function Responses({ i }: { i: PlanItemView }) {
  const { pending, msg, run } = useAction();
  const [chosen, setChosen] = useState<PlanResponse | null>(null);
  const [reason, setReason] = useState('');
  const groups = responseGroups(responseOptions(i, PLAN_RESPONSES));
  const send = (r: PlanResponse) =>
    run(async () => {
      const res = await respondAdsPlanItemAction(i.id, r, PLAN_RESPONSE_NEEDS_REASON.includes(r) ? reason : null);
      if (res.ok) {
        setChosen(null);
        setReason('');
      }
      return res;
    });
  return (
    <div className="space-y-2">
      <div className="space-y-1.5">
        {groups.map((g) => (
          <div key={g.key} role="group" aria-label={g.label} className="flex flex-wrap items-center gap-1.5">
            <span className="w-full text-xs font-medium text-muted-foreground sm:w-40">{g.label}</span>
            {g.options.map((r) => (
              <Button key={r} type="button" size="sm" variant={chosen === r || i.response === r ? 'default' : 'outline'} disabled={pending} aria-pressed={i.response === r} onClick={() => (PLAN_RESPONSE_NEEDS_REASON.includes(r) ? setChosen(chosen === r ? null : r) : send(r))}>
                {PLAN_RESPONSE_LABEL[r]}
              </Button>
            ))}
          </div>
        ))}
        {canExperiment(i) && (
          <div role="group" aria-label="Probar" className="flex flex-wrap items-center gap-1.5">
            <span className="w-full text-xs font-medium text-muted-foreground sm:w-40">Probar antes de aplicar</span>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => createAdsExperimentAction(i.id))}>
              <FlaskConical aria-hidden /> Probar en la mitad
            </Button>
          </div>
        )}
      </div>
      {chosen && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send(chosen);
          }}
        >
          <label className="flex min-w-64 flex-1 flex-col gap-1 text-xs">
            Motivo * (queda registrado como decisión)
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required placeholder="En una línea" />
          </label>
          <Button type="submit" size="sm" disabled={pending || reason.trim().length < 3}>
            Guardar
          </Button>
        </form>
      )}
      <Flash msg={msg} />
    </div>
  );
}

export function ItemCard({ i, canEdit, compact = false, simulated=true }: { simulated?:boolean; i: PlanItemView; canEdit: boolean; compact?: boolean }) {
  const [open, setOpen] = useState(!compact);
  return (
    <article className="rounded-xl border bg-card p-4 text-sm">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge s={i.status} />
            <span className="text-xs text-muted-foreground">
              {i.capLabel} · {i.capability} · {i.risk === 'RC' ? 'decisión del cliente' : i.risk}
            </span>
            {i.blockedUntil && <Badge tone="warning">manos quietas hasta el {day(i.blockedUntil)}</Badge>}
            {i.responseLabel && <Badge tone="outline">{i.responseLabel}</Badge>}
            {!i.response && (i.changedSincePlan || i.appliedAt) && <Badge tone="warning">Revisar historial</Badge>}
          </div>
          <h4 className="mt-1 font-medium">{i.title}</h4>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          {i.exposure !== null && i.status === 'mal' && <div className="font-medium text-foreground">{money(i.exposure, i.currency)}</div>}
          {compact && (
            <button type="button" className="underline-offset-2 hover:underline" onClick={() => setOpen(!open)} aria-expanded={open}>
              {open ? 'Ocultar' : 'Ver detalle'}
            </button>
          )}
        </div>
      </header>
      {open && <ItemDetail simulated={simulated} i={i} canEdit={canEdit} className="mt-2" />}
    </article>
  );
}

/**
 * Detalle de un elemento (evidencia, borrador, qué hacer, predicción, respuesta dada y respuestas). Lo comparten la
 * tarjeta (`ItemCard`, en la Revisión del Resumen) y la fila desplegable de la lista de Planificación.
 */
export function ItemDetail({ i, canEdit, className, simulated=true }: { simulated?:boolean; i: PlanItemView; canEdit: boolean; className?: string }) {
  return (
        <div className={`space-y-2 ${className ?? ''}`}>
          {needsConsult(i) && (
            <p role="note" className="flex items-start gap-1.5 font-medium text-destructive">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> Riesgo alto: consúltalo antes de aplicarlo a mano.
            </p>
          )}
          {i.lines.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-5">
              {i.lines.map((l, k) => (
                <li key={k}>{l}</li>
              ))}
            </ul>
          )}
          {i.draft && (
            <div className="grid gap-2 sm:grid-cols-2">
              {(['headlines', 'descriptions'] as const).map((k) => (
                <div key={k}>
                  <p className="text-xs font-medium">{k === 'headlines' ? 'Titulares' : 'Descripciones'}</p>
                  <ul className="space-y-0.5 text-xs">
                    {i.draft![k].map((l, n) => (
                      <li key={n} className={l.issues.length ? 'text-destructive' : ''}>
                        {l.text}
                        {l.issues.length > 0 && <span className="block text-[11px]">⚠ {l.issues.join('; ')}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
          {canEdit && i.measurementIssue && <p className="text-sm font-medium text-destructive">Medición en revisión. No apliques cambios.</p>}
          {i.changedSincePlan && <p role="note" className="text-sm font-medium text-warning-strong">Hay cambios posteriores al análisis. Comprueba el historial antes de actuar. Si ya se hizo, regístralo. Si no, rehace la revisión.</p>}
          {!i.changedSincePlan && i.todo.length > 0 && (
            <div className="rounded-lg bg-muted/50 px-3 py-2">
              <p className="text-xs font-medium">Qué hacer</p>
              <ul className="list-disc pl-5 text-xs">
                {i.todo.map((t, k) => (
                  <li key={k}>{t}</li>
                ))}
              </ul>
            </div>
          )}
          {canEdit && !!i.operations?.length && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">Qué comprobar en Google Ads</summary>
              {i.operations.map(op => <div key={op.id} className="mt-2 space-y-1">
                <p className="font-medium">{op.title}</p>
                {op.context&&<p className="text-muted-foreground">{op.context}</p>}
                <p>{op.guard}</p>
                <p className="text-muted-foreground">{op.check}</p>
                {!simulated && !i.changedSincePlan && !i.measurementIssue && !i.blockedUntil && !i.response && op.practiceHref && PPC_IDS.some(n=>n===op.id) &&
                  <><p>Comprueba la campaña y los datos actuales antes de elegir el cambio.</p><Link className="mr-3 inline-flex min-h-10 items-center font-medium text-brand underline"
                    href={op.practiceHref.replace(`&practica=${op.id}#practica`,`&operacion=${op.id}&propuesta=${encodeURIComponent(i.id)}#cambios`)}>Revisar cambio</Link></>}
                {op.practiceHref && <Link className="inline-flex min-h-8 items-center underline" href={op.practiceHref}>Practicar con ejemplo</Link>}
              </div>)}
            </details>
          )}
          {canEdit && i.reviewGuide && <>
            {!i.changedSincePlan && !i.operations?.length && <p className="text-sm">{i.reviewGuide}</p>}
            <RequestReview kind="plan" sourceId={i.id}/>
          </>}
          {i.prediction && (
            <div className="rounded-lg border border-dashed px-3 py-2 text-xs">
              <p className="font-medium">Predicción previa ({i.prediction.ventanaDias} días)</p>
              <p>{i.prediction.hipotesis}</p>
              <p>
                Se espera: <strong>{i.prediction.esperado}</strong> · Vuelta atrás: {i.prediction.vueltaAtras}
              </p>
            </div>
          )}
          {i.responseReason && <p className="text-xs text-muted-foreground">Motivo: {i.responseReason}{i.respondedBy ? ` (${i.respondedBy})` : ''}</p>}
          {i.appliedEvent && <p className="text-xs text-muted-foreground">Cambio detectado en Google Ads · {humanizeStoredChange(i.appliedEvent)}.</p>}
          {canEdit && canRespond(i) && <Responses i={i} />}
        </div>
  );
}

/**
 * Botones de la revisión de planificación. Tanda 2 del piloto (3 dic 2026): ya no es una sección, es la barra común a las
 * cinco vistas (como la barra de mes). «Copiar revisión trimestral» solo se muestra donde está el texto (`showQuarterly`:
 * la vista «Para el cliente»). «Rehacer» confirma en la propia página, sin la ventana del navegador (AP-08).
 */
export function PlanHeaderActions({ v, canEdit, showQuarterly = false }: { v: PlanView; canEdit: boolean; showQuarterly?: boolean }) {
  const { pending, msg, run } = useAction();
  const [copied, setCopied] = useState(false);
  const [ask, setAsk] = useState(false);
  // ADS-17-GUIA: el manual de técnicas, plegado; al abrirlo, la barra ocupa la fila entera (la lista necesita ancho).
  const [guide, setGuide] = useState(false);
  return (
    <div className={guide ? 'w-full space-y-2' : 'space-y-2'}>
      <div className="flex flex-wrap gap-2">
        {canEdit && (
          <Button type="button" size="sm" variant={v.review ? 'outline' : 'default'} disabled={pending || ask} onClick={() => (v.review ? setAsk(true) : run(() => runAdsPlanNowAction(v.account.id)))}>
            <RefreshCw aria-hidden /> {v.review ? 'Rehacer…' : 'Hacer la revisión ahora'}
          </Button>
        )}
        {canEdit && v.review && !v.review.readAt && (
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => markAdsPlanReadAction(v.review!.id), 'Marcada como leída.')} title="«Marcar revisada» en el resumen de la cuenta también la da por leída">
            <Eye aria-hidden /> Marcar leída
          </Button>
        )}
        {canEdit && (
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => refreshAdsPlanSourcesAction(v.account.id))}>
            <RefreshCw aria-hidden /> Refrescar textos y sintonía
          </Button>
        )}
        {showQuarterly && v.summary?.quarterly && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              navigator.clipboard.writeText(v.summary!.quarterly).then(() => setCopied(true), () => setCopied(false));
            }}
          >
            <ClipboardCopy aria-hidden /> {copied ? 'Copiada' : 'Copiar revisión trimestral'}
          </Button>
        )}
        <Button type="button" size="sm" variant={guide ? 'default' : 'outline'} aria-expanded={guide} onClick={() => setGuide(!guide)}>
          <BookOpen aria-hidden /> {guide ? 'Ocultar el manual' : 'Manual de técnicas'}
        </Button>
      </div>
      {guide && <GuidanceView v={v} canEdit={canEdit} />}
      {ask && (
        <div role="group" aria-label="Confirmar rehacer la revisión" className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <p>¿Rehacer la revisión de planificación? Se vuelven a pedir los datos y las respuestas ya dadas se conservan.</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={pending}
              onClick={() => {
                setAsk(false);
                run(() => runAdsPlanNowAction(v.account.id));
              }}
            >
              Sí, rehacer la revisión
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => setAsk(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
      <Flash msg={msg} />
    </div>
  );
}

export function AccountSettings({ v, canEdit }: { v: PlanView; canEdit: boolean }) {
  const { pending, msg, run } = useAction();
  const [note, setNote] = useState(v.settings.leadQuality?.note ?? '');
  // U31 (tanda 6): el sector se elige de la lista (las claves del benchmark); «Otro» abre un campo y se guarda sin tildes.
  const saved = v.settings.sectorKey ?? '';
  const known = SECTOR_OPTIONS.some((o) => o.key === saved);
  const [sectorSel, setSectorSel] = useState(saved ? (known ? saved : '__otro') : '');
  const [sectorOther, setSectorOther] = useState(known ? '' : saved.replace(/_/g, ' '));
  const sector = sectorSel === '__otro' ? (sectorKeyFromText(sectorOther) ?? '') : sectorSel;
  const [group, setGroup] = useState(v.adGroups[0]?.id ?? '');
  const [camp, setCamp] = useState(v.campaigns[0]?.id ?? '');
  // U2: el campo arranca con el motivo guardado de la campaña elegida y se rellena al cambiar de campaña; «Guardar»
  // nunca borra (vacío no se envía); quitar el motivo es un botón aparte con confirmación.
  const [reason, setReason] = useState(v.settings.separation[v.campaigns[0]?.id ?? ''] ?? '');
  const savedReason = v.settings.separation[camp] ?? '';
  const lq = v.settings.leadQuality;
  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-2">
        <p className="font-medium">Calidad del lead (luz 2 del semáforo)</p>
        <p className="text-xs text-muted-foreground">
          {lq ? `El cliente dijo «${lq.status === 'ok' ? 'son buenos' : 'no son buenos'}» el ${day(lq.at)}${lq.by ? ` (anotado por ${lq.by})` : ''}${lq.note ? `: ${lq.note}` : ''}. Caduca a los 90 días.` : 'Sin dato: hasta que el cliente diga qué leads eran buenos (o los marque en Leads), no se propone escalar.'}
        </p>
        {canEdit && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs">
              Lo que dijo el cliente (opcional)
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="«De los 7 de la semana, 5 eran buenos»" />
            </label>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => setAdsLeadQualityAction(v.account.id, 'ok', note))}>
              Son buenos
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => setAdsLeadQualityAction(v.account.id, 'mal', note))}>
              No son buenos
            </Button>
            {lq && (
              <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => run(() => setAdsLeadQualityAction(v.account.id, 'borrar'))}>
                Quitar
              </Button>
            )}
          </div>
        )}
      </div>
      <div className="space-y-2">
        <p className="font-medium">Capacidades «de volumen»</p>
        <p className="text-xs text-muted-foreground">
          Con menos de {v.settings.leadsMin} leads al mes (esta cuenta: {v.settings.leadsMonth}) van apagadas: no dirían nada fiable. Se pueden encender aquí.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {v.lowVolume.map((c) => (
            <Button key={c.cap} type="button" size="sm" variant={c.on ? 'default' : 'outline'} disabled={!canEdit || pending} onClick={() => run(() => setAdsLowVolumeCapAction(v.account.id, c.cap, !c.on))} title={c.cap}>
              {c.label}
            </Button>
          ))}
        </div>
      </div>
      {canEdit && (
        <div className="grid gap-3 sm:grid-cols-2">
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => setAdsPlanSectorAction(v.account.id, sector || null), sector ? 'Sector guardado: cuenta para el benchmark en el próximo cálculo.' : 'Vuelve al sector de la ficha del cliente desde el próximo cálculo.');
            }}
          >
            <label className="flex flex-1 flex-col gap-1 text-xs">
              Sector para el benchmark
              <select className="h-9 rounded-md border bg-background px-2 text-sm" value={sectorSel} onChange={(e) => setSectorSel(e.target.value)}>
                <option value="">El de la ficha del cliente</option>
                {SECTOR_OPTIONS.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
                <option value="__otro">Otro…</option>
              </select>
              {sectorSel === '__otro' && (
                <>
                  <Input value={sectorOther} onChange={(e) => setSectorOther(e.target.value)} maxLength={40} placeholder="p. ej. veterinaria" aria-label="Otro sector" />
                  <span className="text-muted-foreground">{sector ? `Se guarda como «${sectorLabel(sector)}»: junta las cuentas que digan lo mismo, con o sin tilde.` : 'Escribe el sector.'}</span>
                </>
              )}
            </label>
            <Button type="submit" size="sm" variant="outline" disabled={pending || (sectorSel === '__otro' && !sector) || sector === saved}>
              Guardar
            </Button>
          </form>
          {v.adGroups.length > 0 && (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => requestAdsAdDraftAction(v.account.id, group));
              }}
            >
              <label className="flex flex-1 flex-col gap-1 text-xs">
                Borrador de anuncio (IA, lo revisa una persona)
                <select className="h-9 rounded-md border bg-background px-2 text-sm" value={group} onChange={(e) => setGroup(e.target.value)}>
                  {v.adGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="submit" size="sm" variant="outline" disabled={pending || !group}>
                <PenLine aria-hidden /> Pedir borrador
              </Button>
            </form>
          )}
          {v.campaigns.length > 0 && (
            <form
              className="flex flex-wrap items-end gap-2 sm:col-span-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!reason.trim()) return;
                run(() => setAdsSeparationReasonAction(v.account.id, camp, reason.trim()), 'Motivo guardado: esa campaña deja de salir en «demasiado partida».');
              }}
            >
              <label className="flex flex-col gap-1 text-xs">
                Campaña separada a propósito (EST-03)
                <select
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value={camp}
                  onChange={(e) => {
                    setCamp(e.target.value);
                    setReason(v.settings.separation[e.target.value] ?? '');
                  }}
                >
                  {v.campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {v.settings.separation[c.id] ? ' ✓' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs">
                Motivo de negocio *{savedReason ? ' (guardado)' : ' (sin motivo guardado)'}
                <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="El cliente quiere presupuesto propio por sede" />
              </label>
              <Button type="submit" size="sm" variant="outline" disabled={pending || !reason.trim() || reason.trim() === savedReason}>
                Guardar
              </Button>
              {savedReason && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => {
                    if (!confirm('Se quitará el motivo y esta campaña volverá a contar en «demasiado partida». ¿Quitar el motivo?')) return;
                    setReason('');
                    run(() => setAdsSeparationReasonAction(v.account.id, camp, null), 'Motivo quitado: la campaña vuelve a contar en «demasiado partida».');
                  }}
                >
                  Quitar el motivo
                </Button>
              )}
            </form>
          )}
        </div>
      )}
      <Flash msg={msg} />
    </div>
  );
}
