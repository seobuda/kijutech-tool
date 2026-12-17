'use client';

// Google Ads · Ajustes · Calibración (tanda 3, lote 3C, mejora N1). Repetición de los últimos 90 días de cada cuenta con
// las reglas de hoy, sin avisar ni gastar cupo: cuántas veces habría saltado cada aviso, con qué nivel y ejemplos, y una
// recomendación por regla. Es la puerta de salida antes de encender los avisos con cuentas reales.
import { Fragment, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronRight, CircleCheck, Gauge, RotateCcw, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { markAdsCalibrationAction, runAdsCalibrationAction } from '@/lib/ads/calibration-actions';
import type { CalibrationView as View, Verdict } from '@/lib/ads/replay';

const VERDICT: Record<Verdict, { label: string; tone: 'success' | 'danger' | 'neutral' | 'warning' }> = {
  lista: { label: 'Lista para encender', tone: 'success' },
  poca_prueba: { label: 'Sin ruido, poca prueba', tone: 'warning' },
  ruidosa: { label: 'Demasiado ruidosa', tone: 'danger' },
  sin_datos: { label: 'Sin datos', tone: 'warning' },
  no_se_puede: { label: 'No se puede repetir', tone: 'neutral' }
};
const CHANNEL: Record<string, string> = { interrupcion: 'interrupción', parte: 'parte', lote: 'lote' };
const LEVEL_WORD: Record<string, string> = { cero: 'a cero', inflada: 'inflada', etiqueta: 'etiqueta desaparecida', alarma: 'alarma', sospecha: 'sospecha', alarma_sola: 'alarma sin segunda señal', dia: 'un día', mes: 'el mes', horas: 'por horas' };
const levelText = (l: string) => l.split(' · ').map((x) => LEVEL_WORD[x] ?? x.replace(/_/g, ' ')).join(' · ');
const num = (v: number | null) => (v === null ? '—' : v.toFixed(2).replace('.', ','));
const fmtDay = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;

export function CalibracionView({ view }: { view: View }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [marks, setMarks] = useState(view.marks);

  const run = () =>
    start(async () => {
      const r = await runAdsCalibrationAction();
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      router.refresh();
    });

  const mark = (id: string, m: 'real' | 'falsa') =>
    start(async () => {
      const next = marks[id] === m ? null : m;
      const r = await markAdsCalibrationAction(id, next);
      if (!r.ok) {
        setMsg({ ok: false, text: r.error });
        return;
      }
      setMarks((x) => {
        const copy = { ...x };
        if (next) copy[id] = next;
        else delete copy[id];
        return copy;
      });
    });

  const st = view.state;
  const replayable = view.verdicts.filter((v) => v.verdict !== 'no_se_puede');
  const notReplayable = view.verdicts.filter((v) => v.verdict === 'no_se_puede');

  return (
    <Section
      title="Calibración: repetición de 90 días"
      description="Antes de encender los avisos con cuentas reales: se repiten los últimos 90 días de cada cuenta seguida con las reglas de hoy, día a día, sin crear avisos ni gastar cupo (solo lee lo ya descargado). Cuenta cuántas veces habría saltado cada aviso. Objetivo por cuenta: menos de 1 interrupción al mes y menos de 4 avisos del parte a la semana. Se repite sola cada lunes."
    >
      {/* ADS-17-RESTO: `Section` ya pone su relleno; `-m-5` evita el doble margen de los bloques con borde. */}
      <div className="-m-5">
      <div className="flex flex-wrap items-center gap-3 px-5 py-4">
        <Button variant="outline" onClick={run} disabled={pending}>
          <RotateCcw aria-hidden /> {pending ? 'Un momento…' : 'Repetir 90 días'}
        </Button>
        {st && (
          <span className="text-sm text-muted-foreground">
            Última repetición: {new Date(st.at).toLocaleString('es-ES')} · {st.by === 'semanal' ? 'automática (lunes)' : `por ${st.by}`} · {view.accounts.length} cuenta{view.accounts.length === 1 ? '' : 's'}
            {st.mode === 'sim' ? ' · datos simulados' : ''}
          </span>
        )}
        {/* Tanda 6 (6.1): la repetición repartida por persona y «qué habrías perdido» con cada cambio de umbral. */}
        <Link href="/dashboard/ads/ajustes/previa" className="text-sm underline">
          Vista previa: qué le llegaría a cada persona y qué perderías al cambiar un umbral
        </Link>
      </div>
      {msg && (
        <p role="status" className={`flex items-start gap-1.5 px-5 pb-3 text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>
          {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
          <span>{msg.text}</span>
        </p>
      )}
      {st?.mode === 'sim' && <p className="px-5 pb-3 text-sm text-warning-strong">Esta repetición es del modo simulado: sirve para ver que funciona, no para decidir qué avisos encender con cuentas reales.</p>}
      {!st ? (
        <EmptyState
          className="m-5"
          icon={Gauge}
          title="Aún no se ha repetido"
          description="Pulsa «Repetir 90 días» cuando haya cuentas seguidas con su histórico descargado. Tarda un minuto o dos y no gasta cupo de Google Ads."
        />
      ) : (
        <>
          {/* ADS-17-RESTO: ~30 avisos con sus ejemplos: altura acotada y cabecera fija (PA-12). */}
          <div className="max-h-[65dvh] overflow-auto border-t">
            <table className="w-full text-sm">
              <caption className="sr-only">Recomendación por aviso</caption>
              <thead className="sticky top-0 z-10 bg-card text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th scope="col" className="px-5 py-2 font-medium">Aviso</th>
                  <th scope="col" className="px-3 py-2 font-medium">Recomendación</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Veces</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Interrupciones por cuenta y mes</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Parte por cuenta y semana</th>
                </tr>
              </thead>
              <tbody>
                {replayable.map((v) => {
                  const isOpen = open === v.kind;
                  const rows = view.accounts.map((a) => ({ a, t: a.rules[v.kind] })).filter((x) => x.t);
                  return (
                    <Fragment key={v.kind}>
                      <tr className="border-b align-top">
                        <td className="px-5 py-2.5">
                          <button type="button" className="flex items-start gap-1 text-left font-medium hover:underline" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : v.kind)}>
                            {isOpen ? <ChevronDown className="mt-0.5 size-4 shrink-0" aria-hidden /> : <ChevronRight className="mt-0.5 size-4 shrink-0" aria-hidden />}
                            {v.n}. {v.label}
                          </button>
                          {v.limit && <div className="mt-1 pl-5 text-xs text-muted-foreground">{v.limit}</div>}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge tone={VERDICT[v.verdict].tone}>{VERDICT[v.verdict].label}</Badge>
                          <div className="mt-1 max-w-md text-xs text-muted-foreground">{v.text}</div>
                          {v.useful && v.useful.decided > 0 && (
                            <div className="mt-1 max-w-md text-xs">
                              Con las respuestas a los avisos y estas marcas: {v.useful.useful} de {v.useful.decided} útiles{v.useful.verdict === 'ruidosa' ? ' (ruidosa)' : ''}.{' '}
                              <Link href="/dashboard/ads/aprendizaje" className="underline">
                                {v.useful.proposal ? 'Ver la propuesta de umbral' : 'Ver en Aprendizaje'}
                              </Link>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{v.episodes}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{num(v.interruptionsPerAccountMonth)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{num(v.partePerAccountWeek)}</td>
                      </tr>
                      {isOpen && (
                        <tr className="border-b bg-muted/30">
                          <td colSpan={5} className="px-5 py-3">
                            {rows.length === 0 ? (
                              <p className="text-sm text-muted-foreground">Ninguna cuenta repetida.</p>
                            ) : (
                              <ul className="space-y-3">
                                {rows.map(({ a, t }) => (
                                  <li key={a.accountId}>
                                    <div className="text-sm font-medium">{a.name}</div>
                                    <div className="text-xs text-muted-foreground">
                                      {t!.episodes} vez{t!.episodes === 1 ? '' : 'es'} ({t!.interrupciones} interrupción{t!.interrupciones === 1 ? '' : 'es'}, {t!.parte} en el parte) · {t!.findingDays} día{t!.findingDays === 1 ? '' : 's'} con el aviso abierto · {t!.checked} comprobados, {t!.unchecked} sin comprobar
                                      {Object.keys(t!.levels).length > 0 && <> · {Object.entries(t!.levels).map(([l, n]) => `${levelText(l)}: ${n}`).join(', ')}</>}
                                      {t!.unchecked > 0 && t!.lastUnchecked && <span className="block">Último «sin comprobar»: {t!.lastUnchecked}</span>}
                                    </div>
                                    {t!.examples.length > 0 && (
                                      <ul className="mt-1.5 space-y-1.5">
                                        {[...t!.examples].reverse().map((ex) => (
                                          <li key={ex.id} className="flex flex-wrap items-center gap-2 text-sm">
                                            <span className="tabular-nums text-muted-foreground">{fmtDay(ex.day)}</span>
                                            <Badge tone={ex.channel === 'interrupcion' ? 'warning' : 'neutral'}>{CHANNEL[ex.channel] ?? ex.channel}</Badge>
                                            <span className="min-w-0 flex-1">{ex.title}</span>
                                            <span className="flex gap-1">
                                              <Button size="sm" variant={marks[ex.id] === 'real' ? 'default' : 'outline'} disabled={pending} aria-pressed={marks[ex.id] === 'real'} onClick={() => mark(ex.id, 'real')}>
                                                Era real
                                              </Button>
                                              <Button size="sm" variant={marks[ex.id] === 'falsa' ? 'default' : 'outline'} disabled={pending} aria-pressed={marks[ex.id] === 'falsa'} onClick={() => mark(ex.id, 'falsa')}>
                                                Falsa
                                              </Button>
                                            </span>
                                          </li>
                                        ))}
                                      </ul>
                                    )}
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

          <div className="border-t px-5 py-4">
            <h3 className="text-sm font-medium">Carga por cuenta (todos los avisos repetidos)</h3>
            {view.accounts.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">No hay cuentas seguidas que repetir. Activa el seguimiento de las cuentas en esta página.</p>
            ) : (
              <ul className="mt-2 max-h-64 space-y-1 overflow-auto text-sm">
                {view.accounts.map((a) => (
                  <li key={a.accountId} className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{a.name}</span>
                    {a.error ? (
                      <span className="text-destructive">{a.error}</span>
                    ) : (
                      <>
                        <Badge tone={a.load.ok ? 'success' : 'danger'}>{a.load.ok ? 'dentro del objetivo' : 'demasiados avisos'}</Badge>
                        <span className="text-muted-foreground">
                          {num(a.load.interruptionsPerMonth)} interrupciones al mes · {num(a.load.partePerWeek)} avisos del parte a la semana · {a.days} días repetidos
                        </span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <details className="border-t px-5 py-4">
            <summary className="cursor-pointer text-sm font-medium">
              No se pueden repetir <span className="font-normal text-muted-foreground">· {notReplayable.length} {notReplayable.length === 1 ? 'aviso' : 'avisos'} y el límite general</span>
            </summary>
            <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
              {notReplayable.map((v) => (
                <li key={v.kind}>
                  <span className="text-foreground">
                    {v.n}. {v.label}:
                  </span>{' '}
                  {v.text.replace(/^No se puede repetir: /, '')}
                </li>
              ))}
              <li>
                <span className="text-foreground">Límite general:</span> el estado de cada campaña y los presupuestos de entonces se reconstruyen con el historial de cambios guardado desde que se conectó la cuenta; antes de eso se usa el de hoy. Si un presupuesto cambió después de un día, ese día no se mira su gasto. Los avisos que no se pueden repetir (página caída, cuenta que no sirve, fuente sin datos) no tapan aquí a los demás como en la evaluación real: las cifras son un techo, algo por encima de lo que llegaría.
              </li>
            </ul>
          </details>
        </>
      )}
      </div>
    </Section>
  );
}
