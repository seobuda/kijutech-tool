// ADS-17-PIPELINES (17 dic 2026): embudos nativos de GoHighLevel para precargar la configuración de etapas.
// Todo con datos sintéticos y una red falsa: ninguna prueba habla con GoHighLevel. Se comprueba el orden real de las
// etapas (position), varios embudos por subcuenta, que no se inventan etapas, que no salen token, subcuenta ni datos de
// contactos, el aislamiento por cuenta y cliente, el permiso de administración y que nada escribe ni se automatiza.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { eq, inArray } from 'drizzle-orm';

const h = vi.hoisted(() => ({ allowed: new Set<string>(), asked: [] as string[], tenantId: '' }));

vi.mock('@/lib/auth/permissions', () => {
  class PermissionError extends Error {}
  return {
    PermissionError,
    requirePermission: vi.fn(async (p: string) => {
      h.asked.push(p);
      if (!h.allowed.has(p)) throw new PermissionError('No tienes permiso para esta acción');
      return { id: 1, tenantId: h.tenantId, name: 'Persona de prueba', email: 'prueba@kijutech.test' };
    })
  };
});

import { db } from '@/lib/db/drizzle';
import { clientConnections, clients, tenants } from '@/lib/db/schema';
import { encrypt } from '@/lib/ai/encryption';
import {
  fetchGhlPipelines,
  GHL_PIPELINES_HOST,
  GHL_PIPELINES_PATH,
  listGhlPipelines,
  parseGhlPipelineList,
  PIPELINE_LIMITS,
  PipelinesError,
  type PipelinesFetch
} from '@/lib/ads/stages/pipelines';
import { listGhlPipelinesAction } from '@/lib/ads/stages/pipeline-actions';

