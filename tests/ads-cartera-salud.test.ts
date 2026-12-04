// Rediseño Ads · E8 (2 dic 2026; docs/ads/REDISENO-ADS.md §5): la salud de cada cuenta en la Cartera.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { accountHealth, type HealthInput } from '@/lib/ads/cartera-health';

const ok: HealthInput = { checked: true, urgentFindings: 0, decideFindings: 0, measurement: 'sana', paceRatio: 1.02, paceReliable: true, paceBand: 0.1, reviewOverdue: false, noLeads: false, cpl30: 9, conv30: 20, target: { value: 10, kind: 'acordado' } };

describe('Ads E8 · salud de la cuenta', () => {
  it('bien: nada que decir', () => {
    expect(accountHealth(ok)).toEqual({ level: 'bien', label: 'Bien', tone: 'good', reasons: [] });
  });
  it('mal: urgente, medición rota, gasto sin leads o CPL más de un 15 % sobre el objetivo pactado; los motivos dicen cuál', () => {
    expect(accountHealth({ ...ok, urgentFindings: 1 }).level).toBe('mal');
    expect(accountHealth({ ...ok, measurement: 'rota' }).reasons).toEqual(['la medición está rota']);
    expect(accountHealth({ ...ok, noLeads: true, cpl30: null, conv30: 0 }).reasons).toEqual(['gasta sin leads en 30 días']);
    expect(accountHealth({ ...ok, cpl30: 13 }).reasons[0]).toBe('CPL un 30 % por encima del objetivo');
  });
  it('revisor: el CPL no da «Mal» frente a la línea base, con pocas conversiones, sin comprobar ni con objetivo provisional', () => {
    expect(accountHealth({ ...ok, cpl30: 13, target: { value: 10, kind: 'linea_base' } }).level).toBe('bien');
    expect(accountHealth({ ...ok, cpl30: 40, conv30: 2 }).level).toBe('bien'); // 2 conversiones: ruido
    expect(accountHealth({ ...ok, cpl30: 13, checked: false }).level).toBe('sin_comprobar');
    expect(accountHealth({ ...ok, cpl30: 13, target: { value: 10, kind: 'provisional' } })).toMatchObject({ level: 'vigilar', reasons: ['CPL un 30 % por encima del objetivo provisional'] });
  });
  it('sin comprobar no es bien: sin datos al día o sin saber si la medición funciona', () => {
    expect(accountHealth({ ...ok, checked: false }).reasons[0]).toMatch(/faltan datos al día/);
    expect(accountHealth({ ...ok, measurement: 'sin_evaluar' })).toMatchObject({ level: 'sin_comprobar', reasons: ['no se sabe si la medición funciona'] });
  });
  it('vigilar: por decidir, ritmo fuera de la banda del motor (y solo si es fiable) o revisión vencida', () => {
    const h = accountHealth({ ...ok, decideFindings: 2, paceRatio: 0.8, reviewOverdue: true, cpl30: 10.5 });
    expect(h.level).toBe('vigilar');
    expect(h.reasons).toEqual(['CPL un 5 % por encima del objetivo', '2 por decidir', 'ritmo del mes −20 %', 'revisión vencida']);
    expect(accountHealth({ ...ok, paceRatio: 1.14, paceBand: 0.2 }).level).toBe('bien'); // día 3: banda ±20 %
    expect(accountHealth({ ...ok, paceRatio: 1.5, paceReliable: false }).level).toBe('bien'); // proyección sin días completos
  });
  it('la tabla la enseña con punto, palabra y motivos (el color nunca va solo) y se puede ordenar por ella', () => {
    const t = readFileSync(join(process.cwd(), 'app/(dashboard)/dashboard/ads/cartera/cartera-table.tsx'), 'utf8');
    expect(t).toContain("{th('health', 'Salud')}");
    expect(t).toContain('{health.label}');
    expect(t).toContain("health.reasons.join('; ')");
  });
});

describe('Ads · bloque 2: salud de las simuladas y banda guardada', () => {
  it('una simulada lo dice siempre, también si sale «Bien»', () => {
    expect(accountHealth({ ...ok, simulated: true })).toMatchObject({ level: 'bien', label: 'Bien (simulada)', reasons: ['cuenta simulada: cifras inventadas'] });
  });
  it('la Cartera usa los umbrales guardados de la agencia para la banda del ritmo', () => {
    const v = readFileSync(join(process.cwd(), 'lib/ads/views.ts'), 'utf8');
    expect(v).toContain('paceBand(Number(today.slice(8, 10)), thresholds)');
  });
});

describe('Ads · bloque 4: «Necesitan atención» en la Cartera, sin IA', () => {
  it('recuento por estado y las peores primero, con motivos y enlace a la cuenta', () => {
    // Panel de la cartera (4 dic 2026): el bloque pasó de la tabla a la tarjeta «Salud de las cuentas» del panel; la regla
    // (recuento y orden), a lib/ads/cartera-rules.ts. Está una sola vez: la tabla ya no lo pinta.
    const panel = readFileSync(join(process.cwd(), 'app/(dashboard)/dashboard/ads/cartera/cartera-panel.tsx'), 'utf8');
    expect(panel).toContain('aria-label="Necesitan atención"');
    expect(panel).toContain('<HealthAttention summary={health} href={account}');
    const rules = readFileSync(join(process.cwd(), 'lib/ads/cartera-rules.ts'), 'utf8');
    expect(rules).toContain('HEALTH_ORDER[a.h.level] - HEALTH_ORDER[b.h.level] || Number(a.r.simulated) - Number(b.r.simulated)');
    const table = readFileSync(join(process.cwd(), 'app/(dashboard)/dashboard/ads/cartera/cartera-table.tsx'), 'utf8');
    expect(table).not.toContain('aria-label="Necesitan atención"');
    const bits = readFileSync(join(process.cwd(), 'app/(dashboard)/dashboard/ads/_ui/health-split.tsx'), 'utf8');
    expect(bits).toContain('<Link href={href(r.accountId)}');
    expect(bits).toContain("h.reasons.slice(0, 3).join('; ')");
  });
});
