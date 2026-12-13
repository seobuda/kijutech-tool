// Director de cuenta (M3): reglas puras (trimestres, limpieza, comprobaciones, vigencia y horas con directriz).
import { describe, expect, it } from 'vitest';
import { checkDirection, cleanDirection, hoursWithDirective, nextQuarter, pickCurrent, quarterOf, roundsOf, targetQuarter, toDirectives, withRestrictions } from '@/lib/estrategia/director-rules';

const raw = {
  resumen: 'Va bien en orgánico, flojo en llamadas.',
  diagnostico: ['Clics +12 % frente al trimestre anterior'],
  tesis: 'Ganar la zona norte con la ficha y dos landings',
  objetivos: [{ objetivo_id: 'O1', titulo: 'Llamadas', kpi: 'llamadas', meta: 120, fecha: '2027-03-31', evidencia: '98 llamadas en Q4' }],
  lineas: [{ servicio: 'seo', objetivo: 'Zona norte', horasMes: 10, acciones: ['Landing Badalona'] }, { servicio: 'ads', objetivo: 'Llamadas', horasMes: 4, acciones: [] }, { servicio: 'tiktok', objetivo: 'x', horasMes: 99 }],
  limites: { horasMesTotal: 14, adsPresupuestoMin: 600, adsPresupuestoMax: 900, noHacer: ['No tocar la home'] },
  hipotesis: ['Dos landings suben las llamadas un 20 % en 60 días'],
  riesgos: ['Temporada baja'],
  alternativaDescartada: { que: 'Blog', porque: 'Sin demanda en la zona' }
};
const ctx = { hoursContract: 15, seoProjectHours: 12, ads: { budgetMin: 500, budgetUsual: 700, budgetMax: 1000, cplMax: 30, currency: 'EUR', agreed: true, spend30d: 650 }, objectives: [{ code: 'O1', low: 108, high: 130, lowerBetter: false }] };

describe('trimestres', () => {
  it('calcula el trimestre, el siguiente y cuándo preparar el siguiente (21 días antes)', () => {
    expect(quarterOf(new Date('2026-12-14T10:00:00Z'))).toBe('2026-Q4');
    expect(nextQuarter('2026-Q4')).toBe('2027-Q1');
    expect(targetQuarter(new Date('2026-12-14T00:00:00Z'))).toBe('2027-Q1');
    expect(targetQuarter(new Date('2026-11-20T00:00:00Z'))).toBe('2026-Q4');
  });
});

describe('limpieza y comprobaciones', () => {
  it('quita servicios inventados y acota textos', () => {
    const c = cleanDirection(raw);
    expect(c.lineas.map((l) => l.servicio)).toEqual(['seo', 'ads']);
    expect(cleanDirection(null).lineas).toEqual([]);
  });
  it('las restricciones del cliente entran literales y sin duplicar', () => {
    const c = withRestrictions(cleanDirection(raw), ['No hacer descuentos', 'no tocar la home']);
    expect(c.limites.noHacer).toEqual(['No hacer descuentos', 'No tocar la home']);
  });
  it('todo en regla', () => {
    expect(checkDirection(cleanDirection(raw), ctx).filter((x) => !x.ok)).toEqual([]);
  });
  it('se pasa de horas, de horas SEO, de presupuesto acordado y de meta', () => {
    const bad = cleanDirection({ ...raw, lineas: [{ servicio: 'seo', objetivo: 'x', horasMes: 16 }], limites: { ...raw.limites, adsPresupuestoMax: 1500 }, objetivos: [{ ...raw.objetivos[0], meta: 300 }] });
    const keys = checkDirection(bad, ctx).filter((x) => !x.ok).map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(['horas', 'horas_seo', 'ads', 'meta']));
  });
  it('sin acuerdo de Ads no puede fijar presupuesto; objetivo inexistente; sin hipótesis ni alternativa', () => {
    const c = cleanDirection({ ...raw, hipotesis: [], alternativaDescartada: null, objetivos: [{ objetivo_id: 'O9', titulo: 'x' }] });
    const fails = checkDirection(c, { ...ctx, ads: { ...ctx.ads, agreed: false } }).filter((x) => !x.ok).map((x) => x.key);
    expect(fails).toEqual(expect.arrayContaining(['ads', 'meta', 'hipotesis', 'alternativa']));
  });
});

