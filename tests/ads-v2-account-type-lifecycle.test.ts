import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// R9 · D1: ciclo de vida de los hallazgos al pasar una cuenta a «tienda». Predicados puros (siempre) y BD aislada real
// (tenants propios, borrados al final). Sin mocks de store, db ni applyRuleResults; nada sale a la red.
vi.mock('server-only', () => ({}));

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsFindings, tenants, type AdsAccount } from '@/lib/db/schema';
import { FORM_NOT_APPLICABLE_REASON, isFormOnlyFinding, storeFindingPresentation } from '@/lib/ads/form-finding-applicability';
import { setAccountType } from '@/lib/ads/account-setup';
import { applyRuleResults } from '@/lib/ads/findings';
import { resolveFindingIfUnchanged } from '@/lib/ads/findings-store';
import type { FindingDraft, FindingKind, RuleResult } from '@/lib/ads/finding-rules';

const ISOLATED_DB = /^\/kiju_[a-z0-9]+_test_[a-f0-9]+$/;
const NOW = new Date('2026-12-21T11:00:00Z');
const T0 = new Date('2026-12-20T10:00:00Z');
const MED18 = 'La prueba sin envío falla en shop.example/form: no encuentra el formulario o su destino no existe (MED-18).';
const MED16 = 'El formulario de shop.example/form cambió el 2026-12-15: es la causa nº 1 de una medición rota (MED-16).';
const CRMZERO = 'El CRM tampoco recibió ningún lead en esos días: puede ser el formulario o la entrega (hallazgo 5).';
const CONV = 'Google Ads contó 0 conversiones de «Formulario» en esos días.';
const TAG = 'La página shop.example/ ya no carga Google Tag Manager GTM-ABC123 desde el 2026-12-14: si la web se ha rehecho, es la causa más probable.';
const CRM_OK = 'En esos días el CRM sí recibió 3 leads de anuncios de Google: falla la etiqueta de conversión, no la entrega (firma a).';
const NOLEAD = 'Ningún lead de ningún canal (anuncios, orgánico, directo) en el CRM del 2026-12-17 al 2026-12-19.';
const NORMAL = 'Lo normal en sus 8 semanas anteriores: 1.5 al día (4.5 esperados en estos 3 días según su día de la semana).';
const FIRMA_C = 'Firma (c): Google Ads tampoco contó formularios. Prueba el formulario tú mismo y mira las llamadas: si también caen, es la web.';

const ev = (data: Record<string, unknown>, lines = ['línea']) => ({ lines, data, fyi: false, campaignNativeId: null });
type Spec = { kind: string; causeKey: string; title: string; evidence: Record<string, unknown> };
const specs = (id: string): Record<'formLanding' | 'formMed' | 'page' | 'tag' | 'alarm' | 'crm' | 'mixed', Spec> => ({
  formLanding: { kind: 'landing_caida', causeKey: `formulario:${id}:shop.example/form`, title: 'El formulario ha desaparecido', evidence: ev({ url: 'https://shop.example/form', branch: 'sin_formulario', failures: 3 }) },
  formMed: { kind: 'medicion_rota', causeKey: `medicion:${id}:cero`, title: 'Sospecha de medición rota', evidence: ev({ branch: 'cero', level: 'sospecha', secondSignals: ['prueba_formulario'] }, [MED18]) },
  page: { kind: 'landing_caida', causeKey: `landing:${id}:shop.example/caida`, title: 'Página caída', evidence: ev({ url: 'https://shop.example/caida', status: '404', failures: 2 }) },
  tag: { kind: 'medicion_rota', causeKey: `medicion:${id}:etiqueta`, title: 'Sospecha por etiqueta', evidence: ev({ branch: 'cero', level: 'sospecha', secondSignals: ['etiqueta_desaparecida'] }, [TAG]) },
  alarm: { kind: 'medicion_rota', causeKey: `medicion:${id}:alarma`, title: 'Medición rota', evidence: ev({ branch: 'cero', level: 'alarma', secondSignals: [] }, [CRM_OK]) },
  crm: { kind: 'lead_no_llega', causeKey: `entrega:${id}:latido`, title: 'Ni el CRM ni Google Ads reciben formularios: el formulario o la web pueden estar rotos', evidence: ev({ branch: 'formulario', run: 3, runFrom: '2026-12-17', rate: 1.5, p0: 0.001, adsRun: 0 }, [NOLEAD, NORMAL, FIRMA_C]) },
  mixed: { kind: 'medicion_rota', causeKey: `medicion:${id}:mixta`, title: 'Sospecha mixta', evidence: ev({ branch: 'cero', level: 'sospecha', secondSignals: ['crm', 'prueba_formulario', 'etiqueta_desaparecida'] }, [CONV, CRM_OK, MED18, MED16, CRMZERO, TAG]) }
});

