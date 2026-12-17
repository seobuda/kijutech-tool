// ADS-17-EXECUI (17 dic 2026): ensayo de cambios en Planificación. Datos sintéticos, sin base de datos ni Google.
//  - Aislamiento: el paquete y el resultado no llevan ids nativos, customerId, organización ni cliente; una referencia de
//    otra foto o de otra fuente se rechaza; la acción exige permiso de edición y una cuenta de la organización.
//  - Motor real (lib/ads/execution/engine.ts): paso máximo, límite del acuerdo, manos quietas, «ya está así».
//  - Degradar lo no fiable: la foto guardada nunca sale aplicable; sin ids de franjas, el horario va a mano; las técnicas
//    sin datos guardados no se ensayan con la cuenta real.
//  - Vuelta atrás ensayada sin red: deja la foto como estaba.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyChanges, buildRehearsal, requestToChanges, type RawAccount } from '@/lib/ads/preview/build';
import { exampleAccount } from '@/lib/ads/preview/example';
import { simulateRehearsal } from '@/lib/ads/preview/simulate';
import { MAX_EVIDENCE_LINES, type RehearsalRequest, type RehearsalResult } from '@/lib/ads/preview/contract';

const NOW = new Date('2026-12-17T10:00:00Z');
const TENANT = '11111111-1111-4111-8111-111111111111';
const CLIENT = '22222222-2222-4222-8222-222222222222';
const ACC = '33333333-3333-4333-8333-333333333333';
const CUSTOMER = '9876543210';

function realRaw(over: Partial<RawAccount> = {}): RawAccount {
  return {
    source: 'real',
    simulated: false,
    scope: { tenantId: TENANT, clientId: CLIENT, accountId: ACC, customerId: CUSTOMER },
    currency: 'EUR',
    capturedAt: '2026-12-17T06:00:00Z',
    live: false,
    campaigns: [
      { nativeId: '77700011', name: 'Sintética A', status: 'ENABLED', channelType: 'SEARCH', biddingStrategyType: 'MAXIMIZE_CONVERSIONS', portfolio: false, budgetNativeId: '88800011', targetCpa: 40, schedule: null },
      { nativeId: '77700022', name: 'Sintética B', status: 'PAUSED', channelType: 'SEARCH', biddingStrategyType: 'MANUAL_CPC', portfolio: false, budgetNativeId: '88800022', targetCpa: null, schedule: [{ day: 'MONDAY', startHour: 9, startMinute: 0, endHour: 18, endMinute: 0 }] },
      { nativeId: '77700033', name: 'Eliminada', status: 'REMOVED', channelType: 'SEARCH', biddingStrategyType: 'MANUAL_CPC', portfolio: false, budgetNativeId: null, targetCpa: null, schedule: null }
    ],
    budgets: [
      { nativeId: '88800011', amount: 50, period: 'DAILY', shared: false },
      { nativeId: '88800022', amount: 20, period: 'DAILY', shared: false }
    ],
    adGroups: [],
    proposals: [
      { id: 'p1', capability: 'CUO-02', capLabel: 'Cuota perdida por presupuesto', title: 'Cuota perdida en A', risk: 'R2', status: 'mal', lines: Array.from({ length: 10 }, (_, i) => `Línea ${i + 1}`), campaignNativeIds: ['77700011'] },
      { id: 'p2', capability: 'PUJ-10', capLabel: 'CPC', title: 'Solo con CPC por grupo', risk: 'R2', status: 'mal', lines: [], campaignNativeIds: [] },
      { id: 'p3', capability: 'CUO-02', capLabel: 'Cuota', title: 'Ya bien', risk: 'R2', status: 'bien', lines: [], campaignNativeIds: [] },
      { id: 'p4', capability: 'LAN-01', capLabel: 'Calidad', title: 'Sin técnica', risk: 'R1', status: 'mal', lines: [], campaignNativeIds: [] }
    ],
    limits: { agreed: true, monthlyBudgetMax: 2500, cplMax: 50 },
    ...over
  };
}

const req = (r: Partial<RehearsalRequest> & Pick<RehearsalRequest, 'technique' | 'values'>): RehearsalRequest => ({ source: 'real', proposalRef: null, campaignRef: 'C1', ...r });
const ok = (r: RehearsalResult) => {
  if (!r.ok) throw new Error(r.error);
  return r;
};
const SECRETS = [TENANT, CLIENT, ACC, CUSTOMER, '77700011', '77700022', '88800011', '88800022'];

