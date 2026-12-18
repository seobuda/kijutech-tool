'use client';

// Google Ads · Ajustes → Escrituras (paquete C). Desde el 30 nov 2026: NINGÚN cambio en Google Ads sin que una persona lo
// prepare y lo confirme aquí o en el lote de términos; la IA, el bot y las tareas automáticas no pueden. Interruptores,
// límites, personas que pueden escribir, credencial de «Avanzado» y cuentas: solo el superadministrador (el servidor lo
// comprueba). Propuestas de pausa y de reanudar que hace la herramienta (nunca pausa ni reanuda sola), pausas activas y
// el registro de escrituras.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, Lock, PauseCircle, PenLine, Play, TriangleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { discardAdsPauseProposalAction, prepareAdsPauseAction, prepareAdsResumeAction, removeAdsWriteCredentialsAction, saveAdsWriteCredentialsAction, saveAdsWriteSettingsAction, setAdsAccountWritesAction } from '@/lib/ads/write-actions';
import type { WritesAdminView } from '@/lib/ads/writes';
import { when } from '@/lib/ads/format';
import { PlanBox, PlanFlash, useWritePlan } from '../write-plan';
import { prepareAdsTrialAction, resolvePpcAction, setPpcEnabledAction } from '@/lib/ads/write-actions';

type Msg = { ok: boolean; text: string } | null;
const fmtWhen = (iso: string) => when(iso);
const PAUSE_LABEL: Record<string, string> = { activa: 'pausada ahora', reanudada: 'reanudada', no_reanudada: 'cerrada sin reanudar', anulada: 'reactivada por una persona', caducada: 'caducada (7 días)' };

function Flash({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );
}

function ResolvePpc({writeId,account}:{writeId:string;account:string}) {
  const router=useRouter();
  const [pending,start]=useTransition();
  const [msg,setMsg]=useState<Msg>(null);
  if(msg?.ok)return <Flash msg={msg}/>;
  return <details className="mt-2 text-sm">
    <summary className="cursor-pointer font-medium text-brand">Verificar resultado · {account}</summary>
    <form className="mt-2 space-y-2" onSubmit={e=>{
      e.preventDefault();
      if(pending)return;
      const fields=new FormData(e.currentTarget);
      const outcome=fields.get('outcome');
      const evidence=String(fields.get('evidence')??'').trim();
      if((outcome!=='yes'&&outcome!=='no')||!fields.has('checked')||evidence.length<12||evidence.length>400){
        setMsg({ok:false,text:'Indica el resultado y añade entre 12 y 400 caracteres de evidencia.'});
        return;
      }
      start(async()=>{
        try{
          const r=await resolvePpcAction(writeId,outcome==='yes',evidence);
          setMsg(r.ok?{ok:true,text:'Resultado registrado sin repetir el cambio.'}:{ok:false,text:r.error});
          if(r.ok)router.refresh();
        }catch{setMsg({ok:false,text:'No pudimos comprobar el registro. Recarga antes de continuar.'})}
      });
    }}>
      <fieldset className="space-y-2" disabled={pending}>
        <legend className="font-medium">¿Qué muestra el historial de Google Ads?</legend>
        <p>Si hay dudas o el cambio es parcial, déjalo pendiente.</p>
        <label className="block"><input type="radio" name="outcome" value="yes" required/> Se aplicó el cambio completo</label>
        <label className="block"><input type="radio" name="outcome" value="no" required/> No se aplicó ningún cambio</label>
        <label className="block">Evidencia (12 a 400 caracteres)
          <Input name="evidence" required minLength={12} maxLength={400} placeholder="Fecha, recurso y resultado observado"/>
        </label>
        <label className="block"><input type="checkbox" name="checked" required/> He comprobado la cuenta y el cambio en Google Ads.</label>
        <Button type="submit" variant="outline" size="sm">Registrar resultado</Button>
        <p>Solo actualiza el registro de Brain. No repite la operación.</p>
      </fieldset>
      <Flash msg={msg}/>
    </form>
  </details>;
}

