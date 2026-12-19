import {z} from 'zod';
import {morePlan} from '@/lib/ads/ppc-more-plan';
import {MORE_PPC_IDS,PPC_IDS,type PpcInventory} from '@/lib/ads/ppc-types';
import {changeSlots} from '@/lib/ads/ppc-slots';
import {targeting,type Target} from '@/lib/ads/execution/target-draft';
import {searchDraft,campaignNegative} from '@/lib/ads/execution/search-draft';
import {adDraft} from '@/lib/ads/execution/ad-draft';
import cases from '@/lib/ads/execution/cases.json';

const id=z.string().regex(/^[1-9]\d{0,18}$/);
const hour=z.number().int().min(0).max(24);
export const ppcInput=z.object({
  amount:z.number().positive().max(1000000).optional(),cap:z.number().positive().max(10000000).optional(),
  ceiling:z.number().positive().max(1000000).optional(),second:id.optional(),
  evidence:z.string().trim().min(12).max(300).regex(/^[^\r\n]+$/).optional(),
  reviewDate:z.string().date().optional(),start:z.string().date().optional(),end:z.string().date().optional(),
  terms:z.array(z.string().trim().min(1).max(80)).min(1).max(25).optional(),
  target:z.string().trim().min(1).max(100).optional(),index:z.number().int().min(0).max(14).optional(),
  headline:z.string().trim().min(1).max(30).optional(),description:z.string().trim().min(1).max(90).optional(),
  op:z.number().int().refine(n=>PPC_IDS.some(i=>i===n)), campaignId:id,
  groupId:id.optional(),criterionId:id.optional(),adId:id.optional(),
  day:z.enum(['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY']).optional(),
  from:hour.optional(),to:hour.optional(),pct:z.number().int().min(-20).max(20).optional(),
  geoId:id.optional(),term:z.string().trim().min(1).max(80).optional(),
  match:z.enum(['EXACT','PHRASE']).optional(),placement:z.string().trim().max(253).optional(),
  appCategoryId:id.optional(),bid:z.number().positive().max(100000).optional(),
  url:z.string().trim().url().max(2048).optional(),reviewed:z.boolean().optional(),
  reason:z.string().trim().min(8).max(300).regex(/^[^\r\n]+$/)
}).strict();

