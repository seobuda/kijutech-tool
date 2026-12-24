// ADS-17-TRANSQA (17 dic 2026): las claves de la foto del motor están registradas en queries.ts, sin cast, y cuentan en el
// cupo como lecturas previas a una escritura. Datos sintéticos; `runQuery` está simulado (ni red ni base de datos).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const runQueryMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ads/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/ads/client')>();
  return { ...real, runQuery: runQueryMock };
});

import { AdsApiError, type AdsConnection } from '@/lib/ads/client';
import type { ExecActor, ExecScope } from '@/lib/ads/execution/contract';
import { kindForQuery, KIND_CLASS } from '@/lib/ads/quota';
import { EXEC_SNAPSHOT_QUERY_KEYS, execq, isExecSnapshotQueryKey, type AdsQuery } from '@/lib/ads/queries';
import { SNAPSHOT_GAQL, SNAPSHOT_PARTS } from '@/lib/ads/transport';
import { liveSnapshotReader, readExecSnapshot, type OwnedAccount } from '@/lib/ads/transport/server';

const CID = '1234567890';
const scope: ExecScope = { tenantId: 't-kiju', clientId: 'c-1', accountId: 'a-1', customerId: CID };
const human: ExecActor = { kind: 'humano', userId: 7, tenantId: 't-kiju', permissions: { edit: true, admin: false } };
const account: OwnedAccount = { id: 'a-1', tenantId: 't-kiju', clientId: 'c-1', customerId: CID, simulated: false, tracked: true };
const conn = (over: Partial<AdsConnection> = {}): AdsConnection => ({
  tenantId: 't-kiju',
  mode: 'oauth',
  mccId: '9999999999',
  apiVersion: 'v26',
  key: null,
  developerToken: null,
  dailyOpsBudget: 1000,
  ...over
});
const allQueries = () => [SNAPSHOT_GAQL.customer(), SNAPSHOT_GAQL.campaigns(), SNAPSHOT_GAQL.campaigns(['11', '12']), SNAPSHOT_GAQL.budgets(['21']), SNAPSHOT_GAQL.criteria(), SNAPSHOT_GAQL.adGroups(['11']), SNAPSHOT_GAQL.conversionActions()];

beforeEach(() => {
  runQueryMock.mockReset();
  runQueryMock.mockResolvedValue([]);
});

describe('registro de claves de la foto (queries.ts)', () => {
  it('cada parte de la foto tiene su clave registrada, y no hay claves de más', () => {
    const fromSnapshot = new Set(allQueries().map((q) => q.key));
    expect(SNAPSHOT_PARTS.map((p) => `exec_snapshot_${p}`).sort()).toEqual([...EXEC_SNAPSHOT_QUERY_KEYS].sort());
    for (const k of fromSnapshot) expect(isExecSnapshotQueryKey(k)).toBe(true);
    expect(new Set(EXEC_SNAPSHOT_QUERY_KEYS).size).toBe(EXEC_SNAPSHOT_QUERY_KEYS.length);
  });

  it('rechaza claves no registradas o con forma rara', () => {
    for (const k of ['exec_snapshot_x', 'write_campaigns', 'campaigns', '', 'EXEC_SNAPSHOT_CUSTOMER', null, undefined, 3, {}]) expect(isExecSnapshotQueryKey(k)).toBe(false);
  });

  it('execq construye una lectura limpia, sin parámetros', () => {
    const q: AdsQuery = execq('exec_snapshot_customer', '  SELECT customer.id\n   FROM customer  LIMIT 1 ');
    expect(q).toEqual({ key: 'exec_snapshot_customer', gaql: 'SELECT customer.id FROM customer LIMIT 1', params: {} });
  });

  it('execq solo admite un SELECT de una clave conocida', () => {
    expect(() => execq('exec_snapshot_otra' as never, 'SELECT customer.id FROM customer')).toThrow(/no registrada/);
    expect(() => execq('exec_snapshot_customer', 'customer.id FROM customer')).toThrow(/SELECT/);
    expect(() => execq('exec_snapshot_customer', 'SELECT customer.id FROM customer; SELECT 1')).toThrow(/SELECT/);
    expect(() => execq('exec_snapshot_customer', '')).toThrow(/SELECT/);
    expect(() => execq('exec_snapshot_customer', null as never)).toThrow(/SELECT/);
  });

  it('todas las consultas reales de la foto pasan por execq sin cambiar el texto', () => {
    for (const s of allQueries()) expect(execq(s.key, s.gaql).gaql).toBe(s.gaql);
  });

  it('server.ts ya no usa el cast y comprueba la exhaustividad en tipos', () => {
    const src = readFileSync(path.join(process.cwd(), 'lib/ads/transport/server.ts'), 'utf8');
    expect(src).not.toMatch(/as unknown as QueryKey/);
    expect(src).toMatch(/SameKeys<SnapshotQuery\['key'\], ExecSnapshotQueryKey>/);
    expect(src).toMatch(/^import 'server-only';/);
  });

  it('las claves de la foto no entran en la sonda de compatibilidad (QueryKey se mantiene)', () => {
    const src = readFileSync(path.join(process.cwd(), 'lib/ads/compat.ts'), 'utf8');
    expect(src).not.toMatch(/exec_snapshot_/);
  });
});

