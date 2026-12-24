// Módulo Google Ads, paso leads (29 nov 2026; docs/ads/DISENO-TECNICO-ADS.md «Paso leads» con la auditoría Opus):
//  - Interruptores (leadGate) y sector sensible; extracción del identificador en el núcleo (leadClickData).
//  - Script de captura ejecutado con un navegador de mentira: sin consentimiento no guarda nada; solo formularios elegidos.
//  - Lista semanal (borrador y propuesta de marcas de la respuesta), calidad del lead, fuga, MED-15.
//  - Subida: validación fila a fila, acción válida, cuerpo sin correo ni teléfono, transactionId, conciliación.
//  - Saneamiento: doble conteo, señal débil, plan por tandas.
//  - Con la base de datos real (cuenta de prueba que se borra): el sumidero descarta sin los dos interruptores y no guarda
//    identificadores sin consentimiento.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsLeadClients, adsLeadLinks, adsLeadSettings, adsLeadUploads, clientLeads, clients, tenants } from '@/lib/db/schema';
import { leadClickData } from '@/lib/core/leads-rules';
import {
  actionUploadProblem,
  betaCdf,
  buildPlan,
  clickLeak,
  landingCarryVerdict,
  leadGate,
  measurementIssues,
  parseListReply,
  qualityByCampaign,
  reconcile,
  resolveCampaign,
  suggestSensitive,
  totalLeadsArbiter,
  validateUpload,
  weeklyListDraft,
  type LeadClientSwitches,
  type UploadCandidate
} from '@/lib/ads/lead-rules';
import { ingestBody, ingestEvents, transactionIdFor } from '@/lib/ads/datamanager';
import { LEAD_CAPTURE_SCRIPT } from '@/lib/ads/lead-capture-script';
import { simLeadDataset } from '@/lib/ads/lead-sim';
import { computeQuality } from '@/lib/ads/lead-views';
import { adsLeadSink, suppressLink } from '@/lib/ads/lead-store';

const ON: LeadClientSwitches = { authorized: true, sensitive: false, sensitiveCaptureAllowed: false, weeklyList: true, uploadEnabled: true, nativeOffConfirmed: true };
const READY = { accountLinked: true, actionReady: true, credentialReady: true };

describe('interruptores', () => {
  it('sin consulta legal o sin autorización, nada', () => {
    const g = leadGate({ done: false }, ON, READY);
    expect([g.capture, g.weeklyList, g.quality, g.upload]).toEqual([false, false, false, false]);
    expect(leadGate({ done: true }, { ...ON, authorized: false }, READY).quality).toBe(false);
  });
  it('sector sin revisar o sensible: no guarda el enlace ni sube; la lista sí', () => {
    for (const sensitive of [null, true]) {
      const g = leadGate({ done: true }, { ...ON, sensitive }, READY);
      expect(g.capture).toBe(false);
      expect(g.upload).toBe(false);
      expect(g.weeklyList).toBe(true);
    }
    // Permiso aparte tras la asesoría: guarda el enlace, pero sigue sin subir.
    const g = leadGate({ done: true }, { ...ON, sensitive: true, sensitiveCaptureAllowed: true }, READY);
    expect(g.capture).toBe(true);
    expect(g.upload).toBe(false);
  });
  it('la subida exige credencial, cuenta, acción y GoHighLevel sin subir', () => {
    expect(leadGate({ done: true }, ON, READY).upload).toBe(true);
    expect(leadGate({ done: true }, ON, { ...READY, credentialReady: false }).upload).toBe(false);
    expect(leadGate({ done: true }, { ...ON, nativeOffConfirmed: false }, READY).reasons.upload).toMatch(/GoHighLevel/);
  });
  it('sugiere «sensible» por el tipo de negocio o el sector', () => {
    expect(suggestSensitive('Dentist', null).suggested).toBe(true);
    expect(suggestSensitive(null, 'Clínica de fertilidad').suggested).toBe(true);
    expect(suggestSensitive('Plumber', 'Fontanería').suggested).toBe(false);
  });
});

