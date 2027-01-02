// Estrategia SEO, pieza D (26 dic 2026): programa de reseñas, tareas con su para qué, dudas y lo que debe el cliente.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, findings, projects, seoCycleLines, seoCycles, seoCycleSlots, seoLocalPlaces, seoLocalSnapshots, seoPlanItems, seoReviewPrograms, seoStrategyVersions, seoTasks, tenants, users, type StrategyDoc } from '@/lib/db/schema';
import type { ReviewReading } from '@/lib/seo/estrategia/contrato';
import { addNeed, listNeeds, needDue, seedNeeds, setNeed } from '@/lib/seo/estrategia/necesidades';
import { addNote, answerNote, listNotes } from '@/lib/seo/estrategia/notas';
import { addReading, getReviewProgram, markDelivered, markReminded, reviewPass, setReviewProgram, startReviewProgram } from '@/lib/seo/resenas/programa';
import { cleanReviewUrl, clientTextOf, kitFor, mergeReadings, monthlyRate, programStalled, reminderDueOf, rivalsOf } from '@/lib/seo/resenas/programa-rules';
import { correction, formatBits, qrMatrix, qrSvg } from '@/lib/seo/resenas/qr';
import { getLocalView } from '@/lib/seo/local/view';
import { buildPlan, techniqueRecipe } from '@/lib/seo/plan/rules';
import { regeneratePlan } from '@/lib/seo/plan/plan';
import { nextWork } from '@/lib/seo/vivo/vivo';
import '@/lib/seo/salud/audit';
import { isStarted, nextMove, sortTasks } from '@/lib/seo/tareas/rules';
import { answerTask, closeTasks, listTasks, syncTasks, taskEvents, tasksOfLine } from '@/lib/seo/tareas/tareas';

const r = (takenOn: string, votes: number, source: ReviewReading['source'] = 'automatica'): ReviewReading => ({ takenOn, votes, rating: 4.5, source });

describe('reseñas (reglas)', () => {
  const antes = { votes: 31, rating: 4.4, monthly: 2 };
  const ahora = { votes: 58, rating: 4.6, monthly: 9, asOf: '2026-12-26' };
  it('cuenta el antes y el después con sus fechas, sin atribuírselo', () => {
    const t = clientTextOf('2026-09-26', antes, ahora)!;
    expect(t).toBe('Empezaste con 31 reseñas el 26 de septiembre de 2026 y tienes 58 a 26 de diciembre de 2026. Antes entraban 2 al mes y ahora entran 9.');
    expect(t).not.toMatch(/gracias a|agencia|Kiju|conseguido|hemos/i);
  });
  it('singular, cero, igual y a la baja', () => {
    const f = (b: number | null, bm: number | null, n: number | null, nm: number | null) => clientTextOf('2026-09-26', { votes: b, rating: null, monthly: bm }, { votes: n, rating: null, monthly: nm, asOf: '2026-12-26' });
    expect(f(1, 0, 2, 1)).toMatch(/con 1 reseña el .* tienes 2 a .* Antes no entraba ninguna al mes y ahora entra 1\.$/);
    expect(f(0, 0.4, 5, 2)).toMatch(/^Empezaste sin reseñas .* Antes entraba menos de 1 al mes y ahora entran 2\.$/);
    expect(f(10, 1, 10, 0)).toMatch(/sigues igual a .* ahora no entra ninguna\.$/);
    // Si Google retira reseñas se dice el total y no se habla de cuántas entran.
    expect(f(58, 2, 55, -1)).toBe('Empezaste con 58 reseñas el 26 de septiembre de 2026 y tienes 55 a 26 de diciembre de 2026.');
    expect(f(31, null, 58, 9)).not.toMatch(/Antes/);
    expect([f(null, 1, 5, 1), f(5, 1, null, 1), clientTextOf(null, antes, ahora), clientTextOf('2026-12-26', antes, ahora)]).toEqual([null, null, null, null]);
  });
  it('ritmo, competencia, parada y una lectura por día', () => {
    expect(monthlyRate([r('2026-10-01', 10), r('2026-10-31', 13)], '2026-10-31')).toBe(3);
    expect(monthlyRate([r('2026-10-01', 10), r('2026-10-20', 13)], '2026-10-31')).toBeNull();
    // Solo desde el inicio del programa.
    expect(monthlyRate([r('2026-10-01', 10), r('2026-10-31', 13), r('2026-11-05', 14)], '2026-11-05', '2026-10-31')).toBeNull();
    expect(rivalsOf([10, null, 40, 20])).toEqual({ median: 20, best: 40, n: 3 });
    expect(rivalsOf([null])).toEqual({ median: null, best: null, n: 0 });
    expect(mergeReadings([r('2026-10-01', 11, 'manual')], [r('2026-10-08', 12), r('2026-10-01', 10)]).map((x) => x.votes)).toEqual([11, 12]);
    expect(programStalled([r('2026-08-01', 10), r('2026-09-01', 10), r('2026-10-10', 10)])).toBe(true);
    expect(programStalled([r('2026-08-01', 10), r('2026-09-01', 10), r('2026-10-10', 12)])).toBe(false);
  });
  it('recuerda al empezar y cada 30 días; en pausa, nunca', () => {
    const p = { status: 'activo', deliveredOn: null, lastReminderOn: null };
    expect(reminderDueOf(p, '2026-12-26')).toBe(true);
    expect(reminderDueOf({ ...p, deliveredOn: '2026-12-01' }, '2026-12-30')).toBe(false);
    expect(reminderDueOf({ ...p, deliveredOn: '2026-12-01' }, '2026-12-31')).toBe(true);
    expect(reminderDueOf({ ...p, status: 'pausado' }, '2026-12-31')).toBe(false);
  });
  it('el material no filtra contentos, no ofrece nada y no revela datos; el enlace solo puede ser de Google', () => {
    const k = kitFor('Clínica X', 'https://g.page/r/abc/review');
    const pide = k.whatsapp + k.email.subject + k.email.body;
    expect(pide).toContain('Clínica X');
    expect(pide).toContain('https://g.page/r/abc/review');
    expect(pide).not.toMatch(/si te ha gustado|5 estrellas|cinco estrellas|contento|descuento|regalo|sorteo/i);
    expect(k.reply.good + k.reply.bad).not.toMatch(/paciente|cliente|tratamiento|visita|cita|servicio/i);
    expect(cleanReviewUrl('https://g.page/r/abc/review')).toBeTruthy();
    expect([cleanReviewUrl('http://g.page/r/abc'), cleanReviewUrl('https://google.com.malo.net/x'), cleanReviewUrl('javascript:alert(1)'), cleanReviewUrl('hola')]).toEqual([null, null, null, null]);
  });
});

