// ADS-17-STORE (17 dic 2026, revisión alta): carreras del almacén de etapas con la base de datos real del contenedor.
// Una cuenta de prueba sintética que se borra al terminar; `fetch` falla si alguien lo llama. Cubre:
//  - dos oportunidades con el mismo envío a la vez: solo una se atribuye el lead, la otra queda 'ambiguo';
//  - ingesta exacta y conciliación de otra oportunidad hacia el mismo lead a la vez: un solo dueño;
//  - supresión a la vez que la ingesta (exacta y heredada): nunca queda un evento del lead suprimido;
//  - orden de candados forzado: con la fila del enlace bloqueada, la ingesta espera y relee la supresión;
//  - reenvío de un evento firmado sin webhookId después de uno más nuevo: 'duplicate';
//  - reconexión del cliente a otra subcuenta: claves separadas, sin herencia ni anti-reenvío cruzado.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsGhlStageEvents, adsLeadClients, adsLeadLinks, clientConnections, clientLeads, clients, tenants } from '@/lib/db/schema';
import type { StageEvent } from '@/lib/ads/stages/model';
import { SUPPRESSED, suppressLink } from '@/lib/ads/lead-store';
import { ingestStageEvent, lockStageLink, rotateStageSecret, saveStageConfig, stageOpportunityKey } from '@/lib/ads/stages/store';
import { pendingStageOpportunities, reconcileStageLinks } from '@/lib/ads/stages/reconcile';

process.env.AUTH_SECRET ??= 'secreto-sintetico-solo-para-pruebas-0001';

const SLUG = 'prueba-ads-etapas-carreras';
const LOC = 'LOCCARRERAS01';
const LOC_NEW = 'LOCCARRERAS02';
const PIPE = 'pipe-carreras-1';
const STEPS = [
  { id: 'st-reserva', label: 'Reserva', kind: 'step' as const },
  { id: 'st-asiste', label: 'Asiste', kind: 'qualified' as const },
  { id: 'st-compra', label: 'Compra', kind: 'won' as const }
];
const iso = (minsAgo: number) => new Date(Date.now() - minsAgo * 60_000).toISOString();
let seq = 0;
const ev = (over: Partial<StageEvent> = {}): StageEvent => ({
  locationId: LOC,
  pipelineId: PIPE,
  stageId: 'st-reserva',
  opportunityId: 'opp-carrera-0',
  contactId: null,
  submissionId: null,
  status: 'open',
  occurredAt: iso(800 - seq),
  timeSource: 'exact',
  eventId: `evt-carrera-${++seq}`,
  ...over
});

/** true si la promesa termina antes de `ms` (sin consumir su resultado). */
const settles = (p: Promise<unknown>, ms = 400) => Promise.race([p.then(() => true, () => true), new Promise<boolean>((r) => setTimeout(() => r(false), ms))]);

