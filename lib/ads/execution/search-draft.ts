// Borradores simulados de mutateOperations para Google Ads REST. Sin transporte, I/O ni credenciales.
import { trialPreflight, type TrialScope } from '@/lib/ads/execution/trial';
export type Match = 'EXACT' | 'PHRASE' | 'BROAD';
export type SearchInput = {
  customerId: string; campaignId?: string; adGroupId?: string; criterionId?: string; keepCriterionId?: string;
  listId?: string; ownListIds?: string[]; batchCriterionIds?: string[]; criterionIds?: string[];
  terms?: string[]; matchType?: Match; currentMatchType?: Match; positives?: string[]; negatives?: string[];
  placement?: string; ownDomain?: string; appCategoryId?: string;
  manualCpc?: boolean; currentBid?: number; newBid?: number; humanApproved?: boolean;
};
type Op = Record<string, unknown>;

const SUPPORTED = new Set([12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 29, 30, 40, 41, 45]);
const STRICT: Record<Match, number> = { BROAD: 0, PHRASE: 1, EXACT: 2 };
const isId = (s: unknown): s is string => typeof s === 'string' && /^[1-9]\d{0,18}$/.test(s);
const fail = (m: string): never => { throw new Error(`Bloqueado: ${m}`); };
const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');
const TERM = /^[a-z0-9áéíóúüñç]+( [a-z0-9áéíóúüñç]+){0,9}$/;
const HOST = /^(?!-)[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/;
const id = (v: unknown, name: string) => isId(v) ? v : fail(`${name} inválido`);
const isMatch = (m: unknown): m is Match => m === 'EXACT' || m === 'PHRASE' || m === 'BROAD';

function cleanTerms(x: SearchInput, min: number, max: number): string[] {
  const raw = Array.isArray(x.terms) ? x.terms : [];
  const t = [...new Set(raw.map(v => typeof v === 'string' ? norm(v) : ''))];
  if (t.length < min || t.length > max) fail(`número de términos fuera de ${min}-${max}`);
  for (const v of t) if (v.length > 80 || !TERM.test(v)) fail('término con caracteres no permitidos');
  return t;
}
const blocks = (neg: string, m: Match, pos: string) => m === 'EXACT' ? neg === norm(pos) : ` ${norm(pos)} `.includes(` ${neg} `);

function bidMicros(x: SearchInput, dir: -1 | 0 | 1): string {
  if (x.manualCpc !== true) fail('puja manual no activa');
  const c = x.currentBid as number, n = x.newBid as number;
  if (!Number.isFinite(c) || !Number.isFinite(n) || c <= 0 || n <= 0) fail('puja inválida');
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) fail('puja con más de dos decimales');
  const r = n / c - 1;
  if (Math.abs(r) > 0.2 + 1e-9) fail('cambio de puja superior al 20%');
  if (Math.abs(r) < 1e-9) fail('puja sin cambio');
  if ((dir < 0 && r > 0) || (dir > 0 && r < 0)) fail('dirección contraria a la operación');
  return String(Math.round(n * 100) * 10000);
}

export function searchDraft(op: number, x: SearchInput): Record<string, unknown>[] {
  return buildSearch(op, x, false);
}

// Solo simulación. El grupo debe proceder de la relectura independiente de la copia.
export function trialSearchDraft(op: number, x: SearchInput, scope: TrialScope, verifiedGroup: string, now: number): Op[] {
  const reason = trialPreflight(op, scope, now);
  if (reason) fail(reason);
  if (![13, 14, 15, 19, 20, 21, 29, 30, 40, 41, 45].includes(op) || !isId(verifiedGroup) ||
      x.customerId !== scope.customer || x.campaignId !== scope.targetId || x.adGroupId !== verifiedGroup)
    fail('fuera de la copia verificada');
  if ([13, 14, 15, 19, 21].includes(op) && (!Array.isArray(x.positives) || !Array.isArray(x.negatives)))
    fail('falta el inventario de palabras clave');
  return buildSearch(op, x, true);
}

export function campaignNegative(op:number,x:SearchInput) {
  if (![13,14,15].includes(op) || !Array.isArray(x.positives) || !Array.isArray(x.negatives)) fail('Falta el inventario de palabras');
  return buildSearch(op,x,true);
}

