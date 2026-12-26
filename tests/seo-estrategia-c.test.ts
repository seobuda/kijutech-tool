// Estrategia SEO · pantallas (26 dic 2026): navegación, redirección, quién recibe costes y botones, y consultas agrupadas.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ReactElement } from 'react';
import { eq } from 'drizzle-orm';
import { renderToReadableStream } from 'react-dom/server.edge';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ tenant: '', perms: ['view'] as string[], activa: null as unknown, abierta: null as unknown, cambio: null as unknown, meta: null as unknown, notas: [] as unknown[], falla: false }));
vi.mock('@/lib/auth/permissions', async (orig) => {
  const m = await orig<typeof import('@/lib/auth/permissions')>();
  const user = () => ({ id: 1, tenantId: h.tenant, name: 'Prueba', email: 'x@kijutech.invalid' });
  const need = async (p: string) => { if (!h.perms.includes(p)) throw new Error('No autorizado'); return user(); };
  return { ...m, requirePermission: need, requirePagePermission: need, getUserIfAllowed: async (p: string) => (h.perms.includes(p) ? user() : null), checkPermission: async (p: string) => (h.perms.includes(p) ? { ok: true, user: user(), roles: [] } : { ok: false, error: 'No' }) };
});
vi.mock('next/cache', () => ({ revalidatePath: () => undefined, unstable_cache: (fn: () => unknown) => fn }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }), usePathname: () => '/', notFound: () => { throw new Error('404'); }, redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));
vi.mock('@/lib/core/usage', () => ({ logPageView: () => undefined }));
vi.mock('@/lib/seo/estrategia/seguimiento', async (orig) => ({ ...(await orig<object>()), getActive: async () => { if (h.falla) throw new Error('roto'); return h.activa; } }));
vi.mock('@/lib/seo/estrategia/propuesta', async (orig) => ({ ...(await orig<object>()), openProposal: async () => h.abierta, lastProposals: async () => [] }));
vi.mock('@/lib/seo/estrategia/cambio', async (orig) => ({ ...(await orig<object>()), openChange: async () => h.cambio }));
vi.mock('@/lib/seo/estrategia/objetivo', async (orig) => ({ ...(await orig<object>()), getGoal: async () => h.meta }));
vi.mock('@/lib/seo/estrategia/notas', async (orig) => ({ ...(await orig<object>()), listNotes: async () => h.notas }));

import { db } from '@/lib/db/drizzle';
import { clients, projects, seoCycles, seoStrategyAlerts, seoStrategyNotes, seoStrategyProposals, tenants, users, type ChangeDoc, type StrategyBet, type StrategyDoc } from '@/lib/db/schema';
import EstrategiaPage from '@/app/(dashboard)/dashboard/projects/[projectId]/estrategia/page';
import SeguimientoPage from '@/app/(dashboard)/dashboard/projects/[projectId]/estrategia/seguimiento/page';
import RumboPage from '@/app/(dashboard)/dashboard/projects/[projectId]/rumbo/page';
import { SECTIONS, SEO_GROUPS, sectionPath, type SeoSection } from '@/app/(dashboard)/dashboard/projects/[projectId]/seo-nav';
import { antesDespues, cambio, costeTotal, docFor, enumera, faltaPara, lunes, metaTexto } from '@/app/(dashboard)/dashboard/projects/[projectId]/estrategia/vista';
import { listClients, listPending, openQuestions } from '@/lib/seo/cartera/cartera';
import { clientState, strategyNow, strategyPhase, strategyState, weekOf, type StrategyFacts } from '@/lib/seo/cartera/rules';
import type { ActiveStrategy, ProposalView } from '@/lib/seo/estrategia/contrato';

