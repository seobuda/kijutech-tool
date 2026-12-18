import {expect,it} from 'vitest';
import {historicalReplay} from '@/lib/ads/execution/historical-replay';
const rows=Array.from({length:14},(_,i)=>({campaign:{id:'10'},
  segments:{date:'2026-01-'+String(i+1).padStart(2,'0'),device:'MOBILE',adNetworkType:'SEARCH'},
  metrics:{clicks:'2',conversions:1,impressions:'3',costMicros:i<7?'1000000':'900000'}}));
const run=(input:unknown)=>historicalReplay(input,['10','20'],'2026-01-01','2026-03-31');
it('divide por días sin mezclar dispositivos y reconoce el umbral exacto del 10 %',()=>{
  expect(run([...rows].reverse())).toMatchObject([
    {id:'10',cutoff:'2026-01-07',missingDays:76,before:{days:7},after:{days:7},comparison:'baja'},
    {id:'20',cutoff:null,missingDays:90,comparison:'insuficiente'}]);
  const other={...rows[6],segments:{...rows[6].segments,device:'DESKTOP'}};
  expect(run([...rows,other])?.[0]).toMatchObject({before:{days:7,clicks:16},after:{clicks:14}});
});
it('se abstiene con pocos días o sin conversiones y rechaza duplicados',()=>{
  expect(run(rows.slice(1))?.[0].comparison).toBe('insuficiente');
  expect(run(rows.map(r=>({...r,metrics:{...r.metrics,conversions:0}})))?.[0].comparison).toBe('insuficiente');
  expect(run([...rows,rows[0]])).toBeNull();
});
