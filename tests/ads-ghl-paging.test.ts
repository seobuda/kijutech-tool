// ADS-17-GHL (17 dic 2026): paginación de leads de GoHighLevel con punto de control. Regresión: al llegar a 30 páginas con
// `nextPage` la descarga daba éxito y avanzaba `lastSyncAt`, y los envíos de la página 31 en adelante se perdían. Cubre las
// reglas puras (ventana, cursor, paso siguiente, sin bucles) y, con la base de datos del contenedor y un `fetch` falso
// (ninguna petición sale de verdad; datos sintéticos que se borran al terminar): retomar sin huecos, cambio de subcuenta a
// mitad, fallo de sumidero, error de red a mitad, API que no avanza y aislamiento entre clientes y cuentas.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientConnections, clientLeads, clients, tenants } from '@/lib/db/schema';
import { connectGoHighLevel, syncClientLeads } from '@/lib/core/connections';
import { registerLeadSink } from '@/lib/core/capabilities';
import {
  GHL_LEADS_MAX_PAGES,
  GHL_LEADS_PAGES_PER_RUN,
  makeLeadsCursor,
  nextLeadsStep,
  planLeadsWindow,
  readLeadsCursor,
  readLeadsPage,
  type GhlLeadsCursor,
  type GhlLeadsStep
} from '@/lib/core/leads-rules';

const LOC = 'a'.repeat(32);
const NOW = new Date('2026-12-17T10:00:00.000Z');

