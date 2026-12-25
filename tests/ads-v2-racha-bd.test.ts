// Google Ads v2 · la cuenta sin conversiones con base de datos (24 dic 2026): se cierra con la primera conversión y la racha
// siguiente vuelve a avisar; hereda la fila, la tarea, los silencios y los descartes de la acción que ya estaba abierta.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsFindingResponses, adsFindings, adsTaskProposals, tenants, type AdsAccount } from '@/lib/db/schema';
import { applyRuleResults } from '@/lib/ads/findings';
import { pendingInterruptions } from '@/lib/ads/findings-store';
import { ruleMeasurementBroken, type AccountInput } from '@/lib/ads/finding-rules';
import { foto } from './ads-racha-fixture';
import { CALL, FORM } from './ads-senales-fixture';

const SLUG = 'ads-test-racha';
const HOY = '2026-11-25';
/** Primer día a cero de la cuenta: 7 días completos. */
const DESDE = '2026-11-18';

describe('racha sin conversiones (base de datos)', () => {
  let tid = '';
  let n = 0;
  const limpia = async () => { await db.delete(tenants).where(eq(tenants.slug, SLUG)); };
  const cuenta = async (): Promise<AdsAccount> => (await db.insert(adsAccounts).values({ tenantId: tid, customerId: String(9990000900 + ++n), name: `Racha ${n}`, status: 'ENABLED', tracked: true, accountType: 'contactos' }).returning())[0];
  const evalua = (acc: AdsAccount, a: AccountInput) => applyRuleResults(tid, acc, new Map([['medicion_rota' as const, ruleMeasurementBroken(a)]]), a.now);
  const filas = (acc: AdsAccount) => db.select().from(adsFindings).where(and(eq(adsFindings.tenantId, tid), eq(adsFindings.accountId, acc.id)));
  const vivas = async (acc: AdsAccount) => (await filas(acc)).filter((f) => f.status === 'abierto' || f.status === 'silenciado');
  /** Una fila de antes: la medición de una acción, en el parte. */
  const vieja = async (acc: AdsAccount, accion: string, over: Partial<typeof adsFindings.$inferInsert> = {}) => {
    const t = new Date('2026-11-19T10:00:00Z');
    const [f] = await db.insert(adsFindings).values({ tenantId: tid, accountId: acc.id, kind: 'medicion_rota', causeKey: `medicion:${acc.id}:${accion}`, channel: 'parte', title: 'Medición rota', evidence: { lines: [], data: { branch: 'cero', level: 'alarma' } }, episodeStartedAt: t, firstSeenAt: t, lastSeenAt: t, lastCheckedAt: t, ...over }).returning();
    return f;
  };
  const responde = (findingId: string, dia: string) => db.insert(adsFindingResponses).values({ tenantId: tid, findingId, response: 'posponer', createdAt: new Date(`${dia}T10:00:00Z`) });
  /** Formulario y llamadas, una al día cada uno, y la cuenta entera a cero desde `DESDE`. */
  const dos = (acc: AdsAccount) => foto(acc.id, HOY, (d) => (d >= DESDE ? 0 : 1), [FORM, CALL]);
  const LEJOS = new Date('2027-06-01T00:00:00Z');

  beforeAll(async () => {
    await limpia();
    tid = (await db.insert(tenants).values({ name: 'Prueba racha', slug: SLUG }).returning())[0].id;
  }, 60_000);
  afterAll(limpia);

  it('con poco volumen: se cierra al volver a convertir y la segunda racha es otro aviso', async () => {
    const acc = await cuenta();
    const conv = (d: string) => (d === '2026-10-06' || (d < '2026-09-16' && Date.parse(d) / 86_400_000 % 3 === 0) ? 1 : 0);
    await evalua(acc, foto(acc.id, '2026-10-06', conv));
    const [primera] = await vivas(acc);
    expect(primera).toMatchObject({ causeKey: `medicion:${acc.id}:cuenta`, channel: 'interrupcion', status: 'abierto' });
    await db.update(adsFindings).set({ notifyState: 'encolado', notifiedAt: new Date() }).where(eq(adsFindings.id, primera.id));
    await evalua(acc, foto(acc.id, '2026-10-09', conv));
    expect(await vivas(acc)).toEqual([]);
    await evalua(acc, foto(acc.id, '2026-11-06', conv));
    const [segunda] = await vivas(acc);
    expect(segunda.id).not.toBe(primera.id);
    expect(segunda.notifyState).toBeNull();
    expect((await pendingInterruptions(tid)).map((f) => f.id)).toContain(segunda.id);
    // Mientras dura, la misma fila.
    await evalua(acc, foto(acc.id, '2026-11-07', conv));
    expect((await vivas(acc)).map((f) => f.id)).toEqual([segunda.id]);
  }, 60_000);

  it('hereda la fila con tarea de una acción y cierra las demás: una racha, una tarea', async () => {
    const acc = await cuenta();
    const otra = await vieja(acc, FORM.resourceName);
    const con = await vieja(acc, CALL.resourceName, { episodeStartedAt: new Date('2026-11-20T10:00:00Z') });
    await db.insert(adsTaskProposals).values({ tenantId: tid, findingId: con.id, accountId: acc.id, kind: 'medicion_rota', causeKey: con.causeKey, mode: 'aprobacion' });
    expect(await evalua(acc, dos(acc))).toMatchObject({ opened: 0, updated: 1, resolved: 1 });
    expect(await vivas(acc)).toMatchObject([{ id: con.id, causeKey: `medicion:${acc.id}:cuenta`, channel: 'interrupcion', notifyState: null }]);
    expect((await filas(acc)).find((f) => f.id === otra.id)?.status).toBe('resuelto');
    const [p] = await db.select().from(adsTaskProposals).where(eq(adsTaskProposals.findingId, con.id));
    expect(p.causeKey).toBe(`medicion:${acc.id}:cuenta`);
  }, 60_000);

  /** La cuenta con una sola acción principal, a cero desde `DESDE`. */
  const una = (acc: AdsAccount) => foto(acc.id, HOY, (d) => (d >= DESDE ? 0 : 1));

  it('un silencio se conserva si se pidió en esta racha y sobre todas las acciones; si no, la cuenta avisa', async () => {
    for (const [acciones, dia, estado] of [[[FORM], '2026-11-20', 'silenciado'], [[FORM], '2026-11-10', 'abierto'], [[FORM, CALL], '2026-11-20', 'silenciado']] as const) {
      const acc = await cuenta();
      for (const x of acciones) await responde((await vieja(acc, x.resourceName, { status: 'silenciado', silencedUntil: LEJOS })).id, dia);
      await evalua(acc, acciones.length === 1 ? una(acc) : dos(acc));
      expect(await vivas(acc)).toMatchObject([{ status: estado, causeKey: `medicion:${acc.id}:cuenta` }]);
    }
    // Pospuesto el formulario, pero las llamadas también están a cero: es otra cosa.
    const acc = await cuenta();
    const f = await vieja(acc, FORM.resourceName, { status: 'silenciado', silencedUntil: LEJOS });
    await responde(f.id, '2026-11-20');
    await evalua(acc, dos(acc));
    expect(await vivas(acc)).toMatchObject([{ id: f.id, status: 'abierto', causeKey: `medicion:${acc.id}:cuenta` }]);
  }, 60_000);

  it('«no es un problema» sobre una acción no tapa la cuenta entera, ni uno antiguo la racha de ahora', async () => {
    const descarta = (acc: AdsAccount, dia: string, accion: string = FORM.resourceName) => vieja(acc, accion, { status: 'descartado', silencedUntil: LEJOS, resolvedAt: new Date(`${dia}T10:00:00Z`) });
    for (const dia of ['2026-11-20', '2026-11-10']) {
      const acc = await cuenta();
      await descarta(acc, dia);
      await evalua(acc, dos(acc));
      expect(await vivas(acc), dia).toHaveLength(1);
    }
    // Descartadas las dos en esta racha, ya se ha respondido a todo.
    const ambas = await cuenta();
    for (const x of [FORM, CALL]) await descarta(ambas, '2026-11-20', x.resourceName);
    await evalua(ambas, dos(ambas));
    expect(await vivas(ambas)).toEqual([]);
    // Con una sola acción es el mismo cero: vale el de esta racha, no el de una anterior.
    for (const [dia, abiertas] of [['2026-11-20', 0], ['2026-11-10', 1]] as const) {
      const sola = await cuenta();
      await descarta(sola, dia);
      await evalua(sola, una(sola));
      expect(await vivas(sola), dia).toHaveLength(abiertas);
    }
  }, 60_000);

  it('la respuesta dada al propio aviso de la cuenta se respeta, aunque sea anterior', async () => {
    const acc = await cuenta();
    await vieja(acc, 'cuenta', { status: 'descartado', silencedUntil: LEJOS, resolvedAt: new Date('2026-11-10T10:00:00Z') });
    await evalua(acc, dos(acc));
    expect(await vivas(acc)).toEqual([]);
  }, 60_000);
});
