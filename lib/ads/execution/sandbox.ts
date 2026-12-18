// Escenarios cerrados: ninguna entrada del navegador puede aportar credenciales, cuentas o recursos.
import { guidedDraft } from '@/lib/ads/execution/guided-draft';
import cases from '@/lib/ads/execution/cases.json';
import { targeting, type Slot } from '@/lib/ads/execution/target-draft';
import { DAYS_OF_WEEK } from '@/lib/ads/execution/contract';
import { adDraft } from '@/lib/ads/execution/ad-draft';
import { searchDraft } from '@/lib/ads/execution/search-draft';
import { cpaDraft, budgetDraft } from '@/lib/ads/execution/money-draft';
import { buildOp } from '@/lib/ads/execution/operations';
import { offlinePreview } from '@/lib/ads/stages/offline-preview';
import { fixture } from '@/lib/ads/execution/fixture';
import { diagnose } from '@/lib/ads/execution/detection';
import { inspect } from '@/lib/ads/execution/inspection';
import { rankSavings } from '@/lib/ads/execution/outcomes';

const customerId = '0000000000', campaignId = '1';
const base = {customerId,campaignId,adGroupId:'2',criterionId:'3',manualCpc:true};
const weekdays = DAYS_OF_WEEK.slice(0,5);
const amounts = [[50,60],[80,64],[40,48],[100,80],[60,66],[100,120],[90,72]];
const guided: Record<number,string> = {
  4:'Revisar el horario del recurso y todas las campañas que lo comparten.',
  23:'Separar marca con un presupuesto acordado y comprobar las exclusiones cruzadas.',
  31:'Confirmar la lista de marcas y las restricciones de la campaña Performance Max.',
  32:'Revisar cada suscripción de la cuenta y conservar las autorizadas.',
  44:'Aprobar la estrategia y revisar el periodo de aprendizaje con el responsable.',
  58:'Diseñar un experimento con tráfico repartido y una sola diferencia entre páginas.',
  59:'Localizar la duplicación en las etiquetas antes de modificar el recuento.',
  65:'Revisar los objetivos de la campaña y las señales del CRM con dirección.'
};

function offline(id:number) {
  const scope = {tenant:'demo',client:'demo',customer:customerId,locationId:'demo',pipelineId:'pipeline',form:'form'};
  const stageId = 'step-'+id;
  const lead = {...scope,submissionId:'demo',opportunityId:'demo',gclid:'simulado',consent:true,
    value:100,currency:'EUR',source:'OTHER' as const};
  const event = {locationId:scope.locationId,pipelineId:scope.pipelineId,stageId,opportunityId:lead.opportunityId,
    submissionId:lead.submissionId,contactId:null,status:'open',eventId:null,occurredAt:'2026-03-01T10:00:00Z',timeSource:'exact' as const};
  return offlinePreview([{...scope,stageId,action:String(id),sale:id===63}],[event],lead,new Date('2026-03-02'));
}

