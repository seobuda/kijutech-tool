import type { Day,Slot } from '@/lib/ads/execution/target-draft';
import type { Match } from '@/lib/ads/execution/search-draft';

export const PPC_IDS = [1,2,3,6,7,8,9,10,11,13,14,15,19,20,21,24,25,26,27,28,29,30,40,41,45,47,57] as const;
export type PpcInput = {
  op:number; campaignId:string; groupId?:string; criterionId?:string; adId?:string;
  day?:Day; from?:number; to?:number; pct?:number; geoId?:string;
  term?:string; match?:'EXACT'|'PHRASE'; placement?:string; appCategoryId?:string;
  bid?:number; url?:string; reviewed?:boolean; reason:string;
};
export type PpcInventory = {
  customerId?:string;
  exclusions?:{id:string;kind:string;value:string;match?:string}[];
  campaigns:{id:string;name:string;status:'ENABLED'|'PAUSED';manualCpc:boolean;presence:boolean;partners:boolean;display:boolean}[];
  groups:{id:string;name:string;bid:number;status:string}[];
  keywords:{id:string;groupId:string;text:string;match:Match;bid:number;status:string}[];
  negatives:string[];
  ads:{id:string;groupId:string;status:string;url:string;headlines:string[];descriptions:string[]}[];
  locations:{id:string;geoId:string;name:string;negative:boolean;modifier:number}[];
  devices:{id:string;device:string;modifier:number}[];
  schedule:(Slot & {criterionId:string})[];
  placements:string[]; appCategories:string[];
  currency:string; timeZone:string;
};
