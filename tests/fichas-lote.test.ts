// «Completar fichas desde internet» en bloque (16 dic 2026). Pruebas SIN llamadas reales: reglas puras y la vuelta del
// lote con dependencias falsas. Las de base de datos (edición concurrente, cancelación, aislamiento, errores parciales)
// están en tests/fichas-lote-db.test.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ClientSheet } from '@/lib/core/clients';
import { EVIDENCE_RULES, googleEvidence, sanitizeResearch } from '@/lib/agentes/ficha-research';
import { successfulFetchUrls } from '@/lib/agentes/engine';
import {
  assessIdentity,
  BATCH_EST_USD,
  doubtsIdentity,
  evidencedInput,
  mapsCid,
  nameMatches,
  phoneKey,
  planBatchStep,
  readResearchResult,
  retryableClients,
  retryBudget,
  sourceOf,
  type BatchChild,
  type BatchPayload,
  type GoogleEvidence,
  type OkIdentity,
  type ResearchResult
} from '@/lib/operaciones/client-batch-rules';
import { judgeService } from '@/lib/operaciones/client-batch-services';
import { onlyEmpty } from '@/lib/operaciones/client-research';
import { parsePayload, runBatchStep, type BatchDeps } from '@/lib/operaciones/client-batch';

const sheet = (over: { client?: Record<string, unknown>; assets?: Record<string, unknown>[]; locations?: Record<string, unknown>[]; contacts?: Record<string, unknown>[] } = {}): ClientSheet =>
  ({
    client: { id: 'c1', name: 'Gimnasio Prueba', aliases: [], sector: '', summary: '', business: 'Escrito por una persona', offerings: null, audience: null, area: null, businessType: null, valueProposition: null, brandTone: null, goals: null, notes: 'Nota previa', legalName: null, taxId: null, fiscalAddress: null, ...over.client },
    contacts: over.contacts ?? [],
    locations: over.locations ?? [],
    assets: over.assets ?? [],
    competitors: [],
    memory: []
  }) as unknown as ClientSheet;

const g = (over: Partial<GoogleEvidence> = {}): GoogleEvidence => ({ titulo: 'Gimnasio Prueba Sitges', dominio: 'gimnasioprueba.example', cid: '123456', direccion: 'C/ Mayor 1, Sitges', telefono: '+34 938 000 000', categoria: 'Gimnasio', ...over });

const research = (over: Partial<ResearchResult> = {}): ResearchResult => ({
  input: {},
  identidad: { confirmada: true, web_oficial: 'https://gimnasioprueba.example/', motivo: 'Misma web y teléfono' },
  procedencia: {},
  google: [g()],
  leidas: [],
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
    expect(assessIdentity(sheet({ assets: [{ kind: 'web', value: 'https://otro.example' }] }), research()).ok).toBe(false);
  });
  it('sin confirmación de la IA ni dato previo → revisar (aunque todo cuadre)', () => {
    expect(assessIdentity(sheet(), research({ identidad: { confirmada: false, web_oficial: 'https://gimnasioprueba.example', motivo: '' } })).ok).toBe(false);
    expect(assessIdentity(sheet(), research({ identidad: null })).ok).toBe(false);
  });
  it('homónimo: otra ficha de Google con el mismo nombre y otra web → revisar', () => {
    const id = assessIdentity(sheet(), research({ google: [g({ titulo: 'Gimnasio Prueba', cid: '1' }), g({ titulo: 'Gimnasio Prueba Madrid', dominio: 'otrogimnasio.example', cid: '2' })] }));
    expect(id).toMatchObject({ ok: false });
  });
  it('la ficha de Google no se llama como el cliente ni la web → revisar', () => {
    const id = assessIdentity(sheet(), research({ identidad: { confirmada: true, web_oficial: 'https://zzz.example', motivo: '' }, google: [g({ titulo: 'Bar Pepe', dominio: 'zzz.example', cid: '9' })] }));
    expect(id.ok).toBe(false);
  });
  it('sin ficha de Google ni web en la ficha → revisar (una sola fuente no basta)', () => expect(assessIdentity(sheet(), research({ google: [] })).ok).toBe(false));
  it('dudas sobre la identidad → revisar (también por la vía de Google)', () => {
    expect(doubtsIdentity(['No está claro que sea el mismo negocio'])).toBe(true);
    expect(doubtsIdentity(['No he encontrado el CIF'])).toBe(false);
    expect(assessIdentity(sheet(), research({ dudas: ['Hay un homónimo en Madrid'] })).ok).toBe(false);
    const withCid = sheet({ assets: [{ kind: 'otro', value: 'https://www.google.com/maps?cid=123456' }] });
    expect(assessIdentity(withCid, research({ identidad: null, dudas: ['Puede ser otra empresa'] })).ok).toBe(false);
  });
  it('una web oficial en la red interna no vale', () => {
    expect(assessIdentity(sheet(), research({ identidad: { confirmada: true, web_oficial: 'http://192.168.1.10/', motivo: '' } })).ok).toBe(false);
  });
});

