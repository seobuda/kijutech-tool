// Módulo Google Ads · tanda 3B «Avisos que llegan bien» (29 nov 2026; docs/ads/PLAN-HASTA-CUENTA-REAL.md §2.2 y R6).
//  - Reglas puras: hechos por hallazgo (A2, solo el cero de verdad del 4; la automática según canal y confianza), el tope
//    que no se come lo urgente (A1), el correo con tope y agrupación (A6), la causa común (G8), el parte del dueño (R6a),
//    las reglas ciegas (R6d), el error de credencial (R6c) y la descripción de la tarea (A7).
//  - Con la base de datos (cuentas de prueba propias que se borran al terminar) y salidas FALSAS registradas en la prueba
//    (Telegram, correo, equipo y fuente de trabajo; nunca ClickUp, Telegram ni Resend de verdad). El registro global se
//    deja exactamente como estaba en afterAll.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsAlertDeliveries, adsFindings, adsSettings, clients, tenants } from '@/lib/db/schema';
import {
  moduleButtons,
  registerWorkSource,
  setTeamDirectory,
  setTeamMail,
  setTelegramOutbound,
  SYSTEM_BOT,
  teamDirectory,
  teamMail,
  telegramOutbound,
  workSource,
  type NewTaskInput,
  type TeamDirectory,
  type TeamMail,
  type TelegramOutbound,
  type WorkSource
} from '@/lib/core/capabilities';

// De 03:10 a 06:30 Ads calla a propósito (lo prueba ads-v2-cierre): sin esto, estas pruebas fallarían de madrugada.
vi.mock('@/lib/ads/cierre-rules', async (orig) => ({ ...(await orig<typeof import('@/lib/ads/cierre-rules')>()), quietAfterClose: () => false }));

import {
  autoBlockedReason,
  blindSummary,
  commonCauseEligible,
  commonCauseGroups,
  commonCauseThreshold,
  interruptionPlan,
  isCredentialError,
  isFactFinding,
  isUrgentFinding,
  mailPlan,
  MAIL_CAP_PER_DAY,
  statusLine,
  taskDecision,
  taskDescription,
  updateBlindSince
} from '@/lib/ads/avisos-rules';

const zeroDay = { kind: 'campana_parada_desbocada', causeKey: 'parada:a:1', channel: 'interrupcion', confidence: 'alta', evidence: { data: { branch: 'dia', yesterday: 0 } } };

describe('A2 · qué es un hecho y cuándo hay tarea automática', () => {
  it('del 4 solo el cero de verdad es un hecho; lo de impresiones por horas, la caída del 70 % y las desbocadas no', () => {
    expect(isFactFinding(zeroDay)).toBe(true);
    expect(isFactFinding({ ...zeroDay, evidence: { data: { branch: 'dia', yesterday: 3 } } })).toBe(false);
    expect(isFactFinding({ ...zeroDay, evidence: { data: { branch: 'horas' } } })).toBe(false);
    expect(isFactFinding({ ...zeroDay, causeKey: 'desbocadadia:a:b', evidence: { data: { branch: 'dia' } } })).toBe(false);
    expect(isFactFinding({ ...zeroDay, causeKey: 'desbocada:a:1', evidence: { data: { branch: 'horas' } } })).toBe(false);
    // Rebajado por festivo (parte, media): ni hecho ni urgente.
    expect(isFactFinding({ ...zeroDay, channel: 'parte', confidence: 'media' })).toBe(false);
    expect(isUrgentFinding({ ...zeroDay, channel: 'parte', confidence: 'media' })).toBe(false);
    // 1-3 con interrupción y confianza alta, sí; con confianza media, no.
    expect(isFactFinding({ kind: 'landing_caida', causeKey: 'x', channel: 'interrupcion', confidence: 'alta' })).toBe(true);
    expect(isFactFinding({ kind: 'cuenta_no_sirve', causeKey: 'x', channel: 'interrupcion', confidence: 'media' })).toBe(false);
    // El lanzamiento sigue urgente pero no es un hecho (sin tarea automática).
    const launch = { kind: 'lanzamiento', causeKey: 'lanzamiento:a:1', channel: 'interrupcion', confidence: 'alta' };
    expect(isUrgentFinding(launch)).toBe(true);
    expect(isFactFinding(launch)).toBe(false);
    expect(autoBlockedReason('lanzamiento')).toMatch(/hechos/);
  });

  it('la automática pasa por aprobación si el hallazgo no es interrupción de confianza alta (festivo, desbocada del día no urgente, la del mes)', () => {
    const base = { kind: 'campana_parada_desbocada', rule: { mode: 'automatica', assignee: null, dueDays: null }, simulated: false, hasClient: true, shadow: false, hasUsualList: true };
    expect(taskDecision({ ...base, ...zeroDay })).toEqual({ propose: true, mode: 'automatica', note: null });
    // La parada rebajada por festivo (softenForHoliday: parte, media).
    expect(taskDecision({ ...base, ...zeroDay, channel: 'parte', confidence: 'media' })).toEqual({ propose: true, mode: 'aprobacion', note: 'pasa por aprobación: no es un aviso urgente' });
    // desbocadadia no urgente (parte) y desbocadames (siempre al parte).
    expect(taskDecision({ ...base, causeKey: 'desbocadadia:a:b', channel: 'parte', confidence: 'alta', evidence: { data: { branch: 'dia' } } })).toMatchObject({ mode: 'aprobacion', note: 'pasa por aprobación: no es un aviso urgente' });
    expect(taskDecision({ ...base, causeKey: 'desbocadames:a:b', channel: 'parte', confidence: 'alta', evidence: { data: { branch: 'mes' } } })).toMatchObject({ mode: 'aprobacion', note: 'pasa por aprobación: no es un aviso urgente' });
    // desbocadadia urgente (interrupción, alta): estadística, no hecho.
    expect(taskDecision({ ...base, causeKey: 'desbocadadia:a:b', channel: 'interrupcion', confidence: 'alta', evidence: { data: { branch: 'dia' } } })).toMatchObject({ mode: 'aprobacion', note: expect.stringMatching(/estadístico/) });
    // Sin canal ni confianza (llamada antigua): nunca automática.
    expect(taskDecision({ ...base, kind: 'landing_caida' })).toMatchObject({ mode: 'aprobacion' });
    expect(taskDecision({ ...base, kind: 'landing_caida', channel: 'interrupcion', confidence: 'alta' })).toMatchObject({ mode: 'automatica' });
  });
});