describe('Paginación de leads: reglas puras', () => {
  it('regresión: la página 30 con nextPage NO da la ventana por terminada, deja punto de control en la 31', () => {
    expect(nextLeadsStep(30, GHL_LEADS_PAGES_PER_RUN, 100, 31)).toEqual({ kind: 'checkpoint', page: 31 });
    expect(nextLeadsStep(29, 29, 100, 30)).toEqual({ kind: 'next', page: 30 });
  });

  it('termina sin nextPage o con nextPage nulo/0/false (también con la última página vacía)', () => {
    for (const n of [null, undefined, 0, false]) expect(nextLeadsStep(3, 3, 100, n)).toEqual({ kind: 'done' });
    expect(nextLeadsStep(3, 3, 0, null)).toEqual({ kind: 'done' });
  });

  it('regresión ADS-17-CURSOR: una página vacía con nextPage que sigue NO cierra la ventana, queda atascada', () => {
    expect(nextLeadsStep(3, 3, 0, 4)).toEqual({ kind: 'stuck', reason: expect.stringMatching(/vacía/) });
    expect(nextLeadsStep(1, 1, 0, 2).kind).toBe('stuck');
    expect(nextLeadsStep(3, 3, Number.NaN, 4).kind).toBe('stuck');
  });

  it('readLeadsPage: una respuesta 200 inesperada no se convierte en vacía', () => {
    // Regresión: antes cualquiera de estas daba «0 envíos» y cerraba la ventana avanzando lastSyncAt.
    for (const bad of [null, undefined, 'texto', 42, [], {}, { data: [] }, { submissions: 'x' }, { submissions: null }, { submissions: {} }]) {
      expect(readLeadsPage(bad, 1).ok, JSON.stringify(bad)).toBe(false);
    }
    // Más envíos de los pedidos, o meta que no es un objeto.
    expect(readLeadsPage({ submissions: new Array(3).fill({}), meta: { nextPage: null } }, 1, 2).ok).toBe(false);
    expect(readLeadsPage({ submissions: [], meta: [] }, 1).ok).toBe(false);
    expect(readLeadsPage({ submissions: [], meta: 'fin' }, 1).ok).toBe(false);
    // Página o límite no válidos.
    expect(readLeadsPage({ submissions: [], meta: {} }, 0).ok).toBe(false);
    expect(readLeadsPage({ submissions: [], meta: {} }, 1, 0).ok).toBe(false);
  });

  it('readLeadsPage: sin meta, una página llena es ambigua y se rechaza; una corta es la última', () => {
    expect(readLeadsPage({ submissions: [{}, {}] }, 1, 2).ok).toBe(false);
    expect(readLeadsPage({ submissions: [{}] }, 1, 2)).toEqual({ ok: true, submissions: [{}], nextPage: null, total: null });
    expect(readLeadsPage({ submissions: [], meta: null }, 1, 2)).toMatchObject({ ok: true, nextPage: null });
  });

  it('regresión ADS-17-CURSOR: página llena con meta {} o total no válido y sin nextPage se rechaza igual que sin meta', () => {
    for (const meta of [{}, { total: '50' }, { total: 1.5 }, { total: -1 }, { total: null }, { otro: 1 }]) {
      expect(readLeadsPage({ submissions: [{}, {}], meta }, 1, 2).ok, JSON.stringify(meta)).toBe(false);
    }
    // Una página corta con meta {} sí es la última; con nextPage explícito o un total válido la página llena se interpreta.
    expect(readLeadsPage({ submissions: [{}], meta: {} }, 1, 2)).toMatchObject({ ok: true, nextPage: null, total: null });
    expect(readLeadsPage({ submissions: [{}, {}], meta: { nextPage: null } }, 1, 2)).toMatchObject({ ok: true, nextPage: null });
    expect(readLeadsPage({ submissions: [{}, {}], meta: { nextPage: 2 } }, 1, 2)).toMatchObject({ ok: true, nextPage: 2 });
    expect(readLeadsPage({ submissions: [{}, {}], meta: { total: 2 } }, 1, 2)).toMatchObject({ ok: true, nextPage: null, total: 2 });
    expect(readLeadsPage({ submissions: [{}, {}], meta: { total: 5 } }, 1, 2).ok).toBe(false);
  });

  it('readLeadsPage: nextPage debe ser un entero positivo (número o texto numérico)', () => {
    for (const n of ['abc', -1, 1.5, '2.5', {}, [], true, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(readLeadsPage({ submissions: [{}], meta: { nextPage: n } }, 1).ok, String(n)).toBe(false);
    }
    expect(readLeadsPage({ submissions: [{}], meta: { nextPage: '2' } }, 1)).toMatchObject({ ok: true, nextPage: 2 });
    expect(readLeadsPage({ submissions: [{}], meta: { nextPage: 2 } }, 1)).toMatchObject({ ok: true, nextPage: 2 });
    for (const n of [null, undefined, 0, false]) expect(readLeadsPage({ submissions: [{}], meta: { nextPage: n } }, 1)).toMatchObject({ ok: true, nextPage: null });
    // Que avance y que la página no venga vacía lo decide nextLeadsStep (atascada con cursor), no un error.
    const same = readLeadsPage({ submissions: [{}], meta: { nextPage: 1 } }, 1);
    expect(same).toMatchObject({ ok: true, nextPage: 1 });
    expect(nextLeadsStep(1, 1, 1, 1).kind).toBe('stuck');
  });

  it('readLeadsPage: si dice que no hay más pero el total no se alcanza, es incoherente', () => {
    expect(readLeadsPage({ submissions: [{}, {}], meta: { nextPage: null, total: 50 } }, 1, 100).ok).toBe(false);
    // Página 3 de 2 en 2: 4 previos + 1 = 5 < 6.
    expect(readLeadsPage({ submissions: [{}], meta: { nextPage: null, total: 6 } }, 3, 2).ok).toBe(false);
    expect(readLeadsPage({ submissions: [{}], meta: { nextPage: null, total: 5 } }, 3, 2)).toMatchObject({ ok: true, total: 5 });
    // Con nextPage el total no se usa para cortar; un total no entero se ignora.
    expect(readLeadsPage({ submissions: [{}, {}], meta: { nextPage: 2, total: 500 } }, 1, 2)).toMatchObject({ ok: true, nextPage: 2, total: 500 });
    expect(readLeadsPage({ submissions: [{}], meta: { nextPage: null, total: '50' } }, 1, 2)).toMatchObject({ ok: true, total: null });
  });

  it('readLeadsPage: los motivos no repiten datos de la respuesta', () => {
    const pii = { submissions: 'persona@correo.test token-secreto LOCSECRETA01', meta: { nextPage: 'contacto-1' } };
    const r = readLeadsPage(pii, 1);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toMatch(/persona@|token-secreto|LOCSECRETA|contacto-/);
    const r2 = readLeadsPage({ submissions: [{}], meta: { nextPage: 'contacto-1' } }, 1);
    expect(JSON.stringify(r2)).not.toMatch(/contacto-/);
  });

  it('una API que no avanza o una ventana sin fin se marca atascada en vez de buclear', () => {
    expect(nextLeadsStep(5, 5, 100, 5).kind).toBe('stuck');
    expect(nextLeadsStep(5, 5, 100, 2).kind).toBe('stuck');
    expect(nextLeadsStep(GHL_LEADS_MAX_PAGES, 10, 100, GHL_LEADS_MAX_PAGES + 1).kind).toBe('stuck');
    // Un nextPage no numérico pero «verdadero» no se usa como número: se pide la página siguiente.
    expect(nextLeadsStep(2, 2, 100, 'abc')).toEqual({ kind: 'next', page: 3 });
  });

  it('ventana nueva: desde la última descarga − 2 días (35 días la primera) hasta mañana, empezando en la 1', () => {
    expect(planLeadsWindow(null, null, NOW)).toMatchObject({ from: '2026-11-12', to: '2026-12-18', startPage: 1, resumed: false, sinkFailed: false });
    expect(planLeadsWindow(null, new Date('2026-12-10T08:00:00Z'), NOW)).toMatchObject({ from: '2026-12-08', to: '2026-12-18', startPage: 1 });
    // Una fecha futura (reloj desajustado) no achica la ventana: se trata como primera vez.
    expect(planLeadsWindow(null, new Date('2027-01-10T00:00:00Z'), NOW).from).toBe('2026-11-12');
  });

  it('con cursor retoma la MISMA ventana una página antes (solape) y conserva el fallo de sumidero', () => {
    const w0 = planLeadsWindow(null, null, new Date('2026-12-15T09:00:00Z'));
    const cursor = makeLeadsCursor(LOC, w0, 31, true);
    const back = readLeadsCursor({ leadsCursor: JSON.parse(JSON.stringify(cursor)) }, LOC);
    expect(back).toEqual(cursor);
    const w = planLeadsWindow(back, new Date('2026-12-16T00:00:00Z'), NOW);
    expect(w).toMatchObject({ from: w0.from, to: w0.to, startPage: 30, resumed: true, sinkFailed: true });
    expect(w.startedAt.toISOString()).toBe('2026-12-15T09:00:00.000Z');
  });

  it('descarta cursores de otra subcuenta/cliente o mal formados', () => {
    const good: GhlLeadsCursor = { v: 1, loc: LOC, from: '2026-12-01', to: '2026-12-18', page: 31, startedAt: NOW.toISOString(), sinkFailed: false };
    expect(readLeadsCursor({ leadsCursor: good }, 'b'.repeat(32))).toBeNull();
    expect(readLeadsCursor({ leadsCursor: { ...good, page: 1 } }, LOC)).toBeNull();
    expect(readLeadsCursor({ leadsCursor: { ...good, page: 2.5 } }, LOC)).toBeNull();
    expect(readLeadsCursor({ leadsCursor: { ...good, page: GHL_LEADS_MAX_PAGES + 5 } }, LOC)).toBeNull();
    expect(readLeadsCursor({ leadsCursor: { ...good, from: '2026-12-20' } }, LOC)).toBeNull();
    expect(readLeadsCursor({ leadsCursor: { ...good, from: '1 dic' } }, LOC)).toBeNull();
    expect(readLeadsCursor({ leadsCursor: { ...good, startedAt: 'ayer' } }, LOC)).toBeNull();
    expect(readLeadsCursor({ leadsCursor: { ...good, v: 2 } }, LOC)).toBeNull();
    expect(readLeadsCursor({ leadsCursor: 'x' }, LOC)).toBeNull();
    expect(readLeadsCursor(null, LOC)).toBeNull();
    expect(readLeadsCursor({ leadsCursor: good }, 'NO-HEX')).toBeNull();
  });

  it('simulación pura: 75 páginas en tandas de 30 se leen todas, sin huecos, y termina', () => {
    const total = 75;
    const seen = new Set<number>();
    let cursor: GhlLeadsCursor | null = null;
    let runs = 0;
    for (; runs < 10; runs++) {
      const w = planLeadsWindow(cursor, null, NOW);
      let page = w.startPage;
      let n = 0;
      let step: GhlLeadsStep;
      for (;;) {
        n++;
        seen.add(page);
        step = nextLeadsStep(page, n, 100, page < total ? page + 1 : null);
        if (step.kind !== 'next') break;
        page = step.page;
      }
      if (step.kind === 'done') break;
      if (step.kind !== 'checkpoint') throw new Error(`paso inesperado: ${step.kind}`);
      cursor = makeLeadsCursor(LOC, w, step.page, false);
    }
    expect(runs).toBe(2);
    expect([...seen].sort((a, b) => a - b)).toEqual(Array.from({ length: total }, (_, i) => i + 1));
  });
});

// --- Base de datos con GoHighLevel falso ------------------------------------------------------------------------------

const SLUG_A = 'prueba-ghl-paginacion-a';
const SLUG_B = 'prueba-ghl-paginacion-b';
const GHL_HOST = 'https://services.leadconnectorhq.com';
const PER_PAGE = 2;

// badPage/badBody: esa página responde 200 con un cuerpo inesperado. emptyAt: esa página llega vacía pero con nextPage.
// total: meta.total que anuncia la API (puede no cuadrar con lo que entrega).
type Dataset = { pages: number; stuck?: boolean; failPage?: number; badPage?: number; badBody?: unknown; emptyAt?: number; total?: number };
const datasets = new Map<string, Dataset>();
const calls: string[] = [];
let onPage: ((loc: string, page: number) => Promise<void>) | null = null;
let sinkFails = false;
const sinkSeen: string[] = [];

async function fakeFetch(input: unknown): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  calls.push(url);
  if (!url.startsWith(`${GHL_HOST}/`)) throw new Error(`Petición inesperada fuera de GoHighLevel: ${url}`);
  const u = new URL(url);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  const loc = u.searchParams.get('locationId') ?? '';
  if (u.pathname === '/forms/') return json({ forms: [{ id: 'formpag1', name: 'Formulario sintético' }], total: 1 });
  if (u.pathname === '/forms/submissions') {
    const ds = datasets.get(loc);
    const page = Number(u.searchParams.get('page'));
    if (onPage) await onPage(loc, page);
    if (!ds) return json({ submissions: [], meta: { nextPage: null } });
    if (ds.failPage === page) return json({}, 500);
    if (ds.badPage === page) return json(ds.badBody);
    const subs =
      page >= 1 && page <= ds.pages && ds.emptyAt !== page
        ? Array.from({ length: PER_PAGE }, (_, i) => ({
            id: `${loc}-p${page}-${i}`,
            formId: 'formpag1',
            contactId: `contacto-${page}-${i}`,
            email: 'persona@correo.test',
            createdAt: new Date(Date.now() - 3_600_000).toISOString(),
            others: { eventData: { source: 'Organic Search', page: { url: 'https://web.ejemplo/landing' } } }
          }))
        : [];
    const nextPage = ds.stuck ? page : page < ds.pages ? page + 1 : null;
    return json({ submissions: subs, meta: { nextPage, ...(ds.total == null ? {} : { total: ds.total }) } });
  }
  return new Response('{}', { status: 404 });
}