describe('ensayo · construcción y aislamiento', () => {
  it('el paquete público no lleva ids nativos, customerId, organización ni cliente; solo referencias opacas', () => {
    const ctx = buildRehearsal(realRaw());
    const json = JSON.stringify(ctx.bundle);
    for (const s of SECRETS) expect(json).not.toContain(s);
    expect(ctx.bundle.campaigns.map((c) => c.ref)).toEqual(['C1', 'C2']);
    expect(ctx.bundle.campaigns.map((c) => c.name)).not.toContain('Eliminada');
  });

  it('solo propuestas «que mirar» con técnica ensayable; evidencia recortada', () => {
    const { bundle } = buildRehearsal(realRaw());
    expect(bundle.proposals.map((p) => p.title)).toEqual(['Cuota perdida en A']);
    expect(bundle.proposals[0].evidence).toHaveLength(MAX_EVIDENCE_LINES);
    expect(bundle.proposals[0].campaignRefs).toEqual(['C1']);
  });

  it('con la cuenta real, lo que no se guarda (CPC por grupo, redes, dispositivo, zona) no se ensaya', () => {
    const ctx = buildRehearsal(realRaw());
    expect(ctx.bundle.techniques).not.toEqual(expect.arrayContaining(['T18']));
    expect(ctx.bundle.unsupported.map((u) => u.technique).sort()).toEqual(['T18', 'T35', 'T36', 'T37']);
    const r = simulateRehearsal(ctx, req({ technique: 'T35', values: { form: 'redes', searchPartners: false, display: false } }), NOW);
    expect(r.ok).toBe(false);
  });

  it('sin cliente enlazado no hay ensayo con la cuenta', () => {
    const ctx = buildRehearsal(realRaw({ scope: { tenantId: TENANT, clientId: null, accountId: ACC, customerId: CUSTOMER } }));
    expect(ctx.bundle.unavailable).toMatch(/cliente/);
    expect(simulateRehearsal(ctx, req({ technique: 'T47', values: { form: 'presupuesto', amount: 55 } }), NOW).ok).toBe(false);
  });

  it('rechaza referencias ajenas, otra fuente, técnica fuera de la propuesta y valores no válidos', () => {
    const ctx = buildRehearsal(realRaw());
    const bad: unknown[] = [
      null,
      'texto',
      req({ campaignRef: 'C9', technique: 'T47', values: { form: 'presupuesto', amount: 55 } }),
      req({ campaignRef: '77700011', technique: 'T47', values: { form: 'presupuesto', amount: 55 } }),
      { ...req({ technique: 'T47', values: { form: 'presupuesto', amount: 55 } }), source: 'ejemplo' },
      req({ proposalRef: 'P1', technique: 'T43', values: { form: 'objetivo_cpa', targetCpa: 42 } }),
      req({ proposalRef: 'P99', technique: 'T47', values: { form: 'presupuesto', amount: 55 } }),
      req({ technique: 'T47', values: { form: 'objetivo_cpa', targetCpa: 42 } }),
      req({ technique: 'T47', values: { form: 'presupuesto', amount: -5 } }),
      req({ technique: 'T47', values: { form: 'presupuesto', amount: Number.NaN } }),
      req({ technique: 'T15', values: { form: 'horario', allDay: false, days: 'todos', startHour: 20, endHour: 8 } }),
      req({ technique: 'T15', values: { form: 'horario', allDay: false, days: 'otro' as never, startHour: 8, endHour: 20 } }),
      req({ technique: 'T99' as never, values: { form: 'presupuesto', amount: 55 } })
    ];
    for (const b of bad) {
      const r = simulateRehearsal(ctx, b, NOW);
      expect(r.ok, JSON.stringify(b)).toBe(false);
      if (!r.ok) for (const s of SECRETS) expect(r.error).not.toContain(s);
    }
  });

  it('una referencia válida en el ejemplo no abre la cuenta real (cada foto tiene sus referencias)', () => {
    const example = buildRehearsal(exampleAccount(NOW));
    const realCtx = buildRehearsal(realRaw({ campaigns: [realRaw().campaigns[0]] }));
    expect(example.bundle.campaigns.length).toBeGreaterThan(1);
    expect(requestToChanges(realCtx, req({ campaignRef: 'C3', technique: 'T47', values: { form: 'presupuesto', amount: 55 } })).ok).toBe(false);
  });

  it('applyChanges no muta la foto de entrada', () => {
    const ctx = buildRehearsal(realRaw());
    const before = JSON.stringify(ctx.snapshot);
    const after = applyChanges(ctx.snapshot, [{ kind: 'presupuesto', budgetId: '88800011', amount: 60 }]);
    expect(JSON.stringify(ctx.snapshot)).toBe(before);
    expect(after.budgets.find((b) => b.id === '88800011')?.amount).toBe(60);
  });
});

