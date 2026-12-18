import { describe, expect, it } from 'vitest';
import { buildPpc } from '@/lib/ads/ppc-plan';
import type { PpcInput, PpcInventory } from '@/lib/ads/ppc-types';

const C = '1234567890', K = '111', G = '222';
const inv = (o: Partial<PpcInventory> = {}): PpcInventory => ({
  customerId: C, exclusions: [], negatives: [], placements: [], appCategories: [], currency: 'EUR', timeZone: 'Europe/Madrid',
  campaigns: [{ id: K, name: 'Búsqueda demo', status: 'ENABLED', manualCpc: true, presence: false, partners: true, display: false }],
  groups: [{ id: G, name: 'Grupo demo', bid: 1, status: 'ENABLED' }],
  keywords: [{ id: '301', groupId: G, text: 'servicio demo', match: 'PHRASE', bid: 1, status: 'ENABLED' }],
  ads: [1, 2, 3].map(i => ({ id: `40${i}`, groupId: G, status: 'ENABLED', url: 'https://demo.example/a',
    headlines: ['Servicio demo', 'Atención demo', 'Presupuesto demo'], descriptions: ['Texto demo uno.', 'Texto demo dos.'] })),
  locations: [{ id: '501', geoId: '2724', name: 'Zona demo', negative: false, modifier: 1 }],
  devices: [], schedule: [], ...o,
});
const raw = (o: Partial<PpcInput>): PpcInput => ({ op: 40, campaignId: K, reason: 'Revisión del piloto demo', ...o }) as PpcInput;
const run = (r: PpcInput, i = inv()) => () => buildPpc(C, r, i);
const isBlocked = (r: unknown) => r == null || (typeof r === 'object' &&
  ('error' in r || 'reason' in r || (r as { ok?: unknown }).ok === false || (r as { blocked?: unknown }).blocked === true));
const blocked = (fn: () => unknown) => { let r: unknown; try { r = fn(); } catch { return; } expect(isBlocked(r)).toBe(true); };
const allowed = (fn: () => unknown) => expect(isBlocked(fn())).toBe(false);

describe('buildPpc', () => {
  it('permite un cambio válido como control', () => {
    allowed(run(raw({ groupId: G, bid: 1.2 })));
    allowed(run(raw({ op: 27 })));
  });
  it('bloquea campañas Brain-LAB', () => {
    const lab = inv({ campaigns: [{ ...inv().campaigns[0], name: `Brain-LAB-${'a'.repeat(24)}` }] });
    for (const op of [27, 40]) blocked(run(raw({ op, groupId: G, bid: 1.1 }), lab));
  });
  it('bloquea grupo de otra campaña', () => blocked(run(raw({ groupId: '999', bid: 1.1 }))));
  it('bloquea negativas que chocan con positivas', () => {
    blocked(run(raw({ op: 13, term: 'servicio demo', match: 'EXACT' })));
    blocked(run(raw({ op: 14, term: 'demo', match: 'PHRASE' })));
  });
  it('bloquea subir CPC más del 20 %', () => {
    blocked(run(raw({ groupId: G, bid: 1.21 })));
    blocked(run(raw({ op: 45, groupId: G, criterionId: '301', bid: 1.3 })));
  });
  it('bloquea retirar la última ubicación', () => blocked(run(raw({ op: 8, criterionId: '501' }))));
  it('bloquea URL de otro dominio', () =>
    blocked(run(raw({ op: 57, groupId: G, adId: '401', url: 'https://otro.example/a', reviewed: true }))));
  it('bloquea cambios de anuncio sin revisión', () => {
    blocked(run(raw({ op: 57, groupId: G, adId: '401', url: 'https://demo.example/b', reviewed: false })));
    blocked(run(raw({ op: 47, groupId: G, adId: '403' })));
  });
});