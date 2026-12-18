// Rediseño Ads (E3, 2 dic 2026): el resumen del periodo en frases. Honesto: no afirma sin base y empieza por la medición.
import { describe, expect, it } from 'vitest';
import { periodBrief as rawBrief, type BriefInput } from '@/lib/ads/brief-rules';

// El dinero y los porcentajes llevan espacio fino (U+00A0, U+202F): se normaliza para comparar textos.
const periodBrief = (i: BriefInput) => rawBrief(i).map((l) => ({ ...l, text: l.text.replace(/[  ]/g, ' ') }));

const base: BriefInput = {
  currency: 'EUR',
  cur: { cost: 175, conversions: 19, cpl: 9.22, ctr: 0.05, cpc: 0.8, share: 0.35, budgetLost: 0.1, rankLost: 0.55 },
  prev: { cost: 150, conversions: 14, cpl: 10.7, ctr: 0.05, cpc: 0.8 },
  target: { value: 12, kind: 'acordado' },
  topFinding: { title: 'Lote de términos: 1 propuesta por decidir', href: '/x' },
  measurementOk: true
};

describe('Ads · resumen del periodo', () => {
  it('lo bueno, lo que falla (cuota por ranking) y la acción, con cifras', () => {
    const b = periodBrief(base);
    expect(b[0]).toMatchObject({ kind: 'bien' });
    expect(b[0].text).toMatch(/19 conversiones a 9,22 € de CPL \(\+36 %/);
    expect(b[0].text).toMatch(/por debajo de objetivo acordado \(12 €\)/);
    expect(b.find((l) => l.kind === 'mal')?.text).toMatch(/pierde el 55 % por ranking/);
    expect(b.at(-1)).toMatchObject({ kind: 'accion', href: '/x' });
  });
  it('CPL por encima del objetivo: es lo primero que falla', () => {
    const b = periodBrief({ ...base, cur: { ...base.cur, cpl: 15, conversions: 10 }, prev: { ...base.prev!, cpl: 11 }, topFinding: null });
    expect(b.find((l) => l.kind === 'mal')?.text).toMatch(/^El CPL \(15 €\) está por encima de objetivo acordado \(12 €\) y ha subido un 36 %/);
  });
  it('medición rota: lo dice primero y no presume de leads', () => {
    const b = periodBrief({ ...base, measurementOk: false });
    expect(b[0]).toMatchObject({kind:'mal',review:'medicion'});
    for (const cpl of [null, 100]) {
      const bad=periodBrief({...base,measurementOk:false,cur:{...base.cur,cpl,conversions:0}});
      expect(bad.some(l=>l.review==='conversiones'||l.review==='cpl')).toBe(false);
    }
    expect(b.some((l) => l.kind === 'bien')).toBe(false);
  });
  it('sin gasto: no inventa nada', () => {
    expect(periodBrief({ ...base, cur: { ...base.cur, cost: 0 }, topFinding: null })).toEqual([{ kind: 'nota', text: 'Sin gasto en el periodo: no hay rendimiento que resumir.' }]);
  });
  it('gasto sin conversiones y pérdida por presupuesto: diagnostica sin proponer aumentos', () => {
    const b = periodBrief({ ...base, cur: { ...base.cur, conversions: 0, cpl: null, budgetLost: 0.4, rankLost: 0.1 }, topFinding: null });
    expect(b.find((l) => l.kind === 'mal')?.text).toMatch(/gastados sin ninguna conversión/);
    expect(b.map(l=>l.review)).toEqual(['conversiones','presupuesto']);
    expect(b.some(l=>l.text.includes('subir presupuesto'))).toBe(false);
  });
  it('prioriza el ranking y mantiene el enlace del hallazgo incluso sin objetivo',()=>{
    const b=periodBrief({...base,target:null,cur:{...base.cur,budgetLost:0.23}});
    expect(b.find(l=>l.kind==='mal')?.review).toBe('ranking');
    expect(b.at(-1)?.href).toBe('/x');
  });
});

describe('Ads · resumen del periodo · correcciones del revisor', () => {
  it('sin dato no es «sin gasto»; con días incompletos no cita variaciones; cuotas con «más del 90 %»', () => {
    expect(periodBrief({ ...base, cur: { ...base.cur, cost: null }, topFinding: null })[0].text).toMatch(/Sin datos suficientes/);
    expect(periodBrief({ ...base, withheld: true })[0].text).not.toMatch(/frente al periodo anterior/);
    const b = periodBrief({ ...base, cur: { ...base.cur, share: 0.9001, rankLost: 0.25 }, topFinding: null });
    expect(b.find((l) => /Apareces en/.test(l.text))?.text).toMatch(/más del 90 %/);
    expect(periodBrief({ ...base, cur: { ...base.cur, cpl: null } })[0].text).not.toMatch(/—/);
  });
});
