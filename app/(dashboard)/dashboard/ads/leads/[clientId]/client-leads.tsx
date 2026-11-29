'use client';

// Leads de un cliente (paquete D). Cada bloque guarda por separado y dice qué ha pasado. La lista semanal la envía una
// persona («Enviar» la entrega a Comunicaciones con la política de aprobación) y las marcas las confirma una persona.
import { esEcho, parseEsNumber, toEsInput } from '@/lib/ads/es-number';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Badge, EmptyState, Section } from '@/components/ui/page';
import { INVALID_LABEL, INVALID_REASONS, LEAD_STAGES, STAGE_LABEL, weeklyListPlain, type InvalidReason, type LeadStage } from '@/lib/ads/lead-rules';
import type { ClientLeadsView, ListView } from '@/lib/ads/lead-views';
import {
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
import { Flash, QualityPanel, money, pct, type Msg } from '../leads-ui';

type Res = { ok: boolean; error?: string };

export function ClientLeads({ view, canEdit, isSuper }: { view: ClientLeadsView; canEdit: boolean; isSuper: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [note, setNote] = useState('');
  const id = view.client.id;
  const sw = view.switches;
  const isAdmin = view.isAdmin;
  const run = (fn: () => Promise<Res>, okText: string) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error ?? 'Error' });
      if (r.ok) router.refresh();
    });

  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      <Section title="Interruptores del cliente" description="Sin la consulta legal (cuenta) y la autorización del cliente no se guarda nada. Un cliente de sector sensible no guarda el identificador de clic ni sube nada (ante la duda, sensible).">
        <div className="space-y-3 text-sm">
          {view.gate.reasons.capture && <p className="text-warning-strong">{view.gate.reasons.capture}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Switch aria-label="Cliente autorizado" checked={sw.authorized} disabled={pending || !isAdmin} onCheckedChange={(v) => run(() => setLeadClientAuthAction(id, v, note), v ? 'Cliente autorizado.' : 'Autorización retirada: sus datos se borran en 30 días salvo que se anote por qué conservarlos.')} />
            <span>Cliente autorizado {sw.authorizationNote ? `· ${sw.authorizationNote}` : ''}</span>
          </div>
          {sw.revokedAt && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span>Autorización retirada el {sw.revokedAt.slice(0, 10)}. {sw.purgeHoldNote ? `Se conservan: ${sw.purgeHoldNote}` : 'Los datos se borran a los 30 días.'}</span>
              {isAdmin && (
                <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setLeadPurgeHoldAction(id, sw.purgeHoldNote ? null : note), sw.purgeHoldNote ? 'Se borrarán a su plazo.' : 'Se conservan.')}>
                  {sw.purgeHoldNote ? 'Dejar que se borren' : 'Conservarlos (con la nota de abajo)'}
                </Button>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span>Sector:</span>
            {sw.sensitive === true ? <Badge tone="danger">Sensible</Badge> : sw.sensitive === false ? <Badge tone="success">No sensible</Badge> : <Badge tone="warning">Sin revisar</Badge>}
            {view.sensitiveSuggestion.suggested && <span className="text-xs text-warning-strong">Parece sensible {view.sensitiveSuggestion.why}.</span>}
            {isAdmin && (
              <>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setLeadSensitiveAction(id, true, note), 'Marcado sensible.')}>
                  Sensible
                </Button>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setLeadSensitiveAction(id, false, note), 'Marcado no sensible.')}>
                  No sensible (con motivo)
                </Button>
              </>
            )}
          </div>
          {sw.sensitive === true && (
            <div className="flex flex-wrap items-center gap-3">
              <Switch aria-label="Guardar el enlace en sector sensible" checked={sw.sensitiveCaptureAllowed} disabled={pending || !isSuper} onCheckedChange={(v) => run(() => setLeadSensitiveCaptureAction(id, v, note), 'Guardado.')} />
              <span className="text-xs">Guardar el enlace lead ↔ clic pese a ser sensible (solo super_admin, con lo que dijo la asesoría en la nota).</span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Switch aria-label="Lista semanal" checked={sw.weeklyList} disabled={pending || !isAdmin || !sw.authorized} onCheckedChange={(v) => run(() => setLeadWeeklyListAction(id, v), 'Guardado.')} />
            <span>Lista semanal «¿cuáles eran buenos?» (un borrador cada lunes; lo envía una persona)</span>
          </div>
          {isAdmin && <Input placeholder="Nota (cómo autorizó, por qué no es sensible, qué dijo la asesoría…)" value={note} onChange={(e) => setNote(e.target.value)} />}
        </div>
      </Section>

      <Section title="Captura del identificador de clic (MED-05, MED-15)" description="El script de la guía guarda gclid, gbraid y wbraid con el consentimiento del visitante y los pone en el formulario.">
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
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setLeadTestConsentAction(id, !sw.testConsentAt), 'Guardado.')}>
              {sw.testConsentAt ? 'Quitar el permiso de prueba' : 'El cliente permite el lead de prueba'}
            </Button>
          )}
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
              <Button className="mt-1" size="sm" variant="outline" disabled={pending} onClick={() => run(() => runCaptureCheckAction(id), 'Comprobado.')}>
                Comprobar ahora
              </Button>
            )}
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
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => prepareLeadListNowAction(id), 'Borrador preparado (si había leads la semana pasada).')}>
              Preparar la de la semana pasada
            </Button>
          ) : undefined
        }
      >
        {!view.gate.weeklyList && <p className="text-sm text-muted-foreground">{view.gate.reasons.weeklyList}</p>}
        {view.lists.length ? (
          <div className="space-y-3">
            {view.lists.map((l) => (
              <ListCard key={l.id} l={l} canEdit={canEdit} pending={pending} run={run} />
            ))}
          </div>
        ) : (
          view.gate.weeklyList && <p className="text-sm text-muted-foreground">Ninguna lista todavía: el lunes se prepara la de la semana anterior.</p>
        )}
      </Section>

      <Section title="Leads de los últimos 90 días" description="Marca cada lead. La plataforma y si trae identificador se ven; el identificador en sí, nunca.">
        {!view.gate.quality ? (
          <p className="text-sm text-muted-foreground">{view.gate.reasons.capture ?? 'Apagado.'}</p>
        ) : !view.links.length ? (
          <EmptyState title="Sin leads todavía" description="Llegan con la descarga diaria de GoHighLevel una vez autorizado el cliente." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-1 pr-2 font-medium">Fecha</th>
                  <th className="py-1 pr-2 font-medium">Formulario</th>
                  <th className="py-1 pr-2 font-medium">Campaña</th>
                  <th className="py-1 pr-2 font-medium">Clic</th>
                  <th className="py-1 pr-2 font-medium">Etapa</th>
                  <th className="py-1 pr-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {view.links.map((l) => (
                  <LeadRow key={l.id} l={l} canEdit={canEdit} isAdmin={isAdmin} pending={pending} run={run} />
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

      {view.uploads && <UploadSection view={view} isSuper={isSuper} pending={pending} run={run} />}

      {isAdmin && (
        <Section title="Datos de este cliente en el módulo" description="Borra enlaces y listas de leads de este cliente (no toca su CRM ni lo ya subido a Google, que no se puede retirar).">
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => {
              if (window.confirm('¿Borrar todos los enlaces lead ↔ clic y las listas de este cliente? No se puede deshacer.')) run(() => deleteClientLeadDataAction(id), 'Datos borrados.');
            }}
          >
            Borrar datos de leads de este cliente
          </Button>
        </Section>
      )}
    </div>
  );
}

