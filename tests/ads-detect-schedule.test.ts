import {it,expect} from 'vitest';
import {bidHours,attention} from '@/lib/ads/detect-schedule';
it('contrasta la hora con el total maduro de la misma campaña',()=>{
  const h=[{hour:9,clicks:50,spend:50,conversions:5},{hour:10,clicks:50,spend:50,conversions:25}];
  expect(bidHours(h,100,100,30,true,true)).toHaveLength(2);
  for(const [a,b,c,d,e] of [[99,100,30,true,true],[100,100,30,false,true],[100,100,30,true,false],[100,100,31,true,true]] as const)
    expect(bidHours(h,a,b,c,d,e)).toEqual([]);
});
it('no infiere un horario comercial a partir de una llamada',()=>{
  expect(attention([{label:'Tarde',n:10,missed:1}])).toBe('');
  expect(attention([{label:'Tarde',n:10,missed:3}])).toContain('Tarde');
});
