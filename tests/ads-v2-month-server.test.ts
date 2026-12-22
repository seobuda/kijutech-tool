import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdsAccount } from '@/lib/db/schema';

vi.mock('server-only', () => ({}));

/**
 * Integración de Mes y presupuesto contra una base aislada; nunca toca cuentas reales ni la red.
 * Ejecutar solo con ADS17_ISOLATED_DB=1 y POSTGRES_URL hacia kiju_f1_test_*.
 */
const NOV = '2026-11-01';
const DEC = '2026-12-01';
const OCT = '2026-10-01';
const DAY_1 = new Date('2026-12-01T10:00:00Z');
const DAY_2 = new Date('2026-12-02T10:00:00Z');
const DAY_3 = new Date('2026-12-03T10:00:00Z');
const NOVEMBER = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
const OCTOBER = Array.from({ length: 31 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`);

describe.skipIf(process.env.ADS17_ISOLATED_DB !== '1')('Mes y presupuesto en servidor (base aislada)', () => {
  let db: typeof import('@/lib/db/drizzle')['db'];
  let schema: typeof import('@/lib/db/schema');
  let revision: typeof import('@/lib/ads/revision');
  const createdTenants: string[] = [];
  const createdUsers: number[] = [];
  const fetchMock = vi.fn(async () => {
    throw new Error('Red no permitida en esta prueba.');
  });

  /** Cada caso crea su propio tenant y su cuenta: ninguno depende del orden de los demás. */
  async function seed(timeZone = 'Europe/Madrid'): Promise<{ tenantId: string; acc: AdsAccount }> {
    const { tenants, adsAccounts, adsCampaigns, adsDailyCampaign, adsDailyCoverage } = schema;
    const tenantId = await seedTenant();
    const [acc] = await db
      .insert(adsAccounts)
      .values({
        tenantId,
        customerId: `90000002${String(createdTenants.length).padStart(2, '0')}`,
        name: `Cuenta ficticia ${timeZone}`,
        currency: 'EUR',
        timeZone,
        simulated: false,
        tracked: true,
        clientId: null
      })
      .returning();
    const campaignId = randomUUID();
    await db.insert(adsCampaigns).values({
      id: campaignId,
      tenantId,
      accountId: acc.id,
      nativeId: '910000001',
      name: 'Campaña ficticia',
      channelType: 'SEARCH',
      status: 'ENABLED'
    });
    await db
      .insert(adsDailyCampaign)
      .values(NOVEMBER.map((day) => ({ tenantId, accountId: acc.id, campaignId, day, impressions: 100, clicks: 10, cost: '10', conversions: '1', conversionsValue: '0' })));
    await db
      .insert(adsDailyCoverage)
      .values(NOVEMBER.map((day) => ({ tenantId, accountId: acc.id, day, complete: true, syncedAt: DAY_1 })));
    return { tenantId, acc };
  }

  async function seedTenant(): Promise<string> {
    const id = randomUUID();
    await db.insert(schema.tenants).values({ id, name: `Prueba mes ${id.slice(0, 8)}`, slug: `test-month-${id}` });
    createdTenants.push(id);
    return id;
  }

  async function seedUser(tenantId: string) {
    const [user] = await db
      .insert(schema.users)
      .values({
        tenantId,
        name: 'Responsable ficticio',
        email: `month-${randomUUID()}@example.invalid`,
        passwordHash: 'fixture-unusable'
      })
      .returning({ id: schema.users.id, name: schema.users.name, email: schema.users.email });
    createdUsers.push(user.id);
    return user;
  }

  async function monthAt(tenantId: string, acc: AdsAccount, month: string, now: Date) {
    return revision.computeMonth(tenantId, await revision.loadAccountData(tenantId, acc, now), month, now);
  }

  async function setDays(acc: AdsAccount, days: string[], cost: string, conversions: string) {
    const t = schema.adsDailyCampaign;
    await db
      .update(t)
      .set({ cost, conversions })
      .where(and(eq(t.tenantId, acc.tenantId), eq(t.accountId, acc.id), inArray(t.day, days)));
  }

  async function coverDays(acc: AdsAccount, days: string[]) {
    await db
      .insert(schema.adsDailyCoverage)
      .values(days.map((day) => ({ tenantId: acc.tenantId, accountId: acc.id, day, complete: true, syncedAt: DAY_1 })));
  }

  beforeAll(async () => {
    const url = process.env.POSTGRES_URL;
    if (!url || !/^\/kiju_f1_test_[a-z0-9_]+$/.test(new URL(url).pathname)) {
      throw new Error('POSTGRES_URL no apunta a una base aislada kiju_f1_test_*.');
    }
    // La base solo se importa después de comprobar que es la aislada.
    ({ db } = await import('@/lib/db/drizzle'));
    schema = await import('@/lib/db/schema');
    revision = await import('@/lib/ads/revision');
  });

  beforeEach(() => {
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  afterAll(async () => {
    // users no tiene borrado en cascada por tenant. Quitar primero los cierres que referencian al usuario sintético.
    if (createdTenants.length) await db.delete(schema.adsMonthCloses).where(inArray(schema.adsMonthCloses.tenantId, createdTenants));
    if (createdUsers.length) await db.delete(schema.users).where(inArray(schema.users.id, createdUsers));
    if (createdTenants.length) await db.delete(schema.tenants).where(inArray(schema.tenants.id, createdTenants));
  });

  it('deja pendiente el mes sin días maduros y conserva la parte operativa', async () => {
    const { tenantId, acc } = await seed();
    const result = await monthAt(tenantId, acc, DEC, DAY_1);

    expect(result.close).toMatchObject({ status: 'pending', spend: null, conversions: null, cpl: null });
    expect(result.split.status).toBe('pending');
    expect(result.report).toBeNull();
    expect(result.blockedReason).toBe('Aún no hay días maduros en este mes.');
    expect(Array.isArray(result.value.lines)).toBe(true);
    expect(Array.isArray(result.asks.lines)).toBe(true);
    expect(Array.isArray(result.asks.pendings)).toBe(true);
  });

  it('suma noviembre solo hasta el día 28 y reparte las mismas fechas', async () => {
    const { tenantId, acc } = await seed();
    const before = await monthAt(tenantId, acc, NOV, DAY_1);
    expect(before.close).toMatchObject({ status: 'ready', spend: 280, conversions: 28 });
    expect(before.split).toMatchObject({ status: 'ready', effective: { from: NOV, to: '2026-11-28' }, nonBrand: { cost: 280, conversions: 28 } });
    expect(before.blockedReason).toBe('Faltan días del mes por madurar.');
    expect(before.report).toBeNull();

    // Los días 29 y 30 no influyen ni en el cierre ni en el reparto.
    await setDays(acc, ['2026-11-29', '2026-11-30'], '999', '99');
    const immatureChanged = await monthAt(tenantId, acc, NOV, DAY_1);
    expect(immatureChanged.close).toMatchObject({ spend: 280, conversions: 28 });
    expect(immatureChanged.split).toEqual(before.split);

    // El 28, último día maduro, influye en ambos.
    await setDays(acc, ['2026-11-28'], '110', '11');
    const matureChanged = await monthAt(tenantId, acc, NOV, DAY_1);
    expect(matureChanged.close).toMatchObject({ spend: 380, conversions: 38 });
    expect(matureChanged.split).not.toEqual(before.split);
  });

  it('no puntúa la previsión ni genera informe hasta que el mes madura', async () => {
    const { tenantId, acc } = await seed();
    const f = schema.adsForecasts;
    await db.insert(f).values({
      tenantId,
      accountId: acc.id,
      month: NOV,
      p10: '20',
      p50: '30',
      p90: '40',
      method: 'fixture'
    });
    const forecast = async () => {
      const [row] = await db
        .select()
        .from(f)
        .where(and(eq(f.tenantId, tenantId), eq(f.accountId, acc.id), eq(f.month, NOV)));
      return row;
    };

    for (const now of [DAY_1, DAY_2]) {
      const early = await revision.refreshAccount(tenantId, acc, now);
      expect(early.reports).toBe(0);
      expect(await forecast()).toMatchObject({ actual: null, scoredAt: null });
      expect((await monthAt(tenantId, acc, NOV, now)).report).toBeNull();
    }

    const mature = await revision.refreshAccount(tenantId, acc, DAY_3);
    expect(mature.reports).toBeGreaterThan(0);
    const scored = await forecast();
    expect(Number(scored.actual)).toBe(30);
    expect(scored.inRange).toBe(true);
    expect(scored.scoredAt).not.toBeNull();
    expect((await monthAt(tenantId, acc, NOV, DAY_3)).report).not.toBeNull();
  });

  it('solo cierra con el mes maduro y el refresco posterior no altera el cierre', async () => {
    const { tenantId, acc } = await seed();
    const user = await seedUser(tenantId);
    const input = { invoice: 301.5, notes: 'Factura ficticia comprobada' };
    const c = schema.adsMonthCloses;
    const closes = () =>
      db
        .select()
        .from(c)
        .where(and(eq(c.tenantId, tenantId), eq(c.accountId, acc.id), eq(c.month, NOV)));

    for (const now of [DAY_1, DAY_2]) {
      await expect(revision.closeMonthFinal(tenantId, user, acc.id, NOV, input, now)).rejects.toThrow();
      expect(await closes()).toEqual([]);
    }

    await revision.closeMonthFinal(tenantId, user, acc.id, NOV, input, DAY_3);
    const [closed] = await closes();
    expect(Number(closed.spend)).toBe(300);
    expect(closed.status).toBe('cerrado');
    expect(Number(closed.invoiceAmount)).toBe(301.5);
    expect(closed.notes).toBe(input.notes);

    // Aunque cambie el dato descargado, lo cerrado se conserva.
    await setDays(acc, ['2026-11-15'], '500', '5');
    await revision.refreshAccount(tenantId, acc, DAY_3);
    const after = await closes();
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({
      status: closed.status,
      spend: closed.spend,
      invoiceAmount: closed.invoiceAmount,
      notes: closed.notes
    });
  });

  it('compara con el mes anterior solo cuando su cobertura es completa', async () => {
    const { tenantId, acc } = await seed();
    const c = schema.adsCampaigns;
    const [campaign] = await db
      .select({ id: c.id })
      .from(c)
      .where(and(eq(c.tenantId, tenantId), eq(c.accountId, acc.id)));
    // 11 días de octubre: 737 conversiones y 913 € en total, cifras que no salen de noviembre.
    const partial = OCTOBER.slice(9, 20);
    await db.insert(schema.adsDailyCampaign).values(
      partial.map((day) => ({
        tenantId,
        accountId: acc.id,
        campaignId: campaign.id,
        day,
        impressions: 1000,
        clicks: 100,
        cost: '83',
        conversions: '67',
        conversionsValue: '0'
      }))
    );
    await coverDays(acc, partial);

    const withGaps = await monthAt(tenantId, acc, NOV, DAY_3);
    expect(withGaps.report).not.toBeNull();
    expect(JSON.stringify(withGaps.report)).not.toContain('737');
    expect(JSON.stringify(withGaps.report)).not.toContain('913');
    expect(withGaps.report?.body).not.toContain('; el mes anterior,');

    await coverDays(acc, OCTOBER.filter((day) => !partial.includes(day)));
    const covered = await monthAt(tenantId, acc, NOV, DAY_3);
    expect(covered.report).not.toBeNull();
    expect(JSON.stringify(covered.report)).toContain('737');
    expect(JSON.stringify(covered.report)).toContain('913');
  });

  it('trata como 0 real el mes anterior completo y sin métricas', async () => {
    const { tenantId, acc } = await seed();
    await coverDays(acc, OCTOBER.slice(0, -1));
    const withGap = await monthAt(tenantId, acc, NOV, DAY_3);
    expect(withGap.report).not.toBeNull();

    await coverDays(acc, OCTOBER.slice(-1));
    const previous = await monthAt(tenantId, acc, OCT, DAY_3);
    expect(previous.close).toMatchObject({ complete: true, spend: 0, conversions: 0 });

    // Lo único que cambia es la cobertura del 31 de octubre: el informe pasa a incluir la comparación con 0.
    const covered = await monthAt(tenantId, acc, NOV, DAY_3);
    expect(covered.report).not.toBeNull();
    expect(covered.report).not.toEqual(withGap.report);
    expect(covered.report?.body).toContain('; el mes anterior, 0 con 0 EUR');
  });

  it('exige tenant propio, madurez y cobertura antes de dar el informe por listo', async () => {
    const { tenantId, acc } = await seed();
    const otherTenant = await seedTenant();

    await expect(revision.assertReportMonthReady(tenantId, acc.id, NOV, DAY_3)).resolves.toBeUndefined();
    await expect(revision.assertReportMonthReady(otherTenant, acc.id, NOV, DAY_3)).rejects.toThrow();
    // Todo está descargado, pero el día 2 el mes aún no ha madurado.
    await expect(revision.assertReportMonthReady(tenantId, acc.id, NOV, DAY_2)).rejects.toThrow();

    const v = schema.adsDailyCoverage;
    await db.delete(v).where(and(eq(v.tenantId, tenantId), eq(v.accountId, acc.id), eq(v.day, '2026-11-15')));
    await expect(revision.assertReportMonthReady(tenantId, acc.id, NOV, DAY_3)).rejects.toThrow();
  });

  it('decide la madurez con la zona horaria de cada cuenta', async () => {
    const madrid = await seed('Europe/Madrid');
    const la = await seed('America/Los_Angeles');
    // En Madrid ya es 3 de diciembre; en Los Ángeles todavía es día 2.
    const instant = new Date('2026-12-03T00:30:00Z');

    await expect(revision.assertReportMonthReady(madrid.tenantId, madrid.acc.id, NOV, instant)).resolves.toBeUndefined();
    await expect(revision.assertReportMonthReady(la.tenantId, la.acc.id, NOV, instant)).rejects.toThrow();
    // A las 10:00Z también es día 3 en Los Ángeles.
    await expect(revision.assertReportMonthReady(la.tenantId, la.acc.id, NOV, DAY_3)).resolves.toBeUndefined();
  });

  describe('informe al cliente con la guardia real', () => {
    type User = Awaited<ReturnType<typeof seedUser>>;
    type Ctx = { tenantId: string; acc: AdsAccount; user: User };

    const DRAFT = 'Borrador ficticio revisado de noviembre.';
    const FIXED = 'Texto ficticio corregido de noviembre.';
    let capabilities: typeof import('@/lib/core/capabilities');
    let guard: typeof import('@/lib/ads/report-message-guard');
    const savedGlobals = new Map<string, PropertyDescriptor | undefined>();
    let comms: typeof import('@/lib/core/comms');
    let failNextSend = false;
    let attempts = 0;
    let delivered = 0;
    let guardResults: unknown[] = [];

    // Adaptadores: único punto que conoce las firmas del informe.
    const saveDraft = ({ tenantId, user, acc }: Ctx, content: string) =>
      revision.saveReportDraft(tenantId, user, acc.id, NOV, 'Informe ficticio', content, DAY_3);
    const submit = ({ tenantId, user, acc }: Ctx) => revision.sendReportToApproval(tenantId, user, acc.id, NOV, DAY_3);
    const sync = async (ctx: Ctx) => revision.syncReportStatus(ctx.tenantId, await reportRow(ctx));

    async function seedReport(): Promise<Ctx> {
      const { tenantId, acc } = await seed();
      const user = await seedUser(tenantId);
      const refreshed = await revision.refreshAccount(tenantId, acc, DAY_3);
      expect(refreshed.reports).toBeGreaterThan(0);
      return { tenantId, acc, user };
    }

    async function linkClient({ tenantId, acc }: Ctx) {
      const [client] = await db
        .insert(schema.clients)
        .values({ tenantId, name: 'Cliente ficticio' })
        .returning({ id: schema.clients.id });
      const [contact] = await db
        .insert(schema.clientContacts)
        .values({
          tenantId,
          clientId: client.id,
          name: 'Contacto ficticio',
          email: `contacto-${randomUUID()}@example.invalid`
        })
        .returning({ id: schema.clientContacts.id });
      await db.insert(schema.clientContactSubscriptions).values({ tenantId, contactId: contact.id, kind: 'informes' });
      const a = schema.adsAccounts;
      await db
        .update(a)
        .set({ clientId: client.id })
        .where(and(eq(a.tenantId, tenantId), eq(a.id, acc.id)));
      return client.id;
    }

    async function reportRow({ tenantId, acc }: Ctx) {
      const r = schema.adsClientReports;
      const rows = await db
        .select()
        .from(r)
        .where(and(eq(r.tenantId, tenantId), eq(r.accountId, acc.id), eq(r.month, NOV)));
      expect(rows).toHaveLength(1);
      return rows[0];
    }

    const messages = (tenantId: string) =>
      db.select().from(schema.clientMessages).where(eq(schema.clientMessages.tenantId, tenantId));

    /** Informe en aprobación cuyo único mensaje ya está aprobado con el texto indicado. */
    async function approvedReport(body: string) {
      const ctx = await seedReport();
      await linkClient(ctx);
      await saveDraft(ctx, DRAFT);
      await submit(ctx);
      const [message] = await messages(ctx.tenantId);
      expect((await reportRow(ctx)).messageId).toBe(message.id);
      await comms.approveClientMessage(ctx.tenantId, message.id, 'test', { body });
      return { ctx, messageId: message.id };
    }

    /** El fallo puede llegar como excepción o como resultado: se comprueba por los contadores del emisor. */
    async function trySend(tenantId: string, messageId: Parameters<typeof comms.sendApprovedMessage>[1]) {
      try {
        await comms.sendApprovedMessage(tenantId, messageId);
      } catch {
        // Los contadores y la guardia registrada determinan qué ocurrió.
      }
    }

    beforeAll(async () => {
      comms = await import('@/lib/core/comms');
      capabilities = await import('@/lib/core/capabilities');
      guard = await import('@/lib/ads/report-message-guard');
      for (const key of ['__kijuMailSender', '__kijuCommsNotifier', '__kijuClientMessageGuards']) {
        savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
        Reflect.deleteProperty(globalThis, key);
      }
      capabilities.registerMailSender({
        domain: async () => 'example.invalid',
        send: async () => {
          attempts += 1;
          if (failNextSend) {
            failNextSend = false;
            throw new Error('Fallo de envío simulado.');
          }
          delivered += 1;
          return { providerId: `fake-${attempts}` };
        }
      });
      capabilities.registerCommsApprovalNotifier({ notify: async () => {}, decided: async () => {} });
      capabilities.registerClientMessageGuard('ads.month', async (t, id, p) => {
        const reason = await guard.adsReportMessageBlocker(t, id, p, DAY_3);
        guardResults.push(reason);
        return reason;
      });
    });

    beforeEach(() => {
      failNextSend = false;
      attempts = 0;
      delivered = 0;
      guardResults = [];
    });

    afterAll(async () => {
      for (const [key, descriptor] of savedGlobals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
      // Antes que los usuarios y tenants del bloque exterior, por las claves foráneas.
      if (createdTenants.length) {
        await db.delete(schema.adsClientReports).where(inArray(schema.adsClientReports.tenantId, createdTenants));
        await db.delete(schema.clientMessages).where(inArray(schema.clientMessages.tenantId, createdTenants));
      }
    });

    it('exige volver a guardar el borrador si el cliente se vincula después', async () => {
      const ctx = await seedReport();
      await saveDraft(ctx, DRAFT);
      const clientId = await linkClient(ctx);

      await expect(submit(ctx)).rejects.toThrow();
      expect(await messages(ctx.tenantId)).toEqual([]);
      expect((await reportRow(ctx)).messageId).toBeNull();

      await saveDraft(ctx, DRAFT);
      await submit(ctx);
      const created = await messages(ctx.tenantId);
      expect(created).toHaveLength(1);
      expect(created[0].clientId).toBe(clientId);
      expect(await reportRow(ctx)).toMatchObject({ status: 'en_aprobacion', messageId: created[0].id });
      expect(attempts).toBe(0);
    });

    it('crea un único mensaje vinculado aunque se pase a aprobación dos veces a la vez', async () => {
      const ctx = await seedReport();
      const clientId = await linkClient(ctx);
      await saveDraft(ctx, DRAFT);

      await Promise.all([submit(ctx), submit(ctx)]);

      const created = await messages(ctx.tenantId);
      expect(created).toHaveLength(1);
      expect(created[0]).toMatchObject({ tenantId: ctx.tenantId, clientId });
      expect(await reportRow(ctx)).toMatchObject({
        tenantId: ctx.tenantId,
        accountId: ctx.acc.id,
        status: 'en_aprobacion',
        messageId: created[0].id
      });
      expect(attempts).toBe(0);
    });

    it('recupera un mensaje creado antes de una caída sin duplicarlo', async () => {
      const ctx = await seedReport();
      const clientId = await linkClient(ctx);
      await saveDraft(ctx, DRAFT);
      const orphan = await comms.createClientMessage({ tenantId: ctx.tenantId, clientId, kind: 'informes', subject: 'Informe ficticio', body: DRAFT,
        author: { kind: 'persona', name: 'Prueba', userId: ctx.user.id }, forceApproval: true, dedupeKey: `ads-informe:${ctx.acc.id}:${NOV}:1` });
      if (!orphan.ok) throw new Error(orphan.detail);
      await submit(ctx);
      expect(await messages(ctx.tenantId)).toHaveLength(1);
      expect((await reportRow(ctx)).messageId).toBe(orphan.id);
    });

    it('recupera la aprobación tras guardar otro texto durante la creación del mensaje', async () => {
      const ctx = await seedReport();
      await linkClient(ctx);
      await saveDraft(ctx, DRAFT);
      capabilities.registerCommsApprovalNotifier({ notify: async () => { await saveDraft(ctx, FIXED); }, decided: async () => {} });
      try {
        await expect(submit(ctx)).rejects.toThrow(/ha cambiado/);
      } finally {
        capabilities.registerCommsApprovalNotifier({ notify: async () => {}, decided: async () => {} });
      }
      const [old] = await messages(ctx.tenantId);
      expect((await reportRow(ctx)).status).toBe('borrador');
      await submit(ctx);
      const report = await reportRow(ctx);
      expect(report.status).toBe('en_aprobacion');
      expect(report.messageId).not.toBe(old.id);
      expect(report.body).toBe(FIXED);
      expect(await guard.adsReportMessageBlocker(ctx.tenantId, old.id, 'approve', DAY_3)).toBeTruthy();
      expect(await guard.adsReportMessageBlocker(ctx.tenantId, report.messageId!, 'approve', DAY_3)).toBeNull();
      expect(attempts).toBe(0);
    });

    it('conserva la aprobación y el texto corregido tras un fallo y permite reintentar', async () => {
      const { ctx, messageId } = await approvedReport(FIXED);
      failNextSend = true;
      await trySend(ctx.tenantId, messageId);
      expect({ attempts, delivered }).toEqual({ attempts: 1, delivered: 0 });

      const failed = await sync(ctx);
      expect(failed).toMatchObject({ status: 'en_aprobacion', messageId });
      expect(failed.body).toContain(FIXED);

      await comms.sendApprovedMessage(ctx.tenantId, messageId);
      expect({ attempts, delivered }).toEqual({ attempts: 2, delivered: 1 });
      expect(guardResults.length).toBeGreaterThan(0);
      expect(guardResults.every((reason) => !reason)).toBe(true);

      const sent = await sync(ctx);
      expect(sent).toMatchObject({ status: 'en_aprobacion', messageStatus: 'enviado', messageId });
      expect(sent.body).toContain(FIXED);
      expect(await messages(ctx.tenantId)).toHaveLength(1);
    });

    it('bloquea el mensaje antiguo si el borrador se corrige después del fallo', async () => {
      const { ctx, messageId } = await approvedReport(DRAFT);
      failNextSend = true;
      await trySend(ctx.tenantId, messageId);
      expect({ attempts, delivered }).toEqual({ attempts: 1, delivered: 0 });

      await saveDraft(ctx, FIXED);
      guardResults = [];
      await trySend(ctx.tenantId, messageId);

      // Debe pararlo la guardia real, no otro error previo.
      expect(guardResults.length).toBeGreaterThan(0);
      expect(guardResults.at(-1)).toBeTruthy();
      expect({ attempts, delivered }).toEqual({ attempts: 1, delivered: 0 });
      expect((await reportRow(ctx)).body).toContain(FIXED);
    });
  });
});
