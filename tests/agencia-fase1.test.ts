// Agencia autónoma, fase 1 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §4.1 y «Auditoría»).
// Reglas puras (clases, escalera, plazos, verificación, prioridad del parte, alarmas) y la integración con la base de
// datos de las aprobaciones delegadas en una cuenta de prueba propia (se borra al terminar), con una fuente falsa y el
// lector de interruptores interceptado. Sin Telegram: los botones dl: se prueban llamando al manejador directamente.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsAgentActions, opsApprovalAssignments, opsApprovalPolicies, opsSettings, tenants } from '@/lib/db/schema';
import { autonomyAllowed, clampAutonomy, clampDefault, classOfAction, classOfTool, stricter } from '@/lib/core/action-classes';
import { listTools, registerApprovalSource, setSwitchReader, type ApprovalDecision, type ApprovalItem } from '@/lib/core/capabilities';
import { classifyClientPlan, registerOperacionesCapabilities } from '@/lib/operaciones/agent-capabilities';
import {
  _resetApprovalsClock,
  applyDefault,
  canDecide,
  decideAssignment,
  defaultOnDue,
  dueAtFrom,
  effectiveDefault,
  getAssignment,
  handleApprovalCallback,
  isDue,
  parseStages,
  pickPolicy,
  routeNewItem,
  runApprovals,
  syncAssignments,
  validatePolicy
} from '@/lib/operaciones/approvals';
import { effectiveToolAutonomy, getToolAutonomy, offerExpired, setAgentToolAutonomy, shouldDemoteTool, shouldPromoteTool, TRUST_DEFAULTS, type ToolAgentStats } from '@/lib/operaciones/trust';
import { combineVerify, outboxVerdict, requestVerdict, runActionVerify, verifySuffix } from '@/lib/operaciones/verify';
import { AUTOPILOT_CALLBACK_RE, runTrustLadder } from '@/lib/operaciones/autopilot';
import { evaluate, evaluateAgency, type AgencySnapshot, type Snapshot } from '@/lib/operaciones/health';
import { approvalRefOf, countByKind, type ParaTiEntry } from '@/lib/inicio/para-ti';
import { briefLines, rankItems } from '@/lib/inicio/resumen-matinal';

registerOperacionesCapabilities();

// --- Lector de interruptores interceptado (se registra después del de Operaciones) -----------------------------------
const SW: Record<string, { on: boolean; cfg: Record<string, unknown> }> = {};
const useSwitches = () => setSwitchReader(async (_t, key) => SW[key] ?? { on: false, cfg: {} });
useSwitches();

// --- Fuente falsa ----------------------------------------------------------------------------------------------------
const FAKE = { pending: new Set<string>(), decided: [] as { itemId: string; d: ApprovalDecision }[], fail: false, cls: 'interno' as ApprovalItem['actionClass'] };
const fakeItem = (id: string): ApprovalItem => ({ sourceKey: 'test.fuente', itemId: id, title: `Elemento ${id}`, summaryHtml: id, clientId: null, tool: null, area: 'pruebas', actionClass: FAKE.cls, createdAt: new Date(), href: null });
registerApprovalSource({
  key: 'test.fuente',
  module: 'pruebas',
  label: 'Fuente de pruebas',
  delegable: true,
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
    await new Promise((r) => setTimeout(r, 20));
    if (FAKE.fail) return { ok: false, message: 'La cola dice que no' };
    FAKE.decided.push({ itemId: id, d });
    FAKE.pending.delete(id);
    return { ok: true, message: 'Aplicada' };
  }
});