const ROOT = process.cwd();
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// Captura el fallo esperado (unknown) y exige que sea un PipelinesError antes de leer userMessage y message.
async function pipelinesFailure(p: Promise<unknown>): Promise<PipelinesError> {
  let caught: unknown;
  try {
    await p;
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(PipelinesError);
  if (!(caught instanceof PipelinesError)) throw new Error('Se esperaba un PipelinesError');
  return caught;
}

const FAKE_TOKEN = 'pit-sintetico-0000-TOKEN-NO-REAL';
const LOC = 'LocSintetica0001';
const FAKE_EMAIL = 'persona.sintetica@ejemplo.test';
const FAKE_PHONE = '+34600000000';

// Respuesta sintética de «Get Pipelines» con ruido: campos extra, PII que no debe pasar, etapas desordenadas.
const PIPELINES = {
  pipelines: [
    {
      id: 'pipe-ventas',
      name: 'Ventas',
      locationId: LOC,
      dateAdded: '2026-01-01T00:00:00Z',
      owner: { email: FAKE_EMAIL, phone: FAKE_PHONE },
      stages: [
        { id: 'st-ganado', name: 'Ganado', position: 3, contact: FAKE_EMAIL },
        { id: 'st-nuevo', name: 'Nuevo', position: 0 },
        { id: 'st-cita', name: 'Cita', position: '2' },
        { id: 'st-cual', name: 'Cualificado', position: 1 }
      ]
    },
    { id: 'pipe-vacio', name: 'Embudo sin etapas', stages: [] },
    { id: 'pipe-reformas', name: 'Reformas', stages: [{ id: 'r-b', name: 'B', position: 5 }, { id: 'r-a', name: 'A', position: 1 }] }
  ],
  traceId: 'trace-sintetico'
};

type Call = { url: URL; method: string; auth: string | undefined };
function fakeNet(answer: (u: URL, i: number) => { status: number; body?: unknown; badJson?: boolean }) {
  const calls: Call[] = [];
  const fetcher: PipelinesFetch = async (url, init) => {
    const u = new URL(url);
    calls.push({ url: u, method: init.method, auth: init.headers.Authorization });
    const a = answer(u, calls.length);
    return {
      status: a.status,
      ok: a.status >= 200 && a.status < 300,
      json: async () => {
        if (a.badJson) throw new SyntaxError(`Unexpected token ${FAKE_TOKEN}`);
        return a.body ?? {};
      }
    };
  };
  return { calls, fetcher };
}
const okNet = () => fakeNet(() => ({ status: 200, body: PIPELINES }));

// --- Pieza pura ---------------------------------------------------------------------------------------------------------

describe('embudos: lectura del cuerpo de GoHighLevel', () => {
  it('varios embudos en el orden de GoHighLevel y etapas por position', () => {
    const r = parseGhlPipelineList(PIPELINES);
    expect(r.truncated).toBe(false);
    expect(r.pipelines).toEqual([
      {
        id: 'pipe-ventas',
        name: 'Ventas',
        steps: [
          { id: 'st-nuevo', label: 'Nuevo' },
          { id: 'st-cual', label: 'Cualificado' },
          { id: 'st-cita', label: 'Cita' },
          { id: 'st-ganado', label: 'Ganado' }
        ]
      },
      { id: 'pipe-vacio', name: 'Embudo sin etapas', steps: [] },
      { id: 'pipe-reformas', name: 'Reformas', steps: [{ id: 'r-a', label: 'A' }, { id: 'r-b', label: 'B' }] }
    ]);
  });

  it('solo pasan IDs y nombres: ni subcuenta, ni fechas, ni datos de contactos', () => {
    const json = JSON.stringify(parseGhlPipelineList(PIPELINES));
    for (const x of [LOC, FAKE_EMAIL, FAKE_PHONE, 'dateAdded', 'trace-sintetico', 'position', 'owner']) expect(json).not.toContain(x);
  });

  it('no inventa etapas: sin `stages` o con basura, el embudo queda con la lista vacía', () => {
    const r = parseGhlPipelineList({ pipelines: [{ id: 'p1', name: 'Uno' }, { id: 'p2', name: 'Dos', stages: 'nada' }, { id: 'p3', name: 'Tres', stages: [null, 7, { name: 'sin id' }] }] });
    expect(r.pipelines.map((p) => p.steps)).toEqual([[], [], []]);
  });

  it('etapas sin position van al final en su orden; empates conservan el orden original', () => {
    const r = parseGhlPipelineList({ pipelines: [{ id: 'p', name: 'P', stages: [{ id: 'x', name: 'X' }, { id: 'b', name: 'B', position: 1 }, { id: 'y', name: 'Y', position: 'abc' }, { id: 'a', name: 'A', position: 1 }, { id: 'c', name: 'C', position: -1 }] }] });
    expect(r.pipelines[0].steps.map((s) => s.id)).toEqual(['c', 'b', 'a', 'x', 'y']);
  });

  it('descarta IDs no válidos o repetidos y limpia nombres', () => {
    const long = 'L'.repeat(200);
    const r = parseGhlPipelineList({
      pipelines: [
        { id: '', name: 'Sin id', stages: [] },
        { id: 'x'.repeat(PIPELINE_LIMITS.maxIdLength + 1), name: 'Id enorme', stages: [] },
        { id: 'p\u0000mal', name: 'Id con control', stages: [] },
        { id: 'p1', name: '  Ventas\n\t2026  ', stages: [{ id: 's1', name: '', position: 0 }, { id: 's1', name: 'Duplicada', position: 1 }, { id: 's2', name: long, position: 2 }] },
        { id: 'p1', name: 'Embudo repetido', stages: [] },
        { id: 'p2', name: null, stages: [] }
      ]
    });
    expect(r.pipelines.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(r.pipelines[0].name).toBe('Ventas 2026');
    expect(r.pipelines[0].steps).toEqual([{ id: 's1', label: 'Etapa 1' }, { id: 's2', label: 'L'.repeat(PIPELINE_LIMITS.maxLabelLength) }]);
    expect(r.pipelines[1].name).toBe('Embudo sin nombre');
  });

  it('respeta los límites y avisa de que ha cortado', () => {
    const many = { pipelines: Array.from({ length: PIPELINE_LIMITS.maxPipelines + 5 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, stages: [] })) };
    const a = parseGhlPipelineList(many);
    expect(a.pipelines).toHaveLength(PIPELINE_LIMITS.maxPipelines);
    expect(a.truncated).toBe(true);
    const steps = { pipelines: [{ id: 'p', name: 'P', stages: Array.from({ length: PIPELINE_LIMITS.maxSteps + 3 }, (_, i) => ({ id: `s${i}`, name: `S${i}`, position: i })) }] };
    const b = parseGhlPipelineList(steps);
    expect(b.pipelines[0].steps).toHaveLength(PIPELINE_LIMITS.maxSteps);
    expect(b.truncated).toBe(true);
  });

  it('entradas sin forma: lista vacía sin lanzar', () => {
    for (const raw of [null, undefined, 'texto', 42, [], {}, { pipelines: null }, { pipelines: {} }]) expect(parseGhlPipelineList(raw)).toEqual({ pipelines: [], truncated: false });
  });
});

// --- Red (falsa) ----------------------------------------------------------------------------------------------------------

describe('embudos: llamada a GoHighLevel', () => {
  it('un único GET a la ruta fija con la subcuenta y el token como cabecera', async () => {
    const net = okNet();
    await fetchGhlPipelines(FAKE_TOKEN, LOC, { fetcher: net.fetcher });
    expect(net.calls).toHaveLength(1);
    const c = net.calls[0];
    expect(c.method).toBe('GET');
    expect(`${c.url.origin}${c.url.pathname}`).toBe(`${GHL_PIPELINES_HOST}${GHL_PIPELINES_PATH}`);
    expect([...c.url.searchParams.entries()]).toEqual([['locationId', LOC]]);
    expect(c.auth).toBe(`Bearer ${FAKE_TOKEN}`);
    expect(c.url.toString()).not.toContain(FAKE_TOKEN);
  });

  it('una subcuenta guardada con forma extraña no llega a la red', async () => {
    const net = okNet();
    const err = await fetchGhlPipelines(FAKE_TOKEN, 'loc&x=1', { fetcher: net.fetcher }).catch((e) => e);
    expect(err).toBeInstanceOf(PipelinesError);
    expect(net.calls).toHaveLength(0);
  });

  it('ante un 429 espera y reintenta; tras tres reintentos se rinde', async () => {
    const waits: number[] = [];
    const net = fakeNet((_, i) => (i === 1 ? { status: 429 } : { status: 200, body: PIPELINES }));
    await fetchGhlPipelines(FAKE_TOKEN, LOC, { fetcher: net.fetcher, sleep: async (ms) => void waits.push(ms) });
    expect(waits).toEqual([11_000]);
    const always = fakeNet(() => ({ status: 429 }));
    const err = await pipelinesFailure(fetchGhlPipelines(FAKE_TOKEN, LOC, { fetcher: always.fetcher, sleep: async () => {} }));
    expect(always.calls).toHaveLength(4);
    expect(err.userMessage).toBe('GoHighLevel respondió 429.');
  });

  it('401/403: explica el permiso que falta sin pedirlo; 500, red caída y JSON roto: genéricos sin cuerpo ni token', async () => {
    for (const status of [401, 403]) {
      const e = await pipelinesFailure(fetchGhlPipelines(FAKE_TOKEN, LOC, { fetcher: fakeNet(() => ({ status })).fetcher }));
      expect(e.userMessage).toMatch(/opportunities\.readonly/);
    }
    const boom = await pipelinesFailure(fetchGhlPipelines(FAKE_TOKEN, LOC, { fetcher: fakeNet(() => ({ status: 500, body: { detail: FAKE_EMAIL } })).fetcher }));
    expect(boom.userMessage).toBe('GoHighLevel respondió 500.');
    const down = await pipelinesFailure(fetchGhlPipelines(FAKE_TOKEN, LOC, { fetcher: async () => Promise.reject(new Error(`ECONNRESET ${FAKE_TOKEN}`)) }));
    expect(down.userMessage).toBe('No se pudo hablar con GoHighLevel.');
    const bad = await pipelinesFailure(fetchGhlPipelines(FAKE_TOKEN, LOC, { fetcher: fakeNet(() => ({ status: 200, badJson: true })).fetcher }));
    expect(bad.userMessage).toBe('GoHighLevel devolvió una respuesta ilegible.');
    for (const e of [boom, down, bad]) expect(`${e.message} ${e.userMessage}`).not.toMatch(new RegExp(`${FAKE_TOKEN}|${FAKE_EMAIL}`));
  });
});

// --- Con la base de datos real: aislamiento, sin escrituras ---------------------------------------------------------------

describe('embudos: punto de entrada con la base de datos (cuentas de prueba)', () => {
  const SLUGS = ['prueba-ads17-pipelines-a', 'prueba-ads17-pipelines-b'];
  let tA = '';
  let tB = '';
  let cA = '';
  let cA2 = '';
  let cA3 = '';
  const cleanup = async () => {
    const ts = await db.select({ id: tenants.id }).from(tenants).where(inArray(tenants.slug, SLUGS));
    if (ts.length) await db.delete(tenants).where(inArray(tenants.id, ts.map((t) => t.id)));
  };
  const connOf = async (clientId: string) => {
    const [c] = await db.select({ status: clientConnections.status, lastError: clientConnections.lastError, updatedAt: clientConnections.updatedAt, detail: clientConnections.detail }).from(clientConnections).where(eq(clientConnections.clientId, clientId));
    return c;
  };

  beforeAll(async () => {
    await cleanup();
    const [a] = await db.insert(tenants).values({ name: 'Prueba ADS-17 embudos A', slug: SLUGS[0] }).returning();
    const [b] = await db.insert(tenants).values({ name: 'Prueba ADS-17 embudos B', slug: SLUGS[1] }).returning();
    tA = a.id;
    tB = b.id;
    const [c1] = await db.insert(clients).values({ tenantId: tA, name: 'Cliente sintético con CRM' }).returning();
    const [c2] = await db.insert(clients).values({ tenantId: tA, name: 'Cliente sintético sin CRM' }).returning();
    const [c3] = await db.insert(clients).values({ tenantId: tA, name: 'Cliente sintético con token ilegible' }).returning();
    cA = c1.id;
    cA2 = c2.id;
    cA3 = c3.id;
    const { encrypted, iv } = encrypt(FAKE_TOKEN);
    await db.insert(clientConnections).values({ tenantId: tA, clientId: cA, kind: 'gohighlevel', externalId: LOC, secretEncrypted: encrypted, secretIv: iv, status: 'ok' });
    await db.insert(clientConnections).values({ tenantId: tA, clientId: cA3, kind: 'gohighlevel', externalId: LOC, secretEncrypted: 'no-es-cifrado', secretIv: iv, status: 'ok' });
  });
  afterAll(cleanup);

  it('otra cuenta no puede leer el cliente ni usar su token', async () => {
    const net = okNet();
    const r = await listGhlPipelines(tB, cA, { fetcher: net.fetcher });
    expect(r.ok).toBe(false);
    expect(net.calls).toHaveLength(0);
  });

  it('cliente sin GoHighLevel, id no válido o vacío: error claro sin llamar a nadie', async () => {
    const net = okNet();
    const a = await listGhlPipelines(tA, cA2, { fetcher: net.fetcher });
    expect(a).toEqual({ ok: false, error: expect.stringMatching(/no tiene GoHighLevel conectado/) });
    expect(await listGhlPipelines(tA, '../otro', { fetcher: net.fetcher })).toEqual({ ok: false, error: 'Cliente no encontrado.' });
    expect(await listGhlPipelines('', cA, { fetcher: net.fetcher })).toEqual({ ok: false, error: 'Cliente no encontrado.' });
    expect(net.calls).toHaveLength(0);
  });

  it('token guardado ilegible: error sin llamar a la red', async () => {
    const net = okNet();
    expect(await listGhlPipelines(tA, cA3, { fetcher: net.fetcher })).toEqual({ ok: false, error: 'No se pudo leer el token guardado de GoHighLevel.' });
    expect(net.calls).toHaveLength(0);
  });

  it('con su cuenta: reutiliza el token guardado sin devolverlo y no escribe nada', async () => {
    const before = await connOf(cA);
    const net = okNet();
    const r = await listGhlPipelines(tA, cA, { fetcher: net.fetcher });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pipelines.map((p) => p.id)).toEqual(['pipe-ventas', 'pipe-vacio', 'pipe-reformas']);
    expect(net.calls.every((c) => c.auth === `Bearer ${FAKE_TOKEN}` && c.method === 'GET')).toBe(true);
    const json = JSON.stringify(r);
    for (const x of [FAKE_TOKEN, LOC, FAKE_EMAIL, FAKE_PHONE]) expect(json).not.toContain(x);
    expect(await connOf(cA)).toEqual(before);
  });

  it('sin permiso de oportunidades: lo explica y no marca la conexión como rota', async () => {
    const before = await connOf(cA);
    const r = await listGhlPipelines(tA, cA, { fetcher: fakeNet(() => ({ status: 403 })).fetcher });
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/opportunities\.readonly/) });
    expect(await connOf(cA)).toEqual(before);
  });

  describe('acción de administración', () => {
    const realFetch = globalThis.fetch;
    let net = okNet();
    beforeEach(() => {
      h.allowed.clear();
      h.asked.length = 0;
      h.tenantId = tA;
      net = okNet();
      vi.stubGlobal('fetch', (url: string, init: Parameters<PipelinesFetch>[1]) => net.fetcher(url, init));
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      expect(globalThis.fetch).toBe(realFetch);
    });

    it('pide `admin` antes de nada: lector y editor no llegan a la base de datos ni a la red', async () => {
      h.allowed = new Set(['view', 'edit']);
      expect(await listGhlPipelinesAction(cA)).toEqual({ ok: false, error: 'No tienes permiso para esta acción' });
      expect(h.asked).toEqual(['admin']);
      expect(net.calls).toHaveLength(0);
    });

    it('valida el id del cliente antes de tocar datos', async () => {
      h.allowed = new Set(['admin']);
      for (const bad of ['x', '../otro', '', null as unknown as string, 42 as unknown as string]) expect(await listGhlPipelinesAction(bad)).toEqual({ ok: false, error: 'Cliente no encontrado' });
      expect(net.calls).toHaveLength(0);
    });

    it('un administrador recibe embudos y etapas con el contrato exacto, sin secretos', async () => {
      h.allowed = new Set(['admin']);
      const r = await listGhlPipelinesAction(cA);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.pipelines[0]).toEqual({ id: 'pipe-ventas', name: 'Ventas', steps: [{ id: 'st-nuevo', label: 'Nuevo' }, { id: 'st-cual', label: 'Cualificado' }, { id: 'st-cita', label: 'Cita' }, { id: 'st-ganado', label: 'Ganado' }] });
      for (const p of r.pipelines) {
        expect(Object.keys(p).sort()).toEqual(['id', 'name', 'steps']);
        for (const s of p.steps) expect(Object.keys(s).sort()).toEqual(['id', 'label']);
      }
      expect(Object.keys(r).sort()).toEqual(['ok', 'pipelines']);
      for (const x of [FAKE_TOKEN, LOC, FAKE_EMAIL]) expect(JSON.stringify(r)).not.toContain(x);
      expect(net.calls).toHaveLength(1);
    });

    it('un administrador de otra cuenta no ve el cliente', async () => {
      h.allowed = new Set(['admin']);
      h.tenantId = tB;
      expect((await listGhlPipelinesAction(cA)).ok).toBe(false);
      expect(net.calls).toHaveLength(0);
    });

    it('un fallo interno llega genérico, sin detalle técnico', async () => {
      h.allowed = new Set(['admin']);
      h.tenantId = 'no-es-un-uuid';
      const r = await listGhlPipelinesAction(cA);
      expect(r).toEqual({ ok: false, error: 'No se pudieron leer los embudos de GoHighLevel' });
      expect(net.calls).toHaveLength(0);
    });
  });
});

