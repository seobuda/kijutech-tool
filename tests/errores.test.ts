// Registro central de errores (núcleo, 17 nov 2026): reglas puras (huella, secretos, consola, diagnóstico, rutas de
// código) y, con la base, agrupar, reabrir al volver, visibilidad por cuenta, estados, diagnóstico y botones.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { sysErrorEvents, sysErrorGroups, tenants } from '@/lib/db/schema';
import { setAgentJobCreator } from '@/lib/core/capabilities';
import { alertMessage, cleanDiagnosis, fingerprint, guessSeverity, isActionProbe, isMalformedFormProbe, isNoise, MALFORMED_FORM_TITLE, isStaleActionMessage, normalizeMessage, parseConsoleArgs, safeContext, scrub } from '@/lib/core/error-rules';
import {
  captureConsole,
  cleanErrorSettings,
  errorEvents,
  flushErrors,
  getErrorGroup,
  handleErrorButton,
  listErrorGroups,
  readCode,
  errorStats,
  reportError,
  reportProcessError,
  reportRequestError,
  PROCESS_ECHO_MS,
  requestDiagnosis,
  runErrorHousekeeping,
  safeCodePath,
  saveDiagnosis,
  saveErrorSettings,
  searchCode,
  setErrorStatus
} from '@/lib/core/errors';

describe('errores: reglas', () => {
  it('sondeos de escáneres: solo con un valor que no es un id real (2 dic 2026)', () => {
    const msg = (v: string) => `The Server Reference ID did not match the expected format. Received "${v}". Read more: https://nextjs.org/docs/messages/failed-to-find-server-action`;
    expect(isActionProbe(msg('x'))).toBe(true);
    expect(isActionProbe(msg('../../etc/passwd'))).toBe(true);
    expect(isActionProbe(msg('40267ec67a23dc2cca68c6cb71fb684dd22b3a0bfd'))).toBe(false);
    expect(isActionProbe('The Server Reference ID did not match something else "x"')).toBe(false);
    expect(isActionProbe('Error cualquiera')).toBe(false);
    expect(isStaleActionMessage('Failed to find Server Action "40267ec67a23dc2cca68c6cb71fb684dd22b3a0bfd". This request might be from an older or newer deployment.')).toBe(true);
    expect(isStaleActionMessage('Failed to find Server Action "x". This request might be from an older or newer deployment.')).toBe(false);
  });

  it('formulario malformado: solo cuenta como sondeo si a la cabecera le falta el separador (24 dic 2026)', () => {
    const msg = 'Failed to parse body as FormData.';
    expect(isMalformedFormProbe(msg, 'multipart/form-data')).toBe(true);
    expect(isMalformedFormProbe(msg, 'multipart/form-data; boundary=----WebKitFormBoundaryX')).toBe(false);
    expect(isMalformedFormProbe(msg, undefined)).toBe(false);
    expect(isMalformedFormProbe('relation "x" does not exist', 'multipart/form-data')).toBe(false);
  });

  it('quita secretos antes de guardar', () => {
    const s = scrub('Bearer abcdefghijklmnop sk-ant-api03-XYZXYZXYZ123 token=supersecreto123 https://u:clave@host.com/x postgres://k:pw@db:5432/x 123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA ?key=AIzaSyXX');
    expect(s).not.toMatch(/abcdefghijklmnop|XYZXYZXYZ123|supersecreto123|clave@|pw@|AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA|AIzaSyXX/);
  });

  it('el mismo fallo con ids, números y URLs distintos cae en el mismo grupo', () => {
    const a = 'No se pudo crear la tarea 8f14e45f-ceea-467a-9575-0123456789ab en https://x.com/a (intento 3)';
    const b = 'No se pudo crear la tarea 11111111-2222-4333-8444-555555555555 en https://y.com/b (intento 1)';
    expect(normalizeMessage(a)).toBe(normalizeMessage(b));
    expect(fingerprint(null, 'ops', 'x', a)).toBe(fingerprint(null, 'ops', 'x', b));
    expect(fingerprint('t1', 'ops', 'x', a)).not.toBe(fingerprint('t2', 'ops', 'x', a));
    expect(fingerprint(null, 'ops', 'x', a)).not.toBe(fingerprint(null, 'ops', 'y', a));
  });

  it('lee la etiqueta de consola del proyecto: módulo, zona y mensaje', () => {
    const p = parseConsoleArgs(['[agente] herramienta crear_encargo:', 'La respuesta de la IA se cortó']);
    expect(p).toMatchObject({ source: 'agentes', area: 'agente herramienta crear_encargo', message: 'La respuesta de la IA se cortó' });
    const e = new Error('boom');
    const q = parseConsoleArgs(['[estrategia] estratega:', e]);
    expect(q.source).toBe('estrategia');
    expect(q.message).toContain('boom');
    expect(q.stack).toContain('boom');
    expect(parseConsoleArgs([e]).source).toBe('sistema');
    expect(isNoise('(node:1) ExperimentalWarning: x')).toBe(true);
    expect(guessSeverity('warn', 'x')).toBe('aviso');
    expect(guessSeverity('error', 'connect ECONNREFUSED 127.0.0.1:5432')).toBe('critico');
  });

  it('contexto recortado y sin secretos; diagnóstico validado', () => {
    expect(safeContext({ token: 'abcdef123456', a: 1 })).toEqual({ token: '***', a: 1 });
    expect(safeContext('x'.repeat(10_000)).recortado).toBeDefined();
    expect(cleanDiagnosis({ causa: '', arreglo: 'x' })).toBeNull();
    expect(cleanDiagnosis({ causa: 'c', arreglo: 'a', confianza: 40, riesgo: 'raro', archivos: ['a.ts', 3] })).toMatchObject({ confianza: 10, riesgo: 'medio', archivos: ['a.ts'] });
  });

  it('el aviso de Telegram escapa el HTML', () => {
    const html = alertMessage({ title: '<b>x</b> & y', source: 'web', area: 'página /a', severity: 'critico', occurrences: 3, reopened: true, userMessage: '<i>', link: null });
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt; &amp; y');
    expect(html).toContain('Vuelve');
    expect(html).not.toContain('<i>');
  });

  it('el Técnico solo lee código permitido: nunca .env, node_modules ni rutas fuera', () => {
    expect(safeCodePath('lib/ai/gateway.ts')).toBe('lib/ai/gateway.ts');
    expect(safeCodePath('./app/api/errores/route.ts')).toBe('app/api/errores/route.ts');
    for (const bad of ['.env', 'lib/../.env', '/etc/passwd', 'node_modules/x/index.js', 'backups/backup.sql', 'lib/.env.local', '../x.ts', 'lib/x.png']) expect(safeCodePath(bad), bad).toBeNull();
  });

  it('busca y lee código del servidor', async () => {
    expect(await searchCode('registerErrorCapabilities')).toContain('lib/core/errors.ts:');
    expect(await readCode('lib/core/error-rules.ts', 1, 3)).toContain('Registro central de errores');
    expect(await readCode('.env')).toContain('no permitida');
  });

  it('ajustes en rango', () => {
    expect(cleanErrorSettings({ maxDiagnosesPerDay: 99, retentionDays: 1, alertMinSeverity: 'x', alerts: false })).toMatchObject({ maxDiagnosesPerDay: 10, retentionDays: 7, alertMinSeverity: 'error', alerts: false });
  });
});

