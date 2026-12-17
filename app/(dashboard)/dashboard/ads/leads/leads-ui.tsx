'use client';

// Piezas comunes de las pantallas de leads de Google Ads (paquete D): aviso de resultado, calidad del lead y plan de
// saneamiento. Solo muestran lo que da el servidor (sin identificadores de clic).
// 5C: sin códigos del catálogo (LEAD-01…, NEG-06…) en lo que lee la gestora; formato común; «mensaje al cliente» para
// lo que sale hacia el cliente (el «aviso» es solo el interno).
// Lote 6A (U15, U23, U32, «SIMULADO»): el mensaje sale junto al botón pulsado (`FlashAt`), el motivo se pide junto al botón
// que lo necesita (`NoteAsk`), aviso de modo simulado (`SimBanner`) y si los leads del CRM están al día (`CrmLine`).
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { BAND_LABEL, GROUP_LABEL, MEAS_LABEL, type MeasIssue } from '@/lib/ads/lead-rules';
import type { Quality } from '@/lib/ads/lead-views';
import type { PlanView } from '@/lib/ads/lead-measure';
import type { CrmFreshness } from '@/lib/ads/lead-freshness';
import { closeMeasurementStepAction, markMeasurementChangeAction, refreshMeasurementPlanAction, sendMeasurementNoticeAction } from '@/lib/ads/lead-actions';
import { day, money as fmtMoney, pct as fmtPct } from '@/lib/ads/format';

export type Msg = { ok: boolean; text: string; at?: string } | null;
export function Flash({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );
}

/** U15: el mensaje del botón pulsado, en su sitio (`at` = el bloque o la fila del botón). */
export function FlashAt({ msg, at }: { msg: Msg; at: string }) {
  return msg && msg.at === at ? <Flash msg={msg} /> : null;
}

/**
 * U23: el motivo se pide junto al botón que lo necesita (antes, un solo campo «Nota» debajo de cinco botones). `min` = 0 si
 * es opcional. El servidor vuelve a comprobarlo: esto solo evita el viaje y explica qué se pide.
 */