const P = join('app', '(dashboard)', 'dashboard', 'projects', '[projectId]');
const bet = (x: Partial<StrategyBet> = {}): StrategyBet => ({ key: 'paginas_servicio', playbook: 'paginas_servicio_zona', params: {}, title: 'Cuatro páginas de servicio', why: 'Implantes no tiene página propia.', evidence: [{ text: '320 búsquedas al mes', source: 'DataForSEO' }], how: ['Escribir', 'Revisar', 'Publicar', 'Enlazar'], brainDoes: 'Borradores', personDoes: 'Revisar y publicar', checkedBy: 'Brain mira si está indexada', topics: [{ key: 't1', title: 'Implantes', keyword: 'implantes', topicKey: null, targetUrl: null, findingIds: [], why: '', week: null }], hours: 10, expect: { mode: 'posiciones', metric: 'posicion', low: 8, mid: 12, high: 15, unit: '', byDays: 90, text: 'Entrar en el top 15.', assumptions: [] }, signals: [{ metric: 'indexada', what: 'Páginas indexadas', byWeek: 6, min: 1 }], changeIf: 'No aparecen en la semana 10', masterItemId: null, carriedFrom: null, ...x });
const doc = (x: Partial<StrategyDoc> = {}): StrategyDoc => ({ schema: 1, name: 'Enero a marzo', startsOn: '2027-01-04', endsOn: '2027-04-04', months: 3, caseKey: 'estancada', caseWhy: 'Lleva seis meses igual', summary: 'Páginas de servicio primero.', goal: null, baseline: [{ key: 'clics', label: 'Visitas al mes', value: 120, unit: 'clics', asOf: '2026-12-22' }, { key: 'contactos', label: 'Contactos', value: null, unit: 'contactos', asOf: null, note: 'No se miden' }], bets: [bet()], spare: [], not: [{ title: 'Blog', reason: 'Primero los servicios' }], areas: [{ key: 'geo', label: 'Visibilidad en IA', state: 'sin_dato', decision: 'mantener', bet: null, reason: 'Se vigila', reopen: 'Haya pruebas' }], needs: [], risks: ['Acceso tardío'], changeIf: ['Nada indexado'], recommendations: [], hours: { monthly: 10, total: 30, bets: 10, reserve: 9, recommendations: 2 }, cost: { aiUsd: 1.23, dataUsd: 6.54, note: 'Coste secreto' }, learning: [], generatedAt: '2026-12-26T10:00:00Z', ...x });
const propuesta = (x: Partial<ProposalView> = {}): ProposalView => ({ id: randomUUID(), kind: 'inicial', status: 'pendiente', doc: doc(), change: null, decidedBy: null, decisionReason: null, decidedAt: null, createdAt: '2026-12-26T10:00:00Z', waitingStart: false, ...x });
const META = { objectiveId: randomUUID(), provisional: true, title: 'Más primeras visitas', kpiKey: 'ga4_keyEvents', baseline: 14, low: 18, target: 20, high: 22, dueOn: '2027-04-04' };
const activa = (): ActiveStrategy => ({ cycleId: randomUUID(), name: 'Enero a marzo', startsOn: '2027-01-04', endsOn: '2027-04-04', extendedUntil: null, week: 3, weeks: 13, versionN: 2, doc: doc({ goal: META }), reserve: { hours: 9, done: 2 }, now: [{ key: 'clics', label: 'Visitas al mes', value: 150, unit: 'clics', asOf: '2027-01-20' }], bets: [{ lineId: randomUUID(), key: 'paginas_servicio', title: 'Cuatro páginas de servicio', status: 'activa', hoursPlanned: 10, hoursDone: 2.5, hoursReal: null, answers: { data: { state: 'bien', text: 'Datos al día' }, done: { state: 'en_marcha', donePct: 25, doneItems: 1, items: 4, text: 'Una de cuatro' }, result: { state: 'pronto', text: 'Las páginas son nuevas', checkOn: '2027-03-01', meanwhile: 'Publica la siguiente' } }, signals: [], items: [{ id: randomUUID(), title: 'Página de ortodoncia', week: '2027-01-25', status: 'aprobado', hours: 2.5, keyword: 'ortodoncia' }], expect: bet().expect }] });

