// Rediseño Ads · E4 (2 dic 2026, docs/ads/REDISENO-ADS.md §9): el «¿por qué?» de conversiones y CPL, por reglas.
import { describe, expect, it } from 'vitest';
import { whyExplain, type WhyCampaign, type WhyTotals } from '@/lib/ads/why-rules';

const norm = (s: string) => s.replace(/[  ]/g, ' ');
const ctx = { currency: 'EUR', periodLabel: 'los últimos 30 días cerrados frente a los 30 anteriores' };
const T = (cost: number, impressions: number, clicks: number, conversions: number, share: number | null = null): WhyTotals => ({ cost, impressions, clicks, conversions, share });

describe('Ads · ¿por qué?', () => {
  it('la pregunta llega hecha y la cadena es búsquedas × cuota × CTR × tasa cuando hay cuota', () => {
    const v = whyExplain('conversiones', T(1000, 10000, 500, 50, 0.5), T(1000, 6000, 300, 30, 0.5), [], ctx);
    expect(v.question).toBe('¿Qué ha movido las conversiones en los últimos 30 días cerrados frente a los 30 anteriores?');
    expect(v.chain.map((l) => l.key)).toEqual(['conversiones', 'elegibles', 'cuota', 'ctr', 'cr']);
    expect(norm(v.headline)).toContain('50 → 30 (−40 %)');
  });

  it('señala la demanda cuando es lo que cae, y lo que no supera el ruido lo dice como «dentro de lo normal»', () => {
    // Misma cuota, mismo CTR, misma tasa: solo bajan las búsquedas posibles.
    const v = whyExplain('conversiones', T(1000, 20000, 1000, 100, 0.5), T(600, 12000, 600, 60, 0.5), [], ctx);
    expect(v.chain.find((l) => l.key === 'elegibles')?.significant).toBe(true);
    expect(v.chain.find((l) => l.key === 'cr')?.significant).toBe(false);
    expect(v.reading[0]).toMatch(/demanda ha bajado/);
    expect(v.reading.some((r) => r.startsWith('Dentro de lo normal'))).toBe(true);
    expect(v.reading[0]).toMatch(/explica en torno al 100 %/);
  });

  it('un cambio pequeño de cuota o de demanda es «dentro de lo normal», no una causa (revisor E4)', () => {
    const v = whyExplain('conversiones', T(1000, 20000, 1000, 100, 0.5), T(1000, 19900, 1000, 80, 0.497), [], ctx);
    expect(v.chain.find((l) => l.key === 'cuota')?.significant).toBe(false);
    expect(v.chain.find((l) => l.key === 'elegibles')?.significant).toBe(false);
    expect(v.reading.join(' ')).not.toMatch(/demanda ha/);
  });

  it('CPL con pocos clics: un CPC un 20 % más caro no se afirma (revisor E4)', () => {
    const v = whyExplain('cpl', T(80, 1000, 40, 4), T(96, 1000, 40, 4), [], ctx);
    expect(v.chain[1].significant).toBe(false);
  });

  it('sin cuota fiable usa impresiones; con pocas conversiones da el orden, no porcentajes', () => {
    const v = whyExplain('conversiones', T(500, 8000, 400, 20, null), T(500, 8000, 400, 8, null), [], ctx);
    expect(v.chain.map((l) => l.key)).toEqual(['conversiones', 'impresiones', 'ctr', 'cr']);
    expect(v.reading.join(' ')).not.toMatch(/explica en torno/);
    expect(v.caveat).toMatch(/orden de las causas, no porcentajes/);
  });

  it('CPL: CPC ÷ tasa; un CPC que sube más del 10 % se señala y se explica', () => {
    const v = whyExplain('cpl', T(1000, 10000, 1000, 100), T(1500, 10000, 1000, 100), [], ctx);
    expect(v.chain.map((l) => l.key)).toEqual(['cpl', 'cpc', 'cr']);
    expect(v.chain[1].significant).toBe(true);
    expect(v.chain[0].good).toBe(false); // CPL que sube = malo
    expect(v.reading[0]).toMatch(/Cada clic cuesta más/);
  });

  it('ratios en puntos y nunca confunde «sin dato» con 0', () => {
    const v = whyExplain('conversiones', T(100, 1000, 50, 5), T(100, 1000, 60, 6), [], ctx);
    expect(norm(v.chain.find((l) => l.key === 'ctr')!.change!)).toBe('+1 p.');
    const z = whyExplain('conversiones', T(0, 0, 0, 0), T(100, 1000, 50, 5), [], ctx);
    expect(z.caveat).toMatch(/No se puede repartir/);
  });

  it('cero conversiones ahora: reparte en clics y conversión, y pide mirar la medición; el CPL no se explica', () => {
    const v = whyExplain('conversiones', T(1000, 10000, 500, 25), T(800, 8000, 400, 0), [], ctx);
    expect(norm(v.reading[0])).toMatch(/Antes hubo 25 conversiones y ahora ninguna: se pierden unas 5 por tener menos clics y unas 20/);
    expect(v.reading[0]).toMatch(/medición/);
    expect(whyExplain('cpl', T(1000, 10000, 500, 25), T(800, 8000, 400, 0), [], ctx).caveat).toMatch(/no hay CPL/);
  });

  it('campañas: «Lo que más ayudó / Lo que más restó», con campañas nuevas y retiradas', () => {
    const camps: WhyCampaign[] = [
      { id: 'a', name: 'Marca', before: T(100, 1000, 100, 10), after: T(100, 1000, 100, 14) },
      { id: 'b', name: 'Genérica', before: T(500, 5000, 300, 30), after: T(500, 5000, 300, 18) },
      { id: 'c', name: 'Nueva', before: null, after: T(50, 500, 30, 3) },
      { id: 'd', name: 'Quieta', before: T(50, 500, 30, 3), after: T(50, 500, 30, 3) }
    ];
    const v = whyExplain('conversiones', T(650, 6500, 430, 43), T(650, 6500, 430, 35), camps, ctx);
    expect(v.helped.map((m) => m.name)).toEqual(['Marca', 'Nueva']);
    expect(v.hurt.map((m) => m.name)).toEqual(['Genérica']);
    // CPL: gastar más sin más conversiones resta.
    const c = whyExplain('cpl', T(600, 6000, 400, 40), T(800, 6000, 400, 40), [{ id: 'x', name: 'Cara', before: T(300, 3000, 200, 20), after: T(500, 3000, 200, 20) }], ctx);
    expect(c.hurt.map((m) => m.name)).toEqual(['Cara']);
  });
});

