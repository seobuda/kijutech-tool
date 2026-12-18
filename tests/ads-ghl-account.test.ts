import { describe, expect, it } from 'vitest';
import { mergeAccountForms } from '@/lib/ads/ghl/account-scope';

const A = 'cuenta-a', B = 'cuenta-b';
const forms = () => [
  { id: 'f1', mapped: true, accountId: A, campaignNativeId: '10001' },
  { id: 'f2', mapped: true, accountId: B, campaignNativeId: '21234567890123456789' },
  { id: 'f3', mapped: true, accountId: null, campaignNativeId: null },
  { id: 'f4', mapped: false, accountId: null, campaignNativeId: null },
  { id: 'f5', mapped: true, accountId: A, campaignNativeId: '11001' },
];
const run = (selected: unknown, list = forms()) => mergeAccountForms(list, A, selected);
const keep = [{ formId: 'f2', accountId: B, campaignNativeId: '21234567890123456789' }, { formId: 'f3', accountId: null, campaignNativeId: null }];

describe('mergeAccountForms', () => {
  it('reemplaza solo la cuenta indicada, en orden de forms', () => {
    expect(run([{ formId: 'f4', campaignNativeId: '12001' }, { formId: 'f1', campaignNativeId: null }])).toEqual([
      { formId: 'f1', accountId: A, campaignNativeId: null }, ...keep, { formId: 'f4', accountId: A, campaignNativeId: '12001' }]);
  });
  it('array vacío retira solo asignaciones de la cuenta', () => expect(run([])).toEqual(keep));
  it('no muta la entrada', () => {
    const list = forms(), snap = structuredClone(list);
    run([{ formId: 'f4', campaignNativeId: '12001' }], list);
    expect(list).toEqual(snap);
  });
  it('prohíbe reasignar ajenas, compartidas, desconocidas o duplicadas', () => {
    for (const formId of ['f2', 'f3', 'fx']) expect(() => run([{ formId, campaignNativeId: null }])).toThrow(Error);
    expect(() => run([{ formId: 'f4', campaignNativeId: null }, { formId: 'f4', campaignNativeId: '12001' }])).toThrow(Error);
  });
  it('valida sin coerción', () => {
    const bad: unknown[] = [null, {}, 'f4', [{ formId: 'f4' }], [{ formId: 'f4', campaignNativeId: null, accountId: A }], [{ formId: 4, campaignNativeId: null }],
      ...[12, '012', '0', '-1', '1.5', ' 12', '1e3', '١٢', '1'.repeat(21)].map(c => [{ formId: 'f4', campaignNativeId: c }]),
      [Object.create({ formId: 'f4', campaignNativeId: null })], [Object.defineProperty({ campaignNativeId: null }, 'formId', { get: () => 'f4', enumerable: true })]];
    for (const s of bad) expect(() => run(s)).toThrow(Error);
    expect(() => mergeAccountForms(forms(), '', [])).toThrow(Error);
  });
});
