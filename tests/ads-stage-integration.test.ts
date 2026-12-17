// ADS-17-SEC (17 dic 2026) · integración de las etapas de GoHighLevel con base de datos REAL y aislada.
//
// Recorrido completo con datos sintéticos: ruta POST /api/ads/ghl/events (workflow con secreto Bearer real, rotado por
// el almacén) → ingestStageEvent → etapas intermedias de un embudo B2B (stageDemoB2B) → contrato firmado → informe de
// pares (stageReportFor) → impacto por campaña y formulario (getStageImpactAction con sesión real firmada).
// Además: reintentos deduplicados, lead suprimido, tenant y cliente ajenos, secretos inválidos o revocados, ruta
// apagada, sin llamadas externas, sin cambiar marcas de leads y sin datos personales ni secretos hacia el navegador.
//
// Cómo se ejecuta (solo en Docker, nunca contra la base de desarrollo ni producción):
//   ADS17_ISOLATED_DB=1 y POSTGRES_URL apuntando a una base desechable con las migraciones aplicadas, cuyo nombre
//   cumpla /^kiju_[a-z0-9]+_test_[a-f0-9]+$/ (p. ej. kiju_ads17_test_3fa9c1). AUTH_SECRET definido (pseudónimos y sesión).
// Sin esa variable el bloque se salta. Crea sus propios tenants con id aleatorio y al terminar borra SOLO sus filas
// (usuarios, roles que haya tenido que crear y los dos tenants, que arrastran el resto en cascada). Comprueba que las
// filas previas de otros tenants no cambian (conteos y huella de las marcas de ads_lead_links).
import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq, inArray, notInArray, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/ads/ghl/events/route';
import { getStageImpactAction } from '@/lib/ads/stages/impact-actions';
import { stageDemoB2B } from '@/lib/ads/stages/model';
import { getStageView, revokeStageSecret, rotateStageSecret, saveStageConfig, stageReportFor } from '@/lib/ads/stages/store';
import { SUPPRESSED } from '@/lib/ads/lead-store';
import { db } from '@/lib/db/drizzle';
import {
  adsAccounts,
  adsCampaigns,
  adsGhlStageConfigs,
  adsGhlStageEvents,
  adsGhlStageSecrets,
  adsLeadClients,
  adsLeadLinks,
  adsLeadSettings,
  clientConnections,
  clientLeads,
  clients,
  roles,
  tenants,
  userRoles,
  users,
} from '@/lib/db/schema';
import { loginAs } from './fixtures';

const ISOLATED = process.env.ADS17_ISOLATED_DB === '1';

// ── Identificadores sintéticos (aleatorios por ejecución: nunca chocan con datos previos) ─────────────────────────────
const RUN = randomBytes(4).toString('hex');
const T = randomUUID();
const T2 = randomUUID();
const MINE = [T, T2];
const LOC = `ads17-loc-a-${RUN}`;
const LOC2 = `ads17-loc-b-${RUN}`;
const PIPE = `pipe-ads17-b2b-${RUN}`;
const SUB1 = `sub-${RUN}-1`;
const SUB2 = `sub-${RUN}-2`;
const SUB3 = `sub-${RUN}-3`;
const CT1 = `ct-${RUN}-1`;
const O1 = `opp-${RUN}-1`;
const O2 = `opp-${RUN}-2`;
const O3 = `opp-${RUN}-3`;
const O4 = `opp-${RUN}-4`;
const URL_EVENTS = 'http://127.0.0.1:3000/api/ads/ghl/events';
const BASE = Date.now() - 20 * 86_400_000;
const at = (hours: number) => new Date(BASE + hours * 3_600_000).toISOString();

const B2B = stageDemoB2B().config.steps; // st-lead, st-descubrimiento, st-demo (qualified), st-propuesta, st-negociacion, st-firmado (won)

const state = {
  C: '',
  C2: '',
  A1: '',
  links: { L1: '', L2: '', L3: '' },
  leads: { L1: '', L2: '', L3: '' },
  secret: '',
  secret2: '',
  lector: null as { id: number } | null,
  lector2: null as { id: number } | null,
  createdRole: null as string | null,
  foreignBefore: null as Awaited<ReturnType<typeof foreignSnapshot>> | null,
  eventIds: [] as string[],
  warnings: [] as string[],
};

// ── Ayudas ────────────────────────────────────────────────────────────────────────────────────────────────────────────

async function countOutside(table: PgTable, col: PgColumn): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(table).where(notInArray(col, MINE));
  return Number(r.n);
}

/** Conteos y huella de lo que NO es de esta prueba: debe salir idéntico antes y después. */
async function foreignSnapshot() {
  const [marks] = await db
    .select({
      h: sql<string>`md5(coalesce(string_agg(${adsLeadLinks.id}::text || ':' || ${adsLeadLinks.stage} || ':' || coalesce(${adsLeadLinks.stageSource}, '') || ':' || coalesce(${adsLeadLinks.stageAt}::text, ''), ',' order by ${adsLeadLinks.id}), ''))`,
    })
    .from(adsLeadLinks)
    .where(notInArray(adsLeadLinks.tenantId, MINE));
  const [events] = await db
    .select({ h: sql<string>`md5(coalesce(string_agg(${adsGhlStageEvents.id}::text, ',' order by ${adsGhlStageEvents.id}), ''))` })
    .from(adsGhlStageEvents)
    .where(notInArray(adsGhlStageEvents.tenantId, MINE));
  return {
    tenants: await countOutside(tenants, tenants.id),
    users: await countOutside(users, users.tenantId),
    clients: await countOutside(clients, clients.tenantId),
    connections: await countOutside(clientConnections, clientConnections.tenantId),
    leads: await countOutside(clientLeads, clientLeads.tenantId),
    accounts: await countOutside(adsAccounts, adsAccounts.tenantId),
    campaigns: await countOutside(adsCampaigns, adsCampaigns.tenantId),
    leadSettings: await countOutside(adsLeadSettings, adsLeadSettings.tenantId),
    leadClients: await countOutside(adsLeadClients, adsLeadClients.tenantId),
    links: await countOutside(adsLeadLinks, adsLeadLinks.tenantId),
    configs: await countOutside(adsGhlStageConfigs, adsGhlStageConfigs.tenantId),
    secrets: await countOutside(adsGhlStageSecrets, adsGhlStageSecrets.tenantId),
    events: await countOutside(adsGhlStageEvents, adsGhlStageEvents.tenantId),
    linkMarks: marks.h,
    eventIds: events.h,
  };
}

type Sent = { status: number; text: string; json: Record<string, unknown> | null };

async function send(body: unknown, authorization: string | null, extra: Record<string, string> = {}): Promise<Sent> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...extra };
  if (authorization !== null) headers.authorization = authorization;
  const res = await POST(new Request(URL_EVENTS, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }));
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = null;
  }
  return { status: res.status, text, json };
}

let seq = 0;
/** Cuerpo del workflow (contrato cerrado de webhook.ts). */
function wf(loc: string, opp: string, stageId: string, hour: number, status = 'open', extra: Record<string, string> = {}) {
  seq += 1;
  const eventId = `evt-${RUN}-${seq}`;
  state.eventIds.push(eventId);
  return { locationId: loc, pipelineId: PIPE, stageId, opportunityId: opp, eventId, occurredAt: at(hour), status, ...extra };
}

const bearer = (s: string) => `Bearer ${s}`;

async function myEvents(tenantId: string, clientId: string) {
  return db
    .select()
    .from(adsGhlStageEvents)
    .where(and(eq(adsGhlStageEvents.tenantId, tenantId), eq(adsGhlStageEvents.clientId, clientId)))
    .orderBy(adsGhlStageEvents.occurredAt);
}

