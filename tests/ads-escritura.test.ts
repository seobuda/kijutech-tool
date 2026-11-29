// Módulo Google Ads · escrituras acotadas del paquete C (29 nov 2026; diseño «Paso escritura» y auditoría E.11).
//  - Reglas puras: lista blanca de operaciones, barreras de las negativas (protegidos, una cuenta, aprobación), pausa
//    solo por página caída (todas las URL, cortafuegos, rastreador sano) y reanudación (dos comprobaciones, otro autor).
//  - Con la base de datos real en modo simulado (cuenta de prueba propia que se borra al terminar): interruptores
//    apagados, aplicar y deshacer, término protegido rechazado en el servidor, pausa y reanudación, una persona que
//    reactiva la campaña, y que el modo simulado no sale nunca a internet.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsEmergencyPauses, adsLandingUrls, adsTermBatches, adsTermProposals, adsWriteLists, adsWriteLog, tenants } from '@/lib/db/schema';
import { checkApplyRequest, checkMutateOperations, currentUrlsAllDown, negativeConflicts, nextOkChecks, otherAuthor, pausePlan, probeVerdict, resumeVerdict, toolListName, trackerHealthy, type ApplyCandidate, type LandingLite } from '@/lib/ads/write-rules';
import { parseMutateResponse } from '@/lib/ads/client';

const CID = '1234567890';
const now = new Date('2026-11-29T12:00:00Z');

describe('Google Ads · escritura: lista blanca (checkMutateOperations)', () => {
  const list = { sharedSetOperation: { create: { resourceName: `customers/${CID}/sharedSets/-1`, name: toolListName('Búsqueda · Urgencias', '22'), type: 'NEGATIVE_KEYWORDS' } } };
  const link = { campaignSharedSetOperation: { create: { campaign: `customers/${CID}/campaigns/22`, sharedSet: `customers/${CID}/sharedSets/-1` } } };
  const neg = (text: string, matchType = 'EXACT') => ({ sharedCriterionOperation: { create: { sharedSet: `customers/${CID}/sharedSets/-1`, keyword: { text, matchType } } } });
  const pause = (status = 'PAUSED', id = '22') => ({ campaignOperation: { update: { resourceName: `customers/${CID}/campaigns/${id}`, status }, updateMask: 'status' } });
  it('admite lo del paquete C', () => {
    expect(checkMutateOperations(CID, [list, link, neg('curso fontanero'), neg('barcelona', 'PHRASE')])).toBeNull();
    expect(checkMutateOperations(CID, [{ sharedCriterionOperation: { remove: `customers/${CID}/sharedCriteria/55~66` } }])).toBeNull();
    expect(checkMutateOperations(CID, [pause()])).toBeNull();
    expect(checkMutateOperations(CID, [pause('ENABLED')])).toBeNull();
  });
  it('rechaza todo lo demás', () => {
    expect(checkMutateOperations(CID, [{ campaignBudgetOperation: { update: { resourceName: 'x', amountMicros: '1' } } }])).toMatch(/no permitida/);
    expect(checkMutateOperations(CID, [{ campaignOperation: { update: { resourceName: `customers/${CID}/campaigns/22`, status: 'PAUSED', name: 'x' }, updateMask: 'status,name' } }])).toMatch(/estado/);
    expect(checkMutateOperations(CID, [pause('REMOVED')])).toMatch(/pausar o reanudar/);
    expect(checkMutateOperations(CID, [{ campaignOperation: { update: { resourceName: 'customers/9999999999/campaigns/22', status: 'PAUSED' }, updateMask: 'status' } }])).toMatch(/otra cuenta/);
    expect(checkMutateOperations(CID, [{ sharedSetOperation: { create: { resourceName: `customers/${CID}/sharedSets/-1`, name: 'Lista de Eury', type: 'NEGATIVE_KEYWORDS' } } }])).toMatch(/nombre de la herramienta/);
    expect(checkMutateOperations(CID, [neg('curso', 'BROAD')])).toMatch(/exactas o de frase/);
    expect(checkMutateOperations(CID, [neg('curso, gratis')])).toMatch(/no válido/);
    expect(checkMutateOperations(CID, [neg('a '.repeat(41).trim())])).toMatch(/no válido/);
    expect(checkMutateOperations(CID, [list, link, neg('x'), pause()])).toMatch(/pausa no va junto/);
    expect(checkMutateOperations(CID, [{ sharedCriterionOperation: { remove: 'customers/9999999999/sharedCriteria/1~2' } }])).toMatch(/esta cuenta/);
    expect(checkMutateOperations('123', [pause()])).toMatch(/cuenta no válida/);
    expect(checkMutateOperations(CID, [])).toMatch(/sin operaciones/);
  });
  it('lee la respuesta de googleAds:mutate en orden', () => {
    expect(parseMutateResponse({ mutateOperationResponses: [{ sharedSetResult: { resourceName: 'a' } }, { campaignSharedSetResult: { resourceName: 'b' } }, { sharedCriterionResult: { resourceName: 'c' } }] })).toEqual([{ resourceName: 'a' }, { resourceName: 'b' }, { resourceName: 'c' }]);
    expect(parseMutateResponse(null)).toEqual([]);
  });
});

