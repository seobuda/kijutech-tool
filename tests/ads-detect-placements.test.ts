import { describe, expect, it } from 'vitest';
import { placementOps } from '@/lib/ads/detect-placements';
import { parsePlacements, PQ } from '@/lib/ads/plan-queries';

const row = (url = 'https://www.otro.example/a?dato=privado', type = 'WEBSITE', campaign = '42') => ({
  campaign: { id: campaign }, detailPlacementView: { placementType: type, groupPlacementTargetUrl: url },
  metrics: { clicks: '10', costMicros: '15000000', conversions: 0 }
});

describe('Emplazamientos 29 y 30', () => {
  it('limita la consulta a campañas activas y no pierde conversiones de otros grupos', () => {
    const { gaql } = PQ.placements('2026-10-01', '2026-10-30');
    expect(gaql).toContain("campaign.status = 'ENABLED'");
    expect(gaql).toContain("IN ('DISPLAY', 'VIDEO')");
    expect(gaql).toContain("BETWEEN '2026-10-01' AND '2026-10-30'");
    expect(() => PQ.placements('x', '2026-10-30')).toThrow();
    expect(parsePlacements([row(), row(), { ...row(), metrics: { clicks: 0, costMicros: 0, conversions: 0.1 } }])).toEqual([]);
    expect(parsePlacements([row(), row(), { ...row(), metrics: { clicks: 0, costMicros: 0 } }])).toEqual([]);
    expect(parsePlacements([row(), row(undefined, 'WEBSITE', '43')])).toEqual([]);
  });

  it('agrupa por dominio sin guardar rutas ni parámetros y protege el sitio propio', () => {
    const [r] = parsePlacements([row(), row('otro.example/b')]);
    expect(r).toEqual({ campaign: '42', target: 'otro.example', kind: 'placement', spend: 30, clicks: 20, conversions: 0 });
    expect(placementOps(r, ['cliente.example'], true, 30)).toEqual([29]);
    expect(placementOps(r, [], true, 30)).toEqual([]);
    expect(placementOps(r, ['web.otro.example'], true, 30)).toEqual([]);
    expect(placementOps({ ...r, target: 'web.otro.example' }, ['otro.example'], true, 30)).toEqual([]);
    expect(placementOps(r, ['cliente.example'], false, 30)).toEqual([]);
    expect(placementOps(r, ['cliente.example'], true, 31)).toEqual([]);
  });

  it('acepta solo identificadores de tiendas reconocidas, sin parámetros adicionales', () => {
    for (const url of ['https://play.google.com/store/apps/details?id=com.test.app&ref=privado', 'https://apps.apple.com/es/app/ejemplo/id123456']) {
      const app = row(url, 'MOBILE_APPLICATION');
      const [r] = parsePlacements([app, app]);
      expect(r.target).not.toContain('privado');
      expect(placementOps(r, [], true, 30)).toEqual([30]);
      expect(placementOps(r, [], true)).toEqual([]);
    }
    const invalid = row('https://falsa.example?id=com.test.app', 'MOBILE_APPLICATION');
    expect(parsePlacements([invalid, invalid])).toEqual([]);
  });
});
