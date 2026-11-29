// Módulo Google Ads · Avisos y tareas (29 nov 2026; docs/ads/DISENO-AVISOS-TAREAS.md, «Decisión final (v2)»).
//  - Reglas puras: a quién va cada aviso (con la caída al dueño), columnas de personas, tramos que faltan, parte por
//    persona a su hora, claves con el hash de la causa y si un hallazgo puede tener tarea (y en qué modo).
//  - Con la base de datos (cuenta de prueba propia que se borra al terminar) y una fuente de trabajo FALSA registrada en
//    la prueba (nunca ClickUp): una propuesta por hallazgo, modo sombra sin nada automático, dos aprobaciones a la vez
//    crean UNA tarea, «Encargar» cierra la propuesta, la automática solo con avisos encendidos, no se vuelve a proponer
//    con la tarea de la misma causa abierta, caducidad y cuentas simuladas sin tarea real.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsFindingResponses, adsFindings, adsSettings, adsTaskProposals, clients, tenants } from '@/lib/db/schema';
import { registerWorkSource, workSource, type NewTaskInput, type WorkSource } from '@/lib/core/capabilities';
import {
  autoBlockedReason,
  causeHash,
  columnPeople,
  deliveryKey,
  dueDays,
  missingParts,
  parteDue,
  resolveRecipients,
  routesFor,
  taskDecision,
  type PersonLite
} from '@/lib/ads/avisos-rules';

const person = (id: string, x: Partial<PersonLite> = {}): PersonLite => ({
  profileId: id,
  name: `Persona ${id.slice(0, 4)}`,
  userId: 10,
  userEmail: `${id.slice(0, 4)}@kijutech.com`,
  userDeleted: false,
  clickupUserId: `cu-${id.slice(0, 4)}`,
  email: `${id.slice(0, 4)}@kijutech.com`,
  telegramLinked: true,
  timezone: 'America/Santo_Domingo',
  workStart: '09:00',
  workDays: [1, 2, 3, 4, 5],
  isOwner: false,
  ...x
});
const EURY = '11111111-1111-1111-1111-111111111111';
const ANA = '22222222-2222-2222-2222-222222222222';
const owner = { name: 'Enric', clickupUserId: 'cu-owner', email: 'enric@kijutech.com', telegramLinked: true, userId: 1 };

