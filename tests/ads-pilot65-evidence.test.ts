import {it,expect} from 'vitest';
import {trialEvidence} from '@/lib/ads/execution/trial-evidence';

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
});
it('rechaza duplicados, filas ajenas y métricas incompletas',()=>{
  expect(read([row,row])).toBeNull();
  expect(read([{...row,campaign:{id:'11'}}])).toBeNull();
  expect(read([{...row,segments:{...row.segments,date:'2026-02-30'}}])).toBeNull();
  for(const metric of [{conversions:null},{conversions:NaN},{clicks:'-1'},{costMicros:'9223372036854775807'}])
    expect(read([{...row,metrics:{...row.metrics,...metric}}])).toBeNull();
});
