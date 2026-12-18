import {it,expect} from 'vitest';
import {eq} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import {db} from '@/lib/db/drizzle';
import {tenants,clients,clientContacts,clientMessages,adsAccounts,adsClientReports} from '@/lib/db/schema';
import {pendingReportDecision} from '@/lib/ads/revision-store';

it('informe limitado a cuenta, cliente y mes con destinatarios activos sin enviar',async()=>{
  const tenantId=randomUUID(),month='2026-10-01';
  await db.insert(tenants).values({id:tenantId,name:'Brain LAB',slug:tenantId});
  try {
    const [client]=await db.insert(clients).values({tenantId,name:'Simulación'}).returning();
    const clientId=client.id;
    const [contact]=await db.insert(clientContacts).values({tenantId,clientId,name:'Revisión',email:'prueba@example.invalid'}).returning();
    const [a]=await db.insert(adsAccounts).values({tenantId,clientId,customerId:'9000900123'}).returning();
    const [m]=await db.insert(clientMessages).values({tenantId,clientId,kind:'informes',subject:'Prueba',bodyText:'Informe',toContactIds:[contact.id],authorName:'LAB',authorKind:'persona',approvalRequired:true,status:'pendiente_aprobacion',threadKey:randomUUID(),dedupeKey:'ads-informe:'+a.id+':'+month+':1'}).returning();
    await db.insert(adsClientReports).values({tenantId,accountId:a.id,clientId,month,status:'en_aprobacion',messageId:m.id,subject:'Prueba',body:'Informe'});
    expect((await pendingReportDecision(tenantId,a.id,month))?.id).toBe(m.id);
    expect(await pendingReportDecision(randomUUID(),a.id,month)).toBeNull();
    expect(await pendingReportDecision(tenantId,a.id,'2026-11-01')).toBeNull();
    await db.update(clientContacts).set({active:false}).where(eq(clientContacts.id,contact.id));
    expect(await pendingReportDecision(tenantId,a.id,month)).toBeNull();
  }finally{await db.delete(tenants).where(eq(tenants.id,tenantId));}
});