describe('Avisos y tareas · a quién va cada aviso', () => {
  const people = new Map([
    [EURY, person(EURY, { name: 'Eury', clickupUserId: 'cu-eury' })],
    [ANA, person(ANA, { name: 'Ana', clickupUserId: 'cu-ana', telegramLinked: false })]
  ]);
  const ctx = { people, owner, gestorClickupId: null as string | null };

  it('sin reparto, todo al dueño por Telegram (como antes)', () => {
    expect(routesFor('cuenta_no_sirve', [])).toEqual([{ target: 'dueno', channels: { telegram: true, email: false } }]);
    const r = resolveRecipients('cuenta_no_sirve', [], ctx);
    expect(r.fellBack).toBe(false);
    expect(r.recipients).toEqual([{ target: 'dueno', name: 'Enric', clickupUserId: 'cu-owner', email: 'enric@kijutech.com', channels: { telegram: true, email: false } }]);
  });

  it('a Eury por Telegram y correo, y a mí solo por correo', () => {
    const routes = [
      { kind: 'landing_caida', target: `p:${EURY}`, channels: 'telegram,email' },
      { kind: 'landing_caida', target: 'dueno', channels: 'email' }
    ];
    const r = resolveRecipients('landing_caida', routes, ctx);
    expect(r.fellBack).toBe(false);
    expect(r.recipients.map((x) => [x.target, x.channels])).toEqual([
      [`p:${EURY}`, { telegram: true, email: true }],
      ['dueno', { telegram: false, email: true }]
    ]);
  });

  it('una persona sin Telegram vinculado recibe solo lo que puede; si no puede nada, va al dueño', () => {
    const both = resolveRecipients('ritmo_gasto', [{ kind: 'ritmo_gasto', target: `p:${ANA}`, channels: 'telegram,email' }], ctx);
    expect(both.fellBack).toBe(false);
    expect(both.recipients[0].channels).toEqual({ telegram: false, email: true });
    expect(both.problems.join(' ')).toMatch(/sin Telegram vinculado/);
    const tgOnly = resolveRecipients('ritmo_gasto', [{ kind: 'ritmo_gasto', target: `p:${ANA}`, channels: 'telegram' }], ctx);
    expect(tgOnly.fellBack).toBe(true);
    expect(tgOnly.recipients).toEqual([expect.objectContaining({ target: 'dueno', channels: { telegram: true, email: false } })]);
  });

  // feature/ads-final-avisos2: «Nada» en todas las casillas calla un tipo estadístico (solo en Hoy); un hecho, el
  // lanzamiento o el técnico nunca se callan: caen al dueño (regla dura).
  it('todas las casillas vacías: el estadístico se calla; el hecho cae al dueño', () => {
    const r = resolveRecipients('cambio_ajeno', [{ kind: 'cambio_ajeno', target: 'dueno', channels: '' }], ctx);
    expect(r).toMatchObject({ recipients: [], fellBack: false, muted: true });
    const h = resolveRecipients('landing_caida', [{ kind: 'landing_caida', target: 'dueno', channels: '' }], ctx);
    expect(h.fellBack).toBe(true);
    expect(h.recipients[0].target).toBe('dueno');
  });

  it('el gestor de la cuenta: su ficha, el dueño si es él, y al dueño si la cuenta no tiene responsable', () => {
    const routes = [{ kind: 'llamadas', target: 'gestor', channels: 'telegram' }];
    expect(resolveRecipients('llamadas', routes, { ...ctx, gestorClickupId: 'cu-eury' }).recipients[0].target).toBe(`p:${EURY}`);
    expect(resolveRecipients('llamadas', routes, { ...ctx, gestorClickupId: 'cu-owner' }).recipients[0].target).toBe('dueno');
    const none = resolveRecipients('llamadas', routes, { ...ctx, gestorClickupId: null });
    expect(none.fellBack).toBe(true);
    expect(none.problems.join(' ')).toMatch(/responsable/);
    const unknown = resolveRecipients('llamadas', routes, { ...ctx, gestorClickupId: 'cu-nadie' });
    expect(unknown.fellBack).toBe(true);
  });

  it('el gestor y la persona explícita que son la misma suman canales en una sola entrega', () => {
    const routes = [
      { kind: 'llamadas', target: 'gestor', channels: 'telegram' },
      { kind: 'llamadas', target: `p:${EURY}`, channels: 'email' }
    ];
    const r = resolveRecipients('llamadas', routes, { ...ctx, gestorClickupId: 'cu-eury' });
    expect(r.recipients).toHaveLength(1);
    expect(r.recipients[0].channels).toEqual({ telegram: true, email: true });
  });

  it('sin dueño configurado y sin nadie, no hay a quién (y lo dice)', () => {
    const r = resolveRecipients('cuenta_no_sirve', [], { people, owner: null, gestorClickupId: null });
    expect(r.recipients).toEqual([]);
    expect(r.fellBack).toBe(true);
    expect(r.problems.join(' ')).toMatch(/dueño no está configurado/);
  });
});

describe('Avisos y tareas · personas, parte y claves', () => {
  it('columnas: sin el dueño, sin usuarios borrados y sin el usuario de pruebas', () => {
    const list = [person(EURY, { name: 'Eury' }), person(ANA, { isOwner: true }), person('33333333-3333-3333-3333-333333333333', { userDeleted: true }), person('44444444-4444-4444-4444-444444444444', { userEmail: 'Pruebas@Kijutech.com' })];
    expect(columnPeople(list, 'pruebas@kijutech.com').map((p) => p.name)).toEqual(['Eury']);
  });

  it('qué tramo le falta a cada persona', () => {
    expect(missingParts({ userId: null, clickupUserId: null, telegramLinked: false, email: null })).toEqual(['sin usuario', 'sin miembro de ClickUp', 'sin correo']);
    expect(missingParts({ userId: 3, clickupUserId: 'x', telegramLinked: false, email: 'a@b.c' })).toEqual(['sin Telegram vinculado']);
    expect(missingParts({ userId: 3, clickupUserId: 'x', telegramLinked: true, email: 'a@b.c' })).toEqual([]);
  });

  it('el parte, a su hora de inicio en su zona, en sus días y como mucho 6 horas después', () => {
    expect(parteDue({ hour: 9, minute: 0, weekday: 1 }, '09:00', [1, 2, 3, 4, 5])).toBe(true);
    expect(parteDue({ hour: 8, minute: 59, weekday: 1 }, '09:00', [1, 2, 3, 4, 5])).toBe(false);
    expect(parteDue({ hour: 15, minute: 0, weekday: 1 }, '09:00', [1, 2, 3, 4, 5])).toBe(false);
    expect(parteDue({ hour: 10, minute: 0, weekday: 6 }, '09:00', [1, 2, 3, 4, 5])).toBe(false);
    expect(parteDue({ hour: 10, minute: 0, weekday: 0 }, '09:00', [7])).toBe(true);
  });

  it('las claves llevan el hash de la causa y caben en la cola', () => {
    const long = 'x'.repeat(300);
    expect(causeHash(long)).toMatch(/^[0-9a-f]{16}$/);
    expect(causeHash(long)).toBe(causeHash(long));
    expect(causeHash('a')).not.toBe(causeHash('b'));
    const f = { kind: 'landing_caida', causeKey: long, episodeStartedAt: new Date('2026-11-29T10:00:00Z') };
    const k = deliveryKey(f, `p:${EURY}`, 'telegram');
    expect(k.length).toBeLessThanOrEqual(200);
    expect(k).toMatch(/^ads:3:/);
    expect(deliveryKey(f, `p:${EURY}`, 'email')).not.toBe(k);
    expect(deliveryKey(f, 'dueno', 'telegram')).not.toBe(k);
    expect(deliveryKey({ ...f, episodeStartedAt: new Date('2026-11-30T10:00:00Z') }, `p:${EURY}`, 'telegram')).not.toBe(k);
  });
});