describe('ensayo · motor real y degradación', () => {
  it('la foto guardada nunca sale aplicable: presupuesto +10 % → a mano, con la vuelta atrás que deja todo igual', () => {
    const ctx = buildRehearsal(realRaw());
    const r = ok(simulateRehearsal(ctx, req({ proposalRef: 'P1', technique: 'T47', values: { form: 'presupuesto', amount: 55 } }), NOW));
    expect(r.mode).toBe('manual');
    expect(r.reasons.join(' ')).toMatch(/lo guardado|foto/);
    expect(r.diffs[0]).toMatchObject({ fieldLabel: 'Presupuesto diario', deltaPct: 10 });
    expect(r.evidence).toHaveLength(MAX_EVIDENCE_LINES);
    expect(r.revert.check?.restores).toBe(true);
    expect(r).not.toHaveProperty('operations');
    const json = JSON.stringify(r);
    for (const s of SECRETS) expect(json).not.toContain(s);
  });

  it('paso de más del 20 % y total por encima del acuerdo → no se puede', () => {
    const ctx = buildRehearsal(realRaw());
    const step = ok(simulateRehearsal(ctx, req({ technique: 'T47', values: { form: 'presupuesto', amount: 65 } }), NOW));
    expect(step.mode).toBe('bloqueado');
    expect(step.issues.map((i) => i.message).join(' ')).toMatch(/20 %/);
    const tight = buildRehearsal(realRaw({ limits: { agreed: true, monthlyBudgetMax: 2200, cplMax: 50 } }));
    const over = ok(simulateRehearsal(tight, req({ technique: 'T47', values: { form: 'presupuesto', amount: 55 } }), NOW));
    expect(over.mode).toBe('bloqueado');
    const noDeal = buildRehearsal(realRaw({ limits: { agreed: false, monthlyBudgetMax: null, cplMax: null } }));
    expect(ok(simulateRehearsal(noDeal, req({ technique: 'T47', values: { form: 'presupuesto', amount: 55 } }), NOW)).mode).toBe('bloqueado');
  });

  it('objetivo por encima del CPL máximo → no se puede; el mismo valor → ya está así', () => {
    const ctx = buildRehearsal(realRaw());
    expect(ok(simulateRehearsal(ctx, req({ technique: 'T43', values: { form: 'objetivo_cpa', targetCpa: 60 } }), NOW)).mode).toBe('bloqueado');
    expect(ok(simulateRehearsal(ctx, req({ technique: 'T43', values: { form: 'objetivo_cpa', targetCpa: 40 } }), NOW)).mode).toBe('sin_cambios');
  });

  it('programación guardada sin ids de franjas → a mano con su motivo, y copia del horario anterior', () => {
    const ctx = buildRehearsal(realRaw());
    expect(ctx.scheduleUnreliable.has('77700022')).toBe(true);
    const r = ok(simulateRehearsal(ctx, req({ campaignRef: 'C2', technique: 'T15', values: { form: 'horario', allDay: false, days: 'laborables', startHour: 8, endHour: 20 } }), NOW));
    expect(r.mode).toBe('manual');
    expect(r.reasons.join(' ')).toMatch(/identificadores de las franjas/);
    expect(r.previousSchedules[0].slots[0]).toMatch(/lun 09-18/);
  });

  it('manos quietas en el ejemplo → no se puede', () => {
    const ctx = buildRehearsal(exampleAccount(NOW));
    const r = ok(simulateRehearsal(ctx, { source: 'ejemplo', proposalRef: null, technique: 'T47', campaignRef: 'C3', values: { form: 'presupuesto', amount: 27 } }, NOW));
    expect(r.mode).toBe('bloqueado');
    expect(r.issues.some((i) => /manos quietas/.test(i.message))).toBe(true);
  });

  it('ejemplo: la madrugada en Smart Bidding se ensaya, va marcada como ficticia y la vuelta atrás deja todo igual', () => {
    const ctx = buildRehearsal(exampleAccount(NOW));
    expect(ctx.bundle.source).toBe('ejemplo');
    const r = ok(simulateRehearsal(ctx, { source: 'ejemplo', proposalRef: 'P1', technique: 'T13', campaignRef: 'C1', values: { form: 'horario', allDay: false, days: 'todos', startHour: 7, endHour: 24 } }, NOW));
    expect(r.source).toBe('ejemplo');
    expect(r.mode).toBe('manual');
    expect(r.reasons.join(' ')).toMatch(/Ejemplo ficticio|sin verificar/);
    expect(r.diffs.length).toBe(7);
    expect(r.revert.check?.restores).toBe(true);
    expect(JSON.stringify(r)).not.toContain('1234567890');
  });

  it('ejemplo: ajuste por dispositivo distinto de −100 % con Smart Bidding → no se puede; −100 % → a mano', () => {
    const ctx = buildRehearsal(exampleAccount(NOW));
    const base = { source: 'ejemplo' as const, proposalRef: null, technique: 'T36' as const, campaignRef: 'C1' };
    expect(ok(simulateRehearsal(ctx, { ...base, values: { form: 'dispositivo', device: 'MOBILE', modifierPct: 20 } }, NOW)).mode).toBe('bloqueado');
    expect(ok(simulateRehearsal(ctx, { ...base, values: { form: 'dispositivo', device: 'TABLET', modifierPct: -100 } }, NOW)).mode).toBe('manual');
  });

  it('ejemplo: CPC de un grupo de otra campaña se rechaza; el suyo se ensaya', () => {
    const ctx = buildRehearsal(exampleAccount(NOW));
    const g1 = ctx.bundle.adGroups.find((g) => g.name === 'Reforma de baño')!;
    const other = ctx.bundle.adGroups.find((g) => g.name === 'Urgencias 24 h')!;
    const base = { source: 'ejemplo' as const, proposalRef: null, technique: 'T18' as const, campaignRef: g1.campaignRef };
    expect(simulateRehearsal(ctx, { ...base, values: { form: 'cpc_grupo', adGroupRef: other.ref, cpc: 1 } }, NOW).ok).toBe(false);
    expect(ok(simulateRehearsal(ctx, { ...base, values: { form: 'cpc_grupo', adGroupRef: g1.ref, cpc: 1.3 } }, NOW)).mode).toBe('manual');
  });
});