// =====================================================================================================================
describe('clases de acción (puras)', () => {
  it('lo más estricto gana y sin herramienta es «enviar»', () => {
    expect(stricter('interno', 'borrar')).toBe('borrar');
    expect(stricter('enviar', 'preparar')).toBe('enviar');
    expect(classOfAction(null, {})).toBe('enviar');
    expect(classOfTool({ risk: 'cambio' })).toBe('enviar');
    expect(classOfTool({ risk: 'lectura' })).toBe('leer');
    expect(classOfAction({ risk: 'cambio', actionClass: 'interno', classify: () => { throw new Error('x'); } }, {})).toBe('enviar');
  });
  it('tope de autonomía y decisión por defecto por clase', () => {
    expect(clampAutonomy('enviar', 'autonomo')).toBe('aprobacion');
    expect(clampAutonomy('interno', 'autonomo')).toBe('autonomo');
    expect(autonomyAllowed('borrar', 'autonomo')).toBe(false);
    expect(autonomyAllowed('nunca', 'aprobacion')).toBe(false);
    expect(clampDefault('gastar', 'hacer')).toBe('escalar');
    expect(clampDefault('interno', 'hacer')).toBe('hacer');
  });
  it('G3: editar una ficha quitando datos o dando de baja es «borrar»', () => {
    expect(classifyClientPlan(undefined)).toBeNull();
    expect(classifyClientPlan({ remove: { contacts: ['a'] } } as never)).toBe('borrar');
    expect(classifyClientPlan({ servicesRemove: ['seo'] } as never)).toBe('borrar');
    expect(classifyClientPlan({ profile: { status: 'baja' } } as never)).toBe('borrar');
    expect(classifyClientPlan({ profile: { name: 'Nuevo' } } as never)).toBeNull();
    const tool = listTools().find((t) => t.name === 'actualizar_cliente')!;
    expect(classOfAction(tool, { plan: { remove: { assets: ['x'] } } })).toBe('borrar');
    expect(classOfAction(tool, { plan: { profile: { name: 'x' } } })).toBe('interno');
  });
  it('toda herramienta de cambio de Operaciones declara su clase', () => {
    const sinClase = listTools().filter((t) => t.risk === 'cambio' && t.module === 'operaciones' && !t.actionClass);
    expect(sinClase.map((t) => t.name)).toEqual([]);
  });
});

describe('aprobaciones delegadas (puras)', () => {
  it('regla más concreta: herramienta > cliente > todo; solo encendidas', () => {
    const pols = [
      { id: '1', sourceKey: 'ops.agent_tool', scopeKey: '*', enabled: true },
      { id: '2', sourceKey: 'ops.agent_tool', scopeKey: 'cliente:c1', enabled: true },
      { id: '3', sourceKey: 'ops.agent_tool', scopeKey: 'herramienta:mover_fecha', enabled: true },
      { id: '4', sourceKey: 'ops.agent_tool', scopeKey: 'herramienta:comentar_tarea', enabled: false }
    ];
    expect(pickPolicy(pols, { sourceKey: 'ops.agent_tool', tool: 'mover_fecha', clientId: 'c1' })?.id).toBe('3');
    expect(pickPolicy(pols, { sourceKey: 'ops.agent_tool', tool: 'comentar_tarea', clientId: 'c1' })?.id).toBe('2');
    expect(pickPolicy(pols, { sourceKey: 'ops.agent_tool', tool: null, clientId: null })?.id).toBe('1');
    expect(pickPolicy(pols, { sourceKey: 'ads.task', tool: null, clientId: null })).toBeNull();
  });
  it('etapas válidas, plazos y pausa', () => {
    expect(parseStages([{ type: 'persona', key: '123', name: 'Eury', hours: 500 }, { type: 'ia', key: 'x' }, { type: 'persona', key: 'abc' }])).toEqual([{ type: 'persona', key: '123', name: 'Eury', hours: 168 }]);
    const now = new Date('2026-12-14T10:00:00Z');
    const base = { status: 'abierta', assigneeType: 'persona', dueAt: new Date('2026-12-14T09:00:00Z'), pausedUntil: null };
    expect(isDue(base, now)).toBe(true);
    expect(isDue({ ...base, pausedUntil: new Date('2026-12-14T10:05:00Z') }, now)).toBe(false);
    expect(isDue({ ...base, assigneeType: 'dueno' }, now)).toBe(false);
    // Viernes 18:00 de Madrid + 4 h laborables: se salta el fin de semana.
    const fri = new Date('2026-12-11T17:00:00Z');
    const due = dueAtFrom(fri, 4, new Set());
    expect(due.getUTCDay()).toBe(1);
  });
  it('«se hace» solo si la clase lo admite y el aprobador fue avisado (M5)', () => {
    expect(effectiveDefault('enviar', 'hacer')).toBe('escalar');
    expect(defaultOnDue({ actionClass: 'interno', defaultAction: 'hacer', notifiedAt: null })).toBe('escalar');
    expect(defaultOnDue({ actionClass: 'interno', defaultAction: 'hacer', notifiedAt: new Date() })).toBe('hacer');
    expect(defaultOnDue({ actionClass: 'borrar', defaultAction: 'hacer', notifiedAt: new Date() })).toBe('escalar');
  });
  it('solo decide el asignado o el dueño', () => {
    const a = { assigneeType: 'persona', assigneeKey: '111' };
    expect(canDecide(a, { clickupUserId: '111', isOwner: false })).toEqual({ ok: true, how: 'delegado' });
    expect(canDecide(a, { clickupUserId: '222', isOwner: false }).ok).toBe(false);
    expect(canDecide(a, { clickupUserId: null, isOwner: false }).ok).toBe(false);
    expect(canDecide(a, { clickupUserId: '222', isOwner: true })).toEqual({ ok: true, how: 'dueno' });
  });
  it('una fuente no delegable (correos a clientes) no admite reglas', () => {
    expect(validatePolicy({ sourceKey: 'core.client_message', scopeKey: '*', stages: [{ type: 'persona', key: '1', name: 'x', hours: 4 }], defaultAction: 'escalar', enabled: true })).toMatch(/no admite|no existe/);
  });
});

