// ADS-17-BRIDGE (17 dic 2026) · impacto de las etapas de GoHighLevel por cuenta, campaña y formulario. Solo datos
// sintéticos: la base de datos, la conexión, el almacén de leads y el guard se sustituyen por dobles. Se comprueba la
// atribución por oportunidad sin arrastrar ambigüedades, la exclusión de suprimidos y de prueba, la verificación de
// tenant y cliente fila a fila, los hitos (etapas «qualified») y las parejas de etapas recalculados por segmento en dos
// embudos distintos, la compactación sin pérdida de las parejas, las puertas de acceso
// (calidad, conexión, embudo), el permiso y que no sale ningún identificador personal ni se escribe nada.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  results: [] as unknown[][],
  selects: 0,
  allowed: new Set<string>(),
  asked: [] as string[],
  legal: true,
  authorized: true,
  conn: { connected: true, status: 'ok' as 'ok' | 'error' | null },
  throwOnSelect: null as Error | null,
}));

vi.mock('@/lib/db/drizzle', () => {
  const chain = () => {
    const c: Record<string, unknown> = {};
    for (const m of ['from', 'where', 'orderBy', 'limit', 'groupBy']) c[m] = () => c;
    c.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => {
      if (h.throwOnSelect) return Promise.reject(h.throwOnSelect).then(res, rej);
      return Promise.resolve(h.results.shift() ?? []).then(res, rej);
    };
    return c;
  };
  return {
    db: {
      select: vi.fn(() => {
        h.selects += 1;
        return chain();
      }),
    },
  };
});
vi.mock('@/lib/auth/permissions', () => {
  class PermissionError extends Error {}
  return {
    PermissionError,
    requirePermission: vi.fn(async (p: string) => {
      h.asked.push(p);
      if (!h.allowed.has(p)) throw new PermissionError('No tienes permiso para esta acción');
      return { id: 1, tenantId: '11111111-1111-4111-8111-111111111111', name: 'Persona de prueba' };
    }),
  };
});
vi.mock('@/lib/core/connections', () => {
  class ConnectionError extends Error {
    constructor(public userMessage: string) {
      super(userMessage);
    }
  }
  return {
    ConnectionError,
    ghlFormsView: vi.fn(async () => ({ connected: h.conn.connected, status: h.conn.status, forms: [], formsTruncated: false, lastSyncAt: null, lastError: null })),
  };
});
vi.mock('@/lib/ads/lead-store', () => ({
  SUPPRESSED: 'suprimid',
  getLeadSettings: vi.fn(async () => ({ legalDone: h.legal })),
  getLeadClient: vi.fn(async () => ({ authorized: h.authorized })),
  legalOf: (s: { legalDone?: boolean } | null) => ({ done: Boolean(s?.legalDone) }),
  switchesOf: (r: { authorized?: boolean } | null) => ({ authorized: Boolean(r?.authorized), sensitive: null, sensitiveCaptureAllowed: false, weeklyList: false, uploadEnabled: false, nativeOffConfirmed: false }),
}));
vi.mock('@/lib/ads/ghl/store', () => ({
  clientAdsTargets: vi.fn(async () => ({ accounts: ACCOUNTS.map((a) => ({ ...a, customerId: '000' })), campaigns: CAMPAIGNS })),
}));

import { STAGE_LIMITS, type StageStep } from '@/lib/ads/stages/model';
import {
  buildStageImpact,
  impactPair,
  loadStageImpact,
  stageImpactAccess,
  StageImpactError,
  type ImpactEventRow,
  type ImpactLeadRow,
  type ImpactLinkRow,
  type StageImpactInput,
} from '@/lib/ads/stages/impact';
import { getStageImpactAction } from '@/lib/ads/stages/impact-actions';

// ── Datos sintéticos ────────────────────────────────────────────────────────────────────────────────────────────────