// --- Acción del servidor: permiso y cuenta de la organización --------------------------------------------------------------

const perms = vi.hoisted(() => ({ user: null as null | { id: number; tenantId: string } }));
vi.mock('@/lib/auth/permissions', () => ({ getUserIfAllowed: vi.fn(async () => perms.user) }));
vi.mock('@/lib/ads/preview/load', async () => {
  const build = await import('@/lib/ads/preview/build');
  const ex = await import('@/lib/ads/preview/example');
  return {
    loadRehearsal: vi.fn(async (tenantId: string, accountId: string, source: string) => {
      if (tenantId !== TENANT || accountId !== ACC) return null;
      return source === 'ejemplo' ? build.buildRehearsal(ex.exampleAccount()) : build.buildRehearsal(realRaw());
    })
  };
});

describe('ensayo · acción del servidor', () => {
  beforeEach(() => {
    perms.user = null;
  });

  it('sin permiso de edición no ensaya', async () => {
    const { simulateRehearsalAction } = await import('@/lib/ads/preview/actions');
    const r = await simulateRehearsalAction(ACC, req({ technique: 'T47', values: { form: 'presupuesto', amount: 55 } }));
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/permiso/) });
  });

  it('una cuenta de otra organización o un id mal formado no se acepta, tampoco para el ejemplo', async () => {
    perms.user = { id: 1, tenantId: '44444444-4444-4444-8444-444444444444' };
    const { simulateRehearsalAction } = await import('@/lib/ads/preview/actions');
    expect((await simulateRehearsalAction(ACC, req({ technique: 'T47', values: { form: 'presupuesto', amount: 55 } }))).ok).toBe(false);
    expect((await simulateRehearsalAction(ACC, { ...req({ technique: 'T47', values: { form: 'presupuesto', amount: 55 } }), source: 'ejemplo' })).ok).toBe(false);
    perms.user = { id: 1, tenantId: TENANT };
    expect((await simulateRehearsalAction('../otra', req({ technique: 'T47', values: { form: 'presupuesto', amount: 55 } }))).ok).toBe(false);
    expect((await simulateRehearsalAction(ACC, { source: 'vivo' })).ok).toBe(false);
  });

  it('con permiso y cuenta propia ensaya y no devuelve ids', async () => {
    perms.user = { id: 1, tenantId: TENANT };
    const { simulateRehearsalAction } = await import('@/lib/ads/preview/actions');
    const r = ok(await simulateRehearsalAction(ACC, req({ technique: 'T47', values: { form: 'presupuesto', amount: 55 } })));
    expect(r.mode).toBe('manual');
    for (const s of SECRETS) expect(JSON.stringify(r)).not.toContain(s);
  });
});