// --- Bloque 3 (3 dic): la misma regla de «qué sumó y qué restó» para dispositivo, red y palabras ---
import { whyMovers } from '@/lib/ads/why-rules';
import { segmentLabel } from '@/lib/ads/why-dims';
describe('Ads · bloque 3: whyMovers y etiquetas de segmento', () => {
  const t = (cost: number, conversions: number) => ({ cost, impressions: 1000, clicks: 100, conversions, share: null });
  it('conversiones: los que más suben y más bajan, 3 de cada lado', () => {
    const m = whyMovers('conversiones', [{ id: 'm', name: 'Móvil', before: t(100, 10), after: t(100, 4) }, { id: 'd', name: 'Ordenador', before: t(50, 2), after: t(50, 5) }], { cplBefore: 12.5, currency: 'EUR' });
    expect(m.helped.map((x) => x.id)).toEqual(['d']);
    expect(m.hurt.map((x) => x.id)).toEqual(['m']);
  });
  it('CPL: gastar más sin convertir más resta', () => {
    const m = whyMovers('cpl', [{ id: 'k', name: 'fisio barato', before: t(10, 1), after: t(80, 1) }], { cplBefore: 20, currency: 'EUR' });
    expect(m.hurt[0]?.id).toBe('k');
  });
  it('dispositivo y red en claro', () => {
    expect(segmentLabel('MOBILE', 'SEARCH_PARTNERS')).toBe('Móvil · Socios de búsqueda');
  });
});
