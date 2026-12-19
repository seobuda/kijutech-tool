import {it,expect} from 'vitest';
import {collectReviews,mergeReviews} from '@/lib/ads/detect-merge';
const row={id:'batch',source:'Términos',title:'Lote',detail:'Lote',href:'/a',action:'Abrir',priority:1};
it('reemplaza el lote genérico y nunca concede permiso de escritura',()=>{
  const fake={...row,ops:[13],detail:'Exactas',context:{allowed:[13]}};
  expect(mergeReviews([row],[fake,{...fake,ops:[14]}])).toEqual([{...row,ops:[13,14],detail:'Exactas'}]);
  expect(mergeReviews([{...row,context:{campaignId:'1',allowed:[12]}}],[fake])[0].context).toEqual({campaignId:'1',allowed:[12]});
});
it('mantiene resultados si falla una fuente y solo reemplaza los días con evidencia concreta',async()=>{
  const d={...row,id:'days-1',ops:[3]};
  const result=await collectReviews({a:async()=>[d],b:async()=>{throw Error('interno')}});
  expect(result).toEqual({rows:[d],missing:['b']});
  const old={...row,id:'weekdays'};
  expect(mergeReviews([old],result.rows)).toEqual([d]);
  expect(mergeReviews([old],[])).toEqual([old]);
});