describe('errores: con la base', () => {
  const SLUG = 'prueba-errores';
  const OTHER = 'prueba-errores-otra';
  let tid = '';
  let other = '';
  const cleanup = async () => {
    const rows = await db.select({ id: tenants.id }).from(tenants).where(inArray(tenants.slug, [SLUG, OTHER]));
    if (rows.length) await db.delete(tenants).where(inArray(tenants.id, rows.map((r) => r.id)));
  };

  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba errores', slug: SLUG }).returning();
    const [o] = await db.insert(tenants).values({ name: 'Prueba errores otra', slug: OTHER }).returning();
    tid = t.id;
    other = o.id;
    // Sin avisos ni diagnóstico automático: la app local en marcha no debe gastar IA con estos errores de prueba.
    await saveErrorSettings(tid, { alerts: false, autoDiagnose: false });
    await saveErrorSettings(other, { alerts: false, autoDiagnose: false });
  });
  afterAll(cleanup);

  it('agrupa repeticiones, guarda muestras con contexto y se reabre si vuelve tras resolverse', async () => {
    for (let i = 0; i < 3; i++) {
      reportError({ error: new Error(`Fallo de prueba ${i} con id 8f14e45f-ceea-467a-9575-01234567890${i}`), source: 'pruebas', area: 'agrupar', tenantId: tid, context: { intento: i, apiKey: 'abcdefgh12345' }, actor: 'Tester', channel: 'telegram', userMessage: 'No he podido' });
    }
    await flushErrors();
    const groups = await listErrorGroups(tid, { status: 'todos', source: 'pruebas' });
    expect(groups).toHaveLength(1);
    const g = groups[0];
    expect(g).toMatchObject({ occurrences: 3, status: 'nuevo', severity: 'error', area: 'agrupar' });
    const evs = await errorEvents(g.id);
    expect(evs.length).toBeGreaterThan(0);
    expect(evs[0]).toMatchObject({ actor: 'Tester', channel: 'telegram', userMessage: 'No he podido' });
    expect(JSON.stringify(evs[0].context)).not.toContain('abcdefgh12345');

    expect((await setErrorStatus(tid, g.id, 'resuelto', 'Tester')).ok).toBe(true);
    reportError({ error: new Error('Fallo de prueba 9 con id 8f14e45f-ceea-467a-9575-012345678909'), source: 'pruebas', area: 'agrupar', tenantId: tid, severity: 'critico' });
    await flushErrors();
    const again = await getErrorGroup(tid, g.id);
    expect(again).toMatchObject({ status: 'nuevo', reopenedCount: 1, occurrences: 4, severity: 'critico', resolvedAt: null });
  });

  it('una cuenta no ve los errores de otra', async () => {
    reportError({ message: 'Error solo de la otra cuenta', source: 'pruebas', area: 'aislamiento', tenantId: other });
    await flushErrors();
    const [mine] = await listErrorGroups(other, { status: 'todos', source: 'pruebas' });
    expect(mine).toBeDefined();
    expect(await getErrorGroup(tid, mine.id)).toBeNull();
    expect((await setErrorStatus(tid, mine.id, 'ignorado', 'x')).ok).toBe(false);
    expect((await saveDiagnosis(tid, mine.id, { causa: 'c', arreglo: 'a' })).ok).toBe(false);
  });

  it('diagnóstico guardado pasa a «investigando»; botones solo para el dueño', async () => {
    const [g] = await listErrorGroups(tid, { status: 'todos', source: 'pruebas' });
    const r = await saveDiagnosis(tid, g.id, { causa: 'El adaptador leía solo el primer bloque', evidencia: 'lib/ai/adapters/anthropic.ts:49', arreglo: 'Unir los bloques de texto', archivos: ['lib/ai/adapters/anthropic.ts'], riesgo: 'bajo', confianza: 9 });
    expect(r.ok).toBe(true);
    const d = await getErrorGroup(tid, g.id);
    expect(d?.status).toBe('investigando');
    expect((d?.diagnosis as { confianza: number }).confianza).toBe(9);

    const no = await handleErrorButton({ tenantId: tid, data: `ig:${g.id}`, chatId: '1', by: 'x', isOwner: false });
    expect(no.alert).toBe(true);
    const yes = await handleErrorButton({ tenantId: tid, data: `ig:${g.id}`, chatId: '1', by: 'Enric', isOwner: true });
    expect(yes.keyboard).toBeNull();
    expect((await getErrorGroup(tid, g.id))?.status).toBe('ignorado');
    expect((await handleErrorButton({ tenantId: tid, data: 'zz:nada', chatId: '1', by: 'Enric', isOwner: true })).alert).toBe(true);
  });

  it('cifras, limpieza y diagnóstico automático: el SQL funciona y respeta el tope del día', async () => {
    const stats = await errorStats(tid);
    expect(stats.open + stats.fresh + stats.events24).toBeGreaterThanOrEqual(0);
    const evs0 = await db.select().from(sysErrorEvents).where(eq(sysErrorEvents.tenantId, tid));
    // Una muestra muy antigua se borra; las recientes se quedan.
    await db.update(sysErrorEvents).set({ createdAt: new Date(Date.now() - 400 * 86_400_000) }).where(eq(sysErrorEvents.id, evs0[0].id));
    const r = await runErrorHousekeeping(tid, new Date(Date.now() + 2 * 3_600_000));
    expect(r.purged).toBeGreaterThanOrEqual(1);
    expect(r.diagnosed).toBe(0); // diagnóstico automático apagado en esta cuenta
    const evs1 = await db.select().from(sysErrorEvents).where(eq(sysErrorEvents.tenantId, tid));
    expect(evs1.length).toBe(evs0.length - 1);
    // Con el diagnóstico automático encendido y un creador de trabajos falso: encarga como mucho N al día.
    const created: string[] = [];
    setAgentJobCreator(async (j) => {
      created.push(j.agentKey);
      return { ok: true, id: crypto.randomUUID() };
    });
    try {
      await saveErrorSettings(tid, { autoDiagnose: true, maxDiagnosesPerDay: 1 });
      reportError({ message: 'Error para el diagnóstico automático A', source: 'pruebas', area: 'auto', tenantId: tid });
      reportError({ message: 'Otro error distinto para el diagnóstico B', source: 'pruebas', area: 'auto2', tenantId: tid });
      await flushErrors();
      await db.update(sysErrorGroups).set({ firstSeen: new Date(Date.now() - 10 * 60_000) }).where(eq(sysErrorGroups.tenantId, tid));
      const r2 = await runErrorHousekeeping(tid);
      expect(r2.diagnosed).toBe(1);
      expect(created).toEqual(['mantenimiento']);
      expect((await runErrorHousekeeping(tid)).diagnosed).toBe(0); // tope del día alcanzado
      // Pedirlo otra vez enseguida: ya está en marcha.
      const [g] = (await listErrorGroups(tid, { status: 'todos' })).filter((x) => x.diagnosisRequestedAt);
      expect((await requestDiagnosis(tid, g.id, 'x')).ok).toBe(false);
    } finally {
      await saveErrorSettings(tid, { autoDiagnose: false });
    }
  });

  it('lo que se escribe con console.error en el servidor queda registrado (sin cuenta = sistema)', async () => {
    captureConsole();
    const marker = `Fallo de consola de prueba ${crypto.randomUUID()}`;
    console.error('[estrategia] prueba de consola:', new Error(marker));
    await flushErrors();
    const [g] = await db.select().from(sysErrorGroups).where(eq(sysErrorGroups.title, marker));
    expect(g).toMatchObject({ source: 'estrategia', area: 'estrategia prueba de consola', tenantId: null, severity: 'error' });
    await db.delete(sysErrorGroups).where(eq(sysErrorGroups.id, g.id));
  });

  it('los sondeos con valores distintos caen en un único grupo fijo de aviso', async () => {
    captureConsole();
    const before = (await db.select().from(sysErrorGroups).where(eq(sysErrorGroups.area, 'sondeos de seguridad')))[0]?.occurrences ?? 0;
    console.warn('The Server Reference ID did not match the expected format. Received "x". Read more: https://nextjs.org/docs/messages/failed-to-find-server-action');
    console.warn('The Server Reference ID did not match the expected format. Received "zz". Read more: https://nextjs.org/docs/messages/failed-to-find-server-action');
    await flushErrors();
    const gs = await db.select().from(sysErrorGroups).where(eq(sysErrorGroups.area, 'sondeos de seguridad'));
    expect(gs).toHaveLength(1);
    expect(gs[0]).toMatchObject({ source: 'sistema', severity: 'aviso', tenantId: null });
    expect(gs[0].occurrences - before).toBe(2);
    if (!before) await db.delete(sysErrorGroups).where(eq(sysErrorGroups.id, gs[0].id));
  });

  it('un formulario sin separador va a su grupo fijo de aviso; con separador sigue siendo un error', async () => {
    const groups = () => db.select().from(sysErrorGroups).where(eq(sysErrorGroups.title, MALFORMED_FORM_TITLE));
    const before = (await groups())[0]?.occurrences ?? 0;
    const ctx = { routePath: '/prueba-formulario', routeType: 'render' };
    reportRequestError(new TypeError('Failed to parse body as FormData.'), { path: '/x', method: 'POST', headers: { 'content-type': 'multipart/form-data' } }, ctx);
    reportRequestError(new TypeError('Failed to parse body as FormData.'), { path: '/x', method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=abc' } }, ctx);
    await flushErrors();
    const gs = await groups();
    expect(gs).toHaveLength(1);
    expect(gs[0]).toMatchObject({ source: 'sistema', area: 'sondeos de seguridad', severity: 'aviso', tenantId: null });
    expect(gs[0].occurrences - before).toBe(1);
    const real = await db.select().from(sysErrorGroups).where(eq(sysErrorGroups.area, 'render /prueba-formulario'));
    expect(real).toHaveLength(1);
    expect(real[0].severity).toBe('error');
    await db.delete(sysErrorGroups).where(eq(sysErrorGroups.id, real[0].id));
    if (!before) await db.delete(sysErrorGroups).where(eq(sysErrorGroups.id, gs[0].id));
  });

  // 2 dic 2026: un «unexpected end of file» sin capturar quedó en TRES grupos (el del oyente de proceso y dos líneas que
  // Next escribe en la consola con el mismo objeto). Ahora queda uno, el del oyente, en los dos órdenes posibles.
  it('un fallo de proceso que Next repite en la consola queda en un solo grupo (los dos órdenes)', async () => {
    captureConsole();
    const wait = () => new Promise((r) => setTimeout(r, PROCESS_ECHO_MS + 100));
    const groupsWith = async (marker: string) => (await db.select().from(sysErrorGroups)).filter((g) => g.title.includes(marker));
    // Excepción: nuestro oyente (monitor) va antes que el eco de Next.
    const m1 = `fallo de proceso ${crypto.randomUUID()}`;
    const e1 = new Error(m1);
    reportProcessError('excepcion', e1);
    console.error(' ⨯', 'uncaughtException:', e1);
    console.error(e1);
    await wait();
    await flushErrors();
    const g1 = await groupsWith(m1);
    expect(g1).toHaveLength(1);
    expect(g1[0]).toMatchObject({ area: 'excepción sin capturar', severity: 'critico' });
    // Promesa rechazada: el eco de Next puede llegar ANTES que nuestro oyente.
    const m2 = `promesa de proceso ${crypto.randomUUID()}`;
    const e2 = new Error(m2);
    console.error(' ⨯', 'unhandledRejection:', e2);
    reportProcessError('promesa', e2);
    await wait();
    await flushErrors();
    const g2 = await groupsWith(m2);
    expect(g2).toHaveLength(1);
    expect(g2[0].area).toBe('promesa rechazada sin capturar');
    // Un error suelto en la consola que NO es de proceso se sigue guardando.
    const m3 = `error suelto ${crypto.randomUUID()}`;
    console.error(new Error(m3));
    await wait();
    await flushErrors();
    const g3 = await groupsWith(m3);
    expect(g3).toHaveLength(1);
    await db.delete(sysErrorGroups).where(inArray(sysErrorGroups.id, [...g1, ...g2, ...g3].map((g) => g.id)));
  });

  it('borrar la cuenta borra sus errores (cascada)', async () => {
    const [g] = await listErrorGroups(other, { status: 'todos', source: 'pruebas' });
    await db.delete(tenants).where(eq(tenants.id, other));
    expect(await db.select().from(sysErrorGroups).where(eq(sysErrorGroups.id, g.id))).toHaveLength(0);
    expect(await db.select().from(sysErrorEvents).where(eq(sysErrorEvents.groupId, g.id))).toHaveLength(0);
  });
});
