import { expect, it } from 'vitest';
import { manualSources } from '@/lib/ads/opportunity-sources';

type Inputs = Parameters<typeof manualSources>;
const at='2026-03-10T00:00:00Z';
const finding={id:'a',accountId:'x',kind:'termino_come_gasto',campaignNativeId:'18',searchTerm:'ejemplo',
  title:'Revisar término',status:'abierto',simulated:false,severity:'alta',lines:[],lastSeenAt:at};
const account={account:{id:'x',currency:'EUR',simulated:false},findings:[finding],changes:[],simulatedMode:false} as unknown as Inputs[0];
const panel={accountId:'x',now:'2026-03-11T00:00:00Z',recommendations:{state:'ok',at,score:null,
  types:[{type:'SITELINK_ASSET',n:1},{type:'SITELINK_EXTENSION',n:2}]}} as unknown as NonNullable<Inputs[1]>;
const control={id:'q',label:'Socios',title:'Comprobar socios',control:'socios_busqueda',status:'mal',checkedAt:at};
const audit={items:[control,{...control,id:'done',response:'hecho'},{...control,id:'ok',status:'bien'},
  {...control,id:'unknown',needsConfirmation:true}]} as unknown as Inputs[3];

it('combina fuentes, agrupa equivalentes y deja confirmaciones fuera del editor',()=>{
  const rows=manualSources(account,panel,null,audit,null,{});
  expect(rows).toHaveLength(3);
  expect(rows.find(x=>x.id==='finding:a')?.context).toMatchObject({allowed:[15],campaignId:'18',suggestion:'ejemplo'});
  expect(rows.find(x=>x.id==='audit:q')?.context?.allowed).toEqual([27]);
  expect(rows.find(x=>x.id==='audit:unknown')?.context).toBeUndefined();
  expect(rows.some(x=>x.source==='Google Ads'||x.id.startsWith('google:'))).toBe(false);
});
it('mantiene la revisión manual si faltan fechas, hay cambios, simulación o datos antiguos',()=>{
  for (const [d,p] of [[account,{...panel,now:'2026-05-01'}],[account,{...panel,now:'?'}],
    [{...account,simulatedMode:true},panel],[{...account,changes:[{at:'2026-03-10T02:00:00Z'}]},panel]] as unknown as [Inputs[0],Inputs[1]][]) {
    const rows=manualSources(d,p,null,audit,null,{});
    expect(rows.length).toBe(3);
    expect(rows.some(x=>x.context)).toBe(false);
  }
  expect(manualSources(account,null,null,null,null,{})[0].context).toBeUndefined();
});
it('omite hallazgos cerrados, silenciados y de otras cuentas',()=>{
  const d={...account,findings:[{...finding,accountId:'other'},{...finding,status:'cerrado'},{...finding,status:'silenciado'}]} as unknown as Inputs[0];
  expect(manualSources(d,{...panel,accountId:'other'},null,null,null,{})).toEqual([]);
});
it('conserva el periodo para investigar ranking y gasto sin conversiones',()=>{
  const pq={desde:'2026-03-01',hasta:'2026-03-09'};
  const datos={accountId:'x',period:{from:pq.desde,to:pq.hasta},totals:{daysGap:0,m:{cost:50,conversions:2,cpl:25,share:.3,rankLost:.5}}} as unknown as Inputs[2];
  const keywords={state:'ok',from:pq.desde,to:pq.hasta,rows:[{cost:35,clicks:20,conversions:0}]};
  const rows=manualSources(account,{...panel,keywords} as unknown as Inputs[1],datos,null,null,pq);
  for (const key of ['ranking','gasto']) {
    const link=rows.find(x=>x.href.includes('revisar='+key))?.href;
    expect(link).toContain('desde='+pq.desde);
    expect(link).toContain('hasta='+pq.hasta);
  }
});

it('identifica un fallo parcial aunque el resto de señales esté disponible',async()=>{
  const {missingSignals}=await import('@/lib/ads/opportunity-sources');
  expect(missingSignals({calls:{ok:false},leadForms:{ok:true}} as Inputs[4])).toEqual(['llamadas']);
});
