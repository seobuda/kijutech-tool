// ADS-17-GHL (17 dic 2026): GoHighLevel multiformulario en Google Ads, reglas puras. Sin base de datos ni red; datos
// sintéticos. Cubre: listado paginado de formularios (y sus excepciones), reparto opaco del núcleo, validación de
// pertenencia, decisión de ingesta sin falsear la atribución y simulador en memoria sin datos personales.
import { describe, expect, it } from 'vitest';
import { cleanFormRoutes, collectGhlForms, formsOfDetail, GHL_FORMS_PAGE, parseGhlFormsPage, readFormRouting } from '@/lib/core/leads-rules';
import {
  decideIngest,
  googlePaidEvidence,
  ingestConfig,
  mappingsToRoutes,
  routesToMappings,
  simulateDeliveries,
  syntheticSubmissions,
  validateMappings,
  type AdsGhlAccount,
  type AdsGhlCampaign,
  type LeadForDecision
} from '@/lib/ads/ghl';

const ACC1 = '11111111-1111-4111-8111-111111111111';
const ACC2 = '22222222-2222-4222-8222-222222222222';
const FOREIGN = '33333333-3333-4333-8333-333333333333';
const accounts: AdsGhlAccount[] = [
  { id: ACC1, name: 'Cuenta uno', customerId: '1234567890' },
  { id: ACC2, name: 'Cuenta dos', customerId: '2234567890' }
];
const campaigns: AdsGhlCampaign[] = [
  { accountId: ACC1, nativeId: '7700001', name: 'Reformas baños' },
  { accountId: ACC1, nativeId: '7700002', name: 'Cocinas' },
  { accountId: ACC2, nativeId: '8800001', name: 'Marca' }
];
const forms = Array.from({ length: 120 }, (_, i) => ({ id: `form${i}`, name: `Formulario ${i}` }));

describe('núcleo: listado paginado de formularios', () => {
  const pager = (all: { id: string; name: string }[], opts: { ignoreSkip?: boolean; total?: boolean } = {}) => {
    const calls: number[] = [];
    const fetchPage = async (skip: number, limit: number) => {
      calls.push(skip);
      const from = opts.ignoreSkip ? 0 : skip;
      return { forms: all.slice(from, from + limit), ...(opts.total ? { total: all.length } : {}) };
    };
    return { calls, fetchPage };
  };

  it('recorre todas las páginas hasta la última corta', async () => {
    const p = pager(forms);
    const r = await collectGhlForms(p.fetchPage);
    expect(r.forms).toHaveLength(120);
    expect(r.truncated).toBe(false);
    expect(p.calls).toEqual([0, GHL_FORMS_PAGE, GHL_FORMS_PAGE * 2]);
  });

  it('para al llegar al total aunque la última página venga llena', async () => {
    const p = pager(forms.slice(0, 100), { total: true });
    const r = await collectGhlForms(p.fetchPage);
    expect(r.forms).toHaveLength(100);
    expect(p.calls).toEqual([0, 50]);
  });

  it('una API que ignora skip no provoca un bucle', async () => {
    const p = pager(forms, { ignoreSkip: true });
    const r = await collectGhlForms(p.fetchPage);
    expect(r.forms).toHaveLength(50);
    expect(p.calls).toHaveLength(2);
  });

  it('respeta el tope y lo marca', async () => {
    const r = await collectGhlForms(pager(forms).fetchPage, 70);
    expect(r.forms).toHaveLength(70);
    expect(r.truncated).toBe(true);
  });

  it('descarta formularios sin id válido y respuestas raras', () => {
    expect(parseGhlFormsPage({ forms: [{ id: 'ok1', name: 'A' }, { id: '<x>' }, null, { name: 'sin id' }, { id: 'ok2' }], total: -3 })).toEqual({
      forms: [
        { id: 'ok1', name: 'A' },
        { id: 'ok2', name: 'Formulario sin nombre' }
      ],
      total: null
    });
    expect(parseGhlFormsPage(null).forms).toEqual([]);
    expect(formsOfDetail({ forms: 'no' })).toEqual([]);
  });

  it('un fallo de la API se propaga (no devuelve una lista a medias como buena)', async () => {
    await expect(collectGhlForms(async () => Promise.reject(new Error('caída')))).rejects.toThrow('caída');
  });
});

