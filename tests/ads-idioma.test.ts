// Módulo Google Ads · lote 5C «Un solo idioma» (U10, U18, U19, U25, U26 y lo que la revisión de la tanda 4 manda a 5C).
// Funciones puras: el formato común (lib/ads/format.ts), el glosario único (lib/ads/glossary.ts), las etiquetas
// centralizadas sin códigos del catálogo, «Visto» en «Para que lo sepas», la cabecera para quien no aprueba tareas y
// los filtros de Cartera en la URL. Sin base de datos.
import { describe, expect, it } from 'vitest';
import { day, dayRange, hours, money, month, NONE, num, pct, seconds, trend, when } from '@/lib/ads/format';
import {
  CATALOG_CODE,
  changeLabel,
  FYI_SEEN_BUTTON,
  FYI_SEEN_HINT,
  GLOSSARY,
  HEALTH_LABEL,
  LIGHT_LABEL,
  MEASUREMENT_LABEL,
  NO_DATA,
  ownSourcesDownText,
  RESPONSE_BUTTON,
  RESPONSE_HISTORY,
  responseLabel,
  RISK_LABEL,
  riskLabel,
  SHADOW,
  UNCHECKED,
  withoutCodes,
  WORD
} from '@/lib/ads/glossary';
import { carteraFromQuery, carteraToQuery, DEFAULT_SORT, EMPTY_FILTER, primaryResponses, RESPONSE_OPTIONS, TODAY_BAND_LABEL, todayHeadline, type TodayBand } from '@/lib/ads/hoy-cartera';
import { AUDIT_DATA_LABEL, AUDIT_RESPONSE_LABEL, AUDIT_STATUS_LABEL, CONTROL_INFO, FICHA_FACT_LABEL, TANDA_LABEL } from '@/lib/ads/audit-labels';
import { DECISION_LABEL, INFO_GROUPS, MATCH_LABEL, MOTIVE_INFO } from '@/lib/ads/term-labels';
import { LIGHT_LABEL as PLAN_LIGHT_LABEL, PLAN_RESPONSE_LABEL, PLAN_SECTIONS, VERDICT_LABEL } from '@/lib/ads/plan-labels';
import { GOLDEN_CASE_LABEL, GOLDEN_CATALOG } from '@/lib/ads/golden-labels';
import { auditReportText } from '@/lib/ads/audit-rules';

const sp = (s: string) => s.replace(/ | /g, ' ');

describe('5C · formato común (lib/ads/format.ts)', () => {
  it('dinero en español, con punto de millar también en 4 cifras, coma decimal y moneda', () => {
    expect(sp(money(1500, 'EUR'))).toBe('1.500 €');
    expect(sp(money(23.5, 'EUR'))).toBe('23,50 €');
    expect(sp(money(0, 'EUR'))).toBe('0 €');
    expect(sp(money(12345.678, null))).toBe('12.346 €');
    expect(sp(money(9.99, 'eur'))).toBe('9,99 €');
    expect(sp(money(80, 'EUR', { decimals: 0 }))).toBe('80 €');
  });
  it('sin dato es «—», nunca un 0', () => {
    expect(money(null, 'EUR')).toBe(NONE);
    expect(money(undefined, 'EUR')).toBe(NONE);
    expect(money(Number.NaN, 'EUR')).toBe(NONE);
    expect(num(null)).toBe(NONE);
    expect(pct(undefined)).toBe(NONE);
    expect(day(null)).toBe(NONE);
    expect(when(null)).toBe(NONE);
    expect(NONE).toBe('—');
  });
  it('números y porcentajes con coma decimal', () => {
    expect(num(1234.56)).toBe('1.234,6');
    expect(num(0.5)).toBe('0,5');
    expect(num(2.346, 2)).toBe('2,35');
    expect(sp(pct(0.34))).toBe('34 %');
    expect(sp(pct(0.0756, 1))).toBe('7,6 %');
    expect(hours(90)).toBe('1,5 h');
    expect(seconds(45)).toBe('45 s');
    expect(seconds(125)).toBe('2 min 5 s');
  });
  it('días sin AAAA-MM-DD: un día suelto no se mueve con la zona horaria', () => {
    expect(day('2026-11-28')).toMatch(/^28 nov\.?$/);
    expect(day('2026-12-01', { year: true })).toMatch(/^1 dic\.? 2026$/);
    expect(day('2026-11-28T23:30:00Z')).toMatch(/^29 nov\.?$/); // 00:30 en Madrid
    expect(day('no es fecha')).toBe(NONE);
    expect(dayRange('2026-08-01', '2026-08-31')).toMatch(/^1 ago\.? → 31 ago\.?$/);
    expect(month('2026-12-01')).toBe('diciembre de 2026');
  });
  it('momentos: hoy, ayer o el día, en hora de Madrid', () => {
    const now = new Date('2026-11-29T10:00:00Z');
    expect(when('2026-11-29T05:30:00Z', now)).toBe('hoy 06:30');
    expect(when('2026-11-28T05:30:00Z', now)).toBe('ayer 06:30');
    expect(when('2026-11-20T05:30:00Z', now)).toMatch(/^20 nov\.? 06:30$/);
  });
  it('F4: tendencia en cifras, sin inventar lo que no hay', () => {
    expect(trend(5, 3)).toEqual({ dir: 'up', delta: 2, text: '+2 frente a los 7 días anteriores (3)' });
    expect(trend(2, 5).text).toBe('−3 frente a los 7 días anteriores (5)');
    expect(trend(4, 4).dir).toBe('same');
    expect(trend(4, null)).toEqual({ dir: 'none', delta: null, text: 'sin datos de los 7 días anteriores' });
    expect(trend(1.5, 0.5).text).toBe('+1 frente a los 7 días anteriores (0,5)');
  });
});