function ListCard({ l, canEdit, pending, run }: { l: ListView; canEdit: boolean; pending: boolean; run: (fn: () => Promise<Res>, ok: string) => void }) {
  const [subject, setSubject] = useState(l.subject);
  const [body, setBody] = useState(l.body);
  const [reply, setReply] = useState('');
  const sug = l.suggestion as { good?: number[]; bad?: number[]; sale?: number[]; outOfZone?: number[]; ambiguous?: number[] };
  const initial = (n: number): { stage: LeadStage | ''; reason: InvalidReason | '' } =>
    sug.sale?.includes(n) ? { stage: 'venta', reason: '' } : sug.good?.includes(n) ? { stage: 'valido', reason: '' } : sug.outOfZone?.includes(n) ? { stage: 'no_valido', reason: 'fuera_zona' } : sug.bad?.includes(n) ? { stage: 'no_valido', reason: 'otro' } : { stage: '', reason: '' };
  const [marks, setMarks] = useState(() => Object.fromEntries(l.items.map((i) => [i.n, initial(i.n)])));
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
            <Button size="sm" disabled={pending} onClick={() => run(() => sendLeadListAction(l.id, subject, body), 'Entregada a Comunicaciones (sigue la política de aprobación del cliente).')}>
              Enviar por correo
            </Button>
            <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(weeklyListPlain({ subject, body }))}>
              Copiar texto (WhatsApp)
            </Button>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => markLeadListSentElsewhereAction(l.id), 'Marcada como enviada por otro canal.')}>
              La envié por otro canal
            </Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => discardLeadListAction(l.id), 'Descartada.')}>
              Descartar
            </Button>
          </div>
        </div>
      )}
      {(l.status === 'enviada' || l.status === 'respondida') && canEdit && (
        <div className="mt-2 space-y-2">
          {l.replyText ? (
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-muted/50 p-2 text-xs">{l.replyText}</pre>
          ) : (
            <div className="flex flex-wrap gap-2">
              <textarea className="min-h-16 w-full rounded-md border bg-background p-2 text-sm" placeholder="Si respondió por otro canal, pega aquí su respuesta" value={reply} onChange={(e) => setReply(e.target.value)} />
              <Button size="sm" variant="outline" disabled={pending || !reply.trim()} onClick={() => run(() => pasteLeadReplyAction(l.id, reply), 'Respuesta guardada: revisa la propuesta de marcas.')}>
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
                  {new Date(i.at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {i.formName ?? 'formulario'}
                </span>
                <select className="rounded border bg-background p-1" value={marks[i.n]?.stage ?? ''} onChange={(e) => setMarks({ ...marks, [i.n]: { ...marks[i.n], stage: e.target.value as LeadStage } })} aria-label={`Etapa del ${i.n}`}>
                  <option value="">Sin marcar</option>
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
              </li>
            ))}
          </ul>
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              run(
                () => confirmLeadListAction(l.id, Object.entries(marks).filter(([, m]) => m.stage).map(([n, m]) => ({ n: Number(n), stage: m.stage as string, invalidReason: m.reason || null }))),
                'Marcas guardadas y lista cerrada.'
              )
            }
          >
            Confirmar marcas y cerrar
          </Button>
        </div>
      )}
    </div>
  );
}

