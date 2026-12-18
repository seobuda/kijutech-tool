import { targeting } from '@/lib/ads/execution/target-draft';

const CID = /^(?!0{10}$)\d{10}$/, NID = /^[1-9]\d{0,18}$/;
const ORDER = ['MOBILE', 'DESKTOP', 'TABLET'] as const;
const bad = (): never => { throw new Error('Entrada inválida'); };
const plain = (v: unknown): v is Record<string, unknown> => {
  if (v === null || typeof v !== 'object' || Array.isArray(v) || Object.getOwnPropertySymbols(v).length) return false;
  const p = Object.getPrototypeOf(v);
  return (p === Object.prototype || p === null) && Object.getOwnPropertyNames(v).every(k => 'value' in Object.getOwnPropertyDescriptor(v, k)!);
};
const keys = (o: Record<string, unknown>, req: string[], opt: string[] = []) =>
  req.every(k => Object.prototype.hasOwnProperty.call(o, k)) && Object.keys(o).every(k => req.includes(k) || opt.includes(k));
const checkBase = (customer: unknown, campaign: unknown) => { if (typeof customer !== 'string' || !CID.test(customer) || typeof campaign !== 'string' || !NID.test(campaign)) bad(); };

export function deviceChecks(customer: string, campaign: string, ids: string[]): Record<string, unknown>[] {
  checkBase(customer, campaign);
  if (!Array.isArray(ids) || ids.length !== 3 || !Array.from(ids).every(i => typeof i === 'string' && NID.test(i)) || new Set(ids).size !== 3) bad();
  const plan: [number, typeof ORDER[number], number][] = [[24, 'MOBILE', 0.9], [25, 'DESKTOP', 1.1], [26, 'TABLET', 0]];
  return plan.flatMap(([op, device, bidModifier], i) =>
    targeting(op, { customerId: customer, campaignId: campaign, manualCpc: true, device, criterionId: ids[i], currentModifier: 1, bidModifier }));
}

export function readDeviceIds(rows: unknown, customer: string, campaign: string): string[] {
  checkBase(customer, campaign);
  if (!Array.isArray(rows)) bad();
  const found = new Map<string, string>();
  for (const r of rows as unknown[]) {
    if (!plain(r) || !keys(r, ['campaign', 'campaignCriterion'])) bad();
    const c = (r as Record<string, unknown>).campaign, k = (r as Record<string, unknown>).campaignCriterion;
    if (!plain(c) || !keys(c, ['id'], ['resourceName']) || c.id !== campaign || !plain(k)) bad();
    const cc = c as Record<string, unknown>, kk = k as Record<string, unknown>;
    if (cc.resourceName !== undefined && cc.resourceName !== `customers/${customer}/campaigns/${campaign}`) bad();
    if (kk.type !== 'DEVICE') { if (typeof kk.type !== 'string') bad(); continue; }
    if (!keys(kk, ['resourceName', 'criterionId', 'type', 'status', 'negative', 'device'], ['bidModifier'])) bad();
    const id = kk.criterionId, dev = kk.device;
    if (typeof id !== 'string' || !NID.test(id) || kk.resourceName !== `customers/${customer}/campaignCriteria/${campaign}~${id}`) bad();
    if (kk.status !== 'ENABLED' || kk.negative !== false || (kk.bidModifier !== undefined && kk.bidModifier !== 1)) bad();
    if (!plain(dev) || !keys(dev as Record<string, unknown>, ['type'])) bad();
    const type = (dev as Record<string, unknown>).type;
    if (typeof type !== 'string' || !(ORDER as readonly string[]).includes(type) || found.has(type)) bad();
    found.set(type as string, id as string);
  }
  const out = ORDER.map(t => found.get(t) ?? bad());
  if (new Set(out).size !== 3) bad();
  return out;
}
