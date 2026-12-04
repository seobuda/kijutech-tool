// Módulo Google Ads · competidores (informe de subastas), 4 dic 2026: la consulta `detail_auction_insights` es SOLO de la
// sonda de compatibilidad. Sirve para que Google diga si da ese informe a la cuenta; no alimenta ninguna tabla ni tarjeta.
// Esta prueba fija que no se cuele en la descarga diaria (revisor de código). Pura: lee el código fuente.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DQX } from '@/lib/ads/detail-queries';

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
});