function LeadRow({ l, canEdit, isAdmin, pending, run }: { l: ClientLeadsView['links'][number]; canEdit: boolean; isAdmin: boolean; pending: boolean; run: (fn: () => Promise<Res>, ok: string) => void }) {
  const [stage, setStage] = useState<LeadStage>(l.stage);
  const [reason, setReason] = useState<InvalidReason>(l.invalidReason ?? 'otro');
  const [value, setValue] = useState(toEsInput(l.value));
  const [service, setService] = useState(l.service ?? '');
  const dirty = stage !== l.stage || (stage === 'no_valido' && reason !== l.invalidReason) || value !== toEsInput(l.value) || service !== (l.service ?? '');
  return (
    <tr className="border-t align-top">
      <td className="py-1.5 pr-2 text-xs">{new Date(l.submittedAt).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{l.isTest && <Badge className="ml-1">prueba</Badge>}</td>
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
                <Input className="h-7 w-24" placeholder="Valor" value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" />
                {value.trim() !== '' && <span className={parseEsNumber(value) === null ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{parseEsNumber(value) === null ? 'Cifra no válida' : esEcho(parseEsNumber(value), 'money')}</span>}
              </span>
            )}
            <Input className="h-7 w-28" placeholder="Servicio" value={service} onChange={(e) => setService(e.target.value)} />
          </div>
        ) : (
          <span>
            {STAGE_LABEL[l.stage]}
            {l.value !== null && ` · ${money(l.value)}`}
          </span>
        )}
      </td>
      <td className="py-1.5 pr-2 text-xs">
        <div className="flex gap-1">
          {canEdit && dirty && (
            <Button size="sm" disabled={pending || (stage === 'venta' && value.trim() !== '' && parseEsNumber(value) === null)} onClick={() => run(() => markLeadAction(l.id, { stage, invalidReason: stage === 'no_valido' ? reason : null, value: value.trim() === '' ? null : parseEsNumber(value), service: service || null }), 'Marcado.')}>
              Guardar
            </Button>
          )}
          {isAdmin && (
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                if (window.confirm('¿Suprimir este lead (derecho de supresión)? Se borra su enlace; si ya se subió a Google, no se puede retirar de allí.')) run(() => suppressLeadAction(l.id), 'Suprimido.');
              }}
            >
              Suprimir
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}

function UploadSection({ view, isSuper, pending, run }: { view: ClientLeadsView; isSuper: boolean; pending: boolean; run: (fn: () => Promise<Res>, ok: string) => void }) {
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
          <Switch aria-label="Subida encendida" checked={sw.uploadEnabled} disabled={pending || !isSuper} onCheckedChange={(v) => run(() => setLeadUploadAction(id, v), v ? 'Subida encendida.' : 'Subida apagada.')} />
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
          <Button size="sm" disabled={pending} onClick={() => run(() => setLeadUploadConfigAction(id, { accountId: account || null, actionQualified: aq || null, actionSale: aSale || null }), 'Configuración guardada.')}>
            Guardar cuenta y acciones
          </Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setLeadUploadConfigAction(id, { nativeOffConfirmed: !sw.nativeOffConfirmed }), 'Guardado.')}>
            {sw.nativeOffConfirmed ? 'Quitar: «GoHighLevel no sube a esta acción»' : 'Confirmo que GoHighLevel NO sube a esta acción'}
          </Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setLeadUploadConfigAction(id, { primaryConfirmed: !sw.primaryConfirmedAt }), 'Guardado.')}>
            {sw.primaryConfirmedAt ? `Principal confirmada (${sw.primaryConfirmedAt.slice(0, 10)}): quitar` : 'Confirmar pasar a principal (tras semanas en secundaria)'}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Estado: {Object.keys(u.counts).length ? Object.entries(u.counts).map(([k, n]) => `${k} ${n}`).join(' · ') : 'nada subido todavía'}.
        </p>
        {u.reconciliations.length > 0 && (
          <div className="text-xs">
            <p className="font-medium">Conciliación (enviadas frente a contadas por Google, 14 días con 3 de retraso):</p>
            <ul>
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
