// ADS-17-LAB (17 dic 2026) · laboratorio de Google Ads, parte pura (sin base de datos ni red; datos sintéticos):
//  - T19 importador del informe de subastas en castellano e inglés (coma, punto y coma, tabulador, UTF-16, títulos encima,
//    «< 10 %», «--»), errores y límites, y análisis (competidor nuevo, que crece, que te supera, marca, tu cuota).
//  - T42, T48, T50: validación, tamaño mínimo, ciclo de vida, evaluación sin mirar antes del horizonte, vista previa del
//    cuerpo de la API (nunca enviable) y simulación reproducible.
//  - T26: rentabilidad por servicio con entrada manual, mezcla de servicios y CPL objetivo por campaña.
import { describe, expect, it } from 'vitest';
import { analyzeAuctions, cleanDomain, parseAuctionCsv, parseAuctionPercent, parseAuctionPeriod, AUCTION_LIMITS, type AuctionRow } from '@/lib/ads/lab/auctions';
import {
  alternateCalendar,
  buildLabExperiment,
  cancelLabExperiment,
  evaluateLabExperiment,
  finishLabExperiment,
  labApiPayload,
  mondayOnOrAfter,
  recordAlternateWeek,
  recordArms,
  simulateLabExperiment,
  startLabExperiment,
  validateAdVariant,
  type LabExperimentInput
} from '@/lib/ads/lab/experiments';
import { analyzeServiceEconomics, buildServiceEconomics, serviceCplCaps } from '@/lib/ads/lab/service-economics';
import { comparePoissonRates, compareProportions, poissonUnitsPerArm, proportionUnitsPerArm, seededRandom, splitPoissonWeeks } from '@/lib/ads/lab/stats';
import { AdsLabError } from '@/lib/ads/lab/errors';
import * as lab from '@/lib/ads/lab';

const EN = [
  'Auction insights report',
  '1 December 2026 - 14 December 2026',
  'Display URL domain,Impression share,Overlap rate,Position above rate,Top of page rate,Abs. Top of page rate,Outranking share',
  'You,45.23%,--,--,62.10%,30.00%,--',
  'rival-uno.es,38.50%,52.00%,61.00%,70.00%,40.00%,22.00%',
  'www.rival-dos.com,< 10%,12.00%,20.00%,50.00%,10.00%,40.00%'
].join('\n');

const ES = [
  'Informe de estadísticas de subasta',
  'Semana;Dominio de la URL visible;Cuota de impresiones;Porcentaje de coincidencia;Tasa de posición superior;Porcentaje de parte superior de la página;Porcentaje de parte superior absoluta de la página;Cuota de superación',
  '01/12/2026;Tú;55,00 %;--;--;60,00 %;30,00 %;--',
  '01/12/2026;rival-uno.es;20,00 %;30,00 %;40,00 %;50,00 %;20,00 %;35,00 %',
  '08/12/2026;Tú;40,00 %;--;--;55,00 %;25,00 %;--',
  '08/12/2026;rival-uno.es;35,00 %;45,00 %;60,00 %;70,00 %;30,00 %;20,00 %',
  '08/12/2026;nuevo-rival.es;15,00 %;25,00 %;30,00 %;40,00 %;10,00 %;50,00 %'
].join('\r\n');

const ok = (text: string) => {
  const p = parseAuctionCsv(text);
  if (!p.ok) throw new Error(p.error);
  return p;
};

describe('T19 · informe de subastas · cifras, fechas y dominios', () => {
  it('cifras en castellano e inglés, límites «< 10 %» y «> 90 %», sin dato y basura', () => {
    expect(parseAuctionPercent('45,23 %', 'es')).toEqual({ value: 0.4523, bound: null });
    expect(parseAuctionPercent('45.23%', 'en')).toEqual({ value: 0.4523, bound: null });
    expect(parseAuctionPercent('45.23%', 'es')).toEqual({ value: 0.4523, bound: null });
    expect(parseAuctionPercent('0,45', 'es')).toEqual({ value: 0.45, bound: null });
    expect(parseAuctionPercent('< 10%', 'en')).toEqual({ value: 0.1, bound: 'lt' });
    expect(parseAuctionPercent('> 90 %', 'es')).toEqual({ value: 0.9, bound: 'gt' });
    expect(parseAuctionPercent('--', 'es')).toEqual({ value: null, bound: null });
    expect(parseAuctionPercent('—', 'en')).toEqual({ value: null, bound: null });
    expect(parseAuctionPercent('', 'en')).toEqual({ value: null, bound: null });
    expect(parseAuctionPercent('abc', 'en')).toBeNull();
    expect(parseAuctionPercent('150%', 'en')).toBeNull();
    expect(parseAuctionPercent('-5%', 'en')).toBeNull();
  });

  it('periodos: ISO, d/m/a en castellano, m/d/a en inglés, nombres de mes; fechas imposibles no', () => {
    expect(parseAuctionPeriod('2026-12-01', 'es')).toBe('2026-12-01');
    expect(parseAuctionPeriod('01/12/2026', 'es')).toBe('2026-12-01');
    expect(parseAuctionPeriod('12/1/2026', 'en')).toBe('2026-12-01');
    expect(parseAuctionPeriod('Dec 1, 2026', 'en')).toBe('2026-12-01');
    expect(parseAuctionPeriod('1 dic 2026', 'es')).toBe('2026-12-01');
    expect(parseAuctionPeriod('Week of Dec 8, 2026', 'en')).toBe('2026-12-08');
    expect(parseAuctionPeriod('31/02/2026', 'es')).toBeNull();
    expect(parseAuctionPeriod('Q4 2026', 'en')).toBeNull();
  });

  it('dominios: limpia protocolo, www y ruta; rechaza fórmulas y texto suelto', () => {
    expect(cleanDomain('https://www.Ejemplo.es/servicios?x=1')).toBe('ejemplo.es');
    expect(cleanDomain('sub.dominio.co.uk')).toBe('sub.dominio.co.uk');
    expect(cleanDomain('no es un dominio')).toBeNull();
    expect(cleanDomain('=HYPERLINK("http://x.y")')).toBeNull();
    expect(cleanDomain('localhost')).toBeNull();
  });
});