describe('identidad sin web: la ficha de Google casa con un dato que la ficha YA tenía', () => {
  const noWeb = { identidad: null, google: [g({ dominio: null })] };
  it('el mismo cid de Maps que ya estaba en la ficha → fiable, sin web', () => {
    const id = assessIdentity(sheet({ assets: [{ kind: 'otro', value: 'https://www.google.com/maps?cid=123456' }] }), research(noWeb));
    expect(id).toMatchObject({ ok: true, domain: null, cids: ['123456'], via: expect.stringMatching(/Maps/) });
  });
  it('su teléfono Y su nombre → fiable; solo el teléfono con otro nombre → revisar', () => {
    const s = sheet({ locations: [{ phone: '938 00 00 00' }] });
    expect(assessIdentity(s, research(noWeb))).toMatchObject({ ok: true, domain: null, via: expect.stringMatching(/teléfono/) });
    expect(assessIdentity(s, research({ ...noWeb, google: [g({ dominio: null, titulo: 'Bar Pepe' })] })).ok).toBe(false);
  });
  it('sin dato previo → revisar; dos fichas que casan o un homónimo → revisar', () => {
    expect(assessIdentity(sheet(), research(noWeb)).ok).toBe(false);
    const s = sheet({ assets: [{ kind: 'otro', value: 'https://www.google.com/maps?cid=123456' }] });
    expect(assessIdentity(s, research({ identidad: null, google: [g({ dominio: null }), g({ dominio: null, cid: '999', titulo: 'Gimnasio Prueba Madrid' })] })).ok).toBe(false);
  });
  it('un cid que casa pero la ficha de Google enlaza a OTRA web que la de la ficha → revisar', () => {
    const s = sheet({ assets: [{ kind: 'otro', value: 'https://www.google.com/maps?cid=123456' }, { kind: 'web', value: 'https://mia.example' }] });
    expect(assessIdentity(s, research({ identidad: null, google: [g({ dominio: 'otra.example' })] })).ok).toBe(false);
  });
  it('solo entra lo que el CÓDIGO vio en Google (categoría, dirección, teléfono, enlace); nada de la IA', () => {
    const id = assessIdentity(sheet({ assets: [{ kind: 'otro', value: 'https://www.google.com/maps?cid=123456' }] }), research(noWeb)) as OkIdentity;
    const ev = evidencedInput(research({ ...noWeb, input: { sector: 'Inventado por la IA', descripcion: 'x', cif: 'B1', locales: [{ nombre: 'Otro', direccion: 'Otra calle' }] } }), id);
    expect(ev.fill.profile).toEqual({ sector: 'Gimnasio' });
    expect(ev.fill.locations).toEqual([{ name: 'Gimnasio Prueba Sitges', address: 'C/ Mayor 1, Sitges', phone: '+34 938 000 000' }]);
    expect(ev.fill.assets).toEqual([{ kind: 'otro', value: 'https://www.google.com/maps?cid=123456', label: 'Ficha de Google (Maps)' }]);
    expect(ev.review).toEqual(['cif']);
    expect(ev.omitted).toContain('descripcion');
  });
  it('phoneKey sin prefijo de España', () => {
    expect(phoneKey('+34 938 000 000')).toBe('938000000');
    expect(phoneKey('0034938000000')).toBe('938000000');
    expect(phoneKey('123')).toBeNull();
  });
});

