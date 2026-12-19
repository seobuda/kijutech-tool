import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import cases from '@/lib/ads/execution/cases.json';
import { relatedActions } from '@/lib/ads/execution/guidance';
import { trainingCases } from '@/lib/ads/execution/sandbox';
import { PPC_IDS } from '@/lib/ads/ppc-types';
import { auditChange, findingChange, googleChange, rowChange } from '@/lib/ads/ppc-context';

it('contrasta inventario, preparación, práctica y enlaces por operación', () => {
  const read = (file:string) => readFileSync(file, 'utf8');
  const rows = read('docs/ads/COBERTURA-OPORTUNIDADES.md').split(/\r?\n/)
    .filter(line=>/^\| \d+ /.test(line)).map(line=>line.split('|').slice(1,-1).map(s=>s.trim()));
  const keys = [...read('lib/ads/plan-rules.ts').matchAll(/actionKey:\s*'([^']+)'/g)].map(m=>m[1]);
  const plan = new Set(keys.flatMap(k=>['1:MOBILE','1:TABLET','1:DESKTOP',''].flatMap(entity=>
    relatedActions(k,entity).map(op=>op.id))));
  const alert = new Set(['campana_parada_desbocada','ritmo_gasto','rechazo_con_gasto','termino_come_gasto','llamadas']
    .flatMap(kind=>findingChange({kind,accountId:'test',campaignNativeId:'1',status:'abierto',
      simulated:false,fyi:false,uncheckedSince:null,spendingSpike:true,searchTerm:'ejemplo'})?.allowed??[]));
  const audit = new Set(['socios_busqueda','display_en_busqueda','presencia_interes','lugares_fuera_zona','autoaplicadas',
    'marca_generico','zona_real','recurso_llamada','negativas_bloquean','enlaces_sitio'].flatMap(control=>
      auditChange({control,status:'mal',needsConfirmation:false,response:null,uncheckedReason:null})??[]));
  const google = new Set(['SITELINK_ASSET','CALLOUT_ASSET','RESPONSIVE_SEARCH_AD_IMPROVE_AD_STRENGTH'].flatMap(googleChange));
  const manual = new Set([
    ...[1,0].map(negativeCandidate=>rowChange('terminos',{id:'1',name:'test',negativeCandidate})),
    ...[1,0].map(budgetLost=>rowChange('campanas',{id:'1',channel:'SEARCH',budgetLost})),
    ...['MOBILE','TABLET','DESKTOP'].map(id=>rowChange('dispositivos',{id})),
    rowChange('grupos',{id:'2|',campaignId:'1'}), rowChange('palabras',{id:'2|3',campaignId:'1'}),
    rowChange('anuncios',{id:'2|3',campaignId:'1'})
  ].flatMap(r=>r?.allowed??[]));
  const sources = {Plan:plan,Alerta:alert,Auditoría:audit,Google:google,Fila:manual};
  const practice = new Set(trainingCases().filter(c=>c.detected).map(c=>c.id));
  const ppc = new Set<number>(PPC_IDS);
  const own: Record<number,string> = {17:'Deshacer',54:'Pausa',55:'Reanudación',62:'CRM',63:'CRM',64:'CRM'};
  expect(plan.size).toBe(15);
  expect(new Set([...plan,...alert,...audit,...google]).size).toBe(32);
  expect(new Set([...plan,...alert,...audit,...google,...manual]).size).toBe(45);
  expect(practice.size).toBe(65);
  expect(ppc.size).toBe(59);
  expect(rows).toEqual(cases.map(({id,title})=>[
    String(id), title, Object.entries(sources).filter(([,set])=>set.has(id)).map(([key])=>key).join(', ') || 'Manual',
    ppc.has(id)?'PPC':own[id], practice.has(id)?'Sí':'No'
  ]));
});