export function NoteAsk({ label, placeholder, min = 0, confirmText, pending, onConfirm, onCancel }: { label: string; placeholder: string; min?: number; confirmText: string; pending: boolean; onConfirm: (note: string) => void; onCancel: () => void }) {
  const [note, setNote] = useState('');
  const short = note.trim().length < min;
  return (
    <div role="group" aria-label={label} className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
      <label className="block text-xs font-medium">
        {label}
        {min > 0 ? ' (obligatorio)' : ' (opcional)'}
        <Input className="mt-1" placeholder={placeholder} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} autoFocus />
      </label>
      {min > 0 && short && note.length > 0 && <p className="text-xs text-muted-foreground">Al menos {min} letras.</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={pending || short} onClick={() => onConfirm(note.trim())}>
          {confirmText}
        </Button>
        <Button size="sm" variant="outline" disabled={pending} onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

/** «SIMULADO»: la herramienta está en modo simulado (como el resto del módulo). */
export function SimBanner({ text }: { text: string }) {
  return (
    <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
      <strong>SIMULADO.</strong> {text}
    </div>
  );
}

/** U32: «Leads del CRM» dice si los datos están al día; si no, la fecha de los datos y que pueden faltar leads. */
export function CrmLine({ crm }: { crm: CrmFreshness | null }) {
  if (!crm) return <span className="text-muted-foreground">Sin GoHighLevel conectado: no hay leads del CRM que mirar.</span>;
  return <span className={crm.state === 'al_dia' ? 'text-muted-foreground' : 'text-warning-strong'}>{crm.text}</span>;
}

/** Dinero sin céntimos y porcentaje entero (formato común de lib/ads/format.ts; lo usan también las otras pantallas de Leads). */
export const money = (n: number | null | undefined, cur = 'EUR') => fmtMoney(n, cur, { decimals: 0 });
export const pct = (n: number | null | undefined) => fmtPct(n);

/** Calidad del lead (LEAD-01..06, LEAD-08, NEG-04, NEG-06 en el catálogo). «Sin datos» cuando no alcanza. */
export function QualityPanel({ q, currency = 'EUR' }: { q: Quality; currency?: string }) {
  const acc = q.campaigns.account;
  return (
    <div className="space-y-5 text-sm">
      {!q.campaigns.enough && (
        <p className="rounded-lg border bg-muted/40 px-3 py-2 text-muted-foreground">
          Sin datos suficientes: {acc.marked} de {acc.leads} leads marcados ({pct(acc.coverage)}). Hacen falta 10 marcados y al menos el 60 % de los leads marcados para que las tasas no engañen (los clientes marcan los que recuerdan).
        </p>
      )}
      <div>
        <h4 className="mb-2 font-medium">Formularios de la web frente a formularios de Google</h4>
        {q.arbiter.enough ? (
          <>
            <p className={q.arbiter.cannibalization ? 'text-warning-strong' : 'text-muted-foreground'}>{q.arbiter.cannibalization ? q.arbiter.detail : 'Nada indica que los formularios de Google estén quitando leads a la web (últimos 3 meses frente a los 3 anteriores).'}</p>
          </>
        ) : (
          <p className="text-muted-foreground">Sin datos: hacen falta 6 meses con conversiones de formulario de Google.</p>
        )}
        <p className="mt-1 text-xs text-muted-foreground">Solo formularios (los leads del CRM no incluyen llamadas ni WhatsApp). {q.combinedCost !== null && `Coste de captación combinado (inversión + cuota de 90 días ÷ ventas): ${money(q.combinedCost, currency)}.`}</p>
      </div>
      <div>
        <h4 className="mb-2 font-medium">Por grupo de campaña</h4>
        <div className="grid gap-2 sm:grid-cols-3">
          {(Object.keys(q.groups) as (keyof Quality['groups'])[]).map((g) => (
            <div key={g} className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">{GROUP_LABEL[g]}</div>
              <div className="mt-1 tabular-nums">
                {q.groups[g].leads} leads · {q.groups[g].qualified} cualificados · {money(q.groups[g].costPerQualified, currency)} por cualificado
              </div>
              {g === 'automatico' && <div className="mt-1 text-xs text-muted-foreground">No está demostrado que sean leads que no habrían llegado igual.</div>}
            </div>
          ))}
        </div>
      </div>
      {/* ADS-17-RESTO: altura acotada y cabecera fija; con muchas campañas no empuja el resto del análisis. */}
      <div className="max-h-[50dvh] overflow-auto">
        <table className="w-full min-w-[640px] text-left">
          <caption className="sr-only">Calidad del lead por campaña</caption>
          <thead className="sticky top-0 z-10 bg-card text-xs text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="py-1.5 pr-2 font-medium">Campaña</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Leads</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Marcados</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">CPL</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Cualificación</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Coste por cualificado</th>
              <th scope="col" className="py-1.5 pr-2 font-medium">Cierre</th>
            </tr>
          </thead>
          <tbody>
            {q.campaigns.rows.map((r) => (
              <tr key={r.nativeId ?? 'none'} className="border-b last:border-b-0">
                <td className="py-1.5 pr-2">
                  {r.name} {r.cheapNotClosing && <Badge tone="warning">Barata pero no cierra</Badge>}
                </td>
                <td className="py-1.5 pr-2 tabular-nums">{r.leads}</td>
                <td className="py-1.5 pr-2 tabular-nums">{r.marked}</td>
                <td className="py-1.5 pr-2 tabular-nums">{money(r.cpl, currency)}</td>
                <td className="py-1.5 pr-2 tabular-nums">{pct(r.qualRate)}</td>
                <td className="py-1.5 pr-2 tabular-nums">{money(r.costPerQualified, currency)}</td>
                <td className="py-1.5 pr-2 tabular-nums">{pct(r.closeRate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {q.campaigns.rows.some((r) => r.cheapNotClosing) && <p className="-mt-4 text-xs text-muted-foreground">Antes de culpar a la campaña: si la mezcla de términos no cambió, la causa puede ser comercial (cómo se atiende al lead).</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <h4 className="mb-1 font-medium">Qué optimizar</h4>
          <p className="text-muted-foreground">{q.ladder.text}</p>
        </div>
        <div>
          <h4 className="mb-1 font-medium">Tasa de cierre por trimestre</h4>
          <p className="text-muted-foreground">
            {q.closeRate.enough ? `Último trimestre ${pct(q.closeRate.current.rate)} (${q.closeRate.current.sales} ventas) frente a ${pct(q.closeRate.previous.rate)}.${q.closeRate.drop ? ' Ha caído más de un tercio: si la mezcla de términos no cambió, la causa es comercial.' : ''}` : 'Sin datos: hacen falta 3 ventas en cada trimestre. Con 2 ventas al mes solo se ve a esta escala.'}
          </p>
        </div>
        <div>
          <h4 className="mb-1 font-medium">Spam por franja horaria</h4>
          {q.spam.enough ? (
            <ul className="text-muted-foreground">
              {q.spam.rows.map((r) => (
                <li key={r.band}>
                  {BAND_LABEL[r.band]}: {r.invalid} no válidos de {r.marked} ({pct(r.rate)}) {r.signal && <Badge tone="warning">señal</Badge>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Sin datos: hacen falta 10 leads no válidos.</p>
          )}
        </div>
        <div>
          <h4 className="mb-1 font-medium">Fuera de zona</h4>
          <p className="text-muted-foreground">{q.outOfZone.enough ? `${q.outOfZone.outside} de ${q.outOfZone.marked} (${pct(q.outOfZone.rate)})${q.outOfZone.signal ? ': más del 10 %, revisar la segmentación por ubicación («presencia»).' : '.'}` : 'Sin datos.'}</p>
        </div>
        <div>
          <h4 className="mb-1 font-medium">Valor de cada etapa</h4>
          <p className="text-muted-foreground">
            {q.stageValues.enough ? q.stageValues.rows.map((r) => `${r.stage === 'valido' ? 'Válido' : 'Cualificado'}: ${pct(r.pSale)} de llegar a venta → ${money(r.value, currency)}`).join(' · ') + '. Es el punto de equilibrio, no lo máximo a pagar.' : 'Sin datos: hacen falta 3 ventas con valor.'}
          </p>
        </div>
        <div>
          <h4 className="mb-1 font-medium">Por vía de entrada</h4>
          <p className="text-muted-foreground">{q.vias.length ? q.vias.map((v) => `${v.via}: ${pct(v.qualRate)} (${v.marked})`).join(' · ') : 'Sin datos (5 marcados por vía).'}</p>
        </div>
      </div>
      {q.services.length > 0 && <p className="text-xs text-muted-foreground">Por servicio: {q.services.map((s) => `${s.service} ${pct(s.qualRate)} (${s.marked})`).join(' · ')}</p>}
    </div>
  );
}

// 5C: lo que sale hacia el cliente es un «mensaje al cliente» (las claves `aviso_*` de la base no cambian).
const STATUS_LABEL: Record<string, string> = { propuesta: 'Propuesta', aviso_borrador: 'Mensaje al cliente en aprobación', aviso_enviado: 'Mensaje al cliente enviado', en_paralelo: 'Series en paralelo', hecho: 'Hecho', descartado: 'Descartado' };

/** Plan de saneamiento de la medición por tandas (paso 8). */
export function PlanPanel({ rows, standing, canEdit }: { rows: PlanView[]; standing: MeasIssue[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [oldA, setOldA] = useState('');
  const [newA, setNewA] = useState('');
  const [note, setNote] = useState('');
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, okText: string, at: string) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: okText, at } : { ok: false, text: r.error ?? 'Error', at });
      if (r.ok) router.refresh();
    });
  // ADS-17-RESTO: lo abierto (lo que pide una acción) a la vista, por semana; lo cerrado o descartado, plegado con su
  // recuento. Ninguna acción cambia: los cerrados nunca tenían botones.
  const isClosed = (r: PlanView) => r.status === 'hecho' || r.status === 'descartado';
  const openRows = rows.filter((r) => !isClosed(r));
  const closedRows = rows.filter(isClosed);
  const weeks = [...new Set(openRows.map((r) => r.week))];
  const renderItem = (r: PlanView) => (
                    <li key={r.id} className="rounded-lg border p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong>{r.accountName}</strong>
                        {r.clientName && <span className="text-muted-foreground">· {r.clientName}</span>}
                        <Badge tone={r.status === 'hecho' ? 'success' : r.status === 'descartado' ? 'neutral' : 'info'}>{STATUS_LABEL[r.status] ?? r.status}</Badge>
                        <Badge tone="neutral">{MEAS_LABEL[r.kind as keyof typeof MEAS_LABEL] ?? r.kind.replace(/_/g, ' ')}</Badge>
                        <Badge tone="neutral">Receta: {r.recipe === 'degradar' ? 'degradar una acción' : r.recipe === 'sustituir' ? 'nueva en secundaria y luego cambiar' : 'tarea'}</Badge>
                      </div>
                      <p className="mt-1">{r.title}</p>
                      <p className="text-muted-foreground">{r.detail}</p>
                      <p className="mt-1">
                        <span className="font-medium">Una acción:</span> {r.oneAction}
                      </p>
                      {r.changesReport && r.status === 'propuesta' && <p className="mt-1 text-warning-strong">Este cambio hará caer las conversiones del informe del cliente: primero, el mensaje al cliente.</p>}
                      {r.series.length > 0 && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Series (antigua / nueva por semana, hasta el {day(r.parallelUntil)}): {r.series.map((s) => `${day(s.week)}: ${s.old} / ${s.neu}`).join(' · ')}
                        </p>
                      )}
                      {canEdit && !['hecho', 'descartado'].includes(r.status) && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {r.status === 'propuesta' && r.clientName && (
                            <Button size="sm" variant="outline" onClick={() => { setOpen(`aviso:${r.id}`); setSubject(''); setBody(''); }}>
                              Mensaje al cliente…
                            </Button>
                          )}
                          {(r.status === 'propuesta' || r.status === 'aviso_enviado') && (
                            <Button size="sm" variant="outline" onClick={() => { setOpen(`cambio:${r.id}`); setOldA(''); setNewA(''); }}>
                              Cambio hecho en Google Ads…
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => { setOpen(`cerrar:${r.id}`); setNote(''); }}>
                            Cerrar o descartar…
                          </Button>
                        </div>
                      )}
                      {open === `aviso:${r.id}` && (
                        <div className="mt-2 space-y-2">
                          <p className="text-xs text-muted-foreground">Deja el asunto y el texto vacíos para usar el borrador. Se entrega a Comunicaciones con la política de aprobación del cliente; pasa a «mensaje al cliente enviado» cuando sale de verdad.</p>
                          <Input placeholder="Asunto (opcional)" value={subject} onChange={(e) => setSubject(e.target.value)} />
                          <textarea className="min-h-24 w-full rounded-md border bg-background p-2 text-sm" placeholder="Texto (opcional; por defecto, el borrador)" value={body} onChange={(e) => setBody(e.target.value)} />
                          <Button size="sm" disabled={pending} onClick={() => run(() => sendMeasurementNoticeAction(r.id, subject, body), 'Mensaje al cliente entregado a Comunicaciones (sale cuando se apruebe).', `plan:${r.id}`)}>
                            Pasar a Comunicaciones
                          </Button>
                        </div>
                      )}
                      {open === `cambio:${r.id}` && (
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          <label className="text-xs">
                            {r.recipe === 'sustituir' ? 'Acción antigua (sigue de principal por ahora)' : 'Acción que pasó a secundaria'}
                            <select className="mt-1 w-full rounded-md border bg-background p-1.5 text-sm" value={oldA} onChange={(e) => setOldA(e.target.value)}>
                              <option value="">—</option>
                              {r.actions.map((a) => (
                                <option key={a.resourceName} value={a.resourceName}>
                                  {a.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="text-xs">
                            {r.recipe === 'sustituir' ? 'Acción nueva (en secundaria)' : 'Acción que queda de principal (opcional)'}
                            <select className="mt-1 w-full rounded-md border bg-background p-1.5 text-sm" value={newA} onChange={(e) => setNewA(e.target.value)}>
                              <option value="">—</option>
                              {r.actions.map((a) => (
                                <option key={a.resourceName} value={a.resourceName}>
                                  {a.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <div className="sm:col-span-2">
                            <Button size="sm" disabled={pending} onClick={() => run(() => markMeasurementChangeAction(r.id, { oldAction: oldA || null, newAction: newA || null, weeks: 6 }), 'Series en paralelo durante 6 semanas.', `plan:${r.id}`)}>
                              Guardar
                            </Button>
                          </div>
                        </div>
                      )}
                      {open === `cerrar:${r.id}` && (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <Input className="max-w-sm" placeholder="Nota (obligatoria para descartar)" value={note} onChange={(e) => setNote(e.target.value)} />
                          <Button size="sm" disabled={pending} onClick={() => run(() => closeMeasurementStepAction(r.id, 'hecho', note), 'Cerrado.', `plan:${r.id}`)}>
                            Hecho
                          </Button>
                          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => closeMeasurementStepAction(r.id, 'descartado', note), 'Descartado (no se vuelve a proponer en 90 días).', `plan:${r.id}`)}>
                            Descartar
                          </Button>
                        </div>
                      )}
                      <div className="mt-1">
                        <FlashAt msg={msg} at={`plan:${r.id}`} />
                      </div>
                    </li>
  );
  return (
    <Section
      title="Saneamiento de la medición"
      description="Cuentas con algo que arreglar en la medición, 2-3 por semana, por nivel de cliente, una acción cada vez. Antes de cambiar algo que hará caer las conversiones del informe, un mensaje al cliente que revisa y envía una persona. Después, las dos series en paralelo 4-6 semanas. La herramienta no cambia nada en Google Ads."
      summary={rows.length ? `${openRows.length} ${openRows.length === 1 ? 'paso abierto' : 'pasos abiertos'} · ${closedRows.length} ${closedRows.length === 1 ? 'cerrado' : 'cerrados'}` : undefined}
      actions={
        canEdit ? (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => refreshMeasurementPlanAction(), 'Plan recalculado.', 'plan')}>
            Recalcular el plan
          </Button>
        ) : undefined
      }
    >
      <FlashAt msg={msg} at="plan" />
      {!rows.length ? (
        <p className="text-sm text-muted-foreground">Nada que sanear ahora (o falta descargar las cuentas). El plan se recalcula cada día.</p>
      ) : (
        <div className="space-y-4">
          {!openRows.length && <p className="text-sm text-muted-foreground">Ningún paso abierto: todo lo propuesto está cerrado o descartado.</p>}
          {weeks.map((w) => (
            <div key={w}>
              <h4 className="mb-2 text-sm font-medium">Semana del {day(w)}</h4>
              <ul className="space-y-2">{openRows.filter((r) => r.week === w).map(renderItem)}</ul>
            </div>
          ))}
          {closedRows.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">
                Cerrados y descartados <span className="font-normal text-muted-foreground">· {closedRows.length}</span>
              </summary>
              <ul className="mt-2 max-h-[50dvh] space-y-2 overflow-auto">{closedRows.map(renderItem)}</ul>
            </details>
          )}
        </div>
      )}
      {standing.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-medium">
            En cada cuenta de la semana, además <span className="font-normal text-muted-foreground">· {standing.length}</span>
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            {standing.map((t) => (
              <li key={t.kind}>
                <span className="text-foreground">{t.title}.</span> {t.detail}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Section>
  );
}
