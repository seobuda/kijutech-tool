// ADS-17-LINKS (17 dic 2026): conciliación de eventos de etapa con su lead de Ads a partir de evidencia única de
// GoHighLevel. Reglas puras y base de datos real del contenedor con dos cuentas de prueba sintéticas que se borran al
// terminar. `fetch` falla si alguien lo llama: no sale ninguna petición. Cubre el caso frecuente (webhook firmado sin
// envío y envío llegado antes de la sincronización de formularios), simulación sin escrituras, aplicación idempotente,
// marca y subida del lead intactas, supresión, conflictos, subcuenta y embudo, autorización, aislamiento entre cuentas y
// clientes e informe sin identificadores.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsGhlStageEvents, adsLeadClients, adsLeadLinks, clientConnections, clientLeads, clients, tenants } from '@/lib/db/schema';
import type { StageEvent } from '@/lib/ads/stages/model';
import { SUPPRESSED } from '@/lib/ads/lead-store';
import { AdsStageError, ingestStageEvent, saveStageConfig } from '@/lib/ads/stages/store';
import {
  STAGE_RECONCILE_MAX_EVIDENCE,
  batchConflicts,
  checkLinkEvidence,
  pendingStageLinkCount,
  pendingStageOpportunities,
  reconcileStageLinks,
  type StageLinkEvidence
} from '@/lib/ads/stages/reconcile';

process.env.AUTH_SECRET ??= 'secreto-sintetico-solo-para-pruebas-0001';

const SLUG_A = 'prueba-ads-concilia-a';
const SLUG_B = 'prueba-ads-concilia-b';
const LOC_A = 'LOCCONCILIAA01';
const LOC_A2 = 'LOCCONCILIAA02';
const LOC_N = 'LOCCONCILIAN01';
const LOC_B = 'LOCCONCILIAB01';
const PIPE = 'pipe-concilia-1';
const PIPE_OFF = 'pipe-concilia-apagado';
const STEPS = [
  { id: 'st-reserva', label: 'Reserva', kind: 'step' as const },
  { id: 'st-asiste', label: 'Asiste', kind: 'qualified' as const },
  { id: 'st-compra', label: 'Compra', kind: 'won' as const }
];
const iso = (minsAgo: number) => new Date(Date.now() - minsAgo * 60_000).toISOString();
let seq = 0;
const ev = (over: Partial<StageEvent> = {}): StageEvent => ({
  locationId: LOC_A,
  pipelineId: PIPE,
  stageId: 'st-reserva',
  opportunityId: 'opp-concilia-1',
  contactId: null,
  submissionId: null,
  status: 'open',
  occurredAt: iso(900 - seq),
  timeSource: 'observed',
  eventId: `evt-concilia-${++seq}`,
  ...over
});
const evidence = (opportunityId: string, submissionId: string, over: Partial<StageLinkEvidence> = {}): StageLinkEvidence => ({
  locationId: LOC_A,
  pipelineId: PIPE,
  opportunityId,
  submissionIds: [submissionId],
  opportunityIds: [opportunityId],
  ...over
});

// --- Reglas puras ---------------------------------------------------------------------------------------------------