describe('núcleo: identificador de clic de un envío de GoHighLevel', () => {
  it('lee url_params, la URL y los campos ocultos; nunca el contacto', () => {
    const raw = { id: 'x', createdAt: '2026-11-20T10:00:00Z', contactId: 'contacto-zzz', others: { gclid: 'Cj0KCQ_abc123', kj_consent: 'granted', kj_cp: 'denied', kj_ct: String(Date.parse('2026-11-19T10:00:00Z')), eventData: { url_params: { utm_source: 'google', kj_cid: '7700001' }, page: { url: 'https://web.es/x?wbraid=WB_123456' } } } };
    const c = leadClickData(raw);
    expect(c.gclid).toBe('Cj0KCQ_abc123');
    expect(c.wbraid).toBe('WB_123456');
    expect(c.consent).toBe('granted');
    expect(c.personalization).toBe('denied');
    expect(c.clickAt?.toISOString()).toBe('2026-11-19T10:00:00.000Z');
    expect(c.utm).toEqual({ utm_source: 'google', kj_cid: '7700001' });
    expect(JSON.stringify(c)).not.toContain('contacto-zzz');
  });
  it('descarta identificadores con caracteres raros y horas de clic imposibles', () => {
    const c = leadClickData({ createdAt: '2026-11-20T10:00:00Z', others: { gclid: '<script>', kj_ct: String(Date.parse('2026-01-01T00:00:00Z')) } });
    expect(c.gclid).toBeNull();
    expect(c.clickAt).toBeNull();
    expect(c.consent).toBe('unknown');
  });
});

/** Ejecuta el script con un navegador mínimo de mentira. */
function runScript(url: string, opts: { dataLayer?: unknown[]; stored?: string; forms?: number } = {}) {
  const store = new Map<string, string>(opts.stored ? [['kj_click', opts.stored]] : []);
  type El = { name: string; type: string; value: string; attrs: Record<string, string>; children: El[]; listeners: Record<string, () => void> };
  const mk = (): El => ({ name: '', type: '', value: '', attrs: {}, children: [], listeners: {} });
  const forms: El[] = Array.from({ length: opts.forms ?? 1 }, () => ({ ...mk(), attrs: { 'data-kj-click': '' } as Record<string, string> }));
  const other = mk();
  const doc = {
    readyState: 'complete',
    documentElement: {},
    createElement: () => mk(),
    getElementsByTagName: () => [],
    querySelectorAll: (sel: string) => (sel === 'form[data-kj-click]' ? forms : []),
    addEventListener: () => undefined
  };
  for (const f of [...forms, other]) {
    Object.assign(f, {
      querySelector: (q: string) => f.children.find((c) => q.includes(`"${c.name}"`)) ?? null,
      appendChild: (c: El) => f.children.push(c),
      getAttribute: (k: string) => f.attrs[k] ?? null,
      setAttribute: (k: string, v: string) => (f.attrs[k] = v),
      addEventListener: (ev: string, fn: () => void) => (f.listeners[ev] = fn)
    });
  }
  const win: Record<string, unknown> = {
    location: { search: new URL(url).search },
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    dataLayer: opts.dataLayer ?? []
  };
  const code = LEAD_CAPTURE_SCRIPT.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '');
  new Function('window', 'document', 'URLSearchParams', code)(win, doc, URLSearchParams);
  const field = (f: El, n: string) => f.children.find((c) => c.name === n)?.value ?? null;
  return { win, store, forms, other, field };
}

