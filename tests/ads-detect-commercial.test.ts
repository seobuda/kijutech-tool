import { expect,it,vi } from 'vitest';
vi.mock('@/lib/db/drizzle',()=>({db:{}}));
import { commercialReviews } from '@/lib/ads/detect-commercial';

type Input=Parameters<typeof commercialReviews>[2];
const empty:Input={pauses:[],broken:0,failed:0,weak:0,pages:[],funnel:null};
const funnel={qualified:0,sales:0,mapping:false,rates:[],forms:12,crm:10};
const page={url:'https://example.invalid/a?utm=private',clicks:100,cost:10,conversions:0};
const other={...page,url:'https://example.invalid/b',conversions:10};
const ops=(d:Partial<Input>)=>commercialReviews('a','c',{...empty,...d}).flatMap(x=>x.ops);

it('sin señales no genera oportunidades',()=>{
  expect(ops({})).toEqual([]);
  expect(ops({pauses:[{kind:'caducada',campaign:'12'}],pages:[page],funnel})).toEqual([]);
});
it('las incidencias de web son revisiones y nunca cambios',()=>{
  const rows=commercialReviews('a',null,{...empty,pauses:[{kind:'pausar',campaign:'12'},{kind:'reanudar',campaign:'34'}],
    broken:1,failed:1,pages:[page,other],weak:1});
  expect(rows.flatMap(r=>r.ops)).toEqual([54,55,56,57,58,60]);
  expect(rows.every(r=>r.href.startsWith('/dashboard/ads/cuentas/a'))).toBe(true);
  expect(JSON.stringify(rows)).not.toContain('private');
});
it('contrasta páginas de un mismo dominio, excluye rutas repetidas, muestras débiles y bases pequeñas',()=>{
  for(const candidate of [{...other,url:'https://example.invalid/a/'},{...other,clicks:49},{...other,conversions:9},
    {...other,url:'https://other.invalid/b'},{...other,url:'not-url'}]){
    expect(ops({pages:[page,candidate]})).toEqual([]);
  }
  expect(ops({pages:[{...page,conversions:5},other]})).toEqual([]);
});
it('solo sugiere revisar divergencias con base suficiente, sin asegurar duplicados',()=>{
  expect(ops({funnel:{...funnel,crm:9,forms:99,rates:[0.5,0.6]}})).toEqual([]);
  expect(ops({funnel:{...funnel,forms:13,rates:[0.5,0.75]}})).toEqual([59,65]);
});
it('exige cliente vinculado y mantiene separadas cualificación, venta y mapeo',()=>{
  const d={...empty,funnel:{...funnel,qualified:1,sales:2}};
  expect(commercialReviews('a',null,d)).toEqual([]);
  expect(ops(d)).toEqual([62,63]);
  expect(ops({funnel:{...funnel,mapping:true}})).toEqual([64]);
});
