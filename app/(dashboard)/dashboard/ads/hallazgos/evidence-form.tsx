'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { checkEvidence, evidenceSchema, type Evidence } from '@/lib/ads/diagnostic-evidence';
import { saveAdsEvidenceAction } from '@/lib/ads/diagnosis-actions';

const labels: Record<Evidence['type'],string> = {
  auction:'Anuncios de otra cuenta', google_form:'Formularios de Google', redirect:'Redirecciones',
  quality:'Calidad tras ampliar cobertura', form_change:'Cambio de formulario', tag:'Doble conteo', spam:'Spam'
};
const binary = {yes:'Sí',no:'No'};
type Field = [string,string,Record<string,string>?];
const fields: Record<Evidence['type'],Field[]> = {
  auction:[
    ['owner','Titular verificado',{client:'Cliente',former_agency:'Agencia anterior',unknown:'Sin confirmar'}],
    ['otherAccount','¿Otra cuenta verificada?',binary],['matchedAds','Anuncios coincidentes'],['overlappingDays','Días de solapamiento']
  ],
  google_form:[
    ['submissions','Envíos de Google'],['downloaded','Descargados'],['delivered','Recibidos en el CRM'],
    ['oldestPendingHours','Horas del envío pendiente más antiguo'],['deliveryChecked','¿Se revisaron todas las vías de entrega?',binary]
  ],
  redirect:[
    ['probes','Pruebas con identificador de clic'],['arrivedWithId','Llegadas con identificador'],
    ['passedBefore','¿Antes se conservaba?',binary],['consentGranted','¿Había consentimiento?',binary],['newRedirect','¿Cambió la redirección?',binary]
  ],
  quality:[
    ['change','Cambio',{broad:'Concordancia amplia',ai_max:'AI Max',none:'Sin confirmar'}],
    ['before.leads','Antes · leads'],['before.qualified','Antes · cualificados'],['before.spendCents','Antes · gasto en céntimos'],
    ['after.leads','Después · leads'],['after.qualified','Después · cualificados'],['after.spendCents','Después · gasto en céntimos'],
    ['mature','¿Terminó el plazo de cualificación?',binary],['comparable','¿Misma campaña, duración y criterio de cualificación?',binary]
  ],
  form_change:[
    ['changed','¿Cambió el formulario?',binary],['received','Envíos recibidos en el CRM'],['matchedAds','De ellos, atribuidos a Ads'],
    ['counted','Conversiones en Google'],['lagElapsed','¿Terminó el plazo de atribución?',binary]
  ],
  tag:[
    ['deployment','¿Se publicaron etiquetas nuevas?',binary],['distinctSubmissions','Envíos distintos'],
    ['repeatedSameAction','Envíos que repiten la misma acción'],['counted','Conversiones registradas'],['deduplicated','¿Se eliminaron duplicados?',binary]
  ],
  spam:[
    ['reviewed','Leads revisados'],['confirmedSpam','Spam confirmado'],['baselineReviewed','Periodo anterior · revisados'],['baselineSpam','Periodo anterior · spam']
  ]
};

function parse(form: FormData, type: Evidence['type']) {
  const values: Record<string,unknown> = {type};
  for (const [field,,options] of fields[type]) {
    const raw = form.get(field);
    if (typeof raw !== 'string' || !raw) return null;
    const value = options === binary ? raw === 'yes' : options ? raw : Number(raw);
    const [group,sub] = field.split('.');
    if (sub) {
      const bucket = (values[group] ??= {}) as Record<string,unknown>;
      bucket[sub] = value;
    } else values[group] = value;
  }
  const parsed = evidenceSchema.safeParse(values);
  return parsed.success ? parsed.data : null;
}

export function EvidenceForm({accounts, simulated, canSave}: {canSave:boolean; accounts:{id:string;name:string}[];simulated:boolean}) {
  const [type,setType] = useState<Evidence['type']>('auction');
  const [account,setAccount] = useState('');
  const [message,setMessage] = useState('');
  const [packet,setPacket] = useState('');
  const [busy,start] = useTransition();
  const router = useRouter();
  const reset = () => {setMessage(''); setPacket('');};
  if (!accounts.length) return null;
  return <details>
    <summary className="cursor-pointer text-sm font-medium">Contrastar datos de una cuenta</summary>
    <form className="mt-3 space-y-3" onChange={reset} onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const evidence = parse(form,type);
      if (!evidence) return setMessage('Comprueba los recuentos. Un subtotal no puede superar el total.');
      const hit = checkEvidence(evidence);
      setMessage(hit ? hit.title + '. ' + hit.detail + ' ' + hit.next : 'Sin indicios suficientes para señalar un problema.');
      setPacket(JSON.stringify({accountId:account,simulated,day:form.get('day'),evidence}));
    }}>
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">Cuenta {simulated && '(simulación)'}
          <select required className="h-9 min-w-0 rounded-md border bg-background px-2" value={account} onChange={e => setAccount(e.target.value)}>
            <option value="">Elige una cuenta</option>{accounts.map(a => <option value={a.id} key={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">Comprobación
          <select className="h-9 min-w-0 rounded-md border bg-background px-2" value={type} onChange={e => setType(e.target.value as Evidence['type'])}>
            {Object.entries(labels).map(([v,l]) => <option value={v} key={v}>{l}</option>)}
          </select>
        </label>
        <label key={account + type} className="grid gap-1 text-sm">Fecha de comprobación · últimos siete días<Input type="date" name="day" required /></label>
        {fields[type].map(([key,label,options]) => <label className="grid min-w-0 gap-1 text-sm" key={account + type + key}>{label}
          {options ? <select required name={key} className="h-9 rounded-md border bg-background px-2">
            <option value="">Selecciona</option>{Object.entries(options).map(([v,l]) => <option key={v} value={v}>{l}</option>)}
          </select> : <Input name={key} type="number" min={0} step={1} max={10000000} required />}
        </label>)}
      </fieldset>
      <Button disabled={busy} size="sm" variant="outline" type="submit">Comprobar sin guardar</Button>
      {packet && canSave && <p className="text-sm">El diagnóstico usará la comprobación más reciente de este tipo.</p>}
      <p role="status" className="text-sm">{message}</p>
      {canSave && packet && accounts.some(a => a.id === account) && <Button disabled={busy} type="button" size="sm" onClick={() => start(async () => {
        const r = await saveAdsEvidenceAction(account,packet);
        setMessage(r.ok ? r.message : r.error);
        if (r.ok) {setPacket(''); router.refresh();}
      })}>Guardar para el diagnóstico</Button>}
    </form>
  </details>;
}