describe('Google Ads · escritura: barreras de las negativas', () => {
  const prot = { fragments: [{ value: 'urgencias 24 horas', why: 'lista «protegidos»' }, { value: 'fontaneria rapida', why: 'marca de la ficha' }], terms: [{ value: 'fontanero barato madrid', why: '2 conversiones' }], keywords: new Map([['c1', ['fontanero madrid']]]) };
  it('nunca un término protegido, una marca, un término con conversiones o una palabra clave activa', () => {
    expect(negativeConflicts({ text: 'urgencias', matchType: 'PHRASE', campaignNativeId: 'c1' }, prot)).toMatch(/urgencias 24 horas/);
    expect(negativeConflicts({ text: 'urgencias 24 horas madrid', matchType: 'EXACT', campaignNativeId: 'c1' }, prot)).toMatch(/urgencias 24 horas/);
    expect(negativeConflicts({ text: 'Fontanería Rápida opiniones', matchType: 'EXACT', campaignNativeId: 'c1' }, prot)).toMatch(/marca/);
    expect(negativeConflicts({ text: 'barato', matchType: 'PHRASE', campaignNativeId: 'c1' }, prot)).toMatch(/conversiones/);
    expect(negativeConflicts({ text: 'fontanero madrid', matchType: 'EXACT', campaignNativeId: 'c1' }, prot)).toMatch(/palabra clave activa/);
    expect(negativeConflicts({ text: 'curso fontanero', matchType: 'EXACT', campaignNativeId: 'c1' }, prot)).toBeNull();
    expect(negativeConflicts({ text: 'curso', matchType: 'PHRASE', campaignNativeId: 'c1' }, { ...prot, keywords: null })).toMatch(/palabras clave/);
  });
  const cand = (x: Partial<ApplyCandidate> = {}): ApplyCandidate => ({ id: 'p1', accountId: 'a1', kind: 'negativa', decision: 'aprobada', decidedBy: 7, decidedAt: new Date('2026-11-28T10:00:00Z'), appliedAt: null, batchStatus: 'abierto', text: 'curso', matchType: 'PHRASE', campaignNativeId: 'c1', ...x });
  it('una sola cuenta por clic, aprobada por una persona hace poco, sin aplicar y de un lote abierto', () => {
    expect(checkApplyRequest(['p1'], [cand()], 100, now)).toEqual({ ok: true, accountId: 'a1' });
    expect(checkApplyRequest(['p1', 'p2'], [cand(), cand({ id: 'p2', accountId: 'a2' })], 100, now)).toMatchObject({ ok: false, error: expect.stringMatching(/más de una cuenta/) });
    expect(checkApplyRequest(['p1'], [cand({ decision: 'pendiente' })], 100, now)).toMatchObject({ ok: false, error: expect.stringMatching(/aprobada por una persona/) });
    expect(checkApplyRequest(['p1'], [cand({ decidedBy: null })], 100, now)).toMatchObject({ ok: false });
    expect(checkApplyRequest(['p1'], [cand({ decidedAt: new Date('2026-11-01T00:00:00Z') })], 100, now)).toMatchObject({ ok: false, error: expect.stringMatching(/14 días/) });
    expect(checkApplyRequest(['p1'], [cand({ appliedAt: now })], 100, now)).toMatchObject({ ok: false, error: expect.stringMatching(/ya está aplicada/) });
    expect(checkApplyRequest(['p1'], [cand({ batchStatus: 'sustituido' })], 100, now)).toMatchObject({ ok: false });
    expect(checkApplyRequest(['p1'], [cand({ kind: 'revisar_negativa' })], 100, now)).toMatchObject({ ok: false });
    expect(checkApplyRequest(['p1', 'p2'], [cand(), cand({ id: 'p2' })], 1, now)).toMatchObject({ ok: false, error: expect.stringMatching(/Como mucho 1/) });
    expect(checkApplyRequest(['p1', 'p2'], [cand()], 100, now)).toMatchObject({ ok: false, error: expect.stringMatching(/ya no existe/) });
  });
});