describe('T19 · importador', () => {
  it('inglés con coma y dos líneas de título encima de la cabecera', () => {
    const p = ok(EN);
    expect(p.locale).toBe('en');
    expect(p.columns).toHaveLength(6);
    expect(p.rows).toHaveLength(3);
    const self = p.rows.find((r) => r.isSelf)!;
    expect(self.domain).toBe('tu cuenta');
    expect(self.metrics.impressionShare.value).toBe(0.4523);
    expect(self.metrics.overlapRate.value).toBeNull();
    const dos = p.rows.find((r) => r.domain === 'rival-dos.com')!;
    expect(dos.metrics.impressionShare).toEqual({ value: 0.1, bound: 'lt' });
    expect(dos.metrics.absTopOfPageRate.value).toBe(0.1);
    expect(p.periods).toEqual([]);
    expect(p.warnings).toEqual([]);
  });

  it('castellano con punto y coma, BOM, CRLF y segmento por semana (periodos ordenados en ISO)', () => {
    const p = ok(`﻿${ES}`);
    expect(p.locale).toBe('es');
    expect(p.periods).toEqual(['2026-12-01', '2026-12-08']);
    expect(p.rows).toHaveLength(5);
    expect(p.rows.filter((r) => r.isSelf)).toHaveLength(2);
    expect(p.rows.find((r) => r.domain === 'rival-uno.es' && r.period === '2026-12-08')!.metrics.positionAboveRate.value).toBe(0.6);
  });

  it('tabulador en UTF-16 leído como UTF-8 (caracteres nulos) y campos entre comillas', () => {
    const tsv = ['Display URL domain\tImpression share\tOverlap rate', 'You\t50%\t--', '"rival, s.l.\tno"\t1%\t2%', 'rival-tres.es\t20%\t30%'].join('\n');
    const utf16ish = `﻿${tsv}`.split('').join('\u0000');
    const p = ok(utf16ish);
    expect(p.warnings.some((w) => w.includes('UTF-16'))).toBe(true);
    expect(p.rows.map((r) => r.domain)).toEqual(['tu cuenta', 'rival-tres.es']);
    expect(p.warnings.some((w) => w.includes('sin un dominio válido'))).toBe(true);
    expect(p.warnings.some((w) => w.startsWith('Faltan columnas'))).toBe(true);
  });

  it('segmento por campaña, filas repetidas, totales y cifras ilegibles: avisos, no errores', () => {
    const csv = [
      'Campaign,Display URL domain,Impression share,Overlap rate',
      'Marca,You,80%,--',
      'Marca,rival-uno.es,10%,15%',
      'Marca,rival-uno.es,10%,15%',
      'Genérica,rival-uno.es,30%,xx',
      'Total,Total,,'
    ].join('\n');
    const p = ok(csv);
    expect(p.campaigns).toEqual(['Marca', 'Genérica']);
    expect(p.rows).toHaveLength(3);
    expect(p.warnings.join(' ')).toMatch(/repetidas/);
    expect(p.warnings.join(' ')).toMatch(/no se entendieron/);
    const a = analyzeAuctions(p.rows, { campaign: 'Marca', scope: 'marca' });
    expect(a.competitors.map((c) => c.domain)).toEqual(['rival-uno.es']);
    expect(a.signals.map((s) => s.key)).toContain('pujan_marca');
    const all = analyzeAuctions(p.rows, {});
    expect(all.notes.join(' ')).toMatch(/media simple entre campañas/);
  });

  it('errores: vacío, sin columna de dominio, sin cifras, sin filas, demasiado grande, demasiadas filas', () => {
    const err = (t: string) => {
      const p = parseAuctionCsv(t);
      expect(p.ok).toBe(false);
      return p.ok ? '' : p.error;
    };
    expect(err('')).toMatch(/vacío/);
    expect(err('a,b,c\n1,2,3')).toMatch(/dominio/);
    expect(err('Display URL domain,Foo\nyou,1')).toMatch(/ninguna cifra/);
    expect(err('Display URL domain,Impression share\n,')).toMatch(/no tiene filas/);
    expect(err('x'.repeat(AUCTION_LIMITS.maxChars + 1))).toMatch(/demasiado grande/);
    const many = ['Display URL domain,Impression share', ...Array.from({ length: AUCTION_LIMITS.maxRows + 1 }, (_, i) => `r${i}.es,10%`)].join('\n');
    expect(err(many)).toMatch(/Demasiadas filas/);
    // @ts-expect-error: entrada que no es texto (llega de un formulario manipulado)
    expect(parseAuctionCsv(null).ok).toBe(false);
  });
});

