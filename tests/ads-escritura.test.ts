// Módulo Google Ads · escrituras acotadas del paquete C (29 nov 2026; diseño «Paso escritura» y auditoría E.11).
//  - Reglas puras: lista blanca de operaciones, barreras de las negativas (protegidos, una cuenta, aprobación), pausa
//    solo por página caída (todas las URL, cortafuegos, rastreador sano) y reanudación (dos comprobaciones, otro autor).
//  - Con la base de datos real en modo simulado (cuenta de prueba propia que se borra al terminar): interruptores
//    apagados, preparar y confirmar (misma persona, sin caducar, plan sin cambios), billete de un solo uso y prueba que
//    no se puede falsificar, deshacer, término protegido rechazado en el servidor, la pausa solo como PROPUESTA que una
//    persona confirma (también la reanudación), las pausas antiguas a propuesta, y que el simulado no sale a internet.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsEmergencyPauses, adsLandingUrls, adsPauseProposals, adsTermBatches, adsTermProposals, adsWriteConfirmations, adsWriteLists, adsWriteLog, tenants } from '@/lib/db/schema';
import { createWritePlan, type WritePlanInput } from '@/lib/ads/write-confirm';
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
    // I2 (30 nov): con «Conectar con Google» el correo es el de Enric: solo es nuestro si además va por la API.
    expect(otherAuthor([{ userEmail: 'enric@kijutech.com', clientType: 'GOOGLE_ADS_API' }], 'enric@kijutech.com')).toBeNull();
    expect(otherAuthor([{ userEmail: 'enric@kijutech.com', clientType: 'GOOGLE_ADS_WEB_CLIENT' }], 'enric@kijutech.com')).toMatch(/a mano/);
    expect(otherAuthor([{ userEmail: 'Enric@Kijutech.com', clientType: 'GOOGLE_ADS_EDITOR' }], 'enric@kijutech.com')).toMatch(/a mano/);
  });
});

