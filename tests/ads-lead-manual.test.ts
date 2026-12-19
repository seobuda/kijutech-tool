import {runQuery} from '@/lib/ads/client';
vi.mock('@/lib/ads/settings',()=>({connectionFor:async()=>({conn:{mode:'service_account'}})}));
vi.mock('@/lib/ads/client',()=>({runQuery:vi.fn(async()=>['111','222'].map(id=>({conversionAction:{resourceName:resource(id),ownerCustomer:'customers/'+customerId,primaryForGoal:false,status:'ENABLED',type:'UPLOAD_CLICKS'}})))}));
import {randomUUID} from 'node:crypto';
import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import {eq} from 'drizzle-orm';
import {db} from '@/lib/db/drizzle';
import {adsLeadClients,adsLeadLinks,adsLeadSettings,adsLeadUploads,adsConversionActions,adsSettings,adsAccounts,tenants,clients,clientLeads} from '@/lib/db/schema';
import {prepareLeadBatch,sendLeadBatch} from '@/lib/ads/lead-manual';
import {ingestEvents} from '@/lib/ads/datamanager';

vi.mock('@/lib/ads/datamanager',async importOriginal=>({
  ...await importOriginal<typeof import('@/lib/ads/datamanager')>(),ingestEvents:vi.fn()
}));
vi.mock('@/lib/ads/lead-store',async importOriginal=>({
  ...await importOriginal<typeof import('@/lib/ads/lead-store')>(),dmKeyOf:()=>({clientEmail:'test@example.invalid'})
}));

