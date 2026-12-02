// Rediseño Ads · E8 (2 dic 2026; docs/ads/REDISENO-ADS.md §5): la salud de cada cuenta en la Cartera.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { accountHealth, type HealthInput } from '@/lib/ads/cartera-health';

const ok: HealthInput = { checked: true, urgentFindings: 0, openFindings: 0, measurement: 'sana', paceRatio: 1.02, reviewOverdue: false, cpl: { kind: 'cpl', value: 9, ratio: 0.8, unchecked: false } };

describe('Ads E8 · salud de la cuenta', () => {
  it('bien: nada que decir', () => {
    expect(accountHealth(ok)).toEqual({ level: 'bien', label: 'Bien', tone: 'good', reasons: [] });
  });
  it('mal: urgente, medición rota, gasto sin leads o CPL más de un 15 % por encima; los motivos dicen cuál', () => {
    expect(accountHealth({ ...ok, urgentFindings: 1, openFindings: 1 }).level).toBe('mal');
    expect(accountHealth({ ...ok, measurement: 'rota' }).reasons).toEqual(['la medición está rota']);
    expect(accountHealth({ ...ok, cpl: { kind: 'sin_leads', spent: 300 } }).reasons).toEqual(['gasta sin leads en 30 días']);
    expect(accountHealth({ ...ok, cpl: { kind: 'cpl', value: 13, ratio: 1.3, unchecked: false } }).reasons[0]).toBe('CPL un 30 % por encima del objetivo');
  });
  it('sin comprobar no es bien, aunque no haya nada abierto', () => {
    const h = accountHealth({ ...ok, checked: false, cpl: { kind: 'no_comprobado', spent: 0 } });
    expect(h.level).toBe('sin_comprobar');
    expect(h.reasons[0]).toMatch(/faltan datos al día/);
  });
  it('vigilar: por decidir, ritmo desviado más de un 10 %, CPL algo alto o revisión vencida', () => {
    const h = accountHealth({ ...ok, openFindings: 2, paceRatio: 0.8, reviewOverdue: true, cpl: { kind: 'cpl', value: 10.5, ratio: 1.05, unchecked: false } });
    expect(h.level).toBe('vigilar');
    expect(h.reasons).toEqual(['CPL algo por encima del objetivo', '2 por decidir', 'ritmo del mes −20 %', 'revisión vencida']);
  });
  it('la tabla la enseña con punto, palabra y motivos (el color nunca va solo) y se puede ordenar por ella', () => {
    const t = readFileSync(join(process.cwd(), 'app/(dashboard)/dashboard/ads/cartera/cartera-table.tsx'), 'utf8');
    expect(t).toContain("{th('health', 'Salud')}");
    expect(t).toContain('{health.label}');
    expect(t).toContain("health.reasons.join('; ')");
  });
});
