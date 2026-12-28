// Estrategia SEO · pantallas (26 dic 2026): navegación, redirección, quién recibe costes y botones, y consultas agrupadas.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ReactElement } from 'react';
import { eq } from 'drizzle-orm';
import { renderToReadableStream } from 'react-dom/server.edge';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ tenant: '', perms: ['view'] as string[], activa: null as unknown, abierta: null as unknown, cambio: null as unknown, meta: null as unknown, notas: [] as unknown[], avisos: [] as unknown[], previas: [] as unknown[], falla: false }));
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
vi.mock('@/lib/seo/estrategia/propuesta', async (orig) => ({ ...(await orig<object>()), openProposal: async () => h.abierta, lastProposals: async () => h.previas }));
vi.mock('@/lib/seo/estrategia/cambio', async (orig) => ({ ...(await orig<object>()), openChange: async () => h.cambio }));
vi.mock('@/lib/seo/estrategia/objetivo', async (orig) => ({ ...(await orig<object>()), getGoal: async () => h.meta }));
vi.mock('@/lib/seo/estrategia/avisos', async (orig) => { const m = await orig<{ listAlerts: (t: string, p?: string) => Promise<unknown[]> }>(); return { ...m, listAlerts: async (t: string, p?: string) => (h.avisos.length ? h.avisos : m.listAlerts(t, p)) }; });
vi.mock('@/lib/seo/estrategia/notas', async (orig) => ({ ...(await orig<object>()), listNotes: async () => h.notas }));

import { db } from '@/lib/db/drizzle';
import { clients, projects, seoCycleLines, seoCycles, seoCycleSlots, seoPlanItems, seoTasks, seoStrategyAlerts, seoStrategyNotes, seoStrategyProposals, tenants, users, type ChangeDoc, type StrategyBet, type StrategyDoc, type StrategyFigure } from '@/lib/db/schema';
import EstrategiaPage from '@/app/(dashboard)/dashboard/projects/[projectId]/estrategia/page';
import SeguimientoPage from '@/app/(dashboard)/dashboard/projects/[projectId]/estrategia/seguimiento/page';
import RumboPage from '@/app/(dashboard)/dashboard/projects/[projectId]/rumbo/page';
import { SECTIONS, SEO_GROUPS, sectionPath, type SeoSection } from '@/app/(dashboard)/dashboard/projects/[projectId]/seo-nav';
import { antesDespues, cambio, SENAL, SEGURIDAD, costeTotal, docFor, enumera, faltaPara, fecha, hoy, lunes, metaPrevista, metaTexto, mismoObjetivo, objetivoAEditar, partidaVieja, loQueFalta, resumeTemas, resumenActiva, sinRepartir, tocaPreparar } from '@/app/(dashboard)/dashboard/projects/[projectId]/estrategia/vista';
import { trabajosEnCurso } from '@/app/(dashboard)/dashboard/projects/[projectId]/estrategia/trabajo';
import { Mensaje } from '@/app/(dashboard)/dashboard/projects/[projectId]/estrategia/accion';
import { ParaQue } from '@/app/(dashboard)/dashboard/seo/_ui/tarea';
import type { TaskView } from '@/lib/seo/tareas/tareas';
import { breadcrumbs } from '@/components/app-shell/nav';
import { registerKpiProvider, kpiProvider } from '@/lib/core/capabilities';
import { nowLines, phasesFor } from '@/lib/seo/metodologia/rules';
import { listClients, listPending, openQuestions } from '@/lib/seo/cartera/cartera';
import { clientState, strategyNow, strategyPhase, strategyState, weekOf, type StrategyFacts } from '@/lib/seo/cartera/rules';
import type { ActiveStrategy, Answer3, ProposalView } from '@/lib/seo/estrategia/contrato';