describe('script de captura', () => {
  it('sin consentimiento: pone el gclid en el formulario elegido pero NO guarda nada', () => {
    const r = runScript('https://web.es/?gclid=Cj0KCQ_abc123&utm_source=google');
    expect(r.field(r.forms[0], 'gclid')).toBe('Cj0KCQ_abc123');
    expect(r.field(r.forms[0], 'kj_consent')).toBe('unknown');
    expect(r.store.size).toBe(0);
    expect(r.other.children).toHaveLength(0);
  });
  it('un «default granted» no cuenta; un «update» granted sí guarda', () => {
    const def = runScript('https://web.es/?gclid=Cj0KCQ_abc123', { dataLayer: [['consent', 'default', { ad_storage: 'granted', ad_user_data: 'granted' }]] });
    expect(def.store.size).toBe(0);
    const up = runScript('https://web.es/?gclid=Cj0KCQ_abc123', { dataLayer: [['consent', 'update', { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'denied' }]] });
    expect(up.store.has('kj_click')).toBe(true);
    expect(up.field(up.forms[0], 'kj_consent')).toBe('granted');
    expect(up.field(up.forms[0], 'kj_cp')).toBe('denied');
  });
  it('si el visitante retira el consentimiento, borra lo guardado', () => {
    const r = runScript('https://web.es/', { stored: JSON.stringify({ t: Date.now(), v: { gclid: 'Cj0KCQ_old123' } }), dataLayer: [['consent', 'update', { ad_storage: 'granted', ad_user_data: 'granted' }]] });
    expect(r.field(r.forms[0], 'gclid')).toBe('Cj0KCQ_old123');
    (r.win.KijuClick as { consent: (a: boolean, b: boolean) => void }).consent(false, false);
    expect(r.store.size).toBe(0);
  });
});

describe('lista semanal', () => {
  it('el borrador no lleva nombres y numera los contactos', () => {
    const d = weeklyListDraft('Reformas Pepe', '17 de noviembre', [{ n: 1, at: new Date('2026-11-17T09:30:00Z'), formName: 'Presupuesto', page: 'https://web.es/banos', channel: 'pago' }]);
    expect(d.body).toMatch(/^1\. /m);
    expect(d.subject).toContain('Reformas Pepe');
  });
  it('propone marcas a partir de la respuesta, sin el texto citado', () => {
    const s = parseListReply('Buenos: 1, 3 y 5. El 2 era spam; el 4 ya es cliente.\nEl 6 es de fuera de zona\n\nEl lun, Kijutech escribió:\n> 1. lunes...', 7);
    expect(s.good).toEqual([1, 3, 5]);
    expect(s.bad).toEqual([2]);
    expect(s.sale).toEqual([4]);
    expect(s.outOfZone).toEqual([6]);
  });
  it('un número con dos sentidos va a ambiguos', () => {
    expect(parseListReply('buenos 1 y 2. el 2 no vale', 3).ambiguous).toEqual([2]);
  });
});

describe('calidad del lead', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  const d = simLeadDataset(now);
  it('marca la campaña barata que no cierra y PMax como automático', () => {
    const q = qualityByCampaign(d.leads, d.campaigns, { salesReported: true });
    expect(q.enough).toBe(true);
    const banos = q.rows.find((r) => r.nativeId === '7700002');
    expect(banos?.cheapNotClosing).toBe(true);
    expect(q.rows.find((r) => r.nativeId === '7700001')?.cheapNotClosing).toBe(false);
    expect(q.rows.find((r) => r.nativeId === '7700004')?.group).toBe('automatico');
  });
  it('sin marcar el 60 % de los leads no hay tasas', () => {
    const few = d.leads.map((l, i) => (i % 3 ? { ...l, stage: 'nuevo' as const } : l));
    const q = qualityByCampaign(few, d.campaigns, { salesReported: true });
    expect(q.enough).toBe(false);
    expect(q.rows.every((r) => r.qualRate === null)).toBe(true);
  });
  it('panel completo con la demostración (spam de madrugada y canibalización)', () => {
    const q = computeQuality(d.leads, d.campaigns, d.months, now, null);
    expect(q.spam.rows.find((r) => r.band === 'madrugada')?.signal).toBe(true);
    expect(q.arbiter.cannibalization).toBe(true);
    expect(q.combinedCost).toBeNull();
  });
  it('árbitro: con menos de 6 meses no concluye', () => {
    expect(totalLeadsArbiter([{ month: '2026-10', totalLeads: 10, googleConversions: 10 }]).enough).toBe(false);
  });
  it('beta: probabilidades con sentido', () => {
    expect(betaCdf(0.5, 1, 1)).toBeCloseTo(0.5, 2);
    expect(betaCdf(0.2, 2, 8)).toBeGreaterThan(0.5);
  });
  it('fuga del identificador y campaña por kj_cid', () => {
    expect(clickLeak(10, 7).signal).toBe(true);
    expect(clickLeak(3, 0).signal).toBe(false);
    expect(resolveCampaign({ kj_cid: '7700001' }, d.campaigns.map((c) => ({ nativeId: c.nativeId, name: c.name })))?.by).toBe('id');
    expect(resolveCampaign({ utm_campaign: 'búsqueda · marca' }, d.campaigns.map((c) => ({ nativeId: c.nativeId, name: c.name })))?.nativeId).toBe('7700003');
  });
  it('MED-15: el identificador se pierde en una redirección', () => {
    expect(landingCarryVerdict({ finalUrl: 'https://web.es/gracias', status: 200, error: null, html: '<html></html>', hops: 1 }, ['KijuClick'], 'KJTEST1').carries).toBe(false);
    expect(landingCarryVerdict({ finalUrl: 'https://web.es/?gclid=KJTEST1', status: 200, error: null, html: 'KijuClick', hops: 0 }, ['KijuClick'], 'KJTEST1')).toMatchObject({ carries: true, script: 'visible' });
  });
});

