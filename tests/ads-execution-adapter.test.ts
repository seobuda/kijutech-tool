// ADS-17-EXEC (17 dic 2026): confirmación humana (caducidad, un solo uso, idempotencia) y adaptador con transporte
// inyectable BLOQUEADO por defecto. Solo transporte simulado: ninguna conexión viva, ningún dato real.
import { describe, expect, it } from 'vitest';
import {
  BLOCKED_TRANSPORT,
  createMemoryConfirmationStore,
  createSimulatedTransport,
  EXEC_TICKET_TTL_MINUTES,
  executePreview,
  IDEMPOTENCY_WINDOW_HOURS,
  issueConfirmation,
  OPERATION_SHAPES,
  previewChange,
  toExecutionView,
  type AccountSnapshot,
  type ExecActor,
  type ExecTransport,
  type ExecutionPreview
} from '@/lib/ads/execution';

const NOW = new Date('2026-12-17T10:00:00Z');
const CID = '1234567890';
const scope = { tenantId: 'tenant-a', clientId: 'cliente-a', accountId: 'cuenta-a', customerId: CID };
const editor: ExecActor = { kind: 'humano', userId: 7, tenantId: 'tenant-a', permissions: { edit: true, admin: false } };
const admin: ExecActor = { ...editor, userId: 8, permissions: { edit: true, admin: true } };
const at = (min: number) => new Date(NOW.getTime() + min * 60_000);

function snap(amount = 50): AccountSnapshot {
  return {
    customerId: CID,
    currency: 'EUR',
    capturedAt: '2026-12-17T09:58:00Z',
    live: true,
    campaigns: [
      {
        id: '111',
        name: 'Búsqueda',
        status: 'ENABLED',
        channelType: 'SEARCH',
        biddingStrategyType: 'MAXIMIZE_CONVERSIONS',
        portfolioStrategy: false,
        budgetId: '501',
        networks: { googleSearch: true, searchPartners: true, display: false },
        geoTargetType: 'PRESENCE',
        targetCpa: 30,
        locations: [{ criterionId: '9001', geoTargetConstantId: '1005402' }],
        devices: [],
        schedule: []
      }
    ],
    budgets: [{ id: '501', amount, shared: false, campaignIds: ['111'] }],
    adGroups: [],
    conversionActions: []
  };
}

const budgetPreview = (amount = 55, compatVerified = true): ExecutionPreview =>
  previewChange({
    scope,
    technique: 'T47',
    changes: [{ kind: 'presupuesto', budgetId: '501', amount }],
    snapshot: snap(),
    limits: { agreed: true, monthlyBudgetMax: 4000, cplMax: 40 },
    compat: compatVerified ? { apiVersion: 'v26', verifiedShapes: OPERATION_SHAPES } : undefined,
    now: NOW
  });

async function ready(preview = budgetPreview(), actor: ExecActor = admin) {
  const store = createMemoryConfirmationStore();
  const issued = await issueConfirmation(preview, actor, store, NOW);
  if (!issued.ok) throw new Error(issued.error);
  return { store, ticket: issued.ticket, preview };
}