describe('predicados de tipo tienda (puros)', () => {
  const s = specs('acc');
  it('isFormOnlyFinding: solo formulario exclusivo y sospecha con señales solo de formulario', () => {
    expect(isFormOnlyFinding(s.formLanding, 'acc')).toBe(true);
    expect(isFormOnlyFinding({ ...s.formLanding, evidence: ev({ branch: 'destino' }) }, 'acc')).toBe(true);
    expect(isFormOnlyFinding(s.formMed, 'acc')).toBe(true);
    for (const f of [s.page, s.tag, s.alarm, s.mixed, s.crm]) expect(isFormOnlyFinding(f, 'acc')).toBe(false);
    for (const secondSignals of [[], 'prueba_formulario', [1]]) expect(isFormOnlyFinding({ ...s.formMed, evidence: ev({ branch: 'cero', level: 'sospecha', secondSignals }) }, 'acc')).toBe(false);
    expect(isFormOnlyFinding({ ...s.formLanding, evidence: {} }, 'acc')).toBe(false);
    expect(isFormOnlyFinding({ ...s.formLanding, evidence: null }, 'acc')).toBe(false);
    expect(isFormOnlyFinding(s.formLanding, 'otra')).toBe(false);
  });

  it('storeFindingPresentation: CRM a neutro, conserva datos, archiva el original completo y es idempotente', () => {
    const prior = { at: '2026-01-01T00:00:00.000Z', reason: 'previo' };
    const crm = { ...s.crm, evidence: { ...s.crm.evidence, accountTypeHistory: [prior] } };
    const p = storeFindingPresentation(crm, 'acc', NOW)!;
    expect(p.title).not.toMatch(/formulario|web/i);
    const lines = p.evidence.lines as string[];
    expect(lines.slice(0, 2)).toEqual([NOLEAD, NORMAL]);
    expect(lines.join(' ')).not.toMatch(/formulario/i);
    expect(p.evidence.data).toEqual({ ...(s.crm.evidence.data as object), branch: 'crm' });
    const hist = p.evidence.accountTypeHistory as { title: string; evidence: unknown }[];
    expect(hist[0]).toEqual(prior);
    expect(hist[1]).toMatchObject({ title: s.crm.title, evidence: s.crm.evidence });
    expect(storeFindingPresentation({ ...crm, title: p.title, evidence: p.evidence }, 'acc', NOW)).toBeNull();
    expect(storeFindingPresentation({ ...s.crm, causeKey: 'entrega:acc:google' }, 'acc', NOW)).toBeNull();
  });

  it('storeFindingPresentation: medición mixta quita solo lo físico; conversiones, CRM y etiquetas siguen', () => {
    const p = storeFindingPresentation(s.mixed, 'acc', NOW)!;
    expect(p.title).toBe(s.mixed.title);
    expect(p.evidence.lines).toEqual([CONV, CRM_OK, 'El CRM tampoco recibió ningún lead en esos días.', TAG]);
    expect(p.evidence.data).toMatchObject({ level: 'sospecha', branch: 'cero', secondSignals: ['crm', 'etiqueta_desaparecida'] });
    expect((p.evidence.accountTypeHistory as { evidence: unknown }[])[0].evidence).toEqual(s.mixed.evidence);
    expect(storeFindingPresentation({ ...s.mixed, ...p }, 'acc', NOW)).toBeNull();
    for (const f of [s.page, s.tag, s.formMed, s.formLanding]) expect(storeFindingPresentation(f, 'acc', NOW)).toBeNull();
    expect(storeFindingPresentation({ ...s.mixed, evidence: { ...s.mixed.evidence, lines: 'x' } }, 'acc', NOW)).toBeNull();
    expect(storeFindingPresentation({ ...s.mixed, evidence: ev({ branch: 'cero', level: 'alarma', secondSignals: [3] }, [MED18]) }, 'acc', NOW)).toBeNull();
    expect(storeFindingPresentation(s.mixed, 'otra', NOW)).toBeNull();
  });
});

