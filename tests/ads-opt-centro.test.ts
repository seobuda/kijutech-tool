import {MeasurementHelp,notaMedicion} from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/measurement-help';
import {it,expect} from 'vitest';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {TechniqueExplorer} from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/optimizacion/technique-explorer';
import {OpportunityCard} from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/opportunity-card';
import {analyzeDays,rangeIssue,dayEvidence} from '@/lib/ads/adaptive-days';
import {catalogue,contextForTechnique} from '@/lib/ads/technique-catalogue';
import {creativeReviews,type CreativeInput} from '@/lib/ads/detect-creative';
import {checkpointLabel} from '@/lib/ads/optimization-results';
import {addDays} from '@/lib/ads/rules';
import {extraReviews} from '@/lib/ads/opportunity-feed';
import type {PlanView} from '@/lib/ads/plan-views';

const today='2026-03-31',to=addDays(today,-7);
const sample=Array.from({length:84},(_,i)=>({day:addDays(to,i-83),cost:'30.00',clicks:20,conversions:i%7?'2':'0'}));
const dates=new Set(sample.map(r=>r.day));
it('elige la muestra antes de mirar qué día destaca y respeta la vigencia del acuerdo',()=>{
  const result=analyzeDays(sample,dates,today,true,30,undefined,addDays(today,-45));
  expect(result.from).toBe(addDays(to,-27));
  expect(result.hits).toHaveLength(1);
  expect(dayEvidence(result.hits[0],'EUR')).toContain('sin conversiones');
  expect(analyzeDays(sample,dates,today,true,30,undefined,to).hits).toEqual([]);
  expect(analyzeDays(sample.map(r=>({...r,conversions:r.conversions==='0'?'0':'1'})),dates,today,true,30).from).toBe(addDays(to,-55));
  expect(analyzeDays(sample,dates,today,true,30,{from:sample[0].day,to}).from).toBe(sample[0].day);
});
it('no recorta fechas manuales ni acepta huecos, medición pendiente, duplicados ni conversiones nulas',()=>{
  for(const from of ['2026-02-31',to,'2025-01-01'])expect(rangeIssue({from,to},today)).toBeTruthy();
  expect(rangeIssue({from:sample[0].day,to:today},today)).toBeTruthy();
  const gap=new Set(dates);gap.delete(to);
  for(const r of [analyzeDays(sample,gap,today,true,30),analyzeDays(sample,dates,today,false,30),
    analyzeDays([...sample,sample[83]],dates,today,true,30),analyzeDays(sample.map(x=>({...x,conversions:null})),dates,today,true,30)]){
    expect(r.hits).toEqual([]);expect(r.issue).toBeTruthy();
  }
});
it('el filtro solo reduce el permiso de la operación seleccionada',()=>{
  const ctx={allowed:[36,37],campaignId:'9'};
  expect(contextForTechnique(ctx,37)).toEqual({allowed:[37],campaignId:'9'});
  expect(contextForTechnique(ctx,38)).toBeUndefined();
  expect(contextForTechnique(undefined,37)).toBeUndefined();
  expect(ctx.allowed).toEqual([36,37]);
});
it('el catálogo muestra 65 técnicas, 9 familias y nunca llama incidencia a la falta de datos',()=>{
  const rows=catalogue([],null,'unknown','/a','/a/optimizacion',true);
  expect(new Set(rows.map(r=>r.id)).size).toBe(65);
  expect(new Set(rows.map(r=>r.family)).size).toBe(9);
  expect(rows.every(r=>['Sin comprobar','Bloqueada'].includes(r.status))).toBe(true);
  expect(render(h(TechniqueExplorer,{rows,initial:'buscar=destacados'}))).toContain('Añadir textos destacados');
  expect(render(h(TechniqueExplorer,{rows,initial:'buscar=destacados'}))).not.toContain('Excluir franja de madrugada');
});
it('resumen: solo tres prioridades, sin selector ni paginación',()=>{
  const rows=[1,2,3,4].map(n=>({id:String(n),title:'Ejemplo '+n,details:'Detalle',source:'Brain',action:null,state:'review' as const}));
  const html=render(h(OpportunityCard,{rows,notice:'',compact:'Ver todas',coverage:null}));
  expect(html).toContain('Ejemplo 3');expect(html).not.toMatch(/Ejemplo 4|<select|Siguiente/);
});
it('separa evaluación de coste y ausencia de conversiones',()=>{
  const p={day:7,date:today,before:10,after:null,state:'revisar' as const};
  expect(checkpointLabel(p,'EUR')).toMatch(/Revisar.*Sin conversiones/);
  expect(checkpointLabel({...p,state:'sin_datos'},'EUR')).toBe('Faltan datos');
  expect(checkpointLabel({...p,after:15},'EUR')).toContain('€');
});
it('solo sugiere textos destacados desde el inventario propio y nunca importa una recomendación externa',()=>{
  const input:CreativeInput={campaigns:[{native:'7',name:'A',channel:'SEARCH',strategy:'MAXIMIZE_CONVERSIONS'}],
    since:{},at:new Date(),coverage:{customer:[],campaign:[]}};
  expect(creativeReviews('a',input)).toMatchObject([{ops:[51]}]);
  expect(creativeReviews('a',{...input,coverage:undefined})).toEqual([]);
  expect(creativeReviews('a',{...input,coverage:{campaign:[],customer:Array(4).fill('CALLOUT')}})).toEqual([]);
  const rows=catalogue([],null,'ok','/a','/b',false,input.campaigns);
  expect(rows.filter(r=>r.status==='No aplica').map(r=>r.id)).toEqual([6,29,30,31]);
});
it('evita alertas duplicadas de días y enlaza las horas con la técnica correcta',()=>{
  const plan={items:[],checks:{options:[{id:2,observations:[{source:'costlyHours',count:1}]},{id:3,observations:[{source:'weekdays',count:1}]}]}} as unknown as PlanView;
  expect(extraReviews(plan,'/a',0)).toMatchObject([{ops:[2]}]);
});

