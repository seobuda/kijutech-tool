// Herramientas del agente (2 dic 2026): elegir la lista de ClickUp con las listas habituales del cliente, y no registrar
// como error lo que solo es pedir un dato a la persona. Antes, «PPC» con varias listas fallaba aunque el cliente tuviera
// justo una lista habitual dentro, y las sugerencias eran siempre listas internas (también para un cliente).
import { describe, expect, it } from 'vitest';
import { findList, suggestLists } from '@/lib/operaciones/agent-capabilities';
import type { CachedStructure } from '@/lib/operaciones/structure';

const list = (id: string, name: string, folder: string | null) => ({ id, name, folder }) as unknown as CachedStructure['spaces'][number]['lists'][number];
const structure = {
  connected: true,
  syncedAt: null,
  workspaceId: 'w',
  workspaceName: 'W',
  meId: null,
  meUsername: null,
  members: [],
  clientFields: {},
  spaces: [
    { id: 's-ppc', name: 'PPC Ads', selected: true, lists: [list('l1', 'Cuentas activas', 'Google ads'), list('l2', 'Optimización e Incidencias', 'Google ads'), list('l3', 'Crear nuevas cuentas', 'Google ads')] },
    { id: 's-cro', name: 'CRO & UX', selected: true, lists: [list('l4', 'Formación microsoft Clarity', null)] },
    { id: 's-seo', name: 'SEO & Contenidos', selected: true, lists: [list('l5', 'Artículos puntuales', 'Producción de Artículos SEO'), list('l6', 'CURSO SEO KIJUTECH Tool', null)] }
  ]
} as CachedStructure;

describe('agente: elegir la lista de ClickUp', () => {
  it('varias listas encajan y solo una es habitual del cliente → esa', () => {
    expect(findList(structure, 'PPC').list).toBeNull();
    const r = findList(structure, 'PPC', { usualListIds: ['l2'], usualSpaceId: 's-ppc' });
    expect(r.list?.id).toBe('l2');
  });
  it('si el cliente tiene dos habituales que encajan, sigue preguntando, con las suyas primero', () => {
    const r = findList(structure, 'Google ads', { usualListIds: ['l3', 'l1'], usualSpaceId: 's-ppc' });
    expect(r.list).toBeNull();
    expect(r.options.slice(0, 2).sort()).toEqual(['PPC Ads / Google ads / Crear nuevas cuentas', 'PPC Ads / Google ads / Cuentas activas']);
  });
  it('las sugerencias con cliente son sus listas; sin cliente, las internas', () => {
    expect(suggestLists(structure, { usualListIds: [], usualSpaceId: 's-ppc' })[0]).toMatch(/^PPC Ads/);
    expect(suggestLists(structure).every((p) => /formaci|kijutech/i.test(p))).toBe(true);
  });
});
