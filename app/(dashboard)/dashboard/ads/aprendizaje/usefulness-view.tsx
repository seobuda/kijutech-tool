'use client';

// Google Ads · Aprendizaje · Avisos útiles (G7, APR-07, lote 5B). Por aviso: qué parte sirvió según lo que respondió la
// gente (y las marcas de la calibración), por cuenta, y la propuesta de umbral cuando es ruidosa. La aprueba o la descarta
// una persona de administración; nunca cambia sola.
import { Fragment, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronRight, CircleCheck, ThumbsUp, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import { approveAdsThresholdProposalAction, dismissAdsThresholdProposalAction } from '@/lib/ads/usefulness-actions';
import type { UsefulnessView as View, UsefulVerdict } from '@/lib/ads/usefulness';
import { day, num } from '@/lib/ads/format';
import { RESPONSE_HISTORY as R } from '@/lib/ads/glossary';

const VERDICT: Record<UsefulVerdict, { label: string; tone: 'success' | 'danger' | 'warning' | 'neutral' }> = {
  util: { label: 'Útil', tone: 'success' },
  dudosa: { label: 'Dudosa', tone: 'warning' },
  ruidosa: { label: 'Ruidosa', tone: 'danger' },
  sin_datos: { label: 'Sin datos', tone: 'neutral' }
};
const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)} %`);
const hours = (h: number | null) => (h === null ? '—' : h < 1 ? 'menos de 1 h' : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} días`);
const dayEs = (iso: string) => day(iso);
const numEs = (v: number) => num(v, 6);