const T = '11111111-1111-4111-8111-111111111111';
const C = '22222222-2222-4222-8222-222222222222';
const T2 = '99999999-9999-4999-8999-999999999999';
const C2 = '88888888-8888-4888-8888-888888888888';
const CFG = '33333333-3333-4333-8333-333333333333';
const A1 = 'aaaaaaa1-0000-4000-8000-000000000001';
const A2 = 'aaaaaaa2-0000-4000-8000-000000000002';
const A9 = 'aaaaaaa9-0000-4000-8000-000000000009';
const NOW = new Date('2026-12-17T12:00:00Z');
const FUT = new Date('2027-06-01T00:00:00Z');
const PAST = new Date('2026-12-01T00:00:00Z');

const STEPS: StageStep[] = [
  { id: 'reserva', label: 'Reserva', kind: 'step' },
  { id: 'asistio', label: 'Asistió', kind: 'qualified' },
  { id: 'venta', label: 'Venta', kind: 'won' },
];
const ACCOUNTS = [
  { id: A1, name: 'Cuenta Academia' },
  { id: A2, name: 'Cuenta Marca' },
];
const CAMPAIGNS = [
  { accountId: A1, nativeId: '100', name: 'Clase gratis Madrid' },
  { accountId: A1, nativeId: '200', name: 'Clase gratis Valencia' },
  { accountId: A2, nativeId: '300', name: 'Marca' },
];

const oppKey = (n: number) => `opk${String(n).padStart(61, '0')}`;
let minute = 0;
function ev(opp: number, stageId: string, status: string, over: Partial<ImpactEventRow> = {}): ImpactEventRow {
  minute += 1;
  return {
    tenantId: T,
    clientId: C,
    configId: CFG,
    stageId,
    status,
    opportunityKey: oppKey(opp),
    eventKey: `evk-${opp}-${minute}`,
    occurredAt: new Date(Date.UTC(2026, 10, 1, 9, minute)),
    timeSource: 'exact',
    leadLinkId: null,
    match: 'sin_envio',
    expiresAt: FUT,
    ...over,
  };
}
/** Recorrido completo: reserva → asistió → venta (ganada). */
const bought = (opp: number, over: Partial<ImpactEventRow> = {}) => [ev(opp, 'reserva', 'open', over), ev(opp, 'asistio', 'open', over), ev(opp, 'venta', 'won', over)];

const link = (id: string, over: Partial<ImpactLinkRow> = {}): ImpactLinkRow => ({
  id,
  tenantId: T,
  clientId: C,
  leadId: `lead-${id}`,
  accountId: A1,
  campaignNativeId: '100',
  stageSource: null,
  isTest: false,
  expiresAt: FUT,
  ...over,
});
const lead = (linkId: string, formId: string | null, formName: string | null, over: Partial<ImpactLeadRow> = {}): ImpactLeadRow => ({ id: `lead-${linkId}`, tenantId: T, clientId: C, formId, formName, ...over });

