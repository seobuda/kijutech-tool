// «Completar fichas desde internet» en bloque (16 dic 2026). Pruebas SIN llamadas reales: reglas puras y la vuelta del
// lote con dependencias falsas. Comprueban: identidad fiable antes de rellenar nada, procedencia por dato, solo huecos,
// una investigación a la vez con tope de gasto, sin duplicados al reintentar, y que Operaciones no importa a Agentes.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ClientSheet } from '@/lib/core/clients';
import { EVIDENCE_RULES, googleEvidence, sanitizeResearch } from '@/lib/agentes/ficha-research';
import {
  assessIdentity,
  BATCH_EST_USD,
  doubtsIdentity,
  evidencedInput,
  nameMatches,
  planBatchStep,
  readResearchResult,
  retryableClients,
  sourceOf,
  type BatchChild,
  type BatchPayload,
  type ResearchResult
} from '@/lib/operaciones/client-batch-rules';
import { onlyEmpty } from '@/lib/operaciones/client-research';
import { parsePayload, runBatchStep, type BatchDeps } from '@/lib/operaciones/client-batch';

const sheet = (over: { client?: Record<string, unknown>; assets?: Record<string, unknown>[]; locations?: Record<string, unknown>[] } = {}): ClientSheet =>
  ({
    client: { id: 'c1', name: 'Gimnasio Prueba', aliases: [], sector: '', summary: '', business: 'Escrito por una persona', offerings: null, audience: null, area: null, businessType: null, valueProposition: null, brandTone: null, goals: null, notes: 'Nota previa', legalName: null, taxId: null, fiscalAddress: null, ...over.client },
    contacts: [],
    locations: over.locations ?? [],
    assets: over.assets ?? [],
    competitors: [],
    memory: []
  }) as unknown as ClientSheet;

const research = (over: Partial<ResearchResult> = {}): ResearchResult => ({
  input: {},
  identidad: { confirmada: true, web_oficial: 'https://gimnasioprueba.example/', motivo: 'Misma web y teléfono' },
  procedencia: {},
  google: [{ titulo: 'Gimnasio Prueba Sitges', dominio: 'gimnasioprueba.example', cid: '123456' }],
  dudas: [],
  ...over
});

describe('identidad: solo con dos fuentes que coinciden', () => {
  it('ficha de Google con su nombre que enlaza a la web → fiable', () => {
    const id = assessIdentity(sheet(), research());
    expect(id).toMatchObject({ ok: true, domain: 'gimnasioprueba.example', cids: ['123456'] });
  });
  it('la web que ya tenía la ficha basta (y manda)', () => {
    expect(assessIdentity(sheet({ assets: [{ kind: 'web', value: 'https://www.gimnasioprueba.example' }] }), research({ google: [] })).ok).toBe(true);
  });
  it('una web distinta de la que ya tiene la ficha → revisar', () => {
    const id = assessIdentity(sheet({ assets: [{ kind: 'web', value: 'https://otro.example' }] }), research());
    expect(id.ok).toBe(false);
  });
  it('sin confirmación de la IA → revisar (aunque todo cuadre)', () => {
    expect(assessIdentity(sheet(), research({ identidad: { confirmada: false, web_oficial: 'https://gimnasioprueba.example', motivo: '' } })).ok).toBe(false);
    expect(assessIdentity(sheet(), research({ identidad: null })).ok).toBe(false);
  });
  it('homónimo: otra ficha de Google con el mismo nombre y otra web → revisar', () => {
    const id = assessIdentity(sheet(), research({ google: [{ titulo: 'Gimnasio Prueba', dominio: 'gimnasioprueba.example', cid: '1' }, { titulo: 'Gimnasio Prueba Madrid', dominio: 'otrogimnasio.example', cid: '2' }] }));
    expect(id).toMatchObject({ ok: false });
  });
  it('la ficha de Google no se llama como el cliente ni la web → revisar', () => {
    const id = assessIdentity(sheet(), research({ identidad: { confirmada: true, web_oficial: 'https://zzz.example', motivo: '' }, google: [{ titulo: 'Bar Pepe', dominio: 'zzz.example', cid: '9' }] }));
    expect(id.ok).toBe(false);
  });
  it('sin ficha de Google ni web en la ficha → revisar (una sola fuente no basta)', () => expect(assessIdentity(sheet(), research({ google: [] })).ok).toBe(false));
  it('dudas sobre la identidad → revisar', () => {
    expect(doubtsIdentity(['No está claro que sea el mismo negocio'])).toBe(true);
    expect(doubtsIdentity(['No he encontrado el CIF'])).toBe(false);
    expect(assessIdentity(sheet(), research({ dudas: ['Hay un homónimo en Madrid'] })).ok).toBe(false);
  });
  it('una web oficial en la red interna no vale', () => {
    expect(assessIdentity(sheet(), research({ identidad: { confirmada: true, web_oficial: 'http://192.168.1.10/', motivo: '' } })).ok).toBe(false);
  });
});