export function EscriturasView({ view, simulated, canManage }: { view: WritesAdminView; simulated: boolean; canManage: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const flow = useWritePlan();
  const uncertain=view.writes.filter(w=>w.status==='incierta').length;
  const latest=view.writes.reduce((date,w)=>w.createdAt>date?w.createdAt:date,'');
  const s = view.settings;
  const [enableFor, setEnableFor] = useState<string|null>(null);
  const [key, setKey] = useState('');
  const [limits, setLimits] = useState({ maxNegativesPerClick: String(s.maxNegativesPerClick), maxPausesPerDay: String(s.maxPausesPerDay), controlUrl: s.controlUrl });
  const [writers, setWriters] = useState<number[]>(s.writerUserIds);
  const [dates, setDates] = useState<Record<string, string>>(Object.fromEntries(view.accounts.map((a) => [a.id, a.clientNotifiedOn ?? ''])));
  // U30 (tanda 6): lo escrito solo se vacía cuando el servidor confirma que se guardó (`onOk`); si falla, se queda.
  const act = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>, okText: string, onOk?: () => void) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: ('message' in r && r.message) || okText } : { ok: false, text: r.error });
      if (r.ok) {
        onOk?.();
        router.refresh();
      }
    });
  const toggle = (field: 'writesEnabled' | 'negativesEnabled' | 'pauseEnabled', value: boolean, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    act(() => saveAdsWriteSettingsAction({ [field]: value }), value ? 'Encendido.' : 'Apagado.');
  };
  const busy = pending || flow.pending || Boolean(flow.plan);
  const active = view.pauses.filter((p) => p.status === 'activa');
  const closedPauses = view.pauses.filter((p) => p.status !== 'activa');
  const lock = !canManage;
  const pauseItem = (p: WritesAdminView['pauses'][number]) => (
    <li key={p.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2">
      <span>
        {p.accountName}: «{p.campaign}» <span className="text-xs text-muted-foreground">· {fmtWhen(p.pausedAt)}</span> <Badge tone={p.status === 'activa' ? 'warning' : 'neutral'}>{PAUSE_LABEL[p.status] ?? p.status}</Badge>
        <span className="block text-xs text-muted-foreground">{p.urls.slice(0, 3).join(' · ')}{p.reason ? ` · ${p.reason}` : ''}</span>
      </span>
      {p.status === 'activa' && view.canWrite && (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => flow.prepare(() => prepareAdsResumeAction({ pauseId: p.id }))}>
          <Play aria-hidden /> Reanudar…
        </Button>
      )}
    </li>
  );
  return (
    <Section
      title="Escrituras en Google Ads"
      description="Elige quién puede confirmar cambios, en qué cuentas y con qué límites."
    >
      <div className="space-y-5 text-sm">
        <p className="flex items-start gap-1.5 rounded-lg border bg-muted/40 px-3 py-2">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Revisa cada cambio antes de confirmarlo. Solo puede confirmarlo quien lo preparó, una vez.
            {lock && ' Los interruptores, límites, personas y cuentas solo los cambia el superadministrador.'}
          </span>
        </p>

        {view.pausedAdsId && !flow.plan && <Button size="sm" variant="outline" disabled={busy}
          onClick={()=>flow.prepare(()=>prepareAdsTrialAction(view.pausedAdsId!,false,'pausedAds'))}>Validar anuncios de campaña pausada (47 y 57)</Button>}
        {view.trialAccountId && !flow.plan && <p><strong>Brain-LAB · {view.accounts.find(a=>a.id===view.trialAccountId)?.customerIdLabel}</strong> · Validar no aplica cambios. Confirmar un alta o una retirada modifica la cuenta real.</p>}
        {view.trialAccountId && view.trialCreated && !flow.plan && <Button size="sm" variant="outline" disabled={busy}
          onClick={()=>flow.prepare(()=>prepareAdsTrialAction(view.trialAccountId!,false,true))}>Preparar 13 cambios sin aplicarlos</Button>}
        {view.trialAccountId && view.trialCreated && !flow.plan && <Button size="sm" variant="outline" disabled={busy}
          onClick={()=>flow.prepare(()=>prepareAdsTrialAction(view.trialAccountId!,false,'devices'))}>Preparar validación de dispositivos</Button>}
        {view.trialAccountId && view.trialCreated && !flow.plan && <Button size="sm" variant="outline" disabled={busy}
          onClick={()=>flow.prepare(()=>prepareAdsTrialAction(view.trialAccountId!,false,'coverage'))}>Preparar validación de horarios, zonas y pujas</Button>}
        {view.trialAccountId && view.trialCreated && !flow.plan && (['placement','apps'] as const).map(kind=>
          <Button key={kind} size="sm" variant="outline" disabled={busy}
            onClick={()=>flow.prepare(()=>prepareAdsTrialAction(view.trialAccountId!,false,kind))}>
            Validar exclusión de {kind==='placement'?'emplazamiento':'aplicaciones'} sin aplicar
          </Button>)}
        {view.trialAccountId && view.fixtureAction==='retirar_prueba' && !flow.plan &&
          <Button size="sm" variant="outline" disabled={busy} onClick={()=>flow.prepare(()=>prepareAdsTrialAction(view.trialAccountId!,false,'verify'))}>
            Preparar validación de los recursos de prueba
          </Button>}
        {view.trialAccountId && view.trialCreated && view.fixtureAction && !flow.plan &&
          <Button size="sm" disabled={busy} onClick={()=>flow.prepare(()=>prepareAdsTrialAction(view.trialAccountId!,false,view.fixtureAction!))}>
            {view.fixtureAction==='crear_prueba'?'Preparar alta de 4 recursos de prueba':'Preparar retirada de 4 recursos de prueba'}
          </Button>}
        {view.trialAccountId && !view.trialCreated && !flow.plan && <Button size="sm" variant="outline" disabled={busy}
          onClick={()=>flow.prepare(()=>prepareAdsTrialAction(view.trialAccountId!))}>Preparar prueba sin aplicar cambios</Button>}
        {view.trialAccountId && !view.trialCreated && !flow.plan && <Button size="sm" variant="outline" disabled={busy}
          onClick={()=>flow.prepare(()=>prepareAdsTrialAction(view.trialAccountId!,true))}>Preparar alta de campaña pausada</Button>}
        {flow.plan && <PlanBox plan={flow.plan} pending={flow.pending} onConfirm={flow.confirm} onCancel={flow.cancel}
          confirmLabel={flow.plan.validationOnly?'Confirmar solo la validación':undefined} />}
        <PlanFlash msg={flow.msg} />
        {view.trialResult && !flow.plan && !flow.msg && <p className="text-sm text-muted-foreground">
          {fmtWhen(view.trialResult.at)} · {view.trialResult.summary} · {view.trialResult.result==='validada'?'Google aceptó la validación':view.trialResult.result==='simulada'?'Simulación':'Sin verificar'}
        </p>}

        <div id="propuestas" className="space-y-2 scroll-mt-4">
          <p className="font-medium">Propuestas de la herramienta</p>
          {view.proposals.length ? (
            <ul className="divide-y rounded-lg border">
              {view.proposals.map((p) => (
                <li key={p.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2">
                  <span>
                    <Badge tone={p.kind === 'pausar' ? 'danger' : 'warning'}>{p.kind === 'pausar' ? 'pausar' : 'reanudar'}</Badge> {p.accountName}: «{p.campaign}» <span className="text-xs text-muted-foreground">· {fmtWhen(p.createdAt)}</span>
                    <span className="block text-xs text-muted-foreground">{p.reason}</span>
                    {p.urls.length > 0 && <span className="block text-xs text-muted-foreground">{p.urls.slice(0, 3).join(' · ')}</span>}
                    {p.kind === 'pausar' && <span className="block text-xs text-warning-strong">Mientras nadie confirme, la campaña sigue gastando.</span>}
                  </span>
                  <span className="flex flex-wrap gap-2">
                    {view.canWrite ? (
                      <Button size="sm" variant={p.kind === 'pausar' ? 'default' : 'outline'} disabled={busy} onClick={() => flow.prepare(() => (p.kind === 'pausar' ? prepareAdsPauseAction(p.id) : prepareAdsResumeAction({ proposalId: p.id })))}>
                        {p.kind === 'pausar' ? <PauseCircle aria-hidden /> : <Play aria-hidden />} {p.kind === 'pausar' ? 'Pausar campaña…' : 'Reanudar…'}
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground">Solo las personas de la lista de abajo pueden confirmarla.</span>
                    )}
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => window.confirm('¿Descartar esta propuesta? No se cambia nada en Google Ads.') && act(() => discardAdsPauseProposalAction(p.id), 'Propuesta descartada.')}>
                      <X aria-hidden /> Descartar
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No hay propuestas abiertas. Si una página se cae (o vuelve), aparecerá aquí y llegará un aviso con el enlace.</p>
          )}
        </div>

        <div className="space-y-2">
          <p className="font-medium">1. Con qué se escribe</p>
          {simulated ? (
            <p className="text-muted-foreground">Modo simulado: no hace falta nada (nunca sale a internet).</p>
          ) : view.connectionKind === 'oauth' ? (
            <p className="text-muted-foreground">Con la conexión «Conectar con Google» ({view.writerEmail ?? 'correo conectado'}). Ese permiso puede escribir: por eso cada cambio necesita la confirmación de una persona.</p>
          ) : s.hasWriteCredentials ? (
            <p className="text-muted-foreground">Con la cuenta de servicio de escritura de «Avanzado» ({s.writeCredentialsHint}).</p>
          ) : (
            <p className="text-muted-foreground">Sin conexión de escritura: conecta con Google en «Conexión», o pon una cuenta de servicio de escritura en «Avanzado».</p>
          )}
          {!simulated && (
            <details className="rounded-lg border px-3 py-2">
              <summary className="cursor-pointer text-xs text-muted-foreground">Avanzado: cuenta de servicio de escritura (solo si no se usa «Conectar con Google»)</summary>
              <div className="mt-2 space-y-2">
                {s.hasWriteCredentials && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="success">guardada</Badge> <span className="text-muted-foreground">{s.writeCredentialsHint}</span>
                    <Button size="sm" variant="ghost" disabled={pending || lock} onClick={() => window.confirm('¿Quitar la credencial de escritura?') && act(() => removeAdsWriteCredentialsAction(), 'Credencial quitada.')}>
                      Quitar
                    </Button>
                  </div>
                )}
                <p className="text-xs text-muted-foreground">Una segunda cuenta de servicio del proyecto de Google Cloud, con rol «Estándar» en la MCC (la de lectura nunca se sube de rol). También pide la confirmación de una persona en cada cambio.</p>
                <div className="flex flex-wrap gap-2">
                  <textarea className="h-16 w-full max-w-xl rounded-md border bg-background p-2 font-mono text-xs" placeholder="Clave JSON de la cuenta de servicio de ESCRITURA" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Clave de escritura" disabled={lock} />
                  <Button size="sm" disabled={pending || !key.trim() || lock} onClick={() => act(() => saveAdsWriteCredentialsAction(key), 'Credencial guardada.', () => setKey(''))}>
                    Guardar clave
                  </Button>
                </div>
              </div>
            </details>
          )}
        </div>

        <div className="space-y-2">
          <p className="font-medium">2. Interruptores</p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={s.writesEnabled ? 'success' : 'neutral'}>Escrituras {s.writesEnabled ? 'ACTIVADAS' : 'apagadas'}</Badge>
            <Button size="sm" variant={s.writesEnabled ? 'outline' : 'default'} disabled={pending || lock} onClick={() => toggle('writesEnabled', !s.writesEnabled, s.writesEnabled ? '¿Apagar todas las escrituras? Lo ya pausado sigue pausado (puedes reanudarlo abajo).' : '¿Activar las escrituras en Google Ads? Solo en las capacidades y cuentas que enciendas, y cada cambio seguirá necesitando que una persona lo confirme.')}>
              {s.writesEnabled ? 'Apagar todo' : 'Activar escrituras'}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={s.negativesEnabled ? 'success' : 'neutral'}>Negativas desde el lote: {s.negativesEnabled ? 'sí' : 'no'}</Badge>
            <Button size="sm" variant="outline" disabled={pending || lock} onClick={() => toggle('negativesEnabled', !s.negativesEnabled)}>
              {s.negativesEnabled ? 'Apagar' : 'Encender'}
            </Button>
            <Badge tone={s.pauseEnabled ? 'success' : 'neutral'}>Propuestas de pausa de emergencia: {s.pauseEnabled ? 'sí' : 'no'}</Badge>
            <Button size="sm" variant="outline" disabled={pending || lock} onClick={() => toggle('pauseEnabled', !s.pauseEnabled, s.pauseEnabled ? undefined : 'La herramienta PROPONDRÁ pausar una campaña cuando TODAS sus páginas estén caídas (confirmado varias veces). No la pausa sola: avisa con un enlace y una persona confirma aquí. Mientras nadie confirme, la campaña sigue gastando. ¿Encenderlo?')}>
              {s.pauseEnabled ? 'Apagar' : 'Encender'}
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <p className="font-medium">3. Límites</p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">Negativas por cambio (1-500)</span>
              <Input className="h-8 w-24" inputMode="numeric" value={limits.maxNegativesPerClick} onChange={(e) => setLimits({ ...limits, maxNegativesPerClick: e.target.value })} disabled={lock} />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">Campañas pausadas al día (0-10)</span>
              <Input className="h-8 w-24" inputMode="numeric" value={limits.maxPausesPerDay} onChange={(e) => setLimits({ ...limits, maxPausesPerDay: e.target.value })} disabled={lock} />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">URL de control (siempre responde)</span>
              <Input className="h-8 w-64" value={limits.controlUrl} onChange={(e) => setLimits({ ...limits, controlUrl: e.target.value })} disabled={lock} />
            </label>
            <Button size="sm" variant="outline" disabled={pending || lock} onClick={() => act(() => saveAdsWriteSettingsAction({ maxNegativesPerClick: Number(limits.maxNegativesPerClick), maxPausesPerDay: Number(limits.maxPausesPerDay), controlUrl: limits.controlUrl }), 'Límites guardados.')}>
              Guardar límites
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <p className="font-medium">4. Quién puede confirmar cambios en Google Ads</p>
          <p className="text-xs text-muted-foreground">Además del permiso de edición. Solo estas personas ven «Preparar…» y pueden confirmar. Solo lo cambia el superadministrador.</p>
          <div className="flex flex-wrap gap-3">
            {view.users.map((u) => (
              <label key={u.id} className="flex items-center gap-1.5">
                <input type="checkbox" checked={writers.includes(u.id)} disabled={lock} onChange={(e) => setWriters(e.target.checked ? [...writers, u.id] : writers.filter((x) => x !== u.id))} />
                {u.name}
              </label>
            ))}
          </div>
          <Button size="sm" variant="outline" disabled={pending || lock} onClick={() => act(() => saveAdsWriteSettingsAction({ writerUserIds: writers }), 'Personas guardadas.')}>
            Guardar personas
          </Button>
        </div>

        <div className="space-y-2">
          <p className="font-medium">5. Cuentas en las que se puede escribir</p>
          <p className="text-xs text-muted-foreground">Antes de encender una cuenta, avisa al cliente de los cambios permitidos y apunta la fecha. Cada cambio requiere confirmación.</p>
          {view.accounts.length ? (
            <ul className="divide-y rounded-lg border">
              {view.accounts.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                  <span>
                    {a.name} <span className="text-xs text-muted-foreground">{a.customerIdLabel}</span> <Badge tone={a.enabled ? 'success' : 'neutral'}>{a.enabled ? 'escritura encendida' : 'apagada'}</Badge>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <Input className="h-8 w-36" type="date" aria-label={`Cliente avisado (${a.name})`} value={dates[a.id] ?? ''} onChange={(e) => setDates({ ...dates, [a.id]: e.target.value })} disabled={lock} />
                    <Button size="sm" variant="outline" disabled={pending || lock} onClick={() => act(() => setAdsAccountWritesAction(a.id, !a.enabled, dates[a.id] || null), a.enabled ? 'Cuenta apagada.' : 'Cuenta encendida.')}>
                      {a.enabled ? 'Apagar' : 'Encender'}
                    </Button>
                    {a.enabled && (lock ? <span>Optimización {a.ppcEnabled?'permitida':'desactivada'}</span> :
                      <Button type="button" size="sm" variant="outline" disabled={pending||enableFor===a.id}
                        aria-label={`${a.ppcEnabled?'Desactivar':'Permitir'} optimización en ${a.name}`}
                        onClick={()=>a.ppcEnabled?act(()=>setPpcEnabledAction(a.id,false),'Optimización desactivada.'):setEnableFor(a.id)}>
                        {a.ppcEnabled?'Desactivar optimización':'Permitir optimización…'}
                      </Button>)}
                  </span>
                  {!lock && a.enabled && !a.ppcEnabled && enableFor===a.id && (
                    <div className="flex w-full flex-wrap items-center gap-3 bg-warning-soft p-3">
                      <p className="basis-full">En {a.name}, las personas autorizadas podrán cambiar pujas, segmentación, palabras y anuncios tras confirmar cada operación.</p>
                      <Button size="sm" type="button" disabled={pending}
                        onClick={()=>act(()=>setPpcEnabledAction(a.id,true),'Optimización permitida.',()=>setEnableFor(null))}>Permitir optimización</Button>
                      <Button size="sm" type="button" variant="outline" disabled={pending} onClick={()=>setEnableFor(null)}>Cancelar</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No hay cuentas seguidas todavía.</p>
          )}
        </div>

        {/* ADS-17-RESTO: las pausas activas (piden decisión) a la vista; las cerradas y el registro, plegados con recuento. */}
        <div className="space-y-2">
          <p className="font-medium">
            Pausas de emergencia (30 días) <span className="font-normal text-muted-foreground">· {active.length} {active.length === 1 ? 'activa' : 'activas'}</span>
          </p>
          {active.length > 0 && <p className="text-xs text-muted-foreground">La herramienta nunca reanuda sola: cuando la página vuelva, aparecerá arriba la propuesta. También puedes reanudar a mano (funciona aunque las escrituras estén apagadas).</p>}
          {active.length > 0 && <ul className="divide-y rounded-lg border">{active.map(pauseItem)}</ul>}
          {!view.pauses.length && <p className="text-muted-foreground">Ninguna pausa de emergencia en 30 días.</p>}
          {closedPauses.length > 0 && (
            <details className="rounded-lg border px-3 py-2">
              <summary className="cursor-pointer text-sm">
                Pausas ya cerradas <span className="text-muted-foreground">· {closedPauses.length}</span>
              </summary>
              <ul className="-mx-3 mt-2 max-h-72 divide-y overflow-auto border-t">{closedPauses.map(pauseItem)}</ul>
            </details>
          )}
        </div>

        <details className="space-y-2">
          <summary className="flex cursor-pointer items-center gap-1.5 font-medium">
            <PenLine className="size-4" aria-hidden /> Registro de escrituras {uncertain>0&&<Badge tone="warning">{uncertain} por verificar</Badge>} <span className="font-normal text-muted-foreground">· {view.writes.length ? `${view.writes.length} · la última ${fmtWhen(latest)}` : 'ninguna'}</span>
          </summary>
          {view.writes.length ? (
            <ul className="mt-2 max-h-80 divide-y overflow-auto rounded-lg border text-xs">
              {view.writes.map((w) => (
                <li key={w.id} className="px-4 py-2">
                  <span className="font-medium">{w.summary}</span> · {fmtWhen(w.createdAt)} · {w.status}
                  {w.simulated ? ' (simulada)' : ''}
                  {w.undoneAt ? ` · deshecha ${fmtWhen(w.undoneAt)}` : ''}
                  <span className="block text-muted-foreground">{w.approval}{w.error ? ` · ${w.error}` : ''}</span>
                  {w.origin==='ppc' && !!w.ppcLines?.length && <details className="mt-2 text-sm">
                    <summary className="cursor-pointer font-medium">Cambio y comprobación posterior</summary>
                    <ul className="list-disc space-y-1 px-5 py-2 [overflow-wrap:anywhere]">
                      {w.ppcLines.map((line,n)=><li key={n}>{line}</li>)}
                    </ul>
                  </details>}
                  {canManage && w.origin==='ppc' && w.status==='incierta' && !w.simulated && (
                    <ResolvePpc writeId={w.id} account={view.accounts.find(a=>a.id===w.accountId)?.name??'Cuenta del registro'}/>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-muted-foreground">La herramienta todavía no ha escrito nada en Google Ads.</p>
          )}
        </details>
        <Flash msg={msg} />
      </div>
    </Section>
  );
}
