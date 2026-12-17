// Módulo Google Ads · transporte REST del motor de ejecución (ADS-17-TRANSPORT, 17 dic 2026).
// Todo con datos sintéticos y emisores/lectores inyectados: ninguna prueba sale a internet ni toca la base de datos.
//  - Petición REST exacta (sin host ni credenciales) y barreras: cuenta, organización, permiso, lista blanca, todo o nada.
//  - Validación previa obligatoria, formas verificadas, solo personas, idempotencia y envío dudoso que no se repite.
//  - Transporte vivo siempre bloqueado.
//  - Foto de la cuenta con GAQL v26: pertenencia, permisos y nada inventado.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { EXEC_API_VERSION, LIVE_TRANSPORT_AUTHORIZED, type ExecActor, type ExecCompat, type ExecScope, type MutateRequest } from '@/lib/ads/execution/contract';
import { buildOp } from '@/lib/ads/execution/operations';
import { AdsApiError } from '@/lib/ads/client';
import { buildMutateHttpRequest, gateMutate, requiredShapes, scrubError, SNAPSHOT_GAQL, parseSnapshot, SnapshotError, type SnapshotRows } from '@/lib/ads/transport';
import { checkSnapshotAccess, createInjectedRestTransport, createLiveRestTransport, interpretMutateResponse, readExecSnapshot, type OwnedAccount, type RestSender, type SnapshotReader } from '@/lib/ads/transport/server';

const CID = '1234567890';
const OTHER = '9876543210';
const scope: ExecScope = { tenantId: 't-kiju', clientId: 'c-1', accountId: 'a-1', customerId: CID };
const human: ExecActor = { kind: 'humano', userId: 7, tenantId: 't-kiju', permissions: { edit: true, admin: false } };
const verified: ExecCompat = { apiVersion: EXEC_API_VERSION, verifiedShapes: ['presupuesto.importe', 'grupo.cpc'] };
const budgetOp = buildOp.budgetAmount(CID, '501', 42.5).operation;
const cpcOp = buildOp.adGroupCpc(CID, '601', 0.85).operation;
const req = (over: Partial<MutateRequest> = {}): MutateRequest => ({ customerId: CID, operations: [budgetOp], validateOnly: true, partialFailure: false, idempotencyKey: 'exec:prueba:0001', ...over });
const okSender = (names: string[] = [`customers/${CID}/campaignBudgets/501`]) =>
  vi.fn<RestSender>(async (r) => ({ status: 200, body: r.body.validateOnly ? {} : { mutateOperationResponses: names.map((resourceName) => ({ campaignBudgetResult: { resourceName } })) } }));

describe('transporte REST · petición exacta', () => {
  it('construye ruta relativa y cuerpo todo-o-nada, sin host ni credenciales', () => {
    const http = buildMutateHttpRequest(req());
    expect(http).toEqual({ method: 'POST', path: `/v26/customers/${CID}/googleAds:mutate`, body: { mutateOperations: [budgetOp], partialFailure: false, validateOnly: true } });
    expect(JSON.stringify(http)).not.toMatch(/https?:|authorization|developer-token|token/i);
  });
  it('rechaza cuenta o versión no válidas', () => {
    expect(() => buildMutateHttpRequest(req({ customerId: '123' }))).toThrow();
    expect(() => buildMutateHttpRequest(req(), 'latest')).toThrow();
  });
  it('quitar un criterio exige verificar zona y horario', () => {
    const remove = buildOp.criterionRemove(CID, '22', '33', 'criterio.horario.quitar').operation;
    expect(requiredShapes(CID, [remove]).sort()).toEqual(['criterio.horario.quitar', 'criterio.zona.quitar']);
  });
});