const P = join('app', '(dashboard)', 'dashboard', 'projects', '[projectId]');
const bet = (x: Partial<StrategyBet> = {}): StrategyBet => ({ key: 'paginas_servicio', playbook: 'paginas_servicio_zona', params: {}, title: 'Cuatro páginas de servicio', why: 'Implantes no tiene página propia.', evidence: [{ text: '320 búsquedas al mes', source: 'DataForSEO' }], how: ['Escribir', 'Revisar', 'Publicar', 'Enlazar'], brainDoes: 'Borradores', personDoes: 'Revisar y publicar', checkedBy: 'Brain mira si está indexada', topics: [{ key: 't1', title: 'Implantes', keyword: 'implantes', topicKey: null, targetUrl: null, findingIds: [], why: '', week: null }], hours: 10, expect: { mode: 'posiciones', metric: 'posicion', low: 8, mid: 12, high: 15, unit: '', byDays: 90, text: 'Entrar en el top 15.', assumptions: [] }, signals: [{ metric: 'indexada', what: 'Páginas indexadas', byWeek: 6, min: 1 }], changeIf: 'No aparecen en la semana 10', masterItemId: null, carriedFrom: null, ...x });
const doc = (x: Partial<StrategyDoc> = {}): StrategyDoc => ({ schema: 1, name: 'Enero a marzo', startsOn: '2027-01-04', endsOn: '2027-04-04', months: 3, caseKey: 'estancada', caseWhy: 'Lleva seis meses igual', summary: 'Páginas de servicio primero.', goal: null, baseline: [{ key: 'clics', label: 'Visitas al mes', value: 120, unit: 'clics', asOf: '2026-12-22' }, { key: 'contactos', label: 'Contactos', value: null, unit: 'contactos', asOf: null, note: 'No se miden' }], bets: [bet()], spare: [], not: [{ title: 'Blog', reason: 'Primero los servicios' }], areas: [{ key: 'geo', label: 'Visibilidad en IA', state: 'sin_dato', decision: 'mantener', bet: null, reason: 'Se vigila', reopen: 'Haya pruebas' }], needs: [], risks: ['Acceso tardío'], changeIf: ['Nada indexado'], recommendations: [], hours: { monthly: 10, total: 30, bets: 10, reserve: 9, recommendations: 2 }, cost: { aiUsd: 1.23, dataUsd: 6.54, note: 'Coste secreto' }, learning: [], generatedAt: '2026-12-26T10:00:00Z', ...x });
const propuesta = (x: Partial<ProposalView> = {}): ProposalView => ({ id: randomUUID(), kind: 'inicial', status: 'pendiente', doc: doc(), change: null, decidedBy: null, decisionReason: null, decidedAt: null, createdAt: '2026-12-26T10:00:00Z', updatedAt: '2026-12-26T10:00:00.000Z', waitingStart: false, ...x });
const META = { objectiveId: randomUUID(), provisional: true, title: 'Más primeras visitas', kpiKey: 'ga4_keyEvents', baseline: 14, low: 18, target: 20, high: 22, dueOn: '2027-04-04' };
const dias = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const INICIO = lunes(dias(hoy(), -14));
const FIN = dias(INICIO, 90);
const activa = (): ActiveStrategy => ({ data: { state: 'bien', text: 'Datos al día' }, cycleId: randomUUID(), name: 'Enero a marzo', startsOn: INICIO, endsOn: FIN, extendedUntil: null, week: 3, weeks: 13, versionN: 2, doc: doc({ goal: META }), pendingApproval: 0, reserve: { hours: 9, done: 2 }, now: [{ key: 'clics', label: 'Visitas al mes', value: 150, unit: 'clics', asOf: hoy() }], bets: [{ lineId: randomUUID(), key: 'paginas_servicio', title: 'Cuatro páginas de servicio', status: 'activa', hoursPlanned: 10, hoursDone: 2.5, hoursReal: null, answers: { data: { state: 'bien', text: 'Datos al día' }, signal: { state: 'pronto', text: 'Aún es pronto para verlas', checkOn: '2027-02-10', meanwhile: 'Publica la siguiente' }, done: { state: 'en_marcha', donePct: 25, doneItems: 1, items: 4, text: 'Una de cuatro' }, result: { state: 'pronto', text: 'Las páginas son nuevas', checkOn: '2027-03-01', meanwhile: 'Publica la siguiente' } }, signals: [], items: [{ id: randomUUID(), title: 'Página de ortodoncia', week: '2027-01-25', status: 'aprobado', hours: 2.5, keyword: 'ortodoncia' }], expect: bet().expect }] });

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
beforeEach(() => { Object.assign(h, { tenant: A, perms: ['view'], activa: null, abierta: null, cambio: null, meta: null, notas: [], avisos: [], previas: [], falla: false }); });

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
  it('las migas dicen lo mismo que las pestañas', () => {
    const miga = (r: string) => breadcrumbs(`/dashboard/projects/${ids[0]}/${r}`).at(-1)?.label;
    for (const k of ['plan', 'servicio', 'seguimiento', 'historial', 'resenas', 'briefs', 'ia', 'autoridad'] as SeoSection[]) expect(miga(sectionPath(k)), k).toBe(SECTIONS[k].label);
  });
  it('nada de la interfaz usa ya la autonomía de editores', () => {
    for (const f of [join(P, 'servicio', 'page.tsx'), join(P, 'servicio', 'servicio-panel.tsx'), 'app/(dashboard)/dashboard/seo/jefe/page.tsx']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/autonom/i);
  });
});

