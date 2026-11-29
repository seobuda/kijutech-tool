// Google Ads · tanda 6, lotes 6A y 6C (docs/ads/PLAN-HASTA-CUENTA-REAL.md §3.2; REVISION-FABLE-29NOV.md §3.2-3.4 y G6):
//  - puro: fragmentos de 1 y 2 palabras (G6) y su orden; leads del CRM al día o no (U32); marcas de la lista semanal (U22);
//    negativas que bloquean y enlaces de sitio rotos (G6, controles de auditoría);
//  - con la base de datos (cuenta de prueba propia que se borra al terminar): «Marcar como pegadas a mano» solo anota y
//    cierra el lote (U13), desglose por campaña y fragmentos en la vista; «Guardar marcas» sin cerrar la lista (U22); la
//    auditoría en simulado con los dos controles nuevos (Abogados y Fontanería) y la vigilancia que los añade a una
//    auditoría anterior; y las purgas de R11.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsAdGroupPolicyDaily, adsAlertDeliveries, adsAuditItems, adsLeadClients, adsLeadLists, adsLeadSettings, adsTermBatches, adsTermProposals, clientConnections, clientLeads, clients, tenants } from '@/lib/db/schema';
import { fragmentTable } from '@/lib/ads/term-fragments';
import { sortFragments, type FragmentRow } from '@/lib/ads/fragment-sort';
import { crmFreshness } from '@/lib/ads/lead-freshness';
import { initialMarks, pickedMarks, unmarkedCount } from '@/lib/ads/lead-list-marks';
import { ctlNegativeConflicts, ctlSitelinks, negativeConflicts, negativeHits, sitelinkBroken, sitelinkStep, SITELINK_MIN_GAP_MS, type AuditInput, type DataSlot, type SitelinkCheck } from '@/lib/ads/audit-rules';
import { DEFAULT_THRESHOLDS } from '@/lib/ads/finding-rules';
import { normKw, parseCampaignNegatives, parseNegativeListItems, parseSitelinks } from '@/lib/ads/audit-queries';
import { AUDIT_CONTROLS, CONTROL_INFO } from '@/lib/ads/audit-labels';
import { probeEntries } from '@/lib/ads/compat';
import { kindForQuery, KIND_CLASS } from '@/lib/ads/quota';

const TODAY = '2026-11-25';
const NOW = new Date(`${TODAY}T10:00:00Z`);

describe('6A · fragmentos de los términos (G6)', () => {
  const t = (termNorm: string, cost: number, conversions = 0, clicks = 1) => ({ termNorm, cost, clicks, conversions });
  it('suma por fragmento de 1 y 2 palabras, cada término una vez, y solo lo que se repite', () => {
    const f = fragmentTable([t('fontanero urgente madrid', 10, 1), t('fontanero barato', 5), t('fontanero urgente', 4, 1), t('desatascos', 3)]);
    const by = new Map(f.rows.map((r) => [r.fragment, r]));
    expect(by.get('fontanero')).toMatchObject({ words: 1, cost: 19, terms: 3, conversions: 2 });
    expect(by.get('fontanero urgente')).toMatchObject({ words: 2, cost: 14, terms: 2 });
    expect(by.has('desatascos')).toBe(false); // un solo término: ya está en la lista de términos
    expect(by.has('barato')).toBe(false);
    expect(f.rows[0].fragment).toBe('fontanero'); // por gasto
    expect(f.termCount).toBe(4);
  });
  it('sin palabras vacías en los bordes y marca lo que ya está en una lista', () => {
    const f = fragmentTable([t('curso de ingles gratis', 2), t('curso gratis online', 3)], [{ kind: 'no_ofrece', valueNorm: 'gratis' }]);
    expect(f.rows.some((r) => r.fragment.startsWith('de ') || r.fragment.endsWith(' de'))).toBe(false);
    expect(f.rows.find((r) => r.fragment === 'gratis')?.list).toBe('no_ofrece');
    expect(f.rows.find((r) => r.fragment === 'curso')?.list).toBeNull();
  });
  it('tope de filas con el total a la vista', () => {
    const many = Array.from({ length: 30 }, (_, i) => [t(`palabra${i} comun`, 1), t(`palabra${i} otra`, 1)]).flat();
    const f = fragmentTable(many, [], 10);
    expect(f.shown).toBe(10);
    expect(f.total).toBeGreaterThan(10);
  });
  it('orden: por coste por conversión, sin conversiones al final (no es cero)', () => {
    const r = (fragment: string, cost: number, conversions: number): FragmentRow => ({ fragment, words: 1, cost, clicks: 1, conversions, terms: 2, list: null });
    const rows = [r('a', 100, 0), r('b', 50, 5), r('c', 30, 1)];
    expect(sortFragments(rows, 'cpl', 'asc').map((x) => x.fragment)).toEqual(['b', 'c', 'a']);
    expect(sortFragments(rows, 'cpl', 'desc').map((x) => x.fragment)).toEqual(['c', 'b', 'a']);
    expect(sortFragments(rows, 'cost', 'desc').map((x) => x.fragment)).toEqual(['a', 'b', 'c']);
    expect(sortFragments(rows, 'fragment', 'asc').map((x) => x.fragment)).toEqual(['a', 'b', 'c']);
  });
});