describe('ADS-17-EXEC · billete de confirmación', () => {
  it('solo una persona con permiso de su organización; R3 solo administrador', async () => {
    const store = createMemoryConfirmationStore();
    const p = budgetPreview();
    expect(await issueConfirmation(p, { ...editor, kind: 'ia' }, store, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/persona/) });
    expect(await issueConfirmation(p, { ...editor, kind: 'sistema' }, store, NOW)).toMatchObject({ ok: false });
    expect(await issueConfirmation(p, { ...editor, tenantId: 'tenant-b' }, store, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/otra organización/) });
    expect(await issueConfirmation(p, { ...editor, permissions: { edit: false, admin: false } }, store, NOW)).toMatchObject({ ok: false });
    expect(await issueConfirmation(p, { ...editor, userId: 0 }, store, NOW)).toMatchObject({ ok: false });
    const r3 = previewChange({
      scope,
      technique: 'T43',
      changes: [{ kind: 'objetivo_cpa', campaignId: '111', targetCpa: 33 }],
      snapshot: snap(),
      limits: { agreed: true, monthlyBudgetMax: 4000, cplMax: 40 },
      compat: { apiVersion: 'v26', verifiedShapes: OPERATION_SHAPES },
      now: NOW
    });
    expect(r3.mode).toBe('api');
    expect(await issueConfirmation(r3, editor, store, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/administrador/) });
    expect((await issueConfirmation(r3, admin, store, NOW)).ok).toBe(true);
    expect(store.size()).toBe(1);
  });

  it('no se emite para una vista previa manual, bloqueada o caducada', async () => {
    const store = createMemoryConfirmationStore();
    expect(await issueConfirmation(budgetPreview(55, false), admin, store, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/a mano/) });
    expect(await issueConfirmation(budgetPreview(80), admin, store, NOW)).toMatchObject({ ok: false });
    expect(await issueConfirmation(budgetPreview(), admin, store, at(16))).toMatchObject({ ok: false, error: expect.stringMatching(/caducado/) });
    expect(store.size()).toBe(0);
  });

  it('caduca a los minutos fijados y lleva la clave de idempotencia del cambio', async () => {
    const { ticket } = await ready();
    expect(Date.parse(ticket.expiresAt) - NOW.getTime()).toBe(EXEC_TICKET_TTL_MINUTES * 60_000);
    expect(ticket.idempotencyKey).toMatch(/^[0-9a-f]{64}$/);
    const again = await ready();
    expect(again.ticket.idempotencyKey).toBe(ticket.idempotencyKey);
    expect(again.ticket.id).not.toBe(ticket.id);
  });

  it('el almacén aísla por organización', async () => {
    const { store, ticket, preview } = await ready();
    expect(await store.spend({ tenantId: 'tenant-b', ticketId: ticket.id, previewHash: preview.previewHash, opsHash: preview.opsHash, now: NOW })).toBeNull();
    expect(await store.spend({ tenantId: 'tenant-a', ticketId: ticket.id, previewHash: preview.previewHash, opsHash: preview.opsHash, now: NOW })).not.toBeNull();
  });
});