describe('transporte REST · barreras (gateMutate)', () => {
  const base = { scope, actor: human, compat: verified, apiVersion: EXEC_API_VERSION, injected: true, validatedBefore: true };
  it('admite la validación y el envío completo', () => {
    expect(gateMutate({ ...base, req: req() })).toBeNull();
    expect(gateMutate({ ...base, req: req({ validateOnly: false }) })).toBeNull();
  });
  it('aísla cuenta y organización y exige edición', () => {
    expect(gateMutate({ ...base, req: req({ customerId: OTHER }) })).toMatch(/otra cuenta/);
    expect(gateMutate({ ...base, actor: { ...human, tenantId: 't-otro' }, req: req() })).toMatch(/otra organización/);
    expect(gateMutate({ ...base, actor: { ...human, permissions: { edit: false, admin: false } }, req: req() })).toMatch(/edición/);
  });
  it('solo todo o nada, clave válida y lista blanca del motor', () => {
    expect(gateMutate({ ...base, req: { ...req(), partialFailure: true as unknown as false } })).toMatch(/todo o nada/);
    expect(gateMutate({ ...base, req: req({ idempotencyKey: 'x' }) })).toMatch(/idempotencia/);
    const pause = { campaignOperation: { update: { resourceName: `customers/${CID}/campaigns/22`, status: 'PAUSED' }, updateMask: 'status' } };
    expect(gateMutate({ ...base, req: req({ operations: [pause] }) })).toMatch(/no admitida/);
    const foreign = buildOp.budgetAmount(OTHER, '501', 10).operation;
    expect(gateMutate({ ...base, req: req({ operations: [foreign] }) })).toMatch(/no admitida/);
    expect(gateMutate({ ...base, apiVersion: 'v25', req: req() })).toMatch(/v26/);
  });
  it('el envío exige persona, transporte inyectado, formas verificadas y validación previa', () => {
    const send = req({ validateOnly: false });
    expect(gateMutate({ ...base, actor: { ...human, kind: 'ia' }, req: send })).toMatch(/persona/);
    expect(gateMutate({ ...base, injected: false, req: send })).toMatch(/inyectado/);
    expect(gateMutate({ ...base, compat: { apiVersion: EXEC_API_VERSION, verifiedShapes: [] }, req: send })).toMatch(/sin verificar/);
    expect(gateMutate({ ...base, compat: { apiVersion: 'v25', verifiedShapes: verified.verifiedShapes }, req: send })).toMatch(/versión/);
    expect(gateMutate({ ...base, validatedBefore: false, req: send })).toMatch(/validar/);
    // La validación sí la puede pedir la IA con permiso de edición (no cambia nada).
    expect(gateMutate({ ...base, actor: { ...human, kind: 'ia' }, validatedBefore: false, req: req() })).toBeNull();
  });
});

describe('transporte REST · transporte inyectado', () => {
  let clock = new Date('2026-12-17T10:00:00Z');
  const make = (sender: RestSender, compat: ExecCompat = verified) => createInjectedRestTransport({ scope, actor: human, sender, compat, now: () => clock });

  it('valida y después envía: dos peticiones, la segunda real', async () => {
    clock = new Date('2026-12-17T10:00:00Z');
    const sender = okSender();
    const t = make(sender);
    expect(t.kind).toBe('simulado');
    expect(await t.mutate(req())).toEqual({ ok: true, resourceNames: [] });
    expect(await t.mutate(req({ validateOnly: false }))).toEqual({ ok: true, resourceNames: [`customers/${CID}/campaignBudgets/501`] });
    expect(sender.mock.calls.map((c) => c[0].body.validateOnly)).toEqual([true, false]);
  });

  it('sin validación previa no envía nada', async () => {
    const sender = okSender();
    const r = await make(sender).mutate(req({ validateOnly: false }));
    expect(r.ok).toBe(false);
    expect(sender).not.toHaveBeenCalled();
  });

  it('validar unas operaciones no vale para otras', async () => {
    const sender = okSender();
    const t = make(sender);
    await t.mutate(req());
    const r = await t.mutate(req({ validateOnly: false, operations: [cpcOp] }));
    expect(r.ok).toBe(false);
    expect(sender).toHaveBeenCalledTimes(1);
  });

  it('la validación caduca y sirve para un solo envío', async () => {
    clock = new Date('2026-12-17T10:00:00Z');
    const sender = okSender();
    const t = make(sender);
    await t.mutate(req());
    clock = new Date('2026-12-17T10:11:00Z');
    expect((await t.mutate(req({ validateOnly: false }))).ok).toBe(false);
    await t.mutate(req());
    expect((await t.mutate(req({ validateOnly: false }))).ok).toBe(true);
    expect((await t.mutate(req({ validateOnly: false, idempotencyKey: 'exec:prueba:0002' }))).ok).toBe(false);
    clock = new Date('2026-12-17T10:00:00Z');
  });

  it('idempotencia: misma clave y operaciones → mismo resultado sin reenviar; otras operaciones → rechazo', async () => {
    const sender = okSender();
    const t = make(sender);
    await t.mutate(req());
    const first = await t.mutate(req({ validateOnly: false }));
    const again = await t.mutate(req({ validateOnly: false }));
    expect(again).toEqual(first);
    expect(sender).toHaveBeenCalledTimes(2);
    await t.mutate(req({ operations: [cpcOp] }));
    const clash = await t.mutate(req({ validateOnly: false, operations: [cpcOp] }));
    expect(clash).toEqual({ ok: false, error: expect.stringMatching(/ya se usó/) });
  });

  it('idempotencia: la repetición no gasta una validación nueva ni salta las barreras', async () => {
    clock = new Date('2026-12-17T10:00:00Z');
    const sender = okSender();
    const t = make(sender);
    await t.mutate(req());
    const first = await t.mutate(req({ validateOnly: false }));
    // Una validación nueva tras el envío sigue disponible después de una repetición.
    await t.mutate(req());
    expect(await t.mutate(req({ validateOnly: false }))).toEqual(first);
    expect((await t.mutate(req({ validateOnly: false, idempotencyKey: 'exec:prueba:0003' }))).ok).toBe(true);
    // Repetir con otra cuenta, sin todo-o-nada o con operaciones fuera de la lista blanca: rechazo, no el resultado guardado.
    expect(await t.mutate(req({ validateOnly: false, customerId: OTHER }))).toEqual({ ok: false, error: expect.stringMatching(/otra cuenta/) });
    expect((await t.mutate({ ...req({ validateOnly: false }), partialFailure: true as unknown as false })).ok).toBe(false);
    const pause = { campaignOperation: { update: { resourceName: `customers/${CID}/campaigns/22`, status: 'PAUSED' }, updateMask: 'status' } };
    expect(await t.mutate(req({ validateOnly: false, operations: [pause] }))).toEqual({ ok: false, error: expect.stringMatching(/no admitida/) });
    // Solo dos envíos reales (claves 0001 y 0003): ninguna repetición ni rechazo llegó al emisor.
    expect(sender.mock.calls.filter((c) => !c[0].body.validateOnly)).toHaveLength(2);
  });

  it('idempotencia: la repetición tras caducar la validación sigue dando el mismo resultado', async () => {
    clock = new Date('2026-12-17T10:00:00Z');
    const sender = okSender();
    const t = make(sender);
    await t.mutate(req());
    const first = await t.mutate(req({ validateOnly: false }));
    clock = new Date('2026-12-17T12:00:00Z');
    expect(await t.mutate(req({ validateOnly: false }))).toEqual(first);
    expect(sender).toHaveBeenCalledTimes(2);
    clock = new Date('2026-12-17T10:00:00Z');
  });

  it('idempotencia: alterar el resultado devuelto no cambia el guardado', async () => {
    const sender = okSender();
    const t = make(sender);
    await t.mutate(req());
    const first = await t.mutate(req({ validateOnly: false }));
    if (first.ok) first.resourceNames.push(`customers/${OTHER}/campaignBudgets/1`);
    expect(await t.mutate(req({ validateOnly: false }))).toEqual({ ok: true, resourceNames: [`customers/${CID}/campaignBudgets/501`] });
  });

  it('idempotencia: dos envíos simultáneos con la misma clave solo llegan una vez al emisor', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const sender = vi.fn<RestSender>(async (r) => {
      if (!r.body.validateOnly) await gate;
      return { status: 200, body: r.body.validateOnly ? {} : { mutateOperationResponses: [{ campaignBudgetResult: { resourceName: `customers/${CID}/campaignBudgets/501` } }] } };
    });
    const t = make(sender);
    await t.mutate(req());
    const p1 = t.mutate(req({ validateOnly: false }));
    const p2 = await t.mutate(req({ validateOnly: false }));
    expect(p2).toEqual({ ok: false, error: expect.stringMatching(/en curso/) });
    release();
    expect((await p1).ok).toBe(true);
    expect(sender).toHaveBeenCalledTimes(2);
  });

  it('idempotencia: una clave usada en otra instancia (otra persona u organización) no comparte resultado', async () => {
    const sender = okSender();
    const t1 = make(sender);
    await t1.mutate(req());
    await t1.mutate(req({ validateOnly: false }));
    const t2 = createInjectedRestTransport({ scope: { ...scope, tenantId: 't-otro' }, actor: { ...human, tenantId: 't-otro' }, sender, compat: verified });
    const r = await t2.mutate(req({ validateOnly: false }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).not.toMatch(/campaignBudgets/);
    const lector = createInjectedRestTransport({ scope, actor: { ...human, permissions: { edit: false, admin: false } }, sender, compat: verified });
    expect(await lector.mutate(req({ validateOnly: false }))).toEqual({ ok: false, error: expect.stringMatching(/edición/) });
    expect(sender).toHaveBeenCalledTimes(2);
  });

  it('un envío que falla por red no se repite solo con la misma clave', async () => {
    let n = 0;
    const sender = vi.fn<RestSender>(async (r) => {
      n++;
      if (!r.body.validateOnly) throw new Error('ECONNRESET secreto-interno');
      return { status: 200, body: {} };
    });
    const t = make(sender);
    await t.mutate(req());
    const r1 = await t.mutate(req({ validateOnly: false }));
    expect(r1.ok).toBe(false);
    if (!r1.ok) {
      expect(r1.error).toMatch(/No se sabe si el cambio se aplicó/);
      expect(r1.error).not.toMatch(/ECONNRESET|secreto/);
    }
    await t.mutate(req());
    expect(await t.mutate(req({ validateOnly: false }))).toEqual(r1);
    expect(n).toBe(3);
  });

  it('traduce el error de Google con el cliente oficial y sin datos personales', async () => {
    const body = { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'bad', details: [{ errors: [{ errorCode: { requestError: 'UNKNOWN' }, message: 'Fallo de ana@cliente.es tel +34 600 123 456' }] }] } };
    const r = await make(vi.fn<RestSender>(async () => ({ status: 400, body }))).mutate(req());
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).not.toMatch(/ana@cliente\.es|600 123 456/);
      expect(r.error).toMatch(/\[correo\]/);
    }
  });

  it('rechaza respuestas con recursos de otra cuenta o incompletas', () => {
    expect(interpretMutateResponse(CID, { status: 200, body: { mutateOperationResponses: [{ x: { resourceName: `customers/${OTHER}/campaignBudgets/1` } }] } }, 1).ok).toBe(false);
    expect(interpretMutateResponse(CID, { status: 200, body: { mutateOperationResponses: [] } }, 1).ok).toBe(false);
    expect(interpretMutateResponse(CID, { status: 200, body: {} }, null)).toEqual({ ok: true, resourceNames: [] });
  });

  it('un actor de otra organización o sin edición no llega al emisor', async () => {
    const sender = okSender();
    const t1 = createInjectedRestTransport({ scope, actor: { ...human, tenantId: 't-otro' }, sender, compat: verified });
    const t2 = createInjectedRestTransport({ scope, actor: { ...human, permissions: { edit: false, admin: true } }, sender, compat: verified });
    expect((await t1.mutate(req())).ok).toBe(false);
    expect((await t2.mutate(req())).ok).toBe(false);
    expect(sender).not.toHaveBeenCalled();
  });
});