describe('6A · leads del CRM al día (U32) y marcas de la lista (U22)', () => {
  it('cero frente a sin dato: atrasado o con error dice la fecha de los datos y que pueden faltar leads', () => {
    expect(crmFreshness(null, NOW)).toBeNull();
    expect(crmFreshness({ status: 'ok', lastOkAt: null, lastSyncAt: null }, NOW)?.state).toBe('nunca');
    const fresh = crmFreshness({ status: 'ok', lastOkAt: new Date(NOW.getTime() - 3_600_000), lastSyncAt: null }, NOW)!;
    expect(fresh.state).toBe('al_dia');
    const old = crmFreshness({ status: 'ok', lastOkAt: null, lastSyncAt: new Date(NOW.getTime() - 3 * 86_400_000) }, NOW)!;
    expect(old.state).toBe('atrasado');
    expect(old.text).toMatch(/^Datos del .+: pueden faltar leads/);
    const down = crmFreshness({ status: 'error', lastOkAt: new Date(NOW.getTime() - 3_600_000), lastSyncAt: null }, NOW)!;
    expect(down.state).toBe('caido');
    expect(down.text).toMatch(/pueden faltar leads/);
  });
  it('lo guardado manda sobre la propuesta; «quedan N sin marcar»; el motivo por defecto de «no válido»', () => {
    const items = [
      { n: 1, saved: null },
      { n: 2, saved: { stage: 'venta' as const, invalidReason: null } },
      { n: 3, saved: null },
      { n: 4, saved: null }
    ];
    const m = initialMarks(items, { good: [1, 2], outOfZone: [3] });
    expect(m[1]).toEqual({ stage: 'valido', reason: '' });
    expect(m[2]).toEqual({ stage: 'venta', reason: '' });
    expect(m[3]).toEqual({ stage: 'no_valido', reason: 'fuera_zona' });
    expect(m[4]).toEqual({ stage: '', reason: '' });
    expect(unmarkedCount(items, m)).toBe(1);
    expect(pickedMarks({ ...m, 4: { stage: 'no_valido', reason: '' } }).find((x) => x.n === 4)).toEqual({ n: 4, stage: 'no_valido', invalidReason: 'otro' });
    expect(pickedMarks(m)).toHaveLength(3);
  });
});

// --- 6C: controles de auditoría ------------------------------------------------------------------------------------------

function input(over: Partial<AuditInput> = {}): AuditInput {
  return {
    accountId: 'acc',
    name: 'Cuenta',
    currency: 'EUR',
    today: TODAY,
    now: NOW,
    autoTagging: true,
    campaigns: [
      { nativeId: '1', name: 'Búsqueda · Accidentes', status: 'ENABLED', channelType: 'SEARCH' },
      { nativeId: '2', name: 'Búsqueda · Despidos', status: 'ENABLED', channelType: 'SEARCH' }
    ],
    daily: [],
    covered: new Set(),
    actions: [],
    conversions: [],
    landing: [],
    changes: [],
    data: {},
    ficha: null,
    t: { ...DEFAULT_THRESHOLDS },
    ...over
  };
}
const slot = <T,>(rows: T): DataSlot<never> => ({ ok: true, error: null, syncedAt: NOW, from: null, to: null, rows: rows as never });