describe('Google Ads · escritura: pausa de emergencia (reglas)', () => {
  const at = new Date(now.getTime() - 20 * 60_000);
  const down = (id: string, camps: string[], x: Partial<LandingLite> = {}): LandingLite => ({ id, url: `https://web.example/${id}`, urlNormalized: `https://web.example/${id}`, campaignNativeIds: camps, cost7d: 50, lastCheckAt: at, lastCheckOk: false, lastCheckStatus: '503', consecutiveFailures: 2, ...x });
  const camp = (id: string, x = {}) => ({ nativeId: id, name: id, status: 'ENABLED', channelType: 'SEARCH', spentRecently: true, ...x });
  it('solo si TODAS las páginas con gasto de la campaña están caídas y confirmadas', () => {
    expect(pausePlan([down('u1', ['c1'])], [camp('c1')], now, new Set()).map((p) => p.campaign.nativeId)).toEqual(['c1']);
    expect(pausePlan([down('u1', ['c1']), down('u2', ['c1'], { lastCheckOk: true, consecutiveFailures: 0 })], [camp('c1')], now, new Set())).toEqual([]);
    expect(pausePlan([down('u1', ['c1'], { consecutiveFailures: 1 })], [camp('c1')], now, new Set())).toEqual([]);
    expect(pausePlan([down('u1', ['c1'], { lastCheckStatus: '403 (no comprobable)' })], [camp('c1')], now, new Set())).toEqual([]);
    expect(pausePlan([down('u1', ['c1'], { lastCheckAt: new Date(now.getTime() - 3 * 3_600_000) })], [camp('c1')], now, new Set())).toEqual([]);
    expect(pausePlan([down('u1', ['c1'])], [camp('c1', { spentRecently: false })], now, new Set())).toEqual([]);
    expect(pausePlan([down('u1', ['c1'])], [camp('c1', { status: 'PAUSED' })], now, new Set())).toEqual([]);
    expect(pausePlan([down('u1', ['c1'])], [camp('c1')], now, new Set(['c1']))).toEqual([]);
  });
  it('las URL vigentes (leídas en vivo) también tienen que estar caídas', () => {
    const stored = new Map([['https://web.example/u1', down('u1', ['c1'])]]);
    expect(currentUrlsAllDown(['https://web.example/u1'], stored, now).ok).toBe(true);
    expect(currentUrlsAllDown(['https://web.example/u1', 'https://web.example/nueva'], stored, now).ok).toBe(false);
    expect(currentUrlsAllDown([], stored, now).ok).toBe(false);
  });
  it('un cortafuegos no es una página caída', () => {
    expect(probeVerdict({ lastCheckStatus: '503' }, { status: 503, body: '<title>Wordfence</title> blocked' })).toBe('dudosa');
    expect(probeVerdict({ lastCheckStatus: '503' }, { status: 503, body: null, headers: { 'cf-ray': 'abc', server: 'cloudflare' } })).toBe('dudosa');
    expect(probeVerdict({ lastCheckStatus: '503' }, { status: 403, body: null })).toBe('dudosa');
    expect(probeVerdict({ lastCheckStatus: '503' }, { status: 200, body: 'ok' })).toBe('bien');
    expect(probeVerdict({ lastCheckStatus: '404' }, { status: 404, body: 'not found' })).toBe('caida');
    expect(probeVerdict({ lastCheckStatus: '503' }, { status: 502, body: 'Bad gateway' })).toBe('caida');
  });
  it('si fallan casi todas las páginas a la vez, el problema somos nosotros', () => {
    expect(trackerHealthy([{ ok: false }, { ok: false }, { ok: false }, { ok: true }]).ok).toBe(false);
    expect(trackerHealthy([{ ok: false }, { ok: true }, { ok: true }, { ok: true }]).ok).toBe(true);
    expect(trackerHealthy([{ ok: false }, { ok: false }]).ok).toBe(true);
  });
  it('reanudar: dos comprobaciones buenas seguidas (cada una cuenta una vez) y nadie más la tocó', () => {
    const t1 = new Date(now.getTime() + 3_600_000);
    const t2 = new Date(now.getTime() + 7_200_000);
    let ok = nextOkChecks({}, [{ id: 'u1', lastCheckAt: t1, lastCheckOk: true }]);
    ok = nextOkChecks(ok, [{ id: 'u1', lastCheckAt: t1, lastCheckOk: true }]);
    expect(ok.u1.ok).toBe(1);
    ok = nextOkChecks(ok, [{ id: 'u1', lastCheckAt: t2, lastCheckOk: true }]);
    expect(ok.u1.ok).toBe(2);
    expect(nextOkChecks(ok, [{ id: 'u1', lastCheckAt: new Date(t2.getTime() + 1), lastCheckOk: false }]).u1.ok).toBe(0);
    const base = { pausedAt: now, now: t2, okChecks: ok, urlIds: ['u1'] };
    expect(resumeVerdict({ ...base, liveStatus: 'PAUSED', touchedBy: null }).action).toBe('reanudar');
    expect(resumeVerdict({ ...base, liveStatus: 'ENABLED', touchedBy: 'eury@kijutech.com' }).action).toBe('anulada');
    expect(resumeVerdict({ ...base, liveStatus: 'PAUSED', touchedBy: 'cliente@gmail.com' }).action).toBe('no_reanudar');
    expect(resumeVerdict({ ...base, okChecks: {}, liveStatus: 'PAUSED', touchedBy: null }).action).toBe('esperar');
    expect(resumeVerdict({ ...base, okChecks: {}, now: new Date(now.getTime() + 8 * 86_400_000), liveStatus: 'PAUSED', touchedBy: null }).action).toBe('caducada');
  });
  it('«otro autor»: un script o una persona sí; nuestra cuenta de servicio de escritura no', () => {
    expect(otherAuthor([{ userEmail: 'escritura@proyecto.iam.gserviceaccount.com', clientType: 'GOOGLE_ADS_API' }], 'escritura@proyecto.iam.gserviceaccount.com')).toBeNull();
    expect(otherAuthor([{ userEmail: 'enric@kijutech.com', clientType: 'GOOGLE_ADS_SCRIPTS' }], 'escritura@proyecto.iam.gserviceaccount.com')).toBe('enric@kijutech.com');
    expect(otherAuthor([{ userEmail: null, clientType: 'GOOGLE_ADS_AUTOMATED_RULE' }], 'escritura@x')).toBe('GOOGLE_ADS_AUTOMATED_RULE');
  });
});

