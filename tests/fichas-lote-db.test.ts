// Lote «Completar fichas desde internet» contra la base de datos (16 dic 2026), en cuentas de pruebas propias y con
// investigaciones ya «terminadas» escritas a mano en `jobs` (no se llama a ninguna IA, a ClickUp ni a la web; ningún
// trabajador ejecuta lo encolado). Comprueba de extremo a extremo: solo huecos con fuente leída, datos sensibles para
// revisar, idempotencia, edición concurrente de una persona, cancelación serializada (nada se escribe ni se encola
// después), errores parciales que no figuran como aplicados y aislamiento entre cuentas.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clientLocations, clientMemory, clients, jobs, opsSettings, tenants, users } from '@/lib/db/schema';
import { RESEARCH_JOB_KIND } from '@/lib/operaciones/client-research';
import { BATCH_JOB, batchDepsFor, cancelBatch, launchChild, runBatchStep, settleChild, type ChildRow, type Outcome } from '@/lib/operaciones/client-batch';
import type { BatchPayload } from '@/lib/operaciones/client-batch-rules';
import { matchGapLocation } from '@/lib/core/clients';

const SLUG = 'seg-test-fichas-lote';
const SLUG2 = 'seg-test-fichas-lote-otra';
const SITE = 'https://gimnasioprueba.example';
const page = (p: string) => `${SITE}${p}`;
let T = '';
let T2 = '';
let U = 0;
let n = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function cleanup() {
  for (const slug of [SLUG, SLUG2]) {
    const [t] = await db.select().from(tenants).where(eq(tenants.slug, slug));
    if (!t) continue;
    await db.delete(jobs).where(eq(jobs.tenantId, t.id));
    await db.delete(opsSettings).where(eq(opsSettings.tenantId, t.id));
    await db.delete(clients).where(eq(clients.tenantId, t.id));
    await db.delete(users).where(eq(users.tenantId, t.id));
    await db.delete(tenants).where(eq(tenants.id, t.id));
  }
}

/** Ficha nueva con su web (la identidad sale de «la web que ya tenía la ficha»). */
async function newClient(tenantId: string, over: Partial<typeof clients.$inferInsert> = {}): Promise<string> {
  const [c] = await db.insert(clients).values({ tenantId, name: `Gimnasio Prueba ${++n}`, status: 'activo', ...over }).returning();
  await db.insert(clientAssets).values({ tenantId, clientId: c.id, kind: 'web', value: SITE, isPrimary: true });
  return c.id;
}

const result = (over: Record<string, unknown> = {}) => ({
  input: {},
  identidad: { confirmada: true, web_oficial: `${SITE}/`, motivo: 'La web de la ficha' },
  procedencia: {},
  leidas: [page('/quienes'), page('/aviso-legal'), page('/contacto'), page('/')],
  google: [],
  dudas: [],
  costUsd: 0.3,
  ...over
});

async function finished(tenantId: string, clientId: string, loteId: string, res: Record<string, unknown>): Promise<ChildRow> {
  const [j] = await db
    .insert(jobs)
    .values({ tenantId, kind: RESEARCH_JOB_KIND, scopeType: 'cliente', scopeId: clientId, payload: { clientId, actor: 'Prueba', lote: loteId }, status: 'hecho', result: res, finishedAt: new Date() })
    .returning();
  return { id: j.id, clientId, status: 'hecho', result: res, lastError: null };
}

async function openBatch(tenantId: string, p: BatchPayload) {
  await db.insert(jobs).values({ tenantId, kind: BATCH_JOB, scopeType: 'cuenta', payload: p, status: 'pendiente', runAt: new Date(Date.now() + 3600_000) });
}

const payload = (loteId: string, clientIds: string[]): BatchPayload => ({ loteId, clientIds, actor: 'Prueba', userId: U, maxUsd: 2, skipped: {}, step: 0, startedAt: new Date().toISOString() });
const lote = () => crypto.randomUUID();
const clientRow = async (id: string) => (await db.select().from(clients).where(eq(clients.id, id)))[0];
const jobResult = async (id: string) => ((await db.select({ r: jobs.result }).from(jobs).where(eq(jobs.id, id)))[0]?.r ?? {}) as Record<string, unknown>;
const memories = async (clientId: string) => db.select().from(clientMemory).where(eq(clientMemory.clientId, clientId));