describe('6C · negativas que bloquean (G6)', () => {
  it('exacta, frase y amplia, como Google (aproximado)', () => {
    expect(negativeHits('laboral', 'PHRASE', 'abogado accidente laboral')).toBe(true);
    expect(negativeHits('accidente abogado', 'PHRASE', 'abogado accidente laboral')).toBe(false);
    expect(negativeHits('accidente abogado', 'BROAD', 'abogado accidente laboral')).toBe(true);
    expect(negativeHits('abogado', 'EXACT', 'abogado accidente')).toBe(false);
    expect(negativeHits('abogado accidente', 'EXACT', 'abogado accidente')).toBe(true);
  });
  it('traduce negativas de campaña y de listas (normalizadas como los términos, la ñ se queda)', () => {
    expect(normKw('  Reforma BAÑO  ')).toBe('reforma baño');
    expect(normKw('Indemnización')).toBe('indemnizacion');
    const neg = parseCampaignNegatives([{ campaign: { id: '1' }, campaignCriterion: { keyword: { text: 'Laboral', matchType: 'PHRASE' } } }, { campaign: { id: '1' }, campaignCriterion: { keyword: { text: '', matchType: 'PHRASE' } } }]);
    expect(neg).toEqual([{ level: 'campana', campaignNativeId: '1', listId: null, listName: null, text: 'laboral', match: 'PHRASE' }]);
    const items = parseNegativeListItems([{ sharedSet: { id: '9' }, sharedCriterion: { keyword: { text: 'gratis', matchType: 'BROAD' } } }], new Map([['9', 'Generales']]));
    expect(items[0]).toMatchObject({ level: 'lista', listId: '9', listName: 'Generales', match: 'BROAD' });
  });
  it('cruza cada campaña con sus negativas y las de sus listas; palabra clave y término que convirtió', () => {
    const data = {
      negatives: [
        { level: 'campana' as const, campaignNativeId: '1', listId: null, listName: null, text: 'laboral', match: 'PHRASE' as const },
        { level: 'lista' as const, campaignNativeId: null, listId: 'L', listName: 'Generales', text: 'gratis', match: 'BROAD' as const }
      ],
      links: [{ campaignNativeId: '2', listId: 'L', listName: 'Generales' }],
      keywords: [
        { campaignNativeId: '1', text: 'abogado accidente laboral', match: 'EXACT' },
        { campaignNativeId: '2', text: 'abogado laboral', match: 'PHRASE' } // «laboral» es negativa de la 1, no de la 2
      ]
    };
    const c = negativeConflicts(data, [{ campaignNativeId: '2', termNorm: 'consulta gratis despido', conversions: 3 }]);
    expect(c.map((x) => [x.campaignNativeId, x.what, x.text])).toEqual([
      ['2', 'termino', 'consulta gratis despido'],
      ['1', 'palabra_clave', 'abogado accidente laboral']
    ]);
    const r = ctlNegativeConflicts(input({ data: { negativas: slot(data) }, convertingTerms: [{ campaignNativeId: '2', termNorm: 'consulta gratis despido', term: 'consulta gratis despido', conversions: 3 }] }));
    expect(r.status).toBe('mal');
    expect(r.lines.join(' ')).toMatch(/trajo 3 conversiones/);
    expect(r.todo.join(' ')).toMatch(/Biblioteca compartida.*«Generales».*«gratis»/);
    expect(r.campaignNativeIds.sort()).toEqual(['1', '2']);
  });
  it('sin conflictos: «bien»; sin términos descargados lo dice; sin datos: «no comprobado»', () => {
    const ok = ctlNegativeConflicts(input({ data: { negativas: slot({ negatives: [], links: [], keywords: [{ campaignNativeId: '1', text: 'x', match: 'EXACT' }] }) }, convertingTerms: null }));
    expect(ok.status).toBe('bien');
    expect(ok.lines.join(' ')).toMatch(/no se pudieron cruzar/);
    expect(ctlNegativeConflicts(input()).status).toBe('no_comprobado');
    expect(ctlNegativeConflicts(input({ data: { negativas: { ok: false, error: 'UNRECOGNIZED_FIELD', syncedAt: NOW, from: null, to: null, rows: null } as never } })).status).toBe('no_comprobado');
  });
});