describe('transporte REST · vivo', () => {
  it('la conexión viva sigue sin autorizar y el transporte vivo siempre bloquea', async () => {
    expect(LIVE_TRANSPORT_AUTHORIZED).toBe(false);
    const t = createLiveRestTransport();
    expect(t.kind).toBe('bloqueado');
    const r = await t.mutate(req({ validateOnly: false }));
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/No se envía nada/) });
  });
});

// --- Foto de la cuenta ------------------------------------------------------------------------------------------------

const rows = (): SnapshotRows => ({
  customer: [{ customer: { resourceName: `customers/${CID}`, id: CID, currencyCode: 'EUR', manager: false, status: 'ENABLED' } }],
  campaigns: [
    {
      campaign: {
        resourceName: `customers/${CID}/campaigns/22`,
        id: '22',
        name: 'Búsqueda · Urgencias',
        status: 'ENABLED',
        advertisingChannelType: 'SEARCH',
        biddingStrategyType: 'TARGET_CPA',
        campaignBudget: `customers/${CID}/campaignBudgets/501`,
        networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
        geoTargetTypeSetting: { positiveGeoTargetType: 'PRESENCE' },
        targetCpa: { targetCpaMicros: '25000000' }
      }
    }
  ],
  budgets: [{ campaignBudget: { resourceName: `customers/${CID}/campaignBudgets/501`, id: '501', amountMicros: '40000000', explicitlyShared: false, status: 'ENABLED' } }],
  criteria: [
    { campaign: { id: '22' }, campaignCriterion: { resourceName: `customers/${CID}/campaignCriteria/22~2724`, criterionId: '2724', type: 'LOCATION', status: 'ENABLED', location: { geoTargetConstant: 'geoTargetConstants/2724' } } },
    { campaign: { id: '22' }, campaignCriterion: { resourceName: `customers/${CID}/campaignCriteria/22~30001`, criterionId: '30001', type: 'DEVICE', status: 'ENABLED', bidModifier: 0.8, device: { type: 'MOBILE' } } },
    {
      campaign: { id: '22' },
      campaignCriterion: { resourceName: `customers/${CID}/campaignCriteria/22~900`, criterionId: '900', type: 'AD_SCHEDULE', status: 'ENABLED', adSchedule: { dayOfWeek: 'MONDAY', startHour: 8, startMinute: 'ZERO', endHour: 20, endMinute: 'ZERO' } }
    }
  ],
  adGroups: [{ adGroup: { resourceName: `customers/${CID}/adGroups/601`, id: '601', campaign: `customers/${CID}/campaigns/22`, name: 'Fontanero urgente', status: 'ENABLED', cpcBidMicros: '850000' } }],
  conversionActions: [{ conversionAction: { resourceName: `customers/${CID}/conversionActions/77`, id: '77', name: 'Formulario', primaryForGoal: true, status: 'ENABLED' } }]
});
const now = new Date('2026-12-17T10:00:00Z');
const account: OwnedAccount = { id: 'a-1', tenantId: 't-kiju', clientId: 'c-1', customerId: CID, simulated: false, tracked: true };
const readerFrom = (data: SnapshotRows, live = true): SnapshotReader & { queries: string[] } => {
  const queries: string[] = [];
  return { live, queries, run: async (q) => (queries.push(q.gaql), data[q.part]) };
};