describe('etapas · carreras (base de datos)', () => {
  let t = '';
  let c = '';
  let secret = '';
  const fetchSpy = vi.fn(() => {
    throw new Error('Ninguna petición debe salir en estas pruebas');
  });
  const wf = () => ({ kind: 'workflow' as const, secret });
  const cleanup = () => db.delete(tenants).where(eq(tenants.slug, SLUG));
  const lead = async (externalId: string) => {
    const [l] = await db.insert(clientLeads).values({ tenantId: t, clientId: c, provider: 'gohighlevel', externalId, submittedAt: new Date(Date.now() - 86_400_000) }).returning();
    const [k] = await db.insert(adsLeadLinks).values({ tenantId: t, clientId: c, leadId: l.id, submittedAt: l.submittedAt, expiresAt: new Date(Date.now() + 300 * 86_400_000) }).returning();
    return k.id;
  };
  const eventsOfOpp = (opp: string, loc = LOC) =>
    db
      .select()
      .from(adsGhlStageEvents)
      .where(and(eq(adsGhlStageEvents.clientId, c), eq(adsGhlStageEvents.opportunityKey, stageOpportunityKey(c, loc, opp))));
  const eventsOfLink = (linkId: string) => db.select().from(adsGhlStageEvents).where(eq(adsGhlStageEvents.leadLinkId, linkId));

  beforeAll(async () => {
    vi.stubGlobal('fetch', fetchSpy);
    await cleanup();
    t = (await db.insert(tenants).values({ name: 'Prueba Ads etapas carreras', slug: SLUG }).returning())[0].id;
    c = (await db.insert(clients).values({ tenantId: t, name: 'Cliente carreras' }).returning())[0].id;
    await db.insert(clientConnections).values({ tenantId: t, clientId: c, kind: 'gohighlevel', externalId: LOC, secretEncrypted: 'sin-cifrar-sintetico', secretIv: 'iv-sintetico' });
    await db.insert(adsLeadClients).values({ tenantId: t, clientId: c, authorized: true });
    await saveStageConfig(t, c, { pipelineId: PIPE, enabled: true, steps: STEPS }, 0, 'prueba');
    secret = (await rotateStageSecret(t, c, 'prueba')).secret;
  });

  afterAll(async () => {
    await cleanup();
    vi.unstubAllGlobals();
  });

  it('dos oportunidades con el mismo envío a la vez: una se lo atribuye y la otra queda ambigua', async () => {
    for (let i = 0; i < 4; i++) {
      const sub = `SUB-CARRERA-DOBLE-${i}`;
      const link = await lead(sub);
      const r = await Promise.all([
        ingestStageEvent(ev({ opportunityId: `opp-doble-${i}-a`, submissionId: sub, occurredAt: iso(700) }), wf()),
        ingestStageEvent(ev({ opportunityId: `opp-doble-${i}-b`, submissionId: sub, occurredAt: iso(700) }), wf())
      ]);
      expect(r).toEqual(['accepted', 'accepted']);
      const a = (await eventsOfOpp(`opp-doble-${i}-a`))[0];
      const b = (await eventsOfOpp(`opp-doble-${i}-b`))[0];
      expect([a.match, b.match].sort()).toEqual(['ambiguo', 'exacto']);
      const owners = new Set((await eventsOfLink(link)).map((e) => e.opportunityKey));
      expect(owners.size).toBe(1);
    }
  });

  it('con la fila del enlace bloqueada, las dos esperan y la segunda ve a la primera', async () => {
    const sub = 'SUB-CARRERA-ORDEN';
    const link = await lead(sub);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const holder = db.transaction(async (tx) => {
      expect(await lockStageLink(tx, t, c, link)).toEqual({ id: link, suppressed: false });
      locked();
      await gate;
    });
    await isLocked;
    const a = ingestStageEvent(ev({ opportunityId: 'opp-orden-a', submissionId: sub, occurredAt: iso(650) }), wf());
    const b = ingestStageEvent(ev({ opportunityId: 'opp-orden-b', submissionId: sub, occurredAt: iso(650) }), wf());
    expect(await settles(Promise.all([a, b]))).toBe(false);
    release();
    await holder;
    expect(await Promise.all([a, b])).toEqual(['accepted', 'accepted']);
    const matches = [(await eventsOfOpp('opp-orden-a'))[0].match, (await eventsOfOpp('opp-orden-b'))[0].match].sort();
    expect(matches).toEqual(['ambiguo', 'exacto']);
  });

  it('ingesta exacta y conciliación de otra oportunidad hacia el mismo lead a la vez: un solo dueño', async () => {
    for (let i = 0; i < 3; i++) {
      const sub = `SUB-CARRERA-CONC-${i}`;
      // La oportunidad X entra sin envío (caso del webhook firmado) y se conciliará; la Y llega con el envío exacto.
      expect(await ingestStageEvent(ev({ opportunityId: `opp-conc-${i}-x`, occurredAt: iso(600) }), wf())).toBe('accepted');
      const link = await lead(sub);
      const evidence = { locationId: LOC, pipelineId: PIPE, opportunityId: `opp-conc-${i}-x`, submissionIds: [sub], opportunityIds: [`opp-conc-${i}-x`] };
      const [rec, ing] = await Promise.all([
        reconcileStageLinks(t, c, [evidence], { mode: 'aplicar' }),
        ingestStageEvent(ev({ opportunityId: `opp-conc-${i}-y`, submissionId: sub, occurredAt: iso(590) }), wf())
      ]);
      expect(ing).toBe('accepted');
      const y = (await eventsOfOpp(`opp-conc-${i}-y`))[0];
      if (rec.items[0].outcome === 'enlazado') expect(y.match).toBe('ambiguo');
      else {
        expect(rec.items[0].outcome).toBe('ambiguo');
        expect(y.match).toBe('exacto');
      }
      expect(new Set((await eventsOfLink(link)).map((e) => e.opportunityKey)).size).toBe(1);
    }
  });

  it('supresión con la fila bloqueada: la ingesta espera, relee la lápida y no guarda nada', async () => {
    const sub = 'SUB-CARRERA-LAPIDA';
    const link = await lead(sub);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    // Hace lo mismo que el UPDATE de suppressLink: bloquea la fila y pone la lápida dentro de su transacción.
    const holder = db.transaction(async (tx) => {
      await tx.select({ id: adsLeadLinks.id }).from(adsLeadLinks).where(eq(adsLeadLinks.id, link)).for('no key update');
      locked();
      await gate;
      await tx.update(adsLeadLinks).set({ stageSource: SUPPRESSED }).where(eq(adsLeadLinks.id, link));
    });
    await isLocked;
    const ing = ingestStageEvent(ev({ opportunityId: 'opp-lapida', submissionId: sub, occurredAt: iso(550) }), wf());
    expect(await settles(ing)).toBe(false);
    release();
    await holder;
    expect(await ing).toBe('ignored');
    expect(await eventsOfOpp('opp-lapida')).toHaveLength(0);
  });

  it('heredado con la supresión ya hecha tras el primer evento: se revalida y no se guarda', async () => {
    const sub = 'SUB-CARRERA-HEREDA';
    const link = await lead(sub);
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-hereda', submissionId: sub, occurredAt: iso(540) }), wf())).toBe('accepted');
    // Lápida sin borrar aún los eventos (la ventana entre el UPDATE y el borrado de suppressLink).
    await db.update(adsLeadLinks).set({ stageSource: SUPPRESSED }).where(eq(adsLeadLinks.id, link));
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-hereda', stageId: 'st-asiste', occurredAt: iso(530) }), wf())).toBe('ignored');
    expect((await eventsOfOpp('opp-hereda')).map((e) => e.match)).toEqual(['exacto']);
  });

  it('suppressLink a la vez que la ingesta (exacta y heredada): nunca queda un evento del lead suprimido', async () => {
    for (let i = 0; i < 3; i++) {
      // Exacta.
      const subA = `SUB-CARRERA-SUP-${i}`;
      const linkA = await lead(subA);
      const [, outA] = await Promise.all([suppressLink(t, linkA, 'prueba'), ingestStageEvent(ev({ opportunityId: `opp-sup-${i}`, submissionId: subA, occurredAt: iso(500) }), wf())]);
      expect(['accepted', 'ignored']).toContain(outA);
      expect(await eventsOfLink(linkA)).toHaveLength(0);
      expect(await eventsOfOpp(`opp-sup-${i}`)).toHaveLength(0);

      // Heredada: la oportunidad ya estaba enlazada; llega otra etapa mientras se suprime.
      const subB = `SUB-CARRERA-SUPH-${i}`;
      const linkB = await lead(subB);
      expect(await ingestStageEvent(ev({ opportunityId: `opp-suph-${i}`, submissionId: subB, occurredAt: iso(490) }), wf())).toBe('accepted');
      const [, outB] = await Promise.all([suppressLink(t, linkB, 'prueba'), ingestStageEvent(ev({ opportunityId: `opp-suph-${i}`, stageId: 'st-asiste', occurredAt: iso(480) }), wf())]);
      expect(['accepted', 'ignored']).toContain(outB);
      expect(await eventsOfLink(linkB)).toHaveLength(0);
      // Si la supresión terminó (lápida y borrado) antes de que llegara la etapa, esta ya no tiene enlace que heredar y
      // entra sin él ('sin_envio'): nunca enlazada al lead suprimido. No hay lápida por oportunidad (límite conocido).
      for (const e of await eventsOfOpp(`opp-suph-${i}`)) expect(e).toMatchObject({ leadLinkId: null, match: 'sin_envio' });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('firmado sin webhookId: el reenvío de una etapa vieja después de otra nueva es duplicado', async () => {
    const signed = { kind: 'signed' as const };
    const obs = (stageId: string, status = 'open') => ev({ opportunityId: 'opp-reenvio', stageId, status, eventId: null, timeSource: 'observed', occurredAt: new Date().toISOString() });
    expect(await ingestStageEvent(obs('st-reserva'), signed)).toBe('accepted');
    expect(await ingestStageEvent(obs('st-asiste'), signed)).toBe('accepted');
    // El cuerpo firmado de «reserva» se vuelve a mandar: su hora sería la de ahora, pero ya se vio esa etapa.
    expect(await ingestStageEvent(obs('st-reserva'), signed)).toBe('duplicate');
    // A la vez, varias copias del mismo cuerpo nuevo: una sola entra.
    const r = await Promise.all(Array.from({ length: 4 }, () => ingestStageEvent(obs('st-compra', 'won'), signed)));
    expect(r.filter((x) => x === 'accepted')).toHaveLength(1);
    expect((await eventsOfOpp('opp-reenvio')).map((e) => e.stageId).sort()).toEqual(['st-asiste', 'st-compra', 'st-reserva']);
    // Con webhookId el canal firmado sigue usando su clave: el mismo id es duplicado.
    const withId = ev({ opportunityId: 'opp-reenvio-id', eventId: 'wh-carrera-1', timeSource: 'observed', occurredAt: new Date().toISOString() });
    expect(await ingestStageEvent(withId, signed)).toBe('accepted');
    expect(await ingestStageEvent({ ...withId, stageId: 'st-asiste' }, signed)).toBe('duplicate');
  });

  it('reconexión a otra subcuenta: claves separadas, sin herencia ni anti-reenvío cruzado; la anterior ya no entra', async () => {
    const sub = 'SUB-CARRERA-RECON';
    const link = await lead(sub);
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-recon', submissionId: sub, occurredAt: iso(400) }), wf())).toBe('accepted');
    expect((await eventsOfOpp('opp-recon'))[0]).toMatchObject({ match: 'exacto', leadLinkId: link });

    await db.update(clientConnections).set({ externalId: LOC_NEW }).where(and(eq(clientConnections.tenantId, t), eq(clientConnections.clientId, c), eq(clientConnections.kind, 'gohighlevel')));
    try {
      // Mismo id de oportunidad y mismo eventId en la subcuenta nueva: no es duplicado ni hereda el lead de la anterior.
      const again = ev({ locationId: LOC_NEW, opportunityId: 'opp-recon', occurredAt: iso(400), eventId: 'evt-recon-mismo' });
      expect(await ingestStageEvent({ ...again, locationId: LOC, eventId: 'evt-recon-mismo' }, wf())).toBe('unauthorized'); // la anterior ya no es del cliente
      expect(await ingestStageEvent(again, wf())).toBe('accepted');
      const fresh = await eventsOfOpp('opp-recon', LOC_NEW);
      expect(fresh).toHaveLength(1);
      expect(fresh[0]).toMatchObject({ match: 'sin_envio', leadLinkId: null });
      expect(fresh[0].opportunityKey).not.toBe(stageOpportunityKey(c, LOC, 'opp-recon'));
      // Pendientes: solo los de la subcuenta conectada ahora.
      expect(await pendingStageOpportunities(t, c, PIPE, ['opp-recon', 'opp-conc-0-x'])).toEqual(['opp-recon']);
      // Evidencia de la subcuenta anterior: ajena.
      const old = await reconcileStageLinks(t, c, [{ locationId: LOC, pipelineId: PIPE, opportunityId: 'opp-recon', submissionIds: [sub], opportunityIds: ['opp-recon'] }]);
      expect(old.items[0].outcome).toBe('subcuenta_ajena');
      // El enlace de la anterior sigue con su único dueño.
      expect(new Set((await eventsOfLink(link)).map((e) => e.opportunityKey))).toEqual(new Set([stageOpportunityKey(c, LOC, 'opp-recon')]));
    } finally {
      await db.update(clientConnections).set({ externalId: LOC }).where(and(eq(clientConnections.tenantId, t), eq(clientConnections.clientId, c), eq(clientConnections.kind, 'gohighlevel')));
    }
  });
});