describe('la pantalla, según quién mira', () => {
  it('por decidir: un administrador ve coste y botones', async () => {
    Object.assign(h, { perms: ADMIN, abierta: propuesta({ doc: doc({ goal: META }) }), meta: META });
    const html = await ver();
    expect(html).toContain('7,77 $');
    expect(html).toMatch(/>Aprobar<\/button>/);
    expect(html).toContain('Pedir cambios');
    expect(html).toContain('Ajustar temas');
    expect(html).toContain('Editar objetivo');
    expect(html).toContain('De 14 a entre 18 y 22 contactos al mes');
    expect(html).toContain('Sin dato');
  });
  it('por decidir: a un editor no le llegan ni el coste ni los botones, pero sí la propuesta y las dudas', async () => {
    Object.assign(h, { perms: EDITOR, abierta: propuesta({ doc: doc({ goal: META }) }), meta: META });
    const html = await ver();
    expect(html).toContain('Cuatro páginas de servicio');
    expect(html).toContain('Dejar una duda');
    for (const no of ['7,77', '1,23', '6,54', 'Coste', 'secreto', '>Aprobar<', 'Pedir cambios', '>Rechazar<', 'Ajustar temas', 'Editar objetivo']) expect(html, no).not.toContain(no);
  });
  it('por decidir: a un editor se le dice arriba que decide dirección; a un administrador, no', async () => {
    Object.assign(h, { perms: EDITOR, abierta: propuesta({ doc: doc({ goal: META }) }), meta: META });
    expect(await ver()).toMatch(/Pendiente de dirección\..*deja una duda/);
    h.perms = ['view'];
    expect(await ver()).toContain('Pendiente de dirección.');
    expect(await ver()).not.toContain('deja una duda');
    h.perms = ADMIN;
    expect(await ver()).not.toContain('Pendiente de dirección.');
  });
  it('objetivo que parte de una cifra antigua: avisa a quien puede corregirlo y solo mientras se decide', async () => {
    const antes = kpiProvider();
    const goal = { ...META, kpiKey: 'gsc_clicks', baseline: 1403.7, low: 1544.1, target: 1700, high: 1895 };
    let dia = dias(hoy(), -2);
    let valor = 883;
    const pedidos: string[] = [];
    registerKpiProvider({ list: () => [], lastDay: async (t) => { pedidos.push(t); return dia; }, values: async () => [valor] });
    try {
      Object.assign(h, { perms: ADMIN, abierta: propuesta({ doc: doc({ goal }) }), meta: goal });
      const html = await ver();
      for (const si of ['Parte de una cifra antigua.', 'Dice 1.404 y ahora son 883', '>Revisar la meta<', 'De 1.404 a entre 1.544 y 1.895 clics al mes']) expect(html, si).toContain(si);
      expect(new Set(pedidos)).toEqual(new Set([A]));
      const no = async (x: object) => { Object.assign(h, x); expect(await ver()).not.toContain('Parte de una cifra antigua'); };
      await no({ perms: EDITOR });
      await no({ perms: ADMIN, abierta: propuesta({ status: 'aprobada', waitingStart: true, doc: doc({ goal }) }) });
      // El mismo objetivo que la que está en marcha: su partida no se puede cambiar, así que no se ofrece.
      const enMarcha = { ...activa(), doc: doc({ goal }) };
      Object.assign(h, { activa: enMarcha, abierta: propuesta({ kind: 'siguiente', doc: doc({ goal }) }) });
      expect(await ver({ ver: 'propuesta' })).not.toContain('Parte de una cifra antigua');
      h.activa = { ...enMarcha, doc: doc({ goal: { ...goal, objectiveId: randomUUID() } }) };
      expect(await ver({ ver: 'propuesta' })).toContain('Parte de una cifra antigua');
      h.activa = null;
      h.abierta = propuesta({ doc: doc({ goal }) });
      dia = dias(hoy(), -40); // con un dato viejo no se dice «ahora»
      await no({});
      dia = dias(hoy(), -2);
      valor = 1380;
      await no({});
    } finally {
      registerKpiProvider(antes!);
    }
  });
  it('en marcha y sin objetivo vigente en el cliente: se avisa a quien puede arreglarlo', async () => {
    Object.assign(h, { perms: ADMIN, activa: activa(), meta: null });
    expect(await ver()).toContain('El cliente ya no tiene este objetivo.');
    h.perms = EDITOR;
    expect(await ver()).not.toContain('El cliente ya no tiene este objetivo.');
    Object.assign(h, { perms: ADMIN, activa: { ...activa(), doc: doc({ goal: { ...META, dueOn: '2026-12-01' } }) } });
    const html = await ver();
    expect(html).toContain('Este objetivo venció el 1 dic 2026.');
    expect(html).not.toContain('El cliente ya no tiene este objetivo.');
  });
  it('un proyecto archivado también dice de qué cliente es', async () => {
    await db.update(projects).set({ status: 'archived' }).where(eq(projects.id, ids[0]));
    try {
      h.perms = ADMIN;
      expect(await ver()).toContain('>Uno<');
    } finally {
      await db.update(projects).set({ status: 'active' }).where(eq(projects.id, ids[0]));
    }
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
    expect(html).toContain('Poner el objetivo');
    expect(html).not.toContain('Guardar objetivo');
    expect(html).not.toContain('border-brand bg-card');
    expect(html).toContain(`/dashboard/projects/${ids[0]}/edit`);
    h.perms = EDITOR;
    expect(await ver()).not.toContain('Proponer estrategia');
  });
  it('activa: qué toca, objetivo, tres respuestas y semana; sin coste para un editor', async () => {
    Object.assign(h, { perms: EDITOR, activa: activa() });
    const html = await ver();
    for (const si of ['semana 3 de 13', 'Esta semana', 'Página de ortodoncia', 'Más primeras visitas', 'Aún es pronto', 'Versión 2', '30 más que al inicio', 'Señales']) expect(html, si).toContain(si);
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
    expect(html.match(/Datos de Google/g)).toHaveLength(1);
    for (const si of ['¿Se está haciendo?', '¿Hay primeras señales?', '¿Funciona?', 'Se mira el', 'Se sabrá el', 'Publica la siguiente', 'Cambiar tema o semana', 'Lo que debe el cliente']) expect(html, si).toContain(si);
    h.perms = ['view'];
    expect(await pagina()).not.toContain('Cambiar tema o semana');
  });
});

