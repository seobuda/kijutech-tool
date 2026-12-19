import { describe, expect, it } from 'vitest';
import { perfCandidates, type PerfEvidence } from '@/lib/ads/detect-perf';

const weeks=(o:Partial<PerfEvidence>={}):PerfEvidence[]=>[0,1,2,3].map(week=>({
  campaign:'1',name:'A',strategy:'MANUAL_CPC',tcpa:null,lost:.3,rank:.3,level:'campanas',
  grp:'',entity:'',label:'X',match:null,week,days:7,cost:100,conv:10,clicks:100,impr:1000,...o
}));
const ids=(rows:PerfEvidence[])=>perfCandidates(rows,'a','2026-01-01','2026-01-28',20,'EUR').flatMap(d=>d.ops);
const g=weeks({level:'grupos',grp:'a'});
const ad=(entity:string,o:Partial<PerfEvidence>={})=>weeks({level:'anuncios',grp:'a',entity,...o});
describe('Oportunidades de rendimiento',()=>{
  it('exige semanas maduras y suficiente volumen',()=>{
    expect(ids(weeks())).toEqual([33,38]);
    expect(ids(weeks({days:3}))).toEqual([]);
    expect(ids(weeks({cost:400}))).toEqual([34]);
    expect(ids(weeks({lost:null}))).toEqual([]);
  });
  it('separa estrategias y campañas',()=>{
    const desktop=weeks({level:'dispositivos',entity:'DESKTOP',cost:30,conv:5});
    expect(ids([...weeks(),...desktop])).toContain(25);
    expect(ids([...weeks({strategy:'TARGET_CPA'}),...desktop])).not.toContain(25);
    expect(ids([...weeks({campaign:'2'}),...desktop])).not.toContain(25);
    expect(ids(weeks({strategy:'TARGET_CPA',tcpa:20}))).toContain(43);
    expect(ids(weeks({strategy:'TARGET_CPA',tcpa:7}).map(r=>r.week<2?r:{...r,cost:90,conv:6}))).toContain(42);
    expect(ids([...weeks(),...g.map(r=>r.week<2?r:{...r,cost:400})])).toContain(41);
  });
  it('compara palabras contra el resto del grupo y duplicados entre grupos',()=>{
    const kw=weeks({level:'palabras',grp:'a',entity:'1',match:'BROAD',cost:60,conv:2,clicks:30});
    expect(ids([...weeks(),...g,...kw])).toEqual([33,38,21,45]);
    expect(ids([...weeks(),...g,...kw,...[...g,...kw].map(r=>({...r,grp:'b'}))])).toContain(22);
    expect(ids([...weeks(),...kw])).toEqual([33,38]);
  });
  it('distingue un único anuncio de uno rezagado con alternativas',()=>{
    expect(ids([...weeks(),...g,...ad('1')])).toContain(53);
    const panel=[...weeks(),...g,...ad('1',{clicks:20,conv:0}),...ad('2')];
    expect(ids(panel)).not.toContain(47);
    expect(ids([...panel,...ad('3')])).toContain(47);
  });
});