describe('ADS-17-EXEC · adaptador', () => {
  it('sin transporte: bloqueado, no se manda nada y el billete no se gasta', async () => {
    const { store, ticket, preview } = await ready();
    const r = await executePreview(preview, ticket.id, admin, { store, current: snap(), now: at(1) });
    expect(r.status).toBe('bloqueado');
    expect(r.transport).toBe('bloqueado');
    expect(await BLOCKED_TRANSPORT.mutate({ customerId: CID, operations: [], validateOnly: true, partialFailure: false, idempotencyKey: 'x' })).toMatchObject({ ok: false });
    expect(await store.spend({ tenantId: 'tenant-a', ticketId: ticket.id, previewHash: preview.previewHash, opsHash: preview.opsHash, now: at(1) })).not.toBeNull();
  });

  it('un transporte vivo se rechaza: la conexión viva no está autorizada', async () => {
    const { store, ticket, preview } = await ready();
    let called = 0;
    const live: ExecTransport = {
      kind: 'vivo',
      async mutate() {
        called++;
        return { ok: true, resourceNames: [] };
      }
    };
    const r = await executePreview(preview, ticket.id, admin, { store, current: snap(), now: at(1), transport: live });
    expect(r.status).toBe('bloqueado');
    expect(r.message).toMatch(/no está autorizada/);
    expect(called).toBe(0);
  });

  it('simulado: valida primero, aplica después, todo o nada y con la misma clave', async () => {
    const { store, ticket, preview } = await ready();
    const t = createSimulatedTransport();
    const r = await executePreview(preview, ticket.id, admin, { store, current: snap(), now: at(1), transport: t });
    expect(r.status).toBe('ejecutado');
    expect(t.calls.map((c) => c.validateOnly)).toEqual([true, false]);
    expect(t.calls.every((c) => c.partialFailure === false && c.idempotencyKey === ticket.idempotencyKey && c.customerId === CID)).toBe(true);
    expect(t.calls[1].operations).toEqual(preview.operations.map((o) => o.operation));
    expect(r.resourceNames).toHaveLength(1);
    expect(r.revert).toMatchObject({ kind: 'cambios', changes: [{ kind: 'presupuesto', budgetId: '501', amount: 50 }] });
    expect(toExecutionView(r)).toMatchObject({ status: 'ejecutado', statusLabel: 'Aplicado' });
  });

  it('el billete se gasta una vez y caduca', async () => {
    const { store, ticket, preview } = await ready();
    const t = createSimulatedTransport();
    expect((await executePreview(preview, ticket.id, admin, { store, current: snap(), now: at(1), transport: t, validateOnly: true })).status).toBe('validado');
    const again = await executePreview(preview, ticket.id, admin, { store, current: snap(), now: at(2), transport: t });
    expect(again.status).toBe('rechazado');
    expect(again.message).toMatch(/billete/);
    const late = await ready();
    expect((await executePreview(late.preview, late.ticket.id, admin, { store: late.store, current: snap(), now: at(EXEC_TICKET_TTL_MINUTES + 1), transport: t })).status).toBe('rechazado');
  });

  it('idempotencia: el mismo cambio con otro billete no se manda otra vez dentro de la ventana', async () => {
    const { store, ticket, preview } = await ready();
    const t = createSimulatedTransport();
    expect((await executePreview(preview, ticket.id, admin, { store, current: snap(), now: at(1), transport: t })).status).toBe('ejecutado');
    const second = await issueConfirmation(preview, admin, store, at(2));
    if (!second.ok) throw new Error(second.error);
    const rep = await executePreview(preview, second.ticket.id, admin, { store, current: snap(), now: at(3), transport: t });
    expect(rep.status).toBe('repetido');
    expect(t.calls).toHaveLength(2);
    // Pasada la ventana, el mismo cambio (p. ej. tras volver atrás) se puede repetir con otra vista previa y otro billete.
    const later = new Date(NOW.getTime() + (IDEMPOTENCY_WINDOW_HOURS + 1) * 3_600_000);
    const p2 = previewChange({ scope, technique: 'T47', changes: [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], snapshot: { ...snap(), capturedAt: later.toISOString() }, limits: { agreed: true, monthlyBudgetMax: 4000, cplMax: 40 }, compat: { apiVersion: 'v26', verifiedShapes: OPERATION_SHAPES }, now: later });
    const third = await issueConfirmation(p2, admin, store, later);
    if (!third.ok) throw new Error(third.error);
    expect((await executePreview(p2, third.ticket.id, admin, { store, current: snap(), now: later, transport: t })).status).toBe('ejecutado');
  });

  it('deriva: si la cuenta cambió desde la vista previa, no se manda nada', async () => {
    const { store, ticket, preview } = await ready();
    const t = createSimulatedTransport();
    const r = await executePreview(preview, ticket.id, admin, { store, current: snap(52), now: at(1), transport: t });
    expect(r.status).toBe('rechazado');
    expect(r.message).toMatch(/ha cambiado/);
    expect(t.calls).toHaveLength(0);
    const other = { ...snap(), customerId: '9999999999' };
    const fresh = await ready();
    expect((await executePreview(fresh.preview, fresh.ticket.id, admin, { store: fresh.store, current: other, now: at(1), transport: t })).status).toBe('rechazado');
  });

  it('otra persona, otra organización u operaciones manipuladas: rechazado', async () => {
    const t = createSimulatedTransport();
    const a = await ready();
    expect((await executePreview(a.preview, a.ticket.id, { ...admin, userId: 99 }, { store: a.store, current: snap(), now: at(1), transport: t })).message).toMatch(/esta persona/);
    const b = await ready();
    expect((await executePreview(b.preview, b.ticket.id, { ...admin, tenantId: 'tenant-b' }, { store: b.store, current: snap(), now: at(1), transport: t })).status).toBe('rechazado');
    const c = await ready();
    const tampered: ExecutionPreview = JSON.parse(JSON.stringify(c.preview));
    (tampered.operations[0].operation.campaignBudgetOperation as { update: { amountMicros: string } }).update.amountMicros = '500000000';
    expect((await executePreview(tampered, c.ticket.id, admin, { store: c.store, current: snap(), now: at(1), transport: t })).message).toMatch(/no coinciden/);
    const d = await ready();
    const foreign: ExecutionPreview = JSON.parse(JSON.stringify(d.preview));
    foreign.operations = [{ shape: 'campana.redes', operation: { campaignOperation: { update: { resourceName: 'customers/1234567890/campaigns/111', status: 'REMOVED' }, updateMask: 'status' } } }];
    expect((await executePreview(foreign, d.ticket.id, admin, { store: d.store, current: snap(), now: at(1), transport: t })).message).toMatch(/rechazada/);
    expect(t.calls).toHaveLength(0);
  });

  it('una vista previa manual nunca se ejecuta', async () => {
    const store = createMemoryConfirmationStore();
    const t = createSimulatedTransport();
    const r = await executePreview(budgetPreview(55, false), 'cualquiera', admin, { store, current: snap(), now: at(1), transport: t });
    expect(r.status).toBe('rechazado');
    expect(t.calls).toHaveLength(0);
  });

  it('fallos del transporte: nada aplicado, sin guardar como hecho, sin detalle al usuario', async () => {
    const v = await ready();
    const tv = createSimulatedTransport({ failOnValidate: 'campo no reconocido customers/1234567890' });
    const rv = await executePreview(v.preview, v.ticket.id, admin, { store: v.store, current: snap(), now: at(1), transport: tv });
    expect(rv.status).toBe('error');
    expect(tv.calls).toHaveLength(1);
    expect(rv.message).not.toContain('1234567890');

    const s = await ready();
    const ts = createSimulatedTransport({ failWith: 'interno' });
    expect((await executePreview(s.preview, s.ticket.id, admin, { store: s.store, current: snap(), now: at(1), transport: ts })).status).toBe('error');
    const retry = await issueConfirmation(s.preview, admin, s.store, at(2));
    if (!retry.ok) throw new Error(retry.error);
    expect((await executePreview(s.preview, retry.ticket.id, admin, { store: s.store, current: snap(), now: at(3), transport: createSimulatedTransport() })).status).toBe('ejecutado');

    const x = await ready();
    const thrower: ExecTransport = {
      kind: 'simulado',
      async mutate() {
        throw new Error('secreto: token abc');
      }
    };
    const rx = await executePreview(x.preview, x.ticket.id, admin, { store: x.store, current: snap(), now: at(1), transport: thrower });
    expect(rx.status).toBe('error');
    expect(rx.message).not.toMatch(/secreto|token/);
  });

  it('ADS-V2-PERMISOS: el editor no recibe billete API ni en riesgo bajo', async () => {
    const store = createMemoryConfirmationStore();
    const p = budgetPreview();
    expect(p.mode).toBe('api');
    expect(await issueConfirmation(p, editor, store, NOW)).toMatchObject({ ok: false, error: expect.stringMatching(/administrador/) });
    expect(store.size()).toBe(0);
  });

  it('ADS-V2-PERMISOS: si pierde el rol de administrador antes de ejecutar, no se manda nada', async () => {
    const { store, ticket, preview } = await ready();
    const t = createSimulatedTransport();
    const demoted: ExecActor = { ...admin, permissions: { edit: true, admin: false } };
    expect((await executePreview(preview, ticket.id, demoted, { store, current: snap(), now: at(1), transport: t })).status).toBe('rechazado');
    expect(t.calls).toHaveLength(0);
  });
});