describe('Google Ads · escritura con la base de datos (modo simulado; desde el 30 nov, solo con confirmación humana)', () => {
  const SLUG = 'prueba-ads-escritura';
  let tid = '';
  let user = { id: 0, name: 'Prueba', email: 'prueba@kijutech.com' };
  let other = { id: 0, name: 'Otra', email: 'otra@kijutech.com' };
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    (await import('@/lib/operaciones/cabina')).wireExecutionRecorder(); // cabina M1: lo escrito queda por verificar
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads escritura', slug: SLUG }).returning();
    tid = t.id;
    const ids = [...(await db.execute<{ id: number }>(sql`SELECT id FROM users ORDER BY id LIMIT 2`))].map((r) => Number(r.id));
    user = { ...user, id: ids[0] ?? 0 };
    other = { ...other, id: ids[1] ?? 0 };
    const { simResetWrites } = await import('@/lib/ads/sim');
    simResetWrites();
  }, 60_000);
  afterAll(cleanup);
  const accountId = async (customerId: string) => (await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tid), eq(adsAccounts.customerId, customerId))))[0].id;
  const fetchSpy = vi.spyOn(globalThis, 'fetch');

  /** Lo que hace la pantalla: «Preparar» (plan guardado) y «Confirmar» (la misma persona). */
  const prepareAndConfirm = async (prepare: () => Promise<WritePlanInput>, who = user, opts: Parameters<typeof import('@/lib/ads/writes').executeConfirmed>[3] = {}) => {
    const w = await import('@/lib/ads/writes');
    const plan = await prepare();
    const saved = await createWritePlan(tid, who.id, plan);
    return w.executeConfirmed(tid, who, saved.ticketId, opts);
  };

  it('negativas: apagado por defecto, barreras en el servidor, preparar y confirmar, deshacer, sin salir a internet', async () => {
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync, syncSchedules } = await import('@/lib/ads/sync');
    const { syncTerms, buildBatch, decideProposals, addTermListValue, removeTermListValue } = await import('@/lib/ads/terms');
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
    // Esta prueba necesita evidencia madura sin envejecer las lecturas de palabras clave.
    for (const a of [fonta, abog]) {
      await syncTerms(tid, a, { forceBatch: true });
      if (a === fonta) await db.execute(sql`UPDATE ads_term_daily SET day = day - 3 WHERE tenant_id = ${tid} AND account_id = ${fonta} AND term_norm = 'electricista urgente madrid'`);
      // Solo el lote de esta cuenta en el tenant de prueba: se sustituye por el de evidencia madura.
      await db.delete(adsTermBatches).where(and(eq(adsTermBatches.tenantId, tid), eq(adsTermBatches.accountId, a)));
      expect(await buildBatch(tid, a)).toHaveProperty('batchId');
    }
    const open = async (a: string) => {
      const [b] = await db.select().from(adsTermBatches).where(and(eq(adsTermBatches.tenantId, tid), eq(adsTermBatches.accountId, a), eq(adsTermBatches.status, 'abierto')));
      return db.select().from(adsTermProposals).where(eq(adsTermProposals.batchId, b.id));
    };
    const fp = (await open(fonta)).filter((p) => p.kind === 'negativa' && !p.appliedAt);
    const target = fp.find((p) => p.text === 'electricista')!;
    expect(target).toMatchObject({ text: 'electricista', risk: 'R1', matchType: 'PHRASE' });
    fetchSpy.mockClear();

    // Apagado por defecto (todo se comprueba al preparar, en el servidor).
    await expect(w.planNegatives(tid, user, [target.id])).rejects.toThrow(/lista de personas/);
    await w.saveWriteSettings(tid, { writerUserIds: [user.id, other.id].filter(Boolean) }, user);
    await expect(w.planNegatives(tid, user, [target.id])).rejects.toThrow(/aprobada por una persona/);
    await decideProposals(tid, { id: user.id }, [target.id], 'aprobada', null);
    await expect(w.planNegatives(tid, user, [target.id])).rejects.toThrow(/escrituras en Google Ads están apagadas/);
    await w.saveWriteSettings(tid, { writesEnabled: true }, user);
    await expect(w.planNegatives(tid, user, [target.id])).rejects.toThrow(/Negativas con un clic/);
    await w.saveWriteSettings(tid, { negativesEnabled: true }, user);
    await expect(w.planNegatives(tid, user, [target.id])).rejects.toThrow(/apagadas en esta cuenta/);
    await w.setAccountWrites(tid, fonta, true, null, user);

    // Más de una cuenta por cambio.
    const ap = (await open(abog)).find((p) => p.kind === 'negativa' && !p.appliedAt && p.risk === 'R1')!;
    expect(ap).toMatchObject({ accountId: abog, risk: 'R1' });
    await decideProposals(tid, { id: user.id }, [ap.id], 'aprobada', null);
    await expect(w.planNegatives(tid, user, [target.id, ap.id])).rejects.toThrow(/más de una cuenta/);

    // Término protegido: comprobado en el servidor aunque la propuesta esté aprobada.
    await addTermListValue(tid, { id: user.id }, fonta, 'protegido', target.text);
    await expect(w.planNegatives(tid, user, [target.id])).rejects.toThrow(/No se aplica nada/);
    const rule = (await (await import('@/lib/ads/term-store')).termRules(tid, fonta)).find((r) => r.kind === 'protegido')!;
    await removeTermListValue(tid, rule.id);

    // Preparar no escribe nada: el plan dice exactamente qué se va a escribir.
    const plan = await w.planNegatives(tid, user, [target.id]);
    expect(plan.operations.length).toBeGreaterThan(0);
    expect(plan.summary).toMatch(/Añadir 1 negativa/);
    const before = (await db.select().from(adsWriteLog).where(eq(adsWriteLog.tenantId, tid))).length;
    const saved = await createWritePlan(tid, user.id, plan);
    expect((await db.select().from(adsWriteLog).where(eq(adsWriteLog.tenantId, tid))).length).toBe(before);

    // Solo la misma persona confirma; un plan caducado no vale; si algo cambió, no se escribe.
    if (other.id) await expect(w.executeConfirmed(tid, other, saved.ticketId)).rejects.toThrow(/Solo la persona que preparó/);
    const old = await createWritePlan(tid, user.id, plan, new Date(Date.now() - 20 * 60_000));
    await expect(w.executeConfirmed(tid, user, old.ticketId)).rejects.toThrow(/más de 10 minutos/);
    const changed = await createWritePlan(tid, user.id, plan);
    await db.update(adsWriteConfirmations).set({ opsHash: 'f'.repeat(64) }).where(eq(adsWriteConfirmations.id, changed.ticketId));
    await expect(w.executeConfirmed(tid, user, changed.ticketId)).rejects.toThrow(/Algo ha cambiado/);
    // Operaciones del plan manipuladas en la base (misma huella): el billete no vale para ellas y se bloquea.
    const tampered = await createWritePlan(tid, user.id, plan);
    const ops = plan.operations.map((o) => JSON.parse(JSON.stringify(o)) as Record<string, { create?: { keyword?: { text: string } } }>);
    const crit = ops.find((o) => o.sharedCriterionOperation)!;
    crit.sharedCriterionOperation.create!.keyword!.text = 'otra cosa';
    await db.update(adsWriteConfirmations).set({ operations: ops }).where(eq(adsWriteConfirmations.id, tampered.ticketId));
    await expect(w.executeConfirmed(tid, user, tampered.ticketId)).rejects.toThrow(/bloqueada|no se ha cambiado nada/i);

    // Confirmar: lista de la herramienta creada, propuesta aplicada y el registro con quién confirmó y el billete.
    const fresh = await createWritePlan(tid, user.id, await w.planNegatives(tid, user, [target.id]));
    const r = await w.executeConfirmed(tid, user, fresh.ticketId);
    expect(r.message).toMatch(/SIMULADO/);
    const [log] = await db.select().from(adsWriteLog).where(eq(adsWriteLog.id, r.writeId!));
    expect(log.status).toBe('simulada');
    expect(log.confirmationId).toBe(fresh.ticketId);
    expect(log.confirmedBy).toBe(user.id);
    expect(log.resources[target.id]).toMatch(/sharedCriteria/);
    expect((await db.select().from(adsWriteLists).where(eq(adsWriteLists.accountId, fonta))).length).toBe(1);
    const [applied] = await db.select().from(adsTermProposals).where(eq(adsTermProposals.id, target.id));
    expect(applied.appliedEvent).toBe(`herramienta:${r.writeId}`);
    // El mismo billete no sirve dos veces.
    await expect(w.executeConfirmed(tid, user, fresh.ticketId)).rejects.toThrow(/ya no está pendiente/);
    await expect(w.planNegatives(tid, user, [target.id])).rejects.toThrow(/ya está aplicada|no está abierto/);

    // Deshacer (también con plan y confirmación): quita exactamente lo creado; la propuesta queda sacada.
    const u = await prepareAndConfirm(() => w.planUndo(tid, user, r.writeId!));
    expect(u.message).toMatch(/1 negativa quitada/);
    const [undone] = await db.select().from(adsTermProposals).where(eq(adsTermProposals.id, target.id));
    expect(undone.appliedAt).toBeNull();
    expect(undone.decision).toBe('excluida');
    await expect(w.planUndo(tid, user, r.writeId!)).rejects.toThrow(/Ya está deshecha/);
    // El modo simulado nunca sale a internet.
    expect(fetchSpy).not.toHaveBeenCalled();
  }, 240_000);

  it('cabina (M1, tanda 2): en cuentas simuladas, aplicar negativas no deja nada pendiente de verificar', async () => {
    const { opsCardVerifications } = await import('@/lib/db/schema');
    // El registrador se cablea en el beforeAll: sin él recordExecution no haría nada y la prueba no podría fallar.
    expect(await db.select().from(opsCardVerifications).where(eq(opsCardVerifications.tenantId, tid))).toEqual([]);
  });

  it('laboratorio: solo confirma quien preparó, relee las campañas y registra el alta simulada',async()=>{
    const w=await import('@/lib/ads/writes');
    const client=await import('@/lib/ads/client');
    const cid='9990000002',account=await accountId(cid);
    // Precondiciones propias: no dependen de que la prueba de negativas haya llegado a encender los interruptores.
    await w.saveWriteSettings(tid,{writerUserIds:[user.id,other.id].filter(Boolean),writesEnabled:true,negativesEnabled:true},user);
    await w.setAccountWrites(tid,account,true,null,user);
    const samples=[{campaign:{id:'10',name:'Ejemplo',status:'PAUSED'}}];
    const query=vi.spyOn(client,'runQuery').mockImplementation(async(_conn,id,q)=>{
      if(id!==cid)throw Error('Otra cuenta');
      if(q.key==='customer')return [{customer:{id,status:'ENABLED',currencyCode:'EUR',manager:false,testAccount:false}}];
      if(q.key==='campaigns')return samples;
      throw Error('Consulta inesperada');
    });
    vi.stubEnv('BASE_URL','http://127.0.0.1:3217');
    vi.stubEnv('ADS_TRIAL_TENANT',tid);
    vi.stubEnv('ADS_ANALYSIS_CUSTOMER','9990000001');
    vi.stubEnv('ADS_TRIAL_CUSTOMER',cid);
    try {
      const make=async()=>createWritePlan(tid,user.id,await w.planTrial(tid,user,account,undefined,true));
      const first=await make();
      await expect(w.executeConfirmed(tid,other,first.ticketId)).rejects.toThrow(/persona/);
      samples[0].campaign.id='11';
      await expect(w.executeConfirmed(tid,user,first.ticketId)).rejects.toThrow(/inventario/);
      samples[0].campaign.status='ENABLED';
      await expect(make()).rejects.toThrow(/pausa/);
      samples[0].campaign.status='PAUSED';
      const second=await make();
      const result=await w.executeConfirmed(tid,user,second.ticketId);
      expect(result.writeId).toBeTruthy();
      const [row]=await db.select().from(adsWriteLog).where(eq(adsWriteLog.id,result.writeId!));
      expect(row).toMatchObject({status:'simulada',lane:'lab',origin:'alta_lab',confirmedBy:user.id,confirmationId:second.ticketId});
      await expect(w.executeConfirmed(tid,user,second.ticketId)).rejects.toThrow(/pendiente/);
      const store=await import('@/lib/ads/write-store');
      const validation=await createWritePlan(tid,user.id,await w.planTrial(tid,user,account));
      expect(await store.recordTrialResult(tid,validation.ticketId,'validada')).toBe(false);
      await w.executeConfirmed(tid,user,validation.ticketId);
      expect(await store.lastTrialValidation(tid,account)).toMatchObject({result:'simulada'});
      expect(await store.recordTrialResult(tid,validation.ticketId,'validada')).toBe(false);
      expect(await store.recordTrialResult(tid,second.ticketId,'validada')).toBe(false);
      expect(await store.trialReceipt(tid,account)).toBeNull();
      const fixture=eq(adsWriteLog.id,row.id);
      try {
        await db.update(adsWriteLog).set({status:'aplicada',simulated:false}).where(fixture);
        expect((await store.trialReceipt(tid,account))?.id).toBe(row.id);
        expect(await store.trialReceipt('00000000-0000-0000-0000-000000000000',account)).toBeNull();
      } finally {
        await db.update(adsWriteLog).set({status:row.status,simulated:row.simulated}).where(fixture);
      }
    } finally {query.mockRestore();vi.unstubAllEnvs();}
  });

  it('laboratorio: el billete valida una sola vez, nunca aplica y no sirve en otra cuenta',async()=>{
    const {connectionFor}=await import('@/lib/ads/settings');
    const {runMutate,consumeWriteTicket}=await import('@/lib/ads/client');
    const {trialTemplate}=await import('@/lib/ads/execution/trial-plan');
    const {conn}=await connectionFor(tid);
    const customer='9990000002',label='Brain-LAB-'+'a'.repeat(24);
    const operations=trialTemplate(customer,label).mutateOperations;
    const before={customer,campaigns:[{id:'123',status:'PAUSED'}],checkedAt:Date.now()};
    const context={before,label,currency:'EUR'};
    const plan=await createWritePlan(tid,user.id,{kind:'laboratorio',accountId:await accountId(customer),
      customerId:customer,operations,summary:'Prueba',lines:[],context});
    expect(plan.validationOnly).toBe(true);
    const proof=await consumeWriteTicket(conn!,plan.ticketId,customer,operations);
    const base={validateOnly:true,countUsage:vi.fn(async()=>3),budget:100};
    vi.stubEnv('BASE_URL','http://127.0.0.1:3217');
    vi.stubEnv('ADS_TRIAL_TENANT',tid);
    vi.stubEnv('ADS_ANALYSIS_CUSTOMER','9990000001');
    vi.stubEnv('ADS_TRIAL_CUSTOMER','9990000003');
    try {
      await expect(runMutate(conn!,null,customer,operations,proof,base)).rejects.toMatchObject({code:'bloqueada'});
      vi.stubEnv('ADS_TRIAL_CUSTOMER',customer);
      await expect(runMutate(conn!,null,customer,operations,proof,{...base,validateOnly:false})).rejects.toMatchObject({code:'bloqueada'});
      expect(base.countUsage).not.toHaveBeenCalled();
      await expect(runMutate(conn!,null,customer,operations,proof,base)).resolves.toMatchObject({simulated:true});
      await expect(runMutate(conn!,null,customer,operations,proof,base)).rejects.toMatchObject({code:'bloqueada'});
      expect(base.countUsage).toHaveBeenCalledTimes(1);
      const create=await createWritePlan(tid,user.id,{kind:'alta_lab',accountId:await accountId(customer),
        customerId:customer,operations,summary:'Alta',lines:[],context});
      expect(create.validationOnly).toBe(false);
      const second=await consumeWriteTicket(conn!,create.ticketId,customer,operations);
      const apply={...base,validateOnly:false};
      await expect(runMutate(conn!,null,customer,operations,second,apply)).rejects.toMatchObject({code:'bloqueada'});
      await runMutate(conn!,null,customer,operations,second,base);
      await expect(runMutate(conn!,null,customer,operations,second,apply)).resolves.toMatchObject({simulated:true});
      await expect(runMutate(conn!,null,customer,operations,second,apply)).rejects.toMatchObject({code:'bloqueada'});
      const failed=await createWritePlan(tid,user.id,{kind:'alta_lab',accountId:await accountId(customer),
        customerId:customer,operations,summary:'Alta',lines:[],context});
      const third=await consumeWriteTicket(conn!,failed.ticketId,customer,operations);
      await expect(runMutate(conn!,null,customer,operations,third,{...base,budget:0})).rejects.toMatchObject({code:'cupo_propio'});
      await expect(runMutate(conn!,null,customer,operations,third,apply)).rejects.toMatchObject({code:'bloqueada'});
      const {trialChecks}=await import('@/lib/ads/execution/trial-checks');
      const checks=trialChecks(customer,'123','45');
      const checkPlan=await createWritePlan(tid,user.id,{kind:'laboratorio',accountId:await accountId(customer),
        customerId:customer,operations:checks,summary:'Validación',lines:[],context:{...context,
          copy:{campaign:'123',group:'45',writeId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'}}});
      const fourth=await consumeWriteTicket(conn!,checkPlan.ticketId,customer,checks);
      await expect(runMutate(conn!,null,customer,checks,fourth,base)).resolves.toMatchObject({simulated:true});
      await expect(runMutate(conn!,null,customer,checks,fourth,apply)).rejects.toMatchObject({code:'bloqueada'});
      const {fixtureOps}=await import('@/lib/ads/execution/trial-fixtures');
      const {fixtureChecks}=await import('@/lib/ads/execution/trial-fixture-checks');
      const tag=label.slice(-12);
      const resources=['campaignCriteria/123~1','campaignCriteria/123~2','adGroupCriteria/45~3','adGroupCriteria/45~4']
        .map(n=>'customers/'+customer+'/'+n);
      for(const kind of ['crear_prueba','laboratorio','retirar_prueba'] as const){
        const names=kind==='crear_prueba'?[]:resources;
        const ops=kind==='laboratorio'?fixtureChecks(customer,'123','45',tag,names):
          fixtureOps(customer,'123','45',tag,names.length?names:undefined);
        const ticket=await createWritePlan(tid,user.id,{kind,accountId:await accountId(customer),
          customerId:customer,operations:ops,summary:'Ciclo de ensayo',lines:[],context:{...context,
            copy:{campaign:'123',group:'45',writeId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',fixture:{tag,names}}}});
        expect(ticket.validationOnly).toBe(kind==='laboratorio');
        const p=await consumeWriteTicket(conn!,ticket.ticketId,customer,ops);
        await expect(runMutate(conn!,null,customer,ops,p,apply)).rejects.toMatchObject({code:'bloqueada'});
        await expect(runMutate(conn!,null,customer,ops,p,base)).resolves.toMatchObject({simulated:true});
        if(kind!=='laboratorio')await expect(runMutate(conn!,null,customer,ops,p,apply)).resolves.toMatchObject({simulated:true});
        await expect(runMutate(conn!,null,customer,ops,p,apply)).rejects.toMatchObject({code:'bloqueada'});
      }
    } finally {vi.unstubAllEnvs();}
  });

  it('el cliente no deja salir un mutate sin una prueba fabricada al gastar un billete válido', async () => {
    const { connectionFor } = await import('@/lib/ads/settings');
    const { runMutate, consumeWriteTicket } = await import('@/lib/ads/client');
    const { conn } = await connectionFor(tid);
    const ops = [{ campaignOperation: { update: { resourceName: 'customers/9990000002/campaigns/2200001', status: 'PAUSED' }, updateMask: 'status' } }];
    const base = { validateOnly: false, countUsage: async () => 1, budget: 100 };
    // Un objeto cualquiera, aunque tenga la forma, no es una prueba.
    await expect(runMutate(conn!, null, '9990000002', ops, {} as never, base)).rejects.toMatchObject({ code: 'bloqueada' });
    await expect(runMutate(conn!, null, '9990000002', ops, { used: false, validated: false, tenantId: tid, ticketId: 'x', customerId: '9990000002', hash: 'x', userId: 1 } as never, base)).rejects.toMatchObject({ code: 'bloqueada' });
    // Un billete que no existe tampoco.
    await expect(consumeWriteTicket(conn!, '00000000-0000-0000-0000-000000000000', '9990000002', ops)).rejects.toMatchObject({ code: 'bloqueada' });
    // Ni uno válido para OTRA cuenta u otras operaciones.
    const acc = await accountId('9990000002');
    const t = await createWritePlan(tid, user.id, { kind: 'pausar', accountId: acc, customerId: '9990000002', operations: ops, summary: 'prueba', lines: [], context: {} });
    await expect(consumeWriteTicket(conn!, t.ticketId, '9990000003', ops)).rejects.toMatchObject({ code: 'bloqueada' });
    const proof = await consumeWriteTicket(conn!, t.ticketId, '9990000002', ops);
    // Una prueba válida no vale para otras operaciones ni para una segunda escritura real.
    const other = [{ campaignOperation: { update: { resourceName: 'customers/9990000002/campaigns/2200002', status: 'PAUSED' }, updateMask: 'status' } }];
    await expect(runMutate(conn!, null, '9990000002', other, proof, base)).rejects.toMatchObject({ code: 'bloqueada' });
    // Y el billete ya está gastado.
    await expect(consumeWriteTicket(conn!, t.ticketId, '9990000002', ops)).rejects.toMatchObject({ code: 'bloqueada' });
    const { simResetWrites } = await import('@/lib/ads/sim');
    await runMutate(conn!, null, '9990000002', ops, proof, base);
    await expect(runMutate(conn!, null, '9990000002', ops, proof, base)).rejects.toMatchObject({ code: 'bloqueada' });
    simResetWrites();
  });

  it('pausa de emergencia: la herramienta solo PROPONE; una persona confirma la pausa y la reanudación', async () => {
    const w = await import('@/lib/ads/writes');
    const pp = await import('@/lib/ads/pause-proposals');
    const { simTouchCampaign, SIM_WRITE_EMAIL } = await import('@/lib/ads/sim');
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
    const writesCount = async () => (await db.select().from(adsWriteLog).where(eq(adsWriteLog.tenantId, tid))).length;
    const before = await writesCount();

    // Con la pausa apagada, nada.
    expect((await pp.proposeEmergencyPauses(tid, { now: t0, fetcher: fail503, probe: probe503 })).proposedPause).toBe(0);
    await w.saveWriteSettings(tid, { pauseEnabled: true }, user);
    // Cortafuegos (la sonda como navegador da 403): no se propone.
    expect((await pp.proposeEmergencyPauses(tid, { now: t0, fetcher: fail503, probe: async () => ({ status: 403, body: null }) })).proposedPause).toBe(0);
    const r = await pp.proposeEmergencyPauses(tid, { now: t0, fetcher: fail503, probe: probe503 });
    expect(r.proposedPause).toBe(1);
    // No se repite mientras está abierta, y la tarea NUNCA escribe en Google Ads.
    expect((await pp.proposeEmergencyPauses(tid, { now: t0, fetcher: fail503, probe: probe503 })).proposedPause).toBe(0);
    expect(await writesCount()).toBe(before);
    expect((await db.select().from(adsEmergencyPauses).where(eq(adsEmergencyPauses.tenantId, tid))).length).toBe(0);
    const [prop] = await db.select().from(adsPauseProposals).where(and(eq(adsPauseProposals.tenantId, tid), eq(adsPauseProposals.kind, 'pausar'), eq(adsPauseProposals.status, 'abierta')));
    expect(prop.campaignNativeId).toBe('2200001');

    // Una persona confirma: se pausa (y vuelve a comprobar que la página sigue caída).
    const ok200 = async () => ({ status: 200, location: null, contentType: 'text/html', xRobots: null, body: 'ok', bytes: 2, ms: 1 });
    const probe200 = async () => ({ status: 200, body: 'ok' });
    await expect(w.planPause(tid, user, prop.id, { now: t0, fetcher: ok200, probe: probe200 })).rejects.toThrow(/vuelve a responder/);
    const paused = await prepareAndConfirm(() => w.planPause(tid, user, prop.id, { now: t0, fetcher: fail503, probe: probe503 }), user, { now: t0, fetcher: fail503, probe: probe503 });
    expect(paused.message).toMatch(/pausada/);
    const [p] = await db.select().from(adsEmergencyPauses).where(and(eq(adsEmergencyPauses.tenantId, tid), eq(adsEmergencyPauses.status, 'activa')));
    expect(p.campaignNativeId).toBe('2200001');
    expect((await db.select().from(adsPauseProposals).where(eq(adsPauseProposals.id, prop.id)))[0].status).toBe('confirmada');

    // La página vuelve: dos comprobaciones buenas seguidas → PROPUESTA de reanudar (no se reanuda sola), aunque las
    // escrituras estén apagadas (apagar no deja campañas paradas sin forma de volver).
    await w.saveWriteSettings(tid, { writesEnabled: false }, user);
    const afterPause = await writesCount();
    for (const [i, h] of [1, 2].entries()) {
      for (const l of urg) await db.update(adsLandingUrls).set({ lastCheckAt: new Date(t0.getTime() + h * 3_600_000), lastCheckOk: true, lastCheckStatus: '200', consecutiveFailures: 0 }).where(eq(adsLandingUrls.id, l.id));
      const rr = await pp.proposeEmergencyPauses(tid, { now: new Date(t0.getTime() + h * 3_600_000 + 60_000), fetcher: ok200, probe: probe200 });
      expect(rr.proposedResume).toBe(i === 1 ? 1 : 0);
    }
    expect(await writesCount()).toBe(afterPause);
    expect((await db.select().from(adsEmergencyPauses).where(eq(adsEmergencyPauses.id, p.id)))[0].status).toBe('activa');
    const [rp] = await db.select().from(adsPauseProposals).where(and(eq(adsPauseProposals.tenantId, tid), eq(adsPauseProposals.kind, 'reanudar'), eq(adsPauseProposals.status, 'abierta')));
    const resumed = await prepareAndConfirm(() => w.planResume(tid, user, { proposalId: rp.id }));
    expect(resumed.message).toMatch(/reanudada/);
    expect((await db.select().from(adsEmergencyPauses).where(eq(adsEmergencyPauses.id, p.id)))[0].status).toBe('reanudada');
    await w.saveWriteSettings(tid, { writesEnabled: true }, user);

    // I4: una pausa activa que dejó el código anterior (sin propuesta) pasa a propuesta de reanudar y se avisa.
    simTouchCampaign('9990000002', '2200002', 'PAUSED', SIM_WRITE_EMAIL);
    const later = new Date(Date.now() + 2 * 60_000);
    await db.insert(adsEmergencyPauses).values({ tenantId: tid, accountId: fonta, campaignNativeId: '2200002', campaignName: 'Antigua', status: 'activa', pausedAt: later });
    const legacy = await pp.proposeEmergencyPauses(tid, { now: new Date(later.getTime() + 60_000), fetcher: ok200, probe: probe200 });
    expect(legacy.legacy).toBe(1);
    const lp = (await db.select().from(adsPauseProposals).where(and(eq(adsPauseProposals.tenantId, tid), eq(adsPauseProposals.campaignNativeId, '2200002'))))[0];
    expect(lp.kind).toBe('reanudar');
    expect(lp.reason).toMatch(/versión anterior/);
    // Descartar no escribe nada.
    const n0 = await writesCount();
    await w.discardPauseProposal(tid, user, lp.id);
    expect(await writesCount()).toBe(n0);
    expect(fetchSpy).not.toHaveBeenCalled();
  }, 240_000);

  it('pausa de emergencia: se pide la dirección sin marcas de Google; la no comprobable no es ni caída ni recuperada', async () => {
    const w = await import('@/lib/ads/writes');
    const pp = await import('@/lib/ads/pause-proposals');
    const fonta = await accountId('9990000002');
    const t0 = new Date();
    const CLEAN = 'https://sim2.example/2200001';
    const IGNORE = `${CLEAN}%7Bignore%7D`;
    const MACRO = 'https://sim2.example/{keyword}';
    const page = (status: number) => vi.fn(async (_u: string) => ({ status, location: null, contentType: 'text/html', xRobots: null, body: 'x', bytes: 1, ms: 1 }));
    const probe = (status: number) => vi.fn(async (_u: string) => ({ status, body: 'x' }));
    const pedidas = (f: { mock: { calls: [string][] } }) => f.mock.calls.map((c) => c[0]).filter((u) => u.includes('sim2.example'));
    const urg = (await db.select().from(adsLandingUrls).where(eq(adsLandingUrls.accountId, fonta))).filter((l) => l.campaignNativeIds.includes('2200001'));
    const guarda = async (patch: Partial<typeof adsLandingUrls.$inferInsert>) => {
      for (const l of urg) await db.update(adsLandingUrls).set(patch).where(eq(adsLandingUrls.id, l.id));
    };
    const writesCount = async () => (await db.select().from(adsWriteLog).where(eq(adsWriteLog.tenantId, tid))).length;
    const n0 = await writesCount();
    await w.saveWriteSettings(tid, { writesEnabled: true, pauseEnabled: true }, user);

    // Consta caída (dato antiguo), pero la dirección no se puede comprobar: ni se pide ni se propone pausar.
    await guarda({ url: MACRO, lastCheckAt: new Date(t0.getTime() - 5 * 60_000), lastCheckOk: false, lastCheckStatus: '404', consecutiveFailures: 2, cost7d: '80' });
    let f = page(404);
    let p = probe(404);
    expect((await pp.proposeEmergencyPauses(tid, { now: t0, fetcher: f, probe: p })).proposedPause).toBe(0);
    expect([...pedidas(f), ...pedidas(p)]).toEqual([]);

    // {ignore}: si la página limpia funciona, no hay propuesta; si falla de verdad, sí, y sin escribir nada.
    await guarda({ url: IGNORE });
    f = page(200);
    expect((await pp.proposeEmergencyPauses(tid, { now: t0, fetcher: f, probe: probe(200) })).proposedPause).toBe(0);
    expect(new Set(pedidas(f))).toEqual(new Set([CLEAN]));
    p = probe(404);
    expect((await pp.proposeEmergencyPauses(tid, { now: t0, fetcher: page(404), probe: p })).proposedPause).toBe(1);
    expect(new Set(pedidas(p))).toEqual(new Set([CLEAN]));
    expect(await writesCount()).toBe(n0);

    // Al preparar la pausa, la misma regla.
    const [prop] = await db.select().from(adsPauseProposals).where(and(eq(adsPauseProposals.tenantId, tid), eq(adsPauseProposals.kind, 'pausar'), eq(adsPauseProposals.status, 'abierta')));
    await db.update(adsPauseProposals).set({ urls: [MACRO] }).where(eq(adsPauseProposals.id, prop.id));
    f = page(404);
    await expect(w.planPause(tid, user, prop.id, { now: t0, fetcher: f, probe: probe(404) })).rejects.toThrow(/no se puede comprobar/);
    expect(f).not.toHaveBeenCalled();
    await db.update(adsPauseProposals).set({ urls: [IGNORE] }).where(eq(adsPauseProposals.id, prop.id));
    await expect(w.planPause(tid, user, prop.id, { now: t0, fetcher: page(200), probe: probe(200) })).rejects.toThrow(/vuelve a responder/);
    f = page(404);
    const o = { now: t0, fetcher: f, probe: probe(404) };
    await prepareAndConfirm(() => w.planPause(tid, user, prop.id, o), user, o);
    expect(new Set(pedidas(f))).toEqual(new Set([CLEAN]));
    const n1 = await writesCount();

    // Reanudar: sin comprobar no cuenta como recuperada, ni aunque ya constaran dos comprobaciones buenas.
    const at = (h: number) => new Date(t0.getTime() + h * 3_600_000);
    const vuelta = (h: number, fetcher = page(200)) => pp.proposeEmergencyPauses(tid, { now: new Date(at(h).getTime() + 60_000), fetcher, probe: probe(200) });
    for (const h of [1, 2]) {
      await guarda({ lastCheckAt: at(h), lastCheckOk: null, lastCheckStatus: 'no comprobable: marca', consecutiveFailures: 0 });
      expect((await vuelta(h)).proposedResume).toBe(0);
    }
    await guarda({ url: MACRO });
    for (const h of [3, 4]) {
      await guarda({ lastCheckAt: at(h), lastCheckOk: true, lastCheckStatus: '200' });
      f = page(200);
      expect((await vuelta(h, f)).proposedResume).toBe(0);
      expect(pedidas(f)).toEqual([]);
    }
    // Con {ignore} sí se puede comprobar: se propone reanudar, y sigue sin escribir nada.
    await guarda({ url: IGNORE });
    f = page(200);
    expect((await vuelta(4, f)).proposedResume).toBe(1);
    expect(new Set(pedidas(f))).toEqual(new Set([CLEAN]));
    expect(await writesCount()).toBe(n1);
    expect(fetchSpy).not.toHaveBeenCalled();
  }, 240_000);
});