let A = '', B = '', userId = 0;
const ids: string[] = [];
beforeAll(async () => {
  const slug = `est-c-${randomUUID().slice(0, 8)}`;
  const [t] = await db.insert(tenants).values({ name: 'Pruebas estrategia C', slug }).returning();
  const [o] = await db.insert(tenants).values({ name: 'Otra cuenta C', slug: `${slug}-b` }).returning();
  A = h.tenant = t.id;
  B = o.id;
  const [u] = await db.insert(users).values({ tenantId: A, name: 'Prueba', email: `${slug}@kijutech.test`, passwordHash: 'x' }).returning();
  userId = u.id;
  for (const name of ['Uno', 'Dos', 'Tres', 'Cuatro']) {
    const [c] = await db.insert(clients).values({ tenantId: A, name }).returning();
    const [p] = await db.insert(projects).values({ tenantId: A, name: `SEO ${name}`, clientId: c.id, createdBy: u.id }).returning();
    ids.push(p.id);
  }
});
afterAll(async () => {
  if (!A) return;
  await db.delete(projects).where(eq(projects.tenantId, A));
  await db.delete(clients).where(eq(clients.tenantId, A));
  await db.delete(users).where(eq(users.id, userId));
  await db.delete(tenants).where(eq(tenants.id, A));
  await db.delete(tenants).where(eq(tenants.id, B));
});
beforeEach(() => { Object.assign(h, { tenant: A, perms: ['view'], activa: null, abierta: null, cambio: null, meta: null, notas: [], falla: false }); });

/** Lo que recibe el navegador, con los componentes asíncronos resueltos. */
async function pinta(el: Promise<ReactElement>): Promise<string> {
  const errores: unknown[] = [];
  const s = await renderToReadableStream(await el, { onError: (e: unknown) => { errores.push(e); } });
  await s.allReady;
  const html = await new Response(s).text();
  expect(errores).toEqual([]);
  return html.replace(/<!-- -->/g, '');
}
const ver = (q: { ver?: string } = {}) => pinta(EstrategiaPage({ params: Promise.resolve({ projectId: ids[0] }), searchParams: Promise.resolve(q) }));
const EDITOR = ['view', 'edit'];
const ADMIN = ['view', 'edit', 'admin'];

describe('navegación', () => {
  it('«Estrategia» es la segunda pestaña y sus apartados, los acordados; «Arreglos» está en «Qué hacer»', () => {
    expect(SEO_GROUPS[1]).toEqual({ key: 'estrategia', label: 'Estrategia' });
    const de = (g: string) => (Object.keys(SECTIONS) as SeoSection[]).filter((k) => SECTIONS[k].group === g && !('oculta' in SECTIONS[k])).map((k) => SECTIONS[k].label);
    expect(de('estrategia')).toEqual(['La estrategia', 'Seguimiento', 'Historial', 'Reseñas', 'Rumbo del año']);
    expect(de('tareas')).toEqual(['Qué hacer', 'Arreglos']);
    for (const k of ['estrategia', 'seguimiento', 'resenas', 'servicio', 'plan'] as SeoSection[]) expect(existsSync(join(P, sectionPath(k), 'page.tsx')), k).toBe(true);
  });
  it('la ruta antigua del plan lleva a la estrategia', async () => {
    await expect(RumboPage({ params: Promise.resolve({ projectId: ids[0] }) })).rejects.toThrow(`REDIRECT /dashboard/projects/${ids[0]}/estrategia`);
  });
  it('nada de la interfaz usa ya la autonomía de editores', () => {
    for (const f of [join(P, 'servicio', 'page.tsx'), join(P, 'servicio', 'servicio-panel.tsx'), 'app/(dashboard)/dashboard/seo/jefe/page.tsx']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/autonom/i);
  });
});

