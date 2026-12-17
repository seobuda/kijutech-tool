import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { connectionFor, runQuery } = vi.hoisted(() => ({ connectionFor: vi.fn(), runQuery: vi.fn() }));
vi.mock('@/lib/ads/settings', () => ({ connectionFor }));
vi.mock('@/lib/ads/client', () => ({ runQuery }));

import { inspectTestAccount } from '@/lib/ads/preview/test-account';
import { inspectPausedAccount } from '@/lib/ads/preview/paused-review';
import { afterEach } from 'vitest';

const T = 'tenant-demo', M = '1234567890', C = '2345678901', O = '3456789012';
const conn = { tenantId: T, mode: 'oauth' };
const customer = (id: string, manager: boolean, testAccount = true) => [{ customer: { id, manager, testAccount, status: 'ENABLED' } }];
const child = (id: string, testAccount = true) => ({ customerClient: { id, manager: false, testAccount, status: 'ENABLED', level: '1' } });
const queue = (...pages: unknown[][]) => pages.forEach(p => runQuery.mockResolvedValueOnce(p));

describe('inspectTestAccount', () => {
  afterEach(()=>vi.unstubAllEnvs());
  it('no consulta otra cuenta y no trata una campaña original pausada como copia',async()=>{
    vi.stubEnv('ADS_TRIAL_CUSTOMER',C);
    for (const [target,source] of [[O,O],[C,O]]) {
      expect(await inspectPausedAccount(T,target,source,'123')).toBeNull();
    }
    expect(runQuery).not.toHaveBeenCalled();
    queue(customer(C,false,false),[{campaign:{id:'123',status:'PAUSED'}}]);
    const report=await inspectPausedAccount(T,C,C,'123');
    expect(report?.checks).toHaveLength(65);
    expect(report?.plannedResources).toBe(0);
    expect(report?.checks.every(c=>!!c.reason)).toBe(true);
    expect(runQuery.mock.calls.map(c=>c[1])).toEqual([C,C]);
  });
  it('prepara tres recursos solo en euros, sin devolver identificadores ni pedir escrituras',async()=>{
    vi.stubEnv('ADS_TRIAL_CUSTOMER',C);
    const row={...customer(C,false,false)[0].customer,currencyCode:'EUR'};
    queue([{customer:row}],[{campaign:{id:'787878',status:'PAUSED'}}]);
    const report=await inspectPausedAccount(T,C,C,'');
    expect(report?.plannedResources).toBe(3);
    expect(JSON.stringify(report)).not.toContain('787878');
    expect(runQuery).toHaveBeenCalledTimes(2);
  });
  it('bloquea toda la cuenta si hay otra campaña activa',async()=>{
    vi.stubEnv('ADS_TRIAL_CUSTOMER',C);
    queue(customer(C,false,false),[{campaign:{id:'123',status:'PAUSED'}},{campaign:{id:'456',status:'ENABLED'}}]);
    expect(await inspectPausedAccount(T,C,C,'123')).toBeNull();
  });
  beforeEach(() => {
    vi.stubEnv('ADS_ANALYSIS_CUSTOMER',O);
    vi.resetAllMocks();
    connectionFor.mockResolvedValue({ conn });
  });

  it('acepta gestor y cliente de prueba vinculados', async () => {
    queue(customer(M, true), [child(C)], customer(C, false));
    await expect(inspectTestAccount(T, M, C)).resolves.toBe(true);
    expect(runQuery).toHaveBeenCalledTimes(3);
    expect(runQuery.mock.calls.map(c => c[1])).toEqual([M, M, C]);
    for (const call of runQuery.mock.calls) {
      expect(call[0]).toBe(conn);
      expect(call[2].gaql).toContain('.test_account');
      expect(call[3]).toEqual({ loginCustomerId: M });
    }
  });

  it('rechaza gestor real y corta tras la primera consulta', async () => {
    queue(customer(M, true, false));
    await expect(inspectTestAccount(T, M, C)).resolves.toBe(false);
    expect(runQuery).toHaveBeenCalledTimes(1);
  });

  it('rechaza hijo real sin consultar su ficha', async () => {
    queue(customer(M, true), [child(C, false)]);
    await expect(inspectTestAccount(T, M, C)).resolves.toBe(false);
    expect(runQuery).toHaveBeenCalledTimes(2);
  });

  it('detecta una ficha real aunque el vínculo indique prueba', async () => {
    queue(customer(M, true), [child(C)], customer(C, false, false));
    await expect(inspectTestAccount(T, M, C)).resolves.toBe(false);
    expect(runQuery).toHaveBeenCalledTimes(3);
  });

  it('rechaza conexión simulada sin consultar', async () => {
    connectionFor.mockResolvedValueOnce({ conn: { tenantId: T, mode: 'sim' } });
    await expect(inspectTestAccount(T, M, C)).resolves.toBe(false);
    expect(runQuery).not.toHaveBeenCalled();
  });

  it('rechaza conexión de otro tenant sin consultar', async () => {
    connectionFor.mockResolvedValueOnce({ conn: { tenantId: 'otro-tenant', mode: 'oauth' } });
    await expect(inspectTestAccount(T, M, C)).resolves.toBe(false);
    expect(runQuery).not.toHaveBeenCalled();
  });

  it('rechaza ambigüedad sin id de cliente', async () => {
    queue(customer(M, true), [child(C), child(O)]);
    await expect(inspectTestAccount(T, M)).resolves.toBe(false);
    expect(runQuery).toHaveBeenCalledTimes(2);
  });
});
