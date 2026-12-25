// Tarjeta de Acción, F1 (13 dic 2026; docs/PLAN-TARJETA-ACCION.md v2, D1-D5 aprobadas por Enric).
// Reglas puras (niveles y techos, plantillas de Ads y SEO, orden de la bandeja, motivo del descarte, mediana) y la
// integración con la base de datos de decideCard en una cuenta de prueba propia (se borra al terminar), con una fuente
// falsa: la tarjeta se deriva de la fuente, descartar exige motivo, N3 no se aplica, «Ya lo hice», el fallo de la fuente
// deja la tarjeta abierta, cada decisión queda como evento y el aviso de «aprobar sin mirar».
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsCardEvents, opsSettings, tenants, users } from '@/lib/db/schema';
import {
  clampCardLevel,
  registerApprovalSource,
  registerTaskType,
  taskType,
  type ActionCard,
  type ApprovalDecision,
  type ApprovalItem
} from '@/lib/core/capabilities';
import { adsTaskCard } from '@/lib/ads/action-card';
import { importeTexto } from '@/lib/ads/tareas-v2';
import { seoDiscardReason, seoPlanCard } from '@/lib/seo/plan/action-card';
import { cardHistory, cardLevels, decideCard, decidesTooFast, listCards, median, sortCards } from '@/lib/operaciones/cards';

describe('niveles: techo y clase (D1, D2)', () => {
  it('un nivel más autónomo que el techo se sube al techo', () => {
    expect(clampCardLevel({ ceiling: 'N1', actionClass: 'interno' }, 'N0')).toBe('N1');
    expect(clampCardLevel({ ceiling: 'N0', actionClass: 'interno' }, 'N0')).toBe('N0');
    expect(clampCardLevel({ ceiling: 'N1', actionClass: 'interno' }, 'N2')).toBe('N2');
  });
  it('lo que envía, gasta, publica o borra nunca llega a N0', () => {
    for (const cls of ['enviar', 'gastar', 'publicar', 'borrar'] as const) expect(clampCardLevel({ ceiling: 'N0', actionClass: cls }, 'N0')).toBe('N1');
    expect(() => registerTaskType({ key: 'test.envia', label: 'x', module: 'pruebas', dept: 'operaciones', initial: 'N1', ceiling: 'N0', actionClass: 'enviar' })).toThrow();
  });
  it('el nivel inicial no puede estar por debajo del techo, y la clave tiene forma módulo.tipo', () => {
    expect(() => registerTaskType({ key: 'test.mal', label: 'x', module: 'pruebas', dept: 'operaciones', initial: 'N0', ceiling: 'N1', actionClass: 'interno' })).toThrow();
    expect(() => registerTaskType({ key: 'MalaClave', label: 'x', module: 'pruebas', dept: 'operaciones', initial: 'N1', ceiling: 'N1', actionClass: 'interno' })).toThrow();
  });
});

