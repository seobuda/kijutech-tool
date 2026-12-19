import type { PerfLevel } from '@/lib/ads/perf-rules';
import type { PerfViewRow } from '@/lib/ads/perf-views';

type Resource = {
  allowed:number[]; campaignId?:string; groupId?:string; keywordId?:string; adId?:string; suggestion?:string;
};

// Accesos de análisis manual. Las filas agregadas no identifican una campaña.
export function rowChange(level:PerfLevel, row:Pick<PerfViewRow,'id'> & Partial<PerfViewRow>):Resource|null {
  if(level==='terminos'){
    if(!row.name || row.excluded || row.protected) return null;
    return {allowed:row.negativeCandidate?[13,14,15]:[19], suggestion:String(row.name)};
  }
  if(level==='dispositivos'){
    const [device] = row.id.split('|');
    const op = device==='MOBILE'?24:device==='DESKTOP'?25:device==='TABLET'?26:0;
    return op?{allowed:[op]}:null;
  }
  const campaignId = level==='campanas'?row.id:String(row.campaignId??'');
  if(!/^\d+$/.test(campaignId)) return null;
  if(level==='campanas'){
    if(row.channel!=='SEARCH') return null;
    return {campaignId,allowed:Number(row.budgetLost)>0?[33,34,35,37]:[34,35,36,37]};
  }
  const [groupId,entity,extra] = row.id.split('|');
  if(!/^\d+$/.test(groupId) || extra!==undefined) return null;
  if(level==='grupos') return entity===''?{campaignId,groupId,allowed:[40,41]}:null;
  if(!/^\d+$/.test(entity)) return null;
  if(level==='palabras') return {campaignId,groupId,keywordId:entity,allowed:[45,20,21,22]};
  if(level==='anuncios') return {campaignId,groupId,adId:entity,allowed:[47,48,49,53,57,58]};
  return null;
}

export function findingChange(f:Pick<import('@/lib/ads/views').FindingView,
  'accountId'|'status'|'simulated'|'fyi'|'uncheckedSince'|'kind'|'campaignNativeId'|'spendingSpike'|'searchTerm'>) {
  if(!f.accountId || f.status!=='abierto' || f.simulated!==false || f.fyi || f.uncheckedSince) return null;
  const campaignId = f.campaignNativeId;
  switch(f.kind){
    case 'campana_parada_desbocada':
      return f.spendingSpike && campaignId ? {campaignId,allowed:[36],label:'Revisar el límite de gasto'} : null;
    case 'ritmo_gasto':
      return {campaignId,allowed:[36,37],label:'Revisar el ritmo de gasto'};
    case 'rechazo_con_gasto':
      return {campaignId,allowed:[46],label:'Revisar el anuncio rechazado'};
    case 'termino_come_gasto':
      return f.searchTerm && campaignId ? {campaignId,suggestion:f.searchTerm,allowed:[15],label:'Revisar el término antes de excluirlo'} : null;
    case 'llamadas':
      return {campaignId,allowed:[4],label:'Comprobar el horario de llamadas'};
    default: return null;
  }
}

const auditOps:Partial<Record<import('@/lib/ads/audit-labels').AuditControl,number[]>> = {
  socios_busqueda:[27], display_en_busqueda:[28], presencia_interes:[7], lugares_fuera_zona:[12],
  autoaplicadas:[32], marca_generico:[23], zona_real:[8,9,10,11], recurso_llamada:[4],
  negativas_bloquean:[18], enlaces_sitio:[50,52]
};
export function auditChange(i:Pick<import('@/lib/ads/audit-views').AuditItemView,
  'control'|'status'|'needsConfirmation'|'response'|'uncheckedReason'>){
  if(i.status!=='mal' || i.response || i.needsConfirmation || i.uncheckedReason || !Object.hasOwn(auditOps,i.control)) return null;
  return auditOps[i.control as keyof typeof auditOps]??null;
}

// Google envía recuentos por tipo, sin el destino concreto del cambio.
export function googleChange(type:string) {
  switch(type) {
    case 'SITELINK_ASSET': case 'SITELINK_EXTENSION': return [50];
    case 'CALLOUT_ASSET': case 'CALLOUT_EXTENSION': return [51];
    case 'RESPONSIVE_SEARCH_AD_IMPROVE_AD_STRENGTH': return [48,49];
    default:return [];
  }
}
