import { describe, expect, it } from 'vitest';
import { marginItems, meetingSheet, type MarginCampaign } from '../lib/ads/revision-rules';

const candidate: MarginCampaign = { nativeId: 'c1', name: 'Campaña de prueba', limitedByBudget: true, budgetLostShare: 0.25, cost30: 200, conv30: 10 };
const marginInput: Parameters<typeof marginItems>[0] = {
  campaigns: [candidate],
  targetCpl: 30,
  measurement: 'ok',
  capacityPerWeek: 5,
  leadsPerWeek: 2,
  currency: 'EUR'
};

describe('marginItems: cobertura', () => {
  it('bloquea si faltan días de los 30', () => {
    const r = marginItems({ ...marginInput, campaigns: null });
    expect(r.blocked).toContain('30 días');
    expect(r.items).toEqual([]);
  });

  it('bloquea si faltan días de los 7, aunque no haya capacidad definida', () => {
    for (const capacityPerWeek of [5, null]) {
      const r = marginItems({ ...marginInput, capacityPerWeek, leadsPerWeek: null });
      expect(r.blocked).toContain('7 días');
      expect(r.items).toEqual([]);
    }
  });

  it('conserva el cero leído y propone la candidata real', () => {
    const r = marginItems({ ...marginInput, leadsPerWeek: 0 });
    expect(r.blocked).toBeNull();
    expect(r.items).toHaveLength(1);
    expect(r.items[0].name).toBe('Campaña de prueba');
    expect(r.items[0].line).toContain('25 %');
  });

  it('una lista vacía o una campaña sin conversiones no es falta de datos', () => {
    expect(marginItems({ ...marginInput, campaigns: [] })).toEqual({ blocked: null, items: [] });
    expect(marginItems({ ...marginInput, campaigns: [{ ...candidate, conv30: 0 }] })).toEqual({ blocked: null, items: [] });
  });

  it('la medición rota manda sobre la falta de cobertura', () => {
    const r = marginItems({ ...marginInput, measurement: 'rota', campaigns: null, leadsPerWeek: null });
    expect(r.blocked).toContain('medición está rota');
    expect(r.items).toEqual([]);
  });

  it('mantiene el bloqueo por capacidad', () => {
    expect(marginItems({ ...marginInput, leadsPerWeek: 5 }).blocked).toContain('capacidad');
  });
});

describe('meetingSheet: diagnóstico', () => {
  const sheet = (diagnosis: string[] | null) =>
    meetingSheet({
      clientName: 'Cliente',
      accountName: 'Cuenta',
      date: '2026-01-15',
      currency: 'EUR',
      goalLine: 'sin objetivo',
      monthLine: 'mes de prueba',
      happened: ['Incidencia de prueba'],
      did: [],
      worked: [],
      askedNotDone: [],
      propose: [],
      diagnosis
    });

  it('null queda pendiente y conserva las incidencias', () => {
    const text = sheet(null);
    expect(text).toContain('Pendiente: faltan datos');
    expect(text).toContain('- Incidencia de prueba');
    expect(text).not.toContain('no señala una bajada');
  });

  it('vacío es neutral y no afirma un rango habitual', () => {
    const text = sheet([]);
    expect(text).toContain('No hay una explicación concluyente');
    expect(text).not.toContain('rango habitual');
    expect(text).not.toContain('Pendiente: faltan datos');
  });

  it('muestra las causas cuando las hay', () => {
    const text = sheet(['Causa de prueba']);
    expect(text).toContain('- Causa de prueba');
    expect(text).not.toContain('no señala una bajada');
  });
});
