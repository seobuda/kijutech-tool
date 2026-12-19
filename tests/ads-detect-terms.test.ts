import { expect,it } from 'vitest';
import { brandReview,termReviews } from '@/lib/ads/detect-terms';
const none={period:'30 días',exact:0,phrase:0,approved:0,own:0};
it('no genera oportunidades solo por existir un lote',()=>{
  expect(termReviews('a',none)).toEqual([]);
});
it('mantiene separadas aprobación, revisión y reversión',()=>{
  const rows=termReviews('a',{...none,exact:3,phrase:1,approved:2,own:1});
  expect(rows.map(r=>r.ops)).toEqual([[13,14],[16],[17]]);
  expect(rows.every(r=>r.href==='/dashboard/ads/cuentas/a/terminos?vista=lote')).toBe(true);
  expect(termReviews('a',{...none,phrase:1})[0].ops).toEqual([14]);
});
it('no atribuye búsquedas sin marca, sin coste o por una coincidencia parcial',()=>{
  const term={term:'academia ejemplo clases',clicks:10,cost:8};
  const check=(terms:typeof term[])=>brandReview('a',['Academia Ejemplo'],terms,'30 días');
  expect(check([{...term,clicks:9}])).toEqual([]);
  expect(check([{...term,cost:0},{...term,term:'academia ejemplos'}])).toEqual([]);
  expect(brandReview('a',[],[term],'30 días')).toEqual([]);
  const rows=check([term]);
  expect(rows[0].ops).toEqual([31]);
  expect(JSON.stringify(rows)).not.toContain(term.term);
});