describe('Google Ads · escritura con la base de datos (modo simulado)', () => {
  const SLUG = 'prueba-ads-escritura';
  let tid = '';
  let user = { id: 0, name: 'Prueba', email: 'prueba@kijutech.com' };
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads escritura', slug: SLUG }).returning();
    tid = t.id;
    const [u] = [...(await db.execute<{ id: number }>(sql`SELECT id FROM users ORDER BY id LIMIT 1`))];
    user = { ...user, id: Number(u?.id ?? 0) };
    const { simResetWrites } = await import('@/lib/ads/sim');
    simResetWrites();
  }, 60_000);
  afterAll(cleanup);
  const accountId = async (customerId: string) => (await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tid), eq(adsAccounts.customerId, customerId))))[0].id;
  const fetchSpy = vi.spyOn(globalThis, 'fetch');

  it('negativas: apagado por defecto, barreras en el servidor, aplicar y deshacer, sin salir a internet', async () => {
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync, syncSchedules } = await import('@/lib/ads/sync');
    const { syncTerms, decideProposals, addTermListValue, removeTermListValue } = await import('@/lib/ads/terms');
    const w = await import('@/lib/ads/writes');
    await saveCredentials(tid, 'SIM', 'prueba');
    // Descarga sin encender la descarga: así el planificador de la app local (con la imagen anterior y la misma base)
    // no recoge trabajos de esta cuenta de prueba mientras corre la prueba (causa de fallos intermitentes).
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 4, agencyEmailDomains: ['kijutech.com'] }, 'prueba');
    expect((await runFullSync(tid)).errors).toEqual([]);
    await saveGeneral(tid, { syncEnabled: false }, 'prueba');
    await syncSchedules(tid);
    const fonta = await accountId('9990000002');
    const abog = await accountId('9990000003');
    for (const a of [fonta, abog]) await syncTerms(tid, a, { forceBatch: true });
    const open = async (a: string) => {
      const [b] = await db.select().from(adsTermBatches).where(and(eq(adsTermBatches.tenantId, tid), eq(adsTermBatches.accountId, a), eq(adsTermBatches.status, 'abierto')));
      return db.select().from(adsTermProposals).where(eq(adsTermProposals.batchId, b.id));
    };
    const fp = (await open(fonta)).filter((p) => p.kind === 'negativa' && !p.appliedAt);
    const target = fp.find((p) => p.text === 'electricista') ?? fp[0];
    expect(target).toBeTruthy();
    fetchSpy.mockClear();

    // Apagado por defecto.
    await expect(w.applyNegatives(tid, user, [target.id])).rejects.toThrow(/lista de personas/);
    await w.saveWriteSettings(tid, { writerUserIds: [user.id] }, user);
    await expect(w.applyNegatives(tid, user, [target.id])).rejects.toThrow(/aprobada por una persona/);
    await decideProposals(tid, { id: user.id }, [target.id], 'aprobada', null);
    await expect(w.applyNegatives(tid, user, [target.id])).rejects.toThrow(/escrituras en Google Ads están apagadas/);
    await w.saveWriteSettings(tid, { writesEnabled: true }, user);
    await expect(w.applyNegatives(tid, user, [target.id])).rejects.toThrow(/Negativas con un clic/);
    await w.saveWriteSettings(tid, { negativesEnabled: true }, user);
    await expect(w.applyNegatives(tid, user, [target.id])).rejects.toThrow(/apagadas en esta cuenta/);
    await w.setAccountWrites(tid, fonta, true, null, user);

    // Más de una cuenta por clic.
    const ap = (await open(abog)).find((p) => p.kind === 'negativa' && !p.appliedAt)!;
    await decideProposals(tid, { id: user.id }, [ap.id], 'aprobada', null);
    await expect(w.applyNegatives(tid, user, [target.id, ap.id])).rejects.toThrow(/más de una cuenta/);

    // Término protegido: comprobado en el servidor aunque la propuesta esté aprobada.
    await addTermListValue(tid, { id: user.id }, fonta, 'protegido', target.text);
    await expect(w.applyNegatives(tid, user, [target.id])).rejects.toThrow(/No se aplica nada/);
    const rule = (await (await import('@/lib/ads/term-store')).termRules(tid, fonta)).find((r) => r.kind === 'protegido')!;
    await removeTermListValue(tid, rule.id);

    // Aplicar: lista de la herramienta creada y propuesta aplicada.
    const r = await w.applyNegatives(tid, user, [target.id]);
    expect(r.message).toMatch(/SIMULADO/);
    const [log] = await db.select().from(adsWriteLog).where(eq(adsWriteLog.id, r.writeId));
    expect(log.status).toBe('simulada');
    expect(log.resources[target.id]).toMatch(/sharedCriteria/);
    expect((await db.select().from(adsWriteLists).where(eq(adsWriteLists.accountId, fonta))).length).toBe(1);
    const [applied] = await db.select().from(adsTermProposals).where(eq(adsTermProposals.id, target.id));
    expect(applied.appliedEvent).toBe(`herramienta:${r.writeId}`);
    await expect(w.applyNegatives(tid, user, [target.id])).rejects.toThrow(/ya está aplicada|no está abierto/);

    // Deshacer: quita exactamente lo creado; la propuesta queda sacada.
    const u = await w.undoNegatives(tid, user, r.writeId);
    expect(u.message).toMatch(/1 negativa quitada/);
    const [undone] = await db.select().from(adsTermProposals).where(eq(adsTermProposals.id, target.id));
    expect(undone.appliedAt).toBeNull();
    expect(undone.decision).toBe('excluida');
    await expect(w.undoNegatives(tid, user, r.writeId)).rejects.toThrow(/Ya está deshecha/);
    // El modo simulado nunca sale a internet.
    expect(fetchSpy).not.toHaveBeenCalled();
  }, 240_000);

  it('pausa de emergencia: solo por página caída confirmada, se reanuda sola y respeta a una persona', async () => {
    const w = await import('@/lib/ads/writes');
    const { simTouchCampaign } = await import('@/lib/ads/sim');
    const fonta = await accountId('9990000002');
    const t0 = new Date();
    const fail503 = async () => ({ status: 503, location: null, contentType: 'text/html', xRobots: null, body: 'Service unavailable', bytes: 10, ms: 1 });
    const probe503 = async () => ({ status: 503, body: 'Service unavailable' });
    const landings = await db.select().from(adsLandingUrls).where(eq(adsLandingUrls.accountId, fonta));
    const urg = landings.filter((l) => l.campaignNativeIds.includes('2200001'));
    expect(urg.length).toBeGreaterThan(0);
    // Las páginas de «Urgencias», caídas dos veces (las demás de la agencia, sin comprobar).
    await db.update(adsLandingUrls).set({ lastCheckAt: null, lastCheckOk: null, consecutiveFailures: 0 }).where(eq(adsLandingUrls.tenantId, tid));
    for (const l of urg) await db.update(adsLandingUrls).set({ lastCheckAt: new Date(t0.getTime() - 5 * 60_000), lastCheckOk: false, lastCheckStatus: '503', consecutiveFailures: 2, cost7d: '80' }).where(eq(adsLandingUrls.id, l.id));

    // Con la pausa apagada, nada.
    expect((await w.runEmergencyPauses(tid, { now: t0, fetcher: fail503, probe: probe503 })).paused).toBe(0);
    await w.saveWriteSettings(tid, { pauseEnabled: true }, user);
    // Cortafuegos (la sonda como navegador da 403): no se pausa.
    expect((await w.runEmergencyPauses(tid, { now: t0, fetcher: fail503, probe: async () => ({ status: 403, body: null }) })).paused).toBe(0);
    const r = await w.runEmergencyPauses(tid, { now: t0, fetcher: fail503, probe: probe503 });
    expect(r.paused).toBe(1);
    const [p] = await db.select().from(adsEmergencyPauses).where(and(eq(adsEmergencyPauses.tenantId, tid), eq(adsEmergencyPauses.status, 'activa')));
    expect(p.campaignNativeId).toBe('2200001');
    // No se vuelve a pausar la misma campaña.
    expect((await w.runEmergencyPauses(tid, { now: t0, fetcher: fail503, probe: probe503 })).paused).toBe(0);

    // La página vuelve: dos comprobaciones buenas seguidas (cada hora) y se reanuda sola.
    const ok200 = async () => ({ status: 200, location: null, contentType: 'text/html', xRobots: null, body: 'ok', bytes: 2, ms: 1 });
    const probe200 = async () => ({ status: 200, body: 'ok' });
    // Apagar todo no deja la campaña parada: la reanudación de lo nuestro sigue (revisor, importante 1).
    await w.saveWriteSettings(tid, { writesEnabled: false }, user);
    for (const [i, h] of [1, 2].entries()) {
      for (const l of urg) await db.update(adsLandingUrls).set({ lastCheckAt: new Date(t0.getTime() + h * 3_600_000), lastCheckOk: true, lastCheckStatus: '200', consecutiveFailures: 0 }).where(eq(adsLandingUrls.id, l.id));
      const rr = await w.runEmergencyPauses(tid, { now: new Date(t0.getTime() + h * 3_600_000 + 60_000), fetcher: ok200, probe: probe200 });
      expect(rr.resumed).toBe(i === 1 ? 1 : 0);
    }
    expect((await db.select().from(adsEmergencyPauses).where(eq(adsEmergencyPauses.id, p.id)))[0].status).toBe('reanudada');
    await w.saveWriteSettings(tid, { writesEnabled: true }, user);

    // Otra caída; esta vez una persona reactiva la campaña: queda «anulada» y no se vuelve a pausar.
    // (Hora real: la salud de la comprobación de páginas de la cuenta se mide contra «ahora».)
    const t1 = new Date();
    for (const l of urg) await db.update(adsLandingUrls).set({ lastCheckAt: new Date(t1.getTime() - 5 * 60_000), lastCheckOk: false, lastCheckStatus: '503', consecutiveFailures: 2 }).where(eq(adsLandingUrls.id, l.id));
    // La reanudada de antes no bloquea un incidente nuevo.
    expect((await w.runEmergencyPauses(tid, { now: t1, fetcher: fail503, probe: probe503 })).paused).toBe(1);
    simTouchCampaign('9990000002', '2200001', 'ENABLED', 'eury@kijutech.com');
    const r2 = await w.runEmergencyPauses(tid, { now: new Date(t1.getTime() + 60_000), fetcher: fail503, probe: probe503 });
    expect(r2.closed).toBe(1);
    expect(r2.paused).toBe(0);
    const statuses = (await db.select().from(adsEmergencyPauses).where(eq(adsEmergencyPauses.tenantId, tid))).map((x) => x.status).sort();
    expect(statuses).toEqual(['anulada', 'reanudada']);
    expect(fetchSpy).not.toHaveBeenCalled();
  }, 240_000);
});
