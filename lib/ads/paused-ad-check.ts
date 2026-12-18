import { isDeepStrictEqual } from 'node:util';
import { adDraft } from '@/lib/ads/execution/ad-draft';

// Configuración efímera del operador local. Nunca se acepta el destino desde el navegador.
export function adCheckScope(customer:string) {
  try {
    const s = JSON.parse(process.env.ADS_PAUSED_AD_CHECK ?? '') as {
      customer:string;campaign:string;group:string;source:string;pause:string;currentUrl:string;finalUrl:string;
      reviewed:boolean;enabled:string[];headlines:string[];descriptions:string[];expires:number;
    };
    if(process.env.BASE_URL!=='http://127.0.0.1:3217'||!process.env.ADS_TRIAL_TENANT||
      customer!==process.env.ADS_ANALYSIS_CUSTOMER||customer===process.env.ADS_TRIAL_CUSTOMER||
      !/^\d{10}$/.test(customer)||s.customer!==customer||!Number.isSafeInteger(s.expires)||
      s.expires<=Date.now()||s.expires>Date.now()+8*3600000||
      ![s.campaign,s.group,s.source,s.pause].every(x=>typeof x==='string'&&/^[1-9]\d{0,18}$/.test(x))||
      s.reviewed!==true||!Array.isArray(s.enabled)||s.source===s.pause||new URL(s.currentUrl).origin!==new URL(s.finalUrl).origin||
      new URL(s.currentUrl).protocol!=='https:')return null;
    return s;
  } catch {return null;}
}
type Scope=NonNullable<ReturnType<typeof adCheckScope>>;
type Row={campaign?:{id?:string;status?:string};adGroup?:{id?:string};adGroupAd?:{status?:string;ad?:{id?:string;finalUrls?:string[];type?:string}}};
export function adInventory(s:Scope,rows:Row[]) {
  const ids=rows.map(x=>x.adGroupAd?.ad?.id);
  if(new Set(ids).size<3||new Set(ids).size!==ids.length||!ids.includes(s.pause)||
    !rows.some(x=>x.adGroupAd?.ad?.id===s.source&&isDeepStrictEqual(x.adGroupAd.ad.finalUrls,[s.currentUrl]))||
    rows.some(x=>x.campaign?.id!==s.campaign||x.campaign.status!=='PAUSED'||x.adGroup?.id!==s.group||
      x.adGroupAd?.status!=='ENABLED'||x.adGroupAd.ad?.type!=='RESPONSIVE_SEARCH_AD'||
      !/^[1-9]\d{0,18}$/.test(x.adGroupAd.ad.id??''))) throw new Error('Revisa la campaña pausada y los anuncios habilitados.');
  if(!isDeepStrictEqual(ids.sort(),s.enabled))throw new Error('Cambió el inventario de anuncios.');
  return ids as string[];
}
export function adChecks(s:Scope,enabledAdIds:string[]) {
  const input={...s,customerId:s.customer,campaignId:s.campaign,adGroupId:s.group,adId:s.pause,
    enabledAdIds,allowedHosts:[new URL(s.currentUrl).hostname],humanReviewed:s.reviewed};
  return [...adDraft(47,input),...adDraft(57,input)];
}
export function exactAdChecks(customer:string,ops:unknown) {
  const s=adCheckScope(customer);
  if(!s)return false;
  try {
    // Solo se compara el cuerpo. El inventario real se comprueba al preparar y al confirmar.
    const expected=adChecks(s,s.enabled);
    return isDeepStrictEqual(ops,expected);
  } catch{return false;}
}