// --- Barreras sobre el código -----------------------------------------------------------------------------------------------

/**
 * Quita los comentarios para contar llamadas en el CÓDIGO (un comentario que cita `fetch(` no es una llamada). Conservador:
 * solo quita líneas de comentario y comentarios finales precedidos de espacio, así «https://» dentro de un texto se queda.
 */
function codeOnly(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .filter((l) => !/^\s*\/\//.test(l))
    .map((l) => l.replace(/\s\/\/.*$/, ''))
    .join('\n');
}
const fetchCalls = (src: string) => [...codeOnly(src).matchAll(/(?<![\w.])fetch\(/g)].length;

describe('embudos: el contador de llamadas de las barreras', () => {
  it('no cuenta comentarios pero sí cada llamada real, también dos en la misma línea', () => {
    expect(fetchCalls('// usa `fetch(` una vez\n/* fetch( */\nconst a = 1; // fetch(x)')).toBe(0);
    expect(fetchCalls("const f = (u) => fetch(u);\nconst g = () => fetch('https://x.test/a');")).toBe(2);
    expect(fetchCalls('fetch(a); fetch(b);')).toBe(2);
    expect(fetchCalls('globalThis.fetch(a); myfetch(b);')).toBe(0);
    expect(codeOnly("const u = 'https://services.example.test/x';")).toContain('https://services.example.test/x');
  });
});

describe('embudos: barreras sobre el código', () => {
  const lib = read('lib/ads/stages/pipelines.ts');
  const act = read('lib/ads/stages/pipeline-actions.ts');

  it('la lectura es server-only, con un único fetch, solo GET y sin escrituras ni tareas', () => {
    expect(lib.startsWith("import 'server-only';")).toBe(true);
    expect(fetchCalls(lib)).toBe(1);
    // La única llamada vive dentro de fetchGhlPipelines (host y ruta fijos), no en otra función del archivo.
    const body = codeOnly(lib).split(/export async function fetchGhlPipelines\(/)[1] ?? '';
    expect(fetchCalls(body.split(/\nexport /)[0])).toBe(1);
    expect(codeOnly(lib)).not.toMatch(/globalThis\.fetch|\.fetch\(/);
    expect(lib).not.toMatch(/method:\s*['"](POST|PUT|PATCH|DELETE)['"]/);
    for (const src of [lib, act]) {
      expect(src).not.toMatch(/\.(insert|update|delete)\(|db\.execute|ensureSchedule|registerJobKind|registerProcess|encrypt\(|revalidatePath|process\.env/);
      expect(src).not.toMatch(/@\/lib\/core\/connections['"]|lib\/ads\/(writes|client)['"]|googleapis/);
      expect(src).not.toMatch(/console\.(log|error|warn)\([^)]*token/i);
    }
  });

  it('la acción es «use server», solo exporta la acción y comprueba `admin` antes de leer', () => {
    expect(act.startsWith("'use server';")).toBe(true);
    const exported = [...act.matchAll(/^export\s+(?:async\s+)?(\w+)\s+(\w+)/gm)].map((m) => `${m[1]} ${m[2]}`);
    expect(exported).toEqual(['function listGhlPipelinesAction']);
    expect(act.indexOf("requirePermission('admin')")).toBeGreaterThan(-1);
    expect(act.indexOf("requirePermission('admin')")).toBeLessThan(act.indexOf('listGhlPipelines(user'));
  });

  it('el índice de la carpeta (apto para la pantalla) no expone la lectura server-only', () => {
    expect(read('lib/ads/stages/index.ts')).not.toMatch(/stages\/pipelines['"]/);
  });
});
