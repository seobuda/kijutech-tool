// Google Ads · Hoy con «Solo lo mío» (ADS-17-MIO, 17 dic 2026). El aviso del lote se resuelve al aprobar la última
// propuesta (refreshLotFinding), así que lo aprobado sin aplicar tiene que seguir llegando a Términos con el filtro, solo
// para quien puede editar y sin cuentas ajenas. Funciones puras y el cableado de la página. Sin base de datos.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hoyTabCounts, mineLots, routedTo, todayCounts, todayHeadline } from '@/lib/ads/hoy-cartera';

const rows = [
  { accountId: 'a1', batchId: 'b1', approved: 3, pending: 0 },
  { accountId: 'a2', batchId: 'b2', approved: 2, pending: 0 }
];

describe('routedTo: el aviso del lote le toca', () => {
  it('por destinatario', () => {
    expect(routedTo({ recipients: [{ target: 'p:1' }] }, 'p:1')).toBe(true);
    expect(routedTo({ recipients: [{ target: 'p:2' }] }, 'p:1')).toBe(false);
  });
  it('lo silenciado es del dueño, de nadie más', () => {
    expect(routedTo({ recipients: [], muted: true }, 'dueno')).toBe(true);
    expect(routedTo({ recipients: [], muted: true }, 'p:1')).toBe(false);
  });
  it('sin ficha de equipo, nada', () => {
    expect(routedTo({ recipients: [{ target: 'dueno' }] }, null)).toBe(false);
  });
});

describe('mineLots: lo aprobado sin aplicar con «Solo lo mío»', () => {
  it('el piloto de Ads ve todo lo aprobado (decide lo de Ads de todas las cuentas)', () => {
    expect(mineLots(rows, { canEdit: true, isPilot: true, mineAccounts: new Set() })).toHaveLength(2);
  });
  it('quien no pilota, solo sus cuentas: nunca las ajenas', () => {
    expect(mineLots(rows, { canEdit: true, isPilot: false, mineAccounts: new Set(['a2']) }).map((r) => r.accountId)).toEqual(['a2']);
    expect(mineLots(rows, { canEdit: true, isPilot: false, mineAccounts: new Set() })).toEqual([]);
  });
  it('sin permiso de edición, ninguno (ni siendo piloto)', () => {
    expect(mineLots(rows, { canEdit: false, isPilot: true, mineAccounts: new Set(['a1', 'a2']) })).toEqual([]);
  });
});

describe('tras aprobar la última: el lote sigue pendiente en la franja', () => {
  it('sin hallazgo de lote pero con un lote por aplicar, nunca «nada pendiente» en verde', () => {
    const empty = { urgent: [], overdue: [], decide: { decisions: [], fyi: [], below: [] }, lots: [], waiting: [], following: [] };
    const c = todayCounts(empty, 0);
    expect(hoyTabCounts(c, { mine: true }).hacer).toBe(0);
    const h = todayHeadline(c, { checked: 1, total: 1, evaluated: true, mine: true, extraPending: 1 });
    expect(h.tone).toBe('warning');
    expect(h.text).not.toMatch(/Nada tuyo pendiente/);
  });
});

describe('cableado de Mi día (lo que decide una persona)', () => {
  const src = readFileSync(join(process.cwd(), 'app/(dashboard)/dashboard/ads/_mi-dia/decisiones.tsx'), 'utf8');
  it('con «Solo lo mío» se leen los lotes si puede editar y se filtran a sus cuentas', () => {
    expect(src).toMatch(/!mine \|\| o\.canEdit \? aislada\('lotes por aplicar'/);
    expect(src).toMatch(/mineLots\(lotRows, \{ canEdit: o\.canEdit, isPilot: esPiloto, mineAccounts: cuentas \}\)/);
    expect(src).toMatch(/kind: 'lote_terminos'/);
  });
  it('lotApply ya no se apaga con «Solo lo mío» y el resumen lo cuenta', () => {
    expect(src).not.toMatch(/const lotApply = mine \? undefined/);
    expect(src).toMatch(/const pendiente = d\.proposals\.length \+ piloto \+ lotes\.extra\.length \+ due\.length;/);
    expect(src).toContain("lotes.extra.length > 0 && `${plural(lotes.extra.length, 'lote')} por aplicar`");
  });
  it('un fallo del reparto no da un cero: se avisa con «Reintentar»', () => {
    expect(src).toContain("!lotRows && 'los lotes por aplicar'");
    expect(src).toMatch(/d\.fallos\.length > 0 && <LoadError/);
  });
});