function dataset(): StageImpactInput {
  minute = 0;
  const L = (id: string, match = 'exacto') => ({ leadLinkId: id, match });
  const events: ImpactEventRow[] = [
    ...bought(1, L('L1')), // segmento A1/100/f1: asistió y compró
    ev(2, 'reserva', 'open', L('L1', 'heredado')),
    ev(2, 'asistio', 'open', L('L1', 'heredado')), // mismo segmento: asistió, no compró
    ev(3, 'reserva', 'open', L('L2')),
    ev(3, 'venta', 'won', L('L2')), // A1/200/f2: venta sin asistencia observada
    ev(4, 'reserva', 'open', L('L1')),
    ev(4, 'asistio', 'open', { leadLinkId: 'L2', match: 'ambiguo' }),
    ev(4, 'venta', 'won', L('L1')), // ambigua aunque dos eventos sean exactos
    ev(5, 'reserva', 'open', L('L1')),
    ev(5, 'asistio', 'open', L('L2')), // dos enlaces distintos → ambigua
    ...bought(6), // sin envío: sin atribuir
    ...bought(7, L('L3')), // suprimido: fuera del informe entero
    ev(8, 'reserva', 'open', L('L4')), // enlace de otro cliente
    ev(9, 'reserva', 'open', L('L5')), // enlace caducado
    ...bought(10, L('L6')), // lead de prueba: fuera
    ev(11, 'reserva', 'open', L('L7')), // lead del núcleo inexistente
    ev(12, 'reserva', 'open', L('L8')), // cuenta que no es del cliente → sin cuenta ni campaña
    ev(13, 'reserva', 'open', { leadLinkId: 'L1', match: 'no_encontrado' }), // el enlace no cuenta con ese match
    ev(14, 'reserva', 'open', L('L9')), // campaña de otra cuenta → sin campaña
    ev(20, 'reserva', 'open', { tenantId: T2 }), // otro tenant
    ev(21, 'reserva', 'open', { clientId: C2 }), // otro cliente
    ev(22, 'reserva', 'open', { configId: '44444444-4444-4444-8444-444444444444' }), // otro embudo
    ev(23, 'reserva', 'open', { expiresAt: PAST }), // evento caducado
  ];
  const links = [
    link('L1'),
    link('L2', { campaignNativeId: '200' }),
    link('L3', { stageSource: 'suprimid', accountId: null, campaignNativeId: null }),
    link('L4', { clientId: C2 }),
    link('L5', { expiresAt: PAST }),
    link('L6', { isTest: true }),
    link('L7'),
    link('L8', { accountId: A9 }),
    link('L9', { campaignNativeId: '300' }),
  ];
  const leads = [
    lead('L1', 'f1', 'Reserva clase'),
    lead('L2', 'f2', 'Contacto'),
    lead('L3', 'f1', 'Reserva clase'),
    lead('L4', 'fx', 'Formulario ajeno', { clientId: C2 }),
    lead('L5', 'f1', 'Reserva clase'),
    lead('L6', 'f1', 'Reserva clase'),
    lead('L8', 'f1', 'Reserva clase'),
    lead('L9', 'f2', 'Contacto'),
  ];
  return { tenantId: T, clientId: C, config: { id: CFG, pipelineId: 'pipe-clase', steps: STEPS, enabled: true }, events, links, leads, accounts: ACCOUNTS, campaigns: CAMPAIGNS, now: NOW };
}

beforeEach(() => {
  h.results = [];
  h.selects = 0;
  h.allowed = new Set();
  h.asked = [];
  h.legal = true;
  h.authorized = true;
  h.conn = { connected: true, status: 'ok' };
  h.throwOnSelect = null;
  vi.clearAllMocks();
});

// ── Constructor puro ────────────────────────────────────────────────────────────────────────────────────────────────