describe('A1 · el tope no se come lo urgente', () => {
  const t0 = new Date('2026-12-02T10:00:00Z');
  const it_ = (id: string, x: Partial<{ severity: string; exposure: number | null; urgent: boolean; min: number }> = {}) => ({ id, severity: x.severity ?? 'media', exposure: x.exposure ?? null, urgent: x.urgent ?? false, firstSeenAt: new Date(t0.getTime() - (x.min ?? 0) * 60_000) });
  it('lo urgente sale solo aunque el tope esté agotado; el resto se ordena por gravedad y exposición', () => {
    const p = interruptionPlan([it_('a', { min: 30 }), it_('b', { severity: 'alta', exposure: 10 }), it_('c', { severity: 'alta', exposure: 50 }), it_('u', { urgent: true })], { sentToday: 0, max: 1, lastGroupAt: null, now: t0 });
    expect(p.send.map((x) => x.id)).toEqual(['u', 'c']);
    expect(p.group.map((x) => x.id)).toEqual(['b', 'a']);
    const full = interruptionPlan([it_('u2', { urgent: true }), it_('d')], { sentToday: 5, max: 2, lastGroupAt: null, now: t0 });
    expect(full.send.map((x) => x.id)).toEqual(['u2']);
    expect(full.group.map((x) => x.id)).toEqual(['d']);
  });
  it('el agrupado sale como mucho cada 2 horas: antes, espera y se acumula', () => {
    const p = interruptionPlan([it_('d'), it_('e')], { sentToday: 2, max: 2, lastGroupAt: new Date(t0.getTime() - 60 * 60_000), now: t0 });
    expect(p.group).toEqual([]);
    expect(p.hold.map((x) => x.id)).toEqual(['d', 'e']);
    expect(interruptionPlan([it_('d')], { sentToday: 2, max: 2, lastGroupAt: new Date(t0.getTime() - 121 * 60_000), now: t0 }).group).toHaveLength(1);
  });
});

describe('A6 · correo con tope y agrupación', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  it('lo urgente en su correo; el resto junto como mucho cada 15 minutos, y pasado el tope del día cada 2 horas', () => {
    const items = [{ id: 'u', urgent: true }, { id: 'a', urgent: false }, { id: 'b', urgent: false }];
    expect(mailPlan(items, { lastMailAt: null, mailsToday: 0, now })).toMatchObject({ single: [{ id: 'u' }], group: [{ id: 'a' }, { id: 'b' }], hold: [], windowMinutes: 15 });
    expect(mailPlan(items, { lastMailAt: new Date(now.getTime() - 10 * 60_000), mailsToday: 1, now })).toMatchObject({ single: [{ id: 'u' }], group: [], hold: [{ id: 'a' }, { id: 'b' }] });
    expect(mailPlan(items, { lastMailAt: new Date(now.getTime() - 20 * 60_000), mailsToday: 1, now }).group).toHaveLength(2);
    const capped = mailPlan(items, { lastMailAt: new Date(now.getTime() - 30 * 60_000), mailsToday: MAIL_CAP_PER_DAY, now });
    expect(capped.windowMinutes).toBe(120);
    expect(capped.hold).toHaveLength(2);
  });
});

