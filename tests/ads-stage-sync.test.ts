// ADS-17-SYNC (17 dic 2026): conciliación periódica de eventos de etapa con readGhlOpportunities + reconcileStageLinks,
// enganchada a la purga diaria de leads. Reglas puras y base de datos real del contenedor con dos cuentas de prueba
// sintéticas que se borran al terminar. El lector de GoHighLevel se INYECTA con fixtures; `fetch` falla si alguien lo
// llama: no sale ninguna petición. Cubre interruptor de entorno, calidad, embudo, pendientes, conexión (vigente, única,
// misma cuenta), lectura incompleta (truncada, sin formularios, sin contacto), unicidad de envío y de oportunidad por
// contacto, simulación sin escrituras, aplicación desde la purga, marca intacta, errores sin afectar la purga y un
// informe sin identificadores.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsGhlStageEvents, adsLeadClients, adsLeadLinks, adsLeadSettings, clientConnections, clientLeads, clients, tenants } from '@/lib/db/schema';
import type { StageEvent } from '@/lib/ads/stages/model';
import type { GhlRead } from '@/lib/ads/opportunities/ghl';
import { OppSourceError } from '@/lib/ads/opportunities/ghl';
import type { OppRecord, SubmissionRef } from '@/lib/ads/opportunities/rules';
import { purgeLeadData } from '@/lib/ads/lead-store';
import { ingestStageEvent, saveStageConfig } from '@/lib/ads/stages/store';
import { buildStageLinkEvidence, readCompleteness, syncStageLinks, type StageSyncReader } from '@/lib/ads/stages/sync';

process.env.AUTH_SECRET ??= 'secreto-sintetico-solo-para-pruebas-0001';

const SLUG_A = 'prueba-ads-stage-sync-a';
const SLUG_B = 'prueba-ads-stage-sync-b';
const LOC_A = 'LOCSYNCA01';
const LOC_E = 'LOCSYNCE01';
const LOC_SHARED = 'LOCSYNCSHARED';
const LOC_B = 'LOCSYNCB01';
const PIPE = 'pipe-sync-1';
const PIPE_OTHER = 'pipe-sync-otro';
const STEPS = [
  { id: 'st-reserva', label: 'Reserva', kind: 'step' as const },
  { id: 'st-asiste', label: 'Asiste', kind: 'qualified' as const },
  { id: 'st-compra', label: 'Compra', kind: 'won' as const }
];
const ON = { ADS_GHL_EVENTS_ENABLED: '1' };
const NOW = new Date();
const DAY = 86_400_000;

// --- Fixtures sintéticas --------------------------------------------------------------------------------------------

const rec = (key: string, contactKey: string | null, pipelineId: string | null = PIPE): OppRecord => ({
  key,
  contactKey,
  pipelineId,
  stageId: 'st-reserva',
  stageLabel: null,
  status: 'abierta',
  createdAt: new Date(NOW.getTime() - 5 * DAY),
  stageEnteredAt: null,
  statusChangedAt: null,
  submissionRef: null,
  value: null
});
const sub = (ref: string, contactKey: string | null): SubmissionRef => ({ ref, contactKey, submittedAt: new Date(NOW.getTime() - 5 * DAY) });
const read = (records: OppRecord[], submissions: SubmissionRef[] | null, over: Partial<GhlRead> = {}): GhlRead => ({
  records,
  submissions,
  stageLabels: {},
  truncated: false,
  droppedOtherLocation: 0,
  invalidDates: 0,
  warnings: [],
  ...over
});

/** Lectura «buena» de la subcuenta A: cubre los casos únicos y los que no lo son. */
const goodReadA = (): GhlRead =>
  read(
    [
      rec('opp-sync-1', 'C1'), // único: un envío y una oportunidad → se enlaza
      rec('opp-sync-2', 'C2'), // contacto con dos envíos → no se asocia
      rec('opp-sync-3', 'C3'), // contacto con dos oportunidades (otra en otro embudo) → no se asocia
      rec('opp-sync-3b', 'C3', PIPE_OTHER),
      rec('opp-sync-5', 'C5'), // único, pero el lead aún no está sincronizado
      rec('opp-sync-nopend', 'C9') // sin eventos pendientes: no cuenta
    ],
    [sub('SUB-SYNC-1', 'C1'), sub('SUB-SYNC-2A', 'C2'), sub('SUB-SYNC-2B', 'C2'), sub('SUB-SYNC-3', 'C3'), sub('SUB-SYNC-5', 'C5'), sub('SUB-SYNC-9', 'C9')]
  );

