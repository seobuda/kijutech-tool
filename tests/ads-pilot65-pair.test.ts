import { describe, expect, it } from 'vitest';
import { nightContext } from '@/lib/ads/execution/night-context';
import { verifiedTestPair, directTestChildren, verifiedTestManager } from '@/lib/ads/execution/test-pair';

const M = '1234567890', C = '2345678901', O = '3456789012';
const cust = (id: string, manager: boolean, o: object = {}) => [{ customer: { id, manager, testAccount: true, status: 'ENABLED', ...o } }];
const link = (id: string, o: object = {}) => ({ customerClient: { id, manager: false, testAccount: true, status: 'ENABLED', level: '1', ...o } });
const run = (m:unknown[] = cust(M, true), c:unknown[] = cust(C, false), l: unknown[] = [link(C)], mid = M, cid = C) => verifiedTestPair(mid, cid, m, c, l);

describe('verifiedTestPair', () => {
  it('selecciona solo clientes directos sin ambigüedad bajo un administrador de prueba',()=>{
    expect(verifiedTestManager(M,cust(M,true,{testAccount:false}))).toBe(false);
    expect(verifiedTestManager(M,cust(M,true,{currencyCode:'EUR'}))).toBe(true);
    expect(directTestChildren(M,[link(C),link(O),link(O,{status:'SUSPENDED'}),link(M)])).toEqual([C]);
    expect(directTestChildren(M,[link(C,{testAccount:false})])).toEqual([]);
  });
  it('acepta par de prueba válido con level texto o número y otras cuentas', () => {
    expect(run()).toBe(true);
    expect(run(undefined, undefined, [link(O), link(C, { level: 1 })])).toBe(true);
  });
  it('rechaza IDs inválidos, ceros o iguales', () => {
    for (const [m, c] of [['0000000000', C], [M, M], ['123456789', C], [M, '23456789O1']]) expect(run(cust(m, true), cust(c, false), [link(c)], m, c)).toBe(false);
  });
  it('rechaza roles, cuentas no de prueba, estados o filas múltiples', () => {
    expect(run(cust(M, false))).toBe(false);
    expect(run(undefined, cust(C, true))).toBe(false);
    expect(run(cust(M, true, { testAccount: false }))).toBe(false);
    expect(run(undefined, cust(C, false, { status: 'SUSPENDED' }))).toBe(false);
    expect(run([...cust(M, true), ...cust(M, true)])).toBe(false);
  });
  it('exige exactamente un vínculo directo válido', () => {
    for (const l of [[], [link(O)], [link(C), link(C)], [link(C, { level: 2 })], [link(C, { manager: true })], [link(C, { testAccount: false })]]) expect(run(undefined, undefined, l)).toBe(false);
  });
  it('no infiere ausencias ni acepta campos heredados', () => {
    const { status: _s, ...noStatus } = cust(C, false)[0].customer;
    expect(run(undefined, [{ customer: noStatus }])).toBe(false);
    expect(run(undefined, [{ customer: Object.create(cust(C, false)[0].customer) }])).toBe(false);
    expect(run(undefined, undefined, [Object.create(link(C))])).toBe(false);
  });
});

it('separa campañas y conserva conversiones fraccionarias en la madrugada',()=>{
  const row={campaignNativeId:'10',hour:6,device:'MOBILE',dayOfWeek:'MONDAY',clicks:20,cost:12.345678,conversions:0.00001};
  expect(nightContext([row,{...row,hour:7},{...row,campaignNativeId:'20'}],'10')).toEqual({clicks:20,cost:12.345678,conversions:0.00001});
  expect(nightContext([row,row],'10')).toBeNull();
  expect(nightContext([{...row,conversions:null}],'10')).toBeNull();
  expect(nightContext([row],'20')).toBeNull();
});