describe('nameMatches: palabras enteras, nunca un trozo', () => {
  it('sin tildes ni espacios, también contra un dominio', () => {
    expect(nameMatches(['Sonido Fundamental'], 'SonidoFundamental Barcelona')).toBe(true);
    expect(nameMatches(['freedomwellness.es'], 'Freedom Wellness')).toBe(true);
    expect(nameMatches(['Gimnasio Prueba'], 'gimnasioprueba.example')).toBe(true);
    expect(nameMatches(['Solmar'], 'Restaurante Solmar Sitges')).toBe(true);
  });
  it('«Solmar» no es «Solmarina» (ni al revés); nombres cortos o distintos no casan', () => {
    expect(nameMatches(['Solmar'], 'Solmarina')).toBe(false);
    expect(nameMatches(['Solmar'], 'Hotel Solmarina Sitges')).toBe(false);
    expect(nameMatches(['Solmarina'], 'Solmar')).toBe(false);
    expect(nameMatches(['Solmar'], 'solmarina.example')).toBe(false);
    expect(nameMatches(['DYM'], 'Gym Sitges')).toBe(false);
    expect(nameMatches(['Gimnasio Prueba'], 'Gimnasio Otro')).toBe(false);
  });
});

describe('procedencia: enlaces oficiales de Maps y páginas que el motor leyó', () => {
  const id: OkIdentity = { ok: true, domain: 'gimnasioprueba.example', cids: ['123456'], via: 'x', google: [g()] };
  const leidas = ['https://gimnasioprueba.example/aviso-legal', 'https://sitges.gimnasioprueba.example/'];
  it('web: solo páginas de la web oficial leídas con éxito (la URL declarada por la IA no basta)', () => {
    expect(sourceOf('https://gimnasioprueba.example/aviso-legal', id, leidas)?.kind).toBe('web');
    expect(sourceOf('https://www.gimnasioprueba.example/aviso-legal/', id, leidas)?.kind).toBe('web');
    expect(sourceOf('https://sitges.gimnasioprueba.example/', id, leidas)?.kind).toBe('web');
    expect(sourceOf('https://gimnasioprueba.example/no-leida', id, leidas)).toBeNull();
    expect(sourceOf('https://directorio.example/gimnasio', id, ['https://directorio.example/gimnasio'])).toBeNull();
    expect(sourceOf('http://127.0.0.1/x', id, ['http://127.0.0.1/x'])).toBeNull();
    expect(sourceOf('https://user:pass@gimnasioprueba.example/', id, leidas)).toBeNull();
  });
  it('Google: solo hosts oficiales, https, ruta de Maps y un único cid comprobado', () => {
    expect(sourceOf('https://www.google.com/maps?cid=123456', id, [])?.kind).toBe('google');
    expect(sourceOf('https://maps.google.com/?cid=123456', id, [])?.kind).toBe('google');
    expect(sourceOf('https://www.google.es/maps?cid=123456', id, [])?.kind).toBe('google');
    expect(sourceOf('https://www.google.com/maps?cid=999', id, [])).toBeNull();
    expect(sourceOf('https://google.abc.es/maps?cid=123456', id, [])).toBeNull();
    expect(sourceOf('https://www.google.com.evil.es/maps?cid=123456', id, [])).toBeNull();
    expect(sourceOf('https://evilgoogle.com/maps?cid=123456', id, [])).toBeNull();
    expect(sourceOf('http://www.google.com/maps?cid=123456', id, [])).toBeNull();
    expect(sourceOf('https://www.google.com/search?cid=123456', id, [])).toBeNull();
    expect(sourceOf('https://www.google.com/maps?cid=123456&cid=999', id, [])).toBeNull();
    expect(sourceOf('https://www.google.com:8443/maps?cid=123456', id, [])).toBeNull();
    expect(mapsCid('https://www.google.com/maps?cid=12ab')).toBeNull();
  });
  it('solo campos descriptivos; lo sensible o interpretado queda para revisar a mano', () => {
    const r = research({
      input: { sector: 'Fitness', cif: 'B12345678', razon_social: 'GIMNASIO PRUEBA SL', notas: 'x', objetivos: 'y', publico: 'Adultos', zona: 'Sitges', descripcion: 'Resumen' },
      procedencia: { sector: 'https://www.google.com/maps?cid=123456', cif: 'https://gimnasioprueba.example/aviso-legal', razon_social: 'https://gimnasioprueba.example/aviso-legal', zona: 'https://directorio.example', descripcion: 'https://gimnasioprueba.example/aviso-legal' },
      leidas
    });
    const ev = evidencedInput(r, id);
    // El sector de Google es la categoría que vio el código, no el texto de la IA.
    expect(ev.fill.profile).toEqual({ sector: 'Gimnasio', summary: 'Resumen' });
    expect(ev.omitted.sort()).toEqual(['publico', 'zona']);
    expect(ev.review.sort()).toEqual(['cif', 'notas', 'objetivos', 'razon_social']);
  });
  it('un tipo de negocio que no está en la lista no entra', () => {
    const ev = evidencedInput(research({ input: { tipo_negocio: 'Cosa rara' }, procedencia: { tipo_negocio: leidas[0] }, leidas }), id);
    expect(ev.fill.profile).toEqual({});
    expect(ev.omitted).toEqual(['tipo_negocio']);
  });
  it('locales de Google = los que vio el código; webs: propia sí, Maps comprobado sí, redes solo si su fuente se leyó', () => {
    const r = research({
      input: {
        locales: [{ nombre: 'Inventado', direccion: 'Calle IA' }],
        activos: [
          { tipo: 'web', url: 'https://gimnasioprueba.example' },
          { tipo: 'web', url: 'https://otraweb.example' },
          { tipo: 'business_profile', url: 'https://www.google.com/maps?cid=123456' },
          { tipo: 'business_profile', url: 'https://www.google.com/maps?cid=777' },
          { tipo: 'business_profile', url: 'https://google.abc.es/maps?cid=123456' },
          { tipo: 'instagram', url: 'https://instagram.com/gimnasioprueba' }
        ]
      },
      procedencia: { locales: 'https://www.google.com/maps?cid=123456', activos: leidas[0] },
      leidas
    });
    const ev = evidencedInput(r, id);
    expect(ev.fill.locations).toEqual([{ name: 'Gimnasio Prueba Sitges', address: 'C/ Mayor 1, Sitges', phone: '+34 938 000 000' }]);
    expect(ev.fill.assets.map((a) => a.value)).toEqual(['https://gimnasioprueba.example', 'https://www.google.com/maps?cid=123456', 'https://instagram.com/gimnasioprueba']);
    expect(ev.omitted).toContain('activos');
    const noSocial = evidencedInput({ ...r, procedencia: { activos: 'https://gimnasioprueba.example/no-leida' } }, id);
    expect(noSocial.fill.assets.map((a) => a.kind)).not.toContain('instagram');
  });
});