describe('subida a Google', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  const base: UploadCandidate = { linkId: 'l1', stage: 'cualificado', stageAt: new Date('2026-11-25T10:00:00Z'), submittedAt: new Date('2026-11-20T10:00:00Z'), clickAt: new Date('2026-11-20T09:50:00Z'), gclid: 'Cj0KCQ_abc123', gbraid: null, wbraid: null, consent: 'granted', isTest: false, suppressed: false, value: null, currency: null, invalidReason: null };
  const opts = { defaultValue: 1, currency: 'EUR', clickWindowDays: 30 };
  it('valida fila a fila', () => {
    expect(validateUpload(base, 'cualificado', now, opts).ok).toBe(true);
    expect(validateUpload({ ...base, consent: 'unknown' }, 'cualificado', now, opts)).toMatchObject({ ok: false, status: 'sin_consentimiento' });
    expect(validateUpload({ ...base, stage: 'no_valido' }, 'cualificado', now, opts)).toMatchObject({ ok: false, status: 'filtrada_spam' });
    expect(validateUpload({ ...base, stageAt: new Date('2026-11-29T06:00:00Z') }, 'cualificado', now, opts)).toMatchObject({ ok: false, status: 'esperando' });
    expect(validateUpload({ ...base, gclid: 'KJTEST-ABC1234567' }, 'cualificado', now, opts)).toMatchObject({ ok: false, status: 'filtrada_spam' });
    expect(validateUpload(base, 'venta', now, opts)).toMatchObject({ ok: false, status: 'rechazada_validacion' });
  });
  it('la ventana cuenta desde el clic, no desde el lead', () => {
    const late = { ...base, clickAt: new Date('2026-10-20T10:00:00Z'), submittedAt: new Date('2026-11-10T10:00:00Z') };
    expect(validateUpload(late, 'cualificado', now, opts)).toMatchObject({ ok: false, status: 'rechazada_validacion' });
  });
  it('la acción debe ser de subida, de esa cuenta y secundaria', () => {
    const a = { resourceName: 'r', nativeId: '123', name: 'Lead cualificado', type: 'UPLOAD_CLICKS', status: 'ENABLED', primaryForGoal: false, ownerCustomerId: '1111111111' };
    expect(actionUploadProblem(a, '1111111111', false)).toBeNull();
    expect(actionUploadProblem({ ...a, ownerCustomerId: '9990000000' }, '1111111111', false)).toMatch(/otra cuenta/);
    expect(actionUploadProblem({ ...a, type: 'WEBPAGE' }, '1111111111', false)).toMatch(/tipo/);
    expect(actionUploadProblem({ ...a, primaryForGoal: true }, '1111111111', false)).toMatch(/principal/);
  });
  it('el cuerpo no lleva correo ni teléfono; la cuenta que opera es la misma que inicia sesión', () => {
    const b = ingestBody({ customerId: '1111111111', conversionActionId: '123', validateOnly: true, events: [{ transactionId: transactionIdFor('l1', 'cualificado'), gclid: 'Cj0KCQ_abc123', gbraid: null, wbraid: null, eventAt: now, value: 1, currency: 'EUR', adUserData: 'granted', adPersonalization: 'unknown' }] });
    const s = JSON.stringify(b);
    expect(s).not.toMatch(/email|phone/i);
    const dest = (b.destinations as { operatingAccount: unknown; loginAccount: unknown }[])[0];
    expect(dest.operatingAccount).toEqual(dest.loginAccount);
    expect(transactionIdFor('l1', 'cualificado')).toBe(transactionIdFor('l1', 'cualificado'));
    expect(transactionIdFor('l1', 'venta')).not.toBe(transactionIdFor('l1', 'cualificado'));
  });
  it('en simulado no sale a internet', async () => {
    const r = await ingestEvents({ mode: 'sim', key: null }, { customerId: '1111111111', conversionActionId: '123', validateOnly: false, events: [{ transactionId: 'kj-1', gclid: 'Cj0KCQ_abc123', gbraid: null, wbraid: null, eventAt: now, value: 1, currency: 'EUR', adUserData: 'granted', adPersonalization: 'unknown' }] });
    expect(r).toMatchObject({ ok: true, simulated: true });
  });
  it('conciliación: baja, alta y pocas', () => {
    expect(reconcile(20, 10).alert).toBe('baja');
    expect(reconcile(20, 30).alert).toBe('alta');
    expect(reconcile(5, 1).alert).toBeNull();
  });
});