/** Lector aparte (no usa nada del generador salvo la cuadrícula): formato, máscara, zigzag, bloques y comprobación Reed-Solomon. */
function leerQr(m: boolean[][]): { texto: string; sindromes: boolean } {
  const N = m.length;
  const exp: number[] = [1];
  for (let i = 1; i < 255; i++) exp.push(exp[i - 1] * 2 > 255 ? (exp[i - 1] * 2) ^ 0x11d : exp[i - 1] * 2);
  const por = (a: number, b: number) => (a && b ? exp[(exp.indexOf(a) + exp.indexOf(b)) % 255] : 0);
  // Copia del formato junto al localizador de arriba a la izquierda, del bit más alto al más bajo.
  const f = [[0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0]].reduce((a, [x, y]) => (a << 1) | Number(m[y][x]), 0) ^ 0b101010000010010;
  expect(f >> 13).toBe(0); // nivel M
  const k = (f >> 10) & 7;
  const inv = [(i: number, j: number) => (i + j) % 2, (i: number) => i % 2, (_: number, j: number) => j % 3, (i: number, j: number) => (i + j) % 3, (i: number, j: number) => ((i >> 1) + Math.floor(j / 3)) % 2, (i: number, j: number) => ((i * j) % 2) + ((i * j) % 3), (i: number, j: number) => (((i * j) % 2) + ((i * j) % 3)) % 2, (i: number, j: number) => (((i + j) % 2) + ((i * j) % 3)) % 2][k];
  const reservado = (y: number, x: number) => x === 6 || y === 6 || (x < 9 && y < 9) || (x >= N - 8 && y < 9) || (x < 9 && y >= N - 8) || (N > 21 && x >= N - 9 && x <= N - 5 && y >= N - 9 && y <= N - 5);
  let bits = '';
  let sube = true;
  for (let c = N - 1; c > 0; c -= 2) {
    if (c === 6) c--;
    for (let s = 0; s < N; s++) {
      const y = sube ? N - 1 - s : s;
      for (const x of [c, c - 1]) if (!reservado(y, x)) bits += Number(m[y][x] !== (inv(y, x) === 0));
    }
    sube = !sube;
  }
  const [b, d, e] = ({ 21: [1, 16, 10], 25: [1, 28, 16], 29: [1, 44, 26], 33: [2, 32, 18], 37: [2, 43, 24], 41: [4, 27, 16] } as Record<number, number[]>)[N];
  const w = Array.from({ length: b * (d + e) }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2));
  const bloques = Array.from({ length: b }, (_, i) => [...Array.from({ length: d }, (_, j) => w[j * b + i]), ...Array.from({ length: e }, (_, j) => w[d * b + j * b + i])]);
  const sindromes = bloques.every((bl) => Array.from({ length: e }, (_, i) => bl.reduce((a, x) => por(a, exp[i]) ^ x, 0)).every((s) => s === 0));
  const datos = bloques.flatMap((bl) => bl.slice(0, d)).map((x) => x.toString(2).padStart(8, '0')).join('');
  expect(datos.slice(0, 4)).toBe('0100');
  const len = parseInt(datos.slice(4, 12), 2);
  return { texto: new TextDecoder().decode(Uint8Array.from({ length: len }, (_, i) => parseInt(datos.slice(12 + i * 8, 20 + i * 8), 2))), sindromes };
}
describe('código QR', () => {
  it('corrección y formato coinciden con los ejemplos publicados de la norma', () => {
    expect(correction([0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11], 10)).toEqual([0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
    expect([0, 1, 5, 7].map((x) => formatBits(x).toString(2))).toEqual(['101010000010010', '101000100100101', '100000011001110', '100101010100000']);
  });
  it('un lector aparte recupera el texto en las seis versiones', () => {
    for (const l of [1, 14, 15, 26, 27, 42, 43, 62, 63, 84, 85, 106]) {
      const t = 'https://search.google.com/local/writereview?placeid=ChIJN1t_tDeuEmsRUsoyG83frY4&x='.padEnd(110, 'aZ9_').slice(0, l);
      expect(leerQr(qrMatrix(t)!)).toEqual({ texto: t, sindromes: true });
    }
    expect(leerQr(qrMatrix('reseña ñ')!).texto).toBe('reseña ñ');
    expect(qrMatrix('x'.repeat(107))).toBeNull();
    expect(qrMatrix('')).toBeNull();
    expect(qrSvg('hola')).toMatch(/^<svg [^>]*viewBox="0 0 29 29"/);
  });
});

describe('tareas (reglas)', () => {
  it('Mi día: urgencias, luego apuestas activas, luego el resto', () => {
    const t = (id: string, x: object = {}) => ({ id, priority: 2, dueOn: null, returns: 0, confidence: 'confirmado', minutes: 30, createdAt: '2026-12-01', betActive: false, ...x });
    expect(sortTasks([t('arreglo'), t('apuesta', { betActive: true, priority: 3 }), t('grave', { priority: 1 }), t('vencida', { dueOn: '2026-12-01', priority: 3 })], '2026-12-26').map((x) => x.id)).toEqual(['vencida', 'grave', 'apuesta', 'arreglo']);
  });
  it('qué es haber empezado, y qué pasa al retirarse la apuesta', () => {
    const t = { origin: 'plan', status: 'pendiente', waitReason: null, returns: 0, actualMinutes: null };
    expect(isStarted(t, ['creada', 'asignada', 'hoy_no'])).toBe(false);
    expect(isStarted(t, ['respondida'])).toBe(true);
    expect(isStarted({ ...t, status: 'esperando', waitReason: 'cliente' }, [])).toBe(true);
    expect(isStarted({ ...t, origin: 'articulo' }, [])).toBe(true);
    expect(nextMove({ ...t, verifyOn: null, waitUntil: null }, { alive: true, retired: true }, '2026-12-26')).toEqual({ status: 'cerrada', event: 'apuesta_retirada' });
  });
});

describe('contra la base, con dos cuentas', () => {
  let t = '';
  let otra = '';
  let p = '';
  let ajeno = '';
  let cycle = '';
  const lines: string[] = [];
  let by = { name: 'Prueba', userId: 0 };
  const dia = (d: string) => new Date(`${d}T10:00:00Z`);

  beforeAll(async () => {
    const cuenta = async (n: string) => {
      const [x] = await db.insert(tenants).values({ name: `Estrategia D ${n}`, slug: `estd-${randomUUID().slice(0, 8)}` }).returning();
      const [c] = await db.insert(clients).values({ tenantId: x.id, name: `Clínica ${n}` }).returning();
      const [u] = await db.insert(users).values({ tenantId: x.id, email: `estd-${randomUUID().slice(0, 8)}@kijutech.invalid`, passwordHash: 'x' } as typeof users.$inferInsert).returning();
      const [pr] = await db.insert(projects).values({ tenantId: x.id, clientId: c.id, name: `Proyecto ${n}`, service: 'seo', status: 'active', createdBy: u.id }).returning();
      return { t: x.id, c: c.id, p: pr.id, u: u.id };
    };
    const a = await cuenta('A');
    const b = await cuenta('B');
    [t, p, otra, ajeno] = [a.t, a.p, b.t, b.p];
    by = { name: 'Prueba', userId: a.u };
    const sitio = async (role: string, votes: [string, number][]) => {
      const [pl] = await db.insert(seoLocalPlaces).values({ tenantId: t, clientId: a.c, role, cid: String(Math.floor(Math.random() * 1e15)), placeId: role === 'cliente' ? 'ChIJprueba' : null, title: 'x', status: 'confirmada' }).returning();
      for (const [d, v] of votes) await db.insert(seoLocalSnapshots).values({ tenantId: t, placeRowId: pl.id, votes: v, rating: 4.5, takenAt: dia(d) });
    };
    await sitio('cliente', [['2026-07-01', 27], ['2026-08-30', 31]]);
    await sitio('competidor', [['2026-08-01', 5], ['2026-08-30', 100]]);
    await sitio('competidor', [['2026-08-30', 50]]);
    const [cy] = await db.insert(seoCycles).values({ tenantId: t, projectId: p, seq: 1, name: 'Trimestre de prueba', startsOn: '2026-08-31', endsOn: '2026-11-29', status: 'activo' }).returning();
    cycle = cy.id;
    for (const playbook of ['refuerzo_al_alcance', 'datos_estructurados']) lines.push((await db.insert(seoCycleLines).values({ tenantId: t, projectId: p, cycleId: cycle, playbook, technique: 'optimizar_al_alcance' }).returning())[0].id);
    await db.insert(seoStrategyVersions).values({ tenantId: t, projectId: p, cycleId: cycle, n: 1, kind: 'aprobada', summary: 'x', byName: 'x', doc: { schema: 1, goal: { title: '20 contactos al mes' }, bets: [{ key: 'refuerzo_al_alcance', title: 'Subir lo que está cerca' }] } as unknown as StrategyDoc });
  }, 60_000);
  afterAll(async () => {
    for (const id of [t, otra].filter(Boolean)) {
      await db.delete(projects).where(eq(projects.tenantId, id));
      await db.delete(users).where(eq(users.tenantId, id));
      await db.delete(tenants).where(eq(tenants.id, id));
    }
  });

  const item = async (key: string, x: Partial<typeof seoPlanItems.$inferInsert> = {}) => (await db.insert(seoPlanItems).values({ tenantId: t, projectId: p, planKey: key, title: key, description: 'Haz esto.', technique: 'optimizar_al_alcance', estHours: '1', status: 'aprobada', ...x }).returning())[0].id;
  const tarea = async (ref: string) => (await listTasks(t, { projectId: p })).find((x) => x.originRef === ref);

  it('el programa guarda el punto de partida, junta lecturas y nunca cruza cuentas', async () => {
    expect((await getReviewProgram(t, p, dia('2026-09-01'))).status).toBe('sin_empezar');
    await expect(getReviewProgram(otra, p)).rejects.toThrow(/no encontrado/);
    await expect(startReviewProgram(otra, p, 'x')).rejects.toThrow(/no encontrado/);
    await expect(addReading(otra, p, { votes: 1 }, 'x')).rejects.toThrow(/no encontrado/);
    await startReviewProgram(t, p, 'Prueba', {}, dia('2026-09-01'));
    let g = await getReviewProgram(t, p, dia('2026-09-01'));
    expect(g).toMatchObject({ status: 'activo', startedOn: '2026-09-01', baseline: { votes: 31, monthly: 2 }, rivals: { median: 75, best: 100, n: 2 }, reminderDue: true, clientText: null });
    expect(g.reviewUrl).toContain('ChIJprueba');
    expect(g.kit.whatsapp).toContain('Clínica A');
    await addReading(t, p, { votes: 58, rating: 4.7, takenOn: '2026-11-30' }, 'Prueba', dia('2026-12-01'));
    g = await getReviewProgram(t, p, dia('2026-12-01'));
    expect(g.now).toMatchObject({ votes: 58, monthly: 9, asOf: '2026-11-30' });
    expect(g.clientText).toBe('Empezaste con 31 reseñas el 1 de septiembre de 2026 y tienes 58 a 30 de noviembre de 2026. Antes entraban 2 al mes y ahora entran 9.');
    // Volver a empezar no cambia el punto de partida.
    await startReviewProgram(t, p, 'Prueba', { votes: 58 }, dia('2026-12-01'));
    expect((await getReviewProgram(t, p)).baseline.votes).toBe(31);
    for (const mal of [{ votes: -1 }, { votes: 1.5 }, { votes: 5, rating: 6 }, { votes: 5, takenOn: '2030-01-01' }]) await expect(addReading(t, p, mal, 'x', dia('2026-12-01'))).rejects.toThrow();
    await expect(setReviewProgram(t, p, { reviewUrl: 'https://malo.example' }, 'x')).rejects.toThrow(/Google/);
  });

  it('si la primera lectura llega tarde, la pasada la toma como partida y el texto dice su fecha', async () => {
    const [cl] = await db.select({ id: projects.clientId }).from(projects).where(eq(projects.id, ajeno));
    await startReviewProgram(otra, ajeno, 'Prueba', {}, dia('2026-09-01'));
    await reviewPass(otra, ajeno, dia('2026-09-10'));
    expect((await getReviewProgram(otra, ajeno)).baseline.votes).toBeNull();
    const [pl] = await db.insert(seoLocalPlaces).values({ tenantId: otra, clientId: cl.id!, role: 'cliente', cid: '987654321', title: 'x', status: 'confirmada' }).returning();
    const foto = (d: string, votes: number) => db.insert(seoLocalSnapshots).values({ tenantId: otra, placeRowId: pl.id, votes, rating: 4, takenAt: dia(d) });
    await foto('2026-09-20', 10);
    await reviewPass(otra, ajeno, dia('2026-09-21'));
    await markDelivered(otra, ajeno, 'Prueba', dia('2026-09-22'));
    await foto('2026-10-20', 16);
    const g = await getReviewProgram(otra, ajeno, dia('2026-10-20'));
    expect(g).toMatchObject({ startedOn: '2026-09-01', baseline: { votes: 10 }, now: { votes: 16, monthly: 6 } });
    expect(g.clientText).toBe('Empezaste con 10 reseñas el 20 de septiembre de 2026 y tienes 16 a 20 de octubre de 2026.');
  });

  it('el recordatorio es una tarea normal: una al mes, sin encargo, y al hacerla no queda nada por comprobar', async () => {
    expect(await reviewPass(t, p, dia('2026-09-01'))).toEqual({ created: true });
    expect(await reviewPass(t, p, dia('2026-09-02'))).toEqual({ created: false });
    await expect(reviewPass(otra, p)).rejects.toThrow(/no encontrado/);
    await syncTasks(t, p, dia('2026-09-02'));
    const [i] = await db.select().from(seoPlanItems).where(and(eq(seoPlanItems.projectId, p), eq(seoPlanItems.planKey, 'resenas:2026-09')));
    expect(i).toMatchObject({ status: 'aprobada', requestRef: null, cycleId: null, decidedAt: null });
    const k = (await tarea(i.id))!;
    expect(k).toMatchObject({ title: 'Reseñas de Google: entregar el material', purpose: null, status: 'pendiente' });
    expect((await answerTask(t, k.id, { kind: 'hecha', completar: true, minutes: 20 }, by, dia('2026-09-03'))).ok).toBe(true);
    expect(await tarea(i.id)).toMatchObject({ status: 'cerrada', actualMinutes: 20, verifyOn: null });
    expect(await getReviewProgram(t, p, dia('2026-09-04'))).toMatchObject({ deliveredOn: '2026-09-03', reminderDue: false });
    await syncTasks(t, p, dia('2026-09-04'));
    expect((await tarea(i.id))?.status).toBe('cerrada');
    // Al mes: recordatorio nuevo. Pausar lo cierra; reanudar lo recupera.
    expect(await reviewPass(t, p, dia('2026-10-05'))).toEqual({ created: true });
    await syncTasks(t, p, dia('2026-10-05'));
    const abierta = async () => (await listTasks(t, { projectId: p, status: ['pendiente'] })).filter((x) => x.title.includes('recordatorio'));
    expect(await abierta()).toHaveLength(1);
    await setReviewProgram(t, p, { status: 'pausado' }, 'Prueba');
    expect(await abierta()).toHaveLength(0);
    expect(await reviewPass(t, p, dia('2026-10-06'))).toEqual({ created: false });
    await expect(markReminded(t, p, 'x')).rejects.toThrow(/en marcha/);
    await setReviewProgram(t, p, { status: 'activo' }, 'Prueba');
    expect(await reviewPass(t, p, dia('2026-10-06'))).toEqual({ created: true });
    expect(await abierta()).toHaveLength(1);
    await markReminded(t, p, 'Prueba', dia('2026-10-06'));
    expect(await abierta()).toHaveLength(0);
    await markDelivered(t, p, 'Prueba', dia('2026-10-07'));
    expect((await db.select().from(seoReviewPrograms).where(eq(seoReviewPrograms.projectId, p)))[0].kit).toMatchObject({ whatsapp: expect.stringContaining('Clínica A') });
  });

  it('el recordatorio interno no sale en el informe del cliente', async () => {
    await item('resenas:2020-01', { title: 'Reseñas de Google: recordatorio del mes', technique: 'campana_resenas', priority: 1 });
    const trabajo = await item('regla#informe', { title: 'Trabajo que sí se cuenta', technique: 'web_cambio' });
    expect(await nextWork(t, p)).toEqual(['Trabajo que sí se cuenta']);
    expect(await nextWork(otra, p)).toEqual([]);
    // Lo que ya está hecho no se anuncia como lo que viene.
    const [hecha] = await db.insert(seoTasks).values({ tenantId: t, projectId: p, dedupeKey: `plan:${trabajo}`, origin: 'plan', originRef: trabajo, title: 'x', why: '', gain: '', doneWhen: '', status: 'hecha' } as unknown as typeof seoTasks.$inferInsert).returning({ id: seoTasks.id });
    expect(await nextWork(t, p)).toEqual([]);
    await db.delete(seoTasks).where(eq(seoTasks.id, hecha.id));
    await db.update(seoPlanItems).set({ status: 'descartada' }).where(eq(seoPlanItems.id, trabajo));
    await db.update(seoPlanItems).set({ status: 'descartada' }).where(and(eq(seoPlanItems.projectId, p), eq(seoPlanItems.planKey, 'resenas:2020-01')));
  });

  it('pocas reseñas o paradas: aviso en Ficha local, sin propuesta de campaña', async () => {
    const f = (kind: string) => ({ id: randomUUID(), kind, url: null, query: null, severity: 'aviso' as const });
    expect(buildPlan([f('seo.reviews_behind'), f('seo.reviews_stalled')], new Map(), null)).toEqual([]);
    expect(buildPlan([f('seo.reviews_behind'), f('seo.gbp_changed')], new Map(), null).map((d) => d.technique)).toEqual(['ficha_google_corregida']);
    expect(techniqueRecipe('campana_resenas')).toMatch(/Estrategia → Reseñas/);
    expect(techniqueRecipe('campana_resenas')).not.toMatch(/Conseguir reseñas/);
    for (const kind of ['seo.reviews_behind', 'seo.reviews_stalled']) await db.insert(findings).values({ tenantId: t, projectId: p, source: 'seo.local:ficha', kind, dedupeKey: kind, severity: 'aviso', status: 'abierto' } as typeof findings.$inferInsert);
    // Una propuesta de campaña de antes, sin decidir, caduca al rehacer el plan.
    const vieja = await item('campana_resenas#1', { technique: 'campana_resenas', status: 'pendiente', origin: 'reglas' });
    await regeneratePlan(t, p);
    expect((await db.select().from(seoPlanItems).where(eq(seoPlanItems.id, vieja)))[0].status).toBe('caducada');
    expect(await db.select().from(seoPlanItems).where(and(eq(seoPlanItems.projectId, p), eq(seoPlanItems.technique, 'campana_resenas'), eq(seoPlanItems.status, 'pendiente')))).toEqual([]);
    expect((await getLocalView(t, p))?.reviewAlerts).toHaveLength(2);
    expect(await getLocalView(otra, p)).toBeNull();
  });

  it('cada tarea dice a qué apuesta sirve; lo demás es Arreglos', async () => {
    const a = await item('ciclo:a', { cycleId: cycle, cycleLineId: lines[0] });
    const b = await item('ciclo:b', { cycleId: cycle, cycleLineId: lines[1] });
    const suelta = await item('regla#1');
    await syncTasks(t, p);
    expect(await tarea(a)).toMatchObject({ cycleLineId: lines[0], betActive: true, purpose: { lineId: lines[0], bet: 'Subir lo que está cerca', goal: '20 contactos al mes' } });
    // Sin título en la versión, el nombre del catálogo.
    expect((await tarea(b))?.purpose?.bet).toBeTruthy();
    expect(await tarea(suelta)).toMatchObject({ cycleLineId: null, purpose: null, betActive: false });
  });

  it('minutos reales: opcionales, validados, y se suman si la tarea vuelve', async () => {
    const id = await item('regla#2');
    await syncTasks(t, p);
    const k = (await tarea(id))!;
    expect((await answerTask(t, k.id, { kind: 'hecha', completar: true, minutes: 0 }, by)).ok).toBe(false);
    expect((await answerTask(otra, k.id, { kind: 'hecha', completar: true, minutes: 30 }, by)).ok).toBe(false);
    expect((await answerTask(t, k.id, { kind: 'hecha', completar: true, minutes: 30 }, by)).ok).toBe(true);
    expect((await taskEvents(t, k.id))[0]).toMatchObject({ kind: 'hecha', note: 'Tardó 30 min' });
    await db.update(seoTasks).set({ status: 'pendiente', returns: 1 }).where(eq(seoTasks.id, k.id));
    await answerTask(t, k.id, { kind: 'hecha', completar: true, minutes: 15 }, by);
    expect((await tarea(id))?.actualMinutes).toBe(45);
    await answerTask(t, k.id, { kind: 'reabrir' }, by);
    expect((await tarea(id))?.actualMinutes).toBe(45);
    expect((await answerTask(t, k.id, { kind: 'hecha', completar: true }, by)).ok).toBe(true);
    expect((await tarea(id))?.actualMinutes).toBe(45);
  });

  it('apuesta retirada: lo no empezado se cierra con su motivo y lo empezado se termina', async () => {
    const nueva = await item('ciclo:nueva', { cycleId: cycle, cycleLineId: lines[1], requestRef: 'x1', requestUrl: 'https://app.clickup.com/t/x1' });
    const empezada = await item('ciclo:empezada', { cycleId: cycle, cycleLineId: lines[1] });
    const saltada = await item('ciclo:saltada', { cycleId: cycle, cycleLineId: lines[0] });
    await syncTasks(t, p);
    await answerTask(t, (await tarea(empezada))!.id, { kind: 'esperar', reason: 'cliente', note: 'Las fotos' }, by);
    const lista = await tasksOfLine(t, p, lines[1]);
    expect(lista.find((x) => x.title === 'ciclo:empezada')?.started).toBe(true);
    expect(lista.find((x) => x.title === 'ciclo:nueva')?.started).toBe(false);
    expect(await tasksOfLine(otra, p, lines[1])).toEqual([]);
    expect(await db.transaction((tx) => closeTasks(tx, otra, lista.map((x) => x.id), 'x'))).toEqual({ closed: 0, requests: [] });
    // Cierre al decidir el cambio: la propuesta del plan caduca.
    const cerrar = lista.filter((x) => x.title === 'ciclo:nueva').map((x) => x.id);
    expect(await db.transaction((tx) => closeTasks(tx, t, cerrar, 'No daba resultado', 'Enric'))).toEqual({ closed: 1, requests: [{ title: 'ciclo:nueva', url: 'https://app.clickup.com/t/x1' }] });
    expect((await taskEvents(t, cerrar[0]))[0]).toMatchObject({ kind: 'apuesta_retirada', note: 'No daba resultado', byName: 'Enric' });
    expect((await db.select().from(seoPlanItems).where(eq(seoPlanItems.id, nueva)))[0].status).toBe('caducada');
    // Red de seguridad de la pasada: línea retirada y hueco saltado.
    await db.update(seoCycleLines).set({ status: 'cancelada', closeReason: 'Cambio de apuesta' }).where(eq(seoCycleLines.id, lines[1]));
    await db.insert(seoCycleSlots).values({ tenantId: t, projectId: p, cycleId: cycle, lineId: lines[0], dueWeek: '2026-09-07', title: 'x', role: 'tecnico', status: 'saltado', skipReason: 'Ya no hace falta', planItemId: saltada });
    await db.update(seoPlanItems).set({ status: 'caducada' }).where(eq(seoPlanItems.id, empezada));
    const tarde = await item('ciclo:tarde', { cycleId: cycle, cycleLineId: lines[1] });
    await syncTasks(t, p);
    expect((await tarea(empezada))?.status).toBe('esperando');
    expect(await tarea(empezada)).toMatchObject({ betActive: false });
    expect((await tarea(saltada))?.status).toBe('cerrada');
    expect((await taskEvents(t, (await tarea(saltada))!.id))[0]).toMatchObject({ kind: 'apuesta_retirada', note: 'Ya no hace falta' });
    expect(await tarea(tarde)).toBeUndefined();
    // Sus propuestas caducan con el motivo, tuvieran tarea o no: los hallazgos vuelven a Arreglos.
    const plan = async (id: string) => (await db.select({ status: seoPlanItems.status, note: seoPlanItems.rejectNote }).from(seoPlanItems).where(eq(seoPlanItems.id, id)))[0];
    expect(await plan(saltada)).toEqual({ status: 'caducada', note: 'Ya no hace falta' });
    expect(await plan(tarde)).toEqual({ status: 'caducada', note: 'Cambio de apuesta' });
  });

  it('dudas: se enganchan a la estrategia, se contestan y no se ven desde otra cuenta', async () => {
    const id = await addNote(t, p, { bet: 'refuerzo_al_alcance', body: '¿Por qué esta página?' }, by);
    await expect(addNote(otra, p, { body: 'Hola qué tal' }, by)).rejects.toThrow(/no encontrado/);
    await expect(addNote(t, p, { body: '  ' }, by)).rejects.toThrow(/Escribe/);
    await expect(answerNote(otra, ajeno, id, 'Porque sí', 'x')).rejects.toThrow(/no encontrada/);
    await answerNote(t, p, id, 'Está en el puesto 11.', 'Enric');
    await addNote(t, p, { body: 'Otra duda sin contestar' }, by);
    const l = await listNotes(t, p);
    expect(l.map((n) => n.answer)).toEqual([null, 'Está en el puesto 11.']);
    expect(l[1]).toMatchObject({ bet: 'refuerzo_al_alcance', answeredBy: 'Enric' });
    expect(await listNotes(otra, ajeno)).toEqual([]);
  });

  it('lo que debe el cliente: nace con la estrategia, no se duplica y lo marca quien la lleva', async () => {
    const needs = [{ key: 'fotos', title: 'Fotos del local', detail: null, bet: null, dueWeek: 2, required: true }];
    const sembrar = () => db.transaction((tx) => seedNeeds(tx, { tenantId: t, projectId: p, cycleId: cycle, startsOn: '2026-08-31', needs, by: 'Enric' }));
    expect(needDue('2026-08-31', 1)).toBe('2026-09-04');
    expect(await sembrar()).toBe(1);
    const [n] = await listNeeds(t, p);
    expect(n).toMatchObject({ title: 'Fotos del local', dueOn: '2026-09-11', status: 'pendiente' });
    await expect(setNeed(otra, ajeno, n.id, { status: 'recibido' }, 'x')).rejects.toThrow();
    await setNeed(t, p, n.id, { status: 'recibido', note: 'Por correo' }, 'Jesús');
    expect(await sembrar()).toBe(0);
    await addNeed(t, p, { title: 'Acceso a la web', dueOn: '2026-10-01' }, 'Jesús');
    expect((await listNeeds(t, p)).map((x) => [x.title, x.status])).toEqual([['Acceso a la web', 'pendiente'], ['Fotos del local', 'recibido']]);
    await expect(addNeed(t, p, { title: 'Algo', dueOn: 'ayer' }, 'x')).rejects.toThrow(/fecha/);
    await expect(addNeed(otra, p, { title: 'Algo' }, 'x')).rejects.toThrow(/no encontrado/);
    await setNeed(t, p, n.id, { status: 'pendiente' }, 'Jesús');
    // Al cerrarse la estrategia, lo suyo deja de pedirse; lo que añadió una persona sigue hasta que llegue.
    await db.update(seoCycles).set({ status: 'cerrado' }).where(eq(seoCycles.id, cycle));
    const [queda, ...mas] = await listNeeds(t, p);
    expect([queda.title, mas]).toEqual(['Acceso a la web', []]);
    await setNeed(t, p, queda.id, { status: 'recibido' }, 'Jesús');
    expect(await listNeeds(t, p)).toEqual([]);
  });
});
