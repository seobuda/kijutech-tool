import type {PpcInput,PpcInventory} from '@/lib/ads/ppc-types';
import {assetPlan} from '@/lib/ads/ppc-assets';
import {moneyPlan} from '@/lib/ads/ppc-money';
import {textPlan} from '@/lib/ads/ppc-text';
import {signalPlan} from '@/lib/ads/ppc-signal';
import {campaignNegative,searchDraft} from '@/lib/ads/execution/search-draft';
import {targeting,type Day} from '@/lib/ads/execution/target-draft';

function check(value:unknown,msg:string):asserts value{if(!value)throw new Error(msg)}
const norm=(s:string)=>s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');
export function morePlan(customerId:string,x:PpcInput,v:PpcInventory,protectedCampaign:(c:{name:string;id:string})=>boolean):{operations:Record<string,unknown>[];description:string}{
 const {op,campaignId,from,to,amount}=x,c=v.campaigns[0],root='customers/'+customerId,campaign=root+'/campaigns/'+campaignId;
 const base={customerId,campaignId,manualCpc:c.manualCpc};
 check(x.reviewed&&x.evidence&&v.today,'Documenta las comprobaciones y confirma la revisión.');
 if([4,50,51,52].includes(op))return assetPlan(customerId,x,v);
 if([46,48,49,53,58].includes(op)){
   const variant=textPlan(customerId,x,v);
   if(op!==53&&op!==58)return variant;
   const name='Brain '+(op===53?'anuncio':'página')+' '+campaignId+' '+x.adId+' '+v.today;
   check(v.experiment===false&&v.arms&&v.experiments&&!v.experiments.some(e=>e.name===name),'Comprueba primero los experimentos en curso.');
   const experiment=root+'/experiments/-1';
   return {operations:[...variant.operations,
     {experimentOperation:{create:{resourceName:experiment,name,suffix:' [Brain '+x.adId+']',type:'SEARCH_CUSTOM',status:'SETUP',syncEnabled:false}}},
     {experimentArmOperation:{create:{experiment,name:'Control',control:true,trafficSplit:'50',campaigns:[campaign]}}},
     {experimentArmOperation:{create:{experiment,name:'Variante',control:false,trafficSplit:'50'}}}],
     description:variant.description+' Preparar «'+name+'» con reparto 50/50 sin programar. Antes de iniciar en Google Ads, asigna la variante solo al tratamiento y conserva el original en el control.'};

 }
 if([32,59,60,61,65].includes(op))return signalPlan(customerId,x,v);
 if(op===5){
   check(from!=null&&to!=null&&from<to,'Revisa el horario de atención.');
   const desiredSchedule=(['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY'] as Day[]).map(day=>({day,start:from,end:to}));
   return {operations:targeting(5,{...base,previousSchedule:v.schedule,desiredSchedule}),description:'Sustituir todo el horario por lunes a viernes de '+from+' a '+to+' h · '+v.timeZone};
 }
 if(op===12||op===16){
   const terms=x.terms,positives=v.keywords.filter(k=>k.status==='ENABLED').map(k=>k.text);
   check(terms&&new Set(terms.map(norm)).size===terms.length,'Revisa el lote y quita las repeticiones.');
   for(const t of terms){
     check(!positives.some(p=>norm(p)===norm(t)||(op===12&&(' '+norm(p)+' ').includes(' '+norm(t)+' '))),'Hay conflicto con una palabra activa.');
     if(op===12)check(!v.locations.some(l=>!l.negative&&norm(l.name).includes(norm(t))),'Zona incluida en la segmentación.');
   }
   return {operations:terms.flatMap(t=>campaignNegative(op===12?14:13,{...base,positives,negatives:v.negatives,terms:[t]})),description:'Añadir negativas '+(op===12?'de frase':'exactas')+' · '+terms.join(' · ')};
 }
 if(op===18){
   const a=v.exclusions?.find(e=>e.id===x.criterionId&&e.kind==='KEYWORD');
   check(a,'Selecciona una negativa existente.');
   return {operations:[{campaignCriterionOperation:{remove:root+'/campaignCriteria/'+campaignId+'~'+a.id}}],description:'Retirar la negativa '+a.value+' · '+a.match};
 }
 if(op===22){
   const a=v.keywords.find(k=>k.id===x.criterionId&&k.groupId===x.groupId),b=v.keywords.find(k=>k.groupId+'~'+k.id===x.target);
   check(a&&b&&a!==b&&a.status==='ENABLED'&&b.status==='ENABLED'&&v.groups.some(g=>g.id===b.groupId&&g.status==='ENABLED')&&norm(a.text)===norm(b.text)&&a.match===b.match&&a.urls?.length&&JSON.stringify(a.urls)===JSON.stringify(b.urls),'Se necesitan dos palabras activas idénticas con la misma URL explícita y concordancia.');
   return {operations:searchDraft(20,{...base,adGroupId:a.groupId,criterionId:a.id}),description:'Pausar «'+a.text+'» en '+v.groups.find(g=>g.id===a.groupId)?.name+' ('+a.id+'). Conservar en '+v.groups.find(g=>g.id===b.groupId)?.name+' ('+b.id+').'};
 }
 if(op===23){
   const name='Marca · '+c.name+' · '+campaignId,budget=root+'/campaignBudgets/-1';
   check(v.money&&!v.money.all.some(y=>y.name===name)&&amount&&amount<=1000&&Math.round(amount*100)/100===amount&&x.target==='DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING','Revisa el presupuesto, la declaración y si ya existe la campaña.');
   const words=x.terms?.map(w=>w.trim().toLowerCase().replace(/\s+/g,' ')),group=root+'/adGroups/-3';
   check(words&&words.length&&new Set(words).size===words.length&&words.every(w=>/^[\p{L}\p{N}]+( [\p{L}\p{N}]+){0,9}$/u.test(w)),'Revisa las palabras de marca.');
   check(x.bid&&x.bid<=amount&&Math.round(x.bid*100)/100===x.bid,'Indica un CPC autorizado que no supere el presupuesto diario.');
   return {operations:[{campaignBudgetOperation:{create:{resourceName:budget,name,amountMicros:String(Math.round(amount*1e6)),deliveryMethod:'STANDARD',explicitlyShared:false}}},
    {campaignOperation:{create:{resourceName:root+'/campaigns/-2',name,status:'PAUSED',advertisingChannelType:'SEARCH',campaignBudget:budget,manualCpc:{},containsEuPoliticalAdvertising:x.target,networkSettings:{targetGoogleSearch:true,targetSearchNetwork:false,targetContentNetwork:false}}}},
    {adGroupOperation:{create:{resourceName:group,campaign:root+'/campaigns/-2',name:'Marca',type:'SEARCH_STANDARD',status:'PAUSED',cpcBidMicros:String(Math.round(x.bid*1e6))}}},
    ...words.map(text=>({adGroupCriterionOperation:{create:{adGroup:group,status:'PAUSED',keyword:{text,matchType:'EXACT'}}}}))],
    description:'Crear «'+name+'» pausada · '+amount+' '+v.currency+'/día. Grupo Marca con CPC '+x.bid+' y palabras exactas en pausa · '+words.join(' · ')+'. Sin anuncios ni cambios en la original.'};
 }
 if(op===31){
   const list=v.brands?.find(b=>b.id===x.target&&!b.excluded),search=v.search?.find(y=>y.id===x.second);
   check(v.channel==='PERFORMANCE_MAX'&&list&&search,'Selecciona la lista y confirma la cobertura en Búsqueda.');
   return {operations:[{campaignCriterionOperation:{create:{campaign,negative:true,brandList:{sharedSet:root+'/sharedSets/'+list.id}}}}],description:'Excluir '+list.name+' · cobertura confirmada en '+search.name};
 }
 if(op===56){
   check(c.status==='ENABLED','La campaña ya está pausada.');
   return {operations:[{campaignOperation:{update:{resourceName:campaign,status:'PAUSED'},updateMask:'status'}}],description:'Pausar toda la campaña por fallo documentado. Sin reactivación automática.'};
 }
 const m=v.money,s=m?.all.find(y=>y.id===campaignId);
 check(m&&s&&s.status===c.status,'No se pudo verificar el presupuesto.');
 if(op===35)check(m.all.some(y=>y.id===x.second&&!protectedCampaign(y)),'Segunda campaña protegida o inexistente.');
 if(op===44){
   check(!s.learning&&!s.portfolio&&s.strategy==='MANUAL_CPC'&&m.conversions[campaignId]>=30&&amount&&x.ceiling&&amount<=x.ceiling&&amount>=0.01&&Math.round(amount*100)/100===amount,'Necesitas CPC manual, 30 conversiones en 30 días y CPA dentro del techo autorizado.');
   return {operations:[{campaignOperation:{update:{resourceName:campaign,maximizeConversions:{targetCpaMicros:String(Math.round(amount*1e6))}},updateMask:'maximizeConversions.targetCpaMicros'}}],description:'Pasar de CPC manual a Maximizar conversiones con CPA objetivo '+amount+' '+v.currency};
 }
 return moneyPlan(customerId,op,s,m.all,{...x,spent:m.spent,days:m.days},v.today);
}