describe('6C · enlaces de sitio rotos (G6)', () => {
  const at = (ms: number) => new Date(NOW.getTime() + ms);
  it('404/410 a la primera; 5xx y red, dos fallos seguidos con 10 minutos; 403 no comprobable', () => {
    const a = sitelinkStep(undefined, 'u', { status: 404 }, NOW);
    expect(sitelinkBroken(a)).toBe(true);
    const b1 = sitelinkStep(undefined, 'u', { status: 503 }, NOW);
    expect(sitelinkBroken(b1)).toBe(false);
    const soon = sitelinkStep(b1, 'u', { status: 503 }, at(60_000));
    expect(soon.failures).toBe(1); // a menos de 10 minutos no suma
    const b2 = sitelinkStep(b1, 'u', { status: 0, error: 'timeout' }, at(SITELINK_MIN_GAP_MS));
    expect(b2.failures).toBe(2);
    expect(sitelinkBroken(b2)).toBe(true);
    const ok = sitelinkStep(b2, 'u', { status: 200 }, at(2 * SITELINK_MIN_GAP_MS));
    expect(ok).toMatchObject({ verdict: 'ok', failures: 0 });
    expect(sitelinkStep(undefined, 'u', { status: 403 }, NOW).verdict).toBe('no_comprobable');
  });
  it('traduce enlaces de cuenta y de campaña (solo http/https, la primera URL)', () => {
    const rows = parseSitelinks([{ campaign: { id: '1' }, asset: { id: '5', sitelinkAsset: { linkText: 'Ofertas' }, finalUrls: ['https://x.example/o', 'https://x.example/b'] } }], [{ asset: { id: '6', sitelinkAsset: { linkText: 'Cita' }, finalUrls: ['ftp://x'] } }]);
    expect(rows).toEqual([{ level: 'campana', campaignNativeId: '1', assetId: '5', text: 'Ofertas', url: 'https://x.example/o' }]);
  });
  it('control: rota → «a corregir» con el texto y la campaña; nada comprobable → «no comprobado»; sin enlaces → «bien»', () => {
    const links = [
      { level: 'campana' as const, campaignNativeId: '1', assetId: '5', text: 'Ofertas', url: 'https://x.example/o' },
      { level: 'cuenta' as const, campaignNativeId: null, assetId: '6', text: 'Cita', url: 'https://x.example/c' }
    ];
    const chk = (url: string, status: number): SitelinkCheck => sitelinkStep(undefined, url, { status }, NOW);
    const bad = ctlSitelinks(input({ data: { enlaces_sitio: slot({ links, checks: [chk('https://x.example/o', 404), chk('https://x.example/c', 200)], capped: 0 }) } }));
    expect(bad.status).toBe('mal');
    expect(bad.lines[0]).toMatch(/«Ofertas» → https:\/\/x.example\/o \(404\)/);
    expect(bad.campaignNativeIds).toEqual(['1']);
    const blind = ctlSitelinks(input({ data: { enlaces_sitio: slot({ links, checks: [chk('https://x.example/o', 403)], capped: 0 }) } }));
    expect(blind.status).toBe('no_comprobado');
    expect(ctlSitelinks(input({ data: { enlaces_sitio: slot({ links: [], checks: [], capped: 0 }) } })).status).toBe('bien');
    const once = ctlSitelinks(input({ data: { enlaces_sitio: slot({ links, checks: [chk('https://x.example/o', 503), chk('https://x.example/c', 200)], capped: 0 }) } }));
    expect(once.status).toBe('no_comprobado');
    expect(once.reason).toMatch(/1 de 2 páginas responden bien/);
    expect(once.lines.join(' ')).toMatch(/falló una vez/);
  });
  it('los dos controles existen, con su bloque, y sus consultas van a la sonda con la clase de cupo «diaria»', () => {
    expect(AUDIT_CONTROLS).toContain('negativas_bloquean');
    expect(AUDIT_CONTROLS).toContain('enlaces_sitio');
    expect(CONTROL_INFO.negativas_bloquean.risk).toBe('R1');
    const ids = probeEntries('9990000001', NOW).map((e) => e.id);
    for (const k of ['audit_negatives_campaign', 'audit_negative_list_links', 'audit_negative_list_items', 'audit_sitelinks_campaign', 'audit_sitelinks_customer']) {
      expect(ids).toContain(k);
      expect(KIND_CLASS[kindForQuery(k)]).toBe('diaria');
    }
  });
});