describe('5C · glosario único (lib/ads/glossary.ts)', () => {
  it('una palabra para cada cosa', () => {
    expect(WORD.finding).toBe('hallazgo');
    expect(WORD.notice).toBe('aviso');
    expect(WORD.clientMessage).toBe('mensaje al cliente');
    expect(WORD.task).toBe('tarea');
    const terms = GLOSSARY.map((g) => g.term);
    for (const t of ['Hallazgo', 'Aviso', 'Mensaje al cliente', 'Tarea', 'Tarea propuesta', 'Sin datos', 'Sin comprobar', 'Cupo diario']) expect(terms).toContain(t);
    // «aviso» solo para lo interno: su definición dice que nunca le llega al cliente.
    expect(GLOSSARY.find((g) => g.term === 'Aviso')!.meaning).toMatch(/interno/);
    expect(GLOSSARY.find((g) => g.term === 'Mensaje al cliente')!.meaning).toMatch(/aprueba una persona/);
  });
  it('dos carencias y solo dos: «sin datos» y «sin comprobar»', () => {
    expect(NO_DATA).toBe('sin datos');
    expect(UNCHECKED).toBe('sin comprobar');
    const gaps = new Set(Object.entries(MEASUREMENT_LABEL).filter(([k]) => k !== 'sana' && k !== 'rota').map(([, v]) => v.label));
    expect([...gaps].sort()).toEqual(['sin comprobar', 'sin datos']);
    expect(HEALTH_LABEL.caida).toBe('caída');
    expect(HEALTH_LABEL.sin_datos).toBe(NO_DATA);
    expect(LIGHT_LABEL.gris).toBe(NO_DATA);
    expect(LIGHT_LABEL.ambar).toBe('ámbar');
    expect(PLAN_LIGHT_LABEL).toBe(LIGHT_LABEL);
    for (const v of Object.values(MEASUREMENT_LABEL)) expect(v.why.length).toBeGreaterThan(10);
  });
  it('respuestas: el historial dice lo mismo que el botón («Crear tarea», «Falsa alarma»)', () => {
    expect(responseLabel('encargar')).toBe('Crear tarea');
    expect(responseLabel('no_es_problema')).toBe('Falsa alarma');
    expect(responseLabel('hecho')).toBe('Ya está arreglado');
    expect(responseLabel('esperando_cliente')).toBe('Esperando al cliente');
    expect(responseLabel('clave_rara')).toBe('clave rara');
    expect(responseLabel(null)).toBe('');
    for (const o of RESPONSE_OPTIONS) expect(o.label).toBe(RESPONSE_BUTTON[o.key]);
    expect(Object.values(RESPONSE_HISTORY).some((l) => /Encargar|…/.test(l))).toBe(false);
  });
  it('riesgo en palabras, sin R0-R3', () => {
    expect(riskLabel('R2')).toBe('riesgo medio');
    expect(riskLabel('R3')).toBe('riesgo alto');
    expect(riskLabel(null)).toBe('riesgo sin clasificar');
    expect(Object.keys(RISK_LABEL)).toEqual(['R0', 'R1', 'R2', 'R3']);
  });
  it('historial de cambios sin claves en crudo', () => {
    expect(changeLabel('CAMPAIGN_BUDGET', 'UPDATE')).toBe('Cambio en presupuesto');
    expect(changeLabel('AD_GROUP_AD', 'create')).toBe('Alta de anuncio');
    expect(changeLabel('SOMETHING_NEW', null)).toBe('Cambio en otro elemento');
    expect(changeLabel('CAMPAIGN', 'WEIRD_OP')).toBe('Cambio en campaña');
    expect(changeLabel(null, null)).toBe('Cambio en otro elemento');
  });
  it('T6: cuentas sin vigilar, no «fuentes propias»', () => {
    expect(ownSourcesDownText(1)).toBe('1 cuenta sin vigilar porque falló nuestra descarga de datos.');
    expect(ownSourcesDownText(3)).toMatch(/^3 cuentas sin vigilar/);
    expect(ownSourcesDownText(2)).not.toMatch(/fuente/);
  });
  it('las dos «sombras» de Hoy tienen nombres distintos', () => {
    expect(SHADOW.notices).not.toBe(SHADOW.diagnosisTesting);
    expect(SHADOW.diagnosisTesting).toBe('Diagnóstico de caídas: en pruebas');
    expect(SHADOW.diagnosisTesting).not.toMatch(/sombra/);
  });
  it('quita códigos heredados de un texto', () => {
    expect(withoutCodes('Duración (MED-08), 30 días')).toBe('Duración, 30 días');
    expect(withoutCodes('Estadística (5.3): activa')).toBe('Estadística: activa');
    expect(withoutCodes('Conversiones · EST-01')).toBe('Conversiones');
    expect(withoutCodes('Sin códigos')).toBe('Sin códigos');
  });
});

