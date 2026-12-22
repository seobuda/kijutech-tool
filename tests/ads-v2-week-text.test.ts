import { describe, expect, it } from 'vitest';
import { weekSummaryRows } from '@/lib/ads/hoy-cartera';
import { weeklyAccountText, weeklyLines, type WeekAccount } from '@/lib/ads/revision-rules';

const statsPeriod = { from: '2026-12-14', to: '2026-12-18', prevFrom: '2026-12-07', prevTo: '2026-12-11' };

function account(over: Partial<WeekAccount> = {}): WeekAccount {
  return {
    name: 'Cuenta de prueba',
    currency: 'EUR',
    cost: 800,
    conversions: 4,
    prevConversions: 8,
    changes: { agencia: 0, cliente: 0, google: 0 },
    openFindings: 0,
    urgent: 0,
    overduePendings: 0,
    churn: 'verde',
    ...over,
  };
}

describe('texto semanal con fechas maduras', () => {
  it('rotula las cifras con su rango y la comparación con el suyo', () => {
    const text = weeklyAccountText(account({ statsPeriod }));
    expect(text).toContain('4 leads del 14 al 18 dic · ');
    expect(text).toContain('(4 frente a 8 del 7 al 11 dic)');
    expect(text).not.toContain('prov');
  });

  it('sin rango conserva el texto anterior: solo cambian los rótulos', () => {
    const legacy = weeklyAccountText(account());
    const dated = weeklyAccountText(account({ statsPeriod }));
    expect(legacy).toContain('4 leads · ');
    expect(legacy).toContain('(4 frente a 8)');
    expect(dated?.replace(' del 14 al 18 dic', '').replace(' del 7 al 11 dic', '')).toBe(legacy);
  });

  it('rotula semanas parciales, cambios de mes o de año y un solo día', () => {
    const partial = weeklyAccountText(account({ statsPeriod: { from: '2026-11-30', to: '2026-12-02', prevFrom: '2026-11-23', prevTo: '2026-11-25' } }));
    expect(partial).toContain('4 leads del 30 nov al 2 dic · ');
    expect(partial).toContain('frente a 8 del 23 al 25 nov)');

    const newYear = weeklyAccountText(account({ statsPeriod: { from: '2026-12-28', to: '2027-01-01', prevFrom: '2026-12-21', prevTo: '2026-12-25' } }));
    expect(newYear).toContain('4 leads del 28 dic al 1 ene · ');

    const oneDay = weeklyAccountText(account({ statsPeriod: { from: '2026-12-14', to: '2026-12-14', prevFrom: '2026-12-07', prevTo: '2026-12-07' } }));
    expect(oneDay).toContain('4 leads el 14 dic · ');
    expect(oneDay).toContain('frente a 8 el 7 dic)');
  });

  it('no atribuye el rango maduro a incidencias, cambios ni peticiones', () => {
    const over: Partial<WeekAccount> = {
      conversions: 8,
      urgent: 1,
      churn: 'rojo',
      overduePendings: 1,
      changes: { agencia: 0, cliente: 2, google: 3 },
    };
    const incidents = (text: string | null) => text?.split(' · ').slice(1);
    const dated = incidents(weeklyAccountText(account({ ...over, statsPeriod })));
    expect(dated).toEqual(incidents(weeklyAccountText(account(over))));
    expect(dated).toEqual(['1 urgente(s)', 'riesgo de baja', 'cambios ajenos: 2 del cliente, 3 de Google', '1 petición(es) al cliente vencida(s)']);
  });

  it('weeklyLines usa la misma frase que weeklyAccountText', () => {
    const a = account({ statsPeriod });
    expect(weeklyLines([a])).toEqual({ lines: [`${a.name}: ${weeklyAccountText(a)}`], quiet: 0 });
  });

  it('weekSummaryRows muestra la misma frase que weeklyLines', () => {
    const a = { ...account({ statsPeriod }), accountId: 'prueba' };
    expect(weekSummaryRows([a]).rows[0].text).toBe(weeklyAccountText(a));
    expect(weeklyLines([a]).lines[0]).toBe(`${a.name}: ${weekSummaryRows([a]).rows[0].text}`);
  });

  it('tener rango no convierte en novedad una cuenta tranquila', () => {
    const quiet = account({ conversions: 8, statsPeriod });
    expect(weeklyAccountText(quiet)).toBeNull();
    expect(weeklyLines([quiet, account({ statsPeriod })]).quiet).toBe(1);
  });

  it('sin cifras actuales muestra Datos pendientes con sus fechas y no compara', () => {
    const missing = account({ cost: null, conversions: null, statsPeriod });
    expect(weeklyAccountText(missing)).toBe('Datos pendientes del 14 al 18 dic');
    expect(weeklyAccountText(account({ cost: null, conversions: null }))).toBe('Datos pendientes');
  });

  it('si solo falta una cifra actual, dice cuál y conserva la conocida', () => {
    const noLeads = weeklyAccountText(account({ conversions: null, statsPeriod }));
    expect(noLeads).toContain('Datos pendientes de leads del 14 al 18 dic (gasto: ');
    expect(noLeads).toContain('800');
    expect(noLeads).not.toContain('frente a');

    const noCost = weeklyAccountText(account({ cost: null, statsPeriod }));
    expect(noCost).toContain('Datos pendientes de gasto del 14 al 18 dic (4 leads)');
    expect(noCost).toContain('(4 frente a 8 del 7 al 11 dic)');
  });

  it('sin cifra previa muestra Comparación pendiente y conserva la actual', () => {
    const text = weeklyAccountText(account({ prevConversions: null, statsPeriod }));
    expect(text).toContain('4 leads del 14 al 18 dic · Comparación pendiente: faltan los leads del 7 al 11 dic');
    expect(text).not.toContain('Datos pendientes');
    expect(text).not.toContain('frente a');
    expect(weeklyAccountText(account({ prevConversions: null }))?.endsWith(' · Comparación pendiente')).toBe(true);
  });

  it('sin ninguna cifra avisa de los datos y de la comparación', () => {
    const text = weeklyAccountText(account({ cost: null, conversions: null, prevConversions: null, statsPeriod }));
    expect(text).toBe('Datos pendientes del 14 al 18 dic · Comparación pendiente: faltan los leads del 7 al 11 dic');
  });

  it('un cero completo es un dato real, no un dato pendiente', () => {
    const zero = account({ cost: 0, conversions: 0, prevConversions: 0, statsPeriod });
    expect(weeklyAccountText(zero)).toBeNull();
    expect(weeklyLines([zero])).toEqual({ lines: [], quiet: 1 });

    const zeroWithIncident = weeklyAccountText({ ...zero, urgent: 1 });
    expect(zeroWithIncident).toContain('0 leads del 14 al 18 dic · 1 urgente(s)');
    expect(zeroWithIncident).not.toContain('pendiente');

    const drop = weeklyAccountText(account({ cost: 0, conversions: 0, prevConversions: 8, statsPeriod }));
    expect(drop).toContain('(0 frente a 8 del 7 al 11 dic)');
    expect(drop).not.toContain('pendiente');
  });

  it('ninguna cuenta con datos pendientes cuenta como tranquila', () => {
    const pending = [
      account({ cost: null, conversions: 8, statsPeriod }),
      account({ conversions: null, statsPeriod }),
      account({ conversions: 8, prevConversions: null, statsPeriod }),
      account({ cost: null, conversions: null, prevConversions: null }),
    ];
    const { lines, quiet } = weeklyLines(pending);
    expect(quiet).toBe(0);
    expect(lines).toHaveLength(pending.length);
    for (const line of lines) expect(line).toMatch(/Datos pendientes|Comparación pendiente/);
  });

  it('los datos pendientes no ocultan ninguna incidencia', () => {
    const text = weeklyAccountText(account({
      cost: null,
      conversions: null,
      urgent: 1,
      churn: 'rojo',
      overduePendings: 1,
      changes: { agencia: 0, cliente: 2, google: 3 },
      statsPeriod,
    }));
    expect(text?.split(' · ')).toEqual([
      'Datos pendientes del 14 al 18 dic',
      '1 urgente(s)',
      'riesgo de baja',
      'cambios ajenos: 2 del cliente, 3 de Google',
      '1 petición(es) al cliente vencida(s)',
    ]);
    expect(weeklyAccountText(account({ cost: null, conversions: null, openFindings: 2, statsPeriod }))).toBe('Datos pendientes del 14 al 18 dic · 2 hallazgo(s) abiertos');
  });
});
