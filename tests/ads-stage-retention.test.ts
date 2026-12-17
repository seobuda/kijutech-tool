// ADS-17-RETENTION (17 dic 2026): la supresión, el borrado y la purga de leads de Ads borran también los eventos de etapa
// de GoHighLevel (lib/ads/stages/store.ts), sin salirse de la cuenta ni del cliente.
//  - suppressLink: borra los eventos del enlace y los de la misma oportunidad aunque no tengan enlace (lead_link_id es
//    ON DELETE SET NULL); no toca otra oportunidad, otro cliente ni otra cuenta; un id ajeno o mal formado falla sin borrar.
//  - deleteClientLeadData: borra los eventos del cliente antes que los enlaces; desde otra cuenta no borra nada.
//  - purgeLeadData: eventos de enlaces caducados (y de su oportunidad) y la purga propia del almacén de etapas.
// Datos sintéticos en dos cuentas de prueba que se borran al terminar. No llama a GoHighLevel, Google ni a nadie.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsGhlStageConfigs, adsGhlStageEvents, adsLeadClients, adsLeadLinks, adsLeadSettings, clientLeads, clients, tenants } from '@/lib/db/schema';
import { AdsLeadError, SUPPRESSED, deleteClientLeadData, purgeLeadData, suppressLink } from '@/lib/ads/lead-store';

const SLUG_A = 'prueba-ads-stage-retention-a';
const SLUG_B = 'prueba-ads-stage-retention-b';
const DAY = 86_400_000;
const NOW = new Date();
const FUTURE = new Date(NOW.getTime() + 365 * DAY);
const PAST = new Date(NOW.getTime() - DAY);

let tA = '';
let tB = '';
let a1 = '';
let a2 = '';
let b1 = '';
const configs = new Map<string, string>();
let seq = 0;

const cleanup = async () => {
  await db.delete(tenants).where(inArray(tenants.slug, [SLUG_A, SLUG_B]));
};

async function tenantWithClients(slug: string, names: string[]): Promise<{ tid: string; cids: string[] }> {
  const [t] = await db.insert(tenants).values({ name: `Prueba ${slug}`, slug }).returning();
  await db.insert(adsLeadSettings).values({ tenantId: t.id, legalDone: true });
  const cids: string[] = [];
  for (const name of names) {
    const [c] = await db.insert(clients).values({ tenantId: t.id, name }).returning();
    await db.insert(adsLeadClients).values({ tenantId: t.id, clientId: c.id, authorized: true });
    const [cfg] = await db.insert(adsGhlStageConfigs).values({ tenantId: t.id, clientId: c.id, pipelineId: 'SIM-pipe', steps: [{ id: 'SIM-s1', label: 'Nuevo', kind: 'qualified' }], enabled: true }).returning();
    configs.set(c.id, cfg.id);
    cids.push(c.id);
  }
  return { tid: t.id, cids };
}

async function link(tenantId: string, clientId: string, expiresAt = FUTURE): Promise<string> {
  const [l] = await db.insert(clientLeads).values({ tenantId, clientId, provider: 'gohighlevel', externalId: `SIM-sub-${++seq}`, submittedAt: NOW, channel: 'pago', hasGclid: false }).returning();
  const [k] = await db.insert(adsLeadLinks).values({ tenantId, clientId, leadId: l.id, submittedAt: NOW, expiresAt }).returning();
  return k.id;
}

const opp = (name: string) => `sim${name}`.padEnd(64, '0');

async function event(tenantId: string, clientId: string, o: string, leadLinkId: string | null, expiresAt = FUTURE): Promise<string> {
  const [e] = await db
    .insert(adsGhlStageEvents)
    .values({
      tenantId,
      clientId,
      configId: configs.get(clientId)!,
      stageId: 'SIM-s1',
      status: 'open',
      opportunityKey: opp(o),
      contentKey: `simcontent${++seq}`.padEnd(64, '0'),
      occurredAt: new Date(NOW.getTime() - seq * 60_000),
      timeSource: 'exact',
      authKind: 'workflow',
      leadLinkId,
      match: leadLinkId ? 'exacto' : 'sin_envio',
      expiresAt
    })
    .returning({ id: adsGhlStageEvents.id });
  return e.id;
}