export function UsefulnessView({ view, isAdmin }: { view: View; isAdmin: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [dismissing, setDismissing] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const approve = (kind: string, key: string, to: number) =>
    start(async () => {
      const r = await approveAdsThresholdProposalAction(kind, { key, to });
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  const dismiss = (kind: string, key: string, to: number) =>
    start(async () => {
      const r = await dismissAdsThresholdProposalAction(kind, { key, to }, note);
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.ok) {
        setDismissing(null);
        setNote('');
        router.refresh();
      }
    });

  // ADS-17-RESTO: los avisos con propuesta de umbral (lo que pide decisión) van primero; el resto, en su orden de catálogo.
  const active = view.kinds.filter((k) => k.decided + k.criterio + k.aplazado + k.sinRespuesta > 0);
  const shown = [...active.filter((k) => k.proposal), ...active.filter((k) => !k.proposal)];
  const hidden = view.kinds.length - shown.length;
  const proposals = shown.filter((k) => k.proposal).length;
  const noisy = shown.filter((k) => k.verdict === 'ruidosa').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {proposals > 0 ? (
          <Badge tone="warning">
            {proposals} propuesta{proposals === 1 ? '' : 's'} de umbral por decidir
          </Badge>
        ) : (
          <Badge tone="neutral">Ninguna propuesta de umbral pendiente</Badge>
        )}
        {noisy > 0 && <Badge tone="danger">{noisy} ruidoso{noisy === 1 ? '' : 's'}</Badge>}
        {view.totals.decided > 0 && (
          <span>
            <strong>{view.totals.useful}</strong> de <strong>{view.totals.decided}</strong> con respuesta sirvieron ({pct(view.totals.rate)}).
            {view.totals.sinRespuesta > 0 && <span className="text-muted-foreground"> {view.totals.sinRespuesta} sin respuesta.</span>}
          </span>
        )}
        {proposals > 0 && !isAdmin && <span className="text-xs text-muted-foreground">Las decide una persona de administración.</span>}
      </div>
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer text-xs">Cómo se cuenta (90 días, útil frente a ruido, objetivos)</summary>
        <p className="mt-2">
          Últimos 90 días (o desde la última decisión sobre el umbral de cada aviso). Útil: «{R.hecho}», «{R.lo_hago_yo}», «{R.encargar}», «{R.esperando_cliente}» y «Era real» en la calibración. Ruido: «{R.no_es_problema}» y «Falsa» en la calibración. No
          cuentan «{R.cliente_lo_quiere}» (el aviso era correcto), «{R.ya_lo_sabia}» (es un acuse, no un aviso que sobraba), «{R.posponer}» ni los avisos sin respuesta. Objetivo: al menos un 60 % útiles; en los cinco avisos críticos (medición, lead
          que no llega, llamadas, campaña parada o desbocada y anuncio rechazado con gasto), un 40 %, porque perder uno de esos cuesta más que uno de sobra. Lo que no mide: lo que no se avisó y luego fue un problema (eso lo dicen la calibración y
          los casos de oro).
        </p>
      </details>
      {msg && (
        <p role="status" className={`flex items-start gap-1.5 text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>
          {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
          <span>{msg.text}</span>
        </p>
      )}
      {shown.length === 0 ? (
        <div className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          <ThumbsUp className="mx-auto mb-2 size-5" aria-hidden />
          Aún no hay avisos en estos 90 días. La tasa se llena sola con las respuestas de la tarjeta de cada hallazgo («{R.hecho}», «{R.no_es_problema}»…) y con las marcas de Ajustes → Calibración.
        </div>
      ) : (
        <div className="-mx-5 max-h-[65dvh] overflow-auto border-y">
          <table className="w-full text-sm">
            <caption className="sr-only">Tasa de avisos útiles por aviso</caption>
            <thead className="sticky top-0 z-10 bg-card text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="px-5 py-2 font-medium">Aviso</th>
                <th scope="col" className="px-3 py-2 font-medium">Útiles</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Útil / ruido</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Sin respuesta</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Primera respuesta (mediana)</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((k) => {
                const isOpen = open === k.kind;
                return (
                  <Fragment key={k.kind}>
                    <tr className="border-b align-top">
                      <td className="px-5 py-2.5">
                        <button type="button" className="flex items-start gap-1 text-left font-medium hover:underline" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : k.kind)}>
                          {isOpen ? <ChevronDown className="mt-0.5 size-4 shrink-0" aria-hidden /> : <ChevronRight className="mt-0.5 size-4 shrink-0" aria-hidden />}
                          {k.n}. {k.label}
                        </button>
                        {k.sinceDecision && !k.ruleSince?.length && <div className="mt-1 pl-5 text-xs text-muted-foreground">Cuenta desde la última decisión sobre su umbral ({dayEs(k.since)}).</div>}
                        {k.ruleSince?.map((r) => (
                          <div key={r.rule} className="mt-1 pl-5 text-xs text-muted-foreground">
                            «{r.label}» cuenta desde la decisión sobre su umbral ({dayEs(r.since)}); las demás reglas de este aviso siguen con su recuento.
                          </div>
                        ))}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge tone={VERDICT[k.verdict].tone}>
                          {VERDICT[k.verdict].label}
                          {k.rate !== null && k.verdict !== 'sin_datos' ? ` · ${pct(k.rate)}` : ''}
                        </Badge>
                        <div className="mt-1 max-w-md text-xs text-muted-foreground">{k.text}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {k.useful} / {k.decided - k.useful}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{k.sinRespuesta}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{hours(k.medianHours)}</td>
                    </tr>
                    {(k.proposal || k.noProposal || k.concentration || k.knownHint || k.silenceHint) && (
                      <tr className="border-b">
                        <td colSpan={5} className="px-5 pb-3 pt-0">
                          {k.concentration && <p className="text-sm text-warning-strong">{k.concentration}</p>}
                          {k.knownHint && <p className="mt-1 text-sm text-warning-strong">{k.knownHint}</p>}
                          {k.silenceHint && <p className="mt-1 text-sm text-muted-foreground">{k.silenceHint}</p>}
                          {k.proposal && (
                            <div className="mt-1 rounded-lg border bg-muted/30 px-3 py-2 text-sm">
                              <p>{k.proposal.text}</p>
                              <details className="mt-1 text-xs text-muted-foreground">
                                <summary className="cursor-pointer">Detalles técnicos</summary>
                                <p className="mt-1">{k.proposal.detail}</p>
                              </details>
                              {isAdmin ? (
                                dismissing === k.kind ? (
                                  <div className="mt-2 flex flex-wrap items-center gap-2">
                                    <label className="sr-only" htmlFor={`nota-${k.kind}`}>
                                      Motivo (opcional)
                                    </label>
                                    <input id={`nota-${k.kind}`} className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm" maxLength={500} placeholder="Motivo (opcional)" value={note} onChange={(e) => setNote(e.target.value)} />
                                    <Button size="sm" variant="outline" disabled={pending} onClick={() => dismiss(k.kind, k.proposal!.key, k.proposal!.to)}>
                                      Descartar propuesta
                                    </Button>
                                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => setDismissing(null)}>
                                      Cancelar
                                    </Button>
                                  </div>
                                ) : (
                                  <div className="mt-2 flex flex-wrap gap-2">
                                    {view.simulated ? (
                                      <span className="text-sm text-muted-foreground">Modo simulado: con cuentas de prueba no se cambia ningún umbral de verdad.</span>
                                    ) : (
                                      <Button size="sm" disabled={pending} onClick={() => approve(k.kind, k.proposal!.key, k.proposal!.to)}>
                                        Cambiar a {numEs(k.proposal.to)}
                                      </Button>
                                    )}
                                    <Button size="sm" variant="outline" disabled={pending} onClick={() => setDismissing(k.kind)}>
                                      Dejarlo como está
                                    </Button>
                                  </div>
                                )
                              ) : (
                                <p className="mt-1 text-xs text-muted-foreground">La aprueba o la descarta una persona de administración.</p>
                              )}
                            </div>
                          )}
                          {k.noProposal && <p className="mt-1 text-sm text-muted-foreground">{k.noProposal}</p>}
                        </td>
                      </tr>
                    )}
                    {isOpen && (
                      <tr className="border-b bg-muted/30">
                        <td colSpan={5} className="px-5 py-3">
                          <p className="text-xs text-muted-foreground">
                            Útiles {k.util} · ruido {k.ruido} · ni útil ni ruido {k.criterio}
                            {(k.yaLoSabia ?? 0) > 0 && ` (de ellos, «${R.ya_lo_sabia}» ${k.yaLoSabia})`} · pospuestos {k.aplazado} · sin respuesta {k.sinRespuesta}
                            {k.resueltoSolo > 0 && ` (${k.resueltoSolo} se cerraron solos)`}
                            {k.marcasReal + k.marcasFalsa > 0 && ` · calibración: ${k.marcasReal} reales y ${k.marcasFalsa} falsas`} · objetivo {pct(k.target)}
                          </p>
                          {k.noiseByRule.length > 0 && (
                            <p className="mt-1 text-xs text-muted-foreground">Ruido por regla: {k.noiseByRule.map((r) => `${r.label} ${r.noise}`).join(' · ')}.</p>
                          )}
                          {k.accounts.length === 0 ? (
                            <p className="mt-1 text-sm text-muted-foreground">Ninguna cuenta.</p>
                          ) : (
                            <ul className="mt-2 space-y-1 text-sm">
                              {k.accounts.map((a) => (
                                <li key={a.accountId} className="flex flex-wrap items-center gap-2">
                                  <span className="font-medium">{a.name}</span>
                                  <span className="text-muted-foreground">
                                    {a.decided ? `${a.useful} de ${a.decided} útiles (${pct(a.useful / a.decided)})` : 'sin respuestas que digan si sirvió'}
                                    {a.sinRespuesta > 0 && ` · ${a.sinRespuesta} sin respuesta`}
                                    {a.aplazado > 0 && ` · ${a.aplazado} pospuestos`}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {hidden > 0 && shown.length > 0 && <p className="text-xs text-muted-foreground">Otros {hidden} avisos no saltaron en estos 90 días.</p>}
      {view.decisions.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Decisiones sobre umbrales <span className="font-normal text-muted-foreground">· {view.decisions.length} · la última el {dayEs(view.decisions[0].at)}</span>
          </summary>
          <ul className="mt-2 max-h-64 space-y-1 overflow-auto text-sm">
            {view.decisions.map((d) => (
              <li key={d.id} className="text-muted-foreground">
                <span className="text-foreground">{dayEs(d.at)}</span> · {d.label}: {d.decision === 'aprobada' ? `cambiado de ${numEs(d.from)} a ${numEs(d.to)}` : `se dejó en ${numEs(d.from)} (proponía ${numEs(d.to)})`} con {d.useful} útiles y {d.noise} de ruido
                {d.by ? ` · ${d.by}` : ''}
                {d.note ? ` · «${d.note}»` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
