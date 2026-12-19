'use client';

// Leads de un cliente (paquete D). Cada bloque guarda por separado y dice qué ha pasado. La lista semanal la envía una
// persona («Enviar» la entrega a Comunicaciones con la política de aprobación) y las marcas las confirma una persona.
// Lote 6A: el mensaje sale junto al botón pulsado (U15); el motivo se pide junto al botón que lo necesita (U23); la lista
// separa «Guardar marcas» de «Cerrar la lista (quedan N sin marcar)», «Descartar» pide confirmación y «Copiar texto» dice
// «Copiado» (U22); si los leads del CRM están al día (U32); y el aviso «SIMULADO».
import { esEcho, parseEsNumber, toEsInput } from '@/lib/ads/es-number';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Badge, EmptyState } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { INVALID_LABEL, INVALID_REASONS, LEAD_STAGES, STAGE_LABEL, weeklyListPlain, type InvalidReason, type LeadStage } from '@/lib/ads/lead-rules';
import { money as formatAmount } from '@/lib/ads/format';
import type { LeadPreview } from '@/lib/ads/lead-manual';
import type { ClientLeadsView, ListView } from '@/lib/ads/lead-views';
import {
  prepareLeadUploadAction,
  runLeadUploadsNowAction,
  confirmLeadListAction,
  deleteClientLeadDataAction,
  discardLeadListAction,
  markLeadAction,
  markLeadListSentElsewhereAction,
  pasteLeadReplyAction,
  prepareLeadListNowAction,
  runCaptureCheckAction,
  sendLeadListAction,
  setLeadClientAuthAction,
  setLeadPurgeHoldAction,
  setLeadSensitiveAction,
  setLeadSensitiveCaptureAction,
  setLeadTestConsentAction,
  setLeadUploadAction,
  setLeadUploadConfigAction,
  setLeadWeeklyListAction,
  suppressLeadAction
} from '@/lib/ads/lead-actions';
import { CrmLine, FlashAt, NoteAsk, QualityPanel, SimBanner, money, pct, type Msg } from '../leads-ui';
import { CohortSection } from './cohort-view';
import { when } from '@/lib/ads/format';
import { initialMarks, pickedMarks, unmarkedCount, type ListMark } from '@/lib/ads/lead-list-marks';

type Res = { ok: boolean; error?: string; kept?: number; reverted?: number };
type Run = (fn: () => Promise<Res>, ok: string | ((r: Res) => string), at: string) => void;
/** Lote final: lo que pasó con las marcas quitadas («Sin marcar» en un contacto ya marcado desde una lista). */
const listMarkNote = (r: Res): string =>
  `${r.reverted ? ` ${r.reverted} marca${r.reverted === 1 ? '' : 's'} quitada${r.reverted === 1 ? '' : 's'}.` : ''}${r.kept ? ` ${r.kept} no se ha${r.kept === 1 ? '' : 'n'} podido quitar: ya se subi${r.kept === 1 ? 'ó' : 'eron'} a Google (márcalo en el lead si cambia).` : ''}`;
/** Listas que ya no piden nada (ADS-17-RESTO: van plegadas en «Listas anteriores»). */
const LIST_DONE = new Set(['cerrada', 'descartada']);
/** U23: qué acción espera su motivo (se pide junto a su botón). */
type Ask = 'autorizar' | 'conservar' | 'sensible' | 'no_sensible' | 'captura_sensible' | null;

