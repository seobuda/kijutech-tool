import { describe, expect, it } from 'vitest';
import { demoDraft, trainingCases } from '@/lib/ads/execution/sandbox';
import cases from '@/lib/ads/execution/cases.json';
import { diagnose } from '@/lib/ads/execution/detection';
import { inspect } from '@/lib/ads/execution/inspection';
import { fixture } from '@/lib/ads/execution/fixture';
import { budgetGuard,evaluate } from '@/lib/ads/execution/outcomes';
import { targeting } from '@/lib/ads/execution/target-draft';
import { searchDraft } from '@/lib/ads/execution/search-draft';
import { adDraft } from '@/lib/ads/execution/ad-draft';
import { offlinePreview } from '@/lib/ads/stages/offline-preview';

describe('Piloto en aislamiento',()=>{
  it('cubre cada número una vez',()=>{
    expect(cases.map(c=>c.id)).toEqual(Array.from({length:65},(_,i)=>i+1));
    expect(trainingCases().filter(c=>!c.detected).map(c=>c.id)).toEqual([]);
  });
  it.each(cases)('$id · $title',({id,before,after,guard,check})=>{
    const f=fixture(id);
    expect(f.segment? diagnose(f.segment):inspect(f.evidence!)).toContain(id);
    if(f.segment) expect(diagnose({...f.segment,mature:false})).toEqual([]);
    const d=demoDraft(id);
    expect(d.operations.length).toBeGreaterThan(0);
    if(d.manual) expect(d.operations[0]).toMatchObject({body:{validateOnly:true}});
    expect(before).not.toEqual(after);
    expect(guard && check).toBeTruthy();
    if([62,63,64].includes(id)) expect(d.operations[0]).toMatchObject({validateOnly:true});
  });
  it('respeta horario, presupuesto y aprendizaje',()=>{
    expect(diagnose({...fixture(1).segment!,verifiedForms:1})).toEqual([]);
    expect(budgetGuard([50,50],[55,45],3000,0,0,10)).toBeTruthy();
    expect(budgetGuard([50],[60],2000,0,1900,10)).toBeTruthy();
    expect(budgetGuard([50],[61],4000,0,0,15)).toBeTruthy();
    const s={days:14,leads:20,qualified:10,mature:true,spend:200};
    expect(evaluate(s,{...s,spend:150})).toBe('mejora');
    expect(evaluate(s,{...s,spend:250})).toBe('empeora');
    expect(evaluate(s,{...s,mature:false})).toBe('pendiente');
    expect(evaluate(s,{...s,qualified:0})).toBe('inconcluso');
  });
  it('bloquea pujas automáticas, conflictos y pérdida de cobertura',()=>{
    const x={customerId:'0000000000',campaignId:'1',criterionId:'2',manualCpc:false};
    expect(()=>targeting(24,{...x,device:'MOBILE',bidModifier:0.8})).toThrow();
    expect(()=>targeting(1,{...x,desiredSchedule:[{day:'MONDAY',start:6,end:24}]})).toThrow();
    expect(JSON.stringify(demoDraft(27))).toContain('targetSearchNetwork');
    expect(()=>searchDraft(14,{...x,terms:['curso'],listId:'2',ownListIds:['2'],positives:['curso técnico']})).toThrow();
    expect(()=>adDraft(47,{...x,humanReviewed:true,adGroupId:'2',adId:'3',enabledAdIds:['3']})).toThrow();
    expect(inspect({siteDownChecks:2,siteDownMinutes:11,lowHeadlines:1})).toEqual([54]);
  });
  it('aísla subcuenta, formulario, etapa y consentimiento y deduplica reentradas',()=>{
    const scope={tenant:'A',client:'B',customer:'0000000000',locationId:'a',pipelineId:'b',form:'c'};
    const route={...scope,stageId:'d',action:'1',sale:false};
    const lead={...scope,opportunityId:'e',submissionId:'f',gclid:'simulado',consent:true,source:'OTHER' as const};
    const event={...lead,stageId:'d',contactId:null,status:'open',eventId:null,occurredAt:'2026-03-01T10:00:00Z',timeSource:'exact' as const};
    const now=new Date('2026-03-02');
    expect(offlinePreview([route],[event,event],lead,now)).toHaveLength(1);
    expect(offlinePreview([route],[event],{...lead,form:'otra'},now)).toHaveLength(0);
    expect(offlinePreview([route],[{...event,locationId:'otra'}],lead,now)).toHaveLength(0);
    expect(()=>offlinePreview([route],[event],{...lead,consent:false},now)).toThrow();
    expect(()=>offlinePreview([{...route,sale:true}],[event],lead,now)).toThrow();
  });
});
import { advance, start, summarize } from '@/lib/ads/execution/training';
import { checklist } from '@/lib/ads/execution/checklist';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Pilot65 } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/pilot65';

describe('Flujo aislado de formación',()=>{
  const rows=trainingCases();
  it('muestra seis casos por página y mantiene fuera los identificadores',()=>{
    const html=renderToStaticMarkup(createElement(Pilot65,{rows}));
    expect(html.match(/aria-pressed=/g)).toHaveLength(6);
    expect(html).not.toContain('0000000000');
    expect(html).toContain('Simulación · Datos ficticios');
  });
  it.each(rows)('ciclo de $id',c=>{
    const first=start(c);
    if(c.manual){
      expect(checklist(c.id).length).toBeGreaterThan(1);
      expect(()=>advance(c,first,{type:'preparar'})).toThrow();
    }
    const plan=advance(c,first,{type:c.manual?'guiar':'preparar'});
    const send={type:'confirmar' as const,role:c.role,readback:c.after};
    expect(()=>advance(c,{...plan,snapshot:{value:c.before}},send)).toThrow();
    expect(()=>advance(c,plan,{...send,role:'sin permiso'})).toThrow();
    expect(()=>advance(c,{...plan,value:'cambio externo'},send)).toThrow();
    const wrong=advance(c,plan,{...send,readback:'distinto'});
    expect(wrong.phase).toBe('incidencia');
    expect(()=>advance(c,wrong,{type:'verificar'})).toThrow();
    const sent=advance(c,plan,send);
    expect(()=>advance(c,sent,send)).toThrow();
    if(c.id<59&&!c.manual) expect(advance(c,sent,{type:'revertir'}).value).toBe(c.before);
    else expect(()=>advance(c,sent,{type:'revertir'})).toThrow();
    let run=advance(c,sent,{type:'verificar'});
    for(const day of [1,7,14,30]){
      const before={days:day,leads:20,qualified:10,mature:true,spend:200};
      run=advance(c,run,{type:'revisar',day,before,after:{...before,spend:150}});
    }
    expect(run.phase).toBe('cerrada');
    expect(summarize([run]).better).toBe(1);
  });
});
