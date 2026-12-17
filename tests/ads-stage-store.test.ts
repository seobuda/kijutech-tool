// ADS-17-STORE (17 dic 2026): almacén de etapas de GoHighLevel en Ads. Reglas puras y base de datos real del contenedor
// con dos cuentas de prueba sintéticas que se borran al terminar. No sale ninguna petición: `fetch` se sustituye por uno
// que falla si alguien lo llama. Cubre: puertas de la ingesta (subcuenta única, secreto, autorización, embudo, etapa,
// fechas), idempotencia y anti-reenvío (también en paralelo), enlace exacto con el lead sin tocar su marca, supresión,
// ambigüedad, datos pseudónimos, secreto solo como hash con rotación y revocación, aislamiento entre cuentas y clientes,
// informe sin identificadores, simulador sin escrituras, retención y borrado.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsGhlStageConfigs, adsGhlStageEvents, adsGhlStageSecrets, adsLeadClients, adsLeadLinks, clientConnections, clientLeads, clients, tenants } from '@/lib/db/schema';
import type { StageEvent } from '@/lib/ads/stages/model';
import {
  AdsStageError,
  checkStageEvent,
  deleteClientStageEvents,
  deleteStageConfig,
  enableGateErrors,
  getStageView,
  hashStageSecret,
  ingestStageEvent,
  newStageSecret,
  normalizeStageConfig,
  pseudonym,
  purgeStageEvents,
  revokeStageSecret,
  rotateStageSecret,
  safeActor,
  sameHash,
  saveStageConfig,
  simulateStages,
  stageOpportunityKey,
  stageReportFor,
  syntheticStageEvents
} from '@/lib/ads/stages/store';

process.env.AUTH_SECRET ??= 'secreto-sintetico-solo-para-pruebas-0001';

const SLUG_A = 'prueba-ads-etapas-a';
const SLUG_B = 'prueba-ads-etapas-b';
const LOC_A = 'LOCETAPASA01';
const LOC_A2 = 'LOCETAPASA02';
const LOC_B = 'LOCETAPASB01';
const LOC_DUP = 'LOCETAPASDUP1';
const PIPE = 'pipe-sintetico-1';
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
  opportunityId: 'opp-sintetica-1',
  contactId: 'contacto-sintetico-1',
  submissionId: null,
  status: 'open',
  occurredAt: iso(600 - seq),
  timeSource: 'exact',
  eventId: `evt-sintetico-${++seq}`,
  ...over
});

// --- Reglas puras ---------------------------------------------------------------------------------------------------