describe('Avisos y tareas · ¿tarea? (sin IA ni ruido)', () => {
  const base = { kind: 'landing_caida', rule: { mode: 'automatica', assignee: null, dueDays: null }, simulated: false, hasClient: true, shadow: false, hasUsualList: true, channel: 'interrupcion', confidence: 'alta' };
  it('automática solo en los hechos, con cuenta real, avisos encendidos y lista habitual', () => {
    expect(taskDecision(base)).toEqual({ propose: true, mode: 'automatica', note: null });
    expect(taskDecision({ ...base, kind: 'ritmo_gasto' })).toMatchObject({ propose: true, mode: 'aprobacion' });
    expect(taskDecision({ ...base, shadow: true })).toMatchObject({ propose: true, mode: 'aprobacion', note: expect.stringMatching(/sombra/) });
    expect(taskDecision({ ...base, simulated: true })).toMatchObject({ propose: true, mode: 'aprobacion', note: expect.stringMatching(/simulada/) });
    expect(taskDecision({ ...base, hasUsualList: false })).toMatchObject({ propose: true, mode: 'aprobacion', note: expect.stringMatching(/lista habitual/) });
  });
  it('nunca con el tipo 15, sin cliente ni sin regla', () => {
    expect(taskDecision({ ...base, kind: 'fuente_sin_datos' }).propose).toBe(false);
    expect(taskDecision({ ...base, hasClient: false })).toMatchObject({ propose: false, reason: expect.stringMatching(/cliente/) });
    expect(taskDecision({ ...base, rule: null }).propose).toBe(false);
    expect(taskDecision({ ...base, rule: { mode: 'no', assignee: null, dueDays: null } }).propose).toBe(false);
  });
  it('qué tipos admiten la automática y el plazo', () => {
    for (const k of ['cuenta_no_sirve', 'rechazo_con_gasto', 'landing_caida', 'campana_parada_desbocada']) expect(autoBlockedReason(k)).toBeNull();
    // Tanda 3B (A2): el lanzamiento sigue urgente, pero su tarea pasa por aprobación hasta calibrar.
    expect(autoBlockedReason('lanzamiento')).toMatch(/hechos/);
    expect(autoBlockedReason('ritmo_gasto')).toMatch(/hechos/);
    expect(autoBlockedReason('fuente_sin_datos')).toMatch(/nunca/);
    expect(dueDays({ mode: 'aprobacion', assignee: null, dueDays: 3 }, 10)).toBe(3);
    expect(dueDays(null, 10)).toBe(10);
    expect(dueDays(null, null)).toBe(7);
  });
});