describe('la pantalla, según quién mira', () => {
  it('por decidir: un administrador ve coste y botones', async () => {
    Object.assign(h, { perms: ADMIN, abierta: propuesta(), meta: META });
    const html = await ver();
    expect(html).toContain('7,77 $');
    expect(html).toMatch(/>Aprobar<\/button>/);
    expect(html).toContain('Pedir cambios');
    expect(html).toContain('Ajustar temas');
    expect(html).toContain('Editar objetivo');
    expect(html).toContain('De 14 a 18-22');
    expect(html).toContain('Sin dato');
  });
  it('por decidir: a un editor no le llegan ni el coste ni los botones, pero sí la propuesta y las dudas', async () => {
    Object.assign(h, { perms: EDITOR, abierta: propuesta(), meta: META });
    const html = await ver();
    expect(html).toContain('Cuatro páginas de servicio');
    expect(html).toContain('Dejar una duda');
    for (const no of ['7,77', '1,23', '6,54', 'Coste', 'secreto', '>Aprobar<', 'Pedir cambios', '>Rechazar<', 'Ajustar temas', 'Editar objetivo']) expect(html, no).not.toContain(no);
  });
  it('sin objetivo no se puede aprobar y se dice por qué', async () => {
    Object.assign(h, { perms: ADMIN, abierta: propuesta() });
    const html = await ver();
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Aprobar</);
    expect(html).toContain('Falta el objetivo');
  });
  it('sin propuesta: vacío con acción y lo que falta; quien no es administrador no propone (el servidor tampoco le deja)', async () => {
    h.perms = ADMIN;
    const html = await ver();
    expect(html).toContain('Proponer estrategia');
    expect(html).toContain('las horas al mes');
    expect(html).toContain(`/dashboard/projects/${ids[0]}/edit`);
    h.perms = EDITOR;
    expect(await ver()).not.toContain('Proponer estrategia');
  });
  it('activa: qué toca, objetivo, tres respuestas y semana; sin coste para un editor', async () => {
    Object.assign(h, { perms: EDITOR, activa: activa() });
    const html = await ver();
    for (const si of ['semana 3 de 13', 'Esta semana', 'Página de ortodoncia', 'Más primeras visitas', 'Aún es pronto', 'Versión 2', 'empezó en 120']) expect(html, si).toContain(si);
    for (const no of ['1,23', '6,54', 'secreto', 'Cancelar la estrategia']) expect(html, no).not.toContain(no);
  });
  it('activa con la siguiente propuesta: se puede ver cada una', async () => {
    Object.assign(h, { perms: ADMIN, activa: activa(), abierta: propuesta({ kind: 'siguiente' }) });
    expect(await ver()).toContain('Siguiente, por decidir');
    expect(await ver({ ver: 'propuesta' })).toContain('Horas y decisión');
  });
  it('aprobada que espera su fecha: no se vuelve a decidir', async () => {
    Object.assign(h, { perms: ADMIN, abierta: propuesta({ status: 'aprobada', waitingStart: true }) });
    const html = await ver();
    expect(html).toContain('Empieza el');
    expect(html).not.toMatch(/>Aprobar<\/button>/);
  });
  it('cambio de apuesta: antes, después y descartado; solo decide un administrador', async () => {
    const c: ChangeDoc = { reason: 'Semana 10', what: 'Las páginas no aparecen en Google.', discarded: [{ cause: 'Temporada', result: 'La demanda sigue igual' }], from: bet(), to: bet({ title: 'Reforzar tres páginas', hours: 6 }), costHours: 2, tasksToFinish: [{ id: 'a', title: 'Terminar implantes' }], tasksToCancel: [{ id: 'b', title: 'Retirar blanqueamiento' }] };
    Object.assign(h, { perms: ADMIN, activa: activa(), cambio: propuesta({ kind: 'cambio', change: c }) });
    const html = await ver();
    for (const si of ['Reforzar tres páginas', 'Temporada', 'Retirar blanqueamiento', 'Aceptar el cambio', 'Seguir igual', '2 h de trabajo']) expect(html, si).toContain(si);
    h.perms = EDITOR;
    expect(await ver()).not.toContain('Aceptar el cambio');
  });
  it('si falla la carga lo dice y no lo confunde con «no hay estrategia»', async () => {
    h.falla = true;
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const html = await ver();
    log.mockRestore();
    expect(html).toContain('Reintentar');
    expect(html).not.toContain('Aún no hay estrategia');
  });
  it('dudas: contesta un administrador; el editor lee la respuesta', async () => {
    const nota = { id: randomUUID(), bet: null, body: '¿Por qué no el blog?', byName: 'Jesús', answer: null, answeredBy: null, createdAt: '2026-12-26T10:00:00Z', answeredAt: null };
    Object.assign(h, { perms: ADMIN, activa: activa(), notas: [nota] });
    expect(await ver()).toContain('Tu respuesta');
    h.perms = EDITOR;
    h.notas = [{ ...nota, answer: 'Primero los servicios', answeredBy: 'Enric' }];
    const html = await ver();
    expect(html).toContain('Primero los servicios');
    expect(html).not.toContain('Tu respuesta');
  });
  it('un proyecto de otra cuenta no existe', async () => {
    h.tenant = B;
    await expect(ver()).rejects.toThrow('404');
  });
  it('seguimiento: tres preguntas separadas, cuándo se sabrá y qué hacer mientras tanto; cambiar es de editor', async () => {
    Object.assign(h, { perms: EDITOR, activa: activa() });
    const pagina = () => pinta(SeguimientoPage({ params: Promise.resolve({ projectId: ids[0] }) }));
    const html = await pagina();
    for (const si of ['¿Hay datos fiables?', '¿Se ha hecho?', '¿Da resultado?', 'Se sabrá el', 'Publica la siguiente', 'Cambiar tema o semana', 'Lo que debe el cliente']) expect(html, si).toContain(si);
    h.perms = ['view'];
    expect(await pagina()).not.toContain('Cambiar tema o semana');
  });
});