// --- Reglas puras ---------------------------------------------------------------------------------------------------

describe('conciliación periódica · reglas puras', () => {
  it('la lectura solo sirve completa: sin truncar, con formularios y con contacto en todo', () => {
    expect(readCompleteness(goodReadA())).toBeNull();
    expect(readCompleteness(read([], [], { truncated: true }))).toBe('truncado');
    expect(readCompleteness(read([], null))).toBe('formularios_incompletos');
    expect(readCompleteness(read([], [], { warnings: ['Se alcanzó el máximo de páginas de formularios: el cruce puede estar incompleto.'] }))).toBe('formularios_incompletos');
    expect(readCompleteness(read([rec('o1', null)], []))).toBe('datos_incompletos');
    expect(readCompleteness(read([rec('o1', 'C1')], [sub('s1', null)]))).toBe('datos_incompletos');
    expect(readCompleteness({ records: 'x' } as unknown as GhlRead)).toBe('datos_incompletos');
  });

  it('solo hay evidencia con un único envío y una única oportunidad del contacto', () => {
    const r = goodReadA();
    const pending = new Map([[PIPE, new Set(['opp-sync-1', 'opp-sync-2', 'opp-sync-3', 'opp-sync-5'])]]);
    const b = buildStageLinkEvidence({ locationId: LOC_A, records: r.records, submissions: r.submissions!, pending });
    expect(b.pending).toBe(4);
    expect(b.evidence).toEqual([
      { locationId: LOC_A, pipelineId: PIPE, opportunityId: 'opp-sync-1', submissionIds: ['SUB-SYNC-1'], opportunityIds: ['opp-sync-1'] },
      { locationId: LOC_A, pipelineId: PIPE, opportunityId: 'opp-sync-5', submissionIds: ['SUB-SYNC-5'], opportunityIds: ['opp-sync-5'] }
    ]);
    expect(b.skipped).toMatchObject({ envio_no_unico: 1, oportunidad_no_unica: 1, sin_contacto: 0, contacto_ambiguo: 0, id_invalido: 0 });
    // El contacto nunca sale en la evidencia.
    expect(JSON.stringify(b.evidence)).not.toMatch(/"C[0-9]"/);
  });

  it('rechaza contactos ambiguos, sin contacto, sin envío e ids raros; no elige entre candidatas', () => {
    const pending = new Map([[PIPE, new Set(['o-amb', 'o-sin', 'o-nosub', 'mal id', 'o-subraro'])]]);
    const b = buildStageLinkEvidence({
      locationId: LOC_A,
      records: [rec('o-amb', 'CA'), rec('o-amb', 'CB'), rec('o-sin', null), rec('o-nosub', 'CN'), rec('mal id', 'CM'), rec('o-subraro', 'CR')],
      submissions: [sub('s-a', 'CA'), sub('s-b', 'CB'), sub('s-m', 'CM'), sub('con espacio', 'CR')],
      pending
    });
    expect(b.evidence).toEqual([]);
    expect(b.skipped).toEqual({ sin_contacto: 1, contacto_ambiguo: 1, envio_no_unico: 1, oportunidad_no_unica: 0, id_invalido: 2 });
    // Un correo o un teléfono iguales no cuentan: solo el id de contacto (aquí, distintos) — no hay evidencia.
    const none = buildStageLinkEvidence({ locationId: LOC_A, records: [rec('o-x', 'CX')], submissions: [sub('s-y', 'CY')], pending: new Map([[PIPE, new Set(['o-x'])]]) });
    expect(none.evidence).toEqual([]);
    expect(none.skipped.envio_no_unico).toBe(1);
    // Oportunidad pendiente de otro embudo: no se mira.
    const other = buildStageLinkEvidence({ locationId: LOC_A, records: [rec('o-1', 'C1', PIPE_OTHER)], submissions: [sub('s-1', 'C1')], pending: new Map([[PIPE, new Set(['o-1'])]]) });
    expect(other).toMatchObject({ evidence: [], pending: 0 });
  });
});

// --- Base de datos ----------------------------------------------------------------------------------------------------