export function ClientLeads({ view, canEdit, isSuper }: { view: ClientLeadsView; canEdit: boolean; isSuper: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const id = view.client.id;
  const sw = view.switches;
  const isAdmin = view.isAdmin;
  const run: Run = (fn, okText, at) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: typeof okText === 'function' ? okText(r) : okText, at } : { ok: false, text: r.error ?? 'Error', at });
      if (r.ok) {
        setAsk(null);
        router.refresh();
      }
    });

  return (
    <div className="space-y-6">
      {view.simulated && <SimBanner text="Google Ads está en modo simulado. Este cliente es real: aquí solo se ve lo que haya de verdad en su CRM (las pantallas de Google Ads usan datos inventados)." />}
      <Section title="Interruptores del cliente" description="Sin la consulta legal (cuenta) y la autorización del cliente no se guarda nada. Un cliente de sector sensible no guarda el identificador de clic ni sube nada (ante la duda, sensible).">
        <div className="space-y-3 text-sm">
          {view.gate.reasons.capture && <p className="text-warning-strong">{view.gate.reasons.capture}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Switch
              aria-label="Cliente autorizado"
              checked={sw.authorized}
              disabled={pending || !isAdmin || ask === 'autorizar'}
              onCheckedChange={(v) => {
                if (v) setAsk('autorizar');
                else if (window.confirm('¿Retirar la autorización? Sus datos de leads se borran en 30 días salvo que se anote por qué conservarlos.')) run(() => setLeadClientAuthAction(id, false, ''), 'Autorización retirada: sus datos se borran en 30 días salvo que se anote por qué conservarlos.', 'autorizar');
              }}
            />
            <span>Cliente autorizado {sw.authorizationNote ? `· ${sw.authorizationNote}` : ''}</span>
          </div>
          {ask === 'autorizar' && (
            <NoteAsk label="Cómo autorizó el cliente" placeholder="p. ej. contrato de encargo firmado el 3 dic" min={5} confirmText="Autorizar" pending={pending} onCancel={() => setAsk(null)} onConfirm={(n) => run(() => setLeadClientAuthAction(id, true, n), 'Cliente autorizado.', 'autorizar')} />
          )}
          <FlashAt msg={msg} at="autorizar" />
          {sw.revokedAt && (
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span>Autorización retirada el {sw.revokedAt.slice(0, 10)}. {sw.purgeHoldNote ? `Se conservan: ${sw.purgeHoldNote}` : 'Los datos se borran a los 30 días.'}</span>
                {isAdmin &&
                  (sw.purgeHoldNote ? (
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setLeadPurgeHoldAction(id, null), 'Se borrarán a su plazo.', 'conservar')}>
                      Dejar que se borren
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" disabled={pending || ask === 'conservar'} onClick={() => setAsk('conservar')}>
                      Conservarlos…
                    </Button>
                  ))}
              </div>
              {ask === 'conservar' && <NoteAsk label="Por qué se conservan" placeholder="p. ej. reclamación abierta del cliente" min={5} confirmText="Conservarlos" pending={pending} onCancel={() => setAsk(null)} onConfirm={(n) => run(() => setLeadPurgeHoldAction(id, n), 'Se conservan.', 'conservar')} />}
              <FlashAt msg={msg} at="conservar" />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span>Sector:</span>
            {sw.sensitive === true ? <Badge tone="danger">Sensible</Badge> : sw.sensitive === false ? <Badge tone="success">No sensible</Badge> : <Badge tone="warning">Sin revisar</Badge>}
            {view.sensitiveSuggestion.suggested && <span className="text-xs text-warning-strong">Parece sensible {view.sensitiveSuggestion.why}.</span>}
            {isAdmin && (
              <>
                <Button size="sm" variant="outline" disabled={pending || ask === 'sensible'} onClick={() => setAsk('sensible')}>
                  Sensible…
                </Button>
                <Button size="sm" variant="outline" disabled={pending || ask === 'no_sensible'} onClick={() => setAsk('no_sensible')}>
                  No sensible (con motivo)…
                </Button>
              </>
            )}
          </div>
          {ask === 'sensible' && <NoteAsk label="Nota" placeholder="p. ej. clínica: datos de salud" confirmText="Marcar sensible" pending={pending} onCancel={() => setAsk(null)} onConfirm={(n) => run(() => setLeadSensitiveAction(id, true, n), 'Marcado sensible.', 'sector')} />}
          {ask === 'no_sensible' && <NoteAsk label="Por qué no es sensible" placeholder="p. ej. fontanería: sin datos de salud ni de menores" min={5} confirmText="Marcar no sensible" pending={pending} onCancel={() => setAsk(null)} onConfirm={(n) => run(() => setLeadSensitiveAction(id, false, n), 'Marcado no sensible.', 'sector')} />}
          <FlashAt msg={msg} at="sector" />
          {sw.sensitive === true && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <Switch
                  aria-label="Guardar el enlace en sector sensible"
                  checked={sw.sensitiveCaptureAllowed}
                  disabled={pending || !isSuper || ask === 'captura_sensible'}
                  onCheckedChange={(v) => (v ? setAsk('captura_sensible') : run(() => setLeadSensitiveCaptureAction(id, false, ''), 'Guardado.', 'captura_sensible'))}
                />
                <span className="text-xs">Guardar el enlace lead ↔ clic pese a ser sensible (solo super_admin, con lo que dijo la asesoría).</span>
              </div>
              {ask === 'captura_sensible' && <NoteAsk label="Qué dijo la asesoría para este cliente" placeholder="p. ej. asesoría X, 3 dic: permitido con consentimiento expreso" min={5} confirmText="Permitir" pending={pending} onCancel={() => setAsk(null)} onConfirm={(n) => run(() => setLeadSensitiveCaptureAction(id, true, n), 'Guardado.', 'captura_sensible')} />}
              <FlashAt msg={msg} at="captura_sensible" />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Switch aria-label="Lista semanal" checked={sw.weeklyList} disabled={pending || !isAdmin || !sw.authorized} onCheckedChange={(v) => run(() => setLeadWeeklyListAction(id, v), 'Guardado.', 'lista_semanal')} />
            <span>Lista semanal «¿cuáles eran buenos?» (un borrador cada lunes; lo envía una persona)</span>
          </div>
          <FlashAt msg={msg} at="lista_semanal" />
        </div>
      </Section>

      <Section title="Captura del identificador de clic" description="El script de la guía guarda gclid, gbraid y wbraid con el consentimiento del visitante y los pone en el formulario.">
        <div className="space-y-2 text-sm">
          <p>
            Fuga: {view.leak.enough ? <span className={view.leak.signal ? 'text-warning-strong' : ''}>{pct(view.leak.rate)} de {view.leak.google} leads de Google en 30 días llegan sin identificador{view.leak.signal ? ' (más del 20 %: revisar la instalación).' : '.'}</span> : 'pocos leads de Google en 30 días para medirla.'}
          </p>
          <p>
            Prueba de instalación: abrir la landing con <code className="rounded bg-muted px-1">?gclid={view.testCode}-1</code> y enviar el formulario.{' '}
            {view.captureVerifiedAt ? <Badge tone="success">Verificada el {view.captureVerifiedAt.slice(0, 10)}</Badge> : <Badge>Pendiente</Badge>}{' '}
            {sw.testConsentAt ? <span className="text-xs text-muted-foreground">Permiso del cliente para el lead de prueba: {sw.testConsentAt.slice(0, 10)}.</span> : <span className="text-xs text-warning-strong">Falta el permiso del cliente (crea un contacto en su CRM y puede disparar sus automatizaciones).</span>}
          </p>
          {isAdmin && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setLeadTestConsentAction(id, !sw.testConsentAt), 'Guardado.', 'permiso_prueba')}>
              {sw.testConsentAt ? 'Quitar el permiso de prueba' : 'El cliente permite el lead de prueba'}
            </Button>
          )}
          <FlashAt msg={msg} at="permiso_prueba" />
          <div>
            <p className="font-medium">Landings con gasto (el identificador sobrevive a las redirecciones):</p>
            {view.captureCheck.results?.length ? (
              <ul className="text-xs">
                {view.captureCheck.results.map((r) => (
                  <li key={r.url}>
                    {r.carries ? '✓' : r.carries === false ? '✗' : '?'} {r.url}: {r.note}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">Sin comprobar todavía (se hace los lunes).</p>
            )}
            {canEdit && (
              <Button className="mt-1" size="sm" variant="outline" disabled={pending} onClick={() => run(() => runCaptureCheckAction(id), 'Comprobado.', 'captura')}>
                Comprobar ahora
              </Button>
            )}
            <FlashAt msg={msg} at="captura" />
          </div>
          <Link className="text-xs underline" href="/dashboard/ads/leads/guia">
            Guía de instalación para el equipo de web
          </Link>
        </div>
      </Section>

      <Section
        title="Lista semanal"
        description="Borrador con los contactos de la semana (fecha, hora y formulario: el cliente los reconoce en su CRM). Lo revisa y lo envía una persona; la respuesta se une sola y una persona confirma las marcas. «Bueno» = válido; la venta se marca aparte."
        actions={
          canEdit && view.gate.weeklyList ? (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => prepareLeadListNowAction(id), 'Borrador preparado (si había leads la semana pasada).', 'preparar')}>
              Preparar la de la semana pasada
            </Button>
          ) : undefined
        }
      >
        <FlashAt msg={msg} at="preparar" />
        {!view.gate.weeklyList && <p className="text-sm text-muted-foreground">{view.gate.reasons.weeklyList}</p>}
        {view.lists.length ? (
          // ADS-17-RESTO: las listas que piden algo (borrador, enviada, respondida) a la vista; las cerradas o descartadas,
          // plegadas con su recuento.
          <div className="space-y-3">
            {view.lists
              .filter((l) => !LIST_DONE.has(l.status))
              .map((l) => (
                <ListCard key={l.id} l={l} canEdit={canEdit} pending={pending} run={run} msg={msg} />
              ))}
            {view.lists.every((l) => LIST_DONE.has(l.status)) && <p className="text-sm text-muted-foreground">Ninguna lista abierta.</p>}
            {view.lists.some((l) => LIST_DONE.has(l.status)) && (
              <details className="text-sm">
                <summary className="cursor-pointer font-medium">
                  Listas anteriores <span className="font-normal text-muted-foreground">· {view.lists.filter((l) => LIST_DONE.has(l.status)).length}</span>
                </summary>
                <div className="mt-2 max-h-[50dvh] space-y-3 overflow-auto">
                  {view.lists
                    .filter((l) => LIST_DONE.has(l.status))
                    .map((l) => (
                      <ListCard key={l.id} l={l} canEdit={canEdit} pending={pending} run={run} msg={msg} />
                    ))}
                </div>
              </details>
            )}
          </div>
        ) : (
          view.gate.weeklyList && <p className="text-sm text-muted-foreground">Ninguna lista todavía: el lunes se prepara la de la semana anterior.</p>
        )}
      </Section>

      <Section title="Leads de los últimos 90 días" description="Marca cada lead. La plataforma y si trae identificador se ven; el identificador en sí, nunca.">
        <p className="mb-2 text-sm">
          <CrmLine crm={view.crm} />
        </p>
        {!view.gate.quality ? (
          <p className="text-sm text-muted-foreground">{view.gate.reasons.capture ?? 'Apagado.'}</p>
        ) : !view.links.length ? (
          <EmptyState title="Sin leads todavía" description={view.crm && view.crm.state !== 'al_dia' ? 'La descarga del CRM no está al día: puede que sí haya leads que aún no han llegado.' : 'Llegan con la descarga diaria de GoHighLevel una vez autorizado el cliente.'} />
        ) : (
          // ADS-17-RESTO: 90 días de leads pueden ser cientos de filas: altura acotada con la cabecera fija (PA-12).
          <div className="-mx-5 max-h-[60dvh] overflow-auto border-y">
            <table className="w-full min-w-[760px] text-left text-sm">
              <caption className="sr-only">Leads de los últimos 90 días</caption>
              <thead className="sticky top-0 z-10 bg-card text-xs text-muted-foreground">
                <tr className="border-b">
                  <th scope="col" className="py-2 pl-5 pr-2 font-medium">Fecha</th>
                  <th scope="col" className="py-2 pr-2 font-medium">Formulario</th>
                  <th scope="col" className="py-2 pr-2 font-medium">Campaña</th>
                  <th scope="col" className="py-2 pr-2 font-medium">Clic</th>
                  <th scope="col" className="py-2 pr-2 font-medium">Etapa</th>
                  <th scope="col" className="py-2 pr-5 font-medium">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.links.map((l) => (
                  <LeadRow key={l.id} l={l} canEdit={canEdit} isAdmin={isAdmin} pending={pending} run={run} msg={msg} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {view.quality && (
        <Section title="Calidad del lead (90 días)" description="Coste por lead cualificado por campaña, leads totales como árbitro y tasa de cierre. Sin IA: contar y dividir.">
          <QualityPanel q={view.quality} />
        </Section>
      )}

      {/* ADS-17-COHORTUI: cohortes del CRM junto a Calidad. Solo lee; con los leads apagados, solo la demo. El selector de
          origen del CRM (GoHighLevel) entrará por `sourceSlot` y `reloadKey`. */}
      <CohortSection clientId={id} enabled={view.gate.quality && sw.authorized} disabledReason={view.gate.reasons.capture ?? null} canEdit={canEdit} />

      {view.uploads && <UploadSection view={view} isSuper={isSuper} pending={pending} run={run} msg={msg} />}

      {isAdmin && (
        <Section title="Datos de este cliente en el módulo" description="Borra enlaces y listas de leads de este cliente (no toca su CRM ni lo ya subido a Google, que no se puede retirar).">
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => {
              if (window.confirm('¿Borrar todos los enlaces lead ↔ clic y las listas de este cliente? No se puede deshacer.')) run(() => deleteClientLeadDataAction(id), 'Datos borrados.', 'borrar');
            }}
          >
            Borrar datos de leads de este cliente
          </Button>
          <FlashAt msg={msg} at="borrar" />
        </Section>
      )}
    </div>
  );
}

function ListCard({ l, canEdit, pending, run, msg }: { l: ListView; canEdit: boolean; pending: boolean; run: Run; msg: Msg }) {
  const [subject, setSubject] = useState(l.subject);
  const [body, setBody] = useState(l.body);
  const [reply, setReply] = useState('');
  const [copied, setCopied] = useState<'ok' | 'error' | null>(null);
  const sug = l.suggestion as { ambiguous?: number[] };
  const [marks, setMarks] = useState<Record<number, ListMark>>(() => initialMarks(l.items, l.suggestion));
  const at = `lista:${l.id}`;
    const unmarked = unmarkedCount(l.items, marks);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(weeklyListPlain({ subject, body }));
      setCopied('ok');
    } catch {
      setCopied('error');
    }
  };
  return (
    <div className="rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <strong>Semana del {l.week}</strong>
        <Badge tone={l.status === 'cerrada' ? 'success' : l.status === 'respondida' ? 'warning' : l.status === 'descartada' ? 'neutral' : 'info'}>{l.status}</Badge>
        <span className="text-xs text-muted-foreground">{l.items.length} contactos{l.omitted ? ` (+${l.omitted} sin incluir)` : ''}</span>
      </div>
      {l.status === 'borrador' && canEdit && (
        <div className="mt-2 space-y-2">
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Asunto" />
          <textarea className="min-h-40 w-full rounded-md border bg-background p-2 text-sm" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Texto" />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={pending} onClick={() => run(() => sendLeadListAction(l.id, subject, body), 'Entregada a Comunicaciones (sigue la política de aprobación del cliente).', at)}>
              Enviar por correo
            </Button>
            <Button size="sm" variant="outline" onClick={() => void copy()}>
              {copied === 'ok' ? 'Copiado' : 'Copiar texto (WhatsApp)'}
            </Button>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => markLeadListSentElsewhereAction(l.id), 'Marcada como enviada por otro canal.', at)}>
              La envié por otro canal
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                if (window.confirm('¿Descartar esta lista? No se enviará y no se podrá recuperar.')) run(() => discardLeadListAction(l.id), 'Descartada.', at);
              }}
            >
              Descartar
            </Button>
          </div>
          {copied === 'error' && <p className="text-xs text-destructive">No se pudo copiar: selecciona el texto y cópialo a mano.</p>}
        </div>
      )}
      {(l.status === 'enviada' || l.status === 'respondida') && canEdit && (
        <div className="mt-2 space-y-2">
          {l.replyText ? (
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-muted/50 p-2 text-xs">{l.replyText}</pre>
          ) : (
            <div className="flex flex-wrap gap-2">
              <textarea className="min-h-16 w-full rounded-md border bg-background p-2 text-sm" placeholder="Si respondió por otro canal, pega aquí su respuesta" value={reply} onChange={(e) => setReply(e.target.value)} aria-label="Respuesta del cliente" />
              <Button size="sm" variant="outline" disabled={pending || !reply.trim()} onClick={() => run(() => pasteLeadReplyAction(l.id, reply), 'Respuesta guardada: revisa la propuesta de marcas.', at)}>
                Guardar respuesta
              </Button>
            </div>
          )}
          {sug.ambiguous?.length ? <p className="text-xs text-warning-strong">Números con sentido contradictorio en la respuesta: {sug.ambiguous.join(', ')}. Márcalos a mano.</p> : null}
          <ul className="space-y-1">
            {l.items.map((i) => (
              <li key={i.n} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="w-6 tabular-nums">{i.n}.</span>
                <span className="min-w-48">
                  {when(i.at)} · {i.formName ?? 'formulario'}
                </span>
                <select className="rounded border bg-background p-1" value={marks[i.n]?.stage ?? ''} onChange={(e) => setMarks({ ...marks, [i.n]: { ...marks[i.n], stage: e.target.value as LeadStage } })} aria-label={`Etapa del ${i.n}`}>
                  <option value="" disabled={Boolean(i.saved && !i.saved.fromList)}>
                    {i.saved?.fromList ? 'Sin marcar (quita la marca)' : 'Sin marcar'}
                  </option>
                  <option value="valido">Bueno (válido)</option>
                  <option value="cualificado">Cualificado</option>
                  <option value="venta">Venta</option>
                  <option value="no_valido">No válido</option>
                </select>
                {marks[i.n]?.stage === 'no_valido' && (
                  <select className="rounded border bg-background p-1" value={marks[i.n]?.reason || 'otro'} onChange={(e) => setMarks({ ...marks, [i.n]: { ...marks[i.n], reason: e.target.value as InvalidReason } })} aria-label={`Motivo del ${i.n}`}>
                    {INVALID_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {INVALID_LABEL[r]}
                      </option>
                    ))}
                  </select>
                )}
                {i.saved && <span className="text-muted-foreground">guardado</span>}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => confirmLeadListAction(l.id, pickedMarks(marks, l.items), false), (r) => `Marcas guardadas. La lista sigue abierta.${listMarkNote(r)}`, at)}>
              Guardar marcas
            </Button>
            <Button
              size="sm"
              disabled={pending}
              onClick={() => {
                if (unmarked > 0 && !window.confirm(`Quedan ${unmarked} contacto${unmarked === 1 ? '' : 's'} sin marcar. ¿Cerrar la lista igualmente? Se guardan las marcas puestas.`)) return;
                run(() => confirmLeadListAction(l.id, pickedMarks(marks, l.items), true), (r) => `Marcas guardadas y lista cerrada.${listMarkNote(r)}`, at);
              }}
            >
              {unmarked > 0 ? `Cerrar la lista (quedan ${unmarked} sin marcar)` : 'Cerrar la lista'}
            </Button>
          </div>
        </div>
      )}
      <div className="mt-1">
        <FlashAt msg={msg} at={at} />
      </div>
    </div>
  );
}