describe('transporte REST · foto de la cuenta (GAQL v26)', () => {
  it('las consultas piden los campos del contrato y acotan por campaña', () => {
    expect(SNAPSHOT_GAQL.campaigns(['22']).gaql).toMatch(/campaign\.network_settings\.target_search_network.*FROM campaign WHERE campaign\.status != 'REMOVED' AND campaign\.id IN \(22\)$/);
    expect(SNAPSHOT_GAQL.criteria().gaql).toMatch(/campaign_criterion\.ad_schedule\.start_minute/);
    expect(() => SNAPSHOT_GAQL.campaigns(["22) OR (1=1"])).toThrow();
    expect(() => SNAPSHOT_GAQL.budgets([])).toThrow();
  });

  it('traduce las filas a la foto del contrato sin inventar nada', () => {
    const s = parseSnapshot(scope, rows(), { now, live: true });
    expect(s).toMatchObject({ customerId: CID, currency: 'EUR', capturedAt: now.toISOString(), live: true });
    expect(s.campaigns[0]).toMatchObject({ id: '22', targetCpa: 25, budgetId: '501', portfolioStrategy: false, geoTargetType: 'PRESENCE', networks: { googleSearch: true, searchPartners: false, display: false } });
    expect(s.campaigns[0].locations).toEqual([{ criterionId: '2724', geoTargetConstantId: '2724' }]);
    expect(s.campaigns[0].devices).toEqual([{ criterionId: '30001', device: 'MOBILE', bidModifier: 0.8 }]);
    expect(s.campaigns[0].schedule).toEqual([{ criterionId: '900', day: 'MONDAY', startHour: 8, endHour: 20, bidModifier: null }]);
    expect(s.budgets).toEqual([{ id: '501', amount: 40, shared: false, campaignIds: ['22'] }]);
    expect(s.adGroups).toEqual([{ id: '601', campaignId: '22', name: 'Fontanero urgente', status: 'ENABLED', cpcBid: 0.85 }]);
    expect(s.conversionActions).toEqual([{ id: '77', name: 'Formulario', primaryForGoal: true, status: 'ENABLED' }]);
  });

  const failsWith = (mut: (r: SnapshotRows) => void, code: SnapshotError['code']) => {
    const r = rows();
    mut(r);
    try {
      parseSnapshot(scope, r, { now, live: true });
      throw new Error('debería fallar');
    } catch (e) {
      expect(e).toBeInstanceOf(SnapshotError);
      expect((e as SnapshotError).code).toBe(code);
    }
  };

  it('rechaza recursos de otra cuenta', () => {
    failsWith((r) => ((r.customer[0].customer as Record<string, unknown>).id = OTHER), 'pertenencia');
    failsWith((r) => ((r.adGroups[0].adGroup as Record<string, unknown>).resourceName = `customers/${OTHER}/adGroups/601`), 'pertenencia');
    failsWith((r) => ((r.campaigns[0].campaign as Record<string, unknown>).campaignBudget = `customers/${OTHER}/campaignBudgets/501`), 'pertenencia');
    failsWith((r) => ((r.criteria[0].campaign as Record<string, unknown>).id = '99'), 'pertenencia');
  });

  it('un dato ausente o raro hace fallar la foto entera', () => {
    failsWith((r) => delete ((r.campaigns[0].campaign as Record<string, unknown>).networkSettings as Record<string, unknown>).targetContentNetwork, 'dato_ausente');
    failsWith((r) => delete (r.conversionActions[0].conversionAction as Record<string, unknown>).primaryForGoal, 'dato_ausente');
    failsWith((r) => (r.budgets = []), 'dato_ausente');
    failsWith((r) => ((r.campaigns[0].campaign as Record<string, unknown>).status = 'RARO'), 'dato_invalido');
    failsWith((r) => ((r.criteria[1].campaignCriterion as Record<string, unknown>).device = { type: 'OTHER' }), 'dato_invalido');
  });

  it('una franja con minutos no se redondea y una MCC no vale', () => {
    failsWith((r) => (((r.criteria[2].campaignCriterion as Record<string, unknown>).adSchedule as Record<string, unknown>).endMinute = 'THIRTY'), 'no_representable');
    failsWith((r) => ((r.customer[0].customer as Record<string, unknown>).manager = true), 'cuenta_no_valida');
  });

  it('comprueba permiso y pertenencia antes de leer', async () => {
    expect(checkSnapshotAccess(human, scope, account)).toBeNull();
    expect(checkSnapshotAccess({ ...human, permissions: { edit: false, admin: false } }, scope, account)).toMatch(/edición/);
    expect(checkSnapshotAccess({ ...human, tenantId: 'x' }, scope, account)).toMatch(/organización/);
    expect(checkSnapshotAccess(human, scope, { ...account, clientId: 'c-2' })).toMatch(/cliente/);
    expect(checkSnapshotAccess(human, scope, { ...account, tenantId: 't-otro' })).toMatch(/organización/);
    expect(checkSnapshotAccess(human, scope, { ...account, customerId: OTHER })).toMatch(/no coincide/);
    expect(checkSnapshotAccess(human, scope, null)).toMatch(/no existe/);
    const reader = readerFrom(rows());
    const r = await readExecSnapshot({ actor: human, scope, account: { ...account, clientId: null }, reader, now });
    expect(r).toMatchObject({ ok: false, code: 'permiso' });
    expect(reader.queries).toEqual([]);
  });

  it('lee la foto completa; cuenta o lector simulados nunca dan foto «en vivo»', async () => {
    const reader = readerFrom(rows());
    const r = await readExecSnapshot({ actor: human, scope, account, reader, now, campaignIds: ['22'] });
    expect(r.ok && r.snapshot.live).toBe(true);
    expect(reader.queries).toHaveLength(6);
    expect(reader.queries[2]).toMatch(/campaign_budget\.id IN \(501\)/);
    const sim = await readExecSnapshot({ actor: human, scope, account: { ...account, simulated: true }, reader: readerFrom(rows()), now });
    expect(sim.ok && sim.snapshot.live).toBe(false);
    const simReader = await readExecSnapshot({ actor: human, scope, account, reader: readerFrom(rows(), false), now });
    expect(simReader.ok && simReader.snapshot.live).toBe(false);
  });

  it('los errores de lectura salen en castellano y sin datos personales', async () => {
    const reader: SnapshotReader = { live: true, run: async () => { throw new AdsApiError('permiso', 'Sin acceso para ana@cliente.es.'); } };
    const r = await readExecSnapshot({ actor: human, scope, account, reader, now });
    expect(r).toMatchObject({ ok: false, code: 'lectura' });
    if (!r.ok) expect(r.error).not.toMatch(/ana@cliente\.es/);
    const boom: SnapshotReader = { live: true, run: async () => { throw new Error('stack interno'); } };
    const r2 = await readExecSnapshot({ actor: human, scope, account, reader: boom, now });
    expect(r2).toEqual({ ok: false, code: 'lectura', error: 'No se pudo leer la cuenta de Google Ads.' });
  });

  it('acotar con ids no válidos no lee nada', async () => {
    const reader = readerFrom(rows());
    expect(await readExecSnapshot({ actor: human, scope, account, reader, now, campaignIds: ['22 OR 1=1'] })).toMatchObject({ ok: false });
    expect(reader.queries).toEqual([]);
  });
});

describe('transporte REST · barreras del código', () => {
  const dir = path.resolve(__dirname, '../lib/ads/transport');
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
  const src = (f: string) => readFileSync(path.join(dir, f), 'utf8');
  it('no habla con la red ni usa la escritura del paquete C', () => {
    for (const f of files) {
      expect(src(f)).not.toMatch(/\bfetch\(|googleapis\.com|https?:\/\//);
      expect(src(f)).not.toMatch(/\brunMutate\(|consumeWriteTicket|WriteProof/);
    }
  });
  it('el índice es seguro para el navegador (solo tipos del servidor)', () => {
    expect(src('index.ts')).not.toMatch(/^export \{[^}]*\} from '@\/lib\/ads\/transport\/server'/m);
    expect(src('server.ts')).toMatch(/^import 'server-only';/);
  });
  it('scrubError quita correos y teléfonos pero conserva el id de cuenta', () => {
    expect(scrubError(`cuenta ${CID}: escribe a pepe@x.com o al +34 600 111 222`)).toBe(`cuenta ${CID}: escribe a [correo] o al [número]`);
  });
});