describe('plantillas sin IA (D4)', () => {
  const ads = {
    proposalId: 'p1',
    findingId: 'f1',
    title: 'Cuenta X: la landing da error 500',
    kind: 'landing_caida',
    causeKey: 'landing:c1:https://x.es/',
    severity: 'alta',
    channel: 'interrupcion',
    confidence: 'alta',
    exposure: 42.5,
    currency: 'EUR',
    lines: ['https://x.es/ responde 500 desde las 08:00.'],
    uncheckedSince: null,
    clientName: 'Cliente',
    accountName: 'Cuenta X',
    accountType: null,
    assigneeName: 'Eury',
    dueDate: '2026-12-15',
    failedMessage: null,
    listId: 'lista-1'
  };
  it('Ads: crítica, con impacto, guía del tipo y sin tocar la cuenta', () => {
    const c = adsTaskCard(ads);
    expect(c.taskType).toBe('ads.tarea');
    expect(c.severity).toBe('critico');
    expect(c.impact?.eur).toBe(42.5);
    expect(c.impact?.text).toMatch(/de gasto al día/);
    expect(c.solution).toMatch(/Eury/);
    // Auditoría UX: la solución es una línea de datos, sin coletillas repetidas por tarjeta.
    expect(c.solution).not.toMatch(/Google Ads|\./);
    expect(c.explain.why.length).toBeGreaterThan(20);
    expect(c.explain.steps.length).toBeGreaterThan(0);
    expect(c.explain.evidence).toEqual(ads.lines);
    expect(c.confidence).toEqual({ level: 'alta' });
    expect(c.href).toBe('/dashboard/ads/hallazgos/f1');
  });
  it('Ads: sin comprobar baja la confianza y lo dice; un intento fallido se reintenta', () => {
    const c = adsTaskCard({ ...ads, uncheckedSince: new Date('2026-12-10T10:00:00Z'), failedMessage: 'ClickUp no respondió' });
    expect(c.confidence.level).toBe('baja');
    expect(c.confidence.short).toBe('Sin comprobar · 10 dic');
    expect(c.confidence.missing?.[0]).toMatch(/No se ha podido comprobar/);
    expect(c.applyLabel).toBe('Reintentar la tarea');
    expect(c.explain.evidence[0]).toMatch(/ClickUp no respondió/);
  });
  it('Ads: sin lista de ClickUp, el botón lleva a Hoy y lo dice', () => {
    const c = adsTaskCard({ ...ads, listId: null });
    expect(c.applyHref).toBe('/dashboard/ads#tareas');
    expect(c.applyLabel).toBe('Elegir lista');
    // Es un dato conocido: a la vista en la línea de datos, no entre lo que no sabemos.
    expect(c.solution).toMatch(/sin lista/);
    expect(adsTaskCard(ads).applyHref).toBeNull();
  });
  it('Ads: «/día» solo en lo que se mide al día; lo demás, con su unidad o sin ella', () => {
    const texto = (kind: string, causeKey = 'x') => { const c = adsTaskCard({ ...ads, kind, causeKey, exposure: 1880 }); return `${c.impact?.text} | ${c.expected}`; };
    for (const kind of ['landing_caida', 'rechazo_con_gasto']) expect(texto(kind), kind).toMatch(/de gasto al día \| Dejar de arriesgar [^:]*\/día:/);
    expect(texto('ritmo_gasto')).toMatch(/de desvío este mes/);
    for (const kind of ['ritmo_gasto', 'campana_parada_desbocada', 'caida_leads', 'lote_terminos']) expect(texto(kind), kind).not.toMatch(/día/);
    expect(texto('caida_leads')).toMatch(/1\.?880\s€ en riesgo/);
    expect(texto('campana_parada_desbocada', 'desbocadames:c1')).toMatch(/de más este mes/);
    expect(texto('campana_parada_desbocada', 'desbocada:c1')).toMatch(/de más en un día/);
    expect(importeTexto('10 €', 'exceso_dia')).toBe('10 € de más en un día');
  });
  it('Ads: sin gasto en riesgo no hay impacto inventado', () => {
    expect(adsTaskCard({ ...ads, exposure: null }).impact).toBeNull();
    expect(adsTaskCard({ ...ads, exposure: 0 }).impact).toBeNull();
  });
  const seo = {
    id: 's1',
    projectId: 'pr1',
    title: 'Arreglar 3 página(s) que dan error',
    description: 'Revisa cada URL.',
    urls: ['https://x.es/a', 'https://x.es/b', 'https://x.es/c', 'https://x.es/d', 'https://x.es/e', 'https://x.es/f'],
    estHours: 1,
    priority: 1,
    origin: 'reglas',
    evidence: { impressions: 12000, severity: 'critico' },
    hypothesis: { metric: 'clics', direction: 'sube' as const, windowDays: 28 },
    clientName: 'Cliente',
    projectName: 'SEO Cliente'
  };
  it('SEO: plural, impacto por impresiones, cómo se comprueba y evidencia recortada', () => {
    const c = seoPlanCard(seo);
    expect(c.taskType).toBe('seo.plan_mejora');
    expect(c.problem).toBe('Arreglar 3 páginas que dan error');
    expect(c.severity).toBe('critico');
    expect(c.impact?.text).toMatch(/12\.000 impresiones/);
    expect(c.explain.verify).toMatch(/28 días/);
    expect(c.explain.evidence).toHaveLength(5);
    expect(c.explain.evidence[4]).toBe('y 2 páginas más');
    expect(c.confidence.level).toBe('alta');
    expect(c.href).toBe('/dashboard/projects/pr1/plan');
  });
  it('SEO: sin datos de Search Console lo dice y baja la confianza', () => {
    const c = seoPlanCard({ ...seo, evidence: { severity: 'aviso', overHours: true } });
    expect(c.impact).toBeNull();
    expect(c.confidence.level).toBe('media');
    expect(c.confidence.missing).toHaveLength(1);
    // «No cabe este mes» es un dato conocido: a la vista, no entre lo que no sabemos.
    expect(c.solution).toMatch(/supera las horas/);
    expect(c.explain.why).not.toMatch(/\d+ h/);
  });
  it('SEO: el motivo común se traduce al del plan sin inventar «el cliente no lo quiere»', () => {
    expect(seoDiscardReason('ya_hecho')).toBe('ya_hecho');
    expect(seoDiscardReason('ahora_no')).toBe('no_prioritario');
    expect(seoDiscardReason('no_encaja')).toBe('no_aplica');
    expect(seoDiscardReason('otro')).toBeNull();
    expect(seoDiscardReason(undefined)).toBeNull();
  });
});