function LeadRow({ l, canEdit, isAdmin, pending, run, msg }: { l: ClientLeadsView['links'][number]; canEdit: boolean; isAdmin: boolean; pending: boolean; run: Run; msg: Msg }) {
  const [stage, setStage] = useState<LeadStage>(l.stage);
  const [reason, setReason] = useState<InvalidReason>(l.invalidReason ?? 'otro');
  const [value, setValue] = useState(toEsInput(l.value));
  const [service, setService] = useState(l.service ?? '');
  const dirty = stage !== l.stage || (stage === 'no_valido' && reason !== l.invalidReason) || value !== toEsInput(l.value) || service !== (l.service ?? '');
  const at = `lead:${l.id}`;
  return (
    <tr className="border-b align-top last:border-b-0">
      <td className="py-1.5 pl-5 pr-2 text-xs">{when(l.submittedAt)}{l.isTest && <Badge className="ml-1">prueba</Badge>}</td>
      <td className="py-1.5 pr-2 text-xs">{l.formName ?? '—'}</td>
      <td className="py-1.5 pr-2 text-xs">{l.campaign ?? '—'}</td>
      <td className="py-1.5 pr-2 text-xs">
        {l.platform === 'ninguna' ? '—' : l.platform} {l.hasClickId && (l.storedClickId ? '· id ✓' : '· id no guardado')} · consentimiento {l.consent === 'granted' ? 'sí' : l.consent === 'denied' ? 'no' : '¿?'}
      </td>
      <td className="py-1.5 pr-2 text-xs">
        {canEdit ? (
          <div className="flex flex-wrap gap-1">
            <select className="rounded border bg-background p-1" value={stage} onChange={(e) => setStage(e.target.value as LeadStage)} aria-label="Etapa">
              {LEAD_STAGES.map((s) => (
                <option key={s} value={s}>
                  {STAGE_LABEL[s]}
                </option>
              ))}
            </select>
            {stage === 'no_valido' && (
              <select className="rounded border bg-background p-1" value={reason} onChange={(e) => setReason(e.target.value as InvalidReason)} aria-label="Motivo">
                {INVALID_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {INVALID_LABEL[r]}
                  </option>
                ))}
              </select>
            )}
            {stage === 'venta' && (
              <span className="inline-flex flex-col">
                <Input className="h-7 w-24" placeholder="Valor" value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" aria-label="Valor de la venta" />
                {value.trim() !== '' && <span className={parseEsNumber(value) === null ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{parseEsNumber(value) === null ? 'Cifra no válida' : esEcho(parseEsNumber(value), 'money')}</span>}
              </span>
            )}
            <Input className="h-7 w-28" placeholder="Servicio" value={service} onChange={(e) => setService(e.target.value)} aria-label="Servicio" />
          </div>
        ) : (
          <span>
            {STAGE_LABEL[l.stage]}
            {l.value !== null && ` · ${money(l.value)}`}
          </span>
        )}
      </td>
      <td className="py-1.5 pr-5 text-xs">
        <div className="flex gap-1">
          {canEdit && dirty && (
            <Button size="sm" disabled={pending || (value.trim() !== '' && parseEsNumber(value) === null)} onClick={() => run(() => markLeadAction(l.id, { stage, invalidReason: stage === 'no_valido' ? reason : null, value: value.trim() === '' ? null : parseEsNumber(value), service: service || null }), 'Marcado.', at)}>
              Guardar
            </Button>
          )}
          {isAdmin && (
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                if (window.confirm('¿Suprimir este lead (derecho de supresión)? Se borra su enlace; si ya se subió a Google, no se puede retirar de allí.')) run(() => suppressLeadAction(l.id), 'Suprimido.', at);
              }}
            >
              Suprimir
            </Button>
          )}
        </div>
        <FlashAt msg={msg} at={at} />
      </td>
    </tr>
  );
}