describe('etapas · reglas puras', () => {
  it('normaliza y valida la configuración con mensajes en castellano', () => {
    const ok = normalizeStageConfig({ pipelineId: ` ${PIPE} `, enabled: true, steps: STEPS.map((s) => ({ ...s, label: ` ${s.label} ` })) });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.config.pipelineId).toBe(PIPE);
    const bad = normalizeStageConfig({ pipelineId: 'con espacios', enabled: true, steps: [STEPS[0], STEPS[0], { id: 'x', label: '', kind: 'otra' }] });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.join(' ')).toMatch(/embudo/);
      expect(bad.errors.join(' ')).toMatch(/repetido/);
      expect(bad.errors.join(' ')).toMatch(/tipo no válido/);
    }
    expect(normalizeStageConfig(null).ok).toBe(false);
    expect(normalizeStageConfig({ pipelineId: PIPE, enabled: 'sí', steps: STEPS }).ok).toBe(false);
    expect(normalizeStageConfig({ pipelineId: PIPE, enabled: true, steps: [] }).ok).toBe(false);
    expect(normalizeStageConfig({ pipelineId: PIPE, enabled: true, steps: [...STEPS, { id: 'st-otra', label: 'Otra', kind: 'won' }] }).ok).toBe(false);
  });

  it('encender exige conexión, autorización y una etapa cualificada o de venta; apagado se guarda siempre', () => {
    const on = { pipelineId: PIPE, enabled: true, steps: [STEPS[0]] };
    expect(enableGateErrors(on, { connected: false, authorized: false })).toHaveLength(3);
    expect(enableGateErrors({ ...on, steps: STEPS }, { connected: true, authorized: true })).toEqual([]);
    expect(enableGateErrors({ ...on, enabled: false }, { connected: false, authorized: false })).toEqual([]);
  });

  it('comprueba el evento sin inventar fechas', () => {
    const now = new Date();
    expect(checkStageEvent(ev(), now).ok).toBe(true);
    expect(checkStageEvent(ev({ status: 'WON' }), now)).toMatchObject({ ok: true, status: 'won' });
    expect(checkStageEvent(ev({ status: 'raro' }), now).ok).toBe(false);
    expect(checkStageEvent(ev({ occurredAt: '' }), now).ok).toBe(false);
    expect(checkStageEvent(ev({ occurredAt: '2026-12-17T10:00:00' }), now).ok).toBe(false); // sin zona
    expect(checkStageEvent(ev({ occurredAt: new Date(now.getTime() + 10 * 60_000).toISOString() }), now).ok).toBe(false);
    expect(checkStageEvent(ev({ occurredAt: new Date(now.getTime() - 181 * 86_400_000).toISOString() }), now).ok).toBe(false);
    expect(checkStageEvent(ev({ opportunityId: 'con espacio' }), now).ok).toBe(false);
    expect(checkStageEvent(ev({ submissionId: 'x'.repeat(129) }), now).ok).toBe(false);
    expect(checkStageEvent(ev({ timeSource: 'otro' as 'exact' }), now).ok).toBe(false);
    expect(checkStageEvent(null as unknown as StageEvent, now).ok).toBe(false);
  });

  it('pseudónimos estables, distintos por cliente; secreto con el formato de la ruta y comparación por hash', () => {
    const a = pseudonym('opp', 'cliente-1', 'opp-1');
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(pseudonym('opp', 'cliente-1', 'opp-1')).toBe(a);
    expect(pseudonym('opp', 'cliente-2', 'opp-1')).not.toBe(a);
    const s = newStageSecret();
    expect(s).toMatch(/^[A-Za-z0-9_-]{32,256}$/);
    expect(newStageSecret()).not.toBe(s);
    expect(sameHash(hashStageSecret(s), hashStageSecret(s))).toBe(true);
    expect(sameHash(hashStageSecret(s), hashStageSecret(`${s}x`))).toBe(false);
    expect(sameHash('zz', hashStageSecret(s))).toBe(false);
    // La clave de la oportunidad lleva la subcuenta: la misma id en otra subcuenta del mismo cliente no se mezcla.
    expect(stageOpportunityKey('cliente-1', 'LOC1', 'opp-1')).not.toBe(stageOpportunityKey('cliente-1', 'LOC2', 'opp-1'));
    expect(stageOpportunityKey('cliente-1', 'LOC1', 'opp-1')).toBe(stageOpportunityKey('cliente-1', 'LOC1', 'opp-1'));
  });

  it('la autoría nunca guarda ni devuelve un correo', () => {
    expect(safeActor('Ana Pérez')).toBe('Ana Pérez');
    expect(safeActor('ana@correo.test')).toBe('Persona del equipo');
    expect(safeActor('  ')).toBeNull();
    expect(safeActor(null)).toBeNull();
    expect(safeActor('x'.repeat(200))).toHaveLength(120);
  });

  it('los eventos sintéticos son deterministas, llevan prefijo SIM y un reintento', () => {
    const now = new Date('2026-12-17T10:00:00Z');
    const a = syntheticStageEvents({ pipelineId: PIPE, enabled: true, steps: STEPS }, now);
    expect(a).toEqual(syntheticStageEvents({ pipelineId: PIPE, enabled: true, steps: STEPS }, now));
    expect(a.every((e) => e.opportunityId.startsWith('SIM-') && e.contactId === null && e.submissionId === null)).toBe(true);
    expect(new Set(a.map((e) => e.eventId)).size).toBe(a.length - 1);
  });
});

// --- Base de datos ----------------------------------------------------------------------------------------------------

