'use client';

import { useEffect, useState, useTransition, type FormEvent } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import cases from '@/lib/ads/execution/cases.json';
import { PPC_IDS, type PpcInput, type PpcInventory } from '@/lib/ads/ppc-types';
import { loadPpcAction, preparePpcAction } from '@/lib/ads/write-actions';
import {PpcExtra} from './ppc-extra';
import { Fold } from '../../../fold';
import { PlanBox, PlanFlash, useWritePlan } from '../../../write-plan';

const names:Partial<Record<number,string>>={
  1:'Excluir la madrugada',2:'Excluir una franja',3:'Excluir un día',6:'Ajustar puja por hora',
  7:'Solo presencia física',8:'Retirar una localidad',9:'Excluir una zona',10:'Añadir una zona',11:'Ajustar puja por zona',
  13:'Añadir negativa exacta',14:'Añadir negativa de frase',15:'Excluir término con gasto repentino',
  19:'Añadir palabra clave',20:'Pausar palabra clave',21:'Restringir concordancia',
  24:'Reducir puja en móvil',25:'Subir puja en ordenador',26:'Excluir tabletas',
  27:'Quitar socios de búsqueda',28:'Quitar red de Display',29:'Excluir emplazamiento',30:'Excluir categoría de aplicaciones',
  40:'Subir CPC del grupo',41:'Bajar CPC del grupo',45:'Ajustar puja de palabra',
  23:'Crear campaña de marca en pausa',46:'Preparar corrección en pausa',53:'Preparar prueba de anuncio 50/50',58:'Preparar prueba de página 50/50',59:'Contar un lead por clic',
  47:'Pausar anuncio',57:'Crear variante pausada con otra URL'
};
const sections = ['Horarios','Ubicaciones','Palabras clave','Dispositivos','Redes','Presupuesto','Pujas','Anuncios y páginas','Conversiones'];
const section = (id:number)=>[6,11,23,26,32,39,45,58,65].findIndex(max=>id<=max);
const days={MONDAY:'Lunes',TUESDAY:'Martes',WEDNESDAY:'Miércoles',THURSDAY:'Jueves',FRIDAY:'Viernes',SATURDAY:'Sábado',SUNDAY:'Domingo'};
const match={BROAD:'amplia',PHRASE:'de frase',EXACT:'exacta'};
const field='mt-1 block h-10 w-full min-w-0 rounded-lg border bg-background px-2 font-normal';
const groupOps=[19,20,21,22,40,41,45,46,47,48,49,53,57,58];
const adOps=[46,47,48,49,53,57,58];
const keyOps=[20,21,22,45];