describe('núcleo: reparto opaco por consumidor', () => {
  it('lee el reparto de un consumidor y descarta lo malformado', () => {
    const detail = { formRouting: { ads: { version: 3, updatedBy: 'Ana', routes: { form1: { a: ACC1, c: null }, 'mal id!': { a: ACC1 }, form2: { a: '<script>' } } }, otro: { version: 9, routes: {} } } };
    const r = readFormRouting(detail, 'ads');
    expect(r.version).toBe(3);
    expect(r.routes).toEqual({ form1: { a: ACC1, c: null }, form2: {} });
    expect(readFormRouting({}, 'ads')).toMatchObject({ version: 0, routes: {} });
    expect(readFormRouting(null, 'ads').version).toBe(0);
  });

  it('solo admite formularios de la subcuenta o ya asignados, y valores seguros', () => {
    const allowed = new Set(['form1', 'form2']);
    expect(cleanFormRoutes({ form1: { a: ACC1 } }, allowed, new Set()).ok).toBe(true);
    expect(cleanFormRoutes({ ajeno: { a: ACC1 } }, allowed, new Set())).toMatchObject({ ok: false });
    expect(cleanFormRoutes({ huerfano: { a: ACC1 } }, allowed, new Set(['huerfano'])).ok).toBe(true);
    expect(cleanFormRoutes({ form1: { a: 'x y' } }, allowed, new Set()).ok).toBe(false);
    expect(cleanFormRoutes({ form1: { MAYUS: 'x' } }, allowed, new Set()).ok).toBe(false);
    expect(cleanFormRoutes([], allowed, new Set()).ok).toBe(false);
    const many = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`f${i}`, {}]));
    expect(cleanFormRoutes(many, new Set(Object.keys(many)), new Set()).ok).toBe(false);
  });
});

describe('Ads: validación del reparto (pertenencia en el servidor)', () => {
  const ctx = { formIds: new Set(['form1', 'form2', 'form3']), keepFormIds: new Set(['viejo']), accounts, campaigns };

  it('acepta un reparto correcto, con huérfanos ya asignados', () => {
    const v = validateMappings(
      [
        { formId: 'form1', accountId: ACC1, campaignNativeId: '7700001' },
        { formId: 'form2', accountId: null, campaignNativeId: null },
        { formId: 'viejo', accountId: ACC2 }
      ],
      ctx
    );
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.mappings).toHaveLength(3);
  });

  it('rechaza formulario ajeno, cuenta de otro cliente, campaña de otra cuenta, campaña sin cuenta y repetidos', () => {
    const v = validateMappings(
      [
        { formId: 'ajeno', accountId: ACC1 },
        { formId: 'form1', accountId: FOREIGN },
        { formId: 'form2', accountId: ACC1, campaignNativeId: '8800001' },
        { formId: 'form3', accountId: null, campaignNativeId: '7700001' },
        { formId: 'form3', accountId: null },
        { formId: '../x' },
        'basura'
      ],
      ctx
    );
    expect(v.ok).toBe(false);
    if (!v.ok) {
      expect(v.errors.map((e) => e.formId)).toEqual(['ajeno', 'form1', 'form2', 'form3', 'form3', null, null]);
      expect(v.errors.every((e) => e.error.length > 5)).toBe(true);
    }
    expect(validateMappings('no-lista', ctx).ok).toBe(false);
    expect(validateMappings(Array.from({ length: 201 }, (_, i) => ({ formId: `f${i}` })), ctx).ok).toBe(false);
  });

  it('el reparto va y vuelve al formato del núcleo sin perder nada', () => {
    const m = [
      { formId: 'form1', accountId: ACC1, campaignNativeId: '7700001' },
      { formId: 'form2', accountId: null, campaignNativeId: null }
    ];
    expect(routesToMappings(mappingsToRoutes(m))).toEqual(m);
    // Una campaña sin cuenta guardada a mano en la base no se usa.
    expect(routesToMappings({ form9: { a: null, c: '7700001' } })[0].campaignNativeId).toBeNull();
  });
});