describe('vigencia, directrices y rondas', () => {
  const rows = [
    { quarter: '2026-Q4', status: 'aprobada', version: 1, id: 'a' },
    { quarter: '2027-Q1', status: 'aprobada', version: 1, id: 'b' },
    { quarter: '2026-Q4', status: 'cambios', version: 2, id: 'c' }
  ];
  it('la del trimestre siguiente no sustituye a la actual antes de tiempo', () => {
    expect(pickCurrent(rows, new Date('2026-12-20T00:00:00Z'))?.id).toBe('a');
    expect(pickCurrent(rows, new Date('2027-01-02T00:00:00Z'))?.id).toBe('b');
    expect(pickCurrent([], new Date())).toBeNull();
  });
  it('horas para un servicio: el mínimo entre el proyecto y la directriz', () => {
    const d = toDirectives({ id: 'a', quarter: '2026-Q4', decidedAt: null, content: raw });
    expect(hoursWithDirective(12, d, 'seo')).toBe(10);
    expect(hoursWithDirective(8, d, 'seo')).toBe(8);
    expect(hoursWithDirective(12, d, 'web')).toBe(12);
    expect(hoursWithDirective(12, null, 'seo')).toBe(12);
  });
  it('rondas: rechazos y peticiones de cambio del trimestre', () => {
    expect(roundsOf(rows, '2026-Q4')).toBe(1);
  });
});

describe('directrices en el núcleo (Jefe SEO y plan de Ads)', async () => {
  const { directiveHours, directivesText } = await import('@/lib/core/capabilities');
  const d = toDirectives({ id: 'a', quarter: '2026-Q4', decidedAt: null, content: { ...raw, limites: { ...raw.limites, noHacer: ['No tocar <<<la home>>>'] } } });
  it('horas SEO = mínimo entre proyecto y directriz; sin línea del servicio, las del proyecto', () => {
    expect(directiveHours(12, d, 'seo')).toBe(10);
    expect(directiveHours(null, d, 'seo')).toBe(10);
    expect(directiveHours(12, d, 'web')).toBe(12);
  });
  it('el texto para el plan: horas como límite y el texto libre marcado como dato (sin marcas inyectadas)', () => {
    const t = directivesText(d, 'seo');
    expect(t).toMatch(/LÍMITE/);
    expect(t).toMatch(/10 h\/mes como máximo/);
    expect(t).toMatch(/<<<DATO NO FIABLE No tocar la home FIN>>>/);
    expect(t.match(/<<<|>>>/g)!.length % 2).toBe(0);
    expect(directivesText(null, 'seo')).toMatch(/ninguna vigente/);
  });
});

describe('arreglos de la revisión del Director', async () => {
  const { directiveHours } = await import('@/lib/core/capabilities');
  const { futureDate, pickCurrent, checkDirection, cleanDirection } = await import('@/lib/estrategia/director-rules');
  it('una línea SEO de 0 h no quita el tope y falla la comprobación', () => {
    const d0 = toDirectives({ id: 'a', quarter: '2026-Q4', decidedAt: null, content: { ...raw, lineas: [{ servicio: 'seo', objetivo: 'x', horasMes: 0 }] } });
    expect(directiveHours(12, d0, 'seo')).toBe(12);
    const c = cleanDirection({ ...raw, lineas: [{ servicio: 'seo', objetivo: 'x' }] });
    expect(checkDirection(c, { hoursContract: 20, seoProjectHours: 12, ads: null, objectives: [] }).some((x) => x.key === 'horas_linea' && !x.ok)).toBe(true);
  });
  it('fechas: reales y futuras', () => {
    expect(futureDate('2027-02-30', '2026-12-14')).toBe(false);
    expect(futureDate('2026-12-14', '2026-12-14')).toBe(false);
    expect(futureDate('2027-03-31', '2026-12-14')).toBe(true);
  });
  it('la primera estrategia aprobada para el trimestre siguiente rige ya si no hay otra', () => {
    const now = new Date('2026-12-14T12:00:00Z');
    expect(pickCurrent([{ quarter: '2027-Q1', status: 'aprobada', version: 1 }], now)?.quarter).toBe('2027-Q1');
    expect(pickCurrent([{ quarter: '2027-Q1', status: 'aprobada', version: 1 }, { quarter: '2026-Q4', status: 'aprobada', version: 2 }], now)?.quarter).toBe('2026-Q4');
  });
});
