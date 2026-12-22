// ADS-V2-D2-FECHAS · R2: el lote de términos se calcula con 30 días maduros y las conversiones recientes solo protegen.
// Ejecuta buildBatch, aggregateTerms, classify y buildProposals reales. Se simulan la base de datos (siempre vacía), las
// lecturas de la cuenta y sus términos, el guardado del lote y la IA. Cualquier intento de usar la red falla.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { aggregateTerms } from '@/lib/ads/term-rules';

type TermRow = Parameters<typeof aggregateTerms>[0][number];
type SavedProposal = {
  kind: string;
  text: string;
  matchType: string;
  termNorms: string[];
  cost: string;
  clicks: number;
  conversions: string;
  decision: string;
};
type BatchHeader = { tenantId: string; accountId: string; periodFrom: string; periodTo: string };
type SavedTerm = { termNorm: string };

const h = vi.hoisted(() => {
  // Base de datos vacía: cualquier consulta se puede encadenar y, al esperarla, devuelve cero filas.
  const emptyDb: unknown = new Proxy(function () {}, {
    get(_target, prop) {
      if (typeof prop === 'symbol') return undefined;
      if (prop === 'then') {
        return (ok: (rows: unknown) => unknown, ko: (e: unknown) => unknown) =>
          Promise.resolve(Object.assign([], { rows: [], rowCount: 0 })).then(ok, ko);
      }
      if (prop === 'transaction') return async (run: (tx: unknown) => unknown) => run(emptyDb);
      return emptyDb;
    },
    apply: () => emptyDb
  });

  return {
    emptyDb,
    store: { getAccount: vi.fn(), getSettingsRow: vi.fn() },
    findings: { coveredDaysByAccount: vi.fn() },
    terms: {
      termAccount: vi.fn(),
      termRows: vi.fn(),
      termStates: vi.fn(),
      matchSourcesOf: vi.fn(),
      campaignInfo: vi.fn(),
      campaignDaily: vi.fn(),
      recentProposals: vi.fn(),
      appliedProposals: vi.fn(),
      currentBatch: vi.fn(),
      commitBatch: vi.fn(),
      upsertTerms: vi.fn(),
      patchTermAccount: vi.fn(),
      updateBatch: vi.fn()
    },
    ai: { judgeGate: vi.fn(), similarities: vi.fn(), judgeMany: vi.fn() },
    fichaFor: vi.fn(),
    fetch: vi.fn()
  };
});

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db/drizzle', () => ({ db: h.emptyDb }));
vi.mock('@/lib/ads/store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ads/store')>()),
  ...h.store
}));
vi.mock('@/lib/ads/findings-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ads/findings-store')>()),
  ...h.findings
}));
vi.mock('@/lib/ads/term-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ads/term-store')>()),
  ...h.terms
}));
vi.mock('@/lib/ads/term-ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ads/term-ai')>()),
  ...h.ai
}));
vi.mock('@/lib/ads/audit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ads/audit')>()),
  fichaFor: h.fichaFor
}));

import { buildBatch } from '@/lib/ads/terms';

const TENANT = '00000000-0000-4000-8000-0000000000a1';
const ACCOUNT = '00000000-0000-4000-8000-0000000000b2';
const CAMPAIGN = '9001';

// En Madrid ya es 20 de junio (00:30), aunque en UTC siga siendo 19: la ventana sale de la fecha local de la cuenta.
const NOW = new Date('2026-06-19T22:30:00Z');
const FROM = '2026-05-19';
const TO = '2026-06-17';

const JOB_TERM = 'ofertas de empleo auxiliar';
const OTHER_JOB_TERM = 'bolsa de empleo recepcionista';

const termRow = (term: string, day: string, m: { cost: number; clicks: number; conversions?: number }): TermRow => ({
  day,
  campaignNativeId: CAMPAIGN,
  adGroupNativeId: '9101',
  termNorm: term,
  term,
  source: 'busqueda',
  status: 'NONE',
  impressions: m.clicks * 10,
  clicks: m.clicks,
  cost: m.cost,
  conversions: m.conversions ?? 0
});

let header: BatchHeader | null = null;
let proposals: SavedProposal[] = [];

const negativesFor = (term: string) => proposals.filter((p) => p.kind === 'negativa' && p.termNorms.includes(term));

/** Negativas del lote que impedirían mostrar anuncios en esa búsqueda, aunque se propusieran por otro término. */
const negativesBlocking = (term: string) =>
  proposals.filter(
    (p) => p.kind === 'negativa' && (p.termNorms.includes(term) || (p.matchType === 'EXACT' ? p.text === term : ` ${term} `.includes(` ${p.text} `)))
  );

const classifiedTerms = () => (h.terms.upsertTerms.mock.calls.flatMap(([rows]) => rows) as SavedTerm[]).map((r) => r.termNorm);

async function run(rows: TermRow[]) {
  h.terms.termRows.mockResolvedValue(rows);
  const result = await buildBatch(TENANT, ACCOUNT, { now: NOW });
  expect(result).toEqual({ batchId: 'batch-1', proposals: proposals.length });
  expect(h.terms.commitBatch).toHaveBeenCalledTimes(1);
}