describe('Ads: decisión de ingesta sin falsear la atribución', () => {
  const lead = (p: Partial<LeadForDecision> = {}): LeadForDecision => ({ formId: 'form1', channel: 'otros', gclid: null, gbraid: null, wbraid: null, utm: {}, ...p });
  const cfg = ingestConfig([
    { formId: 'form1', accountId: ACC1, campaignNativeId: '7700001' },
    { formId: 'form2', accountId: null, campaignNativeId: null },
    { formId: 'form3', accountId: FOREIGN, campaignNativeId: null },
    { formId: 'form4', accountId: ACC1, campaignNativeId: '7799999' }
  ]);

  it('sin reparto: el comportamiento de siempre (todos entran; cuenta única por defecto)', () => {
    const d = decideIngest(lead({ formId: null }), ingestConfig([]), [accounts[0]], campaigns);
    expect(d).toMatchObject({ ingest: true, reason: 'sin_configurar', accountId: ACC1, campaignNativeId: null });
    expect(decideIngest(lead({ utm: { kj_cid: '8800001' } }), ingestConfig([]), accounts, campaigns)).toMatchObject({ accountId: ACC2, campaignNativeId: '8800001', campaignBy: 'id' });
  });

  it('con reparto: formularios no asignados o sin formulario no entran en Ads', () => {
    expect(decideIngest(lead({ formId: 'otro' }), cfg, accounts, campaigns)).toMatchObject({ ingest: false, reason: 'formulario_no_asignado' });
    expect(decideIngest(lead({ formId: null }), cfg, accounts, campaigns)).toMatchObject({ ingest: false, reason: 'sin_formulario' });
  });

  it('la evidencia del clic manda, pero solo dentro de la cuenta asignada', () => {
    expect(decideIngest(lead({ gclid: 'Cj0KCQ_abc123', utm: { kj_cid: '7700002' } }), cfg, accounts, campaigns)).toMatchObject({ accountId: ACC1, campaignNativeId: '7700002', campaignBy: 'id' });
    // Un kj_cid de OTRA cuenta no se cuela: se usa la campaña del formulario (hay clic de Google), marcada «form».
    expect(decideIngest(lead({ gclid: 'Cj0KCQ_abc123', utm: { kj_cid: '8800001' } }), cfg, accounts, campaigns)).toMatchObject({ accountId: ACC1, campaignNativeId: '7700001', campaignBy: 'form' });
  });

  it('sin evidencia de clic de Google, la campaña fijada no se aplica', () => {
    expect(decideIngest(lead({ channel: 'organico' }), cfg, accounts, campaigns)).toMatchObject({ ingest: true, accountId: ACC1, campaignNativeId: null, campaignBy: null });
    expect(decideIngest(lead({ channel: 'pago', utm: { utm_source: 'facebook' } }), cfg, accounts, campaigns).campaignNativeId).toBeNull();
    expect(decideIngest(lead({ channel: 'pago', utm: { utm_source: 'google' } }), cfg, accounts, campaigns)).toMatchObject({ campaignNativeId: '7700001', campaignBy: 'form' });
    expect(googlePaidEvidence(lead({ gbraid: 'GB_abcdef' }))).toBe(true);
    expect(googlePaidEvidence(lead({ channel: 'organico', utm: { utm_source: 'google' } }))).toBe(false);
  });

  it('sin cuenta asignada, la cuenta sale de la campaña medida o queda vacía (sin «cuenta única» inventada)', () => {
    expect(decideIngest(lead({ formId: 'form2', utm: { kj_cid: '8800001' } }), cfg, accounts, campaigns)).toMatchObject({ accountId: ACC2, campaignNativeId: '8800001' });
    expect(decideIngest(lead({ formId: 'form2' }), cfg, [accounts[0]], campaigns)).toMatchObject({ accountId: null, campaignNativeId: null });
  });

  it('cuenta que ya no es del cliente o campaña desaparecida: entra sin atribuir', () => {
    expect(decideIngest(lead({ formId: 'form3', gclid: 'Cj0KCQ_abc123' }), cfg, accounts, campaigns)).toMatchObject({ ingest: true, reason: 'cuenta_no_valida', accountId: null, campaignNativeId: null });
    expect(decideIngest(lead({ formId: 'form4', gclid: 'Cj0KCQ_abc123' }), cfg, accounts, campaigns)).toMatchObject({ ingest: true, reason: 'campana_no_valida', accountId: ACC1, campaignNativeId: null });
  });
});