describe('conciliación de etapas · reglas puras', () => {
  it('acepta solo evidencia de contrato cerrado y coincidencia única en los dos sentidos', () => {
    expect(checkLinkEvidence(evidence('opp-1', 'sub-1'))).toEqual({ ok: true, value: { locationId: LOC_A, pipelineId: PIPE, opportunityId: 'opp-1', submissionId: 'sub-1' } });
    // Repeticiones de la misma candidata no rompen la unicidad.
    expect(checkLinkEvidence(evidence('opp-1', 'sub-1', { submissionIds: ['sub-1', 'sub-1'] })).ok).toBe(true);
    expect(checkLinkEvidence(evidence('opp-1', 'sub-1', { submissionIds: ['sub-1', 'sub-2'] }))).toEqual({ ok: false, outcome: 'no_unico' });
    expect(checkLinkEvidence(evidence('opp-1', 'sub-1', { opportunityIds: ['opp-1', 'opp-2'] }))).toEqual({ ok: false, outcome: 'no_unico' });
    expect(checkLinkEvidence(evidence('opp-1', 'sub-1', { opportunityIds: ['opp-2'] }))).toEqual({ ok: false, outcome: 'no_unico' });
    expect(checkLinkEvidence(evidence('opp-1', 'sub-1', { submissionIds: [] }))).toEqual({ ok: false, outcome: 'no_unico' });
  });

  it('rechaza como inválida la evidencia mal formada o con datos de más', () => {
    expect(checkLinkEvidence(null)).toEqual({ ok: false, outcome: 'invalido' });
    expect(checkLinkEvidence([])).toEqual({ ok: false, outcome: 'invalido' });
    expect(checkLinkEvidence({ ...evidence('opp-1', 'sub-1'), email: 'persona@correo.test' })).toEqual({ ok: false, outcome: 'invalido' });
    expect(checkLinkEvidence({ ...evidence('opp-1', 'sub-1'), contactId: 'contacto-1' })).toEqual({ ok: false, outcome: 'invalido' });
    expect(checkLinkEvidence(evidence('con espacio', 'sub-1')).ok).toBe(false);
    expect(checkLinkEvidence(evidence('opp-1', 'x'.repeat(129))).ok).toBe(false);
    expect(checkLinkEvidence(evidence('opp-1', 'sub-1', { locationId: '' })).ok).toBe(false);
    expect(checkLinkEvidence({ ...evidence('opp-1', 'sub-1'), submissionIds: 'sub-1' })).toEqual({ ok: false, outcome: 'invalido' });
    expect(checkLinkEvidence(evidence('opp-1', 'sub-1', { submissionIds: Array.from({ length: 21 }, () => 'sub-1') }))).toEqual({ ok: false, outcome: 'invalido' });
  });

  it('el lote marca conflictos como ambiguos y las repeticiones exactas como duplicadas', () => {
    const v = (o: string, s: string, loc = LOC_A, p = PIPE) => ({ locationId: loc, pipelineId: p, opportunityId: o, submissionId: s });
    expect(batchConflicts([v('o1', 's1'), v('o1', 's2'), v('o3', 's3'), null])).toEqual(['ambiguo', 'ambiguo', null, null]);
    expect(batchConflicts([v('o1', 's1'), v('o2', 's1')])).toEqual(['ambiguo', 'ambiguo']);
    expect(batchConflicts([v('o1', 's1'), v('o1', 's1')])).toEqual([null, 'duplicado']);
    // Mismo id en otra subcuenta: no es conflicto (son clientes distintos).
    expect(batchConflicts([v('o1', 's1'), v('o1', 's2', LOC_B)])).toEqual([null, null]);
  });
});

// --- Base de datos ----------------------------------------------------------------------------------------------------