function buildSearch(op: number, x: SearchInput, trial: boolean): Op[] {
  if (!Number.isInteger(op) || !SUPPORTED.has(op)) fail(`operación ${op} no soportada`);
  if (!x || typeof x.customerId !== 'string' || !/^\d{10}$/.test(x.customerId)) fail('customerId inválido');
  const c = `customers/${x.customerId}`;
  const camp = () => `${c}/campaigns/${id(x.campaignId, 'campaignId')}`;
  const ag = () => `${c}/adGroups/${id(x.adGroupId, 'adGroupId')}`;
  const agCrit = (k: unknown) => `${c}/adGroupCriteria/${id(x.adGroupId, 'adGroupId')}~${id(k, 'criterionId')}`;
  const pause = (k: unknown): Op => ({ adGroupCriterionOperation: { update: { resourceName: agCrit(k), status: 'PAUSED' }, updateMask: 'status' } });
  const own = (x.ownListIds ?? []).filter(isId);
  if (op >= 12 && op <= 16) {
    const list = trial ? null : id(x.listId, 'listId');
    if (list !== null && !own.includes(list)) fail('la lista compartida no es propia del piloto');
    const m: Match = op === 13 || op === 15 ? 'EXACT' : op === 16 ? (x.matchType as Match) : 'PHRASE';
    if (m !== 'EXACT' && m !== 'PHRASE') return fail('concordancia negativa no permitida');
    const terms = cleanTerms(x, 1, op === 16 ? 25 : op === 12 ? 10 : 1);
    const existing = new Set((x.negatives ?? []).map(norm));
    for (const t of terms) {
      if (existing.has(t)) fail(`negativa ya existente: ${t}`);
      if ((x.positives ?? []).some(p => blocks(t, m, p))) fail(`la negativa "${t}" bloquea una positiva activa`);
    }
    if (trial) return terms.map(text => ({ campaignCriterionOperation: { create: {
      campaign: camp(), negative: true, keyword: { text, matchType: m }
    } } }));
    return terms.map(text => ({ sharedCriterionOperation: { create: { sharedSet: `${c}/sharedSets/${list}`, keyword: { text, matchType: m } } } }));
  }
  if (op === 17 || op === 18) {
    const list = id(x.listId, 'listId'), ids = (x.criterionIds ?? []).map(k => id(k, 'criterionId'));
    if (!ids.length) fail('sin criterios a retirar');
    if (op === 17 && (!own.includes(list) || ids.some(k => !(x.batchCriterionIds ?? []).includes(k)))) fail('criterio fuera del lote propio');
    if (op === 18 && (own.includes(list) || x.humanApproved !== true)) fail('negativa externa sin autorización humana');
    return ids.map(k => ({ sharedCriterionOperation: { remove: `${c}/sharedCriteria/${list}~${k}` } }));
  }
  switch (op) {
    case 19: case 21: {
      const [text] = cleanTerms(x, 1, 1), m = x.matchType;
      if (m !== 'EXACT' && m !== 'PHRASE') return fail('concordancia positiva no permitida');
      if ((x.negatives ?? []).some(n => blocks(norm(n), 'PHRASE', text))) fail('la positiva está bloqueada por una negativa');
      const create: Op = { adGroupCriterionOperation: { create: { adGroup: ag(), status: trial ? 'PAUSED' : 'ENABLED', keyword: { text, matchType: m } } } };
      if (op === 19) return [create];
      if (!isMatch(x.currentMatchType) || STRICT[m] <= STRICT[x.currentMatchType]) fail('la nueva concordancia no es más restrictiva');
      return [create, pause(x.criterionId)];
    }
    case 20: return [pause(x.criterionId)];
    case 22:
      if (id(x.keepCriterionId, 'keepCriterionId') === x.criterionId) fail('la duplicada coincide con la conservada');
      return [pause(x.criterionId)];
    case 29: {
      const url = typeof x.placement === 'string' ? norm(x.placement) : '';
      if (!HOST.test(url) || url.length > 253) fail('emplazamiento inválido');
      if (x.ownDomain && (url === norm(x.ownDomain) || url.endsWith(`.${norm(x.ownDomain)}`))) fail('no se excluye el dominio propio');
      return [{ campaignCriterionOperation: { create: { campaign: camp(), negative: true, placement: { url } } } }];
    }
    case 30: return [{ campaignCriterionOperation: { create: { campaign: camp(), negative: true,
      mobileAppCategory: { mobileAppCategoryConstant: `mobileAppCategoryConstants/${id(x.appCategoryId, 'appCategoryId')}` } } } }];
    case 40: case 41:
      return [{ adGroupOperation: { update: { resourceName: ag(), cpcBidMicros: bidMicros(x, op === 40 ? 1 : -1) }, updateMask: 'cpcBidMicros' } }];
    case 45:
      return [{ adGroupCriterionOperation: { update: { resourceName: agCrit(x.criterionId), cpcBidMicros: bidMicros(x, 0) }, updateMask: 'cpcBidMicros' } }];
  }
  return fail(`operación ${op} no soportada`);
}