describe('Ads: simulador de entregas en memoria', () => {
  const now = new Date('2026-12-17T10:00:00Z');
  const mappings = [
    { formId: 'form0', accountId: ACC1, campaignNativeId: '7700001' },
    { formId: 'form1', accountId: ACC1, campaignNativeId: '7700002' }
  ];
  const fs3 = forms.slice(0, 3);

  it('con envíos sintéticos: cuenta repetidos una vez y solo ingiere los formularios asignados', () => {
    const raws = syntheticSubmissions(fs3, mappings, now);
    const r = simulateDeliveries(raws, ingestConfig(mappings), accounts, campaigns, fs3);
    expect(r.totals.received).toBe(11);
    expect(r.totals.duplicates).toBe(3);
    expect(r.totals.ingested).toBe(4); // form0 y form1: pago + orgánico
    expect(r.totals.skipped).toBe(4); // form2 (×2), sin formulario y formulario desconocido
    expect(r.totals.withCampaign).toBe(2);
    const paid0 = r.rows.find((x) => x.externalId === 'SIM-0-pago' && !x.duplicate);
    expect(paid0?.decision).toMatchObject({ campaignNativeId: '7700001', campaignBy: 'id' });
    const paid1 = r.rows.find((x) => x.externalId === 'SIM-1-pago' && !x.duplicate);
    expect(paid1?.decision).toMatchObject({ campaignNativeId: '7700002', campaignBy: 'form' });
    expect(r.rows.find((x) => x.externalId === 'SIM-0-org')?.decision.campaignNativeId).toBeNull();
    expect(r.note).toMatch(/no se guarda nada/);
  });

  it('nunca devuelve datos personales ni identificadores de clic, aunque el envío los traiga', () => {
    const raw = { id: 'sub-pii', formId: 'form0', contactId: 'contacto-secreto', name: 'Nombre Apellido', email: 'persona@correo.test', phone: '+34600000000', createdAt: '2026-12-16T10:00:00Z', others: { gclid: 'Cj0KCQ_secreto9', email: 'persona@correo.test', eventData: { page: { url: 'https://web.ejemplo/?email=persona%40correo.test' } } } };
    const r = simulateDeliveries([raw], ingestConfig(mappings), accounts, campaigns, fs3);
    const out = JSON.stringify(r);
    for (const secret of ['contacto-secreto', 'Nombre Apellido', 'persona@correo.test', 'persona%40', '+34600000000', 'Cj0KCQ_secreto9']) expect(out).not.toContain(secret);
    expect(r.rows[0].hasClickId).toBe(true);
  });

  it('tolera entradas inválidas y respeta el tope', () => {
    const r = simulateDeliveries([null, 7, { id: 'sin-fecha' }, { createdAt: '2026-12-01' }], ingestConfig([]), accounts, campaigns);
    expect(r.totals).toMatchObject({ received: 4, invalid: 4, ingested: 0 });
    const many = Array.from({ length: 250 }, (_, i) => ({ id: `s${i}`, createdAt: '2026-12-01T00:00:00Z' }));
    expect(simulateDeliveries(many, ingestConfig([]), accounts, campaigns).totals.received).toBe(200);
    expect(simulateDeliveries('nada' as unknown as unknown[], ingestConfig([]), accounts, campaigns).totals.received).toBe(0);
  });
});
