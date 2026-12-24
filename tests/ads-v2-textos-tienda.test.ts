// Google Ads v2 · R9: una tienda se lee en ventas (sin «leads» ni «cada uno»); contactos y sin tipo conservan sus palabras. Puro.
import { describe, expect, it } from 'vitest';
import { FINDING_GUIDE, guiaDe } from '@/lib/ads/finding-guide';
import type { FindingKind } from '@/lib/ads/finding-rules';
import { faltaRestar, maximo } from '@/lib/ads/objetivo-rapido';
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
    expect(faltaRestar('contactos', { hay: false, oculta: true })).toEqual([]);
    expect(faltaRestar('tienda', { hay: false, oculta: true }).join(' ')).toMatch(/producto.*envíos/);
    expect(faltaRestar('tienda', { hay: false, oculta: true }).join(' ')).not.toContain('cuota');
    expect(faltaRestar('tienda', { hay: true, oculta: true }).join(' ')).toContain('Falta restar la cuota');
    expect(faltaRestar('contactos', { hay: true, oculta: false })).toEqual(['La cuota de la agencia ya está restada.']);
    const conCuota = maximo({ ...emptyAgreement('2026-12-01'), agencyFeeMonthly: 300 }, 'tienda', { uno: 60, dos: 1, parte: 25, fuente: 'cliente' }, null);
    expect(conCuota.valor).toBeNull();
    expect(conCuota.error).toContain('ninguna venta');
  });
});
