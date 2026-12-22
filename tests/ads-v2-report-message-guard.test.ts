import { beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

// Pruebas locales: ni base de datos, ni red, ni envíos. Todos los datos son inventados.

const mocks = vi.hoisted(() => {
  class AdsRevisionError extends Error {
    readonly userMessage: string;

    constructor(userMessage: string) {
      super(userMessage);
      this.name = 'AdsRevisionError';
      this.userMessage = userMessage;
    }
  }

  const queue: unknown[][] = [];
  const queries: { table: unknown; condition: unknown }[] = [];

  // Cada where() consume una respuesta. Una consulta no prevista hace fallar la prueba.
  const select = vi.fn(() => ({
    from: (table: unknown) => ({
      where: (condition: unknown) => {
        const rows = queue.shift();
        if (!rows) throw new Error('Consulta no prevista en la prueba');
        queries.push({ table, condition });
        // La consulta se puede esperar directamente o recortar con limit(), como en drizzle.
        return Object.assign(Promise.resolve(rows), {
          limit: async (count: number) => rows.slice(0, count),
        });
      },
    }),
  }));

  return { AdsRevisionError, queue, queries, select, assertReportMonthReady: vi.fn() };
});

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db/drizzle', () => ({ db: { select: mocks.select } }));
vi.mock('@/lib/ads/revision', () => ({
  AdsRevisionError: mocks.AdsRevisionError,
  assertReportMonthReady: mocks.assertReportMonthReady,
}));

import { adsReportMessageBlocker } from '@/lib/ads/report-message-guard';
import { adsAccounts, adsClientReports, clientMessages } from '@/lib/db/schema';

const TENANT = '00000000-0000-4000-8000-000000000001';
const MESSAGE = '00000000-0000-4000-8000-000000000002';
const ACCOUNT = '00000000-0000-4000-8000-000000000003';
const CLIENT = '00000000-0000-4000-8000-000000000004';
const OTHER_ACCOUNT = '00000000-0000-4000-8000-000000000005';
const OTHER_CLIENT = '00000000-0000-4000-8000-000000000006';
const MONTH = '2026-11-01';
const NOW = new Date('2026-12-04T09:30:00.000Z');
const VALID_KEY = `ads-informe:${ACCOUNT}:${MONTH}:v1`;

const BROKEN_LINK = 'no coincide con su informe de Google Ads';
const UNLINKED = 'ya no está vinculada a este cliente';
const SIMULATED = 'cuenta simulada';
const NOT_PENDING = 'no está pendiente de aprobación';

const PHASES = [
  { phase: 'approve', verb: 'aprobar' },
  { phase: 'send', verb: 'enviar' },
] as const;

const message = (overrides: Record<string, unknown> = {}) => ({
  clientId: CLIENT,
  kind: 'informes',
  key: VALID_KEY,
  ...overrides,
});

const report = (overrides: Record<string, unknown> = {}) => ({
  accountId: ACCOUNT,
  clientId: CLIENT,
  month: MONTH,
  status: 'en_aprobacion',
  ...overrides,
});

const account = (overrides: Record<string, unknown> = {}) => ({
  clientId: CLIENT,
  simulated: false,
  ...overrides,
});

function respondWith(...responses: unknown[][]) {
  mocks.queue.push(...responses);
}

/** Bloquea con el motivo esperado, hace justo las consultas previstas y no llega a comprobar el mes. */
async function expectBlockedWithoutAssert(reason: string, responses: unknown[][]) {
  for (const { phase, verb } of PHASES) {
    mocks.queries.length = 0;
    respondWith(...responses);

    const result = await adsReportMessageBlocker(TENANT, MESSAGE, phase, NOW);

    expect(result).toContain(`No se puede ${verb}:`);
    expect(result).toContain(reason);
    expect(mocks.queries).toHaveLength(responses.length);
    expect(mocks.queue).toHaveLength(0);
  }
  expect(mocks.assertReportMonthReady).not.toHaveBeenCalled();
}

describe('adsReportMessageBlocker', () => {
  beforeEach(() => {
    mocks.queue.length = 0;
    mocks.queries.length = 0;
    mocks.select.mockClear();
    mocks.assertReportMonthReady.mockReset();
    mocks.assertReportMonthReady.mockResolvedValue(undefined);
  });

  describe('mensajes sin informe vinculado', () => {
    it('deja al núcleo el caso de un mensaje que no existe', async () => {
      respondWith([]);

      await expect(adsReportMessageBlocker(TENANT, MESSAGE, 'approve', NOW)).resolves.toBeNull();

      expect(mocks.queries).toHaveLength(1);
      expect(mocks.assertReportMonthReady).not.toHaveBeenCalled();
    });

    it.each([
      { name: 'con clave de otro módulo', key: 'otro-modulo:123' },
      { name: 'sin clave', key: null },
    ])('permite un mensaje de otro módulo $name', async ({ key }) => {
      for (const { phase } of PHASES) {
        respondWith([message({ key })], []);
        await expect(adsReportMessageBlocker(TENANT, MESSAGE, phase, NOW)).resolves.toBeNull();
      }

      expect(mocks.assertReportMonthReady).not.toHaveBeenCalled();
    });

    it('bloquea un mensaje huérfano con prefijo de Ads', async () => {
      await expectBlockedWithoutAssert(BROKEN_LINK, [[message()], []]);
    });
  });

  describe('vínculo roto entre mensaje e informe', () => {
    it('bloquea si hay dos informes con el mismo mensaje', async () => {
      await expectBlockedWithoutAssert(BROKEN_LINK, [[message()], [report(), report()]]);
    });

    it.each([
      { name: 'el cliente del mensaje es otro', msg: { clientId: OTHER_CLIENT }, rep: {} },
      { name: 'ni el mensaje ni el informe tienen cliente', msg: { clientId: null }, rep: { clientId: null } },
      { name: 'el tipo de mensaje es otro', msg: { kind: 'otro' }, rep: {} },
      { name: 'el mensaje no tiene clave', msg: { key: null }, rep: {} },
      { name: 'la clave es de otro módulo', msg: { key: `otro-modulo:${ACCOUNT}:${MONTH}:v1` }, rep: {} },
      { name: 'la clave es de otra cuenta', msg: { key: `ads-informe:${OTHER_ACCOUNT}:${MONTH}:v1` }, rep: {} },
      { name: 'la clave es de otro mes', msg: { key: `ads-informe:${ACCOUNT}:2026-10:v1` }, rep: {} },
      { name: 'la clave está incompleta', msg: { key: `ads-informe:${ACCOUNT}:${MONTH}` }, rep: {} },
    ])('bloquea si $name', async ({ msg, rep }) => {
      await expectBlockedWithoutAssert(BROKEN_LINK, [[message(msg)], [report(rep)]]);
    });
  });

  describe('estado de la cuenta y del informe', () => {
    it('bloquea si la cuenta no existe', async () => {
      await expectBlockedWithoutAssert(UNLINKED, [[message()], [report()], []]);
    });

    it.each([
      { name: 'otro cliente', clientId: OTHER_CLIENT },
      { name: 'ningún cliente', clientId: null },
    ])('bloquea si la cuenta está vinculada a $name', async ({ clientId }) => {
      await expectBlockedWithoutAssert(UNLINKED, [[message()], [report()], [account({ clientId })]]);
    });

    it.each([{ simulated: true }, { simulated: null }])(
      'bloquea si la cuenta no consta como real (simulated: $simulated)',
      async ({ simulated }) => {
        await expectBlockedWithoutAssert(SIMULATED, [[message()], [report()], [account({ simulated })]]);
      },
    );

    it.each([{ status: 'borrador' }, { status: 'enviado' }])(
      'bloquea si el informe está en estado $status',
      async ({ status }) => {
        await expectBlockedWithoutAssert(NOT_PENDING, [[message()], [report({ status })], [account()]]);
      },
    );
  });

  describe.each(PHASES)('informe válido en la fase $phase', ({ phase }) => {
    it('comprueba el mes con los datos guardados y no bloquea', async () => {
      respondWith([message()], [report()], [account()]);

      await expect(adsReportMessageBlocker(TENANT, MESSAGE, phase, NOW)).resolves.toBeNull();

      expect(mocks.assertReportMonthReady).toHaveBeenCalledTimes(1);
      expect(mocks.assertReportMonthReady).toHaveBeenCalledWith(TENANT, ACCOUNT, MONTH, NOW);
      expect(mocks.queue).toHaveLength(0);
    });

    it('devuelve el mensaje para el usuario si la revisión no está lista', async () => {
      respondWith([message()], [report()], [account()]);
      mocks.assertReportMonthReady.mockRejectedValue(
        new mocks.AdsRevisionError('Falta la revisión del mes.'),
      );

      await expect(adsReportMessageBlocker(TENANT, MESSAGE, phase, NOW)).resolves.toBe(
        'Falta la revisión del mes.',
      );
    });

    it('propaga un error inesperado sin transformarlo', async () => {
      const failure = new Error('fallo inesperado');
      respondWith([message()], [report()], [account()]);
      mocks.assertReportMonthReady.mockRejectedValue(failure);

      await expect(adsReportMessageBlocker(TENANT, MESSAGE, phase, NOW)).rejects.toBe(failure);
    });
  });

  it('limita las tres consultas al tenant y al registro vinculado', async () => {
    respondWith([message()], [report()], [account()]);

    await adsReportMessageBlocker(TENANT, MESSAGE, 'send', NOW);

    // Se compara el SQL generado, no la estructura interna de drizzle.
    const dialect = new PgDialect();
    const render = (condition: unknown) => dialect.sqlToQuery(condition as SQL);
    const expected = [
      {
        table: clientMessages,
        condition: and(eq(clientMessages.tenantId, TENANT), eq(clientMessages.id, MESSAGE)),
      },
      {
        table: adsClientReports,
        condition: and(eq(adsClientReports.tenantId, TENANT), eq(adsClientReports.messageId, MESSAGE)),
      },
      {
        table: adsAccounts,
        condition: and(eq(adsAccounts.tenantId, TENANT), eq(adsAccounts.id, ACCOUNT)),
      },
    ];

    expect(mocks.queries).toHaveLength(expected.length);
    expected.forEach(({ table, condition }, index) => {
      const query = mocks.queries[index];
      expect(query.table === table).toBe(true);
      const actualSql = render(query.condition);
      const expectedSql = render(condition);
      expect(actualSql.sql).toBe(expectedSql.sql);
      expect(actualSql.params).toEqual(expectedSql.params);
    });
  });
});