describe('T19 · análisis', () => {
  it('por semanas: competidor nuevo, que crece, que te supera y tu cuota que baja (primero lo alto)', () => {
    const p = ok(ES);
    const a = analyzeAuctions(p.rows, { periods: p.periods });
    expect(a.latestPeriod).toBe('2026-12-08');
    expect(a.comparedWith).toBe('periodos');
    expect(a.self!.shareChange).toBeCloseTo(-0.15, 6);
    expect(a.competitors.map((c) => c.domain)).toEqual(['rival-uno.es', 'nuevo-rival.es']);
    const uno = a.competitors[0];
    expect(uno.shareChange).toBeCloseTo(0.15, 6);
    expect(uno.isNew).toBe(false);
    expect(a.competitors[1].isNew).toBe(true);
    const keys = a.signals.map((s) => `${s.key}:${s.domain ?? ''}`);
    expect(keys).toEqual(expect.arrayContaining(['cuota_propia_baja:', 'competidor_crece:rival-uno.es', 'te_supera:rival-uno.es', 'competidor_nuevo:nuevo-rival.es']));
    expect(a.signals[0].level).toBe('alto');
    expect(a.notes.join(' ')).toMatch(/no es la lista completa/);
  });

  it('sin periodos compara con la importación anterior; «< 10 %» no cuenta para tendencias ni señales', () => {
    const now = ok(EN).rows;
    const before: AuctionRow[] = ok(EN.replace('rival-uno.es,38.50%', 'rival-uno.es,20.00%').replace('You,45.23%', 'You,60.00%')).rows.filter((r) => r.domain !== 'rival-dos.com');
    const a = analyzeAuctions(now, { previous: before });
    expect(a.comparedWith).toBe('importacion_anterior');
    expect(a.competitors.find((c) => c.domain === 'rival-uno.es')!.shareChange).toBeCloseTo(0.185, 6);
    const dos = a.competitors.find((c) => c.domain === 'rival-dos.com')!;
    expect(dos.isNew).toBe(true);
    expect(dos.shareChange).toBeNull();
    expect(a.signals.map((s) => s.key)).toEqual(expect.arrayContaining(['competidor_crece', 'cuota_propia_baja', 'competidor_nuevo', 'datos_parciales', 'te_supera']));
    // Sin anterior ni periodos no hay tendencia que inventar.
    const solo = analyzeAuctions(now, {});
    expect(solo.comparedWith).toBeNull();
    expect(solo.competitors.every((c) => c.shareChange === null && !c.isNew)).toBe(true);
  });
});

// --- Experimentos ---------------------------------------------------------------------------------------------------------

const TODAY = '2026-12-17'; // jueves
const NOW = '2026-12-17T10:00:00.000Z';
const ctx = (id = '00000000-0000-4000-8000-000000000001') => ({ id, today: TODAY, nowIso: NOW, userId: 7, campaigns: new Map([['111', { nativeId: '111', name: 'Marca' }], ['222', { nativeId: '222', name: 'Genérica' }]]) });
const VARIANT = { headlines: ['Fontanero urgente', 'Llega en 30 minutos', 'Presupuesto sin compromiso'], descriptions: ['Fontaneros con experiencia en toda la ciudad.', 'Llama ahora y te damos precio cerrado.'], finalUrl: 'https://ejemplo.es/fontaneria' };
const throwsLab = (fn: () => unknown, re: RegExp) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(AdsLabError);
    expect((e as AdsLabError).userMessage).toMatch(re);
    return;
  }
  throw new Error('No lanzó');
};