describe('5C · ningún código del catálogo en las etiquetas centralizadas', () => {
  it('la expresión reconoce los códigos (control positivo)', () => {
    for (const s of ['EST-01', 'MED-08', 'LEAD-01', 'R2', 'P10-P90', 'regla (5.3)', 'ESC-03']) expect(CATALOG_CODE.test(s)).toBe(true);
    for (const s of ['1.500 €', 'Bloque 3', 'Nivel A', '7 días', 'GoHighLevel', 'Performance Max']) expect(CATALOG_CODE.test(s)).toBe(false);
  });
  it('ninguna etiqueta ni explicación que lee la gestora lleva un código', () => {
    const texts: [string, string][] = [];
    const add = (where: string, xs: unknown[]) => xs.forEach((x, i) => typeof x === 'string' && texts.push([`${where}#${i}`, x]));
    add('RESPONSE_OPTIONS', RESPONSE_OPTIONS.flatMap((o) => [o.label, o.hint]));
    add('TODAY_BAND_LABEL', Object.values(TODAY_BAND_LABEL));
    add('GLOSSARY', GLOSSARY.flatMap((g) => [g.term, g.meaning]));
    add('MEASUREMENT_LABEL', Object.values(MEASUREMENT_LABEL).flatMap((m) => [m.label, m.why]));
    add('HEALTH/LIGHT/RISK', [...Object.values(HEALTH_LABEL), ...Object.values(LIGHT_LABEL), ...Object.values(RISK_LABEL)]);
    add('SHADOW', Object.values(SHADOW));
    add('FYI', [FYI_SEEN_BUTTON, FYI_SEEN_HINT]);
    add('MOTIVE_INFO', Object.values(MOTIVE_INFO).flatMap((m) => [m.label, m.hint]));
    add('term-labels', [...Object.values(INFO_GROUPS), ...Object.values(DECISION_LABEL), ...Object.values(MATCH_LABEL)]);
    add('TANDA_LABEL', Object.values(TANDA_LABEL));
    add('CONTROL_INFO.label', Object.values(CONTROL_INFO).map((c) => c.label));
    add('audit-labels', [...Object.values(AUDIT_RESPONSE_LABEL), ...Object.values(AUDIT_STATUS_LABEL), ...Object.values(AUDIT_DATA_LABEL), ...Object.values(FICHA_FACT_LABEL)]);
    add('plan-labels', [...Object.values(PLAN_RESPONSE_LABEL), ...PLAN_SECTIONS.flatMap((s) => [s.label, s.description]), ...Object.values(VERDICT_LABEL)]);
    add('golden-labels', [...Object.values(GOLDEN_CASE_LABEL), ...GOLDEN_CATALOG.map((c) => c.label)]);
    const bad = texts.filter(([, t]) => CATALOG_CODE.test(t));
    expect(bad).toEqual([]);
    expect(texts.length).toBeGreaterThan(100);
  });
  it('la auditoría dice «Bloque», no «Tanda»; el código de cada punto sigue en los datos (para «Detalles técnicos»)', () => {
    expect(Object.values(TANDA_LABEL).some((t) => /Tanda/.test(t))).toBe(false);
    expect(TANDA_LABEL[0]).toMatch(/^Bloque 1 · /);
    expect(CONTROL_INFO.conversiones.capability).toBe('EST-01');
    const txt = auditReportText({ accountName: 'Cuenta', date: '2026-11-29', currency: 'EUR', items: [{ control: 'zona_real', status: 'mal', needsConfirmation: false, title: 'Zona', lines: [], todo: [], exposure: 50, response: 'no_aplica' }] });
    expect(txt).toContain('respuesta: No aplica a esta cuenta');
    expect(txt).not.toMatch(/no_aplica|Tanda/);
  });
});