function ManualUpload({view,disabled}:{view:ClientLeadsView;disabled:boolean}){
  const [kind,setKind]=useState<LeadPreview['kind']>('cualificado');
  const [plan,setPlan]=useState<LeadPreview|null>(null);
  const [note,setNote]=useState('');
  const [pending,start]=useTransition();
  const router=useRouter();
  const accountId=view.switches.uploadAccountId;
  const readiness=view.uploads?.readiness;
  if(!accountId || !view.isAdmin || view.simulated || !readiness || readiness.reason) return null;
  const action=readiness.actions[kind];
  const busy=pending||disabled;
  const prepare=()=>start(async()=>{
    setNote('');
    try {
      const r=await prepareLeadUploadAction({clientId:view.client.id,accountId,kind});
      if(r.ok) setPlan(r.plan);
      else setNote(r.error);
    } catch { setNote('No se pudo preparar el envío.'); }
  });
  const sendConfirmed=(p:LeadPreview)=>start(async()=>{
    setPlan(null);
    try {
      const r=await runLeadUploadsNowAction(p);
      setNote(r.ok?`Se enviaron ${r.sent} conversiones. Pendientes de confirmación de Google. Comprueba el estado del lote antes de repetir.`:r.error);
    } catch { setNote('No se pudo verificar el resultado. Revisa Google antes de continuar. No repitas el envío.'); }
    router.refresh();
  });
  return <section className="space-y-2 rounded-lg border p-3">
    <h4 className="font-medium">Importación manual de esta cuenta</h4>
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Tipo de conversión" value={kind} className="rounded-md border bg-background p-2" disabled={busy}
        onChange={e=>{setKind(e.target.value as LeadPreview['kind']);setPlan(null);setNote('')}}>
        <option value="cualificado">Leads cualificados</option>
        <option value="venta">Ventas cerradas</option>
      </select>
      {!plan && <Button size="sm" variant="outline" disabled={busy||!action||!!action.problem} onClick={prepare}>Preparar importación</Button>}
    </div>
    {!action || action.problem ? <p>{action?.problem??'Falta la acción de conversión de este tipo.'}</p> :
      plan && plan.resource===action.resource && <div className="space-y-2">
        <p>{view.client.name} · Google Ads {plan.customerId} · {plan.action}</p>
        <p>{plan.count} conversiones · {Object.entries(plan.amounts).map(([currency,value])=>formatAmount(value,currency,{decimals:2})).join(' · ')} · {plan.excluded} pendientes sin los requisitos</p>
        {plan.remaining>0 && <p>Quedarán {plan.remaining} conversiones para otro lote.</p>}
        <p className="text-warning-strong">Google validará el lote antes de importarlo. El envío es irreversible. Tienes 60 segundos para confirmar.</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={()=>sendConfirmed(plan)}>Confirmar y enviar {kind==='venta'?'ventas':'leads cualificados'}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={()=>setPlan(null)}>Cancelar</Button>
        </div>
      </div>}
    <p role="status">{pending?'Comprobando el lote…':note}</p>
  </section>;
}