describe('etapas · almacén (base de datos)', () => {
  let tA = '';
  let tB = '';
  let cA = '';
  let cA2 = '';
  let cB = '';
  let cDup1 = '';
  let cDup2 = '';
  let linkA = '';
  let linkSup = '';
  let secretA = '';
  let secretB = '';
  let versionA = 0;
  const fetchSpy = vi.fn(() => {
    throw new Error('Ninguna petición debe salir en estas pruebas');
  });

  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG_A));
    await db.delete(tenants).where(eq(tenants.slug, SLUG_B));
  };
  const connect = (tenantId: string, clientId: string, locationId: string) =>
    db.insert(clientConnections).values({ tenantId, clientId, kind: 'gohighlevel', externalId: locationId, secretEncrypted: 'sin-cifrar-sintetico', secretIv: 'iv-sintetico' });
  const lead = async (tenantId: string, clientId: string, externalId: string) => {
    const [l] = await db.insert(clientLeads).values({ tenantId, clientId, provider: 'gohighlevel', externalId, submittedAt: new Date(Date.now() - 86_400_000) }).returning();
    const [k] = await db.insert(adsLeadLinks).values({ tenantId, clientId, leadId: l.id, submittedAt: l.submittedAt, expiresAt: new Date(Date.now() + 300 * 86_400_000) }).returning();
    return k.id;
  };
  const eventsOf = (clientId: string) => db.select().from(adsGhlStageEvents).where(eq(adsGhlStageEvents.clientId, clientId));
  const wf = (secret: string) => ({ kind: 'workflow' as const, secret });

  beforeAll(async () => {
    vi.stubGlobal('fetch', fetchSpy);
    await cleanup();
    tA = (await db.insert(tenants).values({ name: 'Prueba Ads etapas A', slug: SLUG_A }).returning())[0].id;
    tB = (await db.insert(tenants).values({ name: 'Prueba Ads etapas B', slug: SLUG_B }).returning())[0].id;
    cA = (await db.insert(clients).values({ tenantId: tA, name: 'Cliente etapas A' }).returning())[0].id;
    cA2 = (await db.insert(clients).values({ tenantId: tA, name: 'Cliente etapas A2 (sin autorizar)' }).returning())[0].id;
    cB = (await db.insert(clients).values({ tenantId: tB, name: 'Cliente etapas B' }).returning())[0].id;
    cDup1 = (await db.insert(clients).values({ tenantId: tA, name: 'Cliente subcuenta repetida 1' }).returning())[0].id;
    cDup2 = (await db.insert(clients).values({ tenantId: tB, name: 'Cliente subcuenta repetida 2' }).returning())[0].id;
    await connect(tA, cA, LOC_A);
    await connect(tA, cA2, LOC_A2);
    await connect(tB, cB, LOC_B);
    await connect(tA, cDup1, LOC_DUP);
    await connect(tB, cDup2, LOC_DUP);
    await db.insert(adsLeadClients).values([
      { tenantId: tA, clientId: cA, authorized: true },
      { tenantId: tB, clientId: cB, authorized: true },
      { tenantId: tA, clientId: cDup1, authorized: true },
      { tenantId: tB, clientId: cDup2, authorized: true }
    ]);
    linkA = await lead(tA, cA, 'SUB-SINT-1');
    linkSup = await lead(tA, cA, 'SUB-SINT-SUP');
    await db.update(adsLeadLinks).set({ stageSource: 'suprimid' }).where(eq(adsLeadLinks.id, linkSup));
  });

  afterAll(async () => {
    await cleanup();
    vi.unstubAllGlobals();
  });

  it('guarda la configuración con validación, puertas y versión', async () => {
    await expect(saveStageConfig(tA, cA, { pipelineId: 'mal id', enabled: true, steps: STEPS }, 0, 'prueba')).rejects.toBeInstanceOf(AdsStageError);
    await expect(saveStageConfig(tA, cA2, { pipelineId: PIPE, enabled: true, steps: STEPS }, 0, 'prueba')).rejects.toThrow(/autorizados/);
    expect((await saveStageConfig(tA, cA2, { pipelineId: PIPE, enabled: false, steps: STEPS }, 0, 'prueba')).version).toBe(1);
    expect((await saveStageConfig(tA, cA, { pipelineId: PIPE, enabled: false, steps: STEPS }, 0, 'prueba')).version).toBe(1);
    await expect(saveStageConfig(tA, cA, { pipelineId: PIPE, enabled: true, steps: STEPS }, 0, 'prueba')).rejects.toThrow(/ya existe/);
    versionA = (await saveStageConfig(tA, cA, { pipelineId: PIPE, enabled: true, steps: STEPS }, 1, 'prueba')).version;
    expect(versionA).toBe(2);
    await expect(saveStageConfig(tA, cA, { pipelineId: PIPE, enabled: true, steps: STEPS }, 1, 'prueba')).rejects.toThrow(/recarga/);
    await saveStageConfig(tB, cB, { pipelineId: PIPE, enabled: true, steps: STEPS }, 0, 'prueba');
    await saveStageConfig(tA, cDup1, { pipelineId: PIPE, enabled: true, steps: STEPS }, 0, 'prueba');
    // Otra cuenta no puede tocar este cliente.
    await expect(saveStageConfig(tB, cA, { pipelineId: 'otro', enabled: false, steps: STEPS }, 0, 'prueba')).rejects.toThrow(/Cliente no encontrado/);
  });

  it('el secreto solo se guarda como hash, se muestra una vez y la vista no lo lleva', async () => {
    secretA = (await rotateStageSecret(tA, cA, 'prueba')).secret;
    secretB = (await rotateStageSecret(tB, cB, 'prueba')).secret;
    await rotateStageSecret(tA, cDup1, 'prueba');
    const rows = await db.select().from(adsGhlStageSecrets).where(eq(adsGhlStageSecrets.clientId, cA));
    expect(rows).toHaveLength(1);
    expect(rows[0].secretHash).toBe(hashStageSecret(secretA));
    expect(JSON.stringify(rows)).not.toContain(secretA);
    const view = await getStageView(tA, cA);
    expect(view.state).toBe('activo');
    expect(view.secret.active).toBe(true);
    const json = JSON.stringify(view);
    for (const s of [secretA, rows[0].secretHash, LOC_A]) expect(json).not.toContain(s);
    await expect(getStageView(tB, cA)).rejects.toThrow(/Cliente no encontrado/);
    await expect(rotateStageSecret(tA, '00000000-0000-0000-0000-000000000000', 'prueba')).rejects.toBeInstanceOf(AdsStageError);
    // Filas antiguas con un correo como autoría: la vista (que ve un lector) no lo devuelve.
    await db.update(adsGhlStageConfigs).set({ updatedBy: 'admin.antiguo@correo.test' }).where(eq(adsGhlStageConfigs.clientId, cA));
    await db.update(adsGhlStageSecrets).set({ createdBy: 'admin.antiguo@correo.test' }).where(eq(adsGhlStageSecrets.clientId, cA));
    const masked = await getStageView(tA, cA);
    expect(JSON.stringify(masked)).not.toContain('@');
    expect(masked.secret.createdBy).toBe('Persona del equipo');
    // Al escribir tampoco se guarda: rotar con un correo como autor (crea y revoca) deja la etiqueta neutra.
    await rotateStageSecret(tA, cA, 'otra.persona@correo.test');
    secretA = (await rotateStageSecret(tA, cA, 'otra.persona@correo.test')).secret;
    const all = await db.select().from(adsGhlStageSecrets).where(eq(adsGhlStageSecrets.clientId, cA));
    expect(JSON.stringify(all)).not.toContain('otra.persona');
    expect(all.filter((r) => r.createdBy === 'Persona del equipo' || r.revokedBy === 'Persona del equipo').length).toBeGreaterThanOrEqual(2);
  });

  it('autenticación: secreto de otro cliente, subcuenta repetida o desconocida no pasan', async () => {
    expect(await ingestStageEvent(ev(), wf(secretB))).toBe('unauthorized');
    expect(await ingestStageEvent(ev(), wf('corto'))).toBe('unauthorized');
    expect(await ingestStageEvent(ev(), { kind: 'otro' } as never)).toBe('unauthorized');
    expect(await ingestStageEvent(ev({ locationId: LOC_DUP }), wf(secretA))).toBe('unauthorized');
    expect(await ingestStageEvent(ev({ locationId: LOC_DUP }), { kind: 'signed' })).toBe('ignored');
    expect(await ingestStageEvent(ev({ locationId: 'LOCNOEXISTE1' }), { kind: 'signed' })).toBe('ignored');
    expect(await ingestStageEvent(ev({ locationId: 'mal id' }), wf(secretA))).toBe('unauthorized');
    expect(await eventsOf(cA)).toHaveLength(0);
    expect(await eventsOf(cDup1)).toHaveLength(0);
  });

  it('puertas de calidad: cliente sin autorizar, embudo apagado u otro, etapa desconocida y fechas', async () => {
    const s2 = (await rotateStageSecret(tA, cA2, 'prueba')).secret;
    expect(await ingestStageEvent(ev({ locationId: LOC_A2 }), wf(s2))).toBe('ignored'); // sin autorizar y apagado
    expect(await ingestStageEvent(ev({ pipelineId: 'pipe-otro' }), wf(secretA))).toBe('ignored');
    expect(await ingestStageEvent(ev({ stageId: 'st-desconocida' }), wf(secretA))).toBe('ignored');
    expect(await ingestStageEvent(ev({ status: 'raro' }), wf(secretA))).toBe('ignored');
    expect(await ingestStageEvent(ev({ occurredAt: new Date(Date.now() + 3_600_000).toISOString() }), wf(secretA))).toBe('ignored');
    expect(await ingestStageEvent(ev({ occurredAt: 'ayer' }), wf(secretA))).toBe('ignored');
    expect(await eventsOf(cA)).toHaveLength(0);
  });

  it('acepta, enlaza por envío exacto sin tocar la marca del lead y guarda solo claves pseudónimas', async () => {
    const e = ev({ submissionId: 'SUB-SINT-1', opportunityId: 'opp-sintetica-1', occurredAt: iso(500) });
    expect(await ingestStageEvent(e, wf(secretA))).toBe('accepted');
    const [row] = await eventsOf(cA);
    expect(row.match).toBe('exacto');
    expect(row.leadLinkId).toBe(linkA);
    expect(row.authKind).toBe('workflow');
    expect(row.timeSource).toBe('exact');
    expect(row.occurredAt.toISOString()).toBe(e.occurredAt);
    const json = JSON.stringify(row);
    for (const raw of [LOC_A, 'opp-sintetica-1', 'contacto-sintetico-1', 'SUB-SINT-1', e.eventId!]) expect(json).not.toContain(raw);
    const [link] = await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.id, linkA));
    expect(link.stage).toBe('nuevo');
    expect(link.stageSource).toBeNull();
  });

  it('idempotencia y anti-reenvío: mismo eventId, mismo contenido o mismo estado que el anterior', async () => {
    const base = ev({ opportunityId: 'opp-sintetica-2', occurredAt: iso(400) });
    expect(await ingestStageEvent(base, wf(secretA))).toBe('accepted');
    expect(await ingestStageEvent(base, wf(secretA))).toBe('duplicate');
    expect(await ingestStageEvent({ ...base, eventId: 'evt-otro-id' }, wf(secretA))).toBe('duplicate');
    expect(await ingestStageEvent({ ...base, eventId: 'evt-reenvio-tarde', occurredAt: iso(390) }, wf(secretA))).toBe('duplicate');
    expect(await ingestStageEvent({ ...base, eventId: null, occurredAt: iso(380), timeSource: 'observed' }, { kind: 'signed' })).toBe('duplicate');
    // Un cambio real sí entra (y hereda el enlace si lo hay: aquí no hay).
    expect(await ingestStageEvent({ ...base, stageId: 'st-asiste', eventId: 'evt-avance', occurredAt: iso(370) }, wf(secretA))).toBe('accepted');
    // Sin eventId (firmado): entra y queda con hora observada.
    expect(await ingestStageEvent({ ...base, stageId: 'st-compra', status: 'won', eventId: null, occurredAt: iso(1), timeSource: 'observed' }, { kind: 'signed' })).toBe('accepted');
    const rows = (await eventsOf(cA)).filter((r) => r.opportunityKey === stageOpportunityKey(cA, LOC_A, 'opp-sintetica-2'));
    expect(rows.map((r) => r.match)).toEqual(['sin_envio', 'sin_envio', 'sin_envio']);
  });

  it('en paralelo, el mismo evento se guarda una sola vez', async () => {
    const e = ev({ opportunityId: 'opp-sintetica-paralela', occurredAt: iso(300) });
    const results = await Promise.all(Array.from({ length: 6 }, () => ingestStageEvent(e, wf(secretA))));
    expect(results.filter((r) => r === 'accepted')).toHaveLength(1);
    expect(results.filter((r) => r === 'duplicate')).toHaveLength(5);
  });

  it('enlace heredado, ambigüedad, envío no encontrado y lead suprimido', async () => {
    // Heredado: la oportunidad 1 ya está enlazada por su envío.
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-sintetica-1', stageId: 'st-asiste', occurredAt: iso(250) }), wf(secretA))).toBe('accepted');
    // Otra oportunidad con el mismo envío: no se atribuye.
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-sintetica-3', submissionId: 'SUB-SINT-1', occurredAt: iso(240) }), wf(secretA))).toBe('accepted');
    // Envío que no existe.
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-sintetica-4', submissionId: 'SUB-NO-EXISTE', occurredAt: iso(230) }), wf(secretA))).toBe('accepted');
    // Lead suprimido: ni se guarda.
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-sintetica-5', submissionId: 'SUB-SINT-SUP', occurredAt: iso(220) }), wf(secretA))).toBe('ignored');
    const by = async (opp: string) => (await eventsOf(cA)).filter((r) => r.opportunityKey === stageOpportunityKey(cA, LOC_A, opp));
    expect((await by('opp-sintetica-1')).map((r) => [r.match, r.leadLinkId]).sort()).toEqual([['exacto', linkA], ['heredado', linkA]]);
    expect((await by('opp-sintetica-3'))[0]).toMatchObject({ match: 'ambiguo', leadLinkId: null });
    expect((await by('opp-sintetica-4'))[0]).toMatchObject({ match: 'no_encontrado', leadLinkId: null });
    expect(await by('opp-sintetica-5')).toHaveLength(0);
    // La marca del lead sigue igual.
    expect((await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.id, linkA)))[0].stage).toBe('nuevo');
  });

  it('aislamiento: el mismo id de oportunidad en otro cliente no se mezcla', async () => {
    expect(await ingestStageEvent(ev({ locationId: LOC_B, opportunityId: 'opp-sintetica-1', occurredAt: iso(500) }), wf(secretB))).toBe('accepted');
    const [b] = await eventsOf(cB);
    expect(b.tenantId).toBe(tB);
    expect(b.opportunityKey).not.toBe(stageOpportunityKey(cA, LOC_A, 'opp-sintetica-1'));
    expect(b.opportunityKey).toBe(stageOpportunityKey(cB, LOC_B, 'opp-sintetica-1'));
    expect(b.match).toBe('sin_envio');
  });

  it('el informe agrupa sin identificadores y respeta la cuenta', async () => {
    const r = await stageReportFor(tA, cA, PIPE, 30);
    expect(r.matches.events).toBe((await eventsOf(cA)).length);
    expect(r.matches.exacto).toBe(1);
    expect(r.matches.ambiguo).toBe(1);
    expect(r.report.blocked).toBeNull();
    expect(r.report.opportunities).toBeGreaterThanOrEqual(5);
    expect(r.report.outcome.won).toBeGreaterThanOrEqual(1);
    const json = JSON.stringify(r);
    for (const raw of [LOC_A, 'opp-sintetica', 'SUB-SINT', 'contacto-sintetico', stageOpportunityKey(cA, LOC_A, 'opp-sintetica-1')]) expect(json).not.toContain(raw);
    await expect(stageReportFor(tB, cA, PIPE)).rejects.toThrow(/Cliente no encontrado/);
    await expect(stageReportFor(tA, cA, 'pipe-sin-configurar')).rejects.toThrow(/no está configurado/);
  });

  it('el simulador no escribe y valida lo propuesto', async () => {
    const before = (await db.select().from(adsGhlStageEvents)).length;
    const demo = await simulateStages(tA, cA);
    expect(demo.mode).toBe('demo');
    expect(demo.report.opportunities).toBeGreaterThan(5);
    const saved = await simulateStages(tA, cA, { pipelineId: PIPE });
    expect(saved.mode).toBe('guardado');
    expect(saved.report.input.duplicates).toBe(1);
    const proposed = await simulateStages(tA, cA2, { proposed: { pipelineId: 'pipe-propuesto', enabled: false, steps: STEPS } });
    expect(proposed.mode).toBe('propuesto');
    expect(proposed.report.blocked).toBeNull();
    await expect(simulateStages(tA, cA, { proposed: { pipelineId: PIPE, enabled: true, steps: [] } })).rejects.toBeInstanceOf(AdsStageError);
    await expect(simulateStages(tA, cA, { events: Array.from({ length: 501 }, () => ev()) })).rejects.toThrow(/500/);
    await expect(simulateStages(tB, cA)).rejects.toThrow(/Cliente no encontrado/);
    expect((await db.select().from(adsGhlStageEvents)).length).toBe(before);
  });

  it('revocar el secreto corta el workflow al momento; rotar invalida el anterior', async () => {
    const old = secretA;
    secretA = (await rotateStageSecret(tA, cA, 'prueba')).secret;
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-sintetica-6', occurredAt: iso(100) }), wf(old))).toBe('unauthorized');
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-sintetica-6', occurredAt: iso(100) }), wf(secretA))).toBe('accepted');
    expect((await revokeStageSecret(tA, cA, 'prueba')).revoked).toBe(true);
    expect((await revokeStageSecret(tA, cA, 'prueba')).revoked).toBe(false);
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-sintetica-7', occurredAt: iso(90) }), wf(secretA))).toBe('unauthorized');
    expect((await getStageView(tA, cA)).secret.active).toBe(false);
    // El canal firmado no depende del secreto.
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-sintetica-7', occurredAt: iso(90), timeSource: 'observed', eventId: null }), { kind: 'signed' })).toBe('accepted');
  });

  it('retención, autorización retirada, supresión posterior y borrado', async () => {
    const [one] = await eventsOf(cA);
    await db.update(adsGhlStageEvents).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(adsGhlStageEvents.id, one.id));
    // Suprimir después el lead enlazado borra sus eventos en la purga.
    await db.update(adsLeadLinks).set({ stageSource: 'suprimid' }).where(eq(adsLeadLinks.id, linkA));
    const p = await purgeStageEvents(tA);
    expect(p.expired).toBe(1);
    expect(p.suppressed).toBeGreaterThanOrEqual(1);
    expect((await eventsOf(cA)).some((r) => r.leadLinkId === linkA)).toBe(false);
    // Retirar la autorización: la purga borra todo lo del cliente; la ingesta lo ignora.
    await db.update(adsLeadClients).set({ authorized: false }).where(and(eq(adsLeadClients.tenantId, tB), eq(adsLeadClients.clientId, cB)));
    expect(await ingestStageEvent(ev({ locationId: LOC_B, opportunityId: 'opp-b-2', occurredAt: iso(50) }), wf(secretB))).toBe('ignored');
    expect((await purgeStageEvents(tB)).unauthorized).toBe(1);
    expect(await eventsOf(cB)).toHaveLength(0);
    // Borrado a petición y borrado del embudo (cascada).
    expect((await deleteClientStageEvents(tA, cA)).deleted).toBeGreaterThan(0);
    expect(await eventsOf(cA)).toHaveLength(0);
    expect(await ingestStageEvent(ev({ opportunityId: 'opp-sintetica-8', occurredAt: iso(40), timeSource: 'observed', eventId: null }), { kind: 'signed' })).toBe('accepted');
    expect(await deleteStageConfig(tB, cA, PIPE).catch((e) => e)).toBeInstanceOf(AdsStageError);
    expect((await deleteStageConfig(tA, cA, PIPE)).deleted).toBe(true);
    expect(await eventsOf(cA)).toHaveLength(0);
    expect(await db.select().from(adsGhlStageConfigs).where(eq(adsGhlStageConfigs.clientId, cA))).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// --- Acciones: permiso en el servidor y nada sensible -----------------------------------------------------------------

describe('etapas · acciones', () => {
  const src = readFileSync(join(process.cwd(), 'lib', 'ads', 'stages', 'actions.ts'), 'utf8');
  // Por cada acción: su nombre y el permiso de su PRIMER await (tiene que ser requirePermission).
  const fns = src
    .split('export async function ')
    .slice(1)
    .map((chunk) => [chunk.match(/^(\w+)/)?.[1] ?? '', chunk.match(/await (\w+)\('?(\w*)/)] as const)
    .map(([name, first]) => [name, first?.[1] === 'requirePermission' ? first[2] : 'SIN_GUARD']);

  it('cada acción exportada comprueba su permiso antes de nada', () => {
    expect(fns.length).toBe(8);
    expect(src).not.toMatch(/export (const|function) /);
    const level = Object.fromEntries(fns);
    for (const n of ['getAdsStagesAction', 'getAdsStageReportAction', 'simulateAdsStagesAction']) expect(level[n]).toBe('view');
    for (const n of ['saveAdsStageConfigAction', 'deleteAdsStageConfigAction', 'rotateAdsStageSecretAction', 'revokeAdsStageSecretAction', 'deleteAdsStageEventsAction']) expect(level[n]).toBe('admin');
  });

  it('no reexporta tipos ni expone la ingesta, el hash o la purga como acción', () => {
    expect(src).not.toMatch(/^\s*export\s+(?:type\s*\{|\{[^}]*\btype\s+\w)/m);
    expect(src).not.toMatch(/ingestStageEvent|hashStageSecret|purgeStageEvents|secretHash/);
  });
});