const conn = async (tenantId: string, clientId: string) =>
  (await db.select().from(clientConnections).where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.clientId, clientId), eq(clientConnections.kind, 'gohighlevel'))))[0];
const leadIds = async (clientId: string) => (await db.select({ e: clientLeads.externalId }).from(clientLeads).where(eq(clientLeads.clientId, clientId))).map((r) => r.e).sort();
const expected = (loc: string, from: number, to: number) => {
  const out: string[] = [];
  for (let p = from; p <= to; p++) for (let i = 0; i < PER_PAGE; i++) out.push(`${loc}-p${p}-${i}`);
  return out.sort();
};

describe('Paginación de leads con punto de control (base de datos)', () => {
  let tA = '';
  let tB = '';
  let c1 = '';
  let c2 = '';
  let c3 = '';
  let c4 = '';
  let c5 = '';
  let cB = '';
  const SINK = 'prueba-paginacion';

  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG_A));
    await db.delete(tenants).where(eq(tenants.slug, SLUG_B));
  };

  beforeAll(async () => {
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    await cleanup();
    tA = (await db.insert(tenants).values({ name: 'Prueba paginación A', slug: SLUG_A }).returning())[0].id;
    tB = (await db.insert(tenants).values({ name: 'Prueba paginación B', slug: SLUG_B }).returning())[0].id;
    [c1, c2, c3, c4, c5] = await Promise.all(['Largo', 'Cambio', 'Sumidero', 'Atascado', 'Incoherente'].map(async (n) => (await db.insert(clients).values({ tenantId: tA, name: `Cliente ${n}` }).returning())[0].id));
    cB = (await db.insert(clients).values({ tenantId: tB, name: 'Cliente otra cuenta' }).returning())[0].id;
    registerLeadSink(SINK, async (_t, _c, items) => {
      if (sinkFails) throw new Error('sumidero sintético caído');
      sinkSeen.push(...items.map((i) => i.externalId));
    });
  });

  afterAll(async () => {
    (globalThis as unknown as { __kijuLeadSinks?: Map<string, unknown> }).__kijuLeadSinks?.delete(SINK);
    vi.unstubAllGlobals();
    await cleanup();
  });

  it('regresión: 35 páginas → la primera pasada queda «parcial» sin avanzar la fecha; la segunda completa sin huecos', async () => {
    datasets.set('LOCPAGLARGO01', { pages: 35 });
    await connectGoHighLevel(tA, c1, { locationId: 'LOCPAGLARGO01', token: 'token-sintetico-pag-0001' }, 'prueba');
    const before = Date.now();
    const r1 = await syncClientLeads(tA, c1);
    const afterFirst = Date.now();
    expect(r1).toMatchObject({ state: 'parcial', complete: false, pages: GHL_LEADS_PAGES_PER_RUN });
    const k1 = await conn(tA, c1);
    expect(k1.lastSyncAt).toBeNull();
    expect(k1.status).toBe('ok');
    expect(k1.lastError).toMatch(/a medias/);
    expect((k1.detail as { leadsCursor?: { page: number } }).leadsCursor?.page).toBe(31);
    expect(await leadIds(c1)).toEqual(expected('LOCPAGLARGO01', 1, 30));

    const subCalls = () => calls.filter((c) => c.includes('/forms/submissions') && c.includes('LOCPAGLARGO01'));
    const firstWindow = new URL(subCalls()[0]);
    const n0 = subCalls().length;
    const r2 = await syncClientLeads(tA, c1);
    expect(r2).toMatchObject({ state: 'completo', complete: true });
    const resumed = subCalls().slice(n0).map((c) => new URL(c));
    // Retoma la MISMA ventana, con una página de solape (30) y hasta la 35.
    expect(resumed.map((u) => Number(u.searchParams.get('page')))).toEqual([30, 31, 32, 33, 34, 35]);
    for (const u of resumed) {
      expect(u.searchParams.get('startAt')).toBe(firstWindow.searchParams.get('startAt'));
      expect(u.searchParams.get('endAt')).toBe(firstWindow.searchParams.get('endAt'));
    }
    expect(await leadIds(c1)).toEqual(expected('LOCPAGLARGO01', 1, 35));
    const k2 = await conn(tA, c1);
    expect((k2.detail as Record<string, unknown>).leadsCursor).toBeUndefined();
    expect(k2.lastError).toBeNull();
    // La fecha avanza a cuando EMPEZÓ la ventana, no a ahora.
    expect(k2.lastSyncAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(k2.lastSyncAt!.getTime()).toBeLessThanOrEqual(afterFirst);
    // Ni el cursor ni el estado llevan el id de la subcuenta, el token o datos del contacto.
    const detail = JSON.stringify(k2.detail) + JSON.stringify(k1.detail);
    expect(detail).not.toMatch(/LOCPAGLARGO01|token-sintetico|persona@correo|contacto-/);
  });

  it('un error de red a mitad conserva el cursor y la siguiente pasada retoma sin saltarse nada', async () => {
    datasets.set('LOCPAGLARGO01', { pages: 70, failPage: 40 });
    // Fuerza una ventana nueva: desde lastSyncAt − 2 días.
    const r1 = await syncClientLeads(tA, c1);
    expect(r1.state).toBe('parcial');
    await expect(syncClientLeads(tA, c1)).rejects.toThrow();
    const k = await conn(tA, c1);
    expect(k.status).toBe('error');
    expect((k.detail as { leadsCursor?: { page: number } }).leadsCursor?.page).toBe(31);
    datasets.set('LOCPAGLARGO01', { pages: 70 });
    expect((await syncClientLeads(tA, c1)).state).toBe('parcial');
    expect((await syncClientLeads(tA, c1)).state).toBe('completo');
    expect(await leadIds(c1)).toEqual(expected('LOCPAGLARGO01', 1, 70));
  });

  it('cambiar de subcuenta a mitad cancela: no mezcla páginas, ni guarda cursor, fecha ni formularios viejos', async () => {
    datasets.set('LOCPAGVIEJA01', { pages: 10 });
    datasets.set('LOCPAGNUEVA01', { pages: 1 });
    await connectGoHighLevel(tA, c2, { locationId: 'LOCPAGVIEJA01', token: 'token-sintetico-pag-0002' }, 'prueba');
    onPage = async (loc, page) => {
      if (loc === 'LOCPAGVIEJA01' && page === 3) {
        onPage = null;
        await connectGoHighLevel(tA, c2, { locationId: 'LOCPAGNUEVA01', token: 'token-sintetico-pag-0003' }, 'prueba');
      }
    };
    const r = await syncClientLeads(tA, c2);
    onPage = null;
    expect(r).toMatchObject({ state: 'cancelado', complete: false });
    // Solo las 2 páginas leídas antes del cambio; la 3 (ya de la conexión vieja) no se guarda.
    expect(await leadIds(c2)).toEqual(expected('LOCPAGVIEJA01', 1, 2));
    const k = await conn(tA, c2);
    expect(k.externalId).toBe('LOCPAGNUEVA01');
    expect(k.lastSyncAt).toBeNull();
    expect(k.status).toBe('ok');
    expect((k.detail as Record<string, unknown>).leadsCursor).toBeUndefined();
    // La nueva subcuenta descarga su propia ventana completa.
    expect((await syncClientLeads(tA, c2)).state).toBe('completo');
    expect((await leadIds(c2)).filter((e) => e.startsWith('LOCPAGNUEVA01'))).toEqual(expected('LOCPAGNUEVA01', 1, 1));
  });

  it('un cursor de otra subcuenta se descarta (empieza en la página 1)', async () => {
    const k = await conn(tA, c2);
    const foreign = { v: 1, loc: 'f'.repeat(32), from: '2026-01-01', to: '2026-01-02', page: 9, startedAt: new Date().toISOString(), sinkFailed: false };
    await db.update(clientConnections).set({ detail: { ...(k.detail as object), leadsCursor: foreign } }).where(eq(clientConnections.id, k.id));
    const n0 = calls.length;
    expect((await syncClientLeads(tA, c2)).state).toBe('completo');
    const first = calls.slice(n0).find((c) => c.includes('/forms/submissions'))!;
    expect(new URL(first).searchParams.get('page')).toBe('1');
    expect(new URL(first).searchParams.get('startAt')).not.toBe('2026-01-01');
  });

  it('si un sumidero falla la descarga queda «incompleta» y no avanza la fecha; al arreglarse, completa', async () => {
    datasets.set('LOCPAGSUMID01', { pages: 3 });
    await connectGoHighLevel(tA, c3, { locationId: 'LOCPAGSUMID01', token: 'token-sintetico-pag-0004' }, 'prueba');
    sinkFails = true;
    const r1 = await syncClientLeads(tA, c3);
    sinkFails = false;
    expect(r1).toMatchObject({ state: 'incompleto', complete: false });
    const k1 = await conn(tA, c3);
    expect(k1.lastSyncAt).toBeNull();
    expect(k1.lastError).toMatch(/consumidor/);
    expect((k1.detail as { leadsSync?: { state: string } }).leadsSync?.state).toBe('incompleto');
    // Los leads del núcleo sí se guardan (el núcleo no depende del sumidero).
    expect(await leadIds(c3)).toEqual(expected('LOCPAGSUMID01', 1, 3));
    const r2 = await syncClientLeads(tA, c3);
    expect(r2.state).toBe('completo');
    expect(sinkSeen.filter((e) => e.startsWith('LOCPAGSUMID01')).sort()).toEqual(expected('LOCPAGSUMID01', 1, 3));
    expect((await conn(tA, c3)).lastSyncAt).not.toBeNull();
  });

  it('un fallo de sumidero en una tanda anterior se arrastra por el cursor hasta el final de la ventana', async () => {
    datasets.set('LOCPAGSUMID01', { pages: 33 });
    sinkFails = true;
    const before = (await conn(tA, c3)).lastSyncAt;
    expect((await syncClientLeads(tA, c3)).state).toBe('parcial');
    sinkFails = false;
    expect((await syncClientLeads(tA, c3)).state).toBe('incompleto');
    expect((await conn(tA, c3)).lastSyncAt?.getTime()).toBe(before?.getTime());
  });

  it('una API que repite la misma página se marca «atascada» sin bucle ni avance de fecha', async () => {
    datasets.set('LOCPAGATASC01', { pages: 5, stuck: true });
    await connectGoHighLevel(tA, c4, { locationId: 'LOCPAGATASC01', token: 'token-sintetico-pag-0005' }, 'prueba');
    const n0 = calls.length;
    const r = await syncClientLeads(tA, c4);
    expect(r).toMatchObject({ state: 'atascado', complete: false, pages: 1 });
    expect(calls.length - n0).toBeLessThan(5);
    const k = await conn(tA, c4);
    expect(k.status).toBe('error');
    expect(k.lastSyncAt).toBeNull();
    expect(k.lastError).toMatch(/no avanza/);
  });

  // --- ADS-17-CURSOR: respuestas 200 inesperadas o incoherentes fallan cerradas ---

  const cursorPage = (k: { detail: unknown }) => (k.detail as { leadsCursor?: { page: number } }).leadsCursor?.page;
  const noLeak = (k: { lastError: string | null; detail: unknown }) => expect(`${k.lastError} ${JSON.stringify(k.detail)}`).not.toMatch(/LOCPAGINCOH01|token-sintetico|persona@correo|contacto-/);

  it('regresión: una respuesta 200 sin lista en mitad de la primera tanda falla cerrada (ni cierra ventana ni avanza fecha)', async () => {
    datasets.set('LOCPAGINCOH01', { pages: 35, badPage: 5, badBody: { data: [], meta: { nextPage: 6 } } });
    await connectGoHighLevel(tA, c5, { locationId: 'LOCPAGINCOH01', token: 'token-sintetico-pag-0006' }, 'prueba');
    await expect(syncClientLeads(tA, c5)).rejects.toThrow();
    const k = await conn(tA, c5);
    expect(k.status).toBe('error');
    expect(k.lastSyncAt).toBeNull();
    expect(k.lastError).toMatch(/incompleta o incoherente/);
    expect(cursorPage(k)).toBeUndefined();
    // Lo leído antes del fallo se guarda (idempotente); la página mala no aporta nada.
    expect(await leadIds(c5)).toEqual(expected('LOCPAGINCOH01', 1, 4));
    noLeak(k);
  });

  it('regresión: una respuesta 200 inesperada al retomar conserva el cursor y la fecha; al arreglarse completa sin huecos', async () => {
    datasets.set('LOCPAGINCOH01', { pages: 35 });
    expect((await syncClientLeads(tA, c5)).state).toBe('parcial');
    expect(cursorPage(await conn(tA, c5))).toBe(31);
    for (const badBody of [{ submissions: 'x', meta: { nextPage: 33 } }, [], { submissions: new Array(101).fill({}), meta: { nextPage: 33 } }, { submissions: [], meta: 'sigue' }, { submissions: [{ id: 'z' }], meta: { nextPage: 'abc' } }, { submissions: new Array(100).fill({}), meta: {} }, { submissions: new Array(100).fill({}), meta: { total: '500' } }]) {
      datasets.set('LOCPAGINCOH01', { pages: 35, badPage: 32, badBody });
      await expect(syncClientLeads(tA, c5), JSON.stringify(badBody).slice(0, 60)).rejects.toThrow();
      const k = await conn(tA, c5);
      expect(k.status).toBe('error');
      expect(k.lastSyncAt).toBeNull();
      expect(cursorPage(k)).toBe(31);
      noLeak(k);
    }
    datasets.set('LOCPAGINCOH01', { pages: 35 });
    expect((await syncClientLeads(tA, c5)).state).toBe('completo');
    expect(await leadIds(c5)).toEqual(expected('LOCPAGINCOH01', 1, 35));
    const k = await conn(tA, c5);
    expect(k.lastSyncAt).not.toBeNull();
    expect(cursorPage(k)).toBeUndefined();
  });

  it('regresión: una página vacía con nextPage que sigue queda «atascada» con cursor, sin avanzar la fecha', async () => {
    const before = (await conn(tA, c5)).lastSyncAt;
    datasets.set('LOCPAGINCOH01', { pages: 5, emptyAt: 3 });
    const r = await syncClientLeads(tA, c5);
    expect(r).toMatchObject({ state: 'atascado', complete: false, pages: 3 });
    const k = await conn(tA, c5);
    expect(k.status).toBe('error');
    expect(k.lastError).toMatch(/vacía/);
    expect(k.lastSyncAt?.getTime()).toBe(before?.getTime());
    expect(cursorPage(k)).toBe(3);
    noLeak(k);
    // Al normalizarse la API, retoma desde la página 2 de la MISMA ventana y llega al final.
    const n0 = calls.length;
    datasets.set('LOCPAGINCOH01', { pages: 5 });
    expect((await syncClientLeads(tA, c5)).state).toBe('completo');
    const pagesAsked = calls.slice(n0).filter((c) => c.includes('/forms/submissions') && c.includes('LOCPAGINCOH01')).map((c) => Number(new URL(c).searchParams.get('page')));
    expect(pagesAsked).toEqual([2, 3, 4, 5]);
    expect((await conn(tA, c5)).lastSyncAt!.getTime()).toBeGreaterThan(before!.getTime());
  });

  it('regresión: si la API dice que no hay más pero su total no se alcanza, falla cerrada', async () => {
    const before = (await conn(tA, c5)).lastSyncAt;
    datasets.set('LOCPAGINCOH01', { pages: 1, total: 50 });
    await expect(syncClientLeads(tA, c5)).rejects.toThrow();
    const k = await conn(tA, c5);
    expect(k.status).toBe('error');
    expect(k.lastSyncAt?.getTime()).toBe(before?.getTime());
    noLeak(k);
    // Un total que cuadra no molesta.
    datasets.set('LOCPAGINCOH01', { pages: 1, total: PER_PAGE });
    expect((await syncClientLeads(tA, c5)).state).toBe('completo');
  });

  it('aislamiento: otra cuenta con el mismo cliente no descarga nada; cada cliente solo ve sus leads', async () => {
    expect(await syncClientLeads(tB, c1)).toMatchObject({ added: 0, pages: 0 });
    expect(await syncClientLeads(tB, cB)).toMatchObject({ added: 0, pages: 0 });
    const own = await db.select({ t: clientLeads.tenantId }).from(clientLeads).where(eq(clientLeads.clientId, c1));
    expect(own.every((r) => r.t === tA)).toBe(true);
    expect(await leadIds(cB)).toEqual([]);
  });

  it('todas las peticiones fueron a GoHighLevel falso y de solo lectura', () => {
    expect(calls.every((c) => c.startsWith(`${GHL_HOST}/forms/`))).toBe(true);
  });
});