describe('5C · tarjeta, cabecera de Hoy y Cartera', () => {
  it('T2: «Para que lo sepas» lleva un solo botón, «Visto», con la clave que ya existe', () => {
    expect(primaryResponses(true)).toEqual(['ya_lo_sabia']);
    expect(primaryResponses(false)).toEqual(['hecho', 'lo_hago_yo', 'esperando_cliente']);
    expect(FYI_SEEN_BUTTON).toBe('Visto');
    expect(FYI_SEEN_HINT).toMatch(/7 días/);
  });
  it('T3 y T4: «Ya lo sabía» dice que no hace falta nada; «No es un problema» pasa a «Falsa alarma»', () => {
    const o = (k: string) => RESPONSE_OPTIONS.find((x) => x.key === k)!;
    expect(o('ya_lo_sabia').hint).toBe('No hace falta hacer nada ahora. Se guarda y no vuelve a salir en 7 días.');
    expect(o('no_es_problema').label).toBe('Falsa alarma');
    expect(o('no_es_problema').hint).toMatch(/90 días/);
  });
  it('quien no puede aprobar ve «tareas esperando aprobación» y no le cuentan como pendiente', () => {
    const zero: Record<TodayBand, number> = { urgente: 0, vencido: 0, por_decidir: 0, tareas: 2, lotes: 0, esperando: 0, seguimiento: 0 };
    const cov = { checked: 3, total: 3, evaluated: true };
    const approver = todayHeadline(zero, cov);
    expect(approver.tone).toBe('warning');
    expect(approver.bands[0].label).toBe('2 tareas por aprobar');
    const reader = todayHeadline(zero, { ...cov, canApprove: false });
    expect(reader.tone).toBe('success');
    expect(reader.bands[0].label).toBe('2 tareas esperando aprobación');
    // Con algo suyo pendiente, sigue en ámbar.
    expect(todayHeadline({ ...zero, por_decidir: 1 }, { ...cov, canApprove: false }).tone).toBe('warning');
  });
  it('F2: filtros y orden de Cartera en la URL, ida y vuelta', () => {
    const f = { ...EMPTY_FILTER, q: 'clínica', urgent: true, unchecked: true, levels: ['A', 'B'] };
    const s = { key: 'cpl' as const, dir: 1 as const };
    const q = carteraToQuery(f, s);
    expect(q).toBe('q=cl%C3%ADnica&f=urgentes%2Csin_comprobar&n=A%2CB&o=cpl&d=asc');
    const back = carteraFromQuery(new URLSearchParams(q));
    expect(back).toEqual({ filter: f, sort: s });
  });
  it('F2: sin parámetros, lo de siempre; lo que no se entiende se ignora', () => {
    expect(carteraToQuery(EMPTY_FILTER, DEFAULT_SORT)).toBe('');
    expect(carteraFromQuery(new URLSearchParams(''))).toEqual({ filter: EMPTY_FILTER, sort: DEFAULT_SORT });
    const odd = carteraFromQuery(new URLSearchParams('o=drop_table&f=nada,urgentes&n=A,<script>'));
    expect(odd.sort).toEqual(DEFAULT_SORT);
    expect(odd.filter.urgent).toBe(true);
    expect(odd.filter.levels).toEqual(['A']);
    // Una columna de texto sin dirección se ordena de la A a la Z.
    expect(carteraFromQuery(new URLSearchParams('o=name')).sort).toEqual({ key: 'name', dir: 1 });
  });
});
