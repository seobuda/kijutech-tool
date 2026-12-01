'use client';

// Google Ads · Vista previa de los avisos (tanda 6, punto 6.1). Arriba, la puerta: si hay repetición, si es simulada y si
// alguien se queda sin destinatario. Después «Qué te habría llegado» (por persona y por regla, al mes) y «Qué habrías
// perdido» (un cambio de umbral por regla, calculado bajo demanda). Nada de esta pantalla cambia umbrales ni envía avisos.
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { CircleCheck, Eye, Gauge, ShieldAlert, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge, EmptyState } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { computeAdsWhatIfAction } from '@/lib/ads/previa-actions';
import { esEcho, parseEsNumber, toEsInput } from '@/lib/ads/es-number';
import { day as fmtDay, when } from '@/lib/ads/format';
import type { PreviewView, WhatIfResult } from '@/lib/ads/previa';

const num = (v: number) => (Math.round(v * 10) / 10).toLocaleString('es-ES', { maximumFractionDigits: 1 });
const GOLD_TONE: Record<string, 'success' | 'danger' | 'neutral' | 'warning'> = { pierde: 'danger', gana: 'success', calla_falsa: 'success', igual: 'neutral', sin_datos: 'neutral' };
const CASE_LABEL: Record<string, string> = { acierto: 'acierto', falsa_alarma: 'falsa alarma', se_escapo: 'se escapó' };