describe('arreglos de las revisiones de código y de diseño', () => {
  const sin = (html: string) => html.replace(/<details[\s\S]*?<\/details>/g, '');
  it('el objetivo que se enseña es el de la propuesta; si el del cliente cambió, se avisa', async () => {
    Object.assign(h, { perms: ADMIN, abierta: propuesta({ doc: doc({ goal: META }) }), meta: { ...META, title: 'Vender más ortodoncia' } });
    const html = await ver();
    expect(html).toContain('Más primeras visitas');
    expect(html).toContain('El objetivo del cliente ha cambiado');
    expect(html).toContain('Usarlo en la propuesta');
    h.meta = META;
    expect(await ver()).not.toContain('ha cambiado');
  });
  it('un objetivo del cliente no vale si la propuesta no lo lleva: formulario abierto y sin aprobar', async () => {
    Object.assign(h, { perms: ADMIN, abierta: propuesta({ falta: ['objetivo'] }), meta: META });
    const html = await ver();
    expect(html).toContain('Guardar objetivo');
    expect(html).toContain('value="Más primeras visitas"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Aprobar</);
  });
  it('sin horas o sin cliente: «Aprobar» desactivado, el motivo y el enlace, en la propia caja', async () => {
    Object.assign(h, { perms: ADMIN, abierta: propuesta({ doc: doc({ goal: META }), falta: ['horas', 'cliente'] }), meta: META });
    const html = await ver();
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Aprobar</);
    expect(html).toContain('Para aprobar faltan las horas al mes y el cliente.');
    expect(html.slice(html.indexOf('id="falta-aprobar"'))).toContain(`/dashboard/projects/${ids[0]}/edit`);
    h.abierta = propuesta({ doc: doc({ goal: META }), falta: [] });
    expect(await ver()).not.toMatch(/<button[^>]*disabled=""[^>]*>Aprobar</);
  });
  it('la aprobada que espera se puede rechazar; solo un administrador', async () => {
    Object.assign(h, { perms: ADMIN, abierta: propuesta({ status: 'aprobada', waitingStart: true, doc: doc({ goal: META }) }), meta: META });
    expect(await ver()).toMatch(/>Rechazar<\/button>/);
    h.perms = EDITOR;
    expect(await ver()).not.toMatch(/>Rechazar<\/button>/);
  });
  it('en las últimas cuatro semanas sin otra propuesta se puede pedir la siguiente, con el motivo del rechazo', async () => {
    const acaba = { ...activa(), endsOn: dias(hoy(), 20) };
    Object.assign(h, { perms: ADMIN, activa: acaba, previas: [propuesta({ kind: 'siguiente', status: 'rechazada', decisionReason: 'Demasiado blog' })] });
    const html = await ver();
    expect(html).toContain('Proponer la siguiente');
    expect(html).toContain('Demasiado blog');
    h.perms = EDITOR;
    expect(await ver()).not.toContain('Proponer la siguiente');
    Object.assign(h, { perms: ADMIN, activa: activa() });
    expect(await ver()).not.toContain('Proponer la siguiente');
    expect([tocaPreparar('2027-03-29', new Date('2027-03-01T10:00:00Z')), tocaPreparar('2027-03-30', new Date('2027-03-01T10:00:00Z'))]).toEqual([true, false]);
  });
  it('en marcha: la tira va primero, después «Esta semana» y debajo avisos y cifras', async () => {
    const aviso = { id: randomUUID(), kind: 'caida', severity: 'grave', title: 'Caída de visitas', detail: 'd', createdAt: '2027-01-02T10:00:00Z', action: { label: 'Ver las páginas', href: '/x/paginas' } };
    Object.assign(h, { perms: ADMIN, activa: activa(), avisos: Array.from({ length: 7 }, (_, n) => ({ ...aviso, id: `${n}` })) });
    const html = await ver();
    const orden = ['Objetivo: ', 'Señales', 'Esta semana', 'Caída de visitas', 'Desde el inicio', 'Lo que se aprobó'].map((x) => html.indexOf(x));
    expect(orden.every((x) => x >= 0)).toBe(true);
    expect(orden).toEqual([...orden].sort((a, b) => a - b));
    expect(html).toContain('href="/x/paginas"');
    expect(html).toContain('y 2 más');
  });
  it('objetivo provisional en marcha: lo confirma un administrador; confirmado, no molesta', async () => {
    Object.assign(h, { perms: ADMIN, activa: activa() });
    expect(await ver()).toContain('Confirmar objetivo');
    h.perms = EDITOR;
    expect(await ver()).not.toContain('Confirmar objetivo');
    Object.assign(h, { perms: ADMIN, activa: { ...activa(), doc: doc({ goal: { ...META, provisional: false } }) } });
    const confirmado = await ver();
    expect(confirmado).not.toContain('Confirmar objetivo');
    expect(confirmado).toContain('Editar objetivo');
    h.activa = { ...activa(), doc: doc() };
    expect(await ver()).toContain('Poner el objetivo');
  });
  it('en marcha se edita el objetivo del cliente de hoy, no la copia aprobada, y se avisa si ha cambiado', async () => {
    const hoyDia = { ...META, provisional: false, target: 30 };
    const copia = { ...META, provisional: false };
    expect(objetivoAEditar(copia, hoyDia, true)).toBe(hoyDia);
    expect(objetivoAEditar(copia, null, true)).toBe(copia);
    expect(objetivoAEditar(copia, hoyDia)).toBe(copia);
    Object.assign(h, { perms: ADMIN, activa: { ...activa(), doc: doc({ goal: copia }) }, meta: hoyDia });
    expect(await ver()).toContain('El objetivo del cliente ha cambiado');
    h.perms = EDITOR;
    expect(await ver()).not.toContain('El objetivo del cliente ha cambiado');
  });
  it('estrategia antigua con trabajos sin aprobar: cuántos son; solo un administrador los aprueba', async () => {
    Object.assign(h, { perms: ADMIN, activa: { ...activa(), pendingApproval: 6 } });
    const html = await ver();
    expect(html).toContain('Quedan 6 trabajos sin aprobar');
    expect(html).toContain('Aprobar lo pendiente');
    h.perms = EDITOR;
    const deEditor = await ver();
    expect(deEditor).toContain('Quedan 6 trabajos sin aprobar');
    expect(deEditor).not.toContain('Aprobar lo pendiente');
    h.activa = activa();
    expect(await ver()).not.toContain('sin aprobar');
  });
  it('aprobar, pedir cambios y retocar mandan la versión que se está viendo', () => {
    const lee = (f: string) => readFileSync(join(P, 'estrategia', f), 'utf8');
    expect(lee('decidir.tsx')).toContain('approveStrategyAction(projectId, proposalId, version)');
    expect(lee('decidir.tsx')).toMatch(/requestChangesAction\(projectId, proposalId, \{[^}]*\}, version\)/);
    expect(lee('ajustar.tsx').match(/editProposalAction\(projectId, proposalId, \{[^}]*\}, version\)/g)).toHaveLength(3);
    expect(lee('estrategia-panel.tsx').match(/version=\{p\.updatedAt\}/g)).toHaveLength(2);
  });
  it('la recomendación de reseñas se ve también en marcha', async () => {
    Object.assign(h, { perms: EDITOR, activa: { ...activa(), doc: doc({ goal: META, recommendations: [{ key: 'resenas', title: 'Ayudar a pedir reseñas', why: 'Tiene 12' }] as StrategyDoc['recommendations'] }) } });
    expect(await ver()).toContain('Ayudar a pedir reseñas');
  });
  it('por dónde va: nunca «semana 0 de 13» ni «15 de 13»', async () => {
    Object.assign(h, { perms: EDITOR, activa: { ...activa(), startsOn: dias(hoy(), 5), endsOn: dias(hoy(), 95), week: 0 } });
    expect(await ver()).toContain('aún no ha empezado');
    h.activa = { ...activa(), startsOn: dias(hoy(), -105), endsOn: dias(hoy(), -15), week: 15 };
    const html = await ver();
    expect(html).toContain('prorrogada');
    expect(html).not.toContain('15 de 13');
  });
  it('tres apuestas: a la vista, seguridad y cuándo se sabrá; el cómo, plegado; 150 palabras de prosa como mucho', async () => {
    const tres = ['a', 'b', 'c'].map((key) => bet({ key }));
    Object.assign(h, { perms: ADMIN, abierta: propuesta({ doc: doc({ goal: META, bets: tres }) }), meta: META });
    const html = await ver();
    const vista = sin(html);
    expect(vista).toContain(SEGURIDAD.posiciones);
    expect(vista).toContain('se sabrá unas 13 semanas después de hacerlo');
    expect(vista).not.toContain('Escribir');
    expect(html).toContain('Escribir');
    const prosa = [...vista.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => m[1].replace(/<[^>]+>/g, ' ').trim()).filter((x) => x.split(/\s+/).length >= 5);
    expect(prosa.join(' ').split(/\s+/).length).toBeLessThanOrEqual(150);
  });
  it('seguimiento: cada estado de las señales se dice y ninguno va en verde', async () => {
    const pagina = () => pinta(SeguimientoPage({ params: Promise.resolve({ projectId: ids[0] }) }));
    const estados = ['pronto', 'buena_senal', 'sin_senal', 'pocos_datos', 'no_medible', 'sin_juzgar'] as Answer3['signal']['state'][];
    expect(Object.keys(SENAL).sort()).toEqual([...estados].sort());
    for (const state of estados) {
      const a = activa();
      a.bets[0].answers.signal = { state, text: `texto ${state}`, checkOn: null, meanwhile: null };
      Object.assign(h, { perms: ['view'], activa: a });
      const html = await pagina();
      expect(html, state).toContain(SENAL[state].l);
      expect(html, state).toContain(`texto ${state}`);
      expect(SENAL[state].t, state).not.toBe('bien');
    }
    expect(SENAL.buena_senal.t).toBe('info');
  });
  it('seguimiento: si faltan los datos se dice una vez y lleva a Editar proyecto; un valor sin juzgar va en gris', async () => {
    const a = activa();
    a.data = { state: 'faltan', text: 'Falta Search Console' };
    a.bets = [a.bets[0], { ...a.bets[0], lineId: randomUUID(), key: 'otra', signals: [{ what: 'Impresiones', value: 'Pocos datos', ok: null, byWeek: 6 }] }];
    Object.assign(h, { perms: ['view'], activa: a });
    const html = await pinta(SeguimientoPage({ params: Promise.resolve({ projectId: ids[0] }) }));
    expect(html.match(/Falta Search Console/g)).toHaveLength(1);
    expect(html).toContain(`/dashboard/projects/${ids[0]}/edit`);
    expect(html).toContain('Pocos datos');
    expect(html).not.toContain('Aún no</span>');
  });
  it('fechas: un instante, en el día de España; un día, tal cual', () => {
    expect(fecha('2026-12-31T23:30:00Z')).toBe(fecha('2027-01-01'));
    expect(fecha('2026-12-31')).not.toBe(fecha('2027-01-01'));
  });
  it('una tarea sin apuesta dice de dónde sale: no todo son «Arreglos»', () => {
    const texto = (origin: string) => JSON.stringify(ParaQue({ t: { origin, purpose: null } as unknown as TaskView }));
    expect(texto('plan')).toContain('Arreglos');
    expect(texto('articulo')).toContain('Artículo');
    expect(texto('articulo')).not.toContain('Arreglos');
    expect(JSON.stringify(ParaQue({ t: { origin: 'plan', technique: 'campana_resenas', purpose: null } as unknown as TaskView }))).toContain('Reseñas');
  });
  it('temas resumidos, horas que cuadran y meta con su unidad', () => {
    const tema = (title: string) => ({ ...bet().topics[0], key: title, title });
    const b = bet({ playbook: 'enlazado_interno', topics: ['Implantes', 'Ortodoncia', 'c', 'd', 'e', 'f', 'g', 'h'].map((x) => tema(`Enlazar: ${x}`)) });
    expect(resumeTemas(b)).toBe('8 enlaces internos: Implantes, Ortodoncia y 6 más');
    expect(antesDespues(b, bet({ playbook: 'enlazado_interno', topics: b.topics.slice(0, 7) })).find((x) => x.label === 'Temas')?.despues).toBe('7 enlaces internos: Implantes, Ortodoncia y 5 más');
    expect(sinRepartir({ monthly: 10, total: 30, bets: 10, reserve: 9, recommendations: 2 })).toBe(9);
    expect(sinRepartir({ monthly: null, total: null, bets: 10, reserve: 9, recommendations: 2 })).toBe(0);
    expect(metaTexto({ ...META, baseline: null, low: null, high: null })).toBe('Meta: 20 contactos al mes');
  });
  it('horas y decisión: lo que queda sin repartir se ve, con su motivo', async () => {
    Object.assign(h, { perms: EDITOR, abierta: propuesta({ doc: doc({ goal: META, hours: { monthly: 10, total: 30, bets: 10, reserve: 9, recommendations: 2, unassigned: { hours: 9, why: 'No hay más temas con motivo.' } } }) }) });
    const html = await ver();
    expect(html).toMatch(/Sin repartir<\/dt><dd[^>]*>9 h/);
    expect(html).toContain('No hay más temas con motivo.');
  });
  it('tras cambiar una apuesta, la bajada cuenta solo las activas y la retirada va al final', async () => {
    const a = activa();
    expect(resumenActiva(a)).toBe(a.doc.summary);
    a.bets = [{ ...a.bets[0], lineId: randomUUID(), key: 'enlaces', title: 'Enlaces internos', status: 'cancelada' }, a.bets[0], { ...a.bets[0], lineId: randomUUID(), key: 'contenido', title: 'Completar la ficha de Google' }];
    expect(resumenActiva(a)).toBe('2 apuestas: cuatro páginas de servicio y completar la ficha de Google.');
    Object.assign(h, { perms: ['view'], activa: a });
    const html = await ver();
    expect(html).toContain('2 apuestas: cuatro páginas de servicio y completar la ficha de Google.');
    expect(html.indexOf('#apuesta-enlaces')).toBeGreaterThan(html.indexOf('#apuesta-contenido'));
  });
  it('lo que falla al encargar va en tono de aviso, no en verde', () => {
    const html = JSON.stringify(Mensaje({ msg: { ok: true, text: 'Estrategia aprobada. Empieza el 28 dic.', aviso: 'Algún trabajo no se ha podido encargar.' } }));
    expect(html).toMatch(/text-success[^}]*Estrategia aprobada/);
    expect(html).toMatch(/text-warning-strong[^}]*Algún trabajo/);
  });
  it('con un cambio por decidir, 150 palabras de prosa como mucho', async () => {
    const larga = 'Los ocho trabajos están terminados desde hace diez semanas y Google sigue sin mostrar más estas páginas que antes de empezar.';
    const temas = Array.from({ length: 8 }, (_, n) => ({ ...bet().topics[0], key: `t${n}`, title: `Enlazar: guía completa de tratamientos número ${n}` }));
    const c: ChangeDoc = { reason: larga, what: `Dejar «Cuatro páginas» y empezar «Reforzar» el 28 dic. ${larga}`, discarded: [{ cause: 'Temporada', result: larga }], from: bet({ playbook: 'enlazado_interno', topics: temas }), to: bet({ title: 'Reforzar tres páginas', hours: 6, topics: temas.slice(0, 5) }), costHours: 6, tasksToFinish: [{ id: 'a', title: larga }], tasksToCancel: [{ id: 'b', title: larga }] };
    const nota = { id: 'n', bet: null, body: larga, byName: 'Jesús', answer: larga, answeredBy: 'Enric', createdAt: '2026-12-26T10:00:00Z', answeredAt: '2026-12-26T10:00:00Z' };
    const avisos = Array.from({ length: 5 }, (_, n) => ({ id: `${n}`, kind: 'x', severity: 'aviso', title: 'Sin señales a tiempo', detail: larga, createdAt: '2026-12-26T10:00:00Z', action: null }));
    const a = activa();
    a.doc = doc({ goal: META, recommendations: [{ key: 'resenas', title: 'Ayudar a pedir reseñas', why: larga, hours: 2 }] });
    Object.assign(h, { perms: ADMIN, activa: a, cambio: propuesta({ kind: 'cambio', change: c }), avisos, notas: [nota] });
    const html = sin(await ver());
    // Como medir-pantalla.js: textos de ocho palabras o más que no son título, enlace ni botón.
    const bloques = [...html.matchAll(/<(p|dd|li|dt)[^>]*>((?:(?!<(?:p|dd|li|dt|ul|div)[ >])[\s\S])*?)<\/\1>/g)].map((m) => m[2].replace(/<(a|button|h[1-6]|label)[ >][\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter((w) => /\p{L}{2,}/u.test(w)).length).filter((n) => n >= 8);
    expect(bloques.length).toBeGreaterThan(0);
    expect(bloques.reduce((x, y) => x + y, 0)).toBeLessThanOrEqual(150);
    expect(html).toContain('5 páginas de zona');
  });
  it('un solo foco a la vez: el de la decisión más urgente', async () => {
    const focos = (html: string) => html.match(/border-brand bg-card/g)?.length ?? 0;
    const c: ChangeDoc = { reason: 'r', what: 'w', discarded: [], from: bet(), to: null, costHours: 0, tasksToFinish: [], tasksToCancel: [] };
    const deQuien = (html: string) => /<section([^>]*)border-brand bg-card/.exec(html)?.[1] ?? '';
    Object.assign(h, { perms: ADMIN, activa: { ...activa(), pendingApproval: 2 }, cambio: propuesta({ kind: 'cambio', change: c }) });
    let html = await ver();
    expect(focos(html)).toBe(1);
    expect(deQuien(html)).toContain('Trabajos sin aprobar');
    h.activa = activa();
    html = await ver();
    expect(focos(html)).toBe(1);
    expect(deQuien(html)).toContain('Cambio propuesto');
    h.perms = EDITOR;
    html = await ver();
    expect(focos(html)).toBe(1);
    expect(deQuien(html)).toContain('semana-t');
    Object.assign(h, { perms: ADMIN, activa: null, cambio: null, abierta: propuesta({ falta: ['objetivo'] }) });
    expect(focos(await ver())).toBe(1);
  });
  it('avisos: el enlace dice de qué es, y lo de fuera se abre en otra pestaña', async () => {
    const aviso = { id: '1', kind: 'x', severity: 'aviso', title: 'Encargo parado', detail: 'd', createdAt: '2027-01-02T10:00:00Z', action: { label: 'Ver el encargo', href: 'https://app.clickup.com/t/1' } };
    Object.assign(h, { perms: ['view'], activa: activa(), avisos: [aviso, { ...aviso, id: '2', action: { label: 'Ver', href: '/x' } }] });
    const html = await ver();
    expect(html).toMatch(/<a[^>]*aria-label="Ver el encargo: Encargo parado \(se abre en otra pestaña\)"[^>]*target="_blank"/);
    expect(html).toContain('aria-label="Ver: Encargo parado"');
  });
  it('lo que falta, concordado', () => {
    expect([['el cliente'], ['las horas al mes'], ['el cliente', 'la web']].map(loQueFalta)).toEqual(['Falta el cliente', 'Faltan las horas al mes', 'Faltan el cliente y la web']);
  });
  it('mismo objetivo aunque la cifra venga redondeada', () => {
    expect(mismoObjetivo(META, { ...META, target: 20.004 })).toBe(true);
    expect(mismoObjetivo(META, { ...META, target: 21 })).toBe(false);
    expect(mismoObjetivo(META, { ...META, provisional: false })).toBe(false);
  });
  it('trabajo en marcha: cuenta lo encargado sin tarea y lo que espera, y dice qué se puede comprobar', async () => {
    const [cy] = await db.insert(seoCycles).values({ tenantId: A, projectId: ids[3], seq: 1, name: 'T1', startsOn: '2026-12-07', endsOn: '2099-03-07', status: 'activo' }).returning();
    const [ln] = await db.insert(seoCycleLines).values({ tenantId: A, projectId: ids[3], cycleId: cy.id, playbook: 'paginas_servicio_zona', technique: 'contenido' }).returning();
    const hueco = (n: number, title: string, status: string) => ({ tenantId: A, projectId: ids[3], cycleId: cy.id, lineId: ln.id, n, title, status, dueWeek: '2026-12-07', role: 'tecnico' });
    const [uno] = await db.insert(seoCycleSlots).values([hueco(1, 'Encargado sin tarea', 'encargado'), hueco(2, 'Previsto', 'aprobado')]).returning();
    await db.insert(seoTasks).values({ tenantId: A, projectId: ids[3], dedupeKey: 'ensayo:x', origin: 'ensayo', title: 'Pedir accesos', why: 'w', gain: 'g', doneWhen: 'd', status: 'esperando', waitReason: 'cliente', cycleLineId: ln.id });
    const xs = await trabajosEnCurso(A, ids[3], cy.id);
    expect(xs.map((x) => x.title).sort()).toEqual(['Encargado sin tarea', 'Pedir accesos']);
    expect(xs.every((x) => x.espera)).toBe(true);
    expect(xs.find((x) => x.slotId === uno.id)).toMatchObject({ comprobar: false, espera: 'Encargado: su tarea sale en unos minutos' });
    // Su tarea se cerró sin cerrar el trabajo: lo decide una persona.
    const [it] = await db.insert(seoPlanItems).values({ tenantId: A, projectId: ids[3], planKey: 'c:uno', title: 'Uno', description: 'x', technique: 'reescritura', estHours: '1', status: 'aprobada', cycleId: cy.id } as never).returning();
    await db.update(seoCycleSlots).set({ planItemId: it.id }).where(eq(seoCycleSlots.id, uno.id));
    await db.insert(seoTasks).values({ tenantId: A, projectId: ids[3], dedupeKey: `plan:${it.id}`, origin: 'plan', originRef: it.id, title: 'Uno', why: 'w', gain: 'g', doneWhen: 'd', status: 'cerrada' });
    expect((await trabajosEnCurso(A, ids[3], cy.id)).find((x) => x.slotId === uno.id)?.comprobar).toBe(true);
    const a = activa();
    a.cycleId = cy.id;
    a.bets[0].items = [{ ...a.bets[0].items[0], id: uno.id, title: 'Encargado sin tarea', status: 'encargado' }];
    const seg = () => pinta(SeguimientoPage({ params: Promise.resolve({ projectId: ids[3] }) }));
    Object.assign(h, { perms: EDITOR, activa: a });
    expect(await seg()).toContain('Comprobar: Encargado sin tarea');
    h.perms = ['view'];
    expect(await seg()).not.toContain('Comprobar: ');
    expect(await trabajosEnCurso(B, ids[3], cy.id)).toEqual([]);
    await db.delete(seoCycles).where(eq(seoCycles.id, cy.id));
  });
});

