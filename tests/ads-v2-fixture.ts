import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsConversionActions, adsDailyCampaign, adsDailyCoverage, clients, roles, tenants, userRoles, users } from '@/lib/db/schema';
import { hashPassword } from '@/lib/auth/session';
import { addDays } from '@/lib/ads/rules';

/** Cuenta de agencia ficticia para pintar las pantallas de Ads v2 con sesión y permisos de verdad. Se borra entera al final. */
export type Rol = 'lector' | 'editor' | 'admin';
export type FixtureV2 = { tenantId: string; users: Record<Rol, { id: number }>; borrar: () => Promise<void> };

export async function agenciaFicticia(nombre: string): Promise<FixtureV2> {
  const [t] = await db.insert(tenants).values({ name: `Prueba v2 ${nombre}`, slug: `ads-v2-${nombre}-${randomUUID()}` }).returning();
  const passwordHash = await hashPassword('Fixture-Pass-12345');
  const todos = await db.select().from(roles);
  const lista = {} as FixtureV2['users'];
  for (const rol of ['lector', 'editor', 'admin'] as const) {
    const [u] = await db.insert(users).values({ tenantId: t.id, name: `Prueba ${rol}`, email: `ads-v2-${rol}-${randomUUID()}@kijutech.test`, passwordHash, role: 'member' }).returning({ id: users.id });
    await db.insert(userRoles).values({ userId: u.id, roleId: todos.find((r) => r.name === rol)!.id });
    lista[rol] = u;
  }
  return {
    tenantId: t.id,
    users: lista,
    borrar: async () => {
      const ids = Object.values(lista).map((u) => u.id);
      await db.delete(userRoles).where(inArray(userRoles.userId, ids));
      await db.delete(users).where(inArray(users.id, ids));
      await db.delete(tenants).where(eq(tenants.id, t.id));
    }
  };
}

let serie = 0;
/** Cuenta con `dias` de métricas iguales hasta ayer, todos completos. `leads` por día. */
export async function cuentaFicticia(tenantId: string, o: { nombre: string; tipo?: 'contactos' | 'tienda' | null; leads?: number; dias?: number; valor?: number; conCliente?: boolean; accion?: string | null; simulated?: boolean }) {
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  const [cliente] = o.conCliente === false ? [null] : await db.insert(clients).values({ tenantId, name: `Cliente de ${o.nombre}` }).returning();
  const [a] = await db
    .insert(adsAccounts)
    .values({ tenantId, customerId: String(9000010000 + ++serie), name: o.nombre, currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', tracked: true, simulated: o.simulated ?? false, accountType: o.tipo ?? null, clientId: cliente?.id ?? null })
    .returning();
  const [c] = await db.insert(adsCampaigns).values({ tenantId, accountId: a.id, nativeId: String(7000 + serie), name: `Campaña de ${o.nombre}`, channelType: 'SEARCH', status: 'ENABLED' }).returning();
  const dias = Array.from({ length: o.dias ?? 70 }, (_, i) => addDays(hoy, -1 - i));
  if (dias.length) {
    await db.insert(adsDailyCampaign).values(dias.map((day) => ({ tenantId, accountId: a.id, campaignId: c.id, day, impressions: 100, clicks: 10, cost: '10', conversions: String(o.leads ?? 1), conversionsValue: String(o.valor ?? 0) })));
    await db.insert(adsDailyCoverage).values(dias.map((day) => ({ tenantId, accountId: a.id, day, complete: true, syncedAt: new Date() })));
  }
  if (o.accion) await db.insert(adsConversionActions).values({ tenantId, accountId: a.id, resourceName: `customers/${a.customerId}/conversionActions/1`, name: 'Acción ficticia', category: o.accion, status: 'ENABLED', primaryForGoal: true, includeInConversions: true });
  return { ...a, clienteId: cliente?.id ?? null, campaignId: c.id };
}

/** HTML y texto visible (los plegados cuentan: están en la página). */
export async function pinta(pagina: Promise<unknown> | unknown): Promise<{ html: string; texto: string }> {
  const html = renderToStaticMarkup((await pagina) as ReactElement);
  return { html, texto: html.replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;| /g, ' ').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ') };
}
