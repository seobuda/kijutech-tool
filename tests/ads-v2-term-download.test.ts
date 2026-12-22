import { beforeEach, describe, expect, it, vi } from 'vitest';

// ADS-V2-D2-FECHAS · descarga de términos: 92 días cerrados para tener 90 maduros. Sin red, base de datos ni datos reales.
const h = vi.hoisted(() => ({
  runQuery: vi.fn(),
  connectionFor: vi.fn(),
  getAccount: vi.fn(),
  termAccount: vi.fn(),
  patchTermAccount: vi.fn(),
  replaceTermDays: vi.fn(),
  setMatchSources: vi.fn(),
  purgeTermDays: vi.fn(),
  saveAuditData: vi.fn(),
  auditDataRows: vi.fn(),
  thresholdsOf: vi.fn(),
  applyRuleResults: vi.fn(),
  judgeTerms: vi.fn(),
  reportError: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/ads/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ads/client')>()),
  runQuery: h.runQuery,
}));
vi.mock('@/lib/ads/settings', () => ({ connectionFor: h.connectionFor }));
vi.mock('@/lib/ads/store', () => ({ getAccount: h.getAccount }));
vi.mock('@/lib/ads/term-store', () => ({
  termAccount: h.termAccount,
  patchTermAccount: h.patchTermAccount,
  replaceTermDays: h.replaceTermDays,
  setMatchSources: h.setMatchSources,
  purgeTermDays: h.purgeTermDays,
}));
vi.mock('@/lib/ads/audit-store', () => ({ saveAuditData: h.saveAuditData, auditDataRows: h.auditDataRows }));
vi.mock('@/lib/ads/audit', () => ({ fichaFor: vi.fn() }));
vi.mock('@/lib/ads/findings', () => ({ thresholdsOf: h.thresholdsOf, applyRuleResults: h.applyRuleResults }));
vi.mock('@/lib/ads/findings-store', () => ({}));
vi.mock('@/lib/ads/write-store', () => ({ inflightProposalIds: vi.fn(), ourResources: vi.fn() }));
vi.mock('@/lib/ads/term-ai', () => ({
  JUDGE_MODEL: 'modelo-de-prueba',
  judgeGate: vi.fn(),
  judgeTerms: h.judgeTerms,
  relativeSimHigh: vi.fn(),
  similarities: vi.fn(),
}));
vi.mock('@/lib/core/errors', () => ({ reportError: h.reportError }));

import { AdsApiError } from '@/lib/ads/client';
import { TQ } from '@/lib/ads/term-queries';
import { syncTerms, termDownloadRange } from '@/lib/ads/terms';

const TODAY = '2026-07-20';
const YESTERDAY = '2026-07-19';
const FLOOR = '2026-04-19'; // hoy − 92
const OLD_FLOOR = '2026-04-21'; // hoy − 90, la ventana anterior
const NOW = new Date('2026-07-20T10:00:00Z');
const TENANT = 'tenant-prueba';
const ACCOUNT = 'cuenta-prueba';

describe('termDownloadRange', () => {
  it('la primera descarga pide 92 días cerrados, hasta ayer', () => {
    const expected = { from: FLOOR, to: YESTERDAY };
    expect(termDownloadRange(TODAY)).toEqual(expected);
    expect(termDownloadRange(TODAY, null)).toEqual(expected);
    expect(termDownloadRange(TODAY, { lastDataDate: null, historyFrom: null })).toEqual(expected);
    const days = (Date.parse(expected.to) - Date.parse(expected.from)) / 86_400_000 + 1;
    expect(days).toBe(92);
  });

  it('una cuenta descargada con la ventana antigua de 90 días se amplía a 92', () => {
    expect(termDownloadRange(TODAY, { lastDataDate: YESTERDAY, historyFrom: OLD_FLOOR })).toEqual({ from: FLOOR, to: YESTERDAY });
  });

  it('con último dato pero sin inicio de histórico conocido, también se amplía', () => {
    expect(termDownloadRange(TODAY, { lastDataDate: YESTERDAY, historyFrom: null })).toEqual({ from: FLOOR, to: YESTERDAY });
  });

  it('una cuenta ya ampliada solo refresca los 4 últimos días cerrados', () => {
    expect(termDownloadRange(TODAY, { lastDataDate: YESTERDAY, historyFrom: FLOOR })).toEqual({ from: '2026-07-16', to: YESTERDAY });
  });

  it('un histórico de 400 días no provoca otra descarga larga', () => {
    expect(termDownloadRange(TODAY, { lastDataDate: YESTERDAY, historyFrom: '2025-06-15' })).toEqual({ from: '2026-07-16', to: YESTERDAY });
  });

  it('tras un fallo largo recupera desde el último dato, sin recortar a 92 días', () => {
    const expected = { from: '2026-01-07', to: YESTERDAY };
    expect(termDownloadRange(TODAY, { lastDataDate: '2026-01-10', historyFrom: '2025-12-01' })).toEqual(expected);
    expect(termDownloadRange(TODAY, { lastDataDate: '2026-01-10', historyFrom: null })).toEqual(expected);
  });
});