const exists = async (ids: string[]) => (await db.select({ id: adsGhlStageEvents.id }).from(adsGhlStageEvents).where(inArray(adsGhlStageEvents.id, ids))).map((r) => r.id);

beforeAll(async () => {
  await cleanup();
  ({ tid: tA, cids: [a1, a2] } = await tenantWithClients(SLUG_A, ['SIM cliente A1', 'SIM cliente A2']));
  ({ tid: tB, cids: [b1] } = await tenantWithClients(SLUG_B, ['SIM cliente B1']));
});
afterAll(cleanup);

describe('ADS-17-RETENTION: supresión de un lead', () => {
  it('borra los eventos del enlace y los de su oportunidad sin enlace; nada más', async () => {
    const l1 = await link(tA, a1);
    const l2 = await link(tA, a1);
    const lb = await link(tB, b1);
    const linked = await event(tA, a1, 'O1', l1);
    const orphan = await event(tA, a1, 'O1', null); // misma oportunidad, sin enlace (sin_envio o desenlazado)
    const otherOpp = await event(tA, a1, 'O2', l2);
    const otherOppNull = await event(tA, a1, 'O3', null);
    const sameKeyOtherClient = await event(tA, a2, 'O1', null); // misma clave en otro cliente: no es la misma persona
    const sameKeyOtherTenant = await event(tB, b1, 'O1', lb);

    const r = await suppressLink(tA, l1, 'prueba');
    expect(r.stageEvents).toBe(2);
    expect(await exists([linked, orphan])).toEqual([]);
    expect((await exists([otherOpp, otherOppNull, sameKeyOtherClient, sameKeyOtherTenant])).sort()).toEqual([otherOpp, otherOppNull, sameKeyOtherClient, sameKeyOtherTenant].sort());
    const [tomb] = await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.id, l1));
    expect(tomb.stageSource).toBe(SUPPRESSED);
  });

  it('suprimir un lead sin eventos devuelve 0 y no borra nada', async () => {
    const l = await link(tA, a1);
    const keep = await event(tA, a1, 'O4', null);
    expect((await suppressLink(tA, l, 'prueba')).stageEvents).toBe(0);
    expect(await exists([keep])).toEqual([keep]);
  });

  it('un enlace de otra cuenta o un id mal formado falla sin borrar eventos', async () => {
    const l = await link(tA, a1);
    const e = await event(tA, a1, 'O5', l);
    await expect(suppressLink(tB, l, 'intruso')).rejects.toBeInstanceOf(AdsLeadError);
    await expect(suppressLink(tA, 'no-es-un-uuid', 'prueba')).rejects.toBeInstanceOf(AdsLeadError);
    await expect(suppressLink(tA, '00000000-0000-0000-0000-000000000000', 'prueba')).rejects.toBeInstanceOf(AdsLeadError);
    expect(await exists([e])).toEqual([e]);
    const [row] = await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.id, l));
    expect(row.stageSource).not.toBe(SUPPRESSED);
  });
});

