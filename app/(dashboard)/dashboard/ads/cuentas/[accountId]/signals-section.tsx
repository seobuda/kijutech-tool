'use client';

// Google Ads · Cuenta, paso 5 (diseño §15.7): lo que no se ve desde las métricas de campaña, como evidencia del guion de
// revisión (no como avisos sueltos): leads del CRM frente a lo que cuenta Google, formularios de las páginas (prueba sin
// envío), llamadas (perdidas por franja y duración), formularios de Google, leads de campañas que no son de esta cuenta,
// respuesta al lead y cierres del cliente (apuntar y quitar, con permiso de edición). Nada cambia en Google Ads.
// 5C: sin códigos del catálogo a la vista, fechas con el formato común (nada de AAAA-MM-DD) y «no comprobado».
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarOff, CircleCheck, Pencil, Phone, Trash2, TriangleAlert, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge, EmptyState } from '@/components/ui/page';
import { addAdsClosureAction, deleteAdsClosureAction, updateAdsClosureAction } from '@/lib/ads/actions';
import type { AccountSignalsView } from '@/lib/ads/signals';
import { day as fmtDay, dayRange, pct, seconds, when as fmtWhen } from '@/lib/ads/format';
import { UNCHECKED } from '@/lib/ads/glossary';

type Msg = { ok: boolean; text: string } | null;
function Flash({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );
}

const when = (iso: string | null) => fmtWhen(iso);
const day = (iso: string | null) => fmtDay(iso);
const short = (u: string) => u.replace(/^https?:\/\//, '').slice(0, 60);
const FORM_STATUS: Record<string, { label: string; tone: 'success' | 'danger' | 'neutral' | 'warning' }> = {
  con_formulario: { label: 'con formulario', tone: 'success' },
  sin_formulario: { label: 'sin formulario', tone: 'danger' },
  no_comprobable: { label: UNCHECKED, tone: 'neutral' }
};
const PLAN_LABEL: Record<string, string> = { pausar: 'Pausar los anuncios', solo_formulario: 'Solo formulario (sin llamadas)', seguir: 'Seguir anunciando' };

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2 rounded-lg border p-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </div>
  );
}

