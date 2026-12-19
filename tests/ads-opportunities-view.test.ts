import { expect, it } from 'vitest';
import { opportunities, spendWithoutConversions } from '@/lib/ads/ppc-opportunities';
import type { PlanItemView } from '@/lib/ads/plan-views';

const item = {kind:'propuesta',status:'mal', operations:[{id:1, practiceHref:'/practice'}]} as PlanItemView;
it('resalta propuestas preparables y mantiene visibles los motivos de bloqueo',()=>{
  const results=opportunities([{...item,changedSincePlan:true},item,{...item,blockedUntil:'2027-01-30'},
    {...item,operations:[]},{...item,measurementIssue:true},{...item,status:'bien'},{...item,kind:'nota'},
    {...item,response:'ok'},{...item,appliedAt:'2026-01-01'}],'ok');
  expect(results.map(x=>x.reason)).toEqual([null,expect.stringContaining('posteriores'),
    expect.stringContaining('espera'),expect.stringContaining('manual'),expect.stringContaining('medición')]);
  for(const state of ['broken','unknown'] as const) expect(opportunities([item],state)[0].reason).toContain('medición');
});
it('mantiene el orden original y distingue cero conversiones de ausencia de datos',()=>{
  const rows=[{cost:1,conversions:0},{cost:8,conversions:null},{cost:3,conversions:0},{cost:0,conversions:0},{cost:7,conversions:0.1}];
  expect(spendWithoutConversions(rows)).toEqual([rows[2],rows[0]]);
  expect(rows[0].cost).toBe(1);
});