describe('nameMatches', () => {
  it('sin tildes ni espacios, también contra un dominio', () => {
    expect(nameMatches(['Sonido Fundamental'], 'SonidoFundamental Barcelona')).toBe(true);
    expect(nameMatches(['freedomwellness.es'], 'Freedom Wellness')).toBe(true);
    expect(nameMatches(['Gimnasio Prueba'], 'gimnasioprueba.example')).toBe(true);
  });
  it('nombres cortos o distintos no casan', () => {
    expect(nameMatches(['DYM'], 'Gym Sitges')).toBe(false);
    expect(nameMatches(['Gimnasio Prueba'], 'Gimnasio Otro')).toBe(false);
  });
});

describe('procedencia: cada dato con su fuente', () => {
  const id = { ok: true as const, domain: 'gimnasioprueba.example', cids: ['123456'], via: 'x' };
  it('solo la web oficial (o un subdominio) y la ficha de Google comprobada', () => {
    expect(sourceOf('https://gimnasioprueba.example/aviso-legal', id)?.kind).toBe('web');
    expect(sourceOf('https://sitges.gimnasioprueba.example/', id)?.kind).toBe('web');
    expect(sourceOf('https://www.google.com/maps?cid=123456', id)?.kind).toBe('google');
    expect(sourceOf('https://www.google.com/maps?cid=999', id)).toBeNull();
    expect(sourceOf('https://directorio.example/gimnasio', id)).toBeNull();
    expect(sourceOf('http://127.0.0.1/x', id)).toBeNull();
    expect(sourceOf('https://user:pass@gimnasioprueba.example/', id)).toBeNull();
  });
  it('se omiten los datos sin fuente; los legales no pueden salir de Google', () => {
    const r = research({
      input: { sector: 'Fitness', cif: 'B12345678', razon_social: 'GIMNASIO PRUEBA SL', publico: 'Adultos', zona: 'Sitges' },
      procedencia: { sector: 'https://www.google.com/maps?cid=123456', cif: 'https://www.google.com/maps?cid=123456', razon_social: 'https://gimnasioprueba.example/aviso-legal', zona: 'https://directorio.example' }
    });
    const ev = evidencedInput(r, id);
    expect(ev.input).toEqual({ sector: 'Fitness', razon_social: 'GIMNASIO PRUEBA SL' });
    expect(ev.omitted.sort()).toEqual(['cif', 'publico', 'zona']);
    expect(ev.procedencia.map((p) => [p.campo, p.fuente.kind])).toEqual([
      ['sector', 'google'],
      ['razon_social', 'web']
    ]);
  });
  it('webs: la del propio dominio sí; el enlace de Maps solo de la ficha comprobada; redes si vienen de la web oficial', () => {
    const r = research({
      input: {
        activos: [
          { tipo: 'web', url: 'https://gimnasioprueba.example' },
          { tipo: 'web', url: 'https://otraweb.example' },
          { tipo: 'business_profile', url: 'https://www.google.com/maps?cid=123456' },
          { tipo: 'business_profile', url: 'https://www.google.com/maps?cid=777' },
          { tipo: 'instagram', url: 'https://instagram.com/gimnasioprueba' }
        ]
      },
      procedencia: { activos: 'https://gimnasioprueba.example/' }
    });
    const urls = (evidencedInput(r, id).input.activos as { url: string }[]).map((a) => a.url);
    expect(urls).toEqual(['https://gimnasioprueba.example', 'https://www.google.com/maps?cid=123456', 'https://instagram.com/gimnasioprueba']);
  });
});