describe('G8 · causa común entre cuentas', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  const f = (acc: string, kind = 'campana_parada_desbocada', h = 1, cause = `parada:${acc}:1`) => ({ kind, causeKey: cause, accountId: acc, episodeStartedAt: new Date(now.getTime() - h * 3_600_000) });
  it('3 cuentas (o el 20 %) a la vez en 6 horas: un grupo; menos, o fuera de la ventana, o desbocadas: nada', () => {
    expect(commonCauseThreshold(5)).toBe(3);
    expect(commonCauseThreshold(25)).toBe(5);
    expect(commonCauseGroups([f('a'), f('b'), f('c')], 10, now).get('campana_parada_desbocada')).toHaveLength(3);
    expect(commonCauseGroups([f('a'), f('b')], 10, now).size).toBe(0);
    expect(commonCauseGroups([f('a'), f('b'), f('c', undefined, 7)], 10, now).size).toBe(0);
    expect(commonCauseGroups([f('a', undefined, 1, 'desbocada:a:1'), f('b', undefined, 1, 'desbocada:b:1'), f('c', undefined, 1, 'desbocada:c:1')], 10, now).size).toBe(0);
    expect(commonCauseGroups([f('a'), f('b'), f('c')], 25, now).size).toBe(0);
    // Con el común ya abierto, la ventana cuenta desde su inicio.
    expect(commonCauseGroups([f('a', undefined, 9), f('b', undefined, 9), f('c', undefined, 1)], 10, now, new Map([['campana_parada_desbocada', new Date(now.getTime() - 8 * 3_600_000)]])).size).toBe(1);
  });
  it('lo rebajado a propósito no abre el común: parada tras festivo o cambio propio, confianza media, sospecha o etiqueta', () => {
    const ok = { kind: 'campana_parada_desbocada', causeKey: 'parada:a:1', confidence: 'alta', evidence: { data: { branch: 'dia' } } };
    expect(commonCauseEligible(ok)).toBe(true);
    expect(commonCauseEligible({ ...ok, confidence: 'media' })).toBe(false);
    expect(commonCauseEligible({ ...ok, evidence: { data: { holiday: 'Inmaculada Concepción' } } })).toBe(false);
    expect(commonCauseEligible({ ...ok, evidence: { data: { ownChange: { day: '2026-12-01' } } } })).toBe(false);
    expect(commonCauseEligible({ kind: 'medicion_rota', causeKey: 'medicion:a', confidence: 'alta', evidence: { data: { level: 'sospecha' } } })).toBe(false);
    expect(commonCauseEligible({ kind: 'medicion_rota', causeKey: 'etiqueta:a', confidence: 'alta', evidence: { data: { branch: 'etiqueta' } } })).toBe(false);
    expect(commonCauseEligible({ kind: 'medicion_rota', causeKey: 'medicion:a', confidence: 'alta', evidence: { data: { branch: 'cero', level: 'alarma' } } })).toBe(false);
    // De la medición, solo la cuenta sin conversiones que avisa.
    const racha = (reachable: boolean) => commonCauseEligible({ kind: 'medicion_rota', causeKey: 'medicion:a:cuenta', confidence: 'alta', evidence: { data: { branch: 'cero', level: 'alarma', silence: true, reachable } } });
    expect([racha(true), racha(false)]).toEqual([true, false]);
  });
});