function expectNoExternalCalls() {
  expect(h.ai.similarities).not.toHaveBeenCalled();
  expect(h.ai.judgeMany).not.toHaveBeenCalled();
  expect(h.fetch).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();
  header = null;
  proposals = [];

  h.fetch.mockRejectedValue(new Error('Red bloqueada en esta prueba'));
  vi.stubGlobal('fetch', h.fetch);

  h.store.getAccount.mockResolvedValue({
    id: ACCOUNT,
    tenantId: TENANT,
    clientId: null,
    customerId: '0000000000',
    name: 'Cuenta de prueba',
    simulated: true,
    timeZone: 'Europe/Madrid',
    currency: 'EUR'
  });
  h.store.getSettingsRow.mockResolvedValue({ tenantId: TENANT, authMode: 'sim', thresholds: {}, aiMonthlyCapUsd: '0' });
  h.findings.coveredDaysByAccount.mockResolvedValue(new Map());
  h.fichaFor.mockResolvedValue(null);

  h.ai.judgeGate.mockResolvedValue({ mode: 'apagado', reason: 'IA desactivada en la prueba' });
  h.ai.similarities.mockRejectedValue(new Error('Sin ficha no se piden similitudes'));
  h.ai.judgeMany.mockRejectedValue(new Error('El juez está apagado'));

  h.terms.termAccount.mockResolvedValue({
    tenantId: TENANT,
    accountId: ACCOUNT,
    lastOkAt: new Date('2026-06-19T06:00:00Z'),
    historyFrom: '2026-03-20',
    calibration: {},
    calibratedAt: null
  });
  h.terms.termStates.mockResolvedValue(new Map());
  h.terms.matchSourcesOf.mockResolvedValue(new Map());
  h.terms.campaignInfo.mockResolvedValue(new Map());
  h.terms.campaignDaily.mockResolvedValue([]);
  h.terms.recentProposals.mockResolvedValue([]);
  h.terms.appliedProposals.mockResolvedValue([]);
  h.terms.currentBatch.mockResolvedValue(null);
  h.terms.upsertTerms.mockResolvedValue(undefined);
  h.terms.patchTermAccount.mockResolvedValue(undefined);
  h.terms.updateBatch.mockResolvedValue(undefined);
  // Igual que el almacén: construye las filas dentro del guardado y devuelve lo que ha guardado.
  h.terms.commitBatch.mockImplementation(
    async (_tenant: string, _account: string, head: BatchHeader, _now: Date, build: (id: string, carried: never[]) => SavedProposal[]) => {
      header = head;
      proposals = build('batch-1', []);
      return { batchId: 'batch-1', rows: proposals };
    }
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildBatch: ventana madura del lote', () => {
  it('guarda 30 días que terminan en la fecha local de hoy menos 3', async () => {
    await run([termRow(JOB_TERM, TO, { cost: 20, clicks: 30 })]);

    expect(header).toMatchObject({ tenantId: TENANT, accountId: ACCOUNT, periodFrom: FROM, periodTo: TO });
    expect(h.terms.termRows.mock.calls[0]?.slice(0, 2)).toEqual([TENANT, ACCOUNT]);
    expectNoExternalCalls();
  });

  it('suma los dos extremos de la ventana y deja fuera los días contiguos', async () => {
    await run([
      termRow(JOB_TERM, '2026-05-18', { cost: 100, clicks: 100 }),
      termRow(JOB_TERM, FROM, { cost: 10, clicks: 20 }),
      termRow(JOB_TERM, TO, { cost: 20, clicks: 30 }),
      termRow(JOB_TERM, '2026-06-18', { cost: 200, clicks: 200 })
    ]);

    const negatives = negativesFor(JOB_TERM);
    expect(negatives).toHaveLength(1);
    expect(negatives[0]).toMatchObject({ cost: '30.00', clicks: 50, conversions: '0.0000', decision: 'pendiente' });
    expectNoExternalCalls();
  });
});

describe('buildBatch: conversiones recientes', () => {
  it.each(['2026-06-18', '2026-06-19'])('una conversión del %s, fuera de la ventana, evita que se proponga bloquear la búsqueda', async (recentDay) => {
    await run([
      termRow(JOB_TERM, '2026-06-10', { cost: 30, clicks: 50 }),
      termRow(JOB_TERM, recentDay, { cost: 1, clicks: 1, conversions: 1 }),
      // Control en el mismo lote: mismo gasto y sin conversión reciente.
      termRow(OTHER_JOB_TERM, '2026-06-10', { cost: 30, clicks: 50 }),
      termRow(OTHER_JOB_TERM, recentDay, { cost: 1, clicks: 1 })
    ]);

    // La conversión protege, pero no alarga el periodo del lote.
    expect(header).toMatchObject({ periodFrom: FROM, periodTo: TO });
    // Las dos búsquedas se han analizado: la primera no falta por haberse descartado antes.
    expect(classifiedTerms()).toEqual(expect.arrayContaining([JOB_TERM, OTHER_JOB_TERM]));
    expect(negativesBlocking(JOB_TERM)).toEqual([]);

    expect(negativesFor(OTHER_JOB_TERM)).toHaveLength(1);
    expect(negativesFor(OTHER_JOB_TERM)[0]).toMatchObject({ cost: '30.00', clicks: 50 });
    expectNoExternalCalls();
  });
});