describe('solo huecos (modo estricto del lote)', () => {
  it('no sobrescribe, no añade a las notas, no propone alias', () => {
    const p = onlyEmpty({ negocio: 'Otro texto', sector: 'Fitness', notas: 'Más notas', alias: ['GP'] }, sheet(), { strict: true });
    expect(p).toEqual({ nombre: 'Gimnasio Prueba', sector: 'Fitness' });
  });
  it('las webs de la red interna o con credenciales nunca entran (también en la vista manual)', () => {
    const p = onlyEmpty({ activos: [{ tipo: 'web', url: 'http://10.0.0.5/admin' }, { tipo: 'web', url: 'http://localhost:3000' }, { tipo: 'web', url: 'https://a:b@gym.example' }, { tipo: 'web', url: 'https://gym.example' }] }, sheet());
    expect(p.activos?.map((a) => a.url)).toEqual(['https://gym.example']);
  });
});

describe('Agentes: evidencia anotada por el código e identidad pedida a la IA', () => {
  it('googleEvidence se queda con un dominio limpio y un cid numérico', () => {
    expect(googleEvidence('gym sitges', { title: 'Gym', domain: 'https://www.Gym.example/inicio', cid: '123', address: 'C/ X', phone: '600', category: 'Gimnasio' })).toEqual({
      busqueda: 'gym sitges',
      titulo: 'Gym',
      dominio: 'gym.example',
      cid: '123',
      direccion: 'C/ X',
      telefono: '600',
      categoria: 'Gimnasio'
    });
    expect(googleEvidence('x', { title: 'x', domain: 'javascript:alert(1)', cid: 'abc' })).toMatchObject({ dominio: null, cid: null });
  });
  it('sanitizeResearch: identidad solo con true literal y procedencia solo de claves de la ficha con URL web', () => {
    const r = sanitizeResearch({ sector: 'Fitness', identidad: { confirmada: 'sí', web_oficial: 'https://gym.example', motivo: 'x' }, procedencia: { sector: 'https://gym.example/', servicios: 'https://gym.example', cif: 'javascript:alert(1)' } });
    expect(r.identidad).toEqual({ confirmada: false, web_oficial: 'https://gym.example', motivo: 'x' });
    expect(r.procedencia).toEqual({ sector: 'https://gym.example/' });
  });
  it('las reglas separan lo que vende de lo que contrata a la agencia', () => {
    expect(EVIDENCE_RULES).toMatch(/VENDE/);
    expect(EVIDENCE_RULES).toMatch(/contrata a la agencia no se investigan/);
  });
  it('readResearchResult no se fía de la forma guardada', () => {
    expect(readResearchResult(null)).toBeNull();
    expect(readResearchResult({ input: 'x' })).toBeNull();
    expect(readResearchResult({ input: {}, google: [{ titulo: 1 }, 'x'], identidad: { confirmada: 'true' } })).toMatchObject({ google: [{ titulo: '', dominio: null, cid: null }], identidad: { confirmada: false } });
  });
});

// --- La vuelta del lote -----------------------------------------------------------------------------------------------------

const C = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
const payload = (over: Partial<BatchPayload> = {}): BatchPayload => ({ loteId: 'L1', clientIds: [C(1), C(2), C(3)], actor: 'Admin', userId: 1, maxUsd: 5, skipped: {}, step: 0, startedAt: '2026-12-16T10:00:00.000Z', ...over });
const child = (clientId: string, status: string, over: Partial<BatchChild> = {}): BatchChild => ({ id: `j-${clientId}`, clientId, status, settled: false, costUsd: null, ...over });