describe('R6 · el dueño ve si la herramienta está ciega', () => {
  it('primera línea del parte', () => {
    // B3: el cupo es el del día que acaba de cerrar, con las de vigilancia aplazadas si las hubo.
    expect(statusLine({ syncEnabled: true, total: 25, checked: 25, completeYesterday: 25, opsPctYesterday: 61.2 })).toBe('Comprobadas 25 de 25 cuentas · datos cerrados hasta ayer · cupo de ayer al 61 %');
    expect(statusLine({ syncEnabled: true, total: 25, checked: 20, completeYesterday: 22, opsPctYesterday: 10 })).toMatch(/20 de 25.*en 22 de 25/);
    expect(statusLine({ syncEnabled: true, total: 2, checked: 2, completeYesterday: 2, opsPctYesterday: 98, deferredWatch: 3 })).toMatch(/cupo de ayer al 98 % · 3 de vigilancia aplazadas por cupo$/);
    expect(statusLine({ syncEnabled: false, total: 25, checked: 0, completeYesterday: 0, opsPctYesterday: 0 })).toMatch(/apagada/);
  });
  it('reglas ciegas más de 7 días y error de credencial', () => {
    let since = updateBlindSince({}, [{ key: 'a|medicion_rota', outcome: 'no_comprobado' }, { key: 'b|ritmo_gasto', outcome: 'ok' }], '2026-11-20');
    expect(since).toEqual({ 'a|medicion_rota': '2026-11-20' });
    since = updateBlindSince(since, [{ key: 'a|medicion_rota', outcome: 'no_comprobado' }, { key: 'b|ritmo_gasto', outcome: 'no_comprobado' }], '2026-11-29');
    expect(since).toEqual({ 'a|medicion_rota': '2026-11-20', 'b|ritmo_gasto': '2026-11-29' });
    expect(blindSummary(since, '2026-11-29')).toEqual({ rules: 1, accounts: 1 });
    expect(updateBlindSince(since, [{ key: 'a|medicion_rota', outcome: 'ok' }], '2026-11-30')).toEqual({});
    expect(isCredentialError('UNAUTHENTICATED: Request had invalid authentication credentials')).toBe(true);
    expect(isCredentialError('invalid_grant')).toBe(true);
    expect(isCredentialError('RESOURCE_EXHAUSTED: cupo')).toBe(false);
    // B2: la forma real de last_error (`[familia.VALOR]`, familia en minúscula inicial).
    expect(isCredentialError('Google no acepta la credencial de la cuenta de servicio. [authenticationError.NOT_ADS_USER]')).toBe(true);
    expect(isCredentialError('[authenticationError.OAUTH_TOKEN_REVOKED]')).toBe(true);
    expect(isCredentialError('La cuenta de servicio no tiene acceso a esa cuenta. [authorizationError.USER_PERMISSION_DENIED]')).toBe(true);
    expect(isCredentialError('No se pudo obtener el token [oauth.invalid_grant]')).toBe(true);
    expect(isCredentialError('[queryError.UNRECOGNIZED_FIELD]')).toBe(false);
  });
});

describe('A7 · la tarea lleva contexto', () => {
  it('cuenta con su número, campaña, enlace, evidencia y qué hacer', () => {
    const d = taskDescription({ title: 'Página caída', kindLabel: 'Página de destino caída con gasto', accountName: 'Clínica', customerId: '1234567890', campaignName: 'Búsqueda', lines: ['Devuelve 404 desde las 10:00.', 'Mira la página en el navegador.'], url: 'https://h.example/dashboard/ads/hallazgos/x' });
    expect(d).toContain('Cuenta: Clínica (123-456-7890)');
    expect(d).toContain('Campaña: Búsqueda');
    expect(d).toContain('Hallazgo en la herramienta: https://h.example/dashboard/ads/hallazgos/x');
    expect(d).toMatch(/Lo que ve la herramienta:\n- Devuelve 404/);
    expect(d).toMatch(/Qué hacer:\n- Mira la página/);
  });
});