describe('Avisos y tareas con la base de datos (fuente de trabajo falsa)', () => {
  const SLUG = 'prueba-ads-avisos';
  let tid = '';
  let prev: WorkSource | null = null;
  const calls: NewTaskInput[] = [];
  const created = new Map<string, string>();
  const openRefs = new Set<string>();
  const ids: Record<string, string> = {};
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  const fake: WorkSource = {
    completedSince: async () => ({ items: [], cursor: null }),
    clientCompleted: async () => [],
    workload: async () => null,
    askAboutTask: async () => false,
    // Como Operaciones: la misma clave devuelve el mismo encargo; tarda un poco para que dos aprobaciones se solapen.
    createTask: async (_t, input) => {
      calls.push(input);
      await new Promise((r) => setTimeout(r, 60));
      const key = input.dedupeKey ?? `sin-clave-${calls.length}`;
      if (!created.has(key)) created.set(key, crypto.randomUUID());
      const ref = created.get(key)!;
      openRefs.add(ref);
      return { ok: true, ref, url: `https://app.clickup.com/t/${ref.slice(0, 8)}`, message: 'Encargo creado.' };
    },
    taskOptions: async () => ({ lists: [{ id: 'L1', name: 'Google Ads' }], members: [{ id: 'M1', name: 'Eury' }], defaults: { listId: 'L1', assigneeId: 'M1', dueDays: 3 } }),
    requestStatus: async (_t, refs) => refs.map((ref) => ({ ref, doneAt: null, cancelled: !openRefs.has(ref) }))
  };
  const finding = async (accountId: string, kind: string, cause: string, status = 'abierto') => {
    const [f] = await db.insert(adsFindings).values({ tenantId: tid, accountId, kind, causeKey: cause, channel: kind === 'ritmo_gasto' ? 'parte' : 'interrupcion', confidence: 'alta', title: `Prueba ${kind}`, status, evidence: { lines: ['línea de prueba'] } }).returning();
    return f.id;
  };
  const proposal = async (findingId: string) => (await db.select().from(adsTaskProposals).where(eq(adsTaskProposals.findingId, findingId)))[0];
  const who = { id: null, name: 'Prueba', email: 'prueba@kijutech.com' };

  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads avisos', slug: SLUG }).returning();
    tid = t.id;
    await db.insert(adsSettings).values({ tenantId: tid, authMode: 'service_account', alertsEnabled: false });
    const [c] = await db.insert(clients).values({ tenantId: tid, name: 'Cliente de prueba avisos' }).returning();
    const [real] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '9990000101', name: 'Real 1', clientId: c.id, tracked: true }).returning();
    const [real2] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '9990000102', name: 'Real 2', clientId: c.id, tracked: true }).returning();
    const [sim] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '9990000103', name: 'Simulada', simulated: true, tracked: true }).returning();
    const [orphan] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '9990000104', name: 'Sin cliente', tracked: true }).returning();
    Object.assign(ids, { real: real.id, real2: real2.id, sim: sim.id, orphan: orphan.id });
    prev = workSource();
    registerWorkSource(fake);
  }, 60_000);
  afterAll(async () => {
    // Deja el registro global como estaba, también si no había fuente: si no, las pruebas que se ejecutan después en el
    // mismo proceso (p. ej. seo-hito1, que parte de la fuente registrada) heredan esta falsa.
    registerWorkSource(prev as WorkSource);
    await cleanup();
  });

  it('modo sombra: una propuesta por hallazgo, ninguna automática y ninguna tarea creada', async () => {
    const { saveRouting } = await import('@/lib/ads/avisos-store');
    const { runAdsTasks } = await import('@/lib/ads/avisos-tasks');
    await saveRouting(
      tid,
      {
        routes: [],
        people: [],
        tasks: [
          { kind: 'cuenta_no_sirve', mode: 'automatica', assignee: null, dueDays: null },
          { kind: 'landing_caida', mode: 'aprobacion', assignee: 'gestor', dueDays: 2 },
          { kind: 'ritmo_gasto', mode: 'aprobacion', assignee: null, dueDays: null },
          { kind: 'fuente_sin_datos', mode: 'no', assignee: null, dueDays: null }
        ]
      },
      'prueba'
    );
    ids.f1 = await finding(ids.real, 'cuenta_no_sirve', 'prueba:no_sirve:1');
    ids.f2 = await finding(ids.real, 'landing_caida', 'prueba:landing:1');
    ids.f3 = await finding(ids.sim, 'cuenta_no_sirve', 'prueba:no_sirve:sim');
    ids.f4 = await finding(ids.real, 'ritmo_gasto', 'prueba:ritmo:1');
    ids.f6 = await finding(ids.orphan, 'landing_caida', 'prueba:landing:huerfana');
    ids.f7 = await finding(ids.real, 'fuente_sin_datos', 'prueba:fuente:1');

    const r = await runAdsTasks(tid);
    expect(r.proposed).toBe(3);
    expect(r.auto).toBe(0);
    expect(calls).toHaveLength(0);
    expect((await proposal(ids.f1)).mode).toBe('aprobacion'); // automática en sombra → con aprobación
    expect((await proposal(ids.f2))).toMatchObject({ status: 'pendiente', listId: 'L1', assigneeId: 'M1', assigneeName: 'Eury' });
    expect(await proposal(ids.f3)).toBeUndefined(); // simulada: nunca tiene cliente
    expect(await proposal(ids.f6)).toBeUndefined(); // sin cliente
    expect(await proposal(ids.f7)).toBeUndefined(); // técnico
    // Repetir no duplica.
    expect((await runAdsTasks(tid)).proposed).toBe(0);
  });

  it('dos aprobaciones a la vez crean UNA tarea; el hallazgo queda en espera con su respuesta', async () => {
    const { approveProposal } = await import('@/lib/ads/avisos-tasks');
    const p = await proposal(ids.f2);
    const res = await Promise.allSettled([approveProposal(tid, p.id, { ...who, name: 'Web' }, 'web'), approveProposal(tid, p.id, { ...who, name: 'Telegram' }, 'telegram')]);
    expect(res.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ listId: 'L1', assigneeId: 'M1', dedupeKey: `ads:p:${p.id}` });
    const after = await proposal(ids.f2);
    expect(after.status).toBe('creada');
    expect(after.taskRef).toBeTruthy();
    expect(after.decidedVia === 'web' || after.decidedVia === 'telegram').toBe(true);
    const [f] = await db.select().from(adsFindings).where(eq(adsFindings.id, ids.f2));
    expect(f.status).toBe('silenciado');
    const resp = await db.select().from(adsFindingResponses).where(and(eq(adsFindingResponses.findingId, ids.f2), eq(adsFindingResponses.response, 'encargar')));
    expect(resp).toHaveLength(1);
    // Ya decidida: otra vía no puede.
    await expect(approveProposal(tid, p.id, who, 'web')).rejects.toThrow(/decidida/);
  });

  it('«Encargar» a mano cierra la propuesta pendiente con lo elegido en ella', async () => {
    const { respondToFinding } = await import('@/lib/ads/decisions');
    await respondToFinding(tid, who, ids.f4, 'encargar', {});
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ listId: 'L1', dedupeKey: expect.stringMatching(/^ads:p:/) });
    expect(await proposal(ids.f4)).toMatchObject({ status: 'creada', decidedVia: 'encargar' });
  });

  it('con los avisos encendidos, la automática se crea sola (solo los hechos)', async () => {
    const { runAdsTasks } = await import('@/lib/ads/avisos-tasks');
    await db.update(adsSettings).set({ alertsEnabled: true }).where(eq(adsSettings.tenantId, tid));
    ids.f5 = await finding(ids.real2, 'cuenta_no_sirve', 'prueba:no_sirve:2');
    const r = await runAdsTasks(tid);
    expect(r.auto).toBe(1);
    expect(calls).toHaveLength(3);
    expect(await proposal(ids.f5)).toMatchObject({ mode: 'automatica', status: 'creada', decidedVia: 'automatica' });
    // La de f1 nació en sombra «con aprobación»: sigue esperando a una persona.
    expect((await proposal(ids.f1)).status).toBe('pendiente');
  });

  it('no se vuelve a proponer si la tarea de la misma causa sigue abierta; se enlaza', async () => {
    const { runAdsTasks } = await import('@/lib/ads/avisos-tasks');
    await db.update(adsFindings).set({ status: 'resuelto', resolvedAt: new Date() }).where(eq(adsFindings.id, ids.f2));
    const again = await finding(ids.real, 'landing_caida', 'prueba:landing:1');
    await runAdsTasks(tid);
    const p = await proposal(again);
    expect(p.status).toBe('enlazada');
    expect(p.taskRef).toBe((await proposal(ids.f2)).taskRef);
    expect(calls).toHaveLength(3);
  });

  it('si el hallazgo se cierra antes de decidir, la propuesta caduca', async () => {
    const { runAdsTasks } = await import('@/lib/ads/avisos-tasks');
    await db.update(adsFindings).set({ status: 'resuelto', resolvedAt: new Date() }).where(eq(adsFindings.id, ids.f1));
    const r = await runAdsTasks(tid);
    expect(r.expired).toBe(1);
    expect((await proposal(ids.f1)).status).toBe('caducada');
  });
});