describe('reglas de presentación', () => {
  it('el coste se quita del documento de quien no es administrador', () => {
    expect(docFor(doc(), false).cost).toEqual({ aiUsd: null, dataUsd: null, note: '' });
    expect(costeTotal(doc())).toBeCloseTo(7.77);
    expect(costeTotal(docFor(doc(), false))).toBeNull();
  });
  it('objetivo, cifras y semanas', () => {
    expect(metaTexto(META)).toBe('De 14 a entre 18 y 22 contactos al mes');
    expect(metaTexto({ ...META, target: null })).toBeNull();
    const pos = { key: 'p', label: 'Posición', value: 14, unit: 'posicion' as const, asOf: null };
    const i = { today: '2027-01-20', clics: 200 };
    expect(cambio(pos, { ...pos, value: 9, asOf: '2027-01-18' }, i)).toEqual({ text: '5 puestos mejor que al inicio', tone: 'bien' });
    expect(cambio(pos, { ...pos, value: 9, asOf: '2027-01-18' }, { ...i, clics: 12 })?.tone).toBe('neutro');
    expect(cambio(pos, { ...pos, value: null }, i)).toBeNull();
    expect(lunes('2027-01-10')).toBe('2027-01-04');
    expect(lunes('2027-01-04')).toBe('2027-01-04');
    expect(enumera(['a', 'b', 'c'])).toBe('a, b y c');
    expect(faltaPara({ client: false, monthlyHours: null, web: false, searchConsole: false }).map((x) => x.key)).toEqual(['cliente', 'horas', 'web', 'search_console']);
    expect(faltaPara({ client: true, monthlyHours: 10, web: true, searchConsole: true })).toEqual([]);
  });
  it('cifra de partida antigua y meta que sale de la previsión', () => {
    const g = { ...META, kpiKey: 'gsc_clicks', baseline: 1403.7 };
    expect(partidaVieja(g, { value: 888 })).toBe(true);
    expect(partidaVieja(g, { value: 1300 })).toBe(false);
    expect(partidaVieja({ ...g, baseline: 4 }, { value: 9 })).toBe(false); // pocos: puede ser casualidad
    expect(partidaVieja({ ...g, kpiKey: 'gsc_position', baseline: 12.3 }, { value: 9 })).toBe(true);
    for (const x of [null, { ...g, baseline: null }, { ...g, kpiKey: null }]) expect(partidaVieja(x, { value: 1 })).toBe(false);
    expect(partidaVieja(g, null)).toBe(false);
    const clics = (low: number, mid: number | null, high: number) => ({ expect: { ...bet().expect, mode: 'clics' as const, low, mid, high } });
    const puestos = { expect: { ...bet().expect, mode: 'posiciones' as const, low: 12, mid: 18, high: 24 } };
    expect(metaPrevista('gsc_clicks', 883, [clics(118, null, 680), puestos])).toEqual({ low: 1001, target: 1282, high: 1563 });
    expect(metaPrevista('gsc_clicks', 883, [clics(118, 300, 680), clics(10, 20, 30)])).toEqual({ low: 1011, target: 1203, high: 1593 });
    expect(metaPrevista('gsc_clicks', 883, [puestos])).toBeNull();
    expect(metaPrevista('ga4_keyEvents', 14, [clics(1, 2, 3)])).toBeNull();
  });
  it('antes y después: solo lo que cambia; si se retira, lo dice', () => {
    expect(antesDespues(bet(), bet({ hours: 6 })).map((x) => x.label)).toEqual(['Horas']);
    expect(antesDespues(bet(), null)[0].despues).toBe('Se retira');
  });
});

