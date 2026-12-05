// Módulo Google Ads · competidores (informe de subastas), 4 dic 2026: la consulta `detail_auction_insights` es SOLO de la
// sonda de compatibilidad. Sirve para que Google diga si da ese informe a la cuenta; no alimenta ninguna tabla ni tarjeta.
// Esta prueba fija que no se cuele en la descarga diaria (revisor de código). Pura: lee el código fuente.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DQX } from '@/lib/ads/detail-queries';
import { countedFailures, isInformativeProbe } from '@/lib/ads/compat-info';

const read = (...p: string[]) => readFileSync(join(process.cwd(), ...p), 'utf8');

describe('Ads · informe de subastas · solo en la sonda', () => {
  it('la consulta pide los competidores de las campañas de Búsqueda en un periodo', () => {
    const q = DQX.auctionInsights('2026-11-01', '2026-11-30');
    expect(q.key).toBe('detail_auction_insights');
    expect(q.gaql).toContain('segments.auction_insight_domain');
    expect(q.gaql).toContain('metrics.auction_insight_search_impression_share');
    expect(q.gaql).toContain("segments.date BETWEEN '2026-11-01' AND '2026-11-30'");
    expect(q.gaql).toContain("campaign.advertising_channel_type = 'SEARCH'");
    expect(() => DQX.auctionInsights("2026-11-01' OR 1=1", '2026-11-30')).toThrow();
  });

  it('está en la sonda, sin ser crítica, y nada más la usa', () => {
    const compat = read('lib', 'ads', 'compat.ts');
    const line = compat.split('\n').find((l) => l.includes('detail_auction_insights:')) ?? '';
    expect(line).toContain('DQX.auctionInsights(');
    expect(line).not.toContain('critical');
    for (const file of ['sync.ts', 'detail-store.ts', 'resumen-panel.ts', 'perf-views.ts', 'audit.ts', 'plan.ts', 'diagnosis.ts']) {
      expect(read('lib', 'ads', file), file).not.toMatch(/auctionInsights|detail_auction_insights/);
    }
  });

  it('es informativa: que Google la rechace no cuenta como fallo ni sale en rojo', () => {
    expect(isInformativeProbe('detail_auction_insights')).toBe(true);
    expect(isInformativeProbe('campaign_dates:date')).toBe(false);
    expect(isInformativeProbe('campaign_daily')).toBe(false);
    const results = [
      { id: 'campaign_daily', ok: true },
      { id: 'campaign_dates:date', ok: false },
      { id: 'detail_auction_insights', ok: false },
      { id: 'terms_pmax', ok: null }
    ];
    expect(countedFailures(results).map((r) => r.id)).toEqual(['campaign_dates:date']);
    // La sonda y el día cero cuentan con la misma regla; la pantalla no la pinta como «falla».
    expect(read('lib', 'ads', 'compat.ts')).toContain('failed: countedFailures(results).length');
    expect(read('lib', 'ads', 'dia-cero.ts')).toContain('countedFailures(results).filter((r) => !r.critical)');
    const view = read('app', '(dashboard)', 'dashboard', 'ads', 'ajustes', 'compat-view.tsx');
    expect(view).toContain('isInformativeProbe(r.id) ? (');
    expect(view).toContain('de prueba: Google no lo da');
  });

  it('el error de Google «sin acceso a estas cifras» no culpa al proyecto ni a la conexión', () => {
    const client = read('lib', 'ads', 'client.ts');
    const line = client.split('\n').find((l) => l.includes("value === 'METRIC_ACCESS_DENIED'")) ?? '';
    expect(line).toContain("new AdsApiError('consulta'");
    expect(line).toContain('No es un fallo de la conexión.');
    expect(line).not.toContain('funcionan con normalidad');
    expect(line).not.toContain('proyecto de Google Cloud');
    // Va antes de la regla general de «authorizationError», que es la que hablaba del proyecto.
    expect(client.indexOf("value === 'METRIC_ACCESS_DENIED'")).toBeLessThan(client.indexOf("codeEntry?.[0] === 'authorizationError' || status === 403"));
  });
});