describe('confianza y verificación (puras)', () => {
  const st = (p: Partial<ToolAgentStats>): ToolAgentStats => ({ tool: 'mover_fecha', agentKey: 'principal', actionClass: 'interno', approved: 0, corrected: 0, rejected: 0, auto: 0, reverted: 0, verifyFailed: 0, ...p });
  it('subir: 30 decisiones del dueño y 95 %; nunca en clases que no lo admiten', () => {
    expect(shouldPromoteTool(st({ approved: 30 }), 'interno', 'aprobacion', TRUST_DEFAULTS)).toBe(true);
    expect(shouldPromoteTool(st({ approved: 29 }), 'interno', 'aprobacion', TRUST_DEFAULTS)).toBe(false);
    expect(shouldPromoteTool(st({ approved: 40 }), 'enviar', 'aprobacion', TRUST_DEFAULTS)).toBe(false);
    expect(shouldPromoteTool(st({ approved: 40, reverted: 1 }), 'interno', 'aprobacion', TRUST_DEFAULTS)).toBe(false);
  });
  it('bajar: una reversión o un fallo de comprobación bastan', () => {
    expect(shouldDemoteTool(st({ reverted: 1 }), 'autonomo', TRUST_DEFAULTS)).toBe(true);
    expect(shouldDemoteTool(st({ verifyFailed: 1 }), 'autonomo', TRUST_DEFAULTS)).toBe(true);
    expect(shouldDemoteTool(st({ approved: 7, rejected: 3 }), 'autonomo', TRUST_DEFAULTS)).toBe(true);
    expect(shouldDemoteTool(st({ reverted: 1 }), 'aprobacion', TRUST_DEFAULTS)).toBe(false);
  });
  it('la oferta caduca a los 7 días y el botón ap:to cabe en el patrón', () => {
    const now = new Date('2026-12-20T10:00:00Z');
    expect(offerExpired({ tool: 't', agent: 'a', at: '2026-12-14T10:00:00Z' }, now)).toBe(false);
    expect(offerExpired({ tool: 't', agent: 'a', at: '2026-12-12T10:00:00Z' }, now)).toBe(true);
    expect('ap:to:ab12cd34'.match(AUTOPILOT_CALLBACK_RE)?.slice(1, 3)).toEqual(['to', 'ab12cd34']);
    expect('ap:due:86c1abc'.match(AUTOPILOT_CALLBACK_RE)?.[1]).toBe('due');
  });
  it('verificación sin peticiones a ClickUp: bandeja de salida y encargos', () => {
    expect(outboxVerdict(null).status).toBe('fallo');
    expect(outboxVerdict({ status: 'hecho', lastError: null }).status).toBe('ok');
    expect(outboxVerdict({ status: 'pendiente', lastError: null }).status).toBe('pendiente');
    expect(outboxVerdict({ status: 'fallido', lastError: 'Lista' }).detail).toMatch(/Lista/);
    expect(requestVerdict({ status: 'creado', clickupTaskId: 'x' }).status).toBe('ok');
    expect(requestVerdict({ status: 'pendiente_clickup', clickupTaskId: null }).status).toBe('pendiente');
    expect(combineVerify([{ status: 'ok', detail: 'a' }, { status: 'pendiente', detail: 'b' }]).status).toBe('pendiente');
    expect(combineVerify([{ status: 'ok', detail: 'a' }, { status: 'fallo', detail: 'b' }]).status).toBe('fallo');
    expect(verifySuffix({ status: 'ok', detail: '' })).toMatch(/comprobado/);
    expect(verifySuffix({ status: 'pendiente', detail: '' })).toMatch(/pendiente de comprobar/);
    expect(verifySuffix({ status: 'sin_comprobar', detail: '' })).toBe('');
  });
});