describe('cifras frente al inicio: texto siempre, color solo si significa algo', () => {
  const c = (value: number, asOf: string | null, x: Partial<StrategyFigure> = {}): StrategyFigure => ({ key: 'c', label: 'Clics', value, unit: 'clics', asOf, ...x });
  const i = { today: '2027-01-20', clics: 200 };
  it('gris con menos del 10 %, con poco volumen o con el dato viejo', () => {
    expect(cambio(c(100, null), c(97, '2027-01-19'), i)).toEqual({ text: '3 menos que al inicio', tone: 'neutro' });
    expect(cambio(c(100, null), c(90, '2027-01-19'), i)).toEqual({ text: '10 menos que al inicio', tone: 'mal' });
    expect(cambio(c(100, null), c(130, '2027-01-19'), i)?.tone).toBe('bien');
    expect(cambio(c(10, null), c(20, '2027-01-19'), i)?.tone).toBe('neutro');
    expect(cambio(c(100, null), c(200, '2027-01-02'), i)).toEqual({ text: `100 más que al inicio · a ${fecha('2027-01-02')}`, tone: 'neutro' });
    expect(cambio(c(100, null), c(200, null), i)?.tone).toBe('neutro');
    expect(cambio(c(100, null), c(100, '2027-01-19'), i)?.text).toBe('igual que al inicio');
  });
  it('contactos y reseñas se leen al mes: siguen al día 35 días', () => {
    const k = { unit: 'contactos' as const };
    expect(cambio(c(20, null, k), c(30, '2026-12-31', k), i)?.tone).toBe('bien');
    expect(cambio(c(20, null, k), c(30, '2026-12-10', k), i)?.tone).toBe('neutro');
  });
});