describe('buildStageImpact: atribución por oportunidad', () => {
  it('reparte cada oportunidad en su segmento, ambigua o sin atribuir, y saca suprimidas y de prueba', () => {
    const r = buildStageImpact(dataset());
    expect(r.blocked).toBeNull();
    expect(r.attribution).toEqual({
      opportunities: 12,
      attributed: 5,
      unattributed: 5,
      ambiguous: 2,
      rejected: { linkMissing: 0, otherScope: 1, expired: 1, leadMissing: 1 },
      excluded: { suppressed: 1, test: 1 },
      droppedEvents: { expired: 1, otherScope: 3 },
    });
    expect(r.attribution.attributed + r.attribution.unattributed + r.attribution.ambiguous).toBe(r.total.opportunities);
  });

  it('segmentos por cuenta, campaña y formulario con nombres verificados', () => {
    const r = buildStageImpact(dataset());
    const seg = (acc: string | null, camp: string | null, form: string | null) =>
      r.segments.find((s) => s.account.id === acc && s.campaign.nativeId === camp && s.form.id === form);
    const main = seg(A1, '100', 'f1')!;
    expect(r.segments[0]).toBe(main); // el de más oportunidades va primero
    expect(main).toMatchObject({ account: { name: 'Cuenta Academia' }, campaign: { name: 'Clase gratis Madrid' }, form: { name: 'Reserva clase' }, opportunities: 2, lowVolume: true });
    expect(main.outcome).toMatchObject({ attendees: 2, attendeesWhoBought: 1, attendeeToBuyerRate: 0.5, won: 1, open: 1 });
    expect(main.stages.map((s) => [s.id, s.reached])).toEqual([
      ['reserva', 2],
      ['asistio', 2],
      ['venta', 1],
    ]);
    const valencia = seg(A1, '200', 'f2')!;
    expect(valencia.outcome).toMatchObject({ won: 1, wonWithoutObservedAttendance: 1, attendeesWhoBought: 0 });
    // Cuenta ajena al cliente → ni cuenta ni campaña; campaña de otra cuenta → sin campaña.
    expect(seg(null, null, 'f1')?.opportunities).toBe(1);
    expect(seg(A1, null, 'f2')?.opportunities).toBe(1);
    expect(r.segments).toHaveLength(4);
    expect(JSON.stringify(r)).not.toContain('Formulario ajeno');
  });

  it('recalcula los compradores que asistieron por segmento y cuadra con el total', () => {
    const r = buildStageImpact(dataset());
    expect(r.buyers).toEqual({
      attendanceTracked: true,
      attendees: 5, // o1, o2 (segmento), o4, o5 (ambiguas) y o6 (sin atribuir)
      attendeesWhoBought: r.total.outcome.attendeesWhoBought,
      attendeeToBuyerRate: r.total.outcome.attendeeToBuyerRate,
      inSegments: 1,
      unattributed: 1,
      ambiguous: 1,
      consistent: true,
    });
    expect(r.total.outcome.attendeesWhoBought).toBe(3); // o1, o4 y o6
    expect(r.ambiguous.opportunities).toBe(2);
    expect(r.unattributed.outcome.attendeesWhoBought).toBe(1);
  });

  it('sin etapa de asistencia no inventa compradores que asistieron', () => {
    const input = dataset();
    input.config.steps = STEPS.map((s) => (s.kind === 'qualified' ? { ...s, kind: 'step' as const } : s));
    const r = buildStageImpact(input);
    expect(r.buyers).toMatchObject({ attendanceTracked: false, attendees: null, attendeesWhoBought: null, inSegments: null, consistent: true });
    expect(r.segments.every((s) => s.outcome.attendees === null)).toBe(true);
  });

  it('no sale ningún identificador personal ni interno de oportunidad, enlace, lead o evento', () => {
    const input = dataset();
    const json = JSON.stringify(buildStageImpact(input));
    for (const e of input.events) {
      expect(json).not.toContain(e.opportunityKey);
      if (e.eventKey) expect(json).not.toContain(e.eventKey);
    }
    for (const l of input.links) expect(json).not.toContain(l.leadId);
    for (const id of [T, C, T2, C2, CFG, 'L1"', 'suprimid']) expect(json).not.toContain(id);
    expect(json).not.toMatch(/gclid|gbraid|wbraid|submission|"contactId|"locationId|"opportunityId/i);
  });

  it('no modifica la entrada', () => {
    const input = dataset();
    const before = JSON.stringify(input);
    buildStageImpact(input);
    expect(JSON.stringify(input)).toBe(before);
  });

  it('un enlace que no llegó en la lectura (purgado o ajeno) deja la oportunidad sin atribuir', () => {
    const input = dataset();
    input.links = input.links.filter((l) => l.id !== 'L2');
    const r = buildStageImpact(input);
    expect(r.attribution.rejected.linkMissing).toBe(1);
    expect(r.segments.some((s) => s.campaign.nativeId === '200')).toBe(false);
  });

  it('un lead del núcleo de otro cliente no da formulario aunque tenga el mismo id', () => {
    const input = dataset();
    input.leads = input.leads.map((l) => (l.id === 'lead-L1' ? { ...l, clientId: C2 } : l));
    const r = buildStageImpact(input);
    expect(r.segments.some((s) => s.form.id === 'f1' && s.account.id === A1)).toBe(false);
    expect(r.attribution.rejected.leadMissing).toBe(2 + 1); // o1 y o2 (L1) + o11
  });
});

describe('buildStageImpact: hitos y parejas de etapas', () => {
  // Segundo embudo, sin clase: el hito es una demo. Mismos enlaces y leads que dataset().
  const B2B: StageStep[] = [
    { id: 'lead', label: 'Lead', kind: 'step' },
    { id: 'llamada', label: 'Llamada', kind: 'step' },
    { id: 'demo', label: 'Demo', kind: 'qualified' },
    { id: 'propuesta', label: 'Propuesta', kind: 'step' },
    { id: 'firmado', label: 'Firmado', kind: 'won' },
  ];
  function b2b(): StageImpactInput {
    const base = dataset();
    minute = 0;
    const L = (id: string) => ({ leadLinkId: id, match: 'exacto' });
    const events: ImpactEventRow[] = [
      ev(1, 'lead', 'open', L('L1')),
      ev(1, 'firmado', 'won', L('L1')), // lead → firmado sin pasos intermedios: paso seguro
      ev(2, 'lead', 'open', L('L1')),
      ev(2, 'firmado', 'won', { ...L('L1'), timeSource: 'observed' }), // hora observada: incierto
      ev(3, 'lead', 'open', L('L2')), // A1/200/f2: solo lead
      ev(4, 'lead', 'open'),
      ev(4, 'demo', 'open'),
      ev(4, 'firmado', 'won'), // sin atribuir: alcanza el hito y gana
    ];
    return { ...base, config: { id: CFG, pipelineId: 'pipe-b2b', steps: B2B, enabled: true }, events };
  }
  const seg = (r: ReturnType<typeof buildStageImpact>, camp: string) => r.segments.find((s) => s.account.id === A1 && s.campaign.nativeId === camp)!;

  it('primera y última etapa no contiguas por segmento en dos embudos distintos, con poco volumen', () => {
    // Embudo 1 (clase): reserva → venta.
    const r1 = buildStageImpact(dataset());
    expect(r1.pipelineId).toBe('pipe-clase');
    const m1 = seg(r1, '100');
    expect(m1.lowVolume).toBe(true);
    expect(impactPair(m1, 'reserva', 'venta')).toEqual({ fromId: 'reserva', toId: 'venta', fromCount: 2, both: 1, rate: 0.5, uncertain: 0 });
    expect(impactPair(r1.total, 'reserva', 'venta')).toEqual(r1.total.pairs.find((p) => p.fromId === 'reserva' && p.toId === 'venta'));
    expect(r1.pairsConsistent).toBe(true);

    // Embudo 2 (B2B): lead → firmado, con un paso seguro y otro incierto que no entra en la tasa.
    const r2 = buildStageImpact(b2b());
    expect(r2.pipelineId).toBe('pipe-b2b');
    const m2 = seg(r2, '100');
    expect(m2).toMatchObject({ opportunities: 2, lowVolume: true });
    expect(impactPair(m2, 'lead', 'firmado')).toEqual({ fromId: 'lead', toId: 'firmado', fromCount: 2, both: 1, rate: 0.5, uncertain: 1 });
    // Ninguna etapa saltada se infiere: la demo no aparece en las parejas del segmento.
    expect(impactPair(m2, 'lead', 'demo')).toEqual({ fromId: 'lead', toId: 'demo', fromCount: 2, both: 0, rate: 0, uncertain: 0 });
    expect(impactPair(m2, 'demo', 'firmado')).toEqual({ fromId: 'demo', toId: 'firmado', fromCount: 0, both: 0, rate: null, uncertain: 0 });
    // Segmento de una oportunidad: parejas omitidas, cifras exactas al reconstruir.
    const v2 = seg(r2, '200');
    expect(v2).toMatchObject({ opportunities: 1, lowVolume: true, pairs: [], pairsOmitted: 10 });
    expect(impactPair(v2, 'lead', 'firmado')).toEqual({ fromId: 'lead', toId: 'firmado', fromCount: 1, both: 0, rate: 0, uncertain: 0 });
    expect(impactPair(r2.unattributed, 'lead', 'firmado')).toMatchObject({ fromCount: 1, both: 1, rate: 1 });
    // Total = suma de partes en cada pareja.
    expect(r2.pairsConsistent).toBe(true);
    expect(impactPair(r2.total, 'lead', 'firmado')).toEqual({ fromId: 'lead', toId: 'firmado', fromCount: 4, both: 2, rate: 0.5, uncertain: 1 });
    // Orden inverso o etapa inexistente: sin pareja.
    expect(impactPair(m2, 'firmado', 'lead')).toBeNull();
    expect(impactPair(m2, 'lead', 'nada')).toBeNull();
  });

  it('hitos con nombre neutro: la demo cuenta como hito sin suponer asistencia, y buyers sigue siendo su alias', () => {
    const r = buildStageImpact(b2b());
    expect(r.milestones).toEqual({
      tracked: true,
      reached: 1,
      reachedAndWon: 1,
      rate: 1,
      segments: { reached: 0, reachedAndWon: 0 },
      unattributed: { reached: 1, reachedAndWon: 1 },
      ambiguous: { reached: 0, reachedAndWon: 0 },
      consistent: true,
    });
    expect(r.buyers).toEqual({
      attendanceTracked: true,
      attendees: 1,
      attendeesWhoBought: 1,
      attendeeToBuyerRate: 1,
      inSegments: 0,
      unattributed: 1,
      ambiguous: 0,
      consistent: true,
    });
    // Ventas sin hito observado no se cuentan como hito alcanzado.
    expect(seg(r, '100').outcome).toMatchObject({ won: 2, qualified: 0, wonWithoutObservedQualified: 2 });

    const r1 = buildStageImpact(dataset());
    expect(r1.milestones).toMatchObject({ reached: 5, reachedAndWon: 3, segments: { reached: 2, reachedAndWon: 1 }, ambiguous: { reached: 2, reachedAndWon: 1 }, consistent: true });

    const none = dataset();
    none.config.steps = STEPS.map((s) => (s.kind === 'qualified' ? { ...s, kind: 'step' as const } : s));
    expect(buildStageImpact(none).milestones).toMatchObject({ tracked: false, reached: null, segments: { reached: null }, consistent: true });
  });

  it('parejas compactas sin falsear cifras con muchas etapas', () => {
    const input = dataset();
    const steps: StageStep[] = Array.from({ length: STAGE_LIMITS.maxSteps }, (_, i) => ({ id: `s${i}`, label: `Etapa ${i}`, kind: i === 29 ? 'won' : 'step' }));
    minute = 0;
    input.config.steps = steps;
    input.events = [ev(1, 's0', 'open', { leadLinkId: 'L1', match: 'exacto' }), ev(1, 's29', 'won', { leadLinkId: 'L1', match: 'exacto' })];
    const r = buildStageImpact(input);
    const only = r.segments[0];
    expect(r.segments).toHaveLength(1);
    expect(r.total.pairs).toHaveLength(435);
    expect(only.pairs).toEqual([{ fromId: 's0', toId: 's29', fromCount: 1, both: 1, rate: 1, uncertain: 0 }]);
    expect(only.pairsOmitted).toBe(434);
    // Todo el segmento es el total: reconstruido coincide pareja a pareja.
    expect(r.total.pairs.map((p) => impactPair(only, p.fromId, p.toId))).toEqual(r.total.pairs);
    expect(r.pairsConsistent).toBe(true);
  });

  it('dos oportunidades que comparten clave de evento en partes distintas se marcan como descuadre', () => {
    const input = dataset();
    minute = 0;
    input.events = [
      ev(1, 'reserva', 'open', { leadLinkId: 'L1', match: 'exacto', eventKey: 'dup' }),
      ev(2, 'reserva', 'open', { eventKey: 'dup' }),
    ];
    const r = buildStageImpact(input);
    expect(r.total.opportunities).toBe(1);
    expect(r.pairsConsistent).toBe(false);
  });
});

describe('buildStageImpact: bloqueos', () => {
  it('configuración inválida: bloqueado, sin segmentos', () => {
    const input = dataset();
    input.config.steps = [];
    const r = buildStageImpact(input);
    expect(r.blocked).toBe('invalid_config');
    expect(r.segments).toEqual([]);
    expect(r.buyers.consistent).toBe(true);
  });

  it('embudo apagado: bloqueado, sin segmentos', () => {
    const input = dataset();
    input.config.enabled = false;
    expect(buildStageImpact(input)).toMatchObject({ blocked: 'disabled', segments: [] });
  });

  it('más eventos que el límite: bloquea en vez de analizar a medias', () => {
    const input = dataset();
    const extra = Array.from({ length: STAGE_LIMITS.maxEvents + 1 }, (_, i) => ({ ...input.events[0], opportunityKey: `x${i}`, eventKey: `x${i}` }));
    input.events = extra;
    const r = buildStageImpact(input);
    expect(r.blocked).toBe('too_many_events');
    expect(r.segments).toEqual([]);
  });

  it('sin eventos: informe vacío y coherente', () => {
    const input = dataset();
    input.events = [];
    const r = buildStageImpact(input);
    expect(r).toMatchObject({ blocked: null, segments: [], attribution: { opportunities: 0 }, buyers: { attendeesWhoBought: 0, consistent: true } });
  });
});

// ── Puertas de acceso y lectura ─────────────────────────────────────────────────────────────────────────────────────

describe('stageImpactAccess', () => {
  it('orden fijo: calidad, conexión, embudo, encendido', () => {
    const ok = { quality: true, connected: true, connectionOk: true, config: { enabled: true } };
    expect(stageImpactAccess(ok)).toBeNull();
    expect(stageImpactAccess({ ...ok, quality: false, connected: false })).toEqual({ state: 'sin_calidad' });
    expect(stageImpactAccess({ ...ok, connected: false })).toEqual({ state: 'sin_conexion' });
    expect(stageImpactAccess({ ...ok, connectionOk: false })).toEqual({ state: 'sin_conexion' });
    expect(stageImpactAccess({ ...ok, config: null })).toEqual({ state: 'sin_embudo' });
    expect(stageImpactAccess({ ...ok, config: { enabled: false } })).toEqual({ state: 'apagado' });
  });
});

describe('loadStageImpact', () => {
  const CONFIG_ROW = { id: CFG, pipelineId: 'pipe-clase', steps: STEPS, enabled: true };

  it('ids inválidos: error sin tocar la base de datos', async () => {
    await expect(loadStageImpact(T, 'no-uuid', 'pipe-clase', NOW)).rejects.toBeInstanceOf(StageImpactError);
    await expect(loadStageImpact(T, C, 'pipe con espacios', NOW)).rejects.toBeInstanceOf(StageImpactError);
    await expect(loadStageImpact('x', C, 'pipe-clase', NOW)).rejects.toBeInstanceOf(StageImpactError);
    expect(h.selects).toBe(0);
  });

  it('cliente de otro tenant: «Cliente no encontrado»', async () => {
    h.results = [[]];
    await expect(loadStageImpact(T, C, 'pipe-clase', NOW)).rejects.toThrow('Cliente no encontrado.');
  });

  it('sin consulta legal o sin autorización: sin_calidad y no lee eventos', async () => {
    h.legal = false;
    h.results = [[{ id: C }]];
    expect(await loadStageImpact(T, C, 'pipe-clase', NOW)).toEqual({ state: 'sin_calidad' });
    h.legal = true;
    h.authorized = false;
    h.results = [[{ id: C }]];
    expect(await loadStageImpact(T, C, 'pipe-clase', NOW)).toEqual({ state: 'sin_calidad' });
    expect(h.selects).toBe(2); // solo la comprobación del cliente, una por llamada
  });

  it('GoHighLevel desconectado o en error: sin_conexion', async () => {
    h.conn = { connected: false, status: null };
    h.results = [[{ id: C }], [CONFIG_ROW]];
    expect(await loadStageImpact(T, C, 'pipe-clase', NOW)).toEqual({ state: 'sin_conexion' });
    h.conn = { connected: true, status: 'error' };
    h.results = [[{ id: C }], [CONFIG_ROW]];
    expect(await loadStageImpact(T, C, 'pipe-clase', NOW)).toEqual({ state: 'sin_conexion' });
    expect(h.selects).toBe(4); // cliente + embudo; nunca eventos
  });

  it('sin embudo o apagado', async () => {
    h.results = [[{ id: C }], []];
    expect(await loadStageImpact(T, C, 'pipe-clase', NOW)).toEqual({ state: 'sin_embudo' });
    h.results = [[{ id: C }], [{ ...CONFIG_ROW, enabled: false }]];
    expect(await loadStageImpact(T, C, 'pipe-clase', NOW)).toEqual({ state: 'apagado' });
  });

  it('con todo en orden devuelve el informe agregado', async () => {
    const d = dataset();
    h.results = [[{ id: C }], [CONFIG_ROW], d.events, d.links, d.leads];
    const res = await loadStageImpact(T, C, 'pipe-clase', NOW);
    expect(res.state).toBe('ok');
    if (res.state === 'ok') {
      expect(res.report.pipelineId).toBe('pipe-clase');
      expect(res.report.buyers.consistent).toBe(true);
      expect(res.report.segments[0].account.name).toBe('Cuenta Academia');
    }
    expect(h.selects).toBe(5);
  });
});

// ── Acción web ──────────────────────────────────────────────────────────────────────────────────────────────────────

describe('getStageImpactAction', () => {
  it('pide permiso de lector antes de nada; sin permiso no toca la base de datos', async () => {
    const r = await getStageImpactAction(C, 'pipe-clase');
    expect(r.ok).toBe(false);
    expect(h.asked).toEqual(['view']);
    expect(h.selects).toBe(0);
  });

  it('valida el cliente y el embudo antes de leer', async () => {
    h.allowed = new Set(['view']);
    expect(await getStageImpactAction('../otro', 'pipe-clase')).toEqual({ ok: false, error: 'Cliente no encontrado' });
    expect(await getStageImpactAction(C, 'x'.repeat(200))).toEqual({ ok: false, error: 'Embudo no válido' });
    expect(await getStageImpactAction(C, null as unknown as string)).toEqual({ ok: false, error: 'Embudo no válido' });
    expect(h.selects).toBe(0);
  });

  it('usa el tenant del usuario y devuelve el estado tipado', async () => {
    h.allowed = new Set(['view']);
    h.legal = false;
    h.results = [[{ id: C }]];
    expect(await getStageImpactAction(C, 'pipe-clase')).toEqual({ ok: true, impact: { state: 'sin_calidad' } });
  });

  it('los fallos internos llegan genéricos, sin detalle de la base de datos', async () => {
    h.allowed = new Set(['view']);
    h.throwOnSelect = new Error('failed query: select * from "ads_ghl_stage_events" where tenant_id = $1');
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await getStageImpactAction(C, 'pipe-clase');
    spy.mockRestore();
    expect(r).toEqual({ ok: false, error: 'No se pudo leer el impacto por etapa' });
  });
});

// ── Comprobaciones estáticas ────────────────────────────────────────────────────────────────────────────────────────

describe('código: solo lectura y aislamiento', () => {
  const src = readFileSync(join(process.cwd(), 'lib/ads/stages/impact.ts'), 'utf8');
  const actions = readFileSync(join(process.cwd(), 'lib/ads/stages/impact-actions.ts'), 'utf8');

  it('no escribe nada ni llama a servicios externos', () => {
    expect(src).not.toMatch(/\.(insert|update|delete)\(/);
    expect(src).not.toMatch(/fetch\(|uploadClick|createClientMessage|updateTaskStatus/);
    expect(actions).not.toMatch(/\.(insert|update|delete)\(/);
  });

  it('cada lectura de tablas con datos de cliente filtra por tenant y cliente', () => {
    for (const t of ['adsGhlStageConfigs', 'adsGhlStageEvents', 'adsLeadLinks', 'clientLeads']) {
      const where = new RegExp(`\\.from\\(${t}\\)\\s*\\.where\\(and\\(eq\\(${t}\\.tenantId, tenantId\\), eq\\(${t}\\.clientId, clientId\\)`);
      expect(src, t).toMatch(where);
    }
    expect(src).toMatch(/import 'server-only'/);
  });

  it("el archivo 'use server' solo exporta la acción y comprueba el permiso", () => {
    expect(actions.startsWith("'use server'")).toBe(true);
    const exports = [...actions.matchAll(/^export\s+(\w+(?:\s+\w+)?)\s+(\w+)/gm)].map((m) => `${m[1]} ${m[2]}`);
    expect(exports).toEqual(['async function getStageImpactAction']);
    expect(actions).toMatch(/requirePermission\('view'\)/);
  });
});
