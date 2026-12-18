export type FormScope = { id: string; mapped: boolean; accountId: string | null; campaignNativeId: string | null };
export type FormAssignment = { formId: string; accountId: string | null; campaignNativeId: string | null };

import { CAMPAIGN_ID } from '@/lib/ads/ghl/rules';
const fail = (): never => { throw new Error('Asignación de formularios no válida'); };
const opaque = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200 && v.trim() === v && !/[\u0000-\u001f\u007f]/.test(v);
const campaignOk = (v: unknown): v is string | null => v === null || (typeof v === 'string' && CAMPAIGN_ID.test(v));
const plainExact = (v: unknown, keys: string[]): v is Record<string, unknown> => {
  if (v === null || typeof v !== 'object' || Array.isArray(v) || Object.getOwnPropertySymbols(v).length) return false;
  const p = Object.getPrototypeOf(v);
  if (p !== Object.prototype && p !== null) return false;
  const own = Object.getOwnPropertyNames(v);
  return own.length === keys.length && keys.every(k => { const d = Object.getOwnPropertyDescriptor(v, k); return !!d && 'value' in d; });
};

// Pura. La pertenencia de campañas a la cuenta se valida después en servidor.
export function mergeAccountForms(forms: FormScope[], accountId: string, selected: unknown): FormAssignment[] {
  if (!opaque(accountId) || !Array.isArray(forms) || !Array.isArray(selected)) fail();
  const known = new Map<string, FormScope>();
  for (const f of forms) {
    if (!f || !opaque(f.id) || typeof f.mapped !== 'boolean' || known.has(f.id)) fail();
    if (f.accountId !== null && !opaque(f.accountId)) fail();
    if (!campaignOk(f.campaignNativeId) || (!f.mapped && (f.accountId !== null || f.campaignNativeId !== null))) fail();
    known.set(f.id, f);
  }
  const chosen = new Map<string, string | null>();
  for (const s of selected as unknown[]) {
    if (!plainExact(s, ['formId', 'campaignNativeId'])) fail();
    const { formId, campaignNativeId } = s as Record<string, unknown>;
    if (!opaque(formId) || !campaignOk(campaignNativeId) || chosen.has(formId)) fail();
    const current = known.get(formId as string);
    if (!current) fail();
    if (current!.mapped && current!.accountId !== accountId) fail();
    chosen.set(formId as string, campaignNativeId as string | null);
  }
  const out: FormAssignment[] = [];
  for (const f of known.values()) {
    if (chosen.has(f.id)) out.push({ formId: f.id, accountId, campaignNativeId: chosen.get(f.id) ?? null });
    else if (f.mapped && f.accountId !== accountId) out.push({ formId: f.id, accountId: f.accountId, campaignNativeId: f.campaignNativeId });
  }
  return out;
}