describe('solo huecos (modo estricto de la vista manual)', () => {
  it('no sobrescribe, no añade a las notas, no propone alias', () => {
    const p = onlyEmpty({ negocio: 'Otro texto', sector: 'Fitness', notas: 'Más notas', alias: ['GP'] }, sheet(), { strict: true });
    expect(p).toEqual({ nombre: 'Gimnasio Prueba', sector: 'Fitness' });
  });
  it('las webs de la red interna o con credenciales nunca entran (también en la vista manual)', () => {
    const p = onlyEmpty({ activos: [{ tipo: 'web', url: 'http://10.0.0.5/admin' }, { tipo: 'web', url: 'http://localhost:3000' }, { tipo: 'web', url: 'https://a:b@gym.example' }, { tipo: 'web', url: 'https://gym.example' }] }, sheet());
    expect(p.activos?.map((a) => a.url)).toEqual(['https://gym.example']);
  });
});

describe('Agentes: evidencia anotada por el código', () => {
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
  it('el motor anota solo las lecturas web que salieron bien', () => {
    const urls = successfulFetchUrls([
      { type: 'text', text: 'x' },
      { type: 'web_fetch_tool_result', content: { type: 'web_fetch_result', url: 'https://gym.example/aviso-legal' } },
      { type: 'web_fetch_tool_result', content: { type: 'web_fetch_tool_result_error', error_code: 'url_not_accessible' } },
      { type: 'web_fetch_tool_result', content: { type: 'web_fetch_result', url: 'javascript:alert(1)' } },
      { type: 'server_tool_use', name: 'web_fetch', input: { url: 'https://declarada.example' } }
    ]);
    expect(urls).toEqual(['https://gym.example/aviso-legal']);
  });
  it('la investigación guarda las páginas leídas («leidas»)', () => {
    expect(readFileSync('lib/agentes/ficha-research.ts', 'utf8')).toMatch(/leidas = run\.fetchedUrls/);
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
    expect(readResearchResult({ input: {}, google: [{ titulo: 1, cid: 'abc' }, 'x'], identidad: { confirmada: 'true' }, leidas: ['https://a.example', 3] })).toMatchObject({
      google: [{ titulo: '', dominio: null, cid: null }],
      identidad: { confirmada: false },
      leidas: ['https://a.example']
    });
  });
});

// --- La vuelta del lote -----------------------------------------------------------------------------------------------------