it('no atribuye cobertura de ventas por tener objetivos activos ni de emplazamientos por tener redes',()=>{
  const plan={checks:{options:[{id:63,observations:[{source:'goals'}]},{id:29,observations:[{source:'networks'}]}]}} as unknown as PlanView;
  const rows=catalogue([],plan,'ok','/a','/b',false);
  for(const id of [63,29])expect(rows.find(r=>r.id===id)).toMatchObject({covered:false,status:'Faltan datos'});
});

it('explica el bloqueo en la propia tarjeta con o sin nota, sin saltar de página',()=>{
  const html=render(h(MeasurementHelp,{note:'Muestra <insuficiente>'}));
  expect(html).toContain('<summary');
  expect(html).toContain('Muestra &lt;insuficiente&gt;');
  expect(html).not.toContain('href=');
  expect(render(h(MeasurementHelp,{}))).toContain('responsable de medición');
});

it('con la medición rota no se enseña la nota, que habla de otras acciones',()=>{
  const nota=(measurement:string)=>notaMedicion({measurement,measurementNote:'sin datos para afirmar'});
  expect(nota('rota')).toBeNull();
  for(const m of ['sin_datos','no_comprobado']) expect(nota(m)).toBe('sin datos para afirmar');
  expect(notaMedicion(null)).toBeNull();
});

it('una técnica bloqueada muestra la ayuda sin perder su filtro',()=>{
  const rows=catalogue([],null,'unknown','/a','/a/optimizacion',true);
  const html=render(h(TechniqueExplorer,{rows,measurementNote:'Diagnóstico de muestra'}));
  expect(html).toContain('Diagnóstico de muestra');
  expect(html).not.toContain('href="/a#medicion"');
});
