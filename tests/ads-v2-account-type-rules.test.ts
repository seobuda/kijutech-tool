import { describe, expect, it } from 'vitest';
import { measurementSignals, ruleLandingDown, type AccountInput, type LandingIn } from '@/lib/ads/finding-rules';
import { ruleLeadDelivery } from '@/lib/ads/signal-rules';
import { addDays } from '@/lib/ads/rules';
import type { TagHistory } from '@/lib/ads/tag-check';
import { crm, input, series, YESTERDAY } from './ads-senales-fixture';

// R9 · D1: reglas puras según el tipo de cuenta. Tienda: sin avisos de formulario; páginas, etiquetas y CRM se conservan.
// Sin tipo: la evidencia de formulario solo cuenta si antes se vio uno. Contactos: como siempre.

type AccountType = AccountInput['accountType'];
const SEEN = new Date(`${addDays(YESTERDAY, -30)}T10:00:00Z`);
const page = (over: Partial<LandingIn> = {}): LandingIn => ({
  url: 'https://web.example/',
  urlNormalized: 'https://web.example/',
  cost7d: 120,
  clicks7d: 40,
  lastCheckAt: new Date(`${YESTERDAY}T10:00:00Z`),
  lastCheckStatus: '200',
  lastCheckOk: true,
  consecutiveFailures: 0,
  campaignNativeIds: ['1'],
  ...over
});
const downPage = page({ url: 'https://web.example/caida', urlNormalized: 'https://web.example/caida', lastCheckOk: false, consecutiveFailures: 2, lastCheckStatus: '404' });
const goneForm = (over: Partial<LandingIn> = {}) => page({ url: 'https://web.example/form', urlNormalized: 'https://web.example/form', formStatus: 'sin_formulario', formFailures: 3, formSeenAt: SEEN, ...over });
const formKeys = (a: AccountInput) => ruleLandingDown(a).findings.filter((f) => f.causeKey.startsWith('formulario:'));

describe('ruleLandingDown por tipo', () => {
  it('tienda: no avisa del formulario visto antes y sí de la página caída', () => {
    const r = ruleLandingDown(input({ accountType: 'tienda', landing: [downPage, goneForm()] }));
    expect(r.findings.map((f) => f.causeKey)).toEqual(['landing:acc:https://web.example/caida']);
    expect(r.outcome).toBe('hallazgo');
  });
  it('contactos: el formulario desaparecido sigue avisando', () => {
    const f = formKeys(input({ accountType: 'contactos', landing: [goneForm()] }));
    expect(f).toHaveLength(1);
    expect(f[0].data).toMatchObject({ branch: 'sin_formulario', failures: 3 });
  });
  it('sin tipo: sin formulario visto antes no avisa; con visto antes, sí', () => {
    expect(formKeys(input({ accountType: null, landing: [goneForm({ formSeenAt: null })] }))).toEqual([]);
    expect(formKeys(input({ landing: [goneForm({ formSeenAt: null })] }))).toEqual([]);
    expect(formKeys(input({ accountType: null, landing: [goneForm()] }))).toHaveLength(1);
  });
});