describe('orden de la bandeja y mediana', () => {
  const card = (severity: ActionCard['severity'], eur: number | null): ActionCard => ({ taskType: 't', problem: 'p', solution: 's', impact: eur === null ? null : { text: '', eur }, confidence: { level: 'alta' }, severity, context: null, explain: { why: '', steps: [], verify: null, evidence: [] }, applyLabel: 'a', href: null });
  it('crítico primero, después más euros, después lo que más espera', () => {
    const old = new Date('2026-12-01');
    const young = new Date('2026-12-10');
    const r = sortCards([
      { card: card('normal', null), since: old, id: 'a' },
      { card: card('alta', 5), since: young, id: 'b' },
      { card: card('critico', null), since: young, id: 'c' },
      { card: card('alta', 50), since: young, id: 'd' },
      { card: card('alta', 5), since: old, id: 'e' }
    ]);
    expect(r.map((x) => x.id)).toEqual(['c', 'd', 'e', 'b', 'a']);
  });
  it('mediana', () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

// --- Integración con la base de datos --------------------------------------------------------------------------------
const FAKE = { pending: new Set<string>(), decided: [] as { itemId: string; d: ApprovalDecision }[], done: [] as string[], fail: false };
const fakeCard = (id: string): ActionCard => ({ taskType: id.startsWith('own') ? 'test.dueno' : 'test.tarjeta', applyHref: id.startsWith('href') ? '/dashboard/otra' : null, problem: `Problema ${id}`, solution: 'Hacer la prueba', impact: { text: '10 €', eur: 10 }, confidence: { level: 'alta' }, severity: id.startsWith('crit') ? 'critico' : 'normal', context: 'Cliente de prueba', explain: { why: 'Porque sí', steps: [], verify: null, evidence: [] }, applyLabel: 'Aplicar', href: null });
const fakeItem = (id: string): ApprovalItem => ({ sourceKey: 'test.tarjetas', itemId: id, title: id, summaryHtml: id, clientId: null, tool: null, area: 'pruebas', actionClass: 'interno', createdAt: new Date(), href: null, card: fakeCard(id) });
registerTaskType({ key: 'test.tarjeta', label: 'Tarjeta de prueba', module: 'pruebas', dept: 'operaciones', initial: 'N1', ceiling: 'N1', actionClass: 'interno' });
registerTaskType({ key: 'test.dueno', label: 'Tarjeta del dueño', module: 'pruebas', dept: 'operaciones', initial: 'N1', ceiling: 'N1', actionClass: 'interno', decider: 'owner' });
registerApprovalSource({
  key: 'test.tarjetas',
  module: 'pruebas',
  label: 'Tarjetas de prueba',
  delegable: false,
  cards: true,
  classes: ['interno'],
  async listPending() {
    return [...FAKE.pending].map(fakeItem);
  },
  async getItem(_t, id) {
    return FAKE.pending.has(id) ? fakeItem(id) : null;
  },
  async isPending(_t, id) {
    return FAKE.pending.has(id);
  },
  async decide(_t, id, d) {
    if (FAKE.fail) return { ok: false, message: 'La fuente dice que no.' };
    FAKE.pending.delete(id);
    FAKE.decided.push({ itemId: id, d });
    return { ok: true, message: d.decision === 'aprobar' ? 'Aplicada.' : 'Descartada.' };
  },
  async markDoneByHuman(_t, id) {
    FAKE.pending.delete(id);
    FAKE.done.push(id);
    return { ok: true, message: 'Anotada como hecha.' };
  }
});

describe('decideCard (base de datos)', () => {
  const SLUG = 'prueba-tarjeta-accion';
  let T = '';
  let U = 0;
  const who = () => ({ userId: U, name: 'Persona de prueba', isOwner: true });
  const events = () => db.select().from(opsCardEvents).where(eq(opsCardEvents.tenantId, T));
  const cleanup = async () => {
    const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
    if (t) {
      await db.delete(users).where(eq(users.tenantId, t.id));
      await db.delete(tenants).where(eq(tenants.id, t.id));
    }
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Tarjeta de Acción', slug: SLUG }).returning();
    T = t.id;
    const [u] = await db.insert(users).values({ tenantId: T, email: `tarjeta-${Date.now()}@pruebas.kijutech.invalid`, passwordHash: 'x', name: 'Persona de prueba' }).returning();
    U = u.id;
  });
  afterAll(cleanup);

  it('la bandeja lista las tarjetas de la fuente, críticas primero, con su nivel', async () => {
    FAKE.pending = new Set(['a1', 'crit1']);
    const list = (await listCards(T)).filter((c) => c.sourceKey === 'test.tarjetas');
    expect(list.map((c) => c.itemId)).toEqual(['crit1', 'a1']);
    expect(list[0].level).toBe('N1');
    expect(list[0].canMarkDone).toBe(true);
  });

  it('un nivel guardado por encima del techo se recorta', async () => {
    await db.insert(opsSettings).values({ tenantId: T, key: 'card_level:test.tarjeta', value: 'N0' });
    expect((await cardLevels(T)).get('test.tarjeta')).toBe('N1');
    expect(taskType('test.tarjeta')?.ceiling).toBe('N1');
  });

  it('aplicar decide en la fuente, apunta el evento con el tiempo y quien decide', async () => {
    FAKE.pending = new Set(['a1']);
    const r = await decideCard(T, who(), { sourceKey: 'test.tarjetas', itemId: 'a1', decision: 'aplicar', msToDecide: 12_000 });
    expect(r).toEqual({ ok: true, message: 'Aplicada.' });
    expect(FAKE.decided.at(-1)?.d).toMatchObject({ decision: 'aprobar', via: 'panel', how: 'dueno', userId: U });
    const [e] = await events();
    expect(e).toMatchObject({ event: 'aplicada', itemId: 'a1', taskType: 'test.tarjeta', actorUserId: U, msToDecide: 12_000, level: 'N1', title: 'Problema a1' });
  });

  it('una tarjeta ya resuelta no se decide a ciegas', async () => {
    const r = await decideCard(T, who(), { sourceKey: 'test.tarjetas', itemId: 'a1', decision: 'aplicar' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/ya no está pendiente/);
  });

  it('descartar exige motivo, y «otro» exige nota; el motivo llega a la fuente', async () => {
    FAKE.pending = new Set(['d1']);
    expect((await decideCard(T, who(), { sourceKey: 'test.tarjetas', itemId: 'd1', decision: 'descartar' })).ok).toBe(false);
    expect((await decideCard(T, who(), { sourceKey: 'test.tarjetas', itemId: 'd1', decision: 'descartar', reason: 'otro', note: '' })).ok).toBe(false);
    const r = await decideCard(T, who(), { sourceKey: 'test.tarjetas', itemId: 'd1', decision: 'descartar', reason: 'no_encaja', note: 'solo trabaja en Girona' });
    expect(r.ok).toBe(true);
    expect(FAKE.decided.at(-1)?.d).toMatchObject({ decision: 'rechazar', reason: 'no_encaja', note: 'solo trabaja en Girona' });
    const e = (await events()).find((x) => x.itemId === 'd1');
    expect(e).toMatchObject({ event: 'descartada', reason: 'no_encaja', note: 'solo trabaja en Girona' });
  });

  it('«Ya lo hice» cierra sin ejecutar', async () => {
    FAKE.pending = new Set(['h1']);
    const r = await decideCard(T, who(), { sourceKey: 'test.tarjetas', itemId: 'h1', decision: 'hecho' });
    expect(r.ok).toBe(true);
    expect(FAKE.done).toContain('h1');
    expect(FAKE.decided.some((x) => x.itemId === 'h1')).toBe(false);
    expect((await events()).find((x) => x.itemId === 'h1')?.event).toBe('hecha_humano');
  });

  it('si la fuente dice que no, la tarjeta sigue abierta y queda «fallo»', async () => {
    FAKE.pending = new Set(['f1']);
    FAKE.fail = true;
    const r = await decideCard(T, who(), { sourceKey: 'test.tarjetas', itemId: 'f1', decision: 'aplicar', msToDecide: 5000 });
    FAKE.fail = false;
    expect(r).toEqual({ ok: false, message: 'La fuente dice que no.' });
    expect(FAKE.pending.has('f1')).toBe(true);
    const e = (await events()).find((x) => x.itemId === 'f1');
    expect(e).toMatchObject({ event: 'fallo', msToDecide: null });
  });

  it('«la explicación no se entiende» no decide nada', async () => {
    FAKE.pending = new Set(['c1']);
    const r = await decideCard(T, who(), { sourceKey: 'test.tarjetas', itemId: 'c1', decision: 'confusa' });
    expect(r.ok).toBe(true);
    expect(FAKE.pending.has('c1')).toBe(true);
    expect((await events()).find((x) => x.itemId === 'c1')?.event).toBe('explicacion_confusa');
  });

  it('un administrador que no lleva las operaciones decide como «delegado» (no sube la escalera)', async () => {
    FAKE.pending = new Set(['o1']);
    await decideCard(T, { ...who(), isOwner: false }, { sourceKey: 'test.tarjetas', itemId: 'o1', decision: 'aplicar' });
    expect(FAKE.decided.at(-1)?.d.how).toBe('delegado');
  });

  it('si aplicar se hace en otra pantalla, aquí no se aplica', async () => {
    FAKE.pending = new Set(['href1']);
    const r = await decideCard(T, who(), { sourceKey: 'test.tarjetas', itemId: 'href1', decision: 'aplicar' });
    expect(r.ok).toBe(false);
    expect(FAKE.pending.has('href1')).toBe(true);
  });

  it('un tipo «solo dueño» no lo decide otro administrador', async () => {
    FAKE.pending = new Set(['own1']);
    expect((await decideCard(T, { ...who(), isOwner: false }, { sourceKey: 'test.tarjetas', itemId: 'own1', decision: 'aplicar' })).ok).toBe(false);
    expect((await decideCard(T, who(), { sourceKey: 'test.tarjetas', itemId: 'own1', decision: 'aplicar' })).ok).toBe(true);
  });

  it('el historial muestra lo decidido, no los fallos ni las explicaciones confusas', async () => {
    const h = await cardHistory(T);
    expect(h.map((x) => x.event).sort()).toEqual(['aplicada', 'aplicada', 'aplicada', 'descartada', 'hecha_humano']);
  });

  it('aviso de «aprobar sin mirar»: 10 decisiones con mediana < 3 s', async () => {
    expect(await decidesTooFast(T, U)).toBe(false);
    for (let i = 0; i < 10; i++) {
      FAKE.pending = new Set([`r${i}`]);
      await decideCard(T, who(), { sourceKey: 'test.tarjetas', itemId: `r${i}`, decision: 'aplicar', msToDecide: 800 });
    }
    expect(await decidesTooFast(T, U)).toBe(true);
    const n = await db.select().from(opsCardEvents).where(and(eq(opsCardEvents.tenantId, T), eq(opsCardEvents.event, 'aplicada')));
    expect(n.length).toBe(13);
  });
});