export function PreviaView({ view }: { view: PreviewView }) {
  const cal = view.calibration;
  const d = view.delivery;
  const owner = d?.people.find((p) => p.target === 'dueno');
  const fellBackTotal = d?.people.reduce((s, p) => s + p.fellBack, 0) ?? 0;
  return (
    <div className="space-y-6">
      <div role="status" className="rounded-xl border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
        {view.simulated ? (
          <>
            <strong className="text-foreground">Modo simulado.</strong> Las cifras salen de las cuentas inventadas: sirven para ver que la vista previa funciona, no para decidir qué encender.
          </>
        ) : view.shadow ? (
          <>
            <strong className="text-foreground">Modo sombra.</strong> Los avisos están apagados. Mira esta página antes de encenderlos en <Link className="underline" href="/dashboard/ads/ajustes?vista=avisos#avisos">Ajustes → Avisos</Link>.
          </>
        ) : (
          <>
            <strong className="text-foreground">Avisos encendidos.</strong> Esta vista previa sigue sirviendo para probar un cambio del reparto o de un umbral antes de hacerlo.
          </>
        )}
      </div>

      <Section
        title="Qué te habría llegado"
        description={`Con la última repetición de 90 días (Ajustes → Calibración) y el reparto GUARDADO en «Avisos y tareas»: lo que le habría llegado a cada persona. Cuenta antes del tope de interrupciones al día (el tope junta mensajes, no quita avisos). Las reglas que no se pueden repetir (página caída, cuenta que no sirve, rechazos) no están.`}
        actions={<Eye className="size-4 text-muted-foreground" aria-hidden />}
      >
        {!cal || !d ? (
          <EmptyState icon={Gauge} title="Aún no hay repetición" description="Pulsa «Repetir 90 días» en Ajustes → Calibración. Cuando termine, aquí sale lo que le habría llegado a cada persona." className="py-6" />
        ) : (
          <div className="-m-5 space-y-0">
            <p className="border-b px-5 py-3 text-sm text-muted-foreground">
              Repetición del {when(cal.at)} · {d.accounts} cuenta{d.accounts === 1 ? '' : 's'} · {d.days} días{cal.mode === 'sim' ? ' · datos simulados' : ''}.
              {fellBackTotal > 0 && <span className="block text-warning-strong">{fellBackTotal} aviso{fellBackTotal === 1 ? '' : 's'} le llegarían al dueño solo porque nadie más podía recibirlos: revisa el reparto o las fichas.</span>}
              {d.lost > 0 && <span className="block text-destructive">{d.lost} aviso{d.lost === 1 ? '' : 's'} no le llegarían a nadie: el dueño no está configurado (conexión de ClickUp).</span>}
              {(d.muted ?? 0) > 0 && <span className="block text-muted-foreground">{d.muted} aviso{d.muted === 1 ? '' : 's'} de tipos en «Nada» (Avisos y tareas) se quedarían solo en Hoy, sin avisar a nadie.</span>}
              {owner && owner.perMonth.interrupciones >= 1 && <span className="block">Al dueño, unas {num(owner.perMonth.interrupciones)} interrupciones al mes.</span>}
            </p>
            {d.people.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted-foreground">En {d.days} días no habría saltado ningún aviso que se pueda repetir.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <caption className="sr-only">Avisos que le habrían llegado a cada persona</caption>
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="px-5 py-2 font-medium">Persona</th>
                      <th className="px-3 py-2 text-right font-medium">Interrupciones (Telegram) al mes</th>
                      <th className="px-3 py-2 text-right font-medium">Correos al mes</th>
                      <th className="px-3 py-2 text-right font-medium">En el parte al mes</th>
                      <th className="px-3 py-2 text-right font-medium">En {d.days} días</th>
                      <th className="px-5 py-2 font-medium">Por regla</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.people.map((p) => (
                      <tr key={p.target} className="border-b align-top">
                        <td className="px-5 py-2 font-medium">
                          {p.name}
                          {p.fellBack > 0 && <span className="block text-xs font-normal text-warning-strong">{p.fellBack} por no tener destinatario</span>}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{num(p.perMonth.interrupciones)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{num(p.perMonth.correos)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{num(p.perMonth.parte)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {p.total.interrupciones} · {p.total.correos} · {p.total.parte}
                        </td>
                        <td className="px-5 py-2 text-xs text-muted-foreground">
                          {p.byKind.map((k) => `${k.label}: ${[k.counts.interrupciones && `${k.counts.interrupciones} interr.`, k.counts.correos && `${k.counts.correos} correos`, k.counts.parte && `${k.counts.parte} en el parte`].filter(Boolean).join(', ')}`).join(' · ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {d.kinds.length > 0 && (
              <div className="border-t px-5 py-4">
                <h3 className="text-sm font-medium">Por regla: quién lo recibe</h3>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {d.kinds.map((k) => (
                    <li key={k.kind}>
                      <span className="font-medium">
                        {k.n}. {k.label}
                      </span>{' '}
                      <span className="text-muted-foreground">
                        · {k.interrupciones} interrupción{k.interrupciones === 1 ? '' : 'es'} ({num(k.perAccountMonth)} por cuenta y mes) y {k.parte} en el parte · {k.recipients.length ? k.recipients.join(', ') : 'nadie'}
                      </span>
                      {k.fellBackAccounts > 0 && <span className="block text-xs text-warning-strong">En {k.fellBackAccounts} cuenta{k.fellBackAccounts === 1 ? '' : 's'} no hay destinatario válido y va al dueño{k.problems.length ? `: ${k.problems.join(' · ')}` : '.'}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Section>

      <Section
        title="Qué habrías perdido"
        description="Antes de aprobar un umbral más callado: se repite esa regla 90 días con el umbral de hoy y con el nuevo, y se compara aviso a aviso. Dice cuántos se pierden (y cuántos estaban marcados «era real» en Calibración), cuántos llegarían más tarde y qué casos de oro dejarías de ver. Tarda unos segundos por cuenta; no cambia el umbral."
        actions={<ShieldAlert className="size-4 text-muted-foreground" aria-hidden />}
      >
        {view.knobs.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ninguna regla repetible tiene un umbral que probar.</p>
        ) : (
          <ul className="-m-5 divide-y">
            {view.knobs.map((k) => (
              <KnobRow key={`${k.kind}:${k.rule}`} knob={k} />
            ))}
          </ul>
        )}
        <p className="mt-6 text-xs text-muted-foreground">
          Casos de oro guardados: {view.golden.total} ({view.golden.usable} con cuenta y tipo de aviso, los que se pueden comprobar). Un caso «lo ve» si su regla salta en su cuenta entre 3 días antes y 7 después. Se guardan desde un hallazgo o en Ajustes → Casos de oro.
        </p>
      </Section>

      {view.proposals.open > 0 && (
        <Section title="Tareas por aprobar" description="Propuestas de tarea en Hoy. «Encargar» desde el hallazgo también la cierra (cualquiera con permiso de edición), y una propuesta sin decidir no caduca: si lleva más de un día, decídela.">
          <p className="text-sm">
            {view.proposals.open} abierta{view.proposals.open === 1 ? '' : 's'}
            {view.proposals.stale > 0 ? <span className="text-warning-strong">, {view.proposals.stale} con más de 24 h sin decidir</span> : ''}. <Link className="underline" href="/dashboard/ads">Ver en Hoy</Link>
          </p>
        </Section>
      )}
    </div>
  );
}

function KnobRow({ knob }: { knob: PreviewView['knobs'][number] }) {
  const [pending, start] = useTransition();
  const [text, setText] = useState(toEsInput(knob.to));
  const [res, setRes] = useState<WhatIfResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const value = parseEsNumber(text);
  const same = value !== null && value === knob.from;
  const run = () =>
    start(async () => {
      setErr(null);
      if (value === null) return setErr('No se entiende la cifra (p. ej. 0,8).');
      const r = await computeAdsWhatIfAction(knob.kind, knob.rule, value);
      if (r.ok) setRes(r.result);
      else {
        setRes(null);
        setErr(r.error);
      }
    });
  return (
    <li className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="font-medium">
            {knob.n}. {knob.label} {knob.source === 'propuesta' && <Badge tone="warning">propuesta de Aprendizaje</Badge>}
          </div>
          <div className="text-xs text-muted-foreground">
            {knob.keyLabel} · hoy {toEsInput(knob.from)} · {knob.text}
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs">
            Probar con
            <Input className="h-8 w-28" value={text} onChange={(e) => setText(e.target.value)} inputMode="decimal" aria-label={`Valor a probar · ${knob.label}`} />
          </label>
          <Button size="sm" variant="outline" disabled={pending || value === null || same} onClick={run}>
            <Eye aria-hidden /> {pending ? 'Repitiendo…' : 'Ver qué habrías perdido'}
          </Button>
        </div>
      </div>
      {text.trim() !== '' && <p className={value === null ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{value === null ? 'No se entiende la cifra (p. ej. 0,8).' : same ? 'Es el valor de hoy: elige otro para comparar.' : `${esEcho(value, 'num', null)} (de ${toEsInput(knob.min)} a ${toEsInput(knob.max)})`}</p>}
      {err && (
        <p role="status" className="flex items-start gap-1.5 text-sm text-destructive">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>{err}</span>
        </p>
      )}
      {res && <WhatIf res={res} />}
    </li>
  );
}

function WhatIf({ res }: { res: WhatIfResult }) {
  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-3 text-sm">
      {/* Hueco 1 (Fable): el visto verde solo si no se pierde nada sin saber qué era; con avisos sin marcar, aviso ámbar. */}
      <p className={`flex items-start gap-1.5 ${res.summary.tone === 'peligro' ? 'text-destructive' : res.summary.tone === 'no_se_sabe' ? 'text-warning-strong' : 'text-foreground'}`}>
        {res.summary.tone === 'bien' ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
        <span>
          <strong>
            {toEsInput(res.from)} → {toEsInput(res.to)}:
          </strong>{' '}
          {res.summary.text}
        </span>
      </p>
      <p className="text-xs text-muted-foreground">
        {res.accounts} cuenta{res.accounts === 1 ? '' : 's'} · {res.days} días{res.simulated ? ' · datos simulados' : ''}
        {res.errors ? ` · ${res.errors} cuenta${res.errors === 1 ? '' : 's'} no se pudo repetir (detalle en el registro)` : ''}. Se repite solo esta regla: en la evaluación real, otra regla puede tapar alguno de estos avisos, así que las cifras son un techo.
        {res.added > 0 ? ` Con el cambio saldrían ${res.added} aviso${res.added === 1 ? '' : 's'} que hoy no salen.` : ''}
      </p>
      {res.lost.length > 0 && (
        <Detail title={`Avisos que perderías (${res.lost.length === 10 ? 'los 10 más recientes' : res.lost.length})`}>
          {res.lost.map((e, i) => (
            <li key={i}>
              {fmtDay(e.day)} · {e.account} · {e.title} {e.mark === 'real' ? <Badge tone="danger">era real</Badge> : e.mark === 'falsa' ? <Badge tone="neutral">falsa</Badge> : null}
            </li>
          ))}
        </Detail>
      )}
      {res.delayed.length > 0 && (
        <Detail title="Avisos que llegarían más tarde">
          {res.delayed.map((e, i) => (
            <li key={i}>
              {fmtDay(e.day)} · {e.account} · {e.title} · {e.days} día{e.days === 1 ? '' : 's'} después
            </li>
          ))}
        </Detail>
      )}
      {res.downgraded.length > 0 && (
        <Detail title="Avisos que pasarían de interrumpir al parte">
          {res.downgraded.map((e, i) => (
            <li key={i}>
              {fmtDay(e.day)} · {e.account} · {e.title}
            </li>
          ))}
        </Detail>
      )}
      {res.golden.length > 0 && (
        <Detail title="Casos de oro de esta regla">
          {res.golden.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-1.5">
              <Badge tone={GOLD_TONE[g.verdict]}>{CASE_LABEL[g.caseType] ?? g.caseType}</Badge> {fmtDay(g.occurredOn)} · {g.accountName ?? 'sin cuenta'} · {g.title} · <span className="text-muted-foreground">{g.text}</span>
            </li>
          ))}
        </Detail>
      )}
      {res.perAccount.length > 1 && (
        <p className="text-xs text-muted-foreground">Por cuenta: {res.perAccount.map((a) => `${a.name} ${a.lost} de ${a.base} perdidos`).join(' · ')}.</p>
      )}
    </div>
  );
}

function Detail({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="rounded-md border bg-background px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium">{title}</summary>
      <ul className="mt-2 space-y-1 text-xs">{children}</ul>
    </details>
  );
}