describe('reglas de presentación', () => {
  it('el coste se quita del documento de quien no es administrador', () => {
    expect(docFor(doc(), false).cost).toEqual({ aiUsd: null, dataUsd: null, note: '' });
    expect(costeTotal(doc())).toBeCloseTo(7.77);
    expect(costeTotal(docFor(doc(), false))).toBeNull();
  });
  it('objetivo, cifras y semanas', () => {
    expect(metaTexto(META)).toBe('De 14 a 18-22');
    expect(metaTexto({ ...META, target: null })).toBeNull();
    const pos = { key: 'p', label: 'Posición', value: 14, unit: 'posicion' as const, asOf: null };
    expect(cambio(pos, { ...pos, value: 9 })?.tone).toBe('bien');
    expect(cambio(pos, { ...pos, value: null })).toBeNull();
    expect(lunes('2027-01-10')).toBe('2027-01-04');
    expect(lunes('2027-01-04')).toBe('2027-01-04');
    expect(enumera(['a', 'b', 'c'])).toBe('a, b y c');
    expect(faltaPara({ client: false, monthlyHours: null, web: false, searchConsole: false }).map((x) => x.key)).toEqual(['cliente', 'horas', 'web', 'search_console']);
    expect(faltaPara({ client: true, monthlyHours: 10, web: true, searchConsole: true })).toEqual([]);
  });
  it('antes y después: solo lo que cambia; si se retira, lo dice', () => {
    expect(antesDespues(bet(), bet({ hours: 6 })).map((x) => x.label)).toEqual(['Horas']);
    expect(antesDespues(bet(), null)[0].despues).toBe('Se retira');
  });
});