describe('planBatchStep', () => {
  it('lanza la primera ficha que falta, de una en una', () => {
    expect(planBatchStep(payload(), [], { cancelled: false, budgetOk: true }).launch).toBe(C(1));
    const p = planBatchStep(payload(), [child(C(1), 'en_curso')], { cancelled: false, budgetOk: true });
    expect(p).toMatchObject({ launch: null, finished: false });
  });
  it('pasa a la ficha las terminadas sin pasar y no relanza una ficha del lote', () => {
    const p = planBatchStep(payload(), [child(C(1), 'hecho', { costUsd: 0.3 }), child(C(2), 'hecho', { settled: true, costUsd: 0.3 })], { cancelled: false, budgetOk: true });
    expect(p.settle.map((c) => c.clientId)).toEqual([C(1)]);
    expect(p.launch).toBe(C(3));
  });
  it('se salta las omitidas y termina cuando no queda nada', () => {
    const p = planBatchStep(payload({ skipped: { [C(1)]: 'x', [C(2)]: 'y', [C(3)]: 'z' } }), [], { cancelled: false, budgetOk: true });
    expect(p).toMatchObject({ launch: null, finished: true, stopReason: null });
  });
  it('para en el tope de gasto del lote (con lo prudente de una más)', () => {
    const p = planBatchStep(payload({ maxUsd: 1 }), [child(C(1), 'hecho', { settled: true, costUsd: 0.5 })], { cancelled: false, budgetOk: true });
    expect(p.launch).toBeNull();
    expect(p.finished).toBe(true);
    expect(p.stopReason).toMatch(/tope de gasto del lote/);
    expect(p.spentUsd).toBeCloseTo(0.5);
  });
  it('para con el tope de IA de la cuenta', () => {
    expect(planBatchStep(payload(), [], { cancelled: false, budgetOk: false })).toMatchObject({ launch: null, finished: true, stopReason: expect.stringMatching(/cuenta/) });
  });
  it('cancelado: no lanza más y espera a la que está en marcha', () => {
    expect(planBatchStep(payload(), [child(C(1), 'en_curso')], { cancelled: true, budgetOk: true })).toMatchObject({ launch: null, finished: false });
    expect(planBatchStep(payload(), [child(C(1), 'hecho')], { cancelled: true, budgetOk: true })).toMatchObject({ launch: null, finished: true });
  });
  it('lo abierto cuenta como gasto prudente', () => expect(planBatchStep(payload(), [child(C(1), 'pendiente')], { cancelled: false, budgetOk: true }).spentUsd).toBe(BATCH_EST_USD));
});

describe('retryableClients: reintento sin duplicados', () => {
  it('solo las que fallaron o no se lanzaron; nunca las completadas, en revisión, sin cambios o borradas', () => {
    const p = payload({ clientIds: [C(1), C(2), C(3), C(4), C(5), C(6)], skipped: { [C(5)]: 'La ficha ya no existe.', [C(6)]: 'Ya tenía una investigación en marcha.' } });
    const out = new Map([
      [C(1), 'aplicada'],
      [C(2), 'revisar'],
      [C(3), 'fallida'],
      [C(4), 'en_espera'],
      [C(5), 'omitida'],
      [C(6), 'omitida']
    ]);
    expect(retryableClients(p, out)).toEqual([C(3), C(4), C(6)]);
  });
});

function fakeDeps(state: { children: { id: string; clientId: string; status: string; result: Record<string, unknown> | null; lastError: string | null }[]; cancelled?: boolean; budget?: boolean; launch?: Record<string, string> }) {
  const calls = { settled: [] as string[], launched: [] as string[], scheduled: [] as { step: number; delay: number; skipped: Record<string, string> }[], cancelled: 0 };
  const deps: BatchDeps = {
    isCancelled: async () => Boolean(state.cancelled),
    children: async () => state.children,
    budgetOk: async () => state.budget !== false,
    settle: async (_p, row) => {
      calls.settled.push(row.clientId);
      return 'aplicada';
    },
    launch: async (clientId) => {
      calls.launched.push(clientId);
      const skip = state.launch?.[clientId];
      return skip ? { skip } : { ok: true };
    },
    cancelOpen: async () => {
      calls.cancelled++;
    },
    scheduleNext: async (p, delay) => {
      calls.scheduled.push({ step: p.step, delay, skipped: p.skipped });
    }
  };
  return { deps, calls };
}

