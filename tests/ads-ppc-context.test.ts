import { expect, it } from 'vitest';
import { auditChange, findingChange, googleChange, rowChange } from '@/lib/ads/ppc-context';

it('conserva los identificadores de Google, sin inferir el recurso a partir de nombres',()=>{
  const row={campaignId:'123',id:'45|67',name:'Anuncio 99'};
  expect(rowChange('anuncios',row)).toMatchObject({campaignId:'123',groupId:'45',adId:'67'});
  expect(rowChange('palabras',row)).toMatchObject({campaignId:'123',groupId:'45',keywordId:'67'});
  expect(rowChange('grupos',{...row,id:'45|'})).toMatchObject({campaignId:'123',groupId:'45'});
  expect(rowChange('palabras',{id:'45|67'})).toBeNull();
  expect(rowChange('anuncios',{...row,id:'45|'})).toBeNull();
  expect(rowChange('campanas',{id:'123',channel:'PERFORMANCE_MAX'})).toBeNull();
});
it('las filas agregadas conservan el término o dispositivo sin elegir una campaña',()=>{
  const row={id:'a',name:'clases',negativeCandidate:1};
  expect(rowChange('terminos',row)).toEqual({allowed:[13,14,15],suggestion:'clases'});
  expect(rowChange('terminos',{...row,protected:1})).toBeNull();
  expect(rowChange('terminos',{...row,excluded:1})).toBeNull();
  expect(rowChange('dispositivos',{id:'MOBILE|SEARCH'})).toEqual({allowed:[24]});
  expect(rowChange('dispositivos',{id:'OTHER|SEARCH'})).toBeNull();
});

it('no confunde una parada con gasto desbocado ni propone cambiar un hallazgo sin comprobar',()=>{
  const f={accountId:'x',simulated:false,kind:'campana_parada_desbocada',status:'abierto',fyi:false,uncheckedSince:null,campaignNativeId:'123'};
  expect(findingChange(f)).toBeNull();
  const spike={...f,spendingSpike:true};
  expect(findingChange(spike)).toMatchObject({allowed:[36],campaignId:'123'});
  expect(findingChange({...spike,simulated:true})).toBeNull();
  expect(findingChange({...spike,status:'silenciado'})).toBeNull();
  expect(findingChange({...spike,uncheckedSince:'2026-01-01'})).toBeNull();
  expect(findingChange({...f,kind:'landing_caida'})).toBeNull();
  expect(findingChange({...f,kind:'termino_come_gasto'})).toBeNull();
});

it('solo sugiere operaciones equivalentes para auditorías y recomendaciones de Google',()=>{
  const check={control:'lugares_fuera_zona',status:'mal' as const,response:null,uncheckedReason:null,needsConfirmation:false};
  expect(auditChange(check)).toEqual([12]);
  expect(auditChange({...check,needsConfirmation:true})).toBeNull();
  expect(auditChange({...check,control:'propiedad_accesos'})).toBeNull();
  expect(googleChange('SITELINK_ASSET')).toEqual([50]);
  expect(googleChange('CAMPAIGN_BUDGET')).toEqual([]);
});