describe('Lote de fichas contra la base de datos', () => {
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Pruebas lote fichas', slug: SLUG }).returning();
    const [t2] = await db.insert(tenants).values({ name: 'Pruebas lote fichas (otra cuenta)', slug: SLUG2 }).returning();
    T = t.id;
    T2 = t2.id;
    const [u] = await db.insert(users).values({ tenantId: T, name: 'Admin prueba', email: `${SLUG}@kijutech.test`, passwordHash: 'x' }).returning();
    U = u.id;
  });
  afterAll(cleanup);

  it('solo rellena huecos con fuente LEÍDA; lo sensible queda para revisar; pasarla dos veces no duplica nada', async () => {
    const c = await newClient(T, { business: 'Escrito a mano', notes: 'Nota de una persona' });
    const L = lote();
    const row = await finished(
      T,
      c,
      L,
      result({
        input: {
          sector: 'Fitness',
          negocio: 'Texto de la IA',
          descripcion: 'Resumen de la IA',
          publico: 'Adultos',
          cif: 'B12345678',
          notas: 'Nota inventada',
          locales: [{ nombre: 'Sede', direccion: 'C/ Mayor 1', telefono: '938000000' }],
          activos: [{ tipo: 'instagram', url: 'https://instagram.com/gimnasioprueba' }]
        },
        procedencia: { sector: page('/quienes'), negocio: page('/quienes'), descripcion: page('/no-leida'), publico: page('/quienes'), cif: page('/aviso-legal'), locales: page('/contacto'), activos: page('/') }
      })
    );
    expect(await settleChild(T, payload(L, [c]), row)).toBe('aplicada');
    const after = await clientRow(c);
    expect(after).toMatchObject({ sector: 'Fitness', audience: 'Adultos', business: 'Escrito a mano', notes: 'Nota de una persona', taxId: null });
    expect(after.summary ?? '').toBe('');
    const locs = await db.select().from(clientLocations).where(eq(clientLocations.clientId, c));
    expect(locs).toHaveLength(1);
    expect(locs[0]).toMatchObject({ name: 'Sede', isPrimary: true });
    const assets = await db.select().from(clientAssets).where(eq(clientAssets.clientId, c));
    expect(assets.map((a) => [a.kind, a.isPrimary]).sort()).toEqual([
      ['instagram', true],
      ['web', true]
    ]);
    expect(assets.every((a) => a.emailDomain === null)).toBe(true);
    expect(await memories(c)).toHaveLength(1);
    const r = await jobResult(row.id);
    expect(r.lote_estado).toBe('aplicada');
    // Quedan el CIF y el resumen sin fuente leída: la investigación sigue visible en la ficha para revisarla a mano. Las
    // notas no (la ficha ya tenía notas escritas por una persona: no es un hueco).
    expect(r.visto).toBeUndefined();
    const pendiente = (r.lote_detalle as { pendiente: string[] }).pendiente;
    expect(pendiente).toEqual(expect.arrayContaining(['CIF', 'Resumen']));
    expect(pendiente).not.toContain('Notas');
    // Idempotente: otra vuelta (o un reintento) no vuelve a escribir.
    expect(await settleChild(T, payload(L, [c]), row)).toBe('aplicada');
    expect(await memories(c)).toHaveLength(1);
    expect(await db.select().from(clientLocations).where(eq(clientLocations.clientId, c))).toHaveLength(1);
  });

  it('edición concurrente: si una persona rellena el mismo campo a la vez, el lote espera y no lo pisa', async () => {
    const c = await newClient(T);
    const L = lote();
    const row = await finished(T, c, L, result({ input: { descripcion: 'Resumen de la IA' }, procedencia: { descripcion: page('/quienes') } }));
    let settle!: Promise<Outcome>;
    await db.transaction(async (tx) => {
      await tx.update(clients).set({ summary: 'Escrito por una persona a la vez' }).where(eq(clients.id, c));
      settle = settleChild(T, payload(L, [c]), row);
      await sleep(300);
    });
    expect(await settle).toBe('sin_cambios');
    expect((await clientRow(c)).summary).toBe('Escrito por una persona a la vez');
    expect(await memories(c)).toHaveLength(0);
    const r = await jobResult(row.id);
    expect(r).toMatchObject({ lote_estado: 'sin_cambios', visto: true });
  });

  it('un error a medias deshace TODO y no figura como aplicado', async () => {
    const c = await newClient(T);
    const L = lote();
    const row = await finished(
      T,
      c,
      L,
      result({ input: { sector: 'Fitness', locales: [{ nombre: 'Sede', horario: 'password: 1234' }] }, procedencia: { sector: page('/quienes'), locales: page('/contacto') } })
    );
    await expect(settleChild(T, payload(L, [c]), row)).rejects.toThrow();
    expect(await batchDepsFor(T).settle(payload(L, [c]), row)).toBe('fallida');
    expect((await clientRow(c)).sector ?? '').toBe('');
    expect(await db.select().from(clientLocations).where(eq(clientLocations.clientId, c))).toHaveLength(0);
    expect(await memories(c)).toHaveLength(0);
    const r = await jobResult(row.id);
    expect(r.lote_estado).toBe('fallida');
    expect(String((r.lote_detalle as { motivo: string }).motivo)).toMatch(/no se cambió nada/);
  });

  it('encolar es idempotente: la misma ficha no se paga dos veces', async () => {
    const c = await newClient(T);
    const p = payload(lote(), [c]);
    expect(await launchChild(T, c, p)).toEqual({ ok: true });
    expect(await launchChild(T, c, p)).toMatchObject({ skip: expect.stringMatching(/en marcha/) });
    const open = await db.select().from(jobs).where(and(eq(jobs.tenantId, T), eq(jobs.kind, RESEARCH_JOB_KIND), eq(jobs.scopeId, c)));
    expect(open).toHaveLength(1);
    await db.update(jobs).set({ status: 'cancelado' }).where(eq(jobs.id, open[0].id));
  });

  it('una vuelta real del lote encola la investigación (sin ejecutarla) y programa la siguiente', async () => {
    const c = await newClient(T);
    const p = payload(lote(), [c]);
    const r = await runBatchStep(p, batchDepsFor(T));
    expect(r).toMatchObject({ lanzada: c });
    const research = await db.select().from(jobs).where(and(eq(jobs.tenantId, T), eq(jobs.kind, RESEARCH_JOB_KIND), eq(jobs.scopeId, c)));
    expect(research.map((j) => [j.status, (j.payload as { lote?: string }).lote])).toEqual([['pendiente', p.loteId]]);
    const next = await db.select().from(jobs).where(and(eq(jobs.tenantId, T), eq(jobs.kind, BATCH_JOB), sql`${jobs.payload}->>'loteId' = ${p.loteId}`));
    expect(next).toHaveLength(1);
    await db.update(jobs).set({ status: 'cancelado' }).where(and(eq(jobs.tenantId, T), sql`(${jobs.payload}->>'lote' = ${p.loteId} OR ${jobs.payload}->>'loteId' = ${p.loteId})`));
  });

  it('tras cancelar: nada se escribe en la ficha, lo pendiente se cancela y no se encola otra investigación', async () => {
    const c = await newClient(T);
    const waiting = await newClient(T);
    const L = lote();
    const p = payload(L, [c, waiting]);
    await openBatch(T, p);
    const row = await finished(T, c, L, result({ input: { sector: 'Fitness' }, procedencia: { sector: page('/quienes') } }));
    const [pending] = await db
      .insert(jobs)
      .values({ tenantId: T, kind: RESEARCH_JOB_KIND, scopeType: 'cliente', scopeId: waiting, payload: { clientId: waiting, actor: 'Prueba', lote: L }, status: 'pendiente' })
      .returning();
    expect(await cancelBatch(T, 'Admin prueba')).toEqual({ ok: true });
    expect((await db.select({ s: jobs.status }).from(jobs).where(eq(jobs.id, pending.id)))[0].s).toBe('cancelado');
    expect(await settleChild(T, p, row)).toBe('revisar');
    expect((await clientRow(c)).sector ?? '').toBe('');
    expect(await memories(c)).toHaveLength(0);
    expect((await jobResult(row.id)).visto).toBeUndefined();
    expect(await launchChild(T, waiting, p)).toEqual({ cancelled: true });
    const open = await db.select().from(jobs).where(and(eq(jobs.tenantId, T), eq(jobs.kind, RESEARCH_JOB_KIND), eq(jobs.scopeId, waiting), eq(jobs.status, 'pendiente')));
    expect(open).toHaveLength(0);
  });

  it('cancelar DURANTE el paso a la ficha espera a que termine (mismo candado): nunca a medias ni después', async () => {
    const c = await newClient(T);
    const L = lote();
    const p = payload(L, [c]);
    await openBatch(T, p);
    const row = await finished(T, c, L, result({ input: { sector: 'Fitness' }, procedencia: { sector: page('/quienes') } }));
    const order: string[] = [];
    let settle!: Promise<Outcome>;
    let cancel!: Promise<unknown>;
    // Una persona tiene la ficha bloqueada: el paso a la ficha (con el candado del lote) espera; cancelar espera al candado.
    await db.transaction(async (tx) => {
      await tx.update(clients).set({ area: 'Sitges' }).where(eq(clients.id, c));
      settle = settleChild(T, p, row).then((o) => {
        order.push('settle');
        return o;
      });
      await sleep(150);
      cancel = cancelBatch(T, 'Admin prueba').then((x) => {
        order.push('cancel');
        return x;
      });
      await sleep(150);
    });
    expect(await settle).toBe('aplicada');
    await cancel;
    expect(order).toEqual(['settle', 'cancel']);
    expect(await launchChild(T, c, p)).toEqual({ cancelled: true });
  });

  it('dos sedes con el mismo nombre: manda la dirección exacta; sin ella no se mezcla nada y queda para revisar', async () => {
    const c = await newClient(T);
    const [a, b] = await db
      .insert(clientLocations)
      .values([
        { tenantId: T, clientId: c, name: 'Sede', address: 'C/ Mayor 1', isPrimary: true },
        { tenantId: T, clientId: c, name: 'Sede', address: 'C/ Nueva 2', isPrimary: false }
      ])
      .returning();
    const L = lote();
    const row = await finished(
      T,
      c,
      L,
      result({
        input: {
          locales: [
            { nombre: 'Sede', direccion: 'C/ Nueva 2', telefono: '938000002' },
            { nombre: 'Sede', telefono: '938000009', horario: 'L-V 9-21' },
            { nombre: 'Sede', direccion: 'C/ Otra 9', telefono: '938000007' }
          ]
        },
        procedencia: { locales: page('/contacto') }
      })
    );
    expect(await settleChild(T, payload(L, [c]), row)).toBe('aplicada');
    const locs = await db.select().from(clientLocations).where(eq(clientLocations.clientId, c));
    expect(locs).toHaveLength(2);
    const byId = new Map(locs.map((l) => [l.id, l]));
    // Solo la sede de la dirección exacta recibe su teléfono; la otra no recibe nada de ninguna de las dos.
    expect(byId.get(b.id)).toMatchObject({ address: 'C/ Nueva 2', phone: '938000002', hours: null });
    expect(byId.get(a.id)).toMatchObject({ address: 'C/ Mayor 1', phone: null, hours: null });
    const r = await jobResult(row.id);
    expect((r.lote_detalle as { pendiente: string[] }).pendiente).toContain('Locales');
    expect(r.visto).toBeUndefined();
  });

  it('matchGapLocation: dirección única primero; el nombre nunca contra la dirección ni entre varias sedes', () => {
    const sedes = [
      { id: 1, name: 'Sede', address: 'C/ Mayor 1' },
      { id: 2, name: 'Sede', address: 'C/ Nueva 2' },
      { id: 3, name: 'Almacén', address: null }
    ];
    expect(matchGapLocation(sedes, { name: 'Sede', address: 'c/ nueva 2' })).toMatchObject({ id: 2 });
    expect(matchGapLocation(sedes, { name: 'Otra', address: 'C/ Mayor 1' })).toMatchObject({ id: 1 });
    expect(matchGapLocation(sedes, { name: 'Sede' })).toBe('ambiguous');
    expect(matchGapLocation(sedes, { name: 'Sede', address: 'C/ Otra 9' })).toBe('ambiguous');
    expect(matchGapLocation([sedes[0]], { name: 'Sede', address: 'C/ Otra 9' })).toBe('ambiguous');
    expect(matchGapLocation(sedes, { name: 'Almacén', address: 'Polígono 3' })).toMatchObject({ id: 3 });
    expect(matchGapLocation(sedes, { name: 'Almacén' })).toMatchObject({ id: 3 });
    expect(matchGapLocation(sedes, { name: 'Tienda nueva', address: 'C/ Sol 5' })).toBeNull();
    expect(matchGapLocation([...sedes, { id: 4, name: 'Duplicada', address: 'C/ Mayor 1' }], { address: 'C/ Mayor 1' })).toBe('ambiguous');
  });

  it('aislamiento: una investigación de OTRA cuenta no se toca ni se aplica', async () => {
    const other = await newClient(T2);
    const L = lote();
    const row = await finished(T2, other, L, result({ input: { sector: 'Fitness' }, procedencia: { sector: page('/quienes') } }));
    expect(await settleChild(T, payload(L, [other]), row)).toBe('fallida');
    expect((await clientRow(other)).sector ?? '').toBe('');
    expect((await jobResult(row.id)).lote_estado).toBeUndefined();
    expect(await launchChild(T, other, payload(L, [other]))).toEqual({ skip: 'La ficha ya no existe.' });
    const created = await db.select().from(jobs).where(and(eq(jobs.kind, RESEARCH_JOB_KIND), eq(jobs.scopeId, other), eq(jobs.status, 'pendiente')));
    expect(created).toHaveLength(0);
  });
});