describe('saneamiento de la medición', () => {
  const series = (k: number) => Array.from({ length: 28 }, (_, i) => ((i * 7) % 5) + k);
  it('detecta doble conteo y la señal débil, con sus recetas', () => {
    const issues = measurementIssues(
      [
        { resourceName: 'a', name: 'Formulario', category: 'SUBMIT_LEAD_FORM', type: 'WEBPAGE', primary: true, daily: series(1) },
        { resourceName: 'b', name: 'Gracias (GA4)', category: 'SUBMIT_LEAD_FORM', type: 'GOOGLE_ANALYTICS_4_CUSTOM', primary: true, daily: series(1) }
      ],
      []
    );
    expect(issues[0]).toMatchObject({ kind: 'doble_conteo', recipe: 'degradar' });
    const pedidos = Array.from({ length: 28 }, (_, i) => 1 + (i % 3));
    const dobles = ['a', 'b'].map((id) => ({ resourceName: id, name: id, category: 'PURCHASE', type: 'WEBPAGE', primary: true, daily: pedidos }));
    const enTienda = measurementIssues(dobles, [], true)[0];
    expect(enTienda.title).toContain('la misma venta');
    expect(enTienda.oneAction).toContain('identificador de transacción');
    expect(measurementIssues(dobles, [])[0].title).toContain('el mismo lead');
    const weak = measurementIssues([{ resourceName: 'w', name: 'Clic en WhatsApp', category: 'CONTACT', type: 'WEBPAGE', primary: true, daily: series(0) }], []);
    expect(weak[0]).toMatchObject({ kind: 'senal_debil', recipe: 'sustituir' });
  });
  it('plan: como mucho N por semana, por nivel, una acción por cuenta', () => {
    const issue = measurementIssues([{ resourceName: 'w', name: 'Clic en WhatsApp', category: 'CONTACT', type: 'WEBPAGE', primary: true, daily: series(0) }], [])[0];
    const accounts = ['C', 'A', 'B', null, 'A'].map((level, i) => ({ accountId: `acc${i}`, level, cost30: 100 * i, issues: [issue, issue] }));
    const plan = buildPlan(accounts, [{ accountId: 'busy', week: '2026-11-30' }], 2, new Date('2026-12-01T10:00:00Z'));
    expect(plan).toHaveLength(5);
    expect(plan[0].accountId).toBe('acc4');
    expect(plan.filter((p) => p.week === '2026-11-30')).toHaveLength(1);
    expect(new Set(plan.map((p) => p.accountId)).size).toBe(5);
  });
});