async function linkMarks() {
  return db
    .select({ id: adsLeadLinks.id, stage: adsLeadLinks.stage, stageSource: adsLeadLinks.stageSource, stageAt: adsLeadLinks.stageAt, stageBy: adsLeadLinks.stageBy })
    .from(adsLeadLinks)
    .where(inArray(adsLeadLinks.tenantId, MINE))
    .orderBy(adsLeadLinks.id);
}

async function cleanup() {
  const mineUsers = (await db.select({ id: users.id }).from(users).where(inArray(users.tenantId, MINE))).map((u) => u.id);
  if (mineUsers.length) {
    await db.delete(userRoles).where(inArray(userRoles.userId, mineUsers));
    await db.delete(users).where(inArray(users.id, mineUsers));
  }
  // Los tenants arrastran en cascada clientes, conexiones, leads, enlaces, cuentas, campañas, ajustes y etapas.
  await db.delete(tenants).where(inArray(tenants.id, MINE));
  if (state.createdRole) {
    const [used] = await db.select({ n: sql<number>`count(*)::int` }).from(userRoles).where(eq(userRoles.roleId, state.createdRole));
    if (Number(used.n) === 0) await db.delete(roles).where(eq(roles.id, state.createdRole));
  }
}

const fetchSpy = vi.fn(async () => {
  throw new Error('ADS-17-SEC: llamada externa no permitida en esta prueba');
});

// ── Prueba ────────────────────────────────────────────────────────────────────────────────────────────────────────────