describe('measurementSignals por tipo', () => {
  const from = addDays(YESTERDAY, -3);
  const to = YESTERDAY;
  const gone: TagHistory = { 'GTM-ABC123': { first: '2026-11-01T10:00:00Z', last: '2026-11-19T10:00:00Z', misses: 2, goneAt: '2026-11-20T10:00:00Z', missAt: '2026-11-21T10:00:00Z' } };
  const withGoogleLeads = crm((d) => ({ day: d, total: 4, paid: 3, google: 3 }));
  const noLeads = crm((d) => ({ day: d, total: 0, paid: 0, google: 0 }));
  const formPage = (seen: Date | null) =>
    page({ formChangedAt: new Date(`${addDays(YESTERDAY, -2)}T10:00:00Z`), formStatus: 'sin_formulario', formFailures: 2, formSeenAt: seen, formSummary: { tags: gone } });
  const run = (accountType: AccountType, seen: Date | null, c = withGoogleLeads) => measurementSignals({ accountType, crm: c, landing: [formPage(seen)] }, from, to);

  it('tienda: sin señales de formulario; conserva el CRM y la etiqueta desaparecida', () => {
    const r = run('tienda', SEEN);
    expect(r.second).toEqual(['crm', 'etiqueta_desaparecida']);
    expect(r.lines.join(' ')).not.toMatch(/formulario/i);
    expect(r.lines.join(' ')).toMatch(/GTM-ABC123/);
    expect(run('tienda', SEEN, noLeads).lines.join(' ')).not.toMatch(/formulario/i);
  });
  it('sin tipo y sin formulario visto: ninguna señal ni sugerencia de formulario', () => {
    for (const t of [null, undefined] as AccountType[]) {
      const r = run(t, null);
      expect(r.second).not.toContain('formulario_cambiado');
      expect(r.second).not.toContain('prueba_formulario');
      expect(r.second).toContain('etiqueta_desaparecida');
      expect(run(t, null, noLeads).lines.join(' ')).not.toMatch(/formulario/i);
    }
  });
  it('sin tipo con formulario visto antes, y contactos: señales de formulario como siempre', () => {
    for (const [t, seen] of [[null, SEEN], ['contactos', null]] as [AccountType, Date | null][]) {
      const r = run(t, seen);
      expect(r.second).toEqual(['crm', 'formulario_cambiado', 'prueba_formulario', 'etiqueta_desaparecida']);
    }
  });
});

describe('ruleLeadDelivery por tipo', () => {
  const broken = addDays(YESTERDAY, -3);
  const zeroCrm = crm((d) => (d >= broken ? { day: d, total: 0, paid: 0, google: 0 } : { day: d, total: 4, paid: 3, google: 3 }));
  const steady = series(() => 3, () => 2);
  const silent = series((d) => (d >= broken ? 0 : 3), () => 2);

  it.each([
    ['tienda', 'tienda' as AccountType, [] as LandingIn[]],
    ['sin tipo y sin formulario visto', null as AccountType, [page({ formStatus: 'sin_formulario', formFailures: 3 })]]
  ])('%s: el CRM a cero sigue siendo hallazgo, con rama «crm» y sin hablar de formulario roto', (_n, accountType, landing) => {
    for (const s of [steady, silent]) {
      const r = ruleLeadDelivery(input({ ...s, accountType, landing, crm: zeroCrm }));
      expect(r.outcome).toBe('hallazgo');
      const f = r.findings[0];
      expect(f).toMatchObject({ kind: 'lead_no_llega', channel: 'interrupcion', causeKey: 'entrega:acc:latido' });
      expect(f.data.branch).toBe('crm');
      expect(f.data.run).toBeGreaterThanOrEqual(2);
      expect(typeof f.data.p0).toBe('number');
      expect(f.title).not.toMatch(/formulario|web/i);
      expect(f.lines.join(' ')).not.toMatch(/Prueba el formulario|formulario roto|Firma \([bc]\)|no encuentra formulario/);
    }
  });

  it('contactos: con Google también a cero, la rama sigue siendo «formulario» con su recomendación', () => {
    const f = ruleLeadDelivery(input({ ...silent, accountType: 'contactos', crm: zeroCrm })).findings[0];
    expect(f.data.branch).toBe('formulario');
    expect(f.lines.join(' ')).toMatch(/Prueba el formulario/);
  });

  it('sin tipo con formulario visto antes: interpretación de formulario como contactos', () => {
    const f = ruleLeadDelivery(input({ ...silent, accountType: null, landing: [page({ formStatus: 'con_formulario', formSeenAt: SEEN })], crm: zeroCrm })).findings[0];
    expect(f.data.branch).toBe('formulario');
  });

  it('tienda: la conciliación Ads/CRM sigue viva', () => {
    const from7 = addDays(YESTERDAY, -6);
    const fewer = crm((d) => (d >= from7 ? { day: d, total: 4, paid: 0, google: 0 } : { day: d, total: 4, paid: 3, google: 3 }));
    const r = ruleLeadDelivery(input({ ...steady, accountType: 'tienda', crm: fewer }));
    expect(r.outcome).toBe('hallazgo');
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({ causeKey: 'entrega:acc:google' });
    expect(r.findings[0].data.branch).toBe('conciliacion');
  });
});