describe('Avisos que llegan bien con la base de datos (salidas falsas)', () => {
  const SLUG = 'prueba-ads-avisos-llegan';
  const SLUG2 = 'prueba-ads-avisos-sombra';
  const SLUG3 = 'prueba-ads-avisos-sombra-festivo';
  const EURY = '33333333-3333-3333-3333-333333333333';
  let tid = '';
  let tid2 = '';
  const ids: Record<string, string> = {};
  type Sent = { tenantId: string; via: 'owner' | 'member'; key: string; html: string; buttons?: unknown; urgent?: boolean; bot?: string | null };
  const tg: Sent[] = [];
  const closed: { key: string; line: string }[] = [];
  const mails: { tenantId: string; email: string; key: string; subject: string; html: string }[] = [];
  const tasks: NewTaskInput[] = [];
  const comments: { ref: string; text: string; key: string }[] = [];
  const prev = { tg: null as TelegramOutbound | null, dir: null as TeamDirectory | null, mail: null as TeamMail | null, ws: null as WorkSource | null, base: undefined as string | undefined };

  const fakeTg: TelegramOutbound = {
    sendText: async () => undefined,
    sendVoice: async () => false,
    sendTyping: async () => undefined,
    notifyOwner: async (tenantId, key, html, buttons, opts) => void tg.push({ tenantId, via: 'owner', key, html, buttons, bot: opts?.bot ?? null }),
    notifyMember: async (tenantId, _cu, key, html, buttons, opts) => (tg.push({ tenantId, via: 'member', key, html, buttons, urgent: Boolean(opts?.urgent) }), true),
    closeNotice: async (_t, key, line) => void closed.push({ key, line })
  };
  const fakeDir: TeamDirectory = {
    people: async () => [{ profileId: EURY, name: 'Eury', userId: null, userEmail: null, userDeleted: false, clickupUserId: 'cu-eury', email: 'eury@kijutech.com', telegramLinked: true, timezone: 'Europe/Madrid', workStart: '23:59', workDays: [], isOwner: false }],
    owner: async () => ({ name: 'Dueño de prueba', clickupUserId: 'cu-owner', email: 'dueno@kijutech.com', telegramLinked: true, userId: null }),
    isOwnerUser: async () => false
  };
  const fakeMail: TeamMail = { send: async (tenantId, input) => (mails.push({ tenantId, ...input }), { ok: true }) };
  const openRefs = new Set<string>();
  const fakeWs: WorkSource = {
    completedSince: async () => ({ items: [], cursor: null }),
    clientCompleted: async () => [],
    workload: async () => null,
    askAboutTask: async () => false,
    createTask: async (_t, input) => {
      tasks.push(input);
      const ref = crypto.randomUUID();
      openRefs.add(ref);
      return { ok: true, ref, url: `https://app.clickup.com/t/${ref.slice(0, 8)}`, message: 'Encargo creado.' };
    },
    taskOptions: async () => ({ lists: [{ id: 'L1', name: 'Google Ads' }], members: [], defaults: { listId: 'L1', assigneeId: null, dueDays: 3 } }),
    requestStatus: async (_t, refs) => refs.map((ref) => ({ ref, doneAt: null, cancelled: !openRefs.has(ref) })),
    commentTask: async (_t, ref, text, key) => (comments.push({ ref, text, key }), true)
  };

  /** Horario de avisos que empieza en la hora actual de Madrid: dentro de la ventana y con el parte del dueño «a su hora». */
  const hoursFromNow = () => {
    const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hour12: false }).format(new Date())) % 24;
    return `${String(h).padStart(2, '0')}:00-24:00`;
  };
  const finding = async (tenantId: string, accountId: string | null, x: { kind: string; cause: string; channel?: string; confidence?: string; severity?: string; recipient?: string; lines?: string[]; data?: Record<string, unknown> }) => {
    const [f] = await db
      .insert(adsFindings)
      .values({ tenantId, accountId, kind: x.kind, causeKey: x.cause, channel: x.channel ?? 'interrupcion', confidence: x.confidence ?? 'alta', severity: x.severity ?? 'media', recipient: x.recipient ?? 'gestor', title: `Prueba ${x.kind}`, status: 'abierto', evidence: { lines: x.lines ?? ['línea de prueba'], data: x.data ?? {} }, firstSeenAt: new Date(Date.now() - 3_600_000) })
      .returning();
    return f.id;
  };
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
    await db.delete(tenants).where(eq(tenants.slug, SLUG2));
    await db.delete(tenants).where(eq(tenants.slug, SLUG3));
  };

  beforeAll(async () => {
    await cleanup();
    prev.tg = telegramOutbound();
    prev.dir = teamDirectory();
    prev.mail = teamMail();
    prev.ws = workSource();
    prev.base = process.env.BASE_URL;
    setTelegramOutbound(fakeTg);
    setTeamDirectory(fakeDir);
    setTeamMail(fakeMail);
    registerWorkSource(fakeWs);
    process.env.BASE_URL = 'https://herramienta.example';
    const [t] = await db.insert(tenants).values({ name: 'Prueba avisos que llegan', slug: SLUG }).returning();
    tid = t.id;
    await db.insert(adsSettings).values({ tenantId: tid, authMode: 'service_account', alertsEnabled: true, syncEnabled: false, alertHours: hoursFromNow(), alertDays: '1,2,3,4,5,6,7', maxInterruptionsPerDay: 1 });
    const [c] = await db.insert(clients).values({ tenantId: tid, name: 'Cliente avisos que llegan' }).returning();
    ids.client = c.id;
    for (const n of [1, 2, 3]) {
      const [a] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: `99900002${String(n).padStart(2, '0')}`, name: `Cuenta ${n}`, clientId: c.id, tracked: true }).returning();
      ids[`a${n}`] = a.id;
    }
    const [t2] = await db.insert(tenants).values({ name: 'Prueba avisos en sombra', slug: SLUG2 }).returning();
    tid2 = t2.id;
    await db.insert(adsSettings).values({ tenantId: tid2, authMode: 'service_account', alertsEnabled: false, syncEnabled: false, alertHours: hoursFromNow(), alertDays: '1,2,3,4,5,6,7' });
    const [s1] = await db.insert(adsAccounts).values({ tenantId: tid2, customerId: '9990000301', name: 'Sombra 1', tracked: true }).returning();
    ids.s1 = s1.id;
    const { saveRouting } = await import('@/lib/ads/avisos-store');
    await saveRouting(tid, { routes: ['landing_caida', 'cambio_ajeno', 'ritmo_gasto'].map((kind) => ({ kind, target: `p:${EURY}`, channels: 'telegram,email' })), people: [], tasks: [] }, 'prueba');
  }, 60_000);

  afterAll(async () => {
    setTelegramOutbound(prev.tg as TelegramOutbound);
    setTeamDirectory(prev.dir as TeamDirectory);
    setTeamMail(prev.mail as TeamMail);
    registerWorkSource(prev.ws as WorkSource);
    if (prev.base === undefined) delete process.env.BASE_URL;
    else process.env.BASE_URL = prev.base;
    await cleanup();
  });

  it('el tope no se come lo urgente: la página caída sale sola, urgente, con enlace y botones; el resto, al tope y agrupado', async () => {
    const { runAdsAlerts } = await import('@/lib/ads/alerts');
    ids.land = await finding(tid, ids.a1, { kind: 'landing_caida', cause: 'prueba:landing:1', severity: 'alta' });
    for (const n of [1, 2, 3]) ids[`c${n}`] = await finding(tid, ids[`a${n}`], { kind: 'cambio_ajeno', cause: `prueba:cambio:${n}`, severity: n === 2 ? 'alta' : 'media' });
    const r = await runAdsAlerts(tid);
    expect(r.reason).toBeUndefined();
    const mine = tg.filter((x) => x.tenantId === tid && x.via === 'member');
    const land = mine.find((x) => x.html.includes('Página de destino caída'))!;
    expect(land.urgent).toBe(true);
    expect(land.html).toContain('(999-000-0201)');
    expect(land.html).toContain(`https://herramienta.example/dashboard/ads/hallazgos/${ids.land}`);
    expect(JSON.stringify(land.buttons)).toContain(`x:ads:r:h:${ids.land}`);
    // Tope 1: sale uno de los cambios (el de gravedad alta) y los otros dos van juntos en un solo mensaje.
    const single = mine.filter((x) => x.html.includes('Cambio ajeno') && !x.key.startsWith('ads:agrupado'));
    expect(single).toHaveLength(1);
    expect(single[0].key).toContain(':p:');
    const grouped = mine.filter((x) => x.key.startsWith('ads:agrupado'));
    expect(grouped).toHaveLength(1);
    expect(grouped[0].html).toMatch(/2 avisos más/);
    // Correo: el urgente en el suyo; los tres cambios, juntos en uno.
    const myMails = mails.filter((m) => m.tenantId === tid && !m.key.startsWith('ads:parte'));
    expect(myMails).toHaveLength(2);
    expect(myMails.find((m) => m.key.startsWith('ads:correo:'))?.subject).toBe('Google Ads · 3 avisos');

    // Con el tope ya gastado: otra página caída sale igualmente sola y urgente; otro cambio espera (agrupado hace menos de 2 h).
    const before = tg.length;
    const mailsBefore = mails.length;
    ids.land2 = await finding(tid, ids.a2, { kind: 'landing_caida', cause: 'prueba:landing:2', severity: 'alta' });
    ids.c4 = await finding(tid, ids.a3, { kind: 'cambio_ajeno', cause: 'prueba:cambio:4' });
    const r2 = await runAdsAlerts(tid);
    const now2 = tg.slice(before).filter((x) => x.tenantId === tid && x.via === 'member');
    expect(now2).toHaveLength(1);
    expect(now2[0]).toMatchObject({ urgent: true });
    expect(now2[0].html).toContain(ids.land2);
    expect(r2.held).toBeGreaterThanOrEqual(1);
    const [c4] = await db.select().from(adsFindings).where(eq(adsFindings.id, ids.c4));
    expect(c4.notifyState).toBeNull(); // espera al siguiente tramo; no se pierde
    // Correo: la página caída nueva sale en el suyo; el cambio espera a la ventana de 15 minutos.
    const newMails = mails.slice(mailsBefore).filter((m) => m.tenantId === tid && !m.key.startsWith('ads:parte'));
    expect(newMails).toHaveLength(1);
    expect(newMails[0].subject).toMatch(/Página de destino caída/);
  }, 60_000);

  it('en un festivo nacional no sale nada y el aviso queda pendiente; sale una vez el siguiente día laborable', async () => {
    const { runAdsAlerts } = await import('@/lib/ads/alerts');
    const { saveRouting } = await import('@/lib/ads/avisos-store');
    const [t] = await db.insert(tenants).values({ name: 'Prueba avisos en festivo', slug: SLUG3 }).returning();
    await db.insert(adsSettings).values({ tenantId: t.id, authMode: 'service_account', alertsEnabled: true, syncEnabled: false, alertHours: '09:00-19:00', alertDays: '1,2,3,4,5' });
    const [a] = await db.insert(adsAccounts).values({ tenantId: t.id, customerId: '9990000401', name: 'Festivo 1', tracked: true }).returning();
    await saveRouting(t.id, { routes: [{ kind: 'landing_caida', target: `p:${EURY}`, channels: 'telegram' }], people: [], tasks: [] }, 'prueba');
    const id = await finding(t.id, a.id, { kind: 'landing_caida', cause: 'prueba:festivo:1', severity: 'alta' });
    const enviados = () => tg.filter((x) => x.tenantId === t.id && x.html.includes(id)).length;
    const estado = async () => (await db.select().from(adsFindings).where(eq(adsFindings.id, id)))[0].notifyState;
    await runAdsAlerts(t.id, new Date('2026-12-25T10:00:00Z')); // viernes, Navidad
    expect(enviados()).toBe(0);
    expect(await estado()).toBeNull();
    await runAdsAlerts(t.id, new Date('2026-12-28T10:00:00Z')); // lunes
    expect(enviados()).toBe(1);
    expect(await estado()).not.toBeNull();
    await runAdsAlerts(t.id, new Date('2026-12-28T10:05:00Z'));
    expect(enviados()).toBe(1);
  }, 60_000);

  it('lastGroupedAt devuelve el instante exacto guardado, aislado por organización, canal, tipo y destino', async () => {
    const { lastGroupedAt } = await import('@/lib/ads/avisos-store');
    const now = new Date();
    const ago = (min: number) => new Date(now.getTime() - min * 60_000 - 123);
    const [T, T2, T3] = [0, 1, 2].map(() => `p:prueba-lga-${crypto.randomUUID()}`);
    const row = (tenantId: string, target: string, channel: 'email' | 'telegram', sort: 'agrupado' | 'interrupcion', createdAt: Date) => ({
      tenantId,
      findingId: null,
      target,
      channel,
      sort,
      key: `prueba:lga:${crypto.randomUUID()}`,
      day: now.toISOString().slice(0, 10),
      status: 'enviado' as const,
      attempts: 0,
      createdAt
    });
    await db.insert(adsAlertDeliveries).values([
      row(tid, T, 'email', 'agrupado', ago(40)),
      row(tid, T, 'email', 'agrupado', ago(10)), // el último correo agrupado de T en tid
      row(tid, T, 'telegram', 'agrupado', ago(1)), // otro canal
      row(tid, T, 'email', 'interrupcion', ago(2)), // otro tipo: no cuenta
      row(tid2, T, 'email', 'agrupado', ago(3)), // otra organización
      row(tid, T2, 'email', 'agrupado', ago(90)), // otro destino
      row(tid, T3, 'email', 'agrupado', ago(25 * 60)) // fuera de las 24 h
    ]);
    const mail = await lastGroupedAt(tid, 'email', now);
    expect(mail.get(T)?.getTime()).toBe(ago(10).getTime());
    expect(mail.get(T2)?.getTime()).toBe(ago(90).getTime());
    expect(mail.has(T3)).toBe(false);
    expect((await lastGroupedAt(tid, 'telegram', now)).get(T)?.getTime()).toBe(ago(1).getTime());
    expect((await lastGroupedAt(tid2, 'email', now)).get(T)?.getTime()).toBe(ago(3).getTime());
    expect((await lastGroupedAt(tid2, 'email', now)).has(T2)).toBe(false);
  });

  it('el parte del dueño sale aunque no haya hallazgos del parte, con el estado de la herramienta', async () => {
    const parte = tg.filter((x) => x.tenantId === tid && x.key.startsWith('ads:parte:dueno:'));
    expect(parte).toHaveLength(1);
    expect(parte[0].html).toMatch(/descarga está apagada/);
    expect(parte[0].html).toContain('Hoy no hay nada que decidir.');
    // Una vez al día: otra pasada no lo repite.
    const { runAdsAlerts } = await import('@/lib/ads/alerts');
    await runAdsAlerts(tid);
    expect(tg.filter((x) => x.tenantId === tid && x.key.startsWith('ads:parte:dueno:'))).toHaveLength(1);
  }, 60_000);

  it('al responder por cualquier vía, el aviso pierde los botones; el botón de alguien sin usuario no responde', async () => {
    const { respondToFinding } = await import('@/lib/ads/decisions');
    await import('@/lib/ads/avisos-tasks').then((m) => m.registerAdsTaskButtons());
    const h = moduleButtons('ads')!;
    const denied = await h.callback({ tenantId: tid, data: `r:h:${ids.land}`, chatId: '1', by: 'eury', isOwner: false, clickupUserId: 'cu-eury' });
    expect(denied.alert).toBe(true);
    const [still] = await db.select().from(adsFindings).where(eq(adsFindings.id, ids.land));
    expect(still.status).toBe('abierto');
    await respondToFinding(tid, { id: null, name: 'Prueba', email: 'prueba@kijutech.com' }, ids.land, 'hecho', {});
    expect(closed.some((c) => c.key.includes(':p:') && c.line.startsWith('Ya está arreglado'))).toBe(true);
  }, 60_000);

  it('«nuestra fuente sin datos» se avisa también en modo sombra, solo al dueño y por el bot de Sistema; lo demás no sale', async () => {
    const { runAdsAlerts } = await import('@/lib/ads/alerts');
    await finding(tid2, ids.s1, { kind: 'fuente_sin_datos', cause: 'prueba:fuente:1', recipient: 'tecnico', severity: 'alta' });
    await finding(tid2, ids.s1, { kind: 'landing_caida', cause: 'prueba:landing:sombra', severity: 'alta' });
    const r = await runAdsAlerts(tid2);
    expect(r.reason).toBe('modo sombra');
    const mine = tg.filter((x) => x.tenantId === tid2);
    const tech = mine.filter((x) => x.html.includes('Nuestra fuente está sin datos'));
    expect(tech).toHaveLength(1);
    expect(tech[0]).toMatchObject({ via: 'owner', bot: SYSTEM_BOT });
    expect(mine.some((x) => x.html.includes('Página de destino caída'))).toBe(false);
    expect(mine.filter((x) => x.via === 'member')).toHaveLength(0);
    expect(mails.filter((m) => m.tenantId === tid2)).toHaveLength(0);
    // P1-4: el parte del dueño en sombra lleva la cifra de las últimas 24 h.
    const parte = mine.find((x) => x.key.startsWith('ads:parte:dueno:'));
    expect(parte?.html).toMatch(/En las últimas 24 h: 2 hallazgos nuevos en Hoy; 1 habría sido interrupción/);
  }, 60_000);

  it('la tarea llega a ClickUp con contexto y enlace, y al resolverse sola se comenta (una vez, sin cerrarla)', async () => {
    const { respondToFinding } = await import('@/lib/ads/decisions');
    const { noteResolvedTasks } = await import('@/lib/ads/avisos-tasks');
    const fid = await finding(tid, ids.a3, { kind: 'landing_caida', cause: 'prueba:landing:tarea', lines: ['Devuelve 404 desde las 10:00.', 'Mira la página en el navegador.'] });
    await respondToFinding(tid, { id: null, name: 'Prueba', email: 'prueba@kijutech.com' }, fid, 'encargar', {});
    const t = tasks[tasks.length - 1];
    expect(t.description).toContain('Cuenta: Cuenta 3 (999-000-0203)');
    expect(t.description).toContain(`Hallazgo en la herramienta: https://herramienta.example/dashboard/ads/hallazgos/${fid}`);
    expect(t.description).toMatch(/Qué hacer:\n- Mira la página/);
    await db.update(adsFindings).set({ status: 'resuelto', resolvedAt: new Date() }).where(eq(adsFindings.id, fid));
    expect(await noteResolvedTasks(tid)).toBe(1);
    expect(comments[comments.length - 1]).toMatchObject({ key: `ads:resuelto:${fid}`, text: expect.stringMatching(/ya no ve este problema/) });
    expect(await noteResolvedTasks(tid)).toBe(0);
  }, 60_000);

  it('causa común: 3 cuentas sin impresiones a la vez abren UN aviso de agencia; al bajar del umbral, cada una vuelve a avisar', async () => {
    const { evaluateCommonCause } = await import('@/lib/ads/findings');
    const ms: string[] = [];
    // E4 (feature/ads-final-avisos2): las cuentas vistas hace menos de 48 h no cuentan para la causa común.
    for (const n of [1, 2, 3]) await db.update(adsAccounts).set({ firstSeenAt: new Date(Date.now() - 72 * 3_600_000) }).where(eq(adsAccounts.id, ids[`a${n}`]));
    for (const n of [1, 2, 3]) {
      const [f] = await db
        .insert(adsFindings)
        .values({ tenantId: tid, accountId: ids[`a${n}`], kind: 'cuenta_no_sirve', causeKey: `cuenta:${ids[`a${n}`]}:sin_impresiones`, channel: 'interrupcion', confidence: 'alta', severity: 'alta', title: 'Sin impresiones', status: 'abierto', evidence: { lines: [] }, episodeStartedAt: new Date() })
        .returning();
      ms.push(f.id);
    }
    expect((await evaluateCommonCause(tid)).open).toEqual(['cuenta_no_sirve']);
    const common = (await db.select().from(adsFindings).where(eq(adsFindings.tenantId, tid))).filter((f) => f.causeKey === 'comun:cuenta_no_sirve');
    expect(common).toHaveLength(1);
    expect(common[0]).toMatchObject({ scope: 'agencia', accountId: null, status: 'abierto', confidence: 'media' });
    const held = await db.select().from(adsFindings).where(eq(adsFindings.id, ms[0]));
    expect(held[0].notifyState).toBe('comun');
    // Una cuenta se arregla: quedan 2 (menos del umbral). El común se cierra y las otras dos vuelven a la cola.
    await db.update(adsFindings).set({ status: 'resuelto', resolvedAt: new Date() }).where(eq(adsFindings.id, ms[2]));
    expect((await evaluateCommonCause(tid)).open).toEqual([]);
    const [c] = await db.select().from(adsFindings).where(eq(adsFindings.id, common[0].id));
    expect(c.status).toBe('resuelto');
    const back = await db.select().from(adsFindings).where(eq(adsFindings.id, ms[1]));
    expect(back[0].notifyState).toBeNull();
  }, 60_000);
});