describe('conciliación periódica · base de datos y purga', () => {
  let tA = '';
  let tB = '';
  let cA = '';
  let cE = '';
  let cX = '';
  let cB = '';
  let cBshared = '';
  let link1 = '';
  const fetchSpy = vi.fn(() => {
    throw new Error('Ninguna petición debe salir en estas pruebas');
  });
  const seen: string[] = [];
  /** Lector inyectado: devuelve la fixture de cada subcuenta y anota a cuál se pidió (sin token). */
  const reader =
    (byLoc: Record<string, () => GhlRead | Promise<GhlRead>>): StageSyncReader =>
    async (conn) => {
      seen.push(conn.locationId);
      const f = byLoc[conn.locationId];
      if (!f) throw new Error('subcuenta no esperada');
      return f();
    };

  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG_A));
    await db.delete(tenants).where(eq(tenants.slug, SLUG_B));
  };
  const connect = (tenantId: string, clientId: string, locationId: string) =>
    db.insert(clientConnections).values({ tenantId, clientId, kind: 'gohighlevel', externalId: locationId, secretEncrypted: 'sin-cifrar-sintetico', secretIv: 'iv-sintetico' });
  const syncLead = async (tenantId: string, clientId: string, externalId: string) => {
    const [l] = await db.insert(clientLeads).values({ tenantId, clientId, provider: 'gohighlevel', externalId, submittedAt: new Date(Date.now() - DAY) }).returning();
    const [k] = await db.insert(adsLeadLinks).values({ tenantId, clientId, leadId: l.id, submittedAt: l.submittedAt, expiresAt: new Date(Date.now() + 300 * DAY) }).returning();
    return k.id;
  };
  const eventsOf = (clientId: string) => db.select().from(adsGhlStageEvents).where(eq(adsGhlStageEvents.clientId, clientId));
  const linkRow = async (id: string) => (await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.id, id)))[0];
  let seq = 0;
  const ev = (locationId: string, opportunityId: string, over: Partial<StageEvent> = {}): StageEvent => ({
    locationId,
    pipelineId: PIPE,
    stageId: 'st-reserva',
    opportunityId,
    contactId: null,
    submissionId: null,
    status: 'open',
    occurredAt: new Date(Date.now() - (900 - ++seq) * 60_000).toISOString(),
    timeSource: 'observed',
    eventId: `evt-sync-${seq}`,
    ...over
  });
  const signed = { kind: 'signed' as const };

  beforeAll(async () => {
    vi.stubGlobal('fetch', fetchSpy);
    await cleanup();
    tA = (await db.insert(tenants).values({ name: 'Prueba Ads sync A', slug: SLUG_A }).returning())[0].id;
    tB = (await db.insert(tenants).values({ name: 'Prueba Ads sync B', slug: SLUG_B }).returning())[0].id;
    cA = (await db.insert(clients).values({ tenantId: tA, name: 'Cliente sync A' }).returning())[0].id;
    cE = (await db.insert(clients).values({ tenantId: tA, name: 'Cliente sync conexión con error' }).returning())[0].id;
    cX = (await db.insert(clients).values({ tenantId: tA, name: 'Cliente sync subcuenta compartida' }).returning())[0].id;
    cB = (await db.insert(clients).values({ tenantId: tB, name: 'Cliente sync B sin consulta legal' }).returning())[0].id;
    cBshared = (await db.insert(clients).values({ tenantId: tB, name: 'Cliente sync B con la subcuenta de X' }).returning())[0].id;
    await connect(tA, cA, LOC_A);
    await connect(tA, cE, LOC_E);
    await connect(tA, cX, LOC_SHARED);
    await connect(tB, cB, LOC_B);
    await db.insert(adsLeadSettings).values({ tenantId: tA, legalDone: true });
    await db.insert(adsLeadClients).values([
      { tenantId: tA, clientId: cA, authorized: true },
      { tenantId: tA, clientId: cE, authorized: true },
      { tenantId: tA, clientId: cX, authorized: true },
      { tenantId: tB, clientId: cB, authorized: true }
    ]);
    for (const [t, c] of [
      [tA, cA],
      [tA, cE],
      [tA, cX],
      [tB, cB]
    ])
      await saveStageConfig(t, c, { pipelineId: PIPE, enabled: true, steps: STEPS }, 0, 'prueba');

    // Eventos pendientes (webhook firmado sin envío).
    expect(await ingestStageEvent(ev(LOC_A, 'opp-sync-1'), signed)).toBe('accepted');
    expect(await ingestStageEvent(ev(LOC_A, 'opp-sync-1', { stageId: 'st-asiste' }), signed)).toBe('accepted');
    expect(await ingestStageEvent(ev(LOC_A, 'opp-sync-2'), signed)).toBe('accepted');
    expect(await ingestStageEvent(ev(LOC_A, 'opp-sync-3'), signed)).toBe('accepted');
    expect(await ingestStageEvent(ev(LOC_A, 'opp-sync-5'), signed)).toBe('accepted');
    expect(await ingestStageEvent(ev(LOC_E, 'opp-sync-e'), signed)).toBe('accepted');
    expect(await ingestStageEvent(ev(LOC_SHARED, 'opp-sync-x'), signed)).toBe('accepted');
    expect(await ingestStageEvent(ev(LOC_B, 'opp-sync-b'), signed)).toBe('accepted');
    // Después: la conexión de cE pasa a error y la subcuenta de cX la conecta también otro cliente de otra cuenta.
    await db.update(clientConnections).set({ status: 'error' }).where(and(eq(clientConnections.tenantId, tA), eq(clientConnections.clientId, cE)));
    await connect(tB, cBshared, LOC_SHARED);
    link1 = await syncLead(tA, cA, 'SUB-SYNC-1');
  });

  afterAll(async () => {
    await cleanup();
    vi.unstubAllGlobals();
  });

  it('apagada (sin ADS_GHL_EVENTS_ENABLED=1): no lee nada y la purga no cambia su resultado', async () => {
    seen.length = 0;
    const off = await syncStageLinks(tA, NOW, { env: {}, reader: reader({}) });
    expect(off.state).toBe('apagado');
    expect(off.clients.candidates).toBe(0);
    const off2 = await syncStageLinks(tA, NOW, { env: { ADS_GHL_EVENTS_ENABLED: 'true' }, reader: reader({}) });
    expect(off2.state).toBe('apagado');
    const p = await purgeLeadData(tA, NOW, { stageLinks: { env: {}, reader: reader({}) } });
    expect(p.stageLinks).toBeUndefined();
    expect(seen).toEqual([]);
  });

  it('simular: puertas por cliente, evidencia única y ninguna escritura', async () => {
    seen.length = 0;
    const r = await syncStageLinks(tA, NOW, { env: ON, reader: reader({ [LOC_A]: goodReadA }) });
    expect(r.state).toBe('ok');
    expect(r.mode).toBe('simular');
    expect(r.clients.candidates).toBe(3);
    expect(r.clients.read).toBe(1);
    expect(r.clients.skipped).toMatchObject({ conexion_con_error: 1, subcuenta_ajena: 1, error: 0 });
    // Solo se pidió la subcuenta del cliente que pasó todas las puertas.
    expect(seen).toEqual([LOC_A]);
    expect(r.pendingOpportunities).toBe(4);
    expect(r.evidenceSkipped).toMatchObject({ envio_no_unico: 1, oportunidad_no_unica: 1 });
    expect(r.evidence).toBe(2);
    expect(r.outcomes).toMatchObject({ enlazado: 1, pendiente_sincronizacion: 1 });
    expect(r.linkedEvents).toBe(2);
    expect((await eventsOf(cA)).every((e) => e.leadLinkId === null)).toBe(true);
    // Informe sin identificadores.
    const out = JSON.stringify(r);
    for (const s of ['opp-sync', 'SUB-SYNC', LOC_A, LOC_E, LOC_SHARED, cA, cE, cX, tA, '"C1"']) expect(out).not.toContain(s);
  });

  it('cuenta sin consulta legal: sin_calidad y no se llama a GoHighLevel', async () => {
    seen.length = 0;
    const r = await syncStageLinks(tB, NOW, { env: ON, reader: reader({ [LOC_B]: () => read([rec('opp-sync-b', 'CB')], [sub('SUB-SYNC-B', 'CB')]) }) });
    expect(r.clients.skipped.sin_calidad).toBe(1);
    expect(r.clients.read).toBe(0);
    expect(seen).toEqual([]);
  });

  it('lecturas incompletas o con error: no se asocia nada', async () => {
    const cases: [StageSyncReader, string][] = [
      [reader({ [LOC_A]: () => ({ ...goodReadA(), truncated: true }) }), 'truncado'],
      [reader({ [LOC_A]: () => ({ ...goodReadA(), submissions: null }) }), 'formularios_incompletos'],
      [reader({ [LOC_A]: () => ({ ...goodReadA(), warnings: ['Se alcanzó el máximo de páginas de formularios: el cruce puede estar incompleto.'] }) }), 'formularios_incompletos'],
      [reader({ [LOC_A]: () => read([...goodReadA().records, rec('opp-sin-contacto', null)], goodReadA().submissions) }), 'datos_incompletos'],
      [
        async () => {
          throw new OppSourceError('sin_permiso', 'sin permiso');
        },
        'sin_permiso'
      ],
      [
        async () => {
          throw new Error('caída con detalle opp-sync-1');
        },
        'error_lectura'
      ]
    ];
    for (const [rd, skip] of cases) {
      const r = await syncStageLinks(tA, NOW, { env: ON, reader: rd, mode: 'aplicar' });
      expect(r.clients.skipped[skip as keyof typeof r.clients.skipped]).toBe(1);
      expect(r.evidence).toBe(0);
      expect(JSON.stringify(r)).not.toContain('opp-sync');
    }
    expect((await eventsOf(cA)).every((e) => e.leadLinkId === null)).toBe(true);
  });

  it('el lector por defecto no usa un secreto ilegible ni sale a la red', async () => {
    const r = await syncStageLinks(tA, NOW, { env: ON, mode: 'aplicar' });
    expect(r.clients.skipped.token_ilegible).toBe(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('desde la purga diaria: aplica una vez, enlaza solo lo único y deja la marca intacta; repetir es inocuo', async () => {
    const before = await linkRow(link1);
    seen.length = 0;
    const p = await purgeLeadData(tA, NOW, { stageLinks: { env: ON, reader: reader({ [LOC_A]: goodReadA }) } });
    expect(seen).toEqual([LOC_A]); // una sola lectura por pasada, no por envío
    expect(p.stageLinks).not.toBe('error');
    const s = p.stageLinks as Exclude<typeof p.stageLinks, 'error' | undefined>;
    expect(s.mode).toBe('aplicar');
    expect(s.outcomes.enlazado).toBe(1);
    expect(s.linkedEvents).toBe(2);
    const rows = await eventsOf(cA);
    const linked = rows.filter((e) => e.leadLinkId === link1);
    expect(linked).toHaveLength(2);
    expect(linked.every((e) => e.match === 'exacto')).toBe(true);
    // Lo no único sigue sin enlace.
    expect(rows.filter((e) => e.leadLinkId === null)).toHaveLength(3);
    expect(await linkRow(link1)).toEqual(before);

    const again = await purgeLeadData(tA, NOW, { stageLinks: { env: ON, reader: reader({ [LOC_A]: goodReadA }) } });
    const s2 = again.stageLinks as Exclude<typeof again.stageLinks, 'error' | undefined>;
    expect(s2.linkedEvents).toBe(0);
    expect(s2.outcomes.enlazado).toBe(0);
  });

  it('tras sincronizar el envío que faltaba, la pasada siguiente lo enlaza', async () => {
    const link5 = await syncLead(tA, cA, 'SUB-SYNC-5');
    const r = await syncStageLinks(tA, NOW, { env: ON, reader: reader({ [LOC_A]: goodReadA }), mode: 'aplicar' });
    expect(r.outcomes.enlazado).toBe(1);
    expect((await eventsOf(cA)).filter((e) => e.leadLinkId === link5).map((e) => e.match)).toEqual(['exacto']);
  });

  it('aislamiento: la evidencia de otra cuenta o de otro cliente no enlaza nada aquí', async () => {
    // Un lector que devolviera datos de la subcuenta A para el cliente B no llega a usarse (sin calidad); y para cA solo
    // se consultan eventos de cA.
    const r = await syncStageLinks(tB, NOW, { env: ON, reader: reader({ [LOC_B]: goodReadA }), mode: 'aplicar' });
    expect(r.linkedEvents).toBe(0);
    expect((await eventsOf(cB)).every((e) => e.leadLinkId === null)).toBe(true);
    expect((await eventsOf(cX)).every((e) => e.leadLinkId === null)).toBe(true);
    expect((await eventsOf(cE)).every((e) => e.leadLinkId === null)).toBe(true);
  });

  it('un fallo de la conciliación no afecta a la purga', async () => {
    const broken = new Proxy({}, { get: () => { throw new Error('entorno roto'); } }) as Record<string, string | undefined>;
    const p = await purgeLeadData(tA, NOW, { stageLinks: { env: broken } });
    expect(p.stageLinks).toBe('error');
    expect(p.stages).toBeDefined();
    expect(typeof p.expired).toBe('number');
  });

  it('no sale ninguna petición y ninguna marca cambia', async () => {
    expect(fetchSpy).not.toHaveBeenCalled();
    const links = await db.select({ stage: adsLeadLinks.stage, stageSource: adsLeadLinks.stageSource }).from(adsLeadLinks).where(eq(adsLeadLinks.tenantId, tA));
    expect(links.every((l) => l.stage === 'nuevo' && l.stageSource === null)).toBe(true);
  });
});