describe('estadística', () => {
  it('comparaciones y tamaños mínimos con valores a mano', () => {
    const c = comparePoissonRates(82, 4, 122, 4);
    expect(c.rateA).toBe(20.5);
    expect(c.rateB).toBe(30.5);
    expect(c.z!).toBeCloseTo(10 / Math.sqrt(12.75), 6);
    expect(c.p!).toBeLessThan(0.01);
    expect(comparePoissonRates(1, 0, 1, 1).p).toBeNull();
    const pr = compareProportions(430, 43000, 560, 43000);
    expect(pr.z!).toBeGreaterThan(3.9);
    expect(compareProportions(5, 4, 1, 10).rateA).toBeNull();
    expect(poissonUnitsPerArm(40, -0.3)).toBe(4);
    expect(poissonUnitsPerArm(0, 0.2)).toBeNull();
    const n = proportionUnitsPerArm(0.01, 0.2)!;
    expect(n).toBeGreaterThan(42000);
    expect(n).toBeLessThan(43500);
    expect(splitPoissonWeeks(300, 0.2, 0.5)).toBe(3);
    expect(splitPoissonWeeks(300, 0.2, 1)).toBeNull();
    const a = seededRandom('x');
    const b = seededRandom('x');
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe('T48 · semanas alternas', () => {
  const input: LabExperimentInput = { kind: 'semanas_alternas', title: 'Apagar marca', startsOn: '2026-12-17', campaignIds: ['111'], weeks: 8, subject: 'marca', baseline: 40, minEffect: 30, firstOn: true };

  it('pasa el inicio al lunes, semanas alternas completas, diseño alcanzable y calendario', () => {
    const e = buildLabExperiment(input, ctx());
    expect(mondayOnOrAfter('2026-12-17')).toBe('2026-12-21');
    expect(e.startsOn).toBe('2026-12-21');
    expect(e.endsOn).toBe('2027-02-14');
    expect(e.weeks.map((w) => w.on)).toEqual([true, false, true, false, true, false, true, false]);
    expect(e.design).toMatchObject({ unitsPerArm: 4, weeksNeeded: 8, reachable: true, minEffect: 0.3 });
    expect(e.design.notes[0]).toMatch(/lunes 2026-12-21/);
    expect(e.status).toBe('borrador');
    const cal = alternateCalendar(e, '2026-12-28');
    expect(cal[0].action).toMatch(/dejarla encendida/);
    expect(cal[1]).toMatchObject({ on: false, current: true, action: 'Lunes: pausarla.' });
    expect(cal[2].action).toMatch(/volver a activarla/);
  });

  it('sin «firstOn» el orden sale de la semilla (reproducible)', () => {
    const a = buildLabExperiment({ ...input, firstOn: undefined }, ctx('00000000-0000-4000-8000-0000000000aa'));
    const b = buildLabExperiment({ ...input, firstOn: undefined }, ctx('00000000-0000-4000-8000-0000000000aa'));
    expect(a.firstOn).toBe(b.firstOn);
    expect(typeof a.firstOn).toBe('boolean');
  });

  it('validación: tipo, título, fechas, semanas impares o fuera de rango, campañas ajenas', () => {
    throwsLab(() => buildLabExperiment({ ...input, kind: 'otro' }, ctx()), /tipo de experimento/);
    throwsLab(() => buildLabExperiment({ ...input, title: 'a' }, ctx()), /título/);
    throwsLab(() => buildLabExperiment({ ...input, startsOn: '2026-13-01' }, ctx()), /Fecha de inicio/);
    throwsLab(() => buildLabExperiment({ ...input, startsOn: '2026-10-01' }, ctx()), /hace más de 28 días/);
    throwsLab(() => buildLabExperiment({ ...input, startsOn: '2027-06-01' }, ctx()), /más de 90 días/);
    throwsLab(() => buildLabExperiment({ ...input, weeks: 5 }, ctx()), /par/);
    throwsLab(() => buildLabExperiment({ ...input, weeks: 10 }, ctx()), /entre 4 y 8/);
    throwsLab(() => buildLabExperiment({ ...input, campaignIds: ['999'] }, ctx()), /no es de esta cuenta/);
    throwsLab(() => buildLabExperiment({ ...input, campaignIds: ['1; DROP'] }, ctx()), /no válido/);
    throwsLab(() => buildLabExperiment({ ...input, campaignIds: [] }, ctx()), /al menos una campaña/);
    throwsLab(() => buildLabExperiment({ ...input, minEffect: 2 }, ctx()), /5 % al 100 %/);
    throwsLab(() => buildLabExperiment(null as unknown as LabExperimentInput, ctx()), /no válidos/);
  });

  it('poco volumen: diseño inalcanzable y no deja empezar (T48)', () => {
    const e = buildLabExperiment({ ...input, baseline: 5 }, ctx());
    expect(e.design.reachable).toBe(false);
    expect(e.design.notes.join(' ')).toMatch(/Menos de 10 leads/);
    throwsLab(() => startLabExperiment(e, TODAY, NOW), /no puede concluir/);
    const short = buildLabExperiment({ ...input, weeks: 6 }, ctx());
    expect(short.design.reachable).toBe(false);
  });

  it('ciclo: empezar, apuntar semanas terminadas, esperar hasta tenerlas todas y evaluar', () => {
    let e = startLabExperiment(buildLabExperiment({ ...input, weeks: 4, baseline: null }, ctx()), TODAY, NOW);
    expect(e.status).toBe('en_curso');
    throwsLab(() => startLabExperiment(e, TODAY, NOW), /borrador/);
    throwsLab(() => recordAlternateWeek(e, { weekStart: '2026-12-21', leads: 30 }, '2026-12-25', NOW), /aún no ha terminado/);
    throwsLab(() => recordAlternateWeek(e, { weekStart: '2026-12-22', leads: 30 }, '2027-02-01', NOW), /no es del experimento/);
    throwsLab(() => recordAlternateWeek(e, { weekStart: '2026-12-21', leads: -1 }, '2027-02-01', NOW), /entre 0/);
    throwsLab(() => recordArms(e, { control: {}, test: {} }, TODAY, NOW), /por semanas/);
    const leads = [31, 20, 30, 21];
    const extra = [32, 22, 29, 19];
    e = buildLabExperiment({ ...input, weeks: 8, baseline: null }, ctx());
    e = startLabExperiment(e, TODAY, NOW);
    e.weeks.forEach((w, i) => {
      if (i < 7) e = recordAlternateWeek(e, { weekStart: w.weekStart, leads: [...leads, ...extra][i], organicClicks: 100, note: 'semana normal' }, '2027-03-01', NOW);
    });
    expect(evaluateLabExperiment(e, '2027-03-01').verdict).toBe('esperar');
    e = recordAlternateWeek(e, { weekStart: e.weeks[7].weekStart, leads: 19 }, '2027-03-01', NOW);
    const ev = evaluateLabExperiment(e, '2027-03-01');
    expect(ev.verdict).toBe('a_favor');
    expect(ev.control).toBe(20.5);
    expect(ev.test).toBe(30.5);
    expect(ev.text).toMatch(/la marca encendida/);
    const done = finishLabExperiment(e, '2027-03-01', NOW);
    expect(done.status).toBe('terminado');
    expect(done.evaluation!.verdict).toBe('a_favor');
    throwsLab(() => cancelLabExperiment(done, 'x', NOW), /ya está cerrado/);
  });

  it('menos de 10 leads por semana: no concluyente aunque parezca diferencia', () => {
    let e = startLabExperiment(buildLabExperiment({ ...input, weeks: 4, baseline: null }, ctx()), TODAY, NOW);
    [8, 2, 9, 1].forEach((n, i) => (e = recordAlternateWeek(e, { weekStart: e.weeks[i].weekStart, leads: n }, '2027-03-01', NOW)));
    const ev = evaluateLabExperiment(e, '2027-03-01');
    expect(ev.verdict).toBe('no_concluyente');
    expect(ev.text).toMatch(/Menos de 10 leads/);
  });

  it('cerrar con semanas sin apuntar: evalúa lo que hay o «no concluyente»', () => {
    let e = startLabExperiment(buildLabExperiment({ ...input, weeks: 4, baseline: null }, ctx()), TODAY, NOW);
    e = recordAlternateWeek(e, { weekStart: e.weeks[0].weekStart, leads: 30 }, '2027-03-01', NOW);
    const done = finishLabExperiment(e, '2027-03-01', NOW);
    expect(done.evaluation!.verdict).toBe('no_concluyente');
    expect(done.evaluation!.text).toMatch(/al menos 2 semanas/);
  });
});

describe('T42 · test de anuncios', () => {
  const input: LabExperimentInput = { kind: 'anuncios', title: 'Titular con precio', startsOn: '2026-12-21', campaignIds: ['222'], adGroupId: '555', baseline: '1', impressionsPerWeek: '20.000', variant: VARIANT };

  it('horizonte en impresiones por anuncio y semanas; sin volumen no deja empezar', () => {
    const e = buildLabExperiment(input, ctx());
    expect(e.metric).toBe('conv_por_impresion');
    expect(e.design.unitsPerArm).toBe(proportionUnitsPerArm(0.01, 0.2));
    expect(e.design.weeksNeeded).toBe(5);
    expect(e.design.reachable).toBe(true);
    expect(e.endsOn).toBe('2027-01-24');
    const slow = buildLabExperiment({ ...input, impressionsPerWeek: 1000 }, ctx());
    expect(slow.design.reachable).toBe(false);
    expect(slow.design.notes.join(' ')).toMatch(/mejor no testar que testar mal/);
    throwsLab(() => startLabExperiment(slow, TODAY, NOW), /no puede concluir/);
  });

  it('validación del anuncio: títulos, descripciones, longitudes, repetidos y URL https', () => {
    expect(validateAdVariant(VARIANT).finalUrl).toBe('https://ejemplo.es/fontaneria');
    throwsLab(() => validateAdVariant({ ...VARIANT, headlines: ['a', 'b'] }), /de 3 a 15 títulos/);
    throwsLab(() => validateAdVariant({ ...VARIANT, headlines: [...VARIANT.headlines, 'x'.repeat(31)] }), /más de 30/);
    throwsLab(() => validateAdVariant({ ...VARIANT, descriptions: ['solo una'] }), /de 2 a 4/);
    throwsLab(() => validateAdVariant({ ...VARIANT, descriptions: ['x'.repeat(91), 'ok'] }), /más de 90/);
    throwsLab(() => validateAdVariant({ ...VARIANT, headlines: ['Uno', 'uno', 'Dos'] }), /repetidos/);
    throwsLab(() => validateAdVariant({ ...VARIANT, finalUrl: 'http://ejemplo.es' }), /https/);
    throwsLab(() => validateAdVariant({ ...VARIANT, finalUrl: 'javascript:alert(1)' }), /https/);
    throwsLab(() => buildLabExperiment({ ...input, adGroupId: null }, ctx()), /grupo de anuncios/);
    throwsLab(() => buildLabExperiment({ ...input, campaignIds: ['111', '222'] }, ctx()), /una sola campaña/);
    throwsLab(() => buildLabExperiment({ ...input, baseline: 0 }, ctx()), /conversiones por impresión/);
  });

  it('no se juzga antes del horizonte aunque ya «parezca» significativo; después, sí', () => {
    let e = startLabExperiment(buildLabExperiment(input, ctx()), TODAY, NOW);
    throwsLab(() => recordArms(e, { control: { impressions: 10, clicks: 11, conversions: 0, cost: 1 }, test: { impressions: 10, clicks: 1, conversions: 0, cost: 1 } }, TODAY, NOW), /más clics que impresiones/);
    throwsLab(() => recordArms(e, { control: { impressions: -1, clicks: 0, conversions: 0, cost: 0 }, test: {} }, TODAY, NOW), /no válido/);
    throwsLab(() => recordAlternateWeek(e, { weekStart: e.startsOn, leads: 1 }, '2027-03-01', NOW), /no va por semanas/);
    e = recordArms(e, { control: { impressions: 10000, clicks: 500, conversions: 50, cost: 400 }, test: { impressions: 10000, clicks: 600, conversions: 120, cost: 420 } }, TODAY, NOW);
    const early = evaluateLabExperiment(e, TODAY);
    expect(early.verdict).toBe('esperar');
    expect(early.p).toBeNull();
    expect(early.progress).toBeGreaterThan(0.2);
    expect(early.text).toMatch(/No se juzga antes/);
    const closedEarly = finishLabExperiment(e, TODAY, NOW);
    expect(closedEarly.evaluation!.verdict).toBe('no_concluyente');
    expect(closedEarly.evaluation!.text).toMatch(/horizonte/);
    e = recordArms(e, { control: { impressions: 43000, clicks: 2000, conversions: 430, cost: 3000 }, test: { impressions: 43000, clicks: 2100, conversions: 560, cost: 3100 } }, '2027-01-25', NOW);
    const ev = evaluateLabExperiment(e, '2027-01-25');
    expect(ev.verdict).toBe('a_favor');
    expect(ev.relative!).toBeCloseTo(130 / 430, 3);
  });

  it('vista previa del cuerpo de la API: anuncio en pausa, solo validar, nunca enviable', () => {
    const e = buildLabExperiment(input, ctx());
    const p = labApiPayload(e, '1234567890')!;
    expect(p.sendable).toBe(false);
    expect(p.verify).toMatch(/v26/);
    expect(p.steps).toHaveLength(1);
    const body = p.steps[0].body as { validateOnly: boolean; operations: { create: { adGroup: string; status: string; ad: { responsiveSearchAd: { headlines: { text: string }[] } } } }[] };
    expect(body.validateOnly).toBe(true);
    expect(body.operations[0].create.status).toBe('PAUSED');
    expect(body.operations[0].create.adGroup).toBe('customers/1234567890/adGroups/555');
    expect(body.operations[0].create.ad.responsiveSearchAd.headlines).toHaveLength(3);
    expect(JSON.stringify(p)).not.toMatch(/googleads|developer|token|@/i);
    throwsLab(() => labApiPayload(e, '123-456-7890'), /Cuenta no válida/);
  });
});

describe('T50 · experimento de campaña de Google', () => {
  const input: LabExperimentInput = { kind: 'nativo', title: 'Probar CPA objetivo', startsOn: '2026-12-21', campaignIds: ['222'], nativeType: 'puja', baseline: 300, split: 50, metric: 'cpl' };

  it('duración por volumen y reparto; poco volumen o duración corta: inalcanzable', () => {
    const e = buildLabExperiment(input, ctx());
    expect(e.design.weeksNeeded).toBe(3);
    expect(e.design.reachable).toBe(true);
    expect(e.endsOn).toBe('2027-01-10');
    expect(e.split).toBe(50);
    expect(buildLabExperiment({ ...input, baseline: 50 }, ctx()).design.reachable).toBe(false);
    const short = buildLabExperiment({ ...input, durationWeeks: 2 }, ctx());
    expect(short.design.reachable).toBe(false);
    throwsLab(() => buildLabExperiment({ ...input, split: 95 }, ctx()), /entre 10 y 90/);
    throwsLab(() => buildLabExperiment({ ...input, nativeType: 'magia' }, ctx()), /no válido/);
    throwsLab(() => buildLabExperiment({ ...input, campaignIds: [] }, ctx()), /una sola campaña/);
  });

  it('espera al final y al mínimo de conversiones; después compara el CPL', () => {
    let e = startLabExperiment(buildLabExperiment(input, ctx()), TODAY, NOW);
    e = recordArms(e, { control: { impressions: 90000, clicks: 4000, conversions: 450, cost: 3000 }, test: { impressions: 90000, clicks: 4100, conversions: 540, cost: 3000 } }, '2027-01-05', NOW);
    expect(evaluateLabExperiment(e, '2027-01-05').verdict).toBe('esperar');
    const ev = evaluateLabExperiment(e, '2027-01-11');
    expect(ev.verdict).toBe('a_favor');
    expect(ev.control).toBeCloseTo(6.67, 2);
    expect(ev.test).toBeCloseTo(5.56, 2);
    expect(ev.relative!).toBeCloseTo(-1 / 6, 3);
    const few = recordArms(e, { control: { impressions: 900, clicks: 40, conversions: 5, cost: 30 }, test: { impressions: 900, clicks: 41, conversions: 15, cost: 30 } }, '2027-01-11', NOW);
    expect(evaluateLabExperiment(few, '2027-01-11').verdict).toBe('esperar');
    expect(finishLabExperiment(few, '2027-01-11', NOW).evaluation!.verdict).toBe('no_concluyente');
  });

  it('vista previa: experimento, dos brazos que suman 100 y programación; todo «validateOnly»', () => {
    const e = buildLabExperiment({ ...input, split: 30 }, ctx());
    const p = labApiPayload(e, '1234567890')!;
    expect(p.sendable).toBe(false);
    expect(p.steps.map((s) => `${s.service}.${s.method}`)).toEqual(['ExperimentService.MutateExperiments', 'ExperimentArmService.MutateExperimentArms', 'ExperimentService.ScheduleExperiment']);
    expect(p.steps.every((s) => s.body.validateOnly === true)).toBe(true);
    const arms = (p.steps[1].body as { operations: { create: { trafficSplit: number; control: boolean; campaigns?: string[] } }[] }).operations.map((o) => o.create);
    expect(arms.reduce((s, a) => s + a.trafficSplit, 0)).toBe(100);
    expect(arms.find((a) => a.control)!.campaigns).toEqual(['customers/1234567890/campaigns/222']);
    expect(labApiPayload(buildLabExperiment({ kind: 'semanas_alternas', title: 'Socios', startsOn: '2026-12-21', campaignIds: ['111'] }, ctx()), '1234567890')).toBeNull();
  });
});

describe('simulación con datos sintéticos', () => {
  it('reproducible, con potencia alta si el diseño alcanza y pocas falsas alarmas', () => {
    const alt = buildLabExperiment({ kind: 'semanas_alternas', title: 'Marca', startsOn: '2026-12-21', campaignIds: ['111'], weeks: 8, baseline: 100, minEffect: 20 }, ctx());
    const s1 = simulateLabExperiment(alt, { runs: 200 });
    const s2 = simulateLabExperiment(alt, { runs: 200 });
    expect(s1).toEqual(s2);
    expect(s1.runs).toBe(200);
    expect(s1.power!).toBeGreaterThan(0.5);
    expect(s1.falseAlarm!).toBeLessThan(0.15);
    expect(s1.example).not.toBeNull();
    expect(s1.note).toMatch(/datos inventados/);
    const ads = buildLabExperiment({ kind: 'anuncios', title: 'Anuncio', startsOn: '2026-12-21', campaignIds: ['222'], adGroupId: '5', baseline: 1, impressionsPerWeek: 20000, variant: VARIANT }, ctx());
    const sa = simulateLabExperiment(ads, { runs: 150 });
    expect(sa.power!).toBeGreaterThan(0.5);
    expect(sa.falseAlarm!).toBeLessThan(0.15);
    const nat = buildLabExperiment({ kind: 'nativo', title: 'Puja', startsOn: '2026-12-21', campaignIds: ['222'], baseline: 300 }, ctx());
    expect(simulateLabExperiment(nat, { runs: 100 }).power!).toBeGreaterThan(0.4);
  });

  it('sin línea base no simula; el número de pasadas queda acotado', () => {
    const e = buildLabExperiment({ kind: 'semanas_alternas', title: 'Marca', startsOn: '2026-12-21', campaignIds: ['111'] }, ctx());
    expect(simulateLabExperiment(e)).toMatchObject({ runs: 0, power: null });
    const big = buildLabExperiment({ kind: 'semanas_alternas', title: 'Marca', startsOn: '2026-12-21', campaignIds: ['111'], weeks: 8, baseline: 50 }, ctx());
    expect(simulateLabExperiment(big, { runs: 5 }).runs).toBe(20);
  });

  it('cancelar un borrador o uno en curso guarda el motivo limpio', () => {
    const e = buildLabExperiment({ kind: 'semanas_alternas', title: 'Marca', startsOn: '2026-12-21', campaignIds: ['111'] }, ctx());
    const c = cancelLabExperiment(e, '  el cliente\u0000 cambió   de idea ', NOW);
    expect(c.status).toBe('cancelado');
    expect(c.cancelReason).toBe('el cliente cambió de idea');
  });
});

// --- T26 ------------------------------------------------------------------------------------------------------------------

describe('T26 · rentabilidad por servicio', () => {
  const base = { nowIso: NOW, userId: 7, campaigns: new Set(['111', '222']) };

  it('valor del lead, CPL de equilibrio y objetivo; veredicto por CPL actual', () => {
    const set = buildServiceEconomics(
      {
        reservePct: 30,
        services: [
          { name: 'Reforma integral', ticket: '1.000', marginPct: 40, closePct: '25', leadsMonth: 20, spendMonth: 1000, campaignIds: ['222'] },
          { name: 'Reparación', ticket: 1000, marginPct: 40, closePct: 25, leadsMonth: 10, spendMonth: 850 },
          { name: 'Urgencias', ticket: 1000, marginPct: 40, closePct: 25, leadsMonth: 10, spendMonth: 1200 },
          { name: 'Mantenimiento', ticket: 200, marginPct: '35,5', closePct: 50 }
        ]
      },
      base
    );
    expect(set.services[0].ticket).toBe(1000);
    expect(set.services[3].marginPct).toBe(35.5);
    const a = analyzeServiceEconomics(set);
    expect(a.services.map((s) => s.verdict)).toEqual(['rentable', 'justo', 'pierde', 'sin_datos']);
    expect(a.services[0]).toMatchObject({ valuePerLead: 100, breakEvenCpl: 100, targetCpl: 70, currentCpl: 50, roi: 1 });
    expect(a.services[3].text).toMatch(/Puede pagar hasta/);
    expect(a.notes[0]).toMatch(/sin verificar/);
  });

  it('mezcla de servicios de valor muy distinto en una campaña: separar (T26); CPL objetivo prudente por campaña', () => {
    const set = buildServiceEconomics(
      {
        services: [
          { name: 'Caro', ticket: 1000, marginPct: 50, closePct: 20, campaignIds: ['111'] },
          { name: 'Barato', ticket: 100, marginPct: 50, closePct: 40, campaignIds: ['111', '222'] },
          { name: 'Parecido', ticket: 100, marginPct: 50, closePct: 35, campaignIds: ['222'] }
        ]
      },
      base
    );
    expect(set.reservePct).toBe(30);
    const a = analyzeServiceEconomics(set, { campaignNames: new Map([['111', 'Genérica']]) });
    expect(a.mix).toHaveLength(1);
    expect(a.mix[0]).toMatchObject({ campaignId: '111', ratio: 5 });
    expect(a.mix[0].text).toMatch(/«Genérica»/);
    const caps = serviceCplCaps(set);
    expect(caps.get('111')).toBe(14);
    expect(caps.get('222')).toBe(12.25);
  });

  it('validación: nombres, rangos, campañas ajenas, demasiados servicios y nombres repetidos', () => {
    throwsLab(() => buildServiceEconomics({ services: [{ name: 'x', ticket: 1, marginPct: 1, closePct: 1 }] }, base), /falta el nombre/);
    throwsLab(() => buildServiceEconomics({ services: [{ name: 'Uno', ticket: 1, marginPct: 120, closePct: 1 }] }, base), /fuera de rango/);
    throwsLab(() => buildServiceEconomics({ services: [{ name: 'Uno', ticket: 1, marginPct: 10 }] }, base), /Falta la tasa de cierre/);
    throwsLab(() => buildServiceEconomics({ services: [{ name: 'Uno', ticket: 1, marginPct: 10, closePct: 10, campaignIds: ['999'] }] }, base), /no es de esta cuenta/);
    throwsLab(() => buildServiceEconomics({ reservePct: 95, services: [] }, base), /reserva/);
    throwsLab(() => buildServiceEconomics({ services: Array.from({ length: 31 }, (_, i) => ({ name: `S${i}`, ticket: 1, marginPct: 1, closePct: 1 })) }, base), /Como mucho 30/);
    const dup = buildServiceEconomics({ services: [{ name: 'Poda', ticket: 1, marginPct: 1, closePct: 1 }, { name: 'poda', ticket: 1, marginPct: 1, closePct: 1 }] }, base);
    expect(dup.services.map((s) => s.key)).toEqual(['poda', 'poda-2']);
  });
});

describe('índice del laboratorio', () => {
  it('reexporta los contratos puros', () => {
    for (const k of ['parseAuctionCsv', 'analyzeAuctions', 'buildLabExperiment', 'evaluateLabExperiment', 'simulateLabExperiment', 'labApiPayload', 'analyzeServiceEconomics', 'serviceCplCaps', 'AdsLabError']) {
      expect(typeof (lab as unknown as Record<string, unknown>)[k], k).toBe('function');
    }
  });
});