describe('syncTerms · histórico descargado', () => {
  const stateWith = (historyFrom: string | null, lastDataDate: string | null = YESTERDAY) => ({
    historyFrom,
    lastDataDate,
    lastAttemptAt: null,
    lastOkAt: null,
    extraOkAt: {},
    extraErrors: {},
    consecutiveFailures: 0,
  });
  const patches = () => h.patchTermAccount.mock.calls.map((c) => c[2] as Record<string, unknown>);
  const refresh = () => syncTerms(TENANT, ACCOUNT, { now: NOW, readOnlyRefresh: true });
  const expectHistoryUntouched = () => {
    for (const p of patches()) {
      expect(p).not.toHaveProperty('historyFrom');
      expect(p).not.toHaveProperty('lastDataDate');
    }
  };

  beforeEach(() => {
    vi.resetAllMocks();
    h.connectionFor.mockResolvedValue({ conn: {}, row: { authMode: 'sim' } });
    h.getAccount.mockResolvedValue({ id: ACCOUNT, customerId: '0000000000', tracked: true, simulated: true, timeZone: 'Europe/Madrid' });
    h.termAccount.mockResolvedValue(stateWith(OLD_FLOOR));
    h.replaceTermDays.mockResolvedValue(0);
    h.runQuery.mockResolvedValue([]);
  });

  it('al ir bien, descarga el tramo ampliado y guarda el nuevo inicio', async () => {
    const r = await refresh();
    expect(r).toMatchObject({ from: FLOOR, to: YESTERDAY });
    expect(h.replaceTermDays).toHaveBeenCalledWith(TENANT, ACCOUNT, 'busqueda', FLOOR, YESTERDAY, []);
    expect(h.replaceTermDays).toHaveBeenCalledWith(TENANT, ACCOUNT, 'pmax', FLOOR, YESTERDAY, []);
    expect(h.patchTermAccount).toHaveBeenLastCalledWith(
      TENANT,
      ACCOUNT,
      expect.objectContaining({ historyFrom: FLOOR, lastDataDate: YESTERDAY, lastError: null, consecutiveFailures: 0 }),
    );
  });

  it('un refresco corto conserva el histórico anterior, más antiguo', async () => {
    h.termAccount.mockResolvedValue(stateWith('2025-06-15'));
    expect(await refresh()).toMatchObject({ from: '2026-07-16', to: YESTERDAY });
    expect(patches().at(-1)).toMatchObject({ historyFrom: '2025-06-15', lastDataDate: YESTERDAY });
  });

  it('si falla la descarga principal, anota el fallo y no amplía el histórico', async () => {
    const failure = new Error('fallo simulado');
    h.runQuery.mockRejectedValueOnce(failure);
    await expect(refresh()).rejects.toBe(failure);
    expect(h.runQuery).toHaveBeenCalledTimes(1);
    expect(h.replaceTermDays).not.toHaveBeenCalled();
    expect(h.purgeTermDays).not.toHaveBeenCalled();
    expect(h.reportError).toHaveBeenCalledTimes(1);
    expect(patches().at(-1)).toMatchObject({ consecutiveFailures: 1 });
    expectHistoryUntouched();
  });

  it('si se agota el cupo, se salta la cuenta y no amplía el histórico', async () => {
    h.runQuery.mockRejectedValueOnce(new AdsApiError('cupo_dia', 'cupo agotado'));
    expect(await refresh()).toEqual({ skipped: 'cupo agotado' });
    expect(h.runQuery).toHaveBeenCalledTimes(1);
    expect(h.replaceTermDays).not.toHaveBeenCalled();
    expectHistoryUntouched();
  });

  it('un fallo de PMax queda en sus propios errores y no impide guardar el histórico principal', async () => {
    h.runQuery.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('fallo simulado de PMax'));
    await refresh();
    expect(patches().at(-1)).toMatchObject({ historyFrom: FLOOR, extraErrors: { pmax: expect.any(String) } });
  });

  describe('cobertura propia de PMax, con la principal ya en 92 días', () => {
    const SHORT = '2026-07-16';
    const PREVIOUS_OK = '2026-07-18T10:00:00.000Z';
    const pmaxState = (extraOkAt: Record<string, string>, extraErrors: Record<string, string>) => ({ ...stateWith(FLOOR), extraOkAt, extraErrors });
    const expectRanges = (pmaxFrom: string) => {
      expect(h.replaceTermDays).toHaveBeenCalledWith(TENANT, ACCOUNT, 'busqueda', SHORT, YESTERDAY, []);
      expect(h.replaceTermDays).toHaveBeenCalledWith(TENANT, ACCOUNT, 'pmax', pmaxFrom, YESTERDAY, []);
      expect(JSON.stringify(h.runQuery.mock.calls[1]?.[2])).toBe(JSON.stringify(TQ.pmax(pmaxFrom, YESTERDAY)));
    };

    it('tras un error de PMax recupera 92 días, borra el error y el siguiente refresco es corto', async () => {
      h.termAccount.mockResolvedValue(pmaxState({ pmax: PREVIOUS_OK }, { pmax: 'fallo anterior' }));
      await refresh();
      expectRanges(FLOOR);
      const saved = patches().at(-1) as { extraOkAt: Record<string, string>; extraErrors: Record<string, string> };
      expect(saved.extraOkAt.pmax).toBe(NOW.toISOString());
      expect(saved.extraErrors).not.toHaveProperty('pmax');

      h.runQuery.mockClear();
      h.replaceTermDays.mockClear();
      h.termAccount.mockResolvedValue(pmaxState(saved.extraOkAt, saved.extraErrors));
      await refresh();
      expectRanges(SHORT);
    });

    it('si PMax se queda sin cupo, lo deja pendiente y el siguiente intento recupera 92 días', async () => {
      type Saved = { extraOkAt: Record<string, string>; extraErrors: Record<string, string> };
      h.termAccount.mockResolvedValue(pmaxState({ pmax: PREVIOUS_OK }, {}));
      h.runQuery.mockResolvedValueOnce([]).mockRejectedValueOnce(new AdsApiError('cupo_dia', 'cupo agotado'));
      expect(await refresh()).toMatchObject({ from: SHORT, to: YESTERDAY, pmax: 'cupo' });
      expect(h.replaceTermDays).toHaveBeenCalledTimes(1);
      expect(patches().at(-1)).toMatchObject({
        historyFrom: FLOOR,
        lastDataDate: YESTERDAY,
        lastError: null,
        extraOkAt: { pmax: PREVIOUS_OK },
        extraErrors: { pmax: expect.any(String) },
      });
      const pending = patches().at(-1) as Saved;

      h.runQuery.mockClear();
      h.replaceTermDays.mockClear();
      h.termAccount.mockResolvedValue(pmaxState(pending.extraOkAt, pending.extraErrors));
      await refresh();
      expectRanges(FLOOR);
      const recovered = patches().at(-1) as Saved;
      expect(recovered.extraOkAt.pmax).toBe(NOW.toISOString());
      expect(recovered.extraErrors).not.toHaveProperty('pmax');
    });

    it('sin ningún éxito conocido de PMax pide 92 días', async () => {
      h.termAccount.mockResolvedValue(pmaxState({}, {}));
      await refresh();
      expectRanges(FLOOR);
    });

    it('si PMax vuelve a fallar, conserva la descarga principal y deja el error pendiente', async () => {
      h.termAccount.mockResolvedValue(pmaxState({ pmax: PREVIOUS_OK }, { pmax: 'fallo anterior' }));
      h.runQuery.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('fallo simulado de PMax'));
      expect(await refresh()).toMatchObject({ from: SHORT, to: YESTERDAY });
      expect(h.replaceTermDays).toHaveBeenCalledTimes(1);
      expect(patches().at(-1)).toMatchObject({
        historyFrom: FLOOR,
        lastDataDate: YESTERDAY,
        lastError: null,
        extraOkAt: { pmax: PREVIOUS_OK },
        extraErrors: { pmax: expect.any(String) },
      });
    });
  });

  it('readOnlyRefresh no evalúa ni construye lote, ni siquiera con forceBatch', async () => {
    const r = await syncTerms(TENANT, ACCOUNT, { now: NOW, readOnlyRefresh: true, forceBatch: true });
    expect(r).toMatchObject({ applied: 0, batch: null, finding9: 'sin evaluación' });
    expect(h.termAccount).toHaveBeenCalledTimes(1);
    expect(h.thresholdsOf).not.toHaveBeenCalled();
    expect(h.applyRuleResults).not.toHaveBeenCalled();
    expect(h.judgeTerms).not.toHaveBeenCalled();
  });
});