function UploadSection({ view, isSuper, pending, run, msg }: { view: ClientLeadsView; isSuper: boolean; pending: boolean; run: Run; msg: Msg }) {
  const u = view.uploads!;
  const sw = view.switches;
  const id = view.client.id;
  const [account, setAccount] = useState(sw.uploadAccountId ?? '');
  const [aq, setAq] = useState(sw.actionQualified ?? '');
  const [aSale, setASale] = useState(sw.actionSale ?? '');
  const acc = u.accounts.find((a) => a.id === account);
  return (
    <Section title="Subida a Google (Data Manager API)" description="Apagada salvo con todo: consulta legal, cliente autorizado, «no sensible» expreso, credencial aparte, cuenta y acción válidas, y GoHighLevel sin subir a la misma acción. Solo leads cualificados o ventas marcados hace más de 24 h, con identificador y consentimiento. No se puede retirar lo subido.">
      <div className="space-y-3 text-sm">
        <p className={u.readiness.reason ? 'text-warning-strong' : 'text-success'}>{u.readiness.reason ?? 'Lista para subir.'}</p>
        <div className="flex flex-wrap items-center gap-3">
          <Switch aria-label="Subida encendida" checked={sw.uploadEnabled} disabled={pending || !isSuper} onCheckedChange={(v) => run(() => setLeadUploadAction(id, v), v ? 'Subida encendida.' : 'Subida apagada.', 'subida')} />
          <span>Subida encendida {isSuper ? '' : '(solo super_admin: la primera subida real no se puede deshacer)'}</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="text-xs">
            Cuenta que opera
            <select className="mt-1 w-full rounded-md border bg-background p-1.5 text-sm" value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="">—</option>
              {u.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          {(['cualificado', 'venta'] as const).map((k) => (
            <label key={k} className="text-xs">
              Acción para «{k}»
              <select className="mt-1 w-full rounded-md border bg-background p-1.5 text-sm" value={k === 'cualificado' ? aq : aSale} onChange={(e) => (k === 'cualificado' ? setAq(e.target.value) : setASale(e.target.value))}>
                <option value="">—</option>
                {(acc?.actions ?? []).map((a) => (
                  <option key={a.resourceName} value={a.resourceName}>
                    {a.name} {a.primary ? '(principal)' : '(secundaria)'}
                  </option>
                ))}
              </select>
              {u.readiness.actions[k]?.problem && <span className="text-destructive">{u.readiness.actions[k]?.problem}</span>}
              {acc?.actions.find((a) => a.resourceName === (k === 'cualificado' ? aq : aSale))?.warning && <span className="block text-warning-strong">{acc?.actions.find((a) => a.resourceName === (k === 'cualificado' ? aq : aSale))?.warning}</span>}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={pending} onClick={() => run(() => setLeadUploadConfigAction(id, { accountId: account || null, actionQualified: aq || null, actionSale: aSale || null }), 'Configuración guardada.', 'subida')}>
            Guardar cuenta y acciones
          </Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setLeadUploadConfigAction(id, { nativeOffConfirmed: !sw.nativeOffConfirmed }), 'Guardado.', 'subida')}>
            {sw.nativeOffConfirmed ? 'Quitar: «GoHighLevel no sube a esta acción»' : 'Confirmo que GoHighLevel NO sube a esta acción'}
          </Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setLeadUploadConfigAction(id, { primaryConfirmed: !sw.primaryConfirmedAt }), 'Guardado.', 'subida')}>
            {sw.primaryConfirmedAt ? `Principal confirmada (${sw.primaryConfirmedAt.slice(0, 10)}): quitar` : 'Confirmar pasar a principal (tras semanas en secundaria)'}
          </Button>
        </div>
        <FlashAt msg={msg} at="subida" />
        {account && account===sw.uploadAccountId && aq===(sw.actionQualified??'') && aSale===(sw.actionSale??'') &&
          <ManualUpload key={JSON.stringify([id,account,aq,aSale,sw.primaryConfirmedAt,sw.nativeOffConfirmed,sw.uploadEnabled])} view={view} disabled={pending}/>}
        <p className="text-xs text-muted-foreground">
          Estado: {Object.keys(u.counts).length ? Object.entries(u.counts).map(([k, n]) => `${k} ${n}`).join(' · ') : 'nada subido todavía'}.
        </p>
        {u.reconciliations.length > 0 && (
          <div className="text-xs">
            <p className="font-medium">Conciliación (enviadas frente a contadas por Google, 14 días con 3 de retraso):</p>
            <ul className="max-h-48 overflow-auto">
              {/* ADS-17-RESTO: altura acotada; la cifra fuera de rango sigue marcada en su línea. */}
              {u.reconciliations.map((r) => (
                <li key={`${r.action}-${r.day}`} className={r.alert ? 'text-warning-strong' : ''}>
                  {r.day} · {r.account}: {r.counted ?? '—'} de {r.sent} ({r.ratio === null ? '—' : pct(r.ratio)}){r.noConsent ? ` · ${r.noConsent} sin consentimiento (no subidos)` : ''}{r.alert === 'baja' ? ' · por debajo del 85 %' : r.alert === 'alta' ? ' · por encima del 115 %: ¿otro sistema sube a la misma acción?' : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Section>
  );
}