const actor={tenantId:randomUUID(),id:9};
const {tenantId}=actor;
const scope={clientId:randomUUID(),accountId:randomUUID(),kind:'venta' as const};
const customerId='1000000000';
const at=(n:number)=>new Date(Date.now()+n*86400000);
const resource=(id:string)=>`customers/${customerId}/conversionActions/${id}`;
const other=randomUUID();
const sale=randomUUID();
const result={ok:true,requestId:'stub',simulated:false} as const;
beforeAll(async()=>{
  vi.stubEnv('AUTH_SECRET','solo-pruebas-de-conversiones');
  await db.insert(tenants).values({id:tenantId,name:'Prueba subida aislada',slug:'test-manual-'+randomUUID()});
  const {clientId,accountId}=scope;
  await db.insert(clients).values({id:clientId,tenantId,name:'Prueba'});
  await db.insert(adsSettings).values({tenantId,authMode:'service_account'});
  await db.insert(adsAccounts).values([{tenantId,id:accountId,clientId,customerId},{tenantId,id:other,clientId,customerId:'2000000000'}]);
  await db.insert(adsLeadSettings).values({tenantId,legalDone:true});
  await db.insert(adsLeadClients).values({tenantId,clientId,authorized:true,sensitive:false,uploadEnabled:true,nativeOffConfirmed:true,uploadAccountId:accountId,actionQualified:resource('111'),actionSale:resource('222')});
  for(const nativeId of ['111','222']) await db.insert(adsConversionActions).values({tenantId,accountId,nativeId,resourceName:resource(nativeId),ownerCustomerId:customerId,status:'ENABLED',type:'UPLOAD_CLICKS',primaryForGoal:false});
  for(const [i,id] of [sale,randomUUID(),randomUUID(),randomUUID(),randomUUID()].entries()){
    const leadId=randomUUID();
    await db.insert(clientLeads).values({id:leadId,tenantId,clientId,provider:'gohighlevel',externalId:leadId,submittedAt:at(-4),channel:'pago',hasGclid:true});
    await db.insert(adsLeadLinks).values({id,tenantId,clientId,accountId:i===1?other:accountId,leadId,submittedAt:at(-4),expiresAt:at(40),stage:i===2?'cualificado':'venta',stageAt:at(-2),value:i===4?null:'29.75',currency:'EUR',platform:'google',hasClickId:true,gclid:'synthetic_click_'+i,consent:i===3?'denied':'granted'});
  }
});
afterAll(async()=>{
  vi.unstubAllEnvs();
  await db.delete(tenants).where(eq(tenants.id,tenantId));
});
it('preparar no envía y una confirmación no vale para otra cuenta, persona, evento ni importe',async()=>{
  const plan=await prepareLeadBatch(actor,scope);
  expect(plan).toMatchObject({customerId,count:1,excluded:2,amounts:{EUR:29.75}});
  expect(JSON.stringify(plan)).not.toContain('synthetic_click');
  await expect(sendLeadBatch({...actor,id:18},plan)).rejects.toThrow();
  await expect(sendLeadBatch(actor,{...plan,accountId:other})).rejects.toThrow();
  await expect(sendLeadBatch(actor,{...plan,kind:'cualificado'})).rejects.toThrow();
  await expect(sendLeadBatch(actor,{...plan,amounts:{EUR:0}})).rejects.toThrow();
  await expect(sendLeadBatch(actor,{...plan,expires:0})).rejects.toThrow();
  await db.update(adsLeadLinks).set({value:'31.00'}).where(eq(adsLeadLinks.id,sale));
  await expect(sendLeadBatch(actor,plan)).rejects.toThrow();
  expect(ingestEvents).not.toHaveBeenCalled();
});
it('ensayo rechazado no importa, la venta válida se importa una vez y nunca se mezclan las cuentas',async()=>{
  const plan=await prepareLeadBatch(actor,scope);
  vi.mocked(ingestEvents).mockResolvedValueOnce({ok:false,error:'prueba',unknownOutcome:false});
  await expect(sendLeadBatch(actor,plan)).rejects.toThrow('validó');
  expect(ingestEvents).toHaveBeenCalledTimes(1);
  vi.mocked(ingestEvents).mockResolvedValue(result);
  expect(await sendLeadBatch(actor,await prepareLeadBatch(actor,scope))).toBe(1);
  expect(vi.mocked(ingestEvents).mock.calls.map(c=>c[1].validateOnly)).toEqual([true,true,false]);
  expect(vi.mocked(ingestEvents).mock.calls[2][1]).toMatchObject({customerId,conversionActionId:'222',events:[{value:31,gclid:'synthetic_click_0'}]});
  await expect(sendLeadBatch(actor,plan)).rejects.toThrow();
  const rows=await db.select().from(adsLeadUploads).where(eq(adsLeadUploads.tenantId,tenantId));
  expect(rows).toMatchObject([{accountId:scope.accountId,kind:'venta',status:'enviada'}]);
});
it('detiene la importación si Google ya no devuelve la acción autorizada',async()=>{
  const plan=await prepareLeadBatch(actor,{...scope,kind:'cualificado'});
  vi.mocked(ingestEvents).mockResolvedValueOnce(result);
  vi.mocked(runQuery).mockResolvedValueOnce([]);
  const n=vi.mocked(ingestEvents).mock.calls.length;
  await expect(sendLeadBatch(actor,plan)).rejects.toThrow('ha cambiado en Google');
  expect(vi.mocked(ingestEvents).mock.calls.slice(n).map(c=>c[1].validateOnly)).toEqual([true]);
});
it('un resultado incierto queda bloqueado para los siguientes intentos de cualificación',async()=>{
  const qualified={...scope,kind:'cualificado' as const};
  const plan=await prepareLeadBatch(actor,qualified);
  vi.mocked(ingestEvents).mockResolvedValueOnce(result).mockResolvedValueOnce({ok:false,error:'timeout',unknownOutcome:true});
  await expect(sendLeadBatch(actor,plan)).rejects.toThrow('sin confirmar');
  expect(vi.mocked(ingestEvents).mock.calls.at(-1)?.[1].conversionActionId).toBe('111');
  await expect(prepareLeadBatch(actor,qualified)).rejects.toThrow('No hay conversiones');
});