describe('estado de la estrategia de cada cliente', () => {
  const f: StrategyFacts = { cycle: { startsOn: '2027-01-04', endsOn: '2027-04-04', extendedUntil: null }, proposal: null, change: false, waitingFrom: null, alerts: 0, grave: 0 };
  it('un solo estado: manda lo que espera a dirección', () => {
    expect(weekOf('2027-01-04', '2027-04-04', '2027-01-20')).toEqual({ week: 3, weeks: 13 });
    expect(strategyState(f, '2027-01-20')).toMatchObject({ key: 'activa', label: 'Semana 3 de 13', tone: 'bien' });
    expect(strategyState({ ...f, change: true, proposal: 'siguiente' }, '2027-01-20').key).toBe('cambio');
    expect(strategyState({ ...f, proposal: 'siguiente' }, '2027-01-20').key).toBe('por_decidir');
    expect(strategyState(f, '2027-04-10').key).toBe('prorroga');
    expect(strategyState({ ...f, cycle: null, waitingFrom: '2027-01-04' }, '2027-01-01').key).toBe('espera');
    expect(strategyState({ ...f, cycle: null }, '2027-01-01').key).toBe('sin');
  });
  it('en Clientes pesa menos que un problema grave', () => {
    const c = { open: 0, late: 0, minutes: 0, critical: 0, toApprove: 0, plan: 'aprobado' as const, trendPct: null, noData: false, strategy: strategyState({ ...f, proposal: 'siguiente' }, '2027-01-20') };
    expect(clientState(c).label).toBe('Estrategia por decidir');
    expect(clientState({ ...c, critical: 1 }).label).toBe('1 problema grave');
  });
  it('«Ahora» no pide decidir a quien no decide', () => {
    const s = strategyState({ ...f, proposal: 'inicial', cycle: null }, '2027-01-20');
    const fase = strategyPhase({ key: 'contenido', status: 'pendiente', note: 'x' } as Parameters<typeof strategyPhase>[0], s);
    expect(fase).toMatchObject({ status: 'te_toca', note: 'Decide la estrategia propuesta' });
    const l = [{ key: 'fase:contenido', text: fase.note, tone: 'accion' as const, href: '/x' }];
    expect(strategyNow(s, true, '/b', l)[0]).toMatchObject({ text: 'Decide la estrategia propuesta', href: '/b/estrategia?ver=propuesta' });
    expect(strategyNow(s, false, '/b', l)[0]).toMatchObject({ tone: 'info', text: 'Estrategia propuesta, pendiente de dirección' });
  });

  it('Clientes y Supervisión: mismo número de consultas con uno que con cuatro, y nada de otra cuenta', async () => {
    const [cy] = await db.insert(seoCycles).values({ tenantId: A, projectId: ids[1], seq: 1, name: 'T1', startsOn: '2026-12-07', endsOn: '2099-03-07', status: 'activo' }).returning();
    await db.insert(seoStrategyProposals).values([
      { tenantId: A, projectId: ids[0], kind: 'inicial', startsOn: '2027-01-04', doc: doc() },
      { tenantId: A, projectId: ids[1], kind: 'cambio', startsOn: '2027-01-04', doc: doc(), baseCycleId: cy.id, change: { reason: 'r', what: 'w', discarded: [], from: bet(), to: null, costHours: 0, tasksToFinish: [], tasksToCancel: [] } }
    ]);
    await db.insert(seoStrategyAlerts).values({ tenantId: A, projectId: ids[1], kind: 'caida', dedupeKey: 'x', severity: 'grave', title: 'Caída', detail: 'd' });
    await db.insert(seoStrategyNotes).values([{ tenantId: A, projectId: ids[2], body: '¿Y el blog?', byName: 'Jesús' }, { tenantId: A, projectId: ids[2], body: 'Vieja', byName: 'Jesús', answer: 'Sí', answeredBy: 'Enric' }]);
    const cuenta = async (fn: () => Promise<unknown>) => {
      const a = vi.spyOn(db, 'select');
      const b = vi.spyOn(db, 'execute');
      await fn();
      const n = a.mock.calls.length + b.mock.calls.length;
      a.mockRestore();
      b.mockRestore();
      return n;
    };
    const todos = [await cuenta(() => listClients(A)), await cuenta(() => listPending(A))];
    const l = await listClients(A);
    const de = (name: string) => l.find((c) => c.name === name)!.strategy;
    expect(de('Uno').key).toBe('por_decidir');
    expect(de('Dos')).toMatchObject({ key: 'cambio' });
    expect(de('Dos').note).toContain('1 aviso');
    expect(de('Tres').key).toBe('sin');
    const pend = await listPending(A);
    expect(pend.filter((p) => p.kind === 'estrategia' || p.kind === 'cambio').map((p) => [p.kind, p.name, p.href])).toEqual([['estrategia', 'Uno', `/dashboard/projects/${ids[0]}/estrategia?ver=propuesta`], ['cambio', 'Dos', `/dashboard/projects/${ids[1]}/estrategia`]]);
    expect((await openQuestions(A)).map((q) => [q.name, q.body])).toEqual([['Tres', '¿Y el blog?']]);
    expect([await openQuestions(B), await listPending(B), await listClients(B)]).toEqual([[], [], []]);
    await db.update(projects).set({ status: 'archived' }).where(eq(projects.tenantId, A));
    await db.update(projects).set({ status: 'active' }).where(eq(projects.id, ids[0]));
    expect([await cuenta(() => listClients(A)), await cuenta(() => listPending(A))]).toEqual(todos);
  });
});