describe('sumidero de leads con la base de datos', () => {
  const SLUG = 'prueba-ads-leads';
  let tid = '';
  let cid = '';
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Ads leads', slug: SLUG }).returning();
    tid = t.id;
    const [c] = await db.insert(clients).values({ tenantId: tid, name: 'Cliente de prueba leads' }).returning();
    cid = c.id;
  });
  afterAll(cleanup);
  const lead = async (ext: string) => (await db.insert(clientLeads).values({ tenantId: tid, clientId: cid, provider: 'gohighlevel', externalId: ext, submittedAt: new Date(), channel: 'pago', hasGclid: true }).returning())[0].id;
  const item = (leadId: string, consent: 'granted' | 'unknown') => ({ leadId, externalId: leadId, submittedAt: new Date(), formId: null, pageUrl: null, channel: 'pago', gclid: 'Cj0KCQ_abc123', gbraid: null, wbraid: null, msclkid: null, fbclid: null, utm: {}, consent, personalization: 'unknown' as const, clickAt: null });

  it('sin los dos interruptores no guarda nada', async () => {
    const l1 = await lead('e1');
    await adsLeadSink(tid, cid, [item(l1, 'granted')]);
    expect(await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.tenantId, tid))).toHaveLength(0);
  });
  it('autorizado pero sector sin revisar: enlace sin identificador; no sensible + consentimiento: con identificador', async () => {
    await db.insert(adsLeadSettings).values({ tenantId: tid, legalDone: true });
    await db.insert(adsLeadClients).values({ tenantId: tid, clientId: cid, authorized: true });
    const l2 = await lead('e2');
    await adsLeadSink(tid, cid, [item(l2, 'granted')]);
    const [a] = await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.leadId, l2));
    expect(a.gclid).toBeNull();
    expect(a.hasClickId).toBe(true);
    await db.update(adsLeadClients).set({ sensitive: false }).where(eq(adsLeadClients.clientId, cid));
    const l3 = await lead('e3');
    const l4 = await lead('e4');
    await adsLeadSink(tid, cid, [item(l3, 'granted'), item(l4, 'unknown')]);
    await adsLeadSink(tid, cid, [item(l3, 'granted')]); // idempotente
    const rows = await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.tenantId, tid));
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.leadId === l3)?.gclid).toBe('Cj0KCQ_abc123');
    expect(rows.find((r) => r.leadId === l4)?.gclid).toBeNull();
  });
  it('un lead suprimido no se vuelve a guardar en la siguiente descarga', async () => {
    const [row] = await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.gclid, 'Cj0KCQ_abc123'));
    await suppressLink(tid, row.id, 'prueba');
    await adsLeadSink(tid, cid, [item(row.leadId, 'granted')]);
    const [after] = await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.leadId, row.leadId));
    expect(after.gclid).toBeNull();
    expect(after.consent).toBe('denied');
  });
  it('la reserva de subida solo pisa filas rechazadas, nunca una enviada (setWhere)', async () => {
    const [link] = await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.tenantId, tid)).limit(1);
    const up = (status: 'pendiente') =>
      db
        .insert(adsLeadUploads)
        .values({ tenantId: tid, clientId: cid, linkId: link.id, kind: 'cualificado', transactionId: 'kj-test', status })
        .onConflictDoUpdate({ target: [adsLeadUploads.linkId, adsLeadUploads.kind], set: { status, updatedAt: new Date() }, setWhere: sql`${adsLeadUploads.status} IN ('rechazada_validacion', 'sin_consentimiento', 'filtrada_spam', 'error')` })
        .returning({ id: adsLeadUploads.id });
    await db.insert(adsLeadUploads).values({ tenantId: tid, clientId: cid, linkId: link.id, kind: 'cualificado', transactionId: 'kj-test', status: 'sin_consentimiento' });
    expect(await up('pendiente')).toHaveLength(1);
    await db.update(adsLeadUploads).set({ status: 'enviada' }).where(eq(adsLeadUploads.linkId, link.id));
    expect(await up('pendiente')).toHaveLength(0);
    const [r] = await db.select().from(adsLeadUploads).where(eq(adsLeadUploads.linkId, link.id));
    expect(r.status).toBe('enviada');
  });
});