describe('runBatchStep (dependencias falsas, sin base ni IA)', () => {
  it('pasa la terminada, lanza la siguiente y programa otra vuelta', async () => {
    const { deps, calls } = fakeDeps({ children: [{ id: 'j1', clientId: C(1), status: 'hecho', result: { input: {}, costUsd: 0.4 }, lastError: null }] });
    const r = await runBatchStep(payload(), deps);
    expect(calls.settled).toEqual([C(1)]);
    expect(calls.launched).toEqual([C(2)]);
    expect(calls.scheduled).toEqual([{ step: 1, delay: 30, skipped: {} }]);
    expect(r.terminado).toBeUndefined();
  });
  it('una ficha con otra investigación abierta se omite (no se paga dos veces) y sigue enseguida', async () => {
    const { deps, calls } = fakeDeps({ children: [], launch: { [C(1)]: 'Tiene una investigación sin revisar en su ficha.' } });
    await runBatchStep(payload(), deps);
    expect(calls.scheduled[0]).toMatchObject({ delay: 1, skipped: { [C(1)]: 'Tiene una investigación sin revisar en su ficha.' } });
  });
  it('termina sin programar más cuando no queda nada', async () => {
    const done = [C(1), C(2), C(3)].map((id) => ({ id: `j${id}`, clientId: id, status: 'hecho', result: { input: {}, lote_estado: 'aplicada', costUsd: 0.3 }, lastError: null }));
    const { deps, calls } = fakeDeps({ children: done });
    const r = await runBatchStep(payload(), deps);
    expect(r.terminado).toBe(true);
    expect(calls.scheduled).toEqual([]);
    expect(calls.launched).toEqual([]);
  });
  it('cancelado: cancela lo pendiente, no lanza y termina', async () => {
    const { deps, calls } = fakeDeps({ children: [], cancelled: true });
    const r = await runBatchStep(payload(), deps);
    expect(calls.cancelled).toBe(1);
    expect(calls.launched).toEqual([]);
    expect(r).toMatchObject({ terminado: true, motivo: expect.stringMatching(/cancel/i) });
  });
  it('una carga rota no hace nada', async () => {
    const { deps, calls } = fakeDeps({ children: [] });
    expect(await runBatchStep({ loteId: 1 }, deps)).toEqual({ error: 'Lote no válido.' });
    expect(calls.launched).toEqual([]);
  });
  it('parsePayload acota el tope y las fichas', () => {
    const p = parsePayload({ loteId: 'L', clientIds: [C(1), 'no-es-uuid', 7], maxUsd: 999, step: 2 });
    expect(p).toMatchObject({ clientIds: [C(1)], maxUsd: 15, step: 2, userId: null });
  });
});

describe('arquitectura y permisos', () => {
  it('Operaciones no importa el módulo Agentes', () => {
    for (const f of ['lib/operaciones/client-batch.ts', 'lib/operaciones/client-batch-rules.ts', 'lib/operaciones/client-batch-actions.ts']) expect(readFileSync(f, 'utf8')).not.toMatch(/from '@\/lib\/agentes/);
  });
  it('todas las acciones del lote son de administración', () => {
    const src = readFileSync('lib/operaciones/client-batch-actions.ts', 'utf8');
    const exported = [...src.matchAll(/export async function (\w+)/g)].map((m) => m[1]);
    expect(exported.length).toBe(4);
    for (const name of exported) {
      const body = src.slice(src.indexOf(`export async function ${name}`));
      expect(body.slice(0, 400), name).toMatch(/requirePermission\('admin'\)/);
    }
  });
  it('abrir Clientes no lanza nada: la página solo lee el lote', () => {
    const page = readFileSync('app/(dashboard)/dashboard/clientes/page.tsx', 'utf8');
    expect(page).not.toMatch(/startBatch|enqueue|startFichasBatchAction/);
    expect(page).toMatch(/getBatchView/);
  });
  it('el lote nunca toca los servicios contratados ni el contrato', () => {
    const src = readFileSync('lib/operaciones/client-batch.ts', 'utf8');
    expect(src).not.toMatch(/servicios:|opsClientServices|withContract: true/);
  });
});
