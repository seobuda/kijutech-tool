// Google Ads v2 · R9: una tienda se lee en ventas (sin «leads» ni «cada uno»); contactos y sin tipo conservan sus palabras. Puro.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/revision-ui', () => ({ AddPendingForm: () => null, CloseReviewForm: () => null, NoticeDraft: () => null, PendingButtons: () => null }));

import { ScriptMargin, ScriptTop } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/review-script';
import { FINDING_GUIDE, guiaDe } from '@/lib/ads/finding-guide';
import type { FindingKind } from '@/lib/ads/finding-rules';
import { maximo, notaCuota, PREGUNTAS } from '@/lib/ads/objetivo-rapido';
import { churnRisk, clientNoticeText, clientReportText, emptyAgreement, forecastMonth, marginItems, type ReportInput } from '@/lib/ads/revision-rules';
import { tablero, type AvisoIn, type CuentaIn } from '@/lib/ads/tareas-v2';

const baja = { closes: [], conv30: 5, convPrev30: 20, clientBudgetChanges30: 0, newUsers30: [], overduePendings: 0, reportUnsentDays: null };
const informe = (o: Partial<ReportInput> = {}): ReportInput => ({
  clientName: 'Inventado', accountName: 'Inventado', month: '2026-11-01', currency: 'EUR', goal: null,
  close: { spend: 500, conversions: 25, cpl: 20, complete: true, missingDays: 0, verdict: 'en_banda' }, prevMonth: null, measurementBroken: false,
  split: { nonBrand: { cost: 300, conversions: 15 }, brand: { cost: 50, conversions: 5 }, automatic: { cost: 150, conversions: 5 }, termsAvailable: true, automaticNames: [] },
  value: [], outside: [], forecast: null, lastForecastLine: null, asks: [], ...o
});