describe('conciliación de etapas · base de datos', () => {
  let tA = '';
  let tB = '';
  let cA = '';
  let cA2 = '';
  let cN = '';
  let cB = '';
  const fetchSpy = vi.fn(() => {
    throw new Error('Ninguna petición debe salir en estas pruebas');
  });

  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG_A));
    await db.delete(tenants).where(eq(tenants.slug, SLUG_B));
  };
  const connect = (tenantId: string, clientId: string, locationId: string) =>
    db.insert(clientConnections).values({ tenantId, clientId, kind: 'gohighlevel', externalId: locationId, secretEncrypted: 'sin-cifrar-sintetico', secretIv: 'iv-sintetico' });
  /** Simula la sincronización de formularios: lead del núcleo + enlace de Ads. */
  const syncLead = async (tenantId: string, clientId: string, externalId: string) => {
    const [l] = await db.insert(clientLeads).values({ tenantId, clientId, provider: 'gohighlevel', externalId, submittedAt: new Date(Date.now() - 86_400_000) }).returning();
    const [k] = await db.insert(adsLeadLinks).values({ tenantId, clientId, leadId: l.id, submittedAt: l.submittedAt, expiresAt: new Date(Date.now() + 300 * 86_400_000) }).returning();
    return k.id;
  };
  const eventsOf = (clientId: string) => db.select().from(adsGhlStageEvents).where(eq(adsGhlStageEvents.clientId, clientId));
  const linkRow = async (id: string) => (await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.id, id)))[0];
  const signed = { kind: 'signed' as const };

  beforeAll(async () => {
    vi.stubGlobal('fetch', fetchSpy);
    await cleanup();
    tA = (await db.insert(tenants).values({ name: 'Prueba Ads concilia A', slug: SLUG_A }).returning())[0].id;
    tB = (await db.insert(tenants).values({ name: 'Prueba Ads concilia B', slug: SLUG_B }).returning())[0].id;
    cA = (await db.insert(clients).values({ tenantId: tA, name: 'Cliente concilia A' }).returning())[0].id;
    cA2 = (await db.insert(clients).values({ tenantId: tA, name: 'Cliente concilia A2' }).returning())[0].id;
    cN = (await db.insert(clients).values({ tenantId: tA, name: 'Cliente concilia sin autorizar' }).returning())[0].id;
    cB = (await db.insert(clients).values({ tenantId: tB, name: 'Cliente concilia B' }).returning())[0].id;
    await connect(tA, cA, LOC_A);
    await connect(tA, cA2, LOC_A2);
    await connect(tA, cN, LOC_N);
    await connect(tB, cB, LOC_B);
    await db.insert(adsLeadClients).values([
      { tenantId: tA, clientId: cA, authorized: true },
      { tenantId: tA, clientId: cA2, authorized: true },
      { tenantId: tA, clientId: cN, authorized: false },
      { tenantId: tB, clientId: cB, authorized: true }
    ]);
    await saveStageConfig(tA, cA, { pipelineId: PIPE, enabled: true, steps: STEPS }, 0, 'prueba');
    await saveStageConfig(tA, cA, { pipelineId: PIPE_OFF, enabled: false, steps: STEPS }, 0, 'prueba');
    await saveStageConfig(tA, cA2, { pipelineId: PIPE, enabled: true, steps: STEPS }, 0, 'prueba');

    // Caso frecuente: webhook firmado sin envío (dos etapas de la misma oportunidad).
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-concilia-1', stageId: 'st-reserva' }), signed)).toBe('accepted');
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-concilia-1', stageId: 'st-asiste' }), signed)).toBe('accepted');
    // Envío que llega antes de que la sincronización cree el lead.
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-concilia-2', submissionId: 'SUB-CONC-2', timeSource: 'exact' }), signed)).toBe('accepted');
    // Oportunidades para supresión y conflicto.
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-concilia-3' }), signed)).toBe('accepted');
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-concilia-4' }), signed)).toBe('accepted');
    // Misma oportunidad (mismo id) en otro cliente de la misma cuenta.
    expect(await ingestStageEvent(ev({ locationId: LOC_A2, opportunityId: 'opp-concilia-1' }), signed)).toBe('accepted');
  });

  afterAll(async () => {
    await cleanup();
    vi.unstubAllGlobals();
  });

  it('los eventos de partida quedan sin enlace (sin_envio y no_encontrado)', async () => {
    const rows = await eventsOf(cA);
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r.leadLinkId === null)).toBe(true);
    expect(rows.filter((r) => r.match === 'no_encontrado')).toHaveLength(1);
    expect(rows.filter((r) => r.match === 'sin_envio')).toHaveLength(4);
    expect(await pendingStageLinkCount(tA, cA)).toEqual({ events: 5, opportunities: 4 });
  });

  it('aislamiento y entrada: otra cuenta, id raro, lista no válida o demasiado grande', async () => {
    await expect(reconcileStageLinks(tB, cA, [evidence('opp-concilia-1', 'SUB-CONC-1')], { mode: 'aplicar' })).rejects.toMatchObject({ userMessage: 'Cliente no encontrado.' });
    await expect(reconcileStageLinks(tA, 'no-es-uuid', [])).rejects.toBeInstanceOf(AdsStageError);
    await expect(reconcileStageLinks(tA, cA, { no: 'lista' })).rejects.toBeInstanceOf(AdsStageError);
    await expect(reconcileStageLinks(tA, cA, Array.from({ length: STAGE_RECONCILE_MAX_EVIDENCE + 1 }, () => evidence('o', 's')))).rejects.toThrow(/Como mucho/);
    await expect(pendingStageOpportunities(tB, cA, PIPE, ['opp-concilia-1'])).rejects.toBeInstanceOf(AdsStageError);
    await expect(pendingStageLinkCount(tB, cA)).rejects.toBeInstanceOf(AdsStageError);
  });

  it('antes de sincronizar el formulario: pendiente_sincronizacion y nada cambia', async () => {
    const r = await reconcileStageLinks(tA, cA, [evidence('opp-concilia-1', 'SUB-CONC-1')], { mode: 'aplicar' });
    expect(r.items).toEqual([{ index: 0, outcome: 'pendiente_sincronizacion', events: 0 }]);
    expect((await eventsOf(cA)).every((r) => r.leadLinkId === null)).toBe(true);
  });

  it('tras sincronizar: simular no escribe; aplicar enlaza sin tocar la marca ni la subida; repetir es inocuo', async () => {
    const link1 = await syncLead(tA, cA, 'SUB-CONC-1');
    const before = await linkRow(link1);

    const sim = await reconcileStageLinks(tA, cA, [evidence('opp-concilia-1', 'SUB-CONC-1')]);
    expect(sim.mode).toBe('simular');
    expect(sim.items).toEqual([{ index: 0, outcome: 'enlazado', events: 2 }]);
    expect(sim.linkedEvents).toBe(2);
    expect((await eventsOf(cA)).every((r) => r.leadLinkId === null)).toBe(true);

    const app = await reconcileStageLinks(tA, cA, [evidence('opp-concilia-1', 'SUB-CONC-1')], { mode: 'aplicar' });
    expect(app.items).toEqual([{ index: 0, outcome: 'enlazado', events: 2 }]);
    expect(app.outcomes.enlazado).toBe(1);
    const linked = (await eventsOf(cA)).filter((r) => r.leadLinkId === link1);
    expect(linked).toHaveLength(2);
    expect(linked.every((r) => r.match === 'exacto')).toBe(true);
    // La fila del lead (marca, origen de la marca, clic, consentimiento…) queda idéntica.
    expect(await linkRow(link1)).toEqual(before);

    const again = await reconcileStageLinks(tA, cA, [evidence('opp-concilia-1', 'SUB-CONC-1')], { mode: 'aplicar' });
    expect(again.items).toEqual([{ index: 0, outcome: 'ya_enlazado', events: 0 }]);
    expect(again.linkedEvents).toBe(0);
  });

  it('el envío que llegó antes de la sincronización se enlaza con la evidencia', async () => {
    const link2 = await syncLead(tA, cA, 'SUB-CONC-2');
    const r = await reconcileStageLinks(tA, cA, [evidence('opp-concilia-2', 'SUB-CONC-2')], { mode: 'aplicar' });
    expect(r.items).toEqual([{ index: 0, outcome: 'enlazado', events: 1 }]);
    const rows = (await eventsOf(cA)).filter((x) => x.leadLinkId === link2);
    expect(rows.map((x) => x.match)).toEqual(['exacto']);
  });

  it('respeta la supresión: un lead suprimido no se enlaza', async () => {
    const sup = await syncLead(tA, cA, 'SUB-CONC-SUP');
    await db.update(adsLeadLinks).set({ stageSource: SUPPRESSED }).where(eq(adsLeadLinks.id, sup));
    const before = await linkRow(sup);
    const r = await reconcileStageLinks(tA, cA, [evidence('opp-concilia-3', 'SUB-CONC-SUP')], { mode: 'aplicar' });
    expect(r.items).toEqual([{ index: 0, outcome: 'suprimido', events: 0 }]);
    expect((await eventsOf(cA)).some((x) => x.leadLinkId === sup)).toBe(false);
    expect(await linkRow(sup)).toEqual(before);
  });

  it('no elige entre dos: el lead ya enlazado a otra oportunidad da ambiguo y no se toca', async () => {
    const r = await reconcileStageLinks(tA, cA, [evidence('opp-concilia-4', 'SUB-CONC-1')], { mode: 'aplicar' });
    expect(r.items).toEqual([{ index: 0, outcome: 'ambiguo', events: 0 }]);
    // La oportunidad ya enlazada a un lead no se reengancha a otro.
    await syncLead(tA, cA, 'SUB-CONC-OTRO');
    const r2 = await reconcileStageLinks(tA, cA, [evidence('opp-concilia-1', 'SUB-CONC-OTRO')], { mode: 'aplicar' });
    expect(r2.items[0].outcome).toBe('ambiguo');
    const opp4 = (await eventsOf(cA)).filter((x) => x.leadLinkId === null && x.match === 'sin_envio');
    expect(opp4.length).toBeGreaterThan(0);
  });

  it('puertas de subcuenta, embudo, unicidad y lote; el informe no lleva identificadores', async () => {
    await syncLead(tA, cA, 'SUB-CONC-4');
    const input: unknown[] = [
      evidence('opp-concilia-4', 'SUB-CONC-4', { locationId: LOC_A2 }), // subcuenta de otro cliente
      evidence('opp-concilia-4', 'SUB-CONC-4', { locationId: 'LOCDESCONOCIDA' }), // subcuenta de nadie
      evidence('opp-concilia-4', 'SUB-CONC-P1', { pipelineId: 'pipe-inexistente' }),
      evidence('opp-concilia-4', 'SUB-CONC-P2', { pipelineId: PIPE_OFF }), // embudo apagado
      evidence('opp-concilia-4', 'SUB-CONC-4', { submissionIds: ['SUB-CONC-4', 'SUB-CONC-X'] }), // GoHighLevel no es único
      { ...evidence('opp-concilia-4', 'SUB-CONC-4'), phone: '600000000' }, // datos de más
      evidence('opp-x-1', 'SUB-X'), // conflicto dentro del lote…
      evidence('opp-x-2', 'SUB-X'), // …mismo envío para dos oportunidades
      evidence('opp-desconocida', 'SUB-CONC-NADA') // sin eventos
    ];
    const r = await reconcileStageLinks(tA, cA, input);
    expect(r.items.map((i) => i.outcome)).toEqual(['subcuenta_ajena', 'subcuenta_ajena', 'embudo_no_configurado', 'embudo_no_configurado', 'no_unico', 'invalido', 'ambiguo', 'ambiguo', 'sin_eventos']);
    expect(r.received).toBe(input.length);
    expect(Object.values(r.outcomes).reduce((a, b) => a + b, 0)).toBe(input.length);
    const out = JSON.stringify(r);
    for (const secret of ['opp-concilia', 'SUB-CONC', 'SUB-X', LOC_A, LOC_A2, '600000000', cA]) expect(out).not.toContain(secret);

    // Lote con duplicado exacto: la primera se concilia, la repetición no cuenta dos veces.
    const d = await reconcileStageLinks(tA, cA, [evidence('opp-concilia-4', 'SUB-CONC-4'), evidence('opp-concilia-4', 'SUB-CONC-4')], { mode: 'aplicar' });
    expect(d.items.map((i) => i.outcome)).toEqual(['enlazado', 'duplicado']);
    expect(d.linkedEvents).toBe(1);
  });

  it('cliente sin autorización: todo no_autorizado y sin escrituras', async () => {
    const r = await reconcileStageLinks(tA, cN, [evidence('opp-concilia-1', 'SUB-CONC-1', { locationId: LOC_N })], { mode: 'aplicar' });
    expect(r.items).toEqual([{ index: 0, outcome: 'no_autorizado', events: 0 }]);
  });

  it('otro cliente de la misma cuenta: mismo id de oportunidad, eventos separados; no usa leads ajenos', async () => {
    // El envío SUB-CONC-1 es de cA: para cA2 no existe aunque la evidencia lo nombre.
    const r = await reconcileStageLinks(tA, cA2, [evidence('opp-concilia-1', 'SUB-CONC-1', { locationId: LOC_A2 })], { mode: 'aplicar' });
    expect(r.items).toEqual([{ index: 0, outcome: 'pendiente_sincronizacion', events: 0 }]);
    const own = await syncLead(tA, cA2, 'SUB-CONC-A2');
    const r2 = await reconcileStageLinks(tA, cA2, [evidence('opp-concilia-1', 'SUB-CONC-A2', { locationId: LOC_A2 })], { mode: 'aplicar' });
    expect(r2.items).toEqual([{ index: 0, outcome: 'enlazado', events: 1 }]);
    expect((await eventsOf(cA2)).map((x) => x.leadLinkId)).toEqual([own]);
    // Los de cA siguen con su propio enlace.
    expect((await eventsOf(cA)).some((x) => x.leadLinkId === own)).toBe(false);
  });

  it('pendientes: solo devuelve un subconjunto de lo que se pregunta y cuenta sin identificadores', async () => {
    expect(await pendingStageOpportunities(tA, cA, PIPE, ['opp-concilia-1', 'opp-concilia-3', 'opp-nueva', 'mal id'])).toEqual(['opp-concilia-3']);
    expect(await pendingStageOpportunities(tA, cA, PIPE_OFF, ['opp-concilia-3'])).toEqual([]);
    expect(await pendingStageOpportunities(tA, cA, PIPE, [])).toEqual([]);
    expect(await pendingStageLinkCount(tA, cA)).toEqual({ events: 1, opportunities: 1 });
  });

  it('no sale ninguna petición y los enlaces del cliente siguen sin marca nueva', async () => {
    expect(fetchSpy).not.toHaveBeenCalled();
    const links = await db.select({ stage: adsLeadLinks.stage, stageSource: adsLeadLinks.stageSource }).from(adsLeadLinks).where(and(eq(adsLeadLinks.tenantId, tA), eq(adsLeadLinks.clientId, cA)));
    expect(links.every((l) => l.stage === 'nuevo' && (l.stageSource === null || l.stageSource === SUPPRESSED))).toBe(true);
  });
});