describe('Para ti, parte priorizado y alarmas (puras)', () => {
  const e = (p: Partial<ParaTiEntry>): ParaTiEntry => ({ key: 'a-1', kind: 'agente', title: 'T', detail: null, clientName: null, since: new Date('2026-12-10T08:00:00Z'), urgent: false, href: null, ...p });
  it('lo delegado y en plazo no cuenta en la barra', () => {
    const list = [e({ key: 'a-1' }), e({ key: 'a-2', delegated: { to: 'Eury', dueAt: null } })];
    expect(countByKind(list).find((c) => c.kind === 'agente')?.count).toBe(1);
    expect(approvalRefOf({ key: 'a-xyz' })).toBe('ops.agent_tool:xyz');
    expect(approvalRefOf({ key: 'adst-9' })).toBe('ads.task:9');
    expect(approvalRefOf({ key: 'p-9' })).toBeNull();
  });
  it('prioridad por código y máximos por bloque', () => {
    const now = new Date('2026-12-11T09:00:00Z');
    const ranked = rankItems([e({ key: 'a-1', since: new Date('2026-12-11T08:00:00Z') }), e({ key: 'a-2', urgent: true }), e({ key: 'a-3', delegated: { to: 'x', dueAt: null } }), e({ key: 'o-1', kind: 'mensajes' })], { now });
    expect(ranked.map((r) => r.key)).toEqual(['a-2', 'o-1', 'a-1']);
    const lines = briefLines({ decide: ranked, totalDecide: ranked.length, failed: ['a', 'b', 'c', 'd'], good: { auto: 2, delegated: 0 } }, { decide: 2, failed: 3 });
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/y 1 más/);
    expect(lines[1].split('\n')).toHaveLength(4);
  });
  it('alarmas por umbral; sin datos de la agencia, Salud igual que antes', () => {
    const a: AgencySnapshot = { failPct: 8, minEvents: 10, overdueMax: 5, windowMin: 60, actionsTotal: 20, actionsBad: 2, verifyFailed: 0, overdue: 6, jobsTotal: 5, jobsFailed: 5 };
    const st = Object.fromEntries(evaluateAgency(a).map((c) => [c.key, c.status]));
    expect(st).toEqual({ agencia_fallos: 'aviso', agencia_verificacion: 'ok', agencia_aprob_vencidas: 'aviso', agencia_trabajos: 'ok' });
    const snap: Snapshot = { heartbeatAgeS: 10, notificationsFailed: 0, notificationsStuck: 0, outboxFailed: 0, outboxStuck: 0, requestsError: 0, requestsStuck: 0, emailsError: 0, emailsStuck: 0, watchError: null, telegramError: null, aiFailedHour: 0, aiTotalHour: 0, clickupPeakPerMin: 0 };
    expect(evaluate(snap).some((c) => c.key.startsWith('agencia_'))).toBe(false);
    expect(evaluate({ ...snap, agencia: a }).filter((c) => c.key.startsWith('agencia_'))).toHaveLength(4);
  });
});