describe('6C · comprobación de páginas de los enlaces de sitio (lo de la vez anterior se arrastra)', () => {
  it('primero lo nunca visto y lo que falló; tope por pasada; lo que no toca conserva su estado', async () => {
    const { checkSitelinks, SITELINK_PER_PASS } = await import('@/lib/ads/audit');
    const links = Array.from({ length: SITELINK_PER_PASS + 3 }, (_, i) => ({ level: 'cuenta' as const, campaignNativeId: null, assetId: String(i), text: `E${i}`, url: `https://x.example/${i}` }));
    const asked: string[] = [];
    const r1 = await checkSitelinks(links, [], async (u) => {
      asked.push(u);
      return { status: u.endsWith('/1') ? 404 : 200 };
    }, NOW);
    expect(asked).toHaveLength(SITELINK_PER_PASS);
    expect(r1.capped).toBe(3);
    expect(probeEntries('9990000001', NOW).find((e) => e.id === 'audit_negative_list_items')?.query.gaql).toMatch(/shared_set\.id IN \(1\)/);
    const later = new Date(NOW.getTime() + 86_400_000);
    asked.length = 0;
    const r2 = await checkSitelinks(links, r1.checks, async (u) => {
      asked.push(u);
      return { status: 200 };
    }, later);
    // Los 3 que no se vieron van primero; luego el que falló.
    expect(asked.slice(0, 4).sort()).toEqual(['https://x.example/1', 'https://x.example/15', 'https://x.example/16', 'https://x.example/17'].sort());
    expect(r2.checks).toHaveLength(SITELINK_PER_PASS + 3);
  });
});

// --- Con la base de datos ----------------------------------------------------------------------------------------------