describe('Ads v2 · textos de tienda', () => {
  it('riesgo de baja: ventas, leads o, sin tipo, conversiones', () => {
    const label = (tipo?: 'tienda' | 'contactos' | null) => churnRisk({ ...baja, tipo }).signals[0].label;
    expect(label('tienda')).toMatch(/^Ventas a la baja/);
    expect(label('contactos')).toMatch(/^Leads a la baja/);
    expect(label(null)).toMatch(/^Conversiones a la baja/);
  });

  it('informe: «cada una» en ventas y citas, «cada uno» en contactos', () => {
    const tienda = clientReportText(informe({ tienda: true })).body;
    expect(tienda).toContain('25 ventas con 500 EUR invertidos (20 EUR cada una)');
    expect(tienda).toContain('anuncios las trajeron');
    expect(tienda).not.toMatch(/cada uno|contactos|\bleads?\b/i);
    expect(clientReportText(informe({ goal: { kind: 'acordado', cpl: 40, budget: null, outcome: 'citas' } })).body).toContain('cada una)');
    const contactos = clientReportText(informe()).body;
    expect(contactos).toContain('(20 EUR cada uno)');
    expect(contactos).toContain('anuncios los trajeron');
  });

  it('previsión y margen: la unidad es la del tipo', () => {
    const f = (tipo: 'tienda' | 'contactos') => forecastMonth({ month: '2026-12-01', spendPlanned: 1000, base: { cost: 1000, conversions: 25, from: 'x', to: 'y' }, months: [], season: { index: 1, note: '' }, openFraction: 1, tipo }).note;
    expect(f('tienda')).toMatch(/^media 25 ventas/);
    expect(f('contactos')).toMatch(/^media 25 leads/);
    const m = { campaigns: [], targetCpl: null, measurement: 'sana', capacityPerWeek: 5, leadsPerWeek: 6, currency: 'EUR' };
    expect(marginItems({ ...m, tipo: 'tienda' }).blocked).toContain('6 ventas por semana');
    expect(marginItems({ ...m, tipo: 'contactos' }).blocked).toContain('6 leads por semana');
  });

  it('guion de revisión: coste por venta en tienda; CPL y leads en contactos y sin tipo', () => {
    const pinta = (tipo: 'tienda' | 'contactos' | null) => {
      const s = { tipo, currency: 'EUR', goal: { quality: null }, forecast: null, monthConv: null, monthPeriod: null, sinceReview: { since: '2026-12-01T10:00:00Z', total: 0, byActor: {}, lines: [] }, margin: { blocked: null, items: [] } } as unknown as Parameters<typeof ScriptTop>[0]['s'];
      const d = { account: { id: 'a' }, findings: [], row: { measurement: 'sana', measurementNote: null, spentMonth: 800, projection: 900, reference: null, paceRatio: null, checked: true, cpl30: null, cost30: 800, conv30: 0, target: null } } as unknown as Parameters<typeof ScriptTop>[0]['d'];
      return (renderToStaticMarkup(createElement(ScriptTop, { s, d })) + renderToStaticMarkup(createElement(ScriptMargin, { s }))).replace(/<[^>]+>/g, '');
    };
    const tienda = pinta('tienda');
    expect(tienda).toContain('Coste por venta, 30 días: sin ventas');
    expect(tienda).toContain('con el coste por venta dentro del objetivo');
    expect(tienda).not.toMatch(/CPL|\bleads?\b/i);
    for (const tipo of ['contactos', null] as const) {
      const t = pinta(tipo);
      for (const x of ['entrega del lead: en', 'en objetivo de CPL?', 'CPL 30 días: sin leads', 'con el CPL dentro del objetivo']) expect(t).toContain(x);
    }
  });

  it('margen y riesgo de baja: el coste también lleva la palabra de la tienda', () => {
    const linea = (tipo: 'tienda' | 'contactos') => marginItems({ campaigns: [{ nativeId: '1', name: 'C', cost30: 100, conv30: 5, limitedByBudget: true, budgetLostShare: null }], targetCpl: 30, measurement: 'sana', capacityPerWeek: null, leadsPerWeek: 1, currency: 'EUR', tipo }).items[0].line;
    expect(linea('tienda')).toContain('con coste por venta 20');
    expect(linea('contactos')).toContain('con CPL 20');
    const closes = ['2026-11-01', '2026-10-01'].map((month) => ({ month, stage: 'final', cpl: 40, targetCpl: 30 }));
    const alto = (tipo: 'tienda' | 'contactos') => churnRisk({ ...baja, closes, tipo }).signals.map((x) => x.label).join();
    expect(alto('tienda')).toContain('Coste por venta por encima del objetivo');
    expect(alto('contactos')).toContain('CPL por encima del objetivo');
  });

  it('aviso al cliente de una tienda: ni contactos ni formularios', () => {
    for (const kind of ['landing_caida', 'medicion_rota'])
      for (const data of [{ branch: 'cero', level: 'alarma' }, { branch: 'cero', level: 'sospecha' }, { branch: 'inflada', level: 'alarma' }, { branch: 'inflada', level: 'alarma_sola' }]) {
        const n = clientNoticeText({ clientName: 'X', kind, title: 't', lines: [], data, tienda: true })!;
        expect(`${n.subject} ${n.body}`, `${kind} ${data.branch} ${data.level}`).not.toMatch(/contacto|contactar|formulario|\blead/i);
      }
    expect(clientNoticeText({ clientName: 'X', kind: 'landing_caida', title: 't', lines: [] })!.body).toContain('no pueden contactar');
  });

  it('guía: en una tienda ningún aviso pide un formulario ni habla de leads; los demás no cambian', () => {
    for (const kind of Object.keys(FINDING_GUIDE) as FindingKind[]) {
      const g = guiaDe(kind, 'tienda')!;
      expect(g.steps.length, kind).toBeGreaterThan(0);
      expect([g.why, ...g.steps].join(' '), kind).not.toMatch(/\bleads?\b|formulario/i);
      for (const tipo of ['contactos', null] as const) expect(guiaDe(kind, tipo)).toEqual(FINDING_GUIDE[kind]);
    }
    expect(guiaDe('no_existe', 'tienda')).toBeUndefined();
  });

  it('la tarea usa la guía de tienda solo si todas sus cuentas lo son', () => {
    const aviso = (accountId: string): AvisoIn => ({ id: accountId, kind: 'medicion_rota', title: 'T', lines: [], accountId, accountName: accountId, campaignName: null, exposure: null, currency: 'EUR', confidence: 'alta', daysOpen: 1, uncheckedSince: null, severity: 'media', fyi: false, simulated: false });
    const cuenta = (id: string, accountType: CuentaIn['accountType']): CuentaIn => ({ id, clientId: 'c', clientName: 'C', accountType });
    const pasos = (cuentas: CuentaIn[]) => tablero({ urgent: cuentas.map((c) => aviso(c.id)), overdue: [], decide: { decisions: [], fyi: [], below: [] }, waiting: [], following: [], technical: [], lots: [] }, cuentas).hacer[0].pasos;
    expect(pasos([cuenta('a', 'tienda')])[0]).toContain('pedido');
    expect(pasos([cuenta('a', 'tienda'), cuenta('b', 'contactos')])).toEqual(FINDING_GUIDE.medicion_rota.steps);
    expect(pasos([cuenta('a', null)])).toEqual(FINDING_GUIDE.medicion_rota.steps);
  });

  it('objetivo: dice lo que falta por restar, y la cuota solo si la hay', () => {
    const parte = (tipo: 'tienda' | 'contactos') => PREGUNTAS[tipo].find((p) => p.clave === 'parte')!.ayuda;
    expect(parte('tienda')).toContain('no descuentan producto, envíos ni devoluciones');
    expect(parte('contactos')).not.toContain('descuentan');
    expect(notaCuota({ hay: false, oculta: true })).toBeNull();
    expect(notaCuota({ hay: true, oculta: true })).toContain('Falta restar la cuota');
    expect(notaCuota({ hay: true, oculta: false })).toBe('La cuota de la agencia ya está restada.');
    const conCuota = maximo({ ...emptyAgreement('2026-12-01'), agencyFeeMonthly: 300 }, 'tienda', { uno: 60, dos: 1, parte: 25, fuente: 'cliente' }, null);
    expect(conCuota.valor).toBeNull();
    expect(conCuota.error).toContain('ninguna venta');
  });
});