// =====================================================================================================================
describe('aprobaciones delegadas (base de datos)', () => {
  const SLUG = 'agf1-test-cuenta';
  let T = '';
  let policyId = '';
  const ASSIGNEE = '700000001';
  const OTHER = '700000002';

  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    useSwitches();
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba agencia fase 1', slug: SLUG }).returning();
    T = t.id;
    const [p] = await db.insert(opsApprovalPolicies).values({ tenantId: T, sourceKey: 'test.fuente', scopeKey: '*', stages: [{ type: 'persona', key: ASSIGNEE, name: 'Eury', hours: 4 }], defaultAction: 'hacer' }).returning();
    policyId = p.id;
  });
  afterAll(async () => {
    await cleanup();
    for (const k of Object.keys(SW)) delete SW[k];
  });

  const open = async (itemId: string, extra: Partial<typeof opsApprovalAssignments.$inferInsert> = {}) => {
    FAKE.pending.add(itemId);
    const [a] = await db
      .insert(opsApprovalAssignments)
      .values({ tenantId: T, sourceKey: 'test.fuente', itemId, policyId, title: `Elemento ${itemId}`, actionClass: 'interno', assigneeType: 'persona', assigneeKey: ASSIGNEE, assigneeName: 'Eury', dueAt: new Date(Date.now() + 3600_000), defaultAction: 'hacer', notifiedAt: new Date(), ...extra })
      .returning();
    return a;
  };

  it('apagado: no se crea nada, el planificador no hace nada y la autonomía es la de siempre (M4)', async () => {
    SW.agencia_aprobaciones = { on: false, cfg: {} };
    FAKE.pending.add('off-1');
    expect(await routeNewItem(T, 'test.fuente', 'off-1')).toBeNull();
    expect(await syncAssignments(T)).toEqual({ created: 0, closed: 0 });
    _resetApprovalsClock();
    expect((await runApprovals(T)).skipped).toBe(true);
    expect(await db.select().from(opsApprovalAssignments).where(eq(opsApprovalAssignments.tenantId, T))).toHaveLength(0);
    // Confianza apagada: aunque haya autonomía por agente guardada, manda la de la herramienta.
    SW.agencia_confianza = { on: false, cfg: {} };
    await setAgentToolAutonomy(T, 'mover_fecha', 'principal', 'autonomo', 'interno');
    expect(await effectiveToolAutonomy(T, 'mover_fecha', 'principal', 'interno')).toBe(await getToolAutonomy(T, 'mover_fecha'));
    expect(await runActionVerify(T)).toEqual({ checked: 0, failed: 0 });
    expect(await runTrustLadder(T)).toEqual({ demoted: 0, offered: 0 });
    // Encendida, la del agente con el tope de la clase.
    SW.agencia_confianza = { on: true, cfg: {} };
    expect(await effectiveToolAutonomy(T, 'mover_fecha', 'principal', 'interno')).toBe('autonomo');
    expect(await effectiveToolAutonomy(T, 'mover_fecha', 'principal', 'borrar')).toBe('aprobacion');
    SW.agencia_confianza = { on: false, cfg: {} };
    FAKE.pending.delete('off-1');
  });

  it('encendido sin Telegram: no se puede avisar al aprobador y pasa al dueño sin esperar al plazo', async () => {
    SW.agencia_aprobaciones = { on: true, cfg: { syncEveryMin: 2, defaultHours: 24 } };
    FAKE.pending.add('on-1');
    // Revisión global (11 dic): devuelve «ya enrutado» (escalado) para que quien propone no avise al dueño otra vez.
    expect(await routeNewItem(T, 'test.fuente', 'on-1')).toMatchObject({ escalated: true });
    const [a] = await db.select().from(opsApprovalAssignments).where(and(eq(opsApprovalAssignments.tenantId, T), eq(opsApprovalAssignments.itemId, 'on-1')));
    expect(a.assigneeType).toBe('dueno');
    expect(a.stage).toBe(1);
    await db.delete(opsApprovalAssignments).where(eq(opsApprovalAssignments.id, a.id));
    FAKE.pending.delete('on-1');
  });

  it('botón dl: de alguien que no es el asignado: rechazado y sin cambios', async () => {
    const a = await open('btn-1');
    const r = await handleApprovalCallback(T, `dl:ok:${a.id}`, { clickupUserId: OTHER, username: 'Otra' }, false);
    expect(r.answer).toMatch(/no es tuya/);
    expect((await getAssignment(T, a.id))?.status).toBe('abierta');
    expect(FAKE.decided.some((x) => x.itemId === 'btn-1')).toBe(false);
    // El asignado sí: se aplica en la cola de origen como «delegado».
    const ok = await handleApprovalCallback(T, `dl:ok:${a.id}`, { clickupUserId: ASSIGNEE, username: 'Eury' }, false);
    expect(ok.answer).toMatch(/Aprobada/);
    const d = FAKE.decided.find((x) => x.itemId === 'btn-1')!;
    expect(d.d).toMatchObject({ decision: 'aprobar', how: 'delegado', via: 'telegram', byName: 'Eury' });
    // Un botón repetido ya no hace nada.
    expect((await handleApprovalCallback(T, `dl:ok:${a.id}`, { clickupUserId: ASSIGNEE, username: 'Eury' }, false)).answer).toMatch(/ya estaba decidida/);
    expect(FAKE.decided.filter((x) => x.itemId === 'btn-1')).toHaveLength(1);
  });

  it('dos decisiones a la vez: solo una se aplica (reclamo atómico)', async () => {
    const a = await open('race-1');
    const actor = { clickupUserId: ASSIGNEE, isOwner: false };
    const [r1, r2] = await Promise.all([
      decideAssignment(T, a.id, { decision: 'aprobar', byName: 'Eury', via: 'telegram', actor }),
      decideAssignment(T, a.id, { decision: 'rechazar', byName: 'Eury', via: 'panel', actor })
    ]);
    expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
    expect(FAKE.decided.filter((x) => x.itemId === 'race-1')).toHaveLength(1);
  });

  it('el dueño puede decidir cualquiera (cuenta como dueño)', async () => {
    const a = await open('own-1');
    const r = await decideAssignment(T, a.id, { decision: 'rechazar', byName: 'Enric', via: 'panel', note: 'No toca', actor: { clickupUserId: null, isOwner: true } });
    expect(r.ok).toBe(true);
    expect(FAKE.decided.find((x) => x.itemId === 'own-1')?.d).toMatchObject({ how: 'dueno', note: 'No toca' });
  });

  it('si la cola no acepta la decisión: «error», sin bucle (M5)', async () => {
    const a = await open('err-1');
    FAKE.fail = true;
    const r = await decideAssignment(T, a.id, { decision: 'aprobar', byName: 'Eury', via: 'telegram', actor: { clickupUserId: ASSIGNEE, isOwner: false } });
    FAKE.fail = false;
    expect(r.ok).toBe(false);
    expect((await getAssignment(T, a.id))?.status).toBe('error');
    // La sincronización no lo vuelve a asignar mientras siga con error.
    _resetApprovalsClock();
    const s = await syncAssignments(T);
    expect(s.created).toBe(0);
    FAKE.pending.delete('err-1');
  });

  it('plazo vencido: «se hace» si fue avisado; sin aviso, escala; en pausa, espera', async () => {
    const past = new Date(Date.now() - 60_000);
    const a = await open('due-1', { dueAt: past });
    expect(await applyDefault(T, a)).toBe('hacer');
    expect(FAKE.decided.find((x) => x.itemId === 'due-1')?.d).toMatchObject({ decision: 'aprobar', how: 'plazo', via: 'plazo' });
    const b = await open('due-2', { dueAt: past, notifiedAt: null });
    expect(await applyDefault(T, b)).toBe('escalada');
    const b2 = await getAssignment(T, b.id);
    expect(b2?.assigneeType).toBe('dueno');
    expect(FAKE.decided.some((x) => x.itemId === 'due-2')).toBe(false);
    const c = await open('due-3', { dueAt: past, pausedUntil: new Date(Date.now() + 600_000) });
    expect(await applyDefault(T, c)).toBe('no_vence');
    FAKE.pending.delete('due-2');
    FAKE.pending.delete('due-3');
  });

  it('lo decidido por otro camino se cierra en la sincronización', async () => {
    const a = await open('fuera-1');
    FAKE.pending.delete('fuera-1');
    const s = await syncAssignments(T);
    expect(s.closed).toBeGreaterThanOrEqual(1);
    expect((await getAssignment(T, a.id))?.status).toBe('cerrada');
  });

  it('lo propuesto tras leer una web (I13) y las fichas de cliente no se delegan', async () => {
    const { OPS_AGENT_TOOL_SOURCE } = await import('@/lib/operaciones/agent-capabilities');
    const [u, f, n] = await db
      .insert(opsAgentActions)
      .values([
        { tenantId: T, kind: 'agent_tool', status: 'propuesto', autonomy: 'aprobacion', summary: 's', proposal: { tool: 'mover_fecha', data: {}, untrusted: true }, dedupeKey: 'agf1:u', tool: 'mover_fecha', agentKey: 'principal', actionClass: 'interno' },
        { tenantId: T, kind: 'agent_tool', status: 'propuesto', autonomy: 'aprobacion', summary: 's', proposal: { tool: 'actualizar_cliente', data: {} }, dedupeKey: 'agf1:f', tool: 'actualizar_cliente', agentKey: 'principal', actionClass: 'interno' },
        { tenantId: T, kind: 'agent_tool', status: 'propuesto', autonomy: 'aprobacion', summary: 's', proposal: { tool: 'mover_fecha', data: {} }, dedupeKey: 'agf1:n', tool: 'mover_fecha', agentKey: 'principal', actionClass: 'interno' }
      ])
      .returning();
    expect((await OPS_AGENT_TOOL_SOURCE.getItem!(T, u.id))?.delegable).toBe(false);
    expect((await OPS_AGENT_TOOL_SOURCE.getItem!(T, f.id))?.delegable).toBe(false);
    expect((await OPS_AGENT_TOOL_SOURCE.getItem!(T, n.id))?.delegable).toBe(true);
    await db.delete(opsAgentActions).where(eq(opsAgentActions.tenantId, T));
  });

  it('si la cola falla pero ya no está pendiente (decidida por otra vía), se cierra sin aviso de error', async () => {
    const a = await open('gone-1');
    FAKE.fail = true;
    const pending = FAKE.pending;
    // La cola dice que no y, además, ya no lo tiene pendiente.
    const orig = pending.has.bind(pending);
    pending.has = (id: string) => (id === 'gone-1' ? false : orig(id));
    const r = await decideAssignment(T, a.id, { decision: 'aprobar', byName: 'Eury', via: 'telegram', actor: { clickupUserId: ASSIGNEE, isOwner: false } });
    FAKE.fail = false;
    pending.has = orig;
    expect(r.ok).toBe(false);
    expect((await getAssignment(T, a.id))?.status).toBe('cerrada');
    pending.delete('gone-1');
  });

  it('simulación del mes: las comprobaciones fallidas se cuentan en la base sin error (alarma agencia_verificacion)', async () => {
    const { verifyFailuresSince } = await import('@/lib/operaciones/verify');
    await db.insert(opsAgentActions).values({ tenantId: T, kind: 'agent_tool', status: 'auto', autonomy: 'autonomo', summary: 's', proposal: {}, dedupeKey: 'agf1:vf', tool: 'mover_fecha', agentKey: 'principal', verifyStatus: 'fallo', verifiedAt: new Date() });
    try {
      expect(await verifyFailuresSince(T, new Date(Date.now() - 3600_000))).toBe(1);
    } finally {
      await db.delete(opsAgentActions).where(eq(opsAgentActions.tenantId, T));
    }
  });

  it('la estadística de la escalera no cuenta lo aprobado por un delegado (M2)', async () => {
    await db.insert(opsAgentActions).values([
      { tenantId: T, kind: 'agent_tool', status: 'aprobado', autonomy: 'aprobacion', summary: 's', proposal: {}, dedupeKey: 'agf1:1', tool: 'mover_fecha', agentKey: 'principal', decidedHow: 'delegado' },
      { tenantId: T, kind: 'agent_tool', status: 'aprobado', autonomy: 'aprobacion', summary: 's', proposal: {}, dedupeKey: 'agf1:2', tool: 'mover_fecha', agentKey: 'principal' }
    ]);
    const { getTrustStats } = await import('@/lib/operaciones/trust');
    const s = (await getTrustStats(T, 30)).find((x) => x.tool === 'mover_fecha' && x.agentKey === 'principal');
    expect(s?.approved).toBe(1);
    await db.delete(opsSettings).where(eq(opsSettings.tenantId, T));
  });
});
