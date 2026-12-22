import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  reportMessage: vi.fn(),
  updateReport: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('../lib/ads/revision-store', () => store);

import { syncReportStatus } from '../lib/ads/revision';

type Report = {
  id: string;
  tenantId: string;
  status: string;
  messageId: string | null;
  data: unknown;
  clientId: string | null;
  accountId: string;
  month: string;
};

const TENANT = 'tenant-1';

function report(overrides: Partial<Report> = {}): Report {
  return {
    id: 'report-1',
    tenantId: TENANT,
    status: 'en_aprobacion',
    messageId: 'message-1',
    data: {},
    clientId: 'client-1',
    accountId: 'account-1',
    month: '2026-11-01',
    ...overrides,
  };
}

const correctedContent = () => ({ subject: 'Asunto corregido', body: 'Texto corregido por el responsable' });

describe('syncReportStatus', () => {
  beforeEach(() => {
    store.reportMessage.mockReset();
    store.updateReport.mockReset();
    store.updateReport.mockResolvedValue(undefined);
  });

  it('un borrador no consulta el mensaje ni escribe', async () => {
    const r = report({ status: 'borrador' });

    const result = await syncReportStatus(TENANT, r);

    expect(result).toEqual({ ...r, messageStatus: null });
    expect(store.reportMessage).not.toHaveBeenCalled();
    expect(store.updateReport).not.toHaveBeenCalled();
  });

  it('reabre una aprobación sin mensaje para que pueda recuperarse', async () => {
    const r = report({ messageId: null });

    const result = await syncReportStatus(TENANT, r);

    expect(result).toEqual({ ...r, status: 'borrador', messageStatus: 'borrado' });
    expect(store.reportMessage).not.toHaveBeenCalled();
    expect(store.updateReport).toHaveBeenCalledWith(TENANT, r.id, { status: 'borrador' });
  });

  it('busca el mensaje acotado por tenant, cliente, cuenta y mes', async () => {
    store.reportMessage.mockResolvedValue({ status: 'pendiente_aprobacion', content: {} });

    await syncReportStatus(TENANT, report());

    expect(store.reportMessage).toHaveBeenCalledTimes(1);
    expect(store.reportMessage).toHaveBeenCalledWith(
      TENANT,
      'message-1',
      'client-1',
      'account-1',
      '2026-11-01',
    );
  });

  it('pendiente conserva el informe y no escribe', async () => {
    store.reportMessage.mockResolvedValue({ status: 'pendiente_aprobacion', content: correctedContent() });
    const r = report();

    const result = await syncReportStatus(TENANT, r);

    expect(result).toEqual({ ...r, messageStatus: 'pendiente_aprobacion' });
    expect(store.updateReport).not.toHaveBeenCalled();
  });

  it.each(['aprobado', 'enviado', 'fallido'])(
    '%s conserva en_aprobacion y devuelve el texto corregido sin escribir',
    async (messageStatus) => {
      const content = correctedContent();
      store.reportMessage.mockResolvedValue({ status: messageStatus, content });
      const r = report();

      const result = await syncReportStatus(TENANT, r);

      expect(result).toEqual({ ...r, ...content, messageStatus });
      expect(result.status).toBe('en_aprobacion');
      expect(store.updateReport).not.toHaveBeenCalled();
    },
  );

  it('rechazado reabre el borrador y conserva los datos guardados', async () => {
    store.reportMessage.mockResolvedValue({ status: 'rechazado', content: correctedContent() });
    const r = report({ data: { nota: 'se conserva' } });

    const result = await syncReportStatus(TENANT, r);

    expect(store.updateReport).toHaveBeenCalledTimes(1);
    expect(store.updateReport).toHaveBeenCalledWith(TENANT, 'report-1', {
      status: 'borrador',
      data: { nota: 'se conserva', lastMessageStatus: 'rechazado' },
    });
    expect(result.status).toBe('borrador');
    expect(result.messageStatus).toBe('rechazado');
  });

  it.each([null, undefined])('mensaje ausente (%s) reabre el borrador como borrado', async (missing) => {
    store.reportMessage.mockResolvedValue(missing);

    const result = await syncReportStatus(TENANT, report());

    expect(store.updateReport).toHaveBeenCalledTimes(1);
    expect(store.updateReport).toHaveBeenCalledWith(TENANT, 'report-1', {
      status: 'borrador',
      data: { lastMessageStatus: 'borrado' },
    });
    expect(result.status).toBe('borrador');
    expect(result.messageStatus).toBe('borrado');
  });
});