describe.skipIf(!ISOLATED)('ADS-17-SEC · etapas B2B de punta a punta en base aislada', () => {
  beforeAll(async () => {
    expect(new URL(process.env.POSTGRES_URL!).pathname).toMatch(/^\/kiju_[a-z0-9]+_test_[a-f0-9]+$/);
    expect((process.env.AUTH_SECRET ?? '').length).toBeGreaterThanOrEqual(16);
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubEnv('ADS_GHL_EVENTS_ENABLED', '1');
    vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
      state.warnings.push(args.map(String).join(' '));
    });
    state.foreignBefore = await foreignSnapshot();

    await db.insert(tenants).values([
      { id: T, slug: `ads17-sec-${RUN}`, name: 'ADS-17 sintético' },
      { id: T2, slug: `ads17-sec-otra-${RUN}`, name: 'ADS-17 otra cuenta sintética' },
    ]);
    const [c] = await db.insert(clients).values({ tenantId: T, name: 'Software B2B sintético' }).returning({ id: clients.id });
    const [c2] = await db.insert(clients).values({ tenantId: T2, name: 'Cliente ajeno sintético' }).returning({ id: clients.id });
    state.C = c.id;
    state.C2 = c2.id;

    await db.insert(clientConnections).values([
      { tenantId: T, clientId: state.C, kind: 'gohighlevel', externalId: LOC, secretEncrypted: 'solo-fixture', secretIv: 'solo-fixture' },
      { tenantId: T2, clientId: state.C2, kind: 'gohighlevel', externalId: LOC2, secretEncrypted: 'solo-fixture', secretIv: 'solo-fixture' },
    ]);
    await db.insert(adsLeadSettings).values([
      { tenantId: T, legalDone: true, legalBy: 'ads17-sec' },
      { tenantId: T2, legalDone: true, legalBy: 'ads17-sec' },
    ]);
    await db.insert(adsLeadClients).values([
      { tenantId: T, clientId: state.C, authorized: true, authorizedBy: 'ads17-sec', sensitive: false },
      { tenantId: T2, clientId: state.C2, authorized: true, authorizedBy: 'ads17-sec', sensitive: false },
    ]);

    const [a1] = await db
      .insert(adsAccounts)
      .values({ tenantId: T, customerId: '1700000001', name: 'Cuenta B2B sintética', clientId: state.C })
      .returning({ id: adsAccounts.id });
    state.A1 = a1.id;
    await db.insert(adsCampaigns).values([
      { tenantId: T, accountId: state.A1, nativeId: '9100', name: 'Software pymes' },
      { tenantId: T, accountId: state.A1, nativeId: '9200', name: 'Software industria' },
    ]);

    const submitted = new Date(BASE - 3_600_000);
    const expires = new Date(Date.now() + 365 * 86_400_000);
    const leadRows = await db
      .insert(clientLeads)
      .values([
        { tenantId: T, clientId: state.C, provider: 'gohighlevel', externalId: SUB1, formId: 'form-demo', formName: 'Solicitar demo', channel: 'pago', submittedAt: submitted },
        { tenantId: T, clientId: state.C, provider: 'gohighlevel', externalId: SUB2, formId: 'form-contacto', formName: 'Contacto ventas', channel: 'pago', submittedAt: submitted },
        { tenantId: T, clientId: state.C, provider: 'gohighlevel', externalId: SUB3, formId: 'form-demo', formName: 'Solicitar demo', channel: 'pago', submittedAt: submitted },
      ])
      .returning({ id: clientLeads.id, externalId: clientLeads.externalId });
    const leadId = (ext: string) => leadRows.find((l) => l.externalId === ext)!.id;
    state.leads = { L1: leadId(SUB1), L2: leadId(SUB2), L3: leadId(SUB3) };
    const linkRows = await db
      .insert(adsLeadLinks)
      .values([
        { tenantId: T, clientId: state.C, leadId: state.leads.L1, accountId: state.A1, campaignNativeId: '9100', platform: 'google', submittedAt: submitted, expiresAt: expires },
        { tenantId: T, clientId: state.C, leadId: state.leads.L2, accountId: state.A1, campaignNativeId: '9200', platform: 'google', submittedAt: submitted, expiresAt: expires },
        { tenantId: T, clientId: state.C, leadId: state.leads.L3, accountId: state.A1, campaignNativeId: '9100', platform: 'google', submittedAt: submitted, expiresAt: expires, stageSource: SUPPRESSED },
      ])
      .returning({ id: adsLeadLinks.id, leadId: adsLeadLinks.leadId });
    const linkOf = (lead: string) => linkRows.find((l) => l.leadId === lead)!.id;
    state.links = { L1: linkOf(state.leads.L1), L2: linkOf(state.leads.L2), L3: linkOf(state.leads.L3) };

    // Embudo y secreto por los caminos reales del almacén (mismas puertas que la pantalla).
    const config = { pipelineId: PIPE, steps: B2B, enabled: true };
    await saveStageConfig(T, state.C, config, 0, 'ads17-sec');
    await saveStageConfig(T2, state.C2, config, 0, 'ads17-sec');
    state.secret = (await rotateStageSecret(T, state.C, 'ads17-sec')).secret;
    state.secret2 = (await rotateStageSecret(T2, state.C2, 'ads17-sec')).secret;

    // Usuarios lectores con sesión real firmada (uno por tenant).
    let [lectorRole] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, 'lector')).limit(1);
    if (!lectorRole) {
      [lectorRole] = await db.insert(roles).values({ name: 'lector' }).returning({ id: roles.id });
      state.createdRole = lectorRole.id;
    }
    const [u1, u2] = await db
      .insert(users)
      .values([
        { tenantId: T, email: `ads17-sec-${RUN}-lector@example.test`, passwordHash: 'solo-fixture' },
        { tenantId: T2, email: `ads17-sec-${RUN}-otra@example.test`, passwordHash: 'solo-fixture' },
      ])
      .returning({ id: users.id });
    await db.insert(userRoles).values([
      { userId: u1.id, roleId: lectorRole.id },
      { userId: u2.id, roleId: lectorRole.id },
    ]);
    state.lector = { id: u1.id };
    state.lector2 = { id: u2.id };
  });

  afterAll(async () => {
    await loginAs(null);
    try {
      await cleanup();
      if (state.foreignBefore) expect(await foreignSnapshot()).toEqual(state.foreignBefore);
      // No queda nada de esta prueba.
      expect(await db.select({ id: tenants.id }).from(tenants).where(inArray(tenants.id, MINE))).toEqual([]);
      expect(await db.select({ id: adsGhlStageEvents.id }).from(adsGhlStageEvents).where(inArray(adsGhlStageEvents.tenantId, MINE))).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it('recorrido B2B por la ruta real: etapas intermedias, venta y reintentos deduplicados', async () => {
    const marksBefore = await linkMarks();
    const auth = bearer(state.secret);

    // Oportunidad 1 · formulario «Solicitar demo» · campaña 9100: las seis etapas hasta el contrato firmado.
    const o1First = wf(LOC, O1, 'st-lead', 0, 'open', { submissionId: SUB1, contactId: CT1 });
    const o1 = [
      o1First,
      wf(LOC, O1, 'st-descubrimiento', 1),
      wf(LOC, O1, 'st-demo', 2),
      wf(LOC, O1, 'st-propuesta', 3),
      wf(LOC, O1, 'st-negociacion', 4),
      wf(LOC, O1, 'st-firmado', 5, 'won'),
    ];
    // Oportunidad 2 · «Contacto ventas» · campaña 9200: llega a la demo y se pierde allí.
    const o2 = [
      wf(LOC, O2, 'st-lead', 10, 'open', { submissionId: SUB2 }),
      wf(LOC, O2, 'st-descubrimiento', 11),
      wf(LOC, O2, 'st-demo', 12),
      wf(LOC, O2, 'st-demo', 13, 'lost'),
    ];
    // Oportunidad 3 · sin envío: salta de la entrada a la firma (sin atribuir, ganada sin etapa cualificada).
    const o3 = [wf(LOC, O3, 'st-lead', 20), wf(LOC, O3, 'st-firmado', 21, 'won')];

    for (const body of [...o1, ...o2, ...o3]) {
      const r = await send(body, auth);
      expect(r.status, JSON.stringify(r.json)).toBe(200);
      expect(r.json).toEqual({ ok: true });
    }

    // Reintento idéntico (mismo eventId) → duplicado.
    expect((await send(o1First, auth)).json).toEqual({ ok: true, duplicate: true });
    // Mismo contenido con otro eventId → duplicado por contenido.
    expect((await send({ ...o1First, eventId: `evt-${RUN}-reenvio` }, auth)).json).toEqual({ ok: true, duplicate: true });
    // Misma etapa y estado que el evento anterior de la oportunidad, más tarde → reenvío, no cuenta dos veces.
    expect((await send({ ...wf(LOC, O2, 'st-demo', 14, 'lost') }, auth)).json).toEqual({ ok: true, duplicate: true });

    // Lead suprimido → se ignora sin guardar nada.
    expect((await send(wf(LOC, O4, 'st-lead', 30, 'open', { submissionId: SUB3 }), auth)).json).toEqual({ ok: true, ignored: true });
    // Etapa fuera del embudo y embudo no configurado → ignorados.
    expect((await send(wf(LOC, O3, 'st-inexistente', 22), auth)).json).toEqual({ ok: true, ignored: true });
    expect((await send({ ...wf(LOC, O3, 'st-lead', 23), pipelineId: `pipe-otro-${RUN}` }, auth)).json).toEqual({ ok: true, ignored: true });

    const rows = await myEvents(T, state.C);
    expect(rows).toHaveLength(12);
    const byMatch = (m: string) => rows.filter((r) => r.match === m);
    expect(byMatch('exacto').map((r) => r.leadLinkId).sort()).toEqual([state.links.L1, state.links.L2].sort());
    expect(byMatch('heredado')).toHaveLength(8);
    expect(byMatch('sin_envio').every((r) => r.leadLinkId === null)).toBe(true);
    expect(byMatch('sin_envio')).toHaveLength(2);
    expect(rows.some((r) => r.leadLinkId === state.links.L3)).toBe(false);
    expect(rows.every((r) => r.authKind === 'workflow' && r.timeSource === 'exact')).toBe(true);

    // Datos mínimos: ni subcuenta, ni oportunidad, ni contacto, ni envío, ni evento, ni secreto en claro.
    const stored = JSON.stringify(rows);
    for (const raw of [LOC, O1, O2, O3, CT1, SUB1, SUB2, state.secret, ...state.eventIds]) expect(stored).not.toContain(raw);

    // Las marcas de los leads no cambian (ni etapa, ni origen, ni fecha, ni autor).
    expect(await linkMarks()).toEqual(marksBefore);
  });

  it('informe de pares del embudo con los eventos guardados', async () => {
    const r = await stageReportFor(T, state.C, PIPE, 90);
    expect(r.truncated).toBe(false);
    expect(r.matches).toEqual({ events: 12, exacto: 2, heredado: 8, sin_envio: 2, no_encontrado: 0, ambiguo: 0 });
    expect(r.report.blocked).toBeNull();
    expect(r.report.opportunities).toBe(3);
    const pair = (from: string, to: string) => r.report.pairs.find((p) => p.fromId === from && p.toId === to);
    expect(r.report.pairs).toHaveLength((B2B.length * (B2B.length - 1)) / 2);
    expect(pair('st-lead', 'st-demo')).toEqual({ fromId: 'st-lead', toId: 'st-demo', fromCount: 3, both: 2, rate: 0.667, uncertain: 0 });
    expect(pair('st-demo', 'st-firmado')).toEqual({ fromId: 'st-demo', toId: 'st-firmado', fromCount: 2, both: 1, rate: 0.5, uncertain: 0 });
    expect(pair('st-lead', 'st-firmado')).toMatchObject({ fromCount: 3, both: 2, rate: 0.667 });
    expect(pair('st-descubrimiento', 'st-propuesta')).toMatchObject({ fromCount: 2, both: 1, rate: 0.5 });
    expect(r.report.outcome).toMatchObject({ qualified: 2, qualifiedWon: 1, qualifiedToWonRate: 0.5, won: 2, lost: 1, open: 0, wonWithoutObservedQualified: 1 });
    expect(r.report.anomalies).toMatchObject({ skippedOpportunities: 1, skippedSteps: 4, outOfOrderEvents: 0, observedTimeEvents: 0 });
    const json = JSON.stringify(r);
    for (const raw of [LOC, O1, O2, O3, CT1, SUB1, SUB2, state.secret]) expect(json).not.toContain(raw);
  });

  it('impacto por campaña y formulario con sesión real de lector, sin datos personales', async () => {
    await loginAs(state.lector);
    const res = await getStageImpactAction(state.C, PIPE);
    expect(res.ok).toBe(true);
    if (!res.ok || res.impact.state !== 'ok') throw new Error(`impacto inesperado: ${JSON.stringify(res)}`);
    const rep = res.impact.report;

    expect(rep.blocked).toBeNull();
    expect(rep.attribution).toEqual({
      opportunities: 3,
      attributed: 2,
      unattributed: 1,
      ambiguous: 0,
      rejected: { linkMissing: 0, otherScope: 0, expired: 0, leadMissing: 0 },
      excluded: { suppressed: 0, test: 0 },
      droppedEvents: { expired: 0, otherScope: 0 },
    });
    expect(rep.segments).toHaveLength(2);
    const seg = (camp: string) => rep.segments.find((s) => s.campaign.nativeId === camp)!;
    expect(seg('9100')).toMatchObject({
      account: { id: state.A1, name: 'Cuenta B2B sintética' },
      campaign: { name: 'Software pymes' },
      form: { id: 'form-demo', name: 'Solicitar demo' },
      opportunities: 1,
      lowVolume: true,
    });
    expect(seg('9100').outcome).toMatchObject({ qualified: 1, qualifiedWon: 1, qualifiedToWonRate: 1, won: 1, lost: 0 });
    expect(seg('9100').stages.map((s) => [s.id, s.reached])).toEqual(B2B.map((s) => [s.id, 1]));
    expect(seg('9200')).toMatchObject({ campaign: { name: 'Software industria' }, form: { id: 'form-contacto', name: 'Contacto ventas' }, opportunities: 1 });
    expect(seg('9200').outcome).toMatchObject({ qualified: 1, qualifiedWon: 0, won: 0, lost: 1 });
    expect(seg('9200').stages.filter((s) => s.reached > 0).map((s) => s.id)).toEqual(['st-lead', 'st-descubrimiento', 'st-demo']);
    expect(rep.unattributed).toMatchObject({ opportunities: 1, outcome: { won: 1, wonWithoutObservedQualified: 1, qualified: 0 } });
    expect(rep.ambiguous.opportunities).toBe(0);
    expect(rep.buyers).toEqual({ attendanceTracked: true, attendees: 2, attendeesWhoBought: 1, attendeeToBuyerRate: 0.5, inSegments: 1, unattributed: 0, ambiguous: 0, consistent: true });
    expect(rep.total.pairs.find((p) => p.fromId === 'st-demo' && p.toId === 'st-firmado')).toMatchObject({ fromCount: 2, both: 1, rate: 0.5 });

    // Lo que viaja al navegador: ni ids de tenant, cliente, lead, enlace, oportunidad (claro o pseudónimo), contacto,
    // subcuenta, envío, evento ni secreto.
    const json = JSON.stringify(res);
    const keys = (await myEvents(T, state.C)).flatMap((r) => [r.opportunityKey, r.eventKey ?? '', r.contentKey]).filter(Boolean);
    for (const raw of [T, T2, state.C, state.C2, LOC, LOC2, O1, O2, O3, CT1, SUB1, SUB2, SUB3, state.secret, state.secret2, ...state.eventIds, ...Object.values(state.links), ...Object.values(state.leads), ...keys]) {
      expect(json).not.toContain(raw);
    }
    expect(json).not.toMatch(/gclid|gbraid|wbraid|"contactId|"locationId|"opportunityId|"submissionId|example\.test/i);

    // La vista de configuración tampoco devuelve el secreto ni la subcuenta.
    const view = await getStageView(T, state.C);
    expect(view.secret.active).toBe(true);
    const viewJson = JSON.stringify(view);
    for (const raw of [state.secret, LOC]) expect(viewJson).not.toContain(raw);
  });

  it('tenant y cliente ajenos: cada subcuenta solo escribe con su secreto y cada lector solo lee lo suyo', async () => {
    const before = (await myEvents(T, state.C)).length;

    // Secreto de C contra la subcuenta del otro tenant, y al revés → 401 sin guardar.
    expect((await send(wf(LOC2, O1, 'st-lead', 40), bearer(state.secret))).status).toBe(401);
    expect((await send(wf(LOC, O1, 'st-descubrimiento', 41), bearer(state.secret2))).status).toBe(401);

    // El otro tenant usa el MISMO id de oportunidad en su subcuenta: se guarda en su tenant con otra clave pseudónima.
    expect((await send(wf(LOC2, O1, 'st-lead', 42), bearer(state.secret2))).json).toEqual({ ok: true });
    const mine = await myEvents(T, state.C);
    const theirs = await myEvents(T2, state.C2);
    expect(mine).toHaveLength(before);
    expect(theirs).toHaveLength(1);
    expect(mine.map((r) => r.opportunityKey)).not.toContain(theirs[0].opportunityKey);

    // Lector de T: el cliente de T2 no existe para él; su informe no cambia.
    await loginAs(state.lector);
    expect(await getStageImpactAction(state.C2, PIPE)).toEqual({ ok: false, error: 'Cliente no encontrado.' });
    const again = await getStageImpactAction(state.C, PIPE);
    expect(again.ok && again.impact.state === 'ok' && again.impact.report.total.opportunities).toBe(3);

    // Lector de T2: no ve el cliente de T; el suyo tiene una sola oportunidad sin atribuir.
    await loginAs(state.lector2);
    expect(await getStageImpactAction(state.C, PIPE)).toEqual({ ok: false, error: 'Cliente no encontrado.' });
    const other = await getStageImpactAction(state.C2, PIPE);
    expect(other.ok && other.impact.state === 'ok' && other.impact.report.attribution).toMatchObject({ opportunities: 1, attributed: 0, unattributed: 1 });

    // Sin sesión: no lee nada.
    await loginAs(null);
    expect((await getStageImpactAction(state.C, PIPE)).ok).toBe(false);
  });

  it('secretos inválidos, firma falsa, cuerpo abierto, ruta apagada y secreto revocado: nada se guarda', async () => {
    const before = (await myEvents(T, state.C)).length;
    const body = () => wf(LOC, O3, 'st-propuesta', 50);

    expect((await send(body(), bearer(`kjst_${'x'.repeat(40)}`))).status).toBe(401); // formato válido, valor falso
    expect((await send(body(), bearer('corto'))).status).toBe(401);
    expect((await send(body(), null)).status).toBe(401);
    expect((await send(body(), `Basic ${state.secret}`)).status).toBe(401);
    // Con cabecera de firma solo cuenta la firma, aunque el Bearer sea válido.
    expect((await send(body(), bearer(state.secret), { 'x-ghl-signature': `${'A'.repeat(86)}==` })).status).toBe(401);
    // Contrato cerrado: una clave de más (p. ej. un correo) → 400 y no se repite en la respuesta.
    const extra = await send({ ...body(), email: `persona-${RUN}@example.test` }, bearer(state.secret));
    expect(extra.status).toBe(400);
    expect(extra.text).not.toContain(RUN);
    // Fecha sin zona → 400.
    expect((await send({ ...body(), occurredAt: '2026-12-10T10:00:00' }, bearer(state.secret))).status).toBe(400);
    // Ruta apagada → 404.
    vi.stubEnv('ADS_GHL_EVENTS_ENABLED', '0');
    expect((await send(body(), bearer(state.secret))).status).toBe(404);
    vi.stubEnv('ADS_GHL_EVENTS_ENABLED', '1');

    // Secreto revocado: deja de escribir al momento.
    expect(await revokeStageSecret(T, state.C, 'ads17-sec')).toEqual({ revoked: true });
    expect((await send(body(), bearer(state.secret))).status).toBe(401);

    expect(await myEvents(T, state.C)).toHaveLength(before);
    // Los registros solo llevan canal y tipo de error: ni secretos ni valores del cuerpo.
    for (const w of state.warnings) for (const raw of [state.secret, state.secret2, LOC, O3, RUN]) expect(w).not.toContain(raw);
  });

  it('sin llamadas externas ni cambios de marcas durante todo el recorrido', async () => {
    expect(fetchSpy).not.toHaveBeenCalled();
    const marks = await linkMarks();
    expect(marks).toHaveLength(3);
    for (const m of marks) {
      expect(m.stage).toBe('nuevo');
      expect(m.stageAt).toBeNull();
      expect(m.stageBy).toBeNull();
    }
    expect(marks.find((m) => m.id === state.links.L3)?.stageSource).toBe(SUPPRESSED);
    expect(marks.filter((m) => m.id !== state.links.L3).every((m) => m.stageSource === null)).toBe(true);
  });
});