export function SignalsSection({ accountId, view, canEdit, today }: { accountId: string; view: AccountSignalsView; canEdit: boolean; today: string }) {
  const { crm, calls, leadForms, forms, foreign, closures } = view;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Block title="Leads del CRM frente a Google Ads (entrega del lead)">
          {!crm ? (
            <p className="text-sm text-muted-foreground">Sin cliente vinculado: no hay CRM que mirar. La entrega del lead queda «no comprobado».</p>
          ) : !crm.connected ? (
            <p className="text-sm text-muted-foreground">El cliente no tiene GoHighLevel conectado (Clientes → ficha → Conexiones). Hasta entonces, «el lead no llega» no se puede comprobar.</p>
          ) : (
            <div className="space-y-1 text-sm">
              <p>
                <Badge tone={crm.health === 'sana' ? 'success' : crm.health === 'caida' ? 'danger' : 'warning'}>{crm.provider === 'simulado' ? 'CRM simulado' : 'GoHighLevel'} · {crm.health === 'sana' ? 'al día' : crm.health === 'caida' ? 'con error' : 'atrasado'}</Badge>{' '}
                <span className="text-xs text-muted-foreground">última descarga {when(crm.lastOkAt)}</span>
              </p>
              <p>
                7 días: <strong>{crm.last7.total}</strong> leads (de anuncios de Google: {crm.last7.google}){crm.adsForms7 !== null ? ` · Google Ads contó ${crm.adsForms7} formularios` : ''}.
              </p>
              <p className="text-muted-foreground">28 días: {crm.last28.total} leads (de anuncios de Google: {crm.last28.google}).</p>
              {crm.lastError && <p className="text-xs text-destructive">{crm.lastError}</p>}
            </div>
          )}
          <p className="text-xs text-muted-foreground">Respuesta al lead: los minutos hasta el primer contacto no se pueden medir todavía (la conexión con GoHighLevel solo lee formularios). Las llamadas perdidas, abajo.</p>
        </Block>

        <Block title="Formularios de las páginas con gasto (prueba sin envío)">
          {forms.length ? (
            <ul className="divide-y text-sm">
              {forms.map((f) => (
                <li key={f.url} className="py-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-all">{short(f.url)}</span>
                    <Badge tone={FORM_STATUS[f.status ?? '']?.tone ?? 'neutral'}>{FORM_STATUS[f.status ?? '']?.label ?? UNCHECKED}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {f.checkedAt ? `Comprobado ${when(f.checkedAt)}` : 'Aún no comprobado'}
                    {f.fields ? ` · ${f.fields} campos` : ''}
                    {f.providers.length ? ` · ${f.providers.join(', ')}` : ''}
                    {f.tel ? ' · teléfono' : ''}
                    {f.changedAt ? ` · cambió el ${day(f.changedAt)}` : ''}
                    {f.seenAt && f.status === 'sin_formulario' ? ` · visto por última vez el ${day(f.seenAt)}` : ''}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Ninguna página con gasto en 7 días.</p>
          )}
          <p className="text-xs text-muted-foreground">Se lee la página como un visitante, una vez al día: nunca se envía nada (el envío de un lead de prueba es decisión de Enric).</p>
        </Block>

        <Block title="Llamadas de los anuncios">
          {!calls ? (
            <p className="text-sm text-muted-foreground">Aún sin descargar (una vez al día).</p>
          ) : !calls.ok ? (
            <p className="text-sm text-muted-foreground">No disponible: {calls.error ?? 'sin detalle'}. Las llamadas perdidas quedan «no comprobado»; las llamadas a cero se miran con la acción de conversión.</p>
          ) : calls.n14 === 0 && calls.answered30 === 0 ? (
            <p className="text-sm text-muted-foreground">Ninguna llamada con número de Google en 30 días (o la cuenta no usa el número de seguimiento de Google).</p>
          ) : (
            <div className="space-y-1 text-sm">
              <p>
                <Phone className="mr-1 inline size-3.5 text-muted-foreground" aria-hidden />
                14 días: <strong>{calls.n14}</strong> llamadas, <strong>{calls.missed14}</strong> perdidas{calls.n14 ? ` (${pct(calls.missed14 / calls.n14)})` : ''}.
              </p>
              {calls.bands.filter((b) => b.n > 0).map((b) => (
                <p key={b.label} className="text-xs text-muted-foreground">
                  Franja {b.label}: {b.missed} de {b.n} perdidas.
                </p>
              ))}
              <p className="text-xs text-muted-foreground">
                Duración, 30 días: {calls.answered30} atendidas, {calls.long30} de 60 s o más{calls.avgSeconds !== null ? `, media ${seconds(calls.avgSeconds)}` : ''}. Google cuenta como conversión las de 60 s por defecto: ajusta el umbral si las citas salen de llamadas más cortas.
              </p>
            </div>
          )}
        </Block>

        <Block title="Formularios de Google y otras cuentas">
          {leadForms ? (
            leadForms.ok ? (
              <p className="text-sm">
                Formularios de Google: <strong>{leadForms.n7}</strong> en 7 días, {leadForms.n30} en 30.{' '}
                {leadForms.n30 > 0 ? <span className="text-muted-foreground">Comprueba que alguien los descarga o que llegan al CRM: Google no los guarda indefinidamente, así que conviene descargarlos pronto.</span> : null}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">Formularios de Google: no disponible ({leadForms.error ?? 'sin detalle'}).</p>
            )
          ) : (
            <p className="text-sm text-muted-foreground">Formularios de Google: aún sin descargar.</p>
          )}
          {foreign.length ? (
            <div className="text-sm">
              <p>
                <Users className="mr-1 inline size-3.5 text-muted-foreground" aria-hidden />
                Leads de anuncios de Google con una campaña que no es de esta cuenta, 30 días:
              </p>
              <ul className="list-disc pl-5 text-muted-foreground">
                {foreign.map((x) => (
                  <li key={x.name}>
                    «{x.name}»: {x.n}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">Puede ser otra cuenta del cliente (lanzada desde su ficha de Google) o la de la agencia anterior. Pregunta antes de sacar conclusiones.</p>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Otra cuenta anunciando: nada visto en los UTM de los leads de 30 días{crm?.connected ? '' : ' (sin CRM no se puede mirar)'}.</p>
          )}
        </Block>
      </div>

      <Block title="Cierres del cliente (vacaciones, fiestas, baja)">
        {closures.length ? (
          <ul className="divide-y text-sm">
            {closures.map((c) => (
              <ClosureRow key={c.id} c={c} canEdit={canEdit} today={today} />
            ))}
          </ul>
        ) : (
          <EmptyState icon={CalendarOff} title="Ningún cierre apuntado" description="Si el cliente cierra (agosto, fiestas, baja), apúntalo: se vigila que los anuncios no sigan gastando y las alarmas de esos días quedan en silencio." className="py-6" />
        )}
        {canEdit ? <ClosureForm accountId={accountId} today={today} /> : <p className="text-xs text-muted-foreground">Hace falta permiso de edición para apuntar un cierre.</p>}
      </Block>
    </div>
  );
}

function ClosureRow({ c, canEdit, today }: { c: AccountSignalsView['closures'][number]; canEdit: boolean; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  // U24 (tanda 6): «Editar» abre el mismo formulario con los datos del cierre (no hace falta quitarlo y volverlo a apuntar).
  if (editing)
    return (
      <li className="py-2">
        <ClosureForm
          accountId=""
          today={today}
          edit={{ id: c.id, startsOn: c.startsOn, endsOn: c.endsOn, reason: c.reason, plan: c.plan }}
          onDone={(text) => {
            setEditing(false);
            if (text) setMsg({ ok: true, text });
          }}
        />
      </li>
    );
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span>
        <strong>{dayRange(c.startsOn, c.endsOn)}</strong>{' '}
        · {c.reason} · <span className="text-muted-foreground">{PLAN_LABEL[c.plan] ?? c.plan}</span> {c.active && <Badge tone="warning">en curso</Badge>}
        {c.past && <Badge tone="neutral">terminado</Badge>}
      </span>
      {canEdit && (
        <span className="flex items-center gap-2">
          {confirm ? (
            <>
              <span className="text-xs">¿Quitar este cierre?</span>
              <Button
                size="sm"
                variant="destructive"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await deleteAdsClosureAction(c.id);
                    if (r.ok) router.refresh();
                    else setMsg({ ok: false, text: r.error });
                  })
                }
              >
                Sí, quitar
              </Button>
              <Button size="sm" variant="outline" onClick={() => setConfirm(false)}>
                No
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label="Editar el cierre">
                <Pencil aria-hidden /> Editar
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(true)} aria-label="Quitar el cierre">
                <Trash2 aria-hidden /> Quitar
              </Button>
            </>
          )}
        </span>
      )}
      <Flash msg={msg} />
    </li>
  );
}

/**
 * Apuntar un cierre o, con `edit`, cambiar uno ya apuntado (U24, tanda 6). Se puede apuntar un cierre que ya empezó (el
 * primer día puede ser anterior a hoy); el último día cerrado, de hoy en adelante.
 */
function ClosureForm({ accountId, today, edit, onDone }: { accountId: string; today: string; edit?: { id: string; startsOn: string; endsOn: string; reason: string; plan: string }; onDone?: (message: string | null) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(Boolean(edit));
  const [startsOn, setStartsOn] = useState(edit?.startsOn ?? today);
  const [endsOn, setEndsOn] = useState(edit?.endsOn ?? today);
  const [reason, setReason] = useState(edit?.reason ?? '');
  const [plan, setPlan] = useState(edit?.plan ?? 'pausar');
  const [msg, setMsg] = useState<Msg>(null);
  const close = () => (edit ? onDone?.(null) : setOpen(false));
  if (!open)
    return (
      <div className="space-y-2">
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          <CalendarOff aria-hidden /> Apuntar un cierre
        </Button>
        <Flash msg={msg} />
      </div>
    );
  return (
    <form
      className="grid gap-2 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const input = { startsOn, endsOn, reason, plan };
          const r = edit ? await updateAdsClosureAction(edit.id, input) : await addAdsClosureAction(accountId, input);
          if (r.ok) {
            if (edit) onDone?.(r.message);
            else {
              setMsg({ ok: true, text: r.message });
              setOpen(false);
              setReason('');
            }
            router.refresh();
          } else setMsg({ ok: false, text: r.error });
        });
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        Cierra el día *
        <Input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} required />
        <span className="text-xs text-muted-foreground">Puede ser un día pasado si el cierre ya empezó.</span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Último día cerrado *
        <Input type="date" value={endsOn} min={startsOn && startsOn > today ? startsOn : edit && edit.endsOn < today ? undefined : today} onChange={(e) => setEndsOn(e.target.value)} required />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Motivo *
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} required placeholder="Vacaciones de agosto, fiestas del pueblo, baja…" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Durante el cierre *
        <select className="h-9 rounded-md border bg-background px-2 text-sm" value={plan} onChange={(e) => setPlan(e.target.value)}>
          {Object.entries(PLAN_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={pending || reason.trim().length < 3}>
          {edit ? 'Guardar los cambios' : 'Guardar el cierre'}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={close}>
          Cancelar
        </Button>
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-2">Pausar y reactivar se hace a mano en Google Ads: la herramienta avisa si siguen activas durante el cierre o pausadas después.</p>
      <div className="sm:col-span-2">
        <Flash msg={msg} />
      </div>
    </form>
  );
}