export function PpcPanel({accountId,name,initial,simulated,source,embedded,allowed,campaignId,groupId,keywordId,adId,suggestion}:{embedded?:boolean;allowed?:number[];campaignId?:string;groupId?:string;keywordId?:string;adId?:string;suggestion?:string;source?:{title:string;lines:string[]};accountId:string;name:string;initial:number;simulated:boolean}){
  const [extra,patch]=useState<Partial<PpcInput>>({});
  const choices=PPC_IDS.filter(n=>!allowed||allowed.includes(n));
  const valid=choices.some(n=>n===initial);
  const [reviewed,setReviewed]=useState(false);
  const [op,setOp]=useState(valid?initial:0);
  const [inventory,setInventory]=useState<PpcInventory>();
  const [campaign,setCampaign]=useState('');
  const [group,setGroup]=useState('');
  const [resource,setResource]=useState('');
  const [reading,read]=useTransition();
  const flow=useWritePlan();
  const applyReviewed=flow.confirm;
  const busy=reading||flow.pending;
  useEffect(()=>{
    if(!flow.pending)return;
    const prevent=(e:Event)=>e.preventDefault();
    document.addEventListener('ads:before-change',prevent);
    return ()=>document.removeEventListener('ads:before-change',prevent);
  },[flow.pending]);
  const data=campaign?inventory:undefined;
  const ad=data?.ads.find(a=>a.id===resource&&a.groupId===group);
  const keyword=data?.keywords.find(k=>k.id===resource&&k.groupId===group);
  const reset=()=>{patch({});setReviewed(false);setResource('');setGroup('');flow.setMsg(null)};
  function load(id?:string){
    reset();setCampaign('');
    read(async()=>{
      try{
        const result=await loadPpcAction(accountId,id,op);
        if(!result.ok){flow.setMsg({ok:false,text:result.error});return}
        const fresh=result.data;
        if(id && !fresh.campaigns.some(c=>c.id===id)){
          setInventory(undefined);flow.setMsg({ok:false,text:'La campaña ya no está disponible. Actualiza la lista.'});return;
        }
        setInventory(id && inventory ? {...fresh,campaigns:inventory.campaigns.map(c=>fresh.campaigns.find(n=>n.id===c.id)??c)}:fresh);
        setCampaign(id??'');
        if(id&&id===campaignId){
          const item=keyOps.includes(op)?fresh.keywords.find(k=>k.id===keywordId&&(!groupId||k.groupId===groupId)):adOps.includes(op)?fresh.ads.find(a=>a.id===adId&&(!groupId||a.groupId===groupId)):undefined;
          if(item){setGroup(item.groupId);setResource(item.id)}
          else if(groupId&&fresh.groups.some(g=>g.id===groupId))setGroup(groupId);
          if(!item&&((keyOps.includes(op)&&keywordId)||(adOps.includes(op)&&adId)))flow.setMsg({ok:false,text:'El recurso recomendado ya no aparece. Revisa los datos actuales.'});
        }
      }catch{flow.setMsg({ok:false,text:'No pudimos consultar Google Ads. Vuelve a cargar las campañas.'})}
    });
  }
  function review(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(simulated||!reviewed||!data||busy||flow.plan)return;
    const values=new FormData(e.currentTarget);
    const input:PpcInput={...extra,op,campaignId:campaign,reason:String(values.get('reason')??'').trim(),reviewed:values.has('reviewed')};
    if(groupOps.includes(op))input.groupId=group;
    if(keyOps.includes(op)||op===8||op===11)input.criterionId=resource;
    if(adOps.includes(op)){input.adId=resource;input.reviewed=values.has('reviewed')}
    for(const k of ['bid','from','to','pct'] as const)if(values.has(k))input[k]=Number(values.get(k));
    for(const k of ['url','term','geoId','placement','appCategoryId'] as const)if(values.has(k))input[k]=String(values.get(k)).trim();
    if(values.has('day'))input.day=values.get('day') as PpcInput['day'];
    if(values.has('match'))input.match=values.get('match') as PpcInput['match'];
    setReviewed(false);
    flow.prepare(async()=>{
      try{return await preparePpcAction(accountId,input)}
      catch{return {ok:false,error:'No pudimos preparar el cambio. Vuelve a consultar la campaña.'}}
    });
  }
  const keywords=data?.keywords.filter(k=>k.groupId===group&&k.status==='ENABLED'&&(op!==21||k.match!=='EXACT'))??[];
  const ads=data?.ads.filter(a=>a.groupId===group&&(op!==47||a.status==='ENABLED'))??[];
  const locations=data?.locations.filter(l=>!l.negative)??[];
  const current=data?.campaigns.find(c=>c.id===campaign);
  const bid=op===45?keyword?.bid:data?.groups.find(g=>g.id===group)?.bid;
  const unavailable=data && (
    [6,11,24,25,40,41,45].includes(op)&&!current?.manualCpc?'Este ajuste requiere CPC manual.':
    op===27&&!current?.partners?'Los socios de búsqueda ya están excluidos.':
    op===28&&!current?.display?'La red de Display ya está excluida.':
    op===7&&current?.presence?'La campaña ya usa solo presencia física.':
    groupOps.includes(op)&&!data.groups.length?'No hay grupos disponibles.':
    group&&keyOps.includes(op)&&!keywords.length?'No hay palabras habilitadas compatibles en este grupo.':
    group&&adOps.includes(op)&&!ads.length?'No hay anuncios compatibles en este grupo.':
    group&&op===47&&ads.length<3?'Deben quedar al menos dos anuncios habilitados.':
    (op===8||op===11)&&!locations.length?'No hay ubicaciones segmentadas.':null);
  if(simulated)return <div id="cambios" className="text-sm">
    Cuenta simulada · <Link className="text-brand underline" href={`/dashboard/ads/cuentas/${accountId}/planificacion?vista=dinero&practica=${valid?initial:1}#practica`}>Practicar con ejemplo</Link>
  </div>;
  const device=data?.devices.find(d=>d.device===(op===24?'MOBILE':'DESKTOP'));
  const body=<>
    {(embedded||op===initial) && source && <aside className="text-sm"><strong>Propuesta · {source.title}</strong>{source.lines.map((l,k)=><p key={k}>{l}</p>)}</aside>}
    <div className="space-y-3 break-words text-sm [overflow-wrap:anywhere]">
      <p className="font-semibold">{name}{inventory?.customerId && <span className="ml-2 text-sm font-normal text-muted-foreground">{inventory.customerId}</span>}</p>
      <p className="text-muted-foreground">Preparar y aplicar un cambio lo hace el responsable.</p>
      <PlanFlash msg={flow.msg}/>
      {reading && <p role="status">Comprobando la cuenta…</p>}
      {flow.pending && <p role="status">{flow.plan?'Esperando respuesta de Google Ads…':'Preparando el cambio…'}</p>}
      {flow.plan?<PlanBox key={flow.plan.ticketId} plan={flow.plan} pending={busy}
        onCancel={flow.cancel} onConfirm={()=>{setInventory(undefined);setCampaign('');setGroup('');setResource('');applyReviewed()}}
        confirmLabel="Confirmar y aplicar en Google Ads"/>:
      <form onSubmit={review} onChange={event=>{
        if((event.target as HTMLElement).getAttribute('name')!=='reviewed')setReviewed(false);
      }}>
        <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3 [&_label]:min-w-0 [&_label]:font-medium">
          <label>Operación<select required className={field} value={op||''} onChange={e=>{reset();setCampaign('');setInventory(undefined);setOp(Number(e.target.value))}}>
            <option value="">Elige un cambio</option>
            {sections.map((s,i)=>choices.some(n=>section(n)===i)&&<optgroup label={s} key={s}>{choices.filter(n=>section(n)===i).map(n=><option key={n} value={n}>{names[n]??cases.find(c=>c.id===n)?.title}</option>)}</optgroup>)}
          </select></label>
          {[18,32,59,60].includes(op)&&<p role="status" className="self-end">Solo puede aplicarlo un superadministrador. {[32,59,60].includes(op)&&'Afecta a toda la cuenta.'}</p>}
          {!inventory?<Button type="button" className="self-end" disabled={!op} onClick={()=>load(campaignId)}>{campaignId?"Consultar campaña":"Consultar campañas"}</Button>:
          <label>Campaña<select required className={field} value={campaign} onChange={e=>load(e.target.value||undefined)}>
            <option value="">{inventory.campaigns.length?'Elige la campaña':'Sin campañas compatibles'}</option>
            {inventory.campaigns.map(c=><option key={c.id} value={c.id}>{c.name} · {c.status==='PAUSED'?'pausada':'activa'} · {c.id}</option>)}
          </select></label>}
          {inventory&&<Button type="button" className="self-end justify-self-start" variant="outline" onClick={()=>load(campaign||undefined)}>Actualizar datos</Button>}
          {data&&op>0&&<div key={op} className="contents">
            {groupOps.includes(op)&&<label>Grupo<select required className={field} value={group} onChange={e=>{patch({});setResource('');setGroup(e.target.value);flow.setMsg(null)}}>
              <option value="">Elige el grupo</option>
              {data.groups.map(g=><option key={g.id} value={g.id}>{g.name} · {g.status==='PAUSED'?'pausado':'activo'} · {g.id}</option>)}
            </select></label>}
            {unavailable?<p role="status" className="self-end text-warning-strong">{unavailable}</p>:(!groupOps.includes(op)||group)&&<div key={group} className="contents">
              {keyOps.includes(op)&&<label>Palabra<select required className={field} value={resource} onChange={e=>{patch({});setResource(e.target.value)}}>
                <option value="">Elige la palabra</option>
                {keywords.map(k=><option key={k.id} value={k.id}>{k.text} · {match[k.match]}</option>)}
              </select></label>}
              {adOps.includes(op)&&<label>Anuncio<select required className={field} value={resource} onChange={e=>{patch({});setResource(e.target.value)}}>
                <option value="">Elige el anuncio</option>
                {ads.map(a=><option key={a.id} value={a.id}>{a.headlines[0]||a.url} · {a.id}</option>)}
              </select></label>}
              {(op===8||op===11)&&<label>Ubicación<select required className={field} value={resource} onChange={e=>{patch({});setResource(e.target.value)}}>
                <option value="">Elige la ubicación</option>
                {locations.map(l=><option key={l.id} value={l.id}>{l.name} · {l.geoId}</option>)}
              </select></label>}
              <div key={resource} className="contents">
                {op===1&&<p>Se excluirán todos los días de 00:00 a 07:00 ({data.timeZone}).</p>}
                {[2,3,6].includes(op)&&<label>Día · {data.timeZone}<select className={field} name="day" required defaultValue="">
                  <option value="">Elige el día</option>{Object.entries(days).map(([v,d])=><option key={v} value={v}>{d}</option>)}
                </select></label>}
                {(op===2||op===6)&&<><label>Desde (hora)<input className={field} type="number" min={0} max={23} required name="from"/></label>
                  <label>Hasta (hora)<input className={field} type="number" min={1} max={24} required name="to"/></label></>}
                {(op===24||op===25)&&device&&<p className="self-center">
                  Ajuste sobre la puja base: {Math.round((device.modifier-1)*100)} %. La variación se aplica sobre la puja ya ajustada.
                </p>}
                {[6,11,24,25].includes(op)&&<label>Variación relativa (%)<input type="number" min={op===25?1:-20} max={op===24?-1:20} name="pct" required className={field}/></label>}
                {(op===9||op===10)&&<label>ID geográfico de Google<input className={field} name="geoId" inputMode="numeric" pattern="[1-9][0-9]*" required/></label>}
                {[13,14,15,19].includes(op)&&<label>{op===19?'Palabra nueva':'Término que excluir'}<input className={field} name="term" defaultValue={suggestion} maxLength={80} required/></label>}
                {(op===19||op===21)&&<label>Concordancia<select className={field} name="match" required defaultValue="">
                  <option value="">Elige la concordancia</option><option value="EXACT">Exacta</option>{keyword?.match!=='PHRASE'&&<option value="PHRASE">De frase</option>}
                </select></label>}
                {op===29&&<label>Dominio que excluir<input className={field} name="placement" required/></label>}
                {op===30&&<label>ID de categoría de Google<input className={field} name="appCategoryId" inputMode="numeric" pattern="[1-9][0-9]*" required/></label>}
                {[40,41,45].includes(op)&&<label>Nuevo CPC ({data.currency}){bid?` · actual ${bid}`:""}<input className={field} type="number" min="0.01" step="0.01" name="bid" required/></label>}
                {adOps.includes(op)&&ad&&<div key={ad.id} className="col-span-full space-y-2">
                  <p>{ad.url}</p><p>{ad.headlines.join(' · ')}</p><p>{ad.descriptions.join(' · ')}</p>
                  {op===57&&<label className="block">Nueva URL<input className={field} name="url" type="url" pattern="https://.+" required/></label>}
                </div>}
                <PpcExtra x={{...extra,op,campaignId:campaign,groupId:group,adId:resource,criterionId:extra.criterionId??resource,reason:""}} v={data} set={p=>patch(prev=>({...prev,...p}))}/>
                <label className="col-span-full">Motivo del cambio<input name="reason" className={field} required minLength={8} maxLength={300} placeholder="Indica qué dato justifica el cambio"/></label>
                <label className="col-span-full flex items-start gap-2">
                  <input type="checkbox" className="mt-1" required name="reviewed" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}
                    key={op+'-'+campaign+'-'+group+'-'+resource}/>
                  <span>{op===57?'He comprobado que la página carga y ofrece lo que anuncia el texto.':
                    op===47?'He comprobado el rendimiento y los anuncios que quedarán disponibles.':
                    op===14?'He comprobado que la frase elegida no bloquea ninguna palabra clave activa.':
                    (cases.find(item=>item.id===op)?.guard.replace(/^Bloquear si /,'No continúes si ')??'')+'. He revisado este riesgo.'}</span>
                </label>
                <Button type="submit" className="justify-self-start">Revisar cambio</Button>
              </div>
            </div>}
          </div>}
        </fieldset>
      </form>}
    </div>
  </>;
  return embedded?body:<Fold block id="cambios" initiallyOpen={valid} title="Cambios en Google Ads" summary="Cuenta real · revisa y confirma cada cambio">{body}</Fold>;
}