describe('liveSnapshotReader: cuenta como lectura previa a una escritura', () => {
  it('cada parte llama a runQuery con la clave registrada, la cuenta del ámbito y el tipo de cupo «escritura»', async () => {
    const reader = liveSnapshotReader(conn(), scope, { now: new Date('2026-12-17T10:00:00Z') });
    expect(reader.live).toBe(true);
    for (const s of allQueries()) await reader.run(s);
    expect(runQueryMock).toHaveBeenCalledTimes(allQueries().length);
    for (const [i, s] of allQueries().entries()) {
      const [c, customerId, query, opts] = runQueryMock.mock.calls[i];
      expect(c.tenantId).toBe('t-kiju');
      expect(customerId).toBe(CID);
      expect(query).toEqual({ key: s.key, gaql: s.gaql, params: {} });
      expect(opts.kind).toBe('escritura');
      expect(opts.person).toBe(true); // el cortacircuitos del cupo no frena lo de una persona
      expect(KIND_CLASS[opts.kind as keyof typeof KIND_CLASS]).toBe(KIND_CLASS[kindForQuery('write_campaigns')]);
    }
  });

  it('nunca usa la vía de escritura del cliente (solo runQuery)', () => {
    const src = readFileSync(path.join(process.cwd(), 'lib/ads/transport/server.ts'), 'utf8');
    expect(src).not.toMatch(/runMutate\s*\(/);
  });

  it('rechaza una consulta con clave forjada o texto que no es lectura, sin gastar cupo', async () => {
    const reader = liveSnapshotReader(conn(), scope);
    const forged = [
      { key: 'write_campaigns', part: 'customer', gaql: 'SELECT campaign.id FROM campaign' },
      { key: 'exec_snapshot_customer', part: 'customer', gaql: 'MUTATE campaign' },
      { key: 'exec_snapshot_customer', part: 'customer', gaql: 'SELECT customer.id FROM customer; DROP' }
    ];
    for (const f of forged) {
      const err = await reader.run(f as never).catch((e) => e);
      expect(err).toBeInstanceOf(AdsApiError);
      expect(err.userMessage).toBe('Consulta de la foto no reconocida.');
    }
    expect(await reader.run(null as never).catch((e) => e)).toBeInstanceOf(AdsApiError);
    expect(runQueryMock).not.toHaveBeenCalled();
  });

  it('aislamiento: conexión de otra organización o simulada → no lee nada', async () => {
    const other = await liveSnapshotReader(conn({ tenantId: 't-otro' }), scope).run(SNAPSHOT_GAQL.customer()).catch((e) => e);
    expect(other).toBeInstanceOf(AdsApiError);
    expect(other.userMessage).toMatch(/otra organización/);
    const sim = liveSnapshotReader(conn({ mode: 'sim' }), scope);
    expect(sim.live).toBe(false);
    expect(await sim.run(SNAPSHOT_GAQL.customer()).catch((e) => e)).toBeInstanceOf(AdsApiError);
    expect(runQueryMock).not.toHaveBeenCalled();
  });

  it('readExecSnapshot con el lector vivo: permiso y cliente se comprueban antes de leer', async () => {
    const reader = liveSnapshotReader(conn(), scope);
    const now = new Date('2026-12-17T10:00:00Z');
    const noEdit = await readExecSnapshot({ actor: { ...human, permissions: { edit: false, admin: true } }, scope, account, reader, now });
    expect(noEdit).toMatchObject({ ok: false, code: 'permiso' });
    const otherClient = await readExecSnapshot({ actor: human, scope, account: { ...account, clientId: 'c-2' }, reader, now });
    expect(otherClient).toMatchObject({ ok: false, code: 'permiso' });
    expect(runQueryMock).not.toHaveBeenCalled();
  });

  it('un error del cliente llega limpio, sin correos ni teléfonos', async () => {
    runQueryMock.mockRejectedValue(new AdsApiError('auth', 'Fallo para persona@example.com tel. +34 600 000 000'));
    const r = await readExecSnapshot({ actor: human, scope, account, reader: liveSnapshotReader(conn(), scope), now: new Date('2026-12-17T10:00:00Z') });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.code).toBe('lectura');
    expect(r.error).not.toMatch(/persona@example\.com|600 000 000/);
    expect(runQueryMock).toHaveBeenCalledTimes(1);
  });
});
