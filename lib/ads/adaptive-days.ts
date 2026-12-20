import {money} from '@/lib/ads/format';
import {addDays,daysBetween,isYmd} from '@/lib/ads/rules';
import type {DayStat} from '@/lib/ads/execution/weekdays';

export type WindowDays={from:string;to:string};
export type DayHit={weekday:number;cost:number;clicks:number;conversions:number;reference:number};
export type DayResult=WindowDays & {issue?:string;hits:DayHit[]};
export function rangeIssue(range:WindowDays,today:string){
  const {from,to}=range;
  if(![from,to].every(v=>isYmd(v)&&addDays(v,0)===v))return 'Comprueba las fechas.';
  const n=daysBetween(from,to)+1;
  if(n<28||n>90)return 'Elige entre 28 y 90 días.';
  if(to>addDays(today,-7))return 'Deja al menos siete días para que se registren las conversiones.';
  return '';
}

// El tamaño de la muestra decide el periodo antes de mirar qué días destacan.
export function analyzeDays(rows:DayStat[],covered:Set<string>,today:string,ok:boolean,cpl?:number,custom?:WindowDays,validFrom?:string):DayResult {
  const to=custom?.to??addDays(today,-7);
  const ranges=custom?[custom]:[28,56,84].map(n=>({from:addDays(to,1-n),to}));
  for(const range of ranges){
    const issue=rangeIssue(range,today);
    if(issue||!ok)return {...range,hits:[],issue:issue||'Comprueba la medición de conversiones.'};
    for(let d=range.from;d<=to;d=addDays(d,1)){
      if(!covered.has(d))return {...range,hits:[],issue:'Faltan datos completos del '+d+'.'};
    }
    const sample=rows.filter(r=>r.day>=range.from&&r.day<=to);
    if(new Set(sample.map(r=>r.day)).size!==sample.length||sample.some(r=>
      !Number.isSafeInteger(r.clicks)||r.clicks<0||![r.cost,r.conversions].every(x=>x!=null&&/^\d+(\.\d+)?$/.test(x)&&Number.isFinite(+x))))
      return {...range,hits:[],issue:'Hay datos incompletos o repetidos.'};
    const totals=sample.reduce((s,r)=>({cost:s.cost+Number(r.cost),conversions:s.conversions+Number(r.conversions)}),{cost:0,conversions:0});
    if(totals.conversions<30||sample.filter(r=>r.clicks>0).length<21)continue;
    const hits:DayHit[]=[];
    for(let weekday=0;weekday<7;weekday++){
      const part=sample.filter(r=>new Date(r.day).getUTCDay()===weekday);
      const clicks=part.reduce((s,r)=>s+r.clicks,0);
      if(clicks<30||part.filter(r=>Number(r.cost)>0).length<3)continue;
      const conversions=part.reduce((s,r)=>s+Number(r.conversions),0),cost=part.reduce((s,r)=>s+Number(r.cost),0);
      if(totals.conversions-conversions<15||totals.cost<=cost)continue;
      const reference=(totals.cost-cost)/(totals.conversions-conversions);
      if(conversions>0?cost/conversions>2*reference:cpl&&cpl>0&&(!validFrom||validFrom<=range.from)&&cost>=2*cpl)hits.push({weekday,cost,clicks,conversions,reference});
    }
    return {...range,hits};
  }
  return {...ranges[ranges.length-1],issue:'Muestra insuficiente. Se necesitan 30 conversiones y 21 días con clics.',hits:[]};
}

export const dayEvidence=(hit:DayHit,unit:string)=>
  ['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'][hit.weekday]+' · '+hit.clicks+' clics · '+
  money(hit.cost,unit)+' de gasto · '+(hit.conversions>0?money(hit.cost/hit.conversions,unit)+' por conversión':'sin conversiones')+
  '. Resto de días · '+money(hit.reference,unit)+' por conversión.';
