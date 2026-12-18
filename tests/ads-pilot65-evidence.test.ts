import {it,expect} from 'vitest';
import {trialEvidence} from '@/lib/ads/execution/trial-evidence';
import {trialSignals} from '@/lib/ads/execution/trial-signals';
import {PQ,parseSegments} from '@/lib/ads/plan-queries';
it('conserva los micros antes de sumar y rechaza ausencias en la conciliación',()=>{
  const item={metrics:{clicks:'2',conversions:0.25,costMicros:'1234567'}};
  expect(parseSegments([item])[0].cost).toBe(1.23);
  expect(parseSegments([item],'micros')[0].cost).toBe(1.234567);
  expect(()=>parseSegments([{metrics:{...item.metrics,conversions:null}}],'micros')).toThrow();
});
it('mantiene la consulta normal separada del histórico de las pausadas',()=>{
  const dates=['2026-01-01','2026-03-31'] as const;
  expect(PQ.segments(...dates).gaql).toContain("campaign.status = 'ENABLED'");
  expect(PQ.segments(...dates,'pausedTrial').gaql).toContain("campaign.status = 'PAUSED'");
});

const row={campaign:{id:'10'},segments:{date:'2026-02-01',device:'MOBILE',adNetworkType:'SEARCH'},
  metrics:{clicks:'2',impressions:'42',costMicros:'1234567',conversions:0.5}};
const read=(rows:unknown)=>trialEvidence(rows,['10','20'],'2026-01-01','2026-03-31');
it('no rellena días sin datos ni mezcla campañas, dispositivos o redes',()=>{
  expect(read([])).toEqual([]);
  const data=read([row,{...row,segments:{...row.segments,device:'DESKTOP'}},
    {...row,segments:{...row.segments,adNetworkType:'SEARCH_PARTNERS',date:'2026-03-31'}}]);
  expect(data).toHaveLength(1);
  expect(data?.[0]).toMatchObject({id:'10',days:2,clicks:6,spend:3.703701,conversions:1.5});
  expect(data?.[0].devices).toHaveLength(2);
  expect(data?.[0].networks).toHaveLength(2);
  expect(data?.[0].networks.map(p=>p.days)).toEqual([1,1]);
  expect(data?.[0].devices.map(p=>p.days)).toEqual([1,2]);
});

it('no atribuye a los socios los días de búsqueda ni presupone medición válida',()=>{
  const settings={id:'10',status:'PAUSED' as const,channelType:'SEARCH',biddingStrategyType:'MANUAL_CPC',
    networks:{searchPartners:true,display:false,googleSearch:true}};
  const audit={campaignId:'10',measurementOk:true,mature:true,cplMax:10};
  const rows=Array.from({length:30},(_,i)=>({...row,
    segments:{...row.segments,date:'2026-01-'+String(i+1).padStart(2,'0'),adNetworkType:'SEARCH_PARTNERS'},
    metrics:{...row.metrics,conversions:0}}));
  const c=read(rows)![0];
  expect(trialSignals(c,settings,audit)?.historicalCandidates).toEqual([27]);
  expect(trialSignals(c,settings)?.historicalCandidates).toEqual([]);
  expect(trialSignals(c,settings,{...audit,campaignId:'20'})?.historicalCandidates).toEqual([]);
  expect(trialSignals(c,{...settings,status:'ENABLED'},audit)).toBeNull();
  expect(trialSignals(c,{...settings,networks:{...settings.networks,searchPartners:false}},audit)?.historicalCandidates).toEqual([]);
  const mixed=read([...rows.slice(1),row])![0];
  expect(mixed.days).toBe(30);
  // La campaña sí cumple el umbral de coste (34), pero la red solo tiene 29 días (27).
  expect(trialSignals(mixed,settings,audit)).toMatchObject({networksUnder30Days:1,historicalCandidates:[34]});
  const noConversions=read([...rows.slice(1),{...row,metrics:{...row.metrics,conversions:0}}])![0];
  expect(trialSignals(noConversions,settings,audit)?.historicalCandidates).toEqual([]);
});
it('rechaza duplicados, filas ajenas y métricas incompletas',()=>{
  expect(read([row,row])).toBeNull();
  expect(read([{...row,campaign:{id:'11'}}])).toBeNull();
  expect(read([{...row,segments:{...row.segments,date:'2026-02-30'}}])).toBeNull();
  for(const metric of [{conversions:null},{conversions:NaN},{clicks:'-1'},{costMicros:'9223372036854775807'}])
    expect(read([{...row,metrics:{...row.metrics,...metric}}])).toBeNull();
});