export function demoDraft(id:number) {
  if (guided[id]) return { manual:guided[id], operations:guidedDraft(id,{
    ...base,authorized:true,reliableMeasurement:true,assetId:'4',sharedSetId:'5',conversionActionId:'6',
    startHour:9,endHour:19,approvedDailyBudget:10,budgetApproved:true,
    euPoliticalAds:'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',recommendationTypes:['KEYWORD'],
    volumeConfirmed:true,reliableConversions30d:40,targetCpa:35,conversionCategory:'SUBMIT_LEAD_FORM',
    duplicateEvidence:true,valuesApproved:true
  }) };
  const draft = () => {
    if (id<=11 || (id>=24 && id<=28)) {
      const days = id===2 || id===5 ? weekdays : id===3 ? DAYS_OF_WEEK.slice(0,6) : DAYS_OF_WEEK;
      const desiredSchedule:Slot[] = days.flatMap((day):Slot[] => {
        if(id===2) return [{day,start:7,end:14},{day,start:17,end:24}];
        if(id===6) return [{day,start:0,end:20},{day,start:20,end:24,bidModifier:0.8}];
        return [{day,start:id===5?9:7,end:id===5?19:24}];
      });
      const previousSchedule = (id===2 ? weekdays : id===3 ? DAYS_OF_WEEK : []).map((day,i)=>({day,start:7,end:24,criterionId:String(i+1)}));
      return targeting(id,{...base,previousSchedule,desiredSchedule,geoTargetId:'5',bidModifier:id===24?0.8:1.15,
        device:id===24?'MOBILE':id===25?'DESKTOP':'TABLET'});
    }
    if(id<=22 || [29,30,40,41,45].includes(id)){
      const terms:Record<number,string[]> = {12:['pueblo prueba','comarca ficticia'],13:['fontanero gratis demo'],14:['curso'],
        15:['reparación demo barata'],16:['empleo','gratis','cursos','prácticas','manual','tutorial','bricolaje','trabajo'],
        19:['arreglo caldera demo'],21:['caldera demo']};
      const batch = Array.from({length:8},(_,i)=>String(i+1));
      return searchDraft(id,{...base,terms:terms[id],keepCriterionId:'4',listId:'6',ownListIds:id===18?[]:['6'],
        criterionIds:id===17?batch:['3'],batchCriterionIds:batch,humanApproved:true,matchType:'PHRASE',currentMatchType:'BROAD',
        positives:['reparar caldera'],negatives:[],placement:'juegos-demo.example',appCategoryId:'60008',
        currentBid:id===41?1.5:1,newBid:id===45?1.1:1.2});
    }
    if (id>=33 && id<=39) {
      const [before,after]=amounts[id-33];
      const rows=[{id:'4',before,after,shared:false}];
      if(id===35) rows.push({id:'5',before:60,after:52,shared:false});
      return budgetDraft(id,customerId,rows,{agreed:true,cap:4000,spent:1000,otherDaily:0,remainingDays:15});
    }
    if(id===42 || id===43) return cpaDraft(id,customerId,campaignId,'MAXIMIZE_CONVERSIONS',id===42?30:40,id===42?36:32,40,false);
    if(id>=46 && id<=53 || id===57) return adDraft(id,{...base,humanReviewed:true,adId:'3',enabledAdIds:['1','2','3'],
      headlines:['Técnico Demo en 2 Horas','Consulta disponibilidad','Reparaciones en Villademo'],
      descriptions:['Revisión gratuita y garantía de 1 año en Villademo','Solicita tu presupuesto sin compromiso'],
      currentHeadlines:['Servicios Demo de Calidad'],currentDescriptions:['Somos los mejores en Demo'],
      currentUrl:'https://demo.example/old',finalUrl:'https://demo.example/servicios',allowedHosts:['demo.example'],
      linkText:'Tarifas',calloutText:'Sin permanencia',fieldType:'PROMOTION',assetId:'7',assetEndDate:'2026-02-01',today:'2026-03-01'});
    if(id>=54 && id<=56) return [{campaignOperation:{update:{resourceName:'customers/0000000000/campaigns/1',status:id===55?'ENABLED':'PAUSED'},updateMask:'status'}}];
    if(id===60) return [buildOp.conversionPrimary(customerId,'8',true).operation,buildOp.conversionPrimary(customerId,'7',false).operation];
    if(id===61) return [buildOp.dataExclusion(customerId,[campaignId],'2026-03-03 00:00:00','2026-03-06 00:00:00').operation];
    if(id>=62 && id<=64) return offline(id);
    throw Error('Sin borrador');
  };
  return {manual:null,operations:draft()};
}

export function trainingCases(){
  return cases.map(row=>{
    const {segment,evidence}=fixture(row.id);
    const hits=segment?diagnose(segment):inspect(evidence!);
    const {manual,operations}=demoDraft(row.id);
    const role=row.id>=59?'Dirección':[12,13,14,15,16,17,54,55].includes(row.id)?'Piloto':
      [1,2,3,5,7,8,9,24,25,26,27,28,34,35,36,39].includes(row.id)?'Piloto con límites':'Responsable';
    const saving=segment?.conversions===0 && segment.days && segment.spend && [1,3,8,9,13,15,20,26,27,28,29,30].includes(row.id)
      ?rankSavings(segment.spend,segment.days,1):null;
    return {...row,role,manual,count:operations.length,detected:hits.includes(row.id),saving};
  }).sort((a,b)=>Number([54,56].includes(b.id))-Number([54,56].includes(a.id)) || (b.saving??0)-(a.saving??0) || a.id-b.id);
}
export type TrainingCase=ReturnType<typeof trainingCases>[number];