describe.skipIf(process.env.ADS17_ISOLATED_DB !== '1')('ciclo de vida por tipo tienda (BD aislada)', () => {
  const created: string[] = [];
  let tenantA = '';
  let tenantB = '';
  let seq = 0;

  const newAccount = async (tenantId: string, accountType: 'contactos' | 'tienda'): Promise<AdsAccount> =>
    (await db.insert(adsAccounts).values({ tenantId, customerId: String(9200000000 + ++seq), status: 'ENABLED', tracked: true, accountType }).returning())[0];
  const insert = async (tenantId: string, accountId: string, s: Spec) =>
    (await db.insert(adsFindings).values({ tenantId, accountId, kind: s.kind, causeKey: s.causeKey, channel: 'interrupcion', recipient: 'gestor', title: s.title, evidence: s.evidence, episodeStartedAt: T0, firstSeenAt: T0, lastSeenAt: T0, lastCheckedAt: T0 }).returning())[0];
  const read = async (id: string) => (await db.select().from(adsFindings).where(eq(adsFindings.id, id)).limit(1))[0];
  const draft = (s: Spec, over: Partial<FindingDraft> = {}): FindingDraft => ({
    kind: s.kind as FindingKind, scope: 'cuenta', campaignNativeId: null, causeKey: s.causeKey, channel: 'interrupcion', recipient: 'gestor', severity: 'alta', fyi: false, title: s.title, lines: s.evidence.lines as string[], data: s.evidence.data as Record<string, unknown>, exposure: null, confidence: 'media', ...over
  });

  beforeAll(async () => {
    const url = process.env.POSTGRES_URL;
    if (!url || !ISOLATED_DB.test(new URL(url).pathname)) throw new Error('ads-v2-account-type-lifecycle: POSTGRES_URL no apunta a una BD aislada de pruebas; no se escribe nada.');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    for (const tag of ['a', 'b']) created.push((await db.insert(tenants).values({ name: `Tenant ficticio ciclo ${tag}`, slug: `test-tipo-ciclo-${tag}-${crypto.randomUUID()}` }).returning())[0].id);
    [tenantA, tenantB] = created;
  });

  afterAll(async () => {
    vi.useRealTimers();
    for (const id of created) await db.delete(tenants).where(eq(tenants.id, id));
  });

  it('el setter cierra solo lo exclusivo de formulario, adapta CRM y mixto y no toca lo demás ni otra cuenta', async () => {
    const acc = await newAccount(tenantA, 'contactos');
    const s = specs(acc.id);
    const rows = Object.fromEntries(await Promise.all(Object.entries(s).map(async ([k, v]) => [k, await insert(tenantA, acc.id, v)] as const)));
    const other = await newAccount(tenantB, 'contactos');
    const foreign = await insert(tenantB, other.id, specs(other.id).formLanding);
    expect(await setAccountType(tenantA, acc.id, 'tienda')).toEqual({ ok: true });
    for (const k of ['formLanding', 'formMed'] as const) {
      const r = await read(rows[k].id);
      expect(r).toMatchObject({ status: 'resuelto', episodeStartedAt: T0 });
      expect(r.resolvedAt).not.toBeNull();
      expect(r.evidence).toMatchObject({ ...s[k].evidence, notApplicable: { reason: FORM_NOT_APPLICABLE_REASON } });
    }
    for (const k of ['page', 'tag', 'alarm'] as const) expect(await read(rows[k].id)).toMatchObject({ status: 'abierto', title: s[k].title, evidence: s[k].evidence });
    for (const k of ['crm', 'mixed'] as const) {
      const r = await read(rows[k].id);
      expect(r.status).toBe('abierto');
      expect((r.evidence.accountTypeHistory as { title: string; evidence: unknown }[])[0]).toMatchObject({ title: s[k].title, evidence: s[k].evidence });
    }
    expect(((await read(rows.crm.id)).evidence.data as { branch: string }).branch).toBe('crm');
    expect(((await read(rows.mixed.id)).evidence.data as { secondSignals: string[] }).secondSignals).toEqual(['crm', 'etiqueta_desaparecida']);
    expect(await read(foreign.id)).toMatchObject({ status: 'abierto', evidence: specs(other.id).formLanding.evidence });
  });

  it.each([
    ['sin regla evaluada', () => new Map<FindingKind, RuleResult>()],
    ['sin comprobar o con causa sin comprobar', () => new Map<FindingKind, RuleResult>()]
  ])('applyRuleResults en tienda resuelve lo exclusivo de formulario (%s) y adapta el CRM vivo', async (name) => {
    const acc = await newAccount(tenantA, 'tienda');
    const s = specs(acc.id);
    const [fl, fm, crm] = [await insert(tenantA, acc.id, s.formLanding), await insert(tenantA, acc.id, s.formMed), await insert(tenantA, acc.id, s.crm)];
    const results = new Map<FindingKind, RuleResult>();
    if (name !== 'sin regla evaluada') {
      results.set('medicion_rota', { outcome: 'no_comprobado', reason: 'faltan días', findings: [], dataThrough: null });
      results.set('landing_caida', { outcome: 'ok', reason: null, findings: [], dataThrough: '2026-12-20', uncheckedCauses: [s.formLanding.causeKey] });
    }
    const stats = await applyRuleResults(tenantA, acc, results, NOW);
    expect(stats.resolved).toBe(2);
    for (const id of [fl.id, fm.id]) expect((await read(id)).status).toBe('resuelto');
    const c = await read(crm.id);
    expect(c.status).toBe('abierto');
    expect((c.evidence.data as { branch: string }).branch).toBe('crm');
  });

  it('con borrador vigente de la misma causa no se resuelve y el historial sobrevive al refresco', async () => {
    const acc = await newAccount(tenantA, 'tienda');
    const s = specs(acc.id);
    const history = [{ at: '2026-12-19T00:00:00.000Z', reason: 'adaptado_por_tipo' }];
    const row = await insert(tenantA, acc.id, { ...s.formMed, evidence: { ...s.formMed.evidence, accountTypeHistory: history } });
    const alarm = draft(s.formMed, { title: 'Medición rota: alarma', lines: [CRM_OK], data: { branch: 'cero', level: 'alarma', secondSignals: [] } });
    const stats = await applyRuleResults(tenantA, acc, new Map([['medicion_rota', { outcome: 'hallazgo', reason: null, findings: [alarm], dataThrough: '2026-12-20' }]]), NOW);
    expect(stats).toMatchObject({ resolved: 0, updated: 1 });
    const r = await read(row.id);
    expect(r).toMatchObject({ status: 'abierto', title: alarm.title });
    expect(r.evidence).toMatchObject({ data: { level: 'alarma' }, accountTypeHistory: history });
  });

  it('suprimidos por cuenta_no_sirve: CRM y mixto siguen abiertos, pierden el texto físico viejo y archivan el original', async () => {
    const acc = await newAccount(tenantA, 'tienda');
    const s = specs(acc.id);
    const [crmRow, mixRow] = [await insert(tenantA, acc.id, s.crm), await insert(tenantA, acc.id, s.mixed)];
    // Borradores actuales válidos de las mismas causas (ya neutros para una tienda) y uno superior de cuenta.
    const crmDraft = draft(s.crm, { title: 'El CRM no recibe ningún lead desde el 2026-12-17 (3 días seguidos)', lines: [NOLEAD, NORMAL], data: { ...(s.crm.evidence.data as object), branch: 'crm' } });
    const mixDraft = draft(s.mixed, { lines: [CONV, CRM_OK, TAG], data: { branch: 'cero', level: 'sospecha', secondSignals: ['crm', 'etiqueta_desaparecida'] } });
    const top = draft({ kind: 'cuenta_no_sirve', causeKey: `cuenta:${acc.id}:no_sirve`, title: 'La cuenta no puede publicar anuncios', evidence: ev({ status: 'SUSPENDED' }) });
    const results = new Map<FindingKind, RuleResult>([
      ['cuenta_no_sirve', { outcome: 'hallazgo', reason: null, findings: [top], dataThrough: '2026-12-20' }],
      ['lead_no_llega', { outcome: 'hallazgo', reason: null, findings: [crmDraft], dataThrough: '2026-12-20' }],
      ['medicion_rota', { outcome: 'hallazgo', reason: null, findings: [mixDraft], dataThrough: '2026-12-20' }]
    ]);
    const stats = await applyRuleResults(tenantA, acc, results, NOW);
    expect(stats).toMatchObject({ suppressed: 2, resolved: 0 });
    const crm = await read(crmRow.id);
    expect(crm.status).toBe('abierto');
    expect(crm.title).not.toMatch(/formulario|web/i);
    expect((crm.evidence.lines as string[]).join(' ')).not.toMatch(/formulario/i);
    expect(crm.evidence.data).toMatchObject({ branch: 'crm', run: 3, p0: 0.001 });
    expect((crm.evidence.accountTypeHistory as { title: string; evidence: unknown }[])[0]).toMatchObject({ title: s.crm.title, evidence: s.crm.evidence });
    const mix = await read(mixRow.id);
    expect(mix).toMatchObject({ status: 'abierto', title: s.mixed.title });
    const mixLines = mix.evidence.lines as string[];
    for (const l of [MED18, MED16, CRMZERO]) expect(mixLines).not.toContain(l);
    for (const l of [CONV, CRM_OK, TAG]) expect(mixLines).toContain(l);
    expect(mix.evidence.data).toMatchObject({ level: 'sospecha', secondSignals: ['crm', 'etiqueta_desaparecida'] });
    expect((mix.evidence.accountTypeHistory as { title: string; evidence: unknown }[])[0]).toMatchObject({ title: s.mixed.title, evidence: s.mixed.evidence });
  });

  it('el cierre condicional rechaza filas cambiadas (evidencia o fecha) y cuentas que ya no son tienda', async () => {
    const acc = await newAccount(tenantA, 'tienda');
    const mk = async (suffix: string) => read((await insert(tenantA, acc.id, { ...specs(acc.id).formLanding, causeKey: `formulario:${acc.id}:${suffix}` })).id);
    const evChanged = await mk('a');
    await db.update(adsFindings).set({ evidence: { ...evChanged.evidence, extra: 1 } }).where(eq(adsFindings.id, evChanged.id));
    expect(await resolveFindingIfUnchanged(tenantA, acc.id, evChanged, NOW)).toBe(false);
    const dateChanged = await mk('b');
    await db.update(adsFindings).set({ lastCheckedAt: new Date('2026-12-21T10:30:00Z') }).where(eq(adsFindings.id, dateChanged.id));
    expect(await resolveFindingIfUnchanged(tenantA, acc.id, dateChanged, NOW)).toBe(false);
    const typeChanged = await mk('c');
    await db.update(adsAccounts).set({ accountType: 'contactos' }).where(eq(adsAccounts.id, acc.id));
    expect(await resolveFindingIfUnchanged(tenantA, acc.id, typeChanged, NOW)).toBe(false);
    for (const f of [evChanged, dateChanged, typeChanged]) expect((await read(f.id)).status).toBe('abierto');
    await db.update(adsAccounts).set({ accountType: 'tienda' }).where(eq(adsAccounts.id, acc.id));
    expect(await resolveFindingIfUnchanged(tenantA, acc.id, typeChanged, NOW)).toBe(true);
  });
});