describe('6A y 6C con la base de datos (modo simulado)', () => {
  const SLUG = 'prueba-ads-t6-terminos-leads';
  let tid = '';
  let userId = 0;
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads tanda 6', slug: SLUG }).returning();
    tid = t.id;
    const [u] = [...(await db.execute<{ id: number }>(sql`SELECT id FROM users ORDER BY id LIMIT 1`))];
    userId = Number(u?.id ?? 0);
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync } = await import('@/lib/ads/sync');
    await saveCredentials(tid, 'SIM', 'prueba');
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 4, agencyEmailDomains: ['kijutech.com'] }, 'prueba');
    expect((await runFullSync(tid)).errors).toEqual([]);
  }, 300_000);
  afterAll(cleanup);
  const accountId = async (customerId: string) => (await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tid), eq(adsAccounts.customerId, customerId))))[0].id;

  it('U13: desglose por campaña, fragmentos y «Marcar como pegadas a mano» (solo anota y cierra el lote)', async () => {
    const { syncTerms, decideProposals, markPastedByHand } = await import('@/lib/ads/terms');
    const { termBatchView } = await import('@/lib/ads/term-views');
    const acc = await accountId('9990000002');
    const r = await syncTerms(tid, acc, { forceBatch: true });
    expect('rows' in r ? r.rows : r).toBeGreaterThan(0);
    const [batch] = await db.select().from(adsTermBatches).where(and(eq(adsTermBatches.tenantId, tid), eq(adsTermBatches.accountId, acc), eq(adsTermBatches.status, 'abierto')));
    expect(batch).toBeTruthy();
    const pending = (await db.select().from(adsTermProposals).where(and(eq(adsTermProposals.batchId, batch.id), eq(adsTermProposals.decision, 'pendiente')))).filter((p) => !p.appliedAt && p.kind === 'negativa');
    expect(pending.length).toBeGreaterThan(0);
    await decideProposals(tid, { id: userId }, pending.map((p) => p.id), 'aprobada', null);
    const view = (await termBatchView(tid, acc))!;
    expect(view.fragments?.rows.length).toBeGreaterThan(0);
    expect(view.fragments?.from).toBe(batch.periodFrom);
    const oneClick = pending.filter((p) => p.risk !== 'R2' && p.risk !== 'R3').length;
    expect(view.applyBreakdown.reduce((s, b) => s + b.count, 0)).toBe(oneClick);
    // Revisar negativas («mantener») no cuentan; todo lo aprobado sin aplicar, sí.
    const m = await markPastedByHand(tid, { id: userId, label: 'Prueba' }, batch.id);
    expect(m.ids).toHaveLength(pending.length);
    expect(m.message).toMatch(/no se ha escrito nada en Google Ads/);
    const after = await db.select().from(adsTermProposals).where(eq(adsTermProposals.batchId, batch.id));
    const marked = after.filter((p) => m.ids.includes(p.id));
    expect(marked.every((p) => p.appliedAt && p.appliedByEmail === 'a mano, sin verificar (Prueba)' && p.appliedEvent === `a_mano:${userId}`)).toBe(true);
    const [b2] = await db.select().from(adsTermBatches).where(eq(adsTermBatches.id, batch.id));
    const stillPending = after.filter((p) => !p.appliedAt && p.decision === 'pendiente').length;
    expect(b2.status).toBe(stillPending ? 'abierto' : 'cerrado');
    // Repetir no hace nada (ya no queda nada aprobado sin aplicar) y lo dice.
    if (b2.status === 'abierto') await expect(markPastedByHand(tid, { id: userId, label: 'Prueba' }, batch.id)).rejects.toThrow(/No hay nada aprobado/);
  }, 300_000);

  it('6C: auditoría en simulado: negativa que bloquea (Abogados), enlace roto (Fontanería), el resto bien; y la vigilancia añade los controles a una auditoría anterior', async () => {
    const { runAudit } = await import('@/lib/ads/audit');
    const abog = await accountId('9990000003');
    const fonta = await accountId('9990000002');
    const clin = await accountId('9990000001');
    for (const a of [abog, fonta, clin]) expect('mode' in (await runAudit(tid, a))).toBe(true);
    const item = async (acc: string, control: string) => (await db.select().from(adsAuditItems).where(and(eq(adsAuditItems.tenantId, tid), eq(adsAuditItems.accountId, acc), eq(adsAuditItems.control, control))))[0];
    expect((await item(abog, 'negativas_bloquean'))?.status).toBe('mal');
    expect(JSON.stringify((await item(abog, 'negativas_bloquean'))?.evidence)).toMatch(/abogado accidente laboral/);
    expect((await item(fonta, 'negativas_bloquean'))?.status).toBe('bien');
    expect((await item(fonta, 'enlaces_sitio'))?.status).toBe('mal');
    expect(JSON.stringify((await item(fonta, 'enlaces_sitio'))?.evidence)).toMatch(/ofertas-verano/);
    expect((await item(clin, 'enlaces_sitio'))?.status).toBe('bien');
    expect((await item(abog, 'enlaces_sitio'))?.status).toBe('bien');
    // Una auditoría hecha antes de existir los controles: la vigilancia los añade con su primer resultado.
    await db.delete(adsAuditItems).where(and(eq(adsAuditItems.tenantId, tid), eq(adsAuditItems.accountId, abog), eq(adsAuditItems.control, 'negativas_bloquean')));
    const v = await runAudit(tid, abog);
    expect('mode' in v && v.mode).toBe('vigilancia');
    const again = await item(abog, 'negativas_bloquean');
    expect(again?.status).toBe('mal');
    expect(again?.initialStatus).toBe('mal');
  }, 300_000);

  it('U22: «Guardar marcas» no cierra la lista; las marcas guardadas vuelven en la vista; «Cerrar» la cierra', async () => {
    const { confirmListMarks, createListFor, markListSentElsewhere } = await import('@/lib/ads/lead-store');
    const { clientLeadsView } = await import('@/lib/ads/lead-views');
    const [c] = await db.insert(clients).values({ tenantId: tid, name: 'Cliente leads tanda 6' }).returning();
    await db.insert(adsLeadSettings).values({ tenantId: tid, legalDone: true });
    await db.insert(adsLeadClients).values({ tenantId: tid, clientId: c.id, authorized: true, sensitive: false, weeklyList: true });
    const week = '2026-11-16';
    for (let i = 0; i < 3; i++) await db.insert(clientLeads).values({ tenantId: tid, clientId: c.id, provider: 'gohighlevel', externalId: `t6-${i}`, submittedAt: new Date(`2026-11-1${7 + i}T10:00:00Z`), channel: 'pago', hasGclid: false });
    expect(await createListFor(tid, c.id, week)).toBe(true);
    const [list] = await db.select().from(adsLeadLists).where(eq(adsLeadLists.clientId, c.id));
    await markListSentElsewhere(tid, list.id, 'prueba');
    const r1 = await confirmListMarks(tid, list.id, [{ n: 1, stage: 'valido' }, { n: 2, stage: 'no_valido', invalidReason: 'spam' }], 'prueba', { close: false });
    expect(r1).toEqual({ marked: 2, closed: false, reverted: 0, kept: 0 });
    expect((await db.select().from(adsLeadLists).where(eq(adsLeadLists.id, list.id)))[0].status).toBe('enviada');
    const view = (await clientLeadsView(tid, c.id, true, new Date('2026-11-25T10:00:00Z')))!;
    const items = view.lists.find((l) => l.id === list.id)!.items;
    expect(items.find((i) => i.n === 1)?.saved).toEqual({ stage: 'valido', invalidReason: null, fromList: true });
    expect(items.find((i) => i.n === 2)?.saved).toEqual({ stage: 'no_valido', invalidReason: 'spam', fromList: true });
    expect(items.find((i) => i.n === 3)?.saved).toBeNull();
    expect(view.crm).toBeNull(); // sin GoHighLevel conectado
    expect(view.simulated).toBe(true);
    const r2 = await confirmListMarks(tid, list.id, [{ n: 3, stage: 'venta' }], 'prueba', { close: true });
    expect(r2.closed).toBe(true);
    expect((await db.select().from(adsLeadLists).where(eq(adsLeadLists.id, list.id)))[0].status).toBe('cerrada');
    await expect(confirmListMarks(tid, list.id, [], 'prueba', { close: false })).rejects.toThrow(/cerrada/);
  });

  it('U32: la pantalla de leads dice si el CRM está al día (descarga de hace 3 días = «pueden faltar leads»)', async () => {
    const { leadsOverview } = await import('@/lib/ads/lead-views');
    const [c] = await db.insert(clients).values({ tenantId: tid, name: 'Cliente CRM atrasado' }).returning();
    const now = new Date();
    await db.insert(clientConnections).values({ tenantId: tid, clientId: c.id, kind: 'gohighlevel', secretEncrypted: 'x', secretIv: 'x', status: 'ok', lastOkAt: new Date(now.getTime() - 3 * 86_400_000), lastSyncAt: new Date(now.getTime() - 3 * 86_400_000) });
    const ov = await leadsOverview(tid, now);
    const row = ov.clients.find((x) => x.clientId === c.id)!;
    expect(row.crm?.state).toBe('atrasado');
    expect(row.crm?.text).toMatch(/pueden faltar leads/);
  });

  it('R11: purga políticas de más de 180 días y entregas de más de 400 (nunca una pendiente)', async () => {
    const { purgePolicyDays, POLICY_KEEP_DAYS } = await import('@/lib/ads/store');
    const { purgeDeliveries, DELIVERY_KEEP_DAYS } = await import('@/lib/ads/avisos-store');
    expect(POLICY_KEEP_DAYS).toBe(180);
    expect(DELIVERY_KEEP_DAYS).toBe(400);
    const acc = await accountId('9990000001');
    const base = { tenantId: tid, accountId: acc, adGroupNativeId: 't6', entityKind: 'ad_group' };
    await db.insert(adsAdGroupPolicyDaily).values([{ ...base, day: '2025-01-01' }, { ...base, adGroupNativeId: 't6b', day: '2026-11-20' }]).onConflictDoNothing();
    expect(await purgePolicyDays(tid, '2026-06-01')).toBeGreaterThanOrEqual(1);
    const left = await db.select().from(adsAdGroupPolicyDaily).where(and(eq(adsAdGroupPolicyDaily.tenantId, tid), sql`${adsAdGroupPolicyDaily.adGroupNativeId} IN ('t6', 't6b')`));
    expect(left.map((r) => r.adGroupNativeId)).toEqual(['t6b']);
    const old = new Date(Date.now() - 500 * 86_400_000);
    const d = (key: string, status: string) => ({ tenantId: tid, target: 'dueno', channel: 'telegram', sort: 'interrupcion', key, day: '2025-01-01', status, createdAt: old });
    await db.insert(adsAlertDeliveries).values([d('t6:1', 'enviado'), d('t6:2', 'pendiente')]);
    expect(await purgeDeliveries(tid, new Date(Date.now() - DELIVERY_KEEP_DAYS * 86_400_000))).toBe(1);
    const rest = await db.select().from(adsAlertDeliveries).where(eq(adsAlertDeliveries.tenantId, tid));
    expect(rest.map((r) => r.key)).toEqual(['t6:2']);
  });
});