describe('ADS-17-RETENTION: borrado de los datos de un cliente', () => {
  it('desde otra cuenta no borra nada del cliente ajeno', async () => {
    const l = await link(tA, a2);
    const e = await event(tA, a2, 'O6', l);
    const r = await deleteClientLeadData(tB, a2);
    expect(r).toEqual({ links: 0, lists: 0, stageEvents: 0 });
    expect(await exists([e])).toEqual([e]);
  });

  it('borra los eventos del cliente (con y sin enlace) y deja los de otros clientes y cuentas', async () => {
    const l = await link(tA, a2);
    const mine = [await event(tA, a2, 'O7', l), await event(tA, a2, 'O8', null)];
    const otherClient = await event(tA, a1, 'O9', null);
    const otherTenant = await event(tB, b1, 'O7', null);
    const before = (await db.select({ id: adsGhlStageEvents.id }).from(adsGhlStageEvents).where(eq(adsGhlStageEvents.clientId, a2))).length;
    const r = await deleteClientLeadData(tA, a2);
    expect(r.stageEvents).toBe(before);
    expect(r.links).toBeGreaterThanOrEqual(1);
    expect(await exists(mine)).toEqual([]);
    expect((await exists([otherClient, otherTenant])).sort()).toEqual([otherClient, otherTenant].sort());
    expect(await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.clientId, a2))).toHaveLength(0);
    // Embudo conservado: el borrado es de datos, no de configuración.
    expect(await db.select().from(adsGhlStageConfigs).where(eq(adsGhlStageConfigs.clientId, a2))).toHaveLength(1);
  });
});

describe('ADS-17-RETENTION: purga diaria', () => {
  it('borra eventos de enlaces caducados y de su oportunidad, los caducados propios y los de leads suprimidos', async () => {
    const expiredLink = await link(tA, a1, PAST);
    const viaLink = await event(tA, a1, 'P1', expiredLink);
    const viaOpp = await event(tA, a1, 'P1', null);
    const ownExpiry = await event(tA, a1, 'P2', null, PAST);
    const tomb = await link(tA, a1);
    await db.update(adsLeadLinks).set({ stageSource: SUPPRESSED }).where(eq(adsLeadLinks.id, tomb));
    const onTomb = await event(tA, a1, 'P3', tomb); // llegó antes de la lápida: purgeStageEvents lo recoge
    const alive = await event(tA, a1, 'P4', await link(tA, a1));
    const otherTenantExpired = await event(tB, b1, 'P2', null, PAST);

    const r = await purgeLeadData(tA, NOW);
    expect(r.expired).toBe(1);
    expect(r.stages.linked).toBe(2);
    expect(r.stages.expired).toBeGreaterThanOrEqual(1);
    expect(r.stages.suppressed).toBeGreaterThanOrEqual(1);
    expect(await exists([viaLink, viaOpp, ownExpiry, onTomb])).toEqual([]);
    expect(await exists([alive])).toEqual([alive]);
    expect(await exists([otherTenantExpired])).toEqual([otherTenantExpired]);
    expect(await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.id, expiredLink))).toHaveLength(0);
  });

  it('cliente revocado hace más de 30 días: sus eventos se van con sus enlaces', async () => {
    const l = await link(tA, a1);
    const e = await event(tA, a1, 'P5', l);
    await db.update(adsLeadClients).set({ authorized: false, revokedAt: new Date(NOW.getTime() - 40 * DAY) }).where(eq(adsLeadClients.clientId, a1));
    const r = await purgeLeadData(tA, NOW);
    expect(r.revoked).toBeGreaterThanOrEqual(1);
    expect(r.stages.linked).toBeGreaterThanOrEqual(1);
    expect(await exists([e])).toEqual([]);
    expect(await db.select().from(adsGhlStageEvents).where(eq(adsGhlStageEvents.tenantId, tB))).not.toHaveLength(0);
  });

  it('una cuenta sin datos purga en vacío', async () => {
    const [t] = await db.insert(tenants).values({ name: 'Prueba vacía', slug: `${SLUG_B}-vacia` }).returning();
    try {
      const r = await purgeLeadData(t.id, NOW);
      expect(r).toEqual({ expired: 0, revoked: 0, replies: 0, stages: { linked: 0, expired: 0, unauthorized: 0, suppressed: 0 } });
    } finally {
      await db.delete(tenants).where(eq(tenants.id, t.id));
    }
  });
});