describe('estado de la estrategia de cada cliente', () => {
  const f: StrategyFacts = { cycle: { startsOn: '2027-01-04', endsOn: '2027-04-04', extendedUntil: null }, proposal: null, change: false, waitingFrom: null, alerts: 0, grave: 0 };
  it('un solo estado: manda lo que espera a dirección', () => {
    expect(weekOf('2027-01-04', '2027-04-04', '2027-01-20')).toEqual({ week: 3, weeks: 13 });
    expect(strategyState(f, '2027-01-20')).toMatchObject({ key: 'activa', label: 'Semana 3 de 13', tone: 'bien' });
    expect(strategyState({ ...f, change: true, proposal: 'siguiente' }, '2027-01-20').key).toBe('cambio');
    expect(strategyState({ ...f, proposal: 'siguiente' }, '2027-01-20').key).toBe('por_decidir');
    expect(strategyState(f, '2027-04-10')).toMatchObject({ key: 'prorroga', note: 'Falta la siguiente' });
    expect(strategyState({ ...f, waitingFrom: '2027-04-05' }, '2027-04-10').note).toBe('La siguiente está aprobada');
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
    const filas = [fase, { ...fase, key: 'plan' as const }, { ...fase, key: 'negocio' as const }, { ...fase, status: 'hecho' as const }];
    expect(phasesFor(filas, false).map((x) => Boolean(x.espera))).toEqual([true, true, false, false]);
    expect(phasesFor(filas, true)).toEqual(filas);
    const ahora = (key: 'plan' | 'contenido', status: 'te_toca' | 'pendiente', admin: boolean) => nowLines({ facts: { skipped: [], web: {} } as unknown as Parameters<typeof nowLines>[0]['facts'], phases: phasesFor([{ key, status, note: 'Pide el rumbo del año' }], admin), started: true, criticos: 0, mesPropuestas: 0, mesHoras: 0, base: '/b' }).find((x) => x.key === `fase:${key}`);
    expect(ahora('plan', 'pendiente', false)).toMatchObject({ tone: 'info', text: 'Sin rumbo del año; lo pide dirección' });
    expect(ahora('plan', 'te_toca', false)).toMatchObject({ tone: 'info', text: 'Rumbo del año, pendiente de dirección' });
    expect(ahora('contenido', 'te_toca', false)).toMatchObject({ tone: 'info', text: 'Estrategia propuesta, pendiente de dirección' });
    expect(ahora('plan', 'pendiente', true)).toMatchObject({ tone: 'accion', text: 'Pide el rumbo del año' });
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