const C = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
const payload = (over: Partial<BatchPayload> = {}): BatchPayload => ({ loteId: 'L1', clientIds: [C(1), C(2), C(3)], actor: 'Admin', userId: 1, maxUsd: 5, skipped: {}, step: 0, startedAt: '2026-12-16T10:00:00.000Z', ...over });
const child = (clientId: string, status: string, over: Partial<BatchChild> = {}): BatchChild => ({ id: `j-${clientId}`, clientId, status, settled: false, costUsd: null, ...over });

describe('planBatchStep', () => {
  it('lanza la primera ficha que falta, de una en una', () => {
    expect(planBatchStep(payload(), [], { cancelled: false, budgetOk: true }).launch).toBe(C(1));
    expect(planBatchStep(payload(), [child(C(1), 'en_curso')], { cancelled: false, budgetOk: true })).toMatchObject({ launch: null, finished: false });
  });
  it('pasa a la ficha las terminadas sin pasar y no relanza una ficha del lote', () => {
    const p = planBatchStep(payload(), [child(C(1), 'hecho', { costUsd: 0.3 }), child(C(2), 'hecho', { settled: true, costUsd: 0.3 })], { cancelled: false, budgetOk: true });
    expect(p.settle.map((c) => c.clientId)).toEqual([C(1)]);
    expect(p.launch).toBe(C(3));
  });
  it('se salta las omitidas y termina cuando no queda nada', () => {
    expect(planBatchStep(payload({ skipped: { [C(1)]: 'x', [C(2)]: 'y', [C(3)]: 'z' } }), [], { cancelled: false, budgetOk: true })).toMatchObject({ launch: null, finished: true, stopReason: null });
  });
  it('para cuando lo prudente de una más no cabe en el presupuesto ESTIMADO', () => {
    const p = planBatchStep(payload({ maxUsd: 1 }), [child(C(1), 'hecho', { settled: true, costUsd: 0.5 })], { cancelled: false, budgetOk: true });
    expect(p).toMatchObject({ launch: null, finished: true, stopReason: expect.stringMatching(/presupuesto estimado/) });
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

describe('reintento: sin duplicados y con estimación', () => {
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
  it('presupuesto estimado del reintento: lo prudente por ficha, dentro de los límites', () => {
    expect(retryBudget(1)).toBe(1);
    expect(retryBudget(3)).toBe(2);
    expect(retryBudget(100)).toBe(15);
  });
});

describe('servicios internos de ClickUp: fiables y responsable claro', () => {
  const s = (tasks: number, who: number) => ({ key: 'seo', label: 'SEO', tasks, responsible: { id: 'u1', name: 'Ana' }, responsibleTasks: who });
  it('pocas tareas → no fiable; ya en la ficha → no se propone', () => {
    expect(judgeService(s(2, 2), false)).toMatchObject({ reliable: false });
    expect(judgeService(s(10, 9), true)).toMatchObject({ reliable: false, note: 'Ya está en la ficha.' });
  });
  it('responsable solo si lleva la mayoría clara; si no, sin responsable', () => {
    expect(judgeService(s(10, 7), false)).toMatchObject({ reliable: true, responsible: { id: 'u1' }, note: null });
    expect(judgeService(s(10, 4), false)).toMatchObject({ reliable: true, responsible: null, note: expect.stringMatching(/dudoso/) });
  });
});

function fakeDeps(state: { children: { id: string; clientId: string; status: string; result: Record<string, unknown> | null; lastError: string | null }[]; cancelled?: boolean; budget?: boolean; launch?: Record<string, string>; cancelOnLaunch?: boolean }) {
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
      if (state.cancelOnLaunch) return { cancelled: true };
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
  it('cancelado justo al lanzar: no se omite la ficha (no se encoló) y la vuelta siguiente termina', async () => {
    const { deps, calls } = fakeDeps({ children: [], cancelOnLaunch: true });
    await runBatchStep(payload(), deps);
    expect(calls.scheduled[0]).toMatchObject({ delay: 1, skipped: {} });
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
  it('parsePayload acota el presupuesto y las fichas', () => {
    expect(parsePayload({ loteId: 'L', clientIds: [C(1), 'no-es-uuid', 7], maxUsd: 999, step: 2 })).toMatchObject({ clientIds: [C(1)], maxUsd: 15, step: 2, userId: null });
  });
});

describe('arquitectura, permisos y pantalla', () => {
  const batchSrc = readFileSync('lib/operaciones/client-batch.ts', 'utf8');
  const ui = readFileSync('app/(dashboard)/dashboard/clientes/fichas-batch.tsx', 'utf8');
  it('Operaciones no importa el módulo Agentes', () => {
    for (const f of ['lib/operaciones/client-batch.ts', 'lib/operaciones/client-batch-rules.ts', 'lib/operaciones/client-batch-actions.ts', 'lib/operaciones/client-batch-services.ts']) expect(readFileSync(f, 'utf8')).not.toMatch(/from '@\/lib\/agentes/);
  });
  it('todas las acciones del lote son de administración', () => {
    const src = readFileSync('lib/operaciones/client-batch-actions.ts', 'utf8');
    const exported = [...src.matchAll(/export async function (\w+)/g)].map((m) => m[1]);
    expect(exported.length).toBe(6);
    for (const name of exported) {
      const body = src.slice(src.indexOf(`export async function ${name}`));
      expect(body.slice(0, 400), name).toMatch(/requirePermission\('admin'\)/);
    }
  });
  it('completar servicios exige confirmación explícita', () => {
    expect(readFileSync('lib/operaciones/client-batch-actions.ts', 'utf8')).toMatch(/confirm: z\.literal\(true\)/);
  });
  it('abrir Clientes no lanza nada ni llama a ClickUp: la página solo lee el lote', () => {
    const page = readFileSync('app/(dashboard)/dashboard/clientes/page.tsx', 'utf8');
    expect(page).not.toMatch(/startBatch|enqueue|startFichasBatchAction|clickupEvidence|buildClientProposals/);
    expect(page).toMatch(/getBatchView/);
  });
  it('lo que viene de la web nunca toca servicios, contrato ni rutas manuales de escritura', () => {
    expect(batchSrc).not.toMatch(/servicios:|opsClientServices|withContract|applyClientPlan|planClientChange|updateCoreClient|saveLocation|saveAsset/);
    expect(batchSrc).toMatch(/fillClientGaps\(/);
    const svc = readFileSync('lib/operaciones/client-batch-services.ts', 'utf8');
    expect(svc).not.toMatch(/contract|monthlyFee|enqueue|runAutomation|client-research|servicesRemove|delete\(/);
  });
  it('pasar a la ficha, encolar y cancelar comparten el candado del lote', () => {
    expect(batchSrc.match(/await batchLock\(tx, tenantId\)/g)?.length ?? 0).toBeGreaterThanOrEqual(5);
  });
  it('pantalla: nada preseleccionado, presupuesto ESTIMADO, aviso de autoguardado y reintento confirmado', () => {
    expect(ui).not.toMatch(/Tope de gasto|Hasta \$\{/);
    expect(ui).toMatch(/Presupuesto estimado/);
    expect(ui).toMatch(/la última puede superarlo/);
    expect(ui).toMatch(/se guardará solo en los huecos/);
    expect(ui).toMatch(/confirming === 'reintentar'/);
    expect(ui).not.toMatch(/setSelected\(new Set\(rec/);
  });
  it('confirmaciones: coste previsto aparte del presupuesto indicado; el reintento no enseña un falso límite', () => {
    const lanzar = ui.slice(ui.indexOf('aria-label="Confirmar lote"'), ui.indexOf('Sí, lanzar'));
    expect(lanzar).toMatch(/Coste previsto: ~\{usd\(Math\.min\(count, fits\) \* limits\.estUsd\)\}/);
    expect(lanzar).toMatch(/Presupuesto indicado: \{usd\(cap\)\}/);
    const reintento = ui.slice(ui.indexOf('aria-label="Confirmar reintento"'), ui.indexOf('Sí, reintentar'));
    expect(reintento).toMatch(/Coste previsto: ~\{usd\(retryCount \* limits\.estUsd\)\}/);
    expect(reintento).not.toMatch(/estimateFor|retryBudget|Presupuesto/);
    expect(readFileSync('app/(dashboard)/dashboard/clientes/client-proposals.tsx', 'utf8')).not.toMatch(/ficha\(s\)/);
  });
  it('texto inicial corto (panel del lote y aviso de ClickUp)', () => {
    const strip = (s: string) => s.replace(/\{[^}]*\}/g, ' x ').replace(/\s+/g, ' ').trim();
    const words = (s: string) => strip(s).split(' ').filter(Boolean).length;
    const proposals = readFileSync('app/(dashboard)/dashboard/clientes/client-proposals.tsx', 'utf8');
    const head = (src: string) => [...src.matchAll(/<(?:p|h2)[^>]*>([^<]+)<\/(?:p|h2)>/g)].slice(0, 2).map((m) => m[1]).join(' ');
    expect(words(head(ui)) + words(head(proposals))).toBeLessThan(35);
  });
});
