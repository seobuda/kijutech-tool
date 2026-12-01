'use client';

// Google Ads · Día de la cuenta real (tanda 6, punto 6.3). Resumen arriba (cuántos pasos, qué bloquea y lo que es solo de
// Enric), y los pasos por fase con su estado, su criterio de «aceptable», lo que ve la herramienta y, en los que no puede
// ver, «Marcar hecho» (con quién y cuándo) y «Desmarcar».
// Lote final: llega hasta el final del plan (días 3 a 7, sombra y «cuándo se enciende cada cosa») y el paso de las purgas
// lleva su interruptor (apagado hasta el OK de Enric; encenderlas pide confirmación).
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CircleCheck, CircleDashed, FlaskConical, RefreshCw, TriangleAlert, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { markAdsDayZeroStepAction, setAdsPurgeEnabledAction } from '@/lib/ads/previa-actions';
import { OWNER_LABEL, PHASE_LABEL, PHASE_NOTE, STATUS_LABEL, type DayZeroStep, type StepPhase, type StepStatus } from '@/lib/ads/dia-cero-rules';
import type { DayZeroView } from '@/lib/ads/dia-cero';
import { when } from '@/lib/ads/format';

const TONE: Record<StepStatus, 'success' | 'danger' | 'neutral' | 'warning' | 'info'> = { ok: 'success', hecho: 'success', pendiente: 'neutral', revisar: 'danger', simulado: 'info' };
const ICON: Record<StepStatus, typeof CircleCheck> = { ok: CircleCheck, hecho: CircleCheck, pendiente: CircleDashed, revisar: TriangleAlert, simulado: FlaskConical };
const PHASES: StepPhase[] = ['antes', 'dia0', 'dias1a3', 'dias3a7', 'sombra', 'encendido'];

export function DiaCeroView({ view }: { view: DayZeroView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const s = view.summary;
  return (
    <div className="space-y-6">
      {view.simulated && (
        <div role="status" className="rounded-xl border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          <strong className="text-foreground">Ensayo en modo simulado.</strong> Los pasos se calculan con las cuentas inventadas y las marcas se guardan aparte: al conectar la cuenta real, la lista empieza de cero.
        </div>
      )}
      <Section
        title="Resumen"
        description={`Calculado ${when(view.generatedAt)}. Las cifras de «aceptable» son el criterio del plan, sin medir todavía.`}
        actions={
          <Button size="sm" variant="outline" disabled={pending} onClick={() => start(() => router.refresh())}>
            <RefreshCw aria-hidden /> Volver a comprobar
          </Button>
        }
      >
        <div className="space-y-3 text-sm">
          <p>
            <strong>
              {s.ok} de {s.total}
            </strong>{' '}
            pasos comprobados o hechos · {s.pending} pendiente{s.pending === 1 ? '' : 's'} · {s.review} por revisar{s.simulated ? ` · ${s.simulated} solo en simulado` : ''}.
          </p>
          {s.blocking && (
            <p className="flex items-start gap-1.5 text-destructive">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                Bloquea el día 0: paso {s.blocking.n}, «{s.blocking.title}». {s.blocking.detail[0]}
              </span>
            </p>
          )}
          <div>
            <p className="flex items-center gap-1.5 font-medium">
              <UserRound className="size-4" aria-hidden /> Solo de Enric ({s.enricPending.length} por hacer)
            </p>
            {s.enricPending.length ? (
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
                {s.enricPending.map((x) => (
                  <li key={x.id}>{x.title}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-muted-foreground">Nada pendiente.</p>
            )}
          </div>
        </div>
      </Section>
      {PHASES.map((ph) => (
        <Section key={ph} title={PHASE_LABEL[ph]} description={PHASE_NOTE[ph]}>
          <ol className="-m-5 divide-y">
            {view.steps
              .filter((x) => x.phase === ph)
              .map((x) => (
                <StepRow key={x.id} step={x} disabled={pending} />
              ))}
          </ol>
        </Section>
      ))}
    </div>
  );
}

function StepRow({ step, disabled }: { step: DayZeroStep; disabled: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [askPurge, setAskPurge] = useState(false);
  const Icon = ICON[step.status];
  const mark = (done: boolean) =>
    start(async () => {
      setErr(null);
      const r = await markAdsDayZeroStepAction(step.id, done);
      if (r.ok) router.refresh();
      else setErr(r.error);
    });
  const purge = (on: boolean) =>
    start(async () => {
      setErr(null);
      setAskPurge(false);
      const r = await setAdsPurgeEnabledAction(on);
      if (r.ok) router.refresh();
      else setErr(r.error);
    });
  const purgeOn = step.id === 'purgas' && step.status === 'ok';
  return (
    <li className="space-y-1.5 px-5 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <Icon className={`mt-0.5 size-4 shrink-0 ${step.status === 'revisar' ? 'text-destructive' : step.status === 'ok' || step.status === 'hecho' ? 'text-success' : 'text-muted-foreground'}`} aria-hidden />
          <div className="min-w-0">
            <div className="text-sm font-medium">
              {step.n}. {step.title}
            </div>
            <div className="text-xs text-muted-foreground">Aceptable: {step.accept}</div>
          </div>
        </div>
        <span className="flex flex-wrap items-center gap-1.5">
          <Badge tone={TONE[step.status]}>{STATUS_LABEL[step.status]}</Badge>
          <Badge tone="neutral">{OWNER_LABEL[step.owner]}</Badge>
        </span>
      </div>
      {step.detail.length > 0 && (
        <ul className="ml-6 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
          {step.detail.map((d, i) => (
            <li key={i}>{d}</li>
          ))}
        </ul>
      )}
      <div className="ml-6 flex flex-wrap items-center gap-2 text-xs">
        {step.link && (
          <Link className="underline" href={step.link.href}>
            Ir a {step.link.label}
          </Link>
        )}
        {!step.auto &&
          (step.mark ? (
            <>
              <span className="text-muted-foreground">
                Marcado por {step.mark.by} {when(step.mark.at)}
              </span>
              <Button size="sm" variant="ghost" disabled={disabled || pending} onClick={() => mark(false)}>
                Desmarcar
              </Button>
            </>
          ) : (
            <Button size="sm" variant="outline" disabled={disabled || pending} onClick={() => mark(true)}>
              <CircleCheck aria-hidden /> Marcar hecho
            </Button>
          ))}
        {step.auto && step.id !== 'purgas' && <span className="text-muted-foreground">Lo comprueba la herramienta cada vez que abres la página.</span>}
        {step.id === 'purgas' &&
          (purgeOn ? (
            <Button size="sm" variant="outline" disabled={disabled || pending} onClick={() => purge(false)}>
              Apagar las purgas
            </Button>
          ) : (
            !askPurge && (
              <Button size="sm" variant="outline" disabled={disabled || pending} onClick={() => setAskPurge(true)}>
                Encender las purgas…
              </Button>
            )
          ))}
      </div>
      {askPurge && !purgeOn && (
        <div role="group" aria-label="Confirmar encender las purgas" className="ml-6 space-y-2 rounded-lg border bg-muted/40 p-3 text-xs">
          <p>
            Cada semana se borrarán las políticas por grupo y día de más de 180 días y las entregas de avisos de más de 400 (nunca las pendientes ni las de hallazgos abiertos). <strong>Lo borrado no se recupera.</strong> Enciéndelas solo con el OK de Enric.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="destructive" disabled={pending} onClick={() => purge(true)}>
              Sí, Enric ha dado el OK
            </Button>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => setAskPurge(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
      {err && <p className="ml-6 text-xs text-destructive">{err}</p>}
    </li>
  );
}