function check(condition:unknown,message='El recurso no está disponible en esta campaña.'):asserts condition{
  if(!condition)throw new Error(message);
}
const norm=(s:string)=>s.toLowerCase().trim().replace(/\s+/g,' ');
const days=['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'];
const labels=['lunes','martes','miércoles','jueves','viernes','sábado','domingo'];
const percent=(n:number)=>(n>1?'+':'')+Math.round((n-1)*100)+' %';
export function protectedCampaign(c:{id:string;name:string}){
  return c.id==='23990280196'||/dym[\s_-]*vilanova/i.test(c.name)||/^Brain-LAB-/i.test(c.name);
}
export function buildPpc(customerId:string,raw:unknown,v:PpcInventory,resolved=''){
  const parsed=ppcInput.safeParse(raw);
  check(parsed.success,'Revisa el recurso, el motivo y los valores del cambio.');
  const input=parsed.data;
  const {campaignId,op,groupId:adGroupId,criterionId,day,pct,from,to}=input;
  const c=v.campaigns.find(x=>x.id===campaignId);
  check(v.customerId===customerId&&v.campaigns.length===1&&c&&!protectedCampaign(c)&&['ENABLED','PAUSED'].includes(c.status),'Campaña protegida o fuera de la cuenta.');
  const base={customerId,campaignId,manualCpc:c.manualCpc};
  const group=v.groups.find(g=>g.id===adGroupId);
  const k=v.keywords.find(x=>x.id===criterionId&&x.groupId===adGroupId);
  const spec=cases.find(x=>x.id===op)!;
  const lines=[c.name+' · '+(c.status==='PAUSED'?'pausada':'activa')+' · '+c.id,'Motivo: '+input.reason];
  const finish=(operations:Record<string,unknown>[],description:string)=>{
    check(operations.length>0&&operations.length<=84);
    const title=op===57?'Crear variante pausada con otra URL':op===47?'Pausar anuncio':spec.title;
    const verify=op===23?'Comprueba el presupuesto y la campaña en pausa. Revisa las palabras de marca antes de excluirlas en las campañas genéricas.':
      [53,58].includes(op)?'Revisa el borrador, los dos grupos de prueba y la medición. Sigue sin tráfico.':
      [24,25].includes(op)?'Comprueba el nuevo ajuste en Dispositivos.':op===57?'Comprueba el destino de la variante pausada. El original se conserva.':spec.check;
    if([32,59,60].includes(op)){
      return {input,operations,summary:title+' · Toda la cuenta '+customerId,lines:['Afecta a toda la cuenta, incluidas otras campañas.',...lines.slice(1),description,'Después: '+verify]};
    }
    return {input,operations,summary:title+' · '+c.name+' · '+customerId,lines:[...lines,description,'Después: '+verify]};
  };
  if(MORE_PPC_IDS.some(n=>n===op)){
    const plan=morePlan(customerId,input,v,protectedCampaign);
    lines.push('Comprobación: '+input.evidence);
    return finish(plan.operations,plan.description);
  }
  if([1,2,3,6].includes(op)){
    const desiredSchedule=changeSlots(op,v.schedule,day!,from!,to!,pct!);
    const date=day?labels[days.indexOf(day)]:'';
    const effect=op===1?'Excluir de 00 a 07 todos los días':op===3?'Excluir el '+date:
      (op===2?'Excluir':'Cambiar la puja un '+pct+' % el')+' '+date+' de '+from+' a '+to+' h';
    return finish(targeting(op,{...base,previousSchedule:v.schedule,desiredSchedule}),effect+' · '+v.timeZone);
  }
  if(op===7||op===27||op===28){
    check(op===7?!c.presence:op===27?c.partners:c.display,'La campaña ya tiene este ajuste.');
    return finish(targeting(op,base),op===7?'Cambiar a presencia física':op===27?'Socios de búsqueda → desactivados':'Display → desactivada');
  }
  if(op===9||op===10){
    check(resolved&&input.geoId&&!v.locations.some(x=>x.geoId===input.geoId),'Zona sin verificar o ya configurada.');
    check(v.locations.some(x=>!x.negative)||op===9,'Añadir la primera zona limitaría toda la cobertura.');
    return finish(targeting(op,{...base,geoTargetId:input.geoId}),(op===9?'Excluir ':'Incluir ')+resolved+' · '+input.geoId);
  }
  if(op===8||op===11||[24,25,26].includes(op)){
    const device=({24:'MOBILE',25:'DESKTOP',26:'TABLET'} as const)[op as 24|25|26];
    const location=v.locations.find(x=>x.id===criterionId&&!x.negative);
    const target=device?v.devices.find(x=>x.device===device):location;
    check(target);
    const ctx:Target={...base,device,criterionId:target.id,currentModifier:target.modifier};
    if(op===8){
      check(v.locations.filter(l=>!l.negative).length>1,'No se puede retirar la última ubicación.');
      return finish(targeting(op,ctx),'Retirar '+location!.name);
    }
    const next=op===26?0:Math.round(target.modifier*(100+pct!))/100;
    check(target.modifier>0&&next!==target.modifier,'El ajuste no cambia la puja o el dispositivo ya está excluido.');
    return finish(targeting(op,{...ctx,bidModifier:next}),((op===24?'Móvil':op===25?'Ordenador':op===26?'Tablet':location!.name))+' · '+percent(target.modifier)+' → '+percent(next));
  }
  const positives=v.keywords.filter(x=>x.status==='ENABLED').map(x=>x.text);
  if([13,14,15].includes(op)){
    check(input.term);
    return finish(campaignNegative(op,{...base,positives,negatives:v.negatives,terms:[input.term]}),'Negativa de campaña '+(op===14?'de frase':'exacta')+' · '+norm(input.term));
  }
  if(op===29||op===30){
    if(op===29){
      check(input.placement&&!v.placements.includes(norm(input.placement)));
      const host=norm(input.placement);
      check(v.ads.length&&v.ads.every(a=>{
        try{const h=new URL(a.url).hostname.replace(/^www\./,'');return h!==host&&!h.endsWith('.'+host)&&!host.endsWith('.'+h)}catch{return false}
      }),'No se puede descartar que sea el dominio del anunciante.');
    }else check(input.appCategoryId&&resolved&&!v.appCategories.includes(input.appCategoryId));
    return finish(searchDraft(op,{...base,placement:input.placement,appCategoryId:input.appCategoryId}),'Excluir '+(op===29?input.placement:resolved+' · '+input.appCategoryId));
  }
  check(group);
  lines.push('Grupo: '+group.name+' · '+group.id);
  if(op===47||op===57){
    const ads=v.ads.filter(a=>a.groupId===group.id),ad=ads.find(a=>a.id===input.adId);
    check(ad&&input.reviewed===true,'Revisa el anuncio antes de preparar el cambio.');
    const enabledAdIds=ads.filter(a=>a.status==='ENABLED').map(a=>a.id);
    if(op===57){
      check(input.url&&ad.url&&new URL(input.url).origin===new URL(ad.url).origin,'El destino debe pertenecer al mismo dominio seguro.');
      check(!ads.some(a=>a.url===input.url),'Ya hay un anuncio con ese destino.');
      lines.push(...ad.headlines,...ad.descriptions);
    }
    return finish(adDraft(op,{...base,adGroupId,adId:ad.id,enabledAdIds,humanReviewed:true,
      currentUrl:ad.url,finalUrl:input.url,allowedHosts:op===57?[new URL(ad.url).hostname]:[],
      headlines:ad.headlines,descriptions:ad.descriptions}),op===47?'Pausar anuncio '+ad.id+' · quedarán '+(enabledAdIds.length-1)+' habilitados':'Nueva variante pausada de '+ad.id+' · '+ad.url+' → '+input.url);
  }
  if([20,21,45].includes(op))check(k?.status==='ENABLED','Selecciona una palabra habilitada del grupo.');
  const kw={...base,adGroupId,criterionId};
  if(op===19||op===21){
    const text=op===19?input.term:k!.text;
    check(text&&input.match);
    if(op===19)check(!v.keywords.some(x=>x.groupId!==adGroupId&&norm(x.text)===norm(text)),'La palabra ya existe en otro grupo de esta campaña.');
    check(!v.keywords.some(x=>x.groupId===adGroupId&&norm(x.text)===norm(text)&&x.match===input.match),'Esa palabra y concordancia ya existen en el grupo.');
    return finish(searchDraft(op,{...kw,terms:[text],matchType:input.match,currentMatchType:k?.match,positives,negatives:v.negatives}),
      'Crear palabra habilitada «'+norm(text)+'» · '+(input.match==='EXACT'?'exacta':'de frase')+(op===21?' y pausar la anterior '+criterionId:''));
  }
  if(op===20)check(v.keywords.some(x=>x.groupId===adGroupId&&x.status==='ENABLED'&&x.id!==criterionId),'Debe quedar otra palabra habilitada en el grupo.');
  if(op===20)return finish(searchDraft(op,kw),'Pausar «'+k!.text+'» · '+criterionId);
  check([40,41,45].includes(op));
  if(op===45)check(group.bid>0&&input.bid&&Math.abs(input.bid/group.bid-1)<=0.200000001,'El CPC debe quedar a un máximo del 20 % del CPC del grupo.');
  const currentBid=op===45?k!.bid:group.bid;
  return finish(searchDraft(op,{...kw,currentBid,newBid:input.bid}), (op===45?'«'+k!.text+'» · '+criterionId:'Grupo')+' · CPC '+currentBid+' → '+input.bid+' '+v.currency);
}
