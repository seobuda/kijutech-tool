// F3 · Promoción de un solo club (16 dic 2026): de landing ficticia verificada a revisión de anuncios EXACTAMENTE UNA
// VEZ, en simulación. La entrada es la de verdad: las acciones del servidor de Operaciones → Pruebas con una sesión real
// firmada (admin, editor, lector, sin sesión y admin de otra cuenta). Base de datos real con dos cuentas propias que se
// borran al terminar. Cualquier llamada a la red es un fallo: el ensayo no puede salir de la herramienta.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq, inArray, like } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsSettings, opsSimEnvironments, roles, tenants, userRoles, users } from '@/lib/db/schema';
import { hashPassword } from '@/lib/auth/session';
import { ensureSimEnvironment, getSimEnvironment } from '@/lib/operaciones/sim/env';
import { discardPromoRehearsalAction, getPromoInboxAction, markPromoReviewedAction, runPromoPilotAction } from '@/lib/operaciones/sim/actions';
import { PROMO_NOTICE_PREFIX, PROMO_REVIEW_PREFIX } from '@/lib/operaciones/sim/promo-club';
import {
  brokenPromoInput,
  isFictitiousUrl,
  LEAD_FIELDS,
  NEGATIVE_LEADS,
  POSITIVE_LEAD,
  samplePromoInput,
  simulateSubmit,
  verifyPromo,
  type FakeLanding,
  type PromoInput
} from '@/lib/operaciones/sim/promo-club-core';
import { loginAs } from './fixtures';

const SLUG_A = 'seg-test-f3-promo-a';
const SLUG_B = 'seg-test-f3-promo-b';
// C: cuenta nueva SIN entorno de pruebas preparado (primer uso en frío). D: cuenta nueva cuyo slug de pruebas ya lo
// ocupa otra cuenta ficticia (señuelo), que nunca debe quedar asociada.
const SLUG_C = 'seg-test-f3-promo-c';
const SLUG_D = 'seg-test-f3-promo-d';
const ALL_SLUGS = [SLUG_A, SLUG_B, SLUG_C, SLUG_D].flatMap((s) => [s, `${s}-pruebas`]);
const EMAIL = (k: string) => `seg-test-f3-promo-${k}@kijutech.test`;

let ownerA = '';
let ownerB = '';
let ownerC = '';
let ownerD = '';
let decoyD = '';
let simA = '';
let simB = '';
const u: Record<'admin' | 'editor' | 'lector' | 'adminB' | 'adminC' | 'adminD', { id: number }> = {} as never;
const outside: string[] = [];

async function cleanup() {
  const owners = await db.select({ id: tenants.id }).from(tenants).where(inArray(tenants.slug, ALL_SLUGS));
  const ownerIds = owners.map((o) => o.id);
  const sims = ownerIds.length ? await db.select({ id: opsSimEnvironments.simTenantId }).from(opsSimEnvironments).where(inArray(opsSimEnvironments.tenantId, ownerIds)) : [];
  const ids = [...ownerIds, ...sims.map((s) => s.id)];
  const testUsers = await db.select({ id: users.id }).from(users).where(like(users.email, 'seg-test-f3-promo-%'));
  if (testUsers.length) {
    await db.delete(userRoles).where(inArray(userRoles.userId, testUsers.map((x) => x.id)));
    await db.delete(users).where(inArray(users.id, testUsers.map((x) => x.id)));
  }
  if (!ids.length) return;
  await db.delete(users).where(inArray(users.tenantId, ids));
  await db.delete(opsSimEnvironments).where(inArray(opsSimEnvironments.tenantId, ownerIds));
  await db.delete(tenants).where(inArray(tenants.id, ids));
}

async function makeUser(key: string, tenantId: string, role: string) {
  const [r] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, role)).limit(1);
  if (!r) throw new Error(`Falta el rol ${role}`);
  const [row] = await db
    .insert(users)
    .values({ tenantId, email: EMAIL(key), name: `Prueba F3 ${key}`, passwordHash: await hashPassword('F3-ficticia-12345'), role: 'member' })
    .returning({ id: users.id });
  await db.insert(userRoles).values({ userId: row.id, roleId: r.id });
  return { id: row.id };
}

const valid = (promoId: string, now = new Date()): PromoInput => {
  const s = samplePromoInput(now);
  return { ...s, expected: { ...s.expected, promoId } };
};

async function keysOf(tenantId: string, promoId: string) {
  const r = await db
    .select({ key: opsSettings.key })
    .from(opsSettings)
    .where(and(eq(opsSettings.tenantId, tenantId), inArray(opsSettings.key, [PROMO_REVIEW_PREFIX + promoId, PROMO_NOTICE_PREFIX + promoId])));
  return r.map((x) => x.key).sort();
}
const both = (promoId: string) => [PROMO_NOTICE_PREFIX + promoId, PROMO_REVIEW_PREFIX + promoId];

async function run(input: unknown) {
  const r = await runPromoPilotAction(input);
  if (!r.ok) throw new Error(`la acción falló: ${r.error}`);
  return r;
}

beforeAll(async () => {
  await cleanup();
  const [a] = await db.insert(tenants).values({ name: 'F3 cuenta A (prueba)', slug: SLUG_A }).returning({ id: tenants.id });
  const [b] = await db.insert(tenants).values({ name: 'F3 cuenta B (prueba)', slug: SLUG_B }).returning({ id: tenants.id });
  ownerA = a.id;
  ownerB = b.id;
  u.admin = await makeUser('admin', ownerA, 'admin');
  u.editor = await makeUser('editor', ownerA, 'editor');
  u.lector = await makeUser('lector', ownerA, 'lector');
  u.adminB = await makeUser('admin-b', ownerB, 'admin');
  const [c] = await db.insert(tenants).values({ name: 'F3 cuenta C (prueba, en frío)', slug: SLUG_C }).returning({ id: tenants.id });
  const [d] = await db.insert(tenants).values({ name: 'F3 cuenta D (prueba)', slug: SLUG_D }).returning({ id: tenants.id });
  const [decoy] = await db.insert(tenants).values({ name: 'F3 señuelo (prueba)', slug: `${SLUG_D}-pruebas` }).returning({ id: tenants.id });
  ownerC = c.id;
  ownerD = d.id;
  decoyD = decoy.id;
  u.adminC = await makeUser('admin-c', ownerC, 'admin');
  u.adminD = await makeUser('admin-d', ownerD, 'admin');
  // A propósito: ni C ni D pasan por ensureSimEnvironment.
  simA = (await ensureSimEnvironment(ownerA)).simTenantId;
  simB = (await ensureSimEnvironment(ownerB)).simTenantId;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
    outside.push(String(input instanceof Request ? input.url : input));
    throw new Error('Llamada a la red durante el ensayo F3');
  });
});

afterAll(async () => {
  vi.restoreAllMocks();
  await loginAs(null);
  await cleanup();
});

// ---------------------------------------------------------------------------------------------------------------
// Verificación pura
// ---------------------------------------------------------------------------------------------------------------

describe('F3 · verificación de la landing ficticia (puro)', () => {
  it('el ejemplo válido pasa todos los puntos', () => {
    const v = verifyPromo(samplePromoInput(new Date()), new Date());
    expect(v.checks.filter((c) => !c.ok)).toEqual([]);
    expect(v.ok).toBe(true);
    expect(v.checks.map((c) => c.code)).toEqual(['url', 'club', 'oferta', 'fechas', 'zona', 'vigencia', 'form_positivo', 'form_negativo']);
    expect(v.fingerprint).toMatch(/^[0-9a-f]{8}$/);
  });

  it('el ejemplo con errores bloquea con un arreglo accionable por cada punto', () => {
    const v = verifyPromo(brokenPromoInput(new Date()), new Date());
    expect(v.ok).toBe(false);
    const failed = v.checks.filter((c) => !c.ok);
    expect(failed.map((c) => c.code).sort()).toEqual(['club', 'form_negativo', 'vigencia', 'zona']);
    for (const c of failed) expect(c.fix, c.code).toBeTruthy();
    expect(failed.find((c) => c.code === 'form_negativo')!.detail).toContain('sin consentimiento');
  });

  it('el club se compara sin mayúsculas, tildes ni espacios de más; otro club bloquea', () => {
    const s = samplePromoInput(new Date());
    expect(verifyPromo({ ...s, landing: { ...s.landing, club: '  club  FICTÍCIO norte ' } }, new Date()).ok).toBe(true);
    expect(verifyPromo({ ...s, landing: { ...s.landing, club: 'Club Ficticio Norte y Sur' } }, new Date()).checks.find((c) => c.code === 'club')!.ok).toBe(false);
  });

  it('oferta: igualdad completa tras normalizar; contenerla no basta (15% no vale por 5%)', () => {
    const s = samplePromoInput(new Date());
    const offerOk = (expected: string, landing: string) =>
      verifyPromo({ ...s, expected: { ...s.expected, offer: expected }, landing: { ...s.landing, offer: landing } }, new Date()).checks.find((c) => c.code === 'oferta')!;
    expect(offerOk('5% de descuento', '15% de descuento').ok).toBe(false);
    expect(offerOk('5% de descuento', '5% de descuento en la matrícula').ok).toBe(false);
    expect(offerOk('Primera clase gratis', 'Primera clase gratis y matrícula reducida').ok).toBe(false);
    expect(offerOk('Primera clase gratis', 'Clase gratis').ok).toBe(false);
    const bad = offerOk('5% de descuento', '15% de descuento');
    expect(bad.detail).toContain('exactamente');
    expect(bad.fix).toContain('«5% de descuento»');
    // Solo se ignoran mayúsculas, tildes y espacios.
    expect(offerOk('5% de descuento', '  5%  DE DESCUENTO ').ok).toBe(true);
    expect(offerOk('Matrícula gratis', 'matricula gratis').ok).toBe(true);
    // El ejemplo válido usa la misma oferta en las dos partes.
    expect(s.landing.offer).toBe(s.expected.offer);
  });

  it('oferta y fechas distintas de las esperadas bloquean', () => {
    const s = samplePromoInput(new Date());
    const v = verifyPromo({ ...s, landing: { ...s.landing, offer: 'Matrícula gratis', validTo: s.landing.validFrom } }, new Date());
    expect(v.checks.filter((c) => !c.ok).map((c) => c.code)).toEqual(['oferta', 'fechas']);
    const bad = verifyPromo({ ...s, expected: { ...s.expected, validFrom: '2027-02-30', validTo: '2027-03-01' }, landing: { ...s.landing, validFrom: '2027-02-30', validTo: '2027-03-01' } }, new Date());
    expect(bad.checks.find((c) => c.code === 'fechas')!.detail).toContain('no existe');
    const reversed = verifyPromo({ ...s, expected: { ...s.expected, validFrom: '2027-03-10', validTo: '2027-03-01' } }, new Date());
    expect(reversed.checks.find((c) => c.code === 'fechas')!.detail).toContain('posterior');
  });

  it('vigencia con la fecha LOCAL del club (Santo Domingo y Madrid alrededor de medianoche)', () => {
    const base = samplePromoInput(new Date());
    const sd = (now: string, from: string, to: string) => {
      const input: PromoInput = {
        expected: { ...base.expected, validFrom: from, validTo: to, timezone: 'America/Santo_Domingo' },
        landing: { ...base.landing, validFrom: from, validTo: to, timezone: 'America/Santo_Domingo' }
      };
      return verifyPromo(input, new Date(now));
    };
    // 1 feb 03:30 UTC = 31 ene 23:30 en Santo Domingo (en Madrid ya es 1 feb): todavía vigente.
    const late = sd('2027-02-01T03:30:00Z', '2027-01-01', '2027-01-31');
    expect(late.ok).toBe(true);
    expect(late.localDate).toBe('2027-01-31');
    // 1 feb 04:30 UTC = 1 feb 00:30 en Santo Domingo: caducada.
    const expired = sd('2027-02-01T04:30:00Z', '2027-01-01', '2027-01-31');
    expect(expired.ok).toBe(false);
    expect(expired.checks.find((c) => c.code === 'vigencia')!.detail).toContain('Caducó el 2027-01-31');

    const md = (now: string) => {
      const input: PromoInput = {
        expected: { ...base.expected, validFrom: '2027-01-10', validTo: '2027-01-20', timezone: 'Europe/Madrid' },
        landing: { ...base.landing, validFrom: '2027-01-10', validTo: '2027-01-20', timezone: 'Europe/Madrid' }
      };
      return verifyPromo(input, new Date(now));
    };
    // 9 ene 22:30 UTC = 9 ene 23:30 en Madrid: aún no empieza (se puede revisar antes del arranque).
    expect(md('2027-01-09T22:30:00Z').checks.find((c) => c.code === 'vigencia')!.detail).toContain('Aún no empieza');
    // 9 ene 23:30 UTC = 10 ene 00:30 en Madrid: vigente.
    expect(md('2027-01-09T23:30:00Z').checks.find((c) => c.code === 'vigencia')!.detail).toContain('Vigente hoy, 2027-01-10');
  });

  it('zona horaria inválida o distinta de la del club bloquea', () => {
    const s = samplePromoInput(new Date());
    expect(verifyPromo({ ...s, expected: { ...s.expected, timezone: 'Marte/Olimpo' }, landing: { ...s.landing, timezone: 'Marte/Olimpo' } }, new Date()).checks.find((c) => c.code === 'zona')!.ok).toBe(false);
    expect(verifyPromo({ ...s, landing: { ...s.landing, timezone: 'Atlantic/Canary' } }, new Date()).checks.find((c) => c.code === 'zona')!.ok).toBe(false);
  });

  it('formulario: prueba positiva y control negativo, siempre sin red', () => {
    const form: FakeLanding['form'] = { fields: [...LEAD_FIELDS], required: [...LEAD_FIELDS], target: 'simulado' };
    expect(simulateSubmit(form, POSITIVE_LEAD).accepted).toBe(true);
    for (const n of NEGATIVE_LEADS) expect(simulateSubmit(form, n.values).accepted, n.label).toBe(false);
    // Consentimiento no obligatorio: el control negativo lo detecta.
    expect(simulateSubmit({ ...form, required: ['nombre', 'email', 'telefono'] }, NEGATIVE_LEADS[0].values).accepted).toBe(true);
    // Destino que no es el simulado: no se envía nada, ni el contacto válido.
    expect(simulateSubmit({ ...form, target: 'https://club-norte.example/enviar' }, POSITIVE_LEAD)).toEqual({ accepted: false, reason: 'destino no simulado: no se envía nada' });
    const s = samplePromoInput(new Date());
    const noPhone = verifyPromo({ ...s, landing: { ...s.landing, form: { ...form, fields: ['nombre', 'email', 'consentimiento'], required: ['nombre', 'email', 'consentimiento'] } } }, new Date());
    expect(noPhone.checks.find((c) => c.code === 'form_positivo')!.detail).toContain('telefono');
    const external = verifyPromo({ ...s, landing: { ...s.landing, form: { ...form, target: 'https://club-norte.example/enviar' } } }, new Date());
    expect(external.checks.filter((c) => !c.ok).map((c) => c.code)).toEqual(['form_positivo', 'form_negativo']);
  });

  it('solo direcciones https ficticias (dominios reservados, sin credenciales ni puerto)', () => {
    for (const ok of ['https://club-norte.example/promo', 'https://a.example.com/x', 'https://promo.test/', 'https://x.invalid/p']) expect(isFictitiousUrl(ok), ok).toBe(true);
    for (const bad of ['http://club-norte.example/', 'https://clubpilates.com/promo', 'https://user:pw@club.example/', 'https://club.example:8443/', 'javascript:alert(1)', 'https://example.com.evil.net/']) {
      expect(isFictitiousUrl(bad), bad).toBe(false);
    }
  });

  it('entrada mal formada: bloquea con el campo concreto, sin calcular nada más', () => {
    const v = verifyPromo({ expected: { promoId: 'X' } }, new Date());
    expect(v.ok).toBe(false);
    expect(v.checks).toHaveLength(1);
    expect(v.checks[0].code).toBe('entrada');
    const s = samplePromoInput(new Date());
    expect(verifyPromo({ ...s, extra: 1 }, new Date()).checks[0].code).toBe('entrada');
    expect(verifyPromo({ ...s, expected: { ...s.expected, promoId: '../otra-clave' } }, new Date()).checks[0].detail).toContain('expected.promoId');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Desde la entrada real: acciones del servidor con sesión
// ---------------------------------------------------------------------------------------------------------------

describe('F3 · ensayo de punta a punta desde Operaciones → Pruebas', () => {
  it('bloqueo accionable sin escribir nada; tras corregir, una revisión pendiente y su aviso, persistentes', async () => {
    await loginAs(u.admin);
    const id = 'f3-club-norte';
    const broken = brokenPromoInput(new Date());
    const blocked = await run({ ...broken, expected: { ...broken.expected, promoId: id } });
    expect(blocked.outcome.status).toBe('bloqueada');
    expect(blocked.outcome.verdict.checks.filter((c) => !c.ok).every((c) => c.fix)).toBe(true);
    expect(await keysOf(simA, id)).toEqual([]);

    // Corregir y reintentar.
    const created = await run(valid(id));
    expect(created.outcome.status).toBe('creada');
    expect(await keysOf(simA, id)).toEqual(both(id));
    const review = created.inbox.reviews.find((r) => r.promoId === id)!;
    expect(review).toMatchObject({ status: 'pendiente', club: 'Club Ficticio Norte', offer: 'Primera clase gratis', timezone: 'Europe/Madrid', simulated: true, createdBy: 'Prueba F3 admin' });
    expect(review.checks.map((c) => c.label)).toContain('Formulario: control negativo');
    const notice = created.inbox.notices.find((n) => n.promoId === id)!;
    expect(notice).toMatchObject({ channel: 'aviso interno simulado', sent: false, to: 'Ads (simulado)' });
    expect(notice.text).toContain('no se ha publicado');

    // Recargar la pantalla: sigue ahí.
    const again = await getPromoInboxAction();
    expect(again.ok && again.inbox.reviews.filter((r) => r.promoId === id)).toHaveLength(1);
    // Nada en la cuenta real.
    const realRows = await db.select({ key: opsSettings.key }).from(opsSettings).where(and(eq(opsSettings.tenantId, ownerA), like(opsSettings.key, 'promo\\_ads\\_%')));
    expect(realRows).toEqual([]);
  });

  it('repetir no crea otra revisión, tampoco con otra versión de la landing', async () => {
    await loginAs(u.admin);
    const id = 'f3-club-norte';
    const same = await run(valid(id));
    expect(same.outcome.status).toBe('ya_en_bandeja');
    expect(same.outcome.status === 'ya_en_bandeja' && same.outcome.sameVersion).toBe(true);
    const v = valid(id);
    // Otra versión que también pasa (la oferta ya no admite texto extra): otra dirección ficticia.
    const other = await run({ ...v, landing: { ...v.landing, url: 'https://club-norte.example/promo-v2' } });
    expect(other.outcome.status).toBe('ya_en_bandeja');
    expect(other.outcome.status === 'ya_en_bandeja' && other.outcome.sameVersion).toBe(false);
    expect(await keysOf(simA, id)).toEqual(both(id));
    expect(other.inbox.reviews.filter((r) => r.promoId === id)).toHaveLength(1);
  });

  it('seis pulsaciones a la vez: exactamente una revisión y un aviso', async () => {
    await loginAs(u.admin);
    const id = 'f3-club-concurrente';
    const results = await Promise.all(Array.from({ length: 6 }, () => run(valid(id))));
    const statuses = results.map((r) => r.outcome.status).sort();
    expect(statuses.filter((s) => s === 'creada')).toHaveLength(1);
    expect(statuses.filter((s) => s === 'ya_en_bandeja')).toHaveLength(5);
    expect(await keysOf(simA, id)).toEqual(both(id));
  });

  it('primer uso en frío: seis ensayos a la vez en una cuenta sin entorno crean UNA cuenta de pruebas y una revisión', async () => {
    expect(await getSimEnvironment(ownerC)).toBeNull();
    await loginAs(u.adminC);
    const id = 'f3-club-frio';
    const results = await Promise.all(Array.from({ length: 6 }, () => runPromoPilotAction(valid(id))));
    expect(results.filter((r) => !r.ok)).toEqual([]);
    const statuses = results.map((r) => (r.ok ? r.outcome.status : 'error'));
    expect(statuses.filter((s) => s === 'creada')).toHaveLength(1);
    expect(statuses.filter((s) => s === 'ya_en_bandeja')).toHaveLength(5);
    // Un solo entorno registrado para C, con su propia cuenta de pruebas (ni la real ni la de otra cuenta).
    const envRows = await db.select({ sim: opsSimEnvironments.simTenantId }).from(opsSimEnvironments).where(eq(opsSimEnvironments.tenantId, ownerC));
    expect(envRows).toHaveLength(1);
    const simC = envRows[0].sim;
    expect([ownerC, ownerA, ownerB, simA, simB, decoyD]).not.toContain(simC);
    const simTenants = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, `${SLUG_C}-pruebas`));
    expect(simTenants.map((t) => t.id)).toEqual([simC]);
    expect(await keysOf(simC, id)).toEqual(both(id));
    expect(await keysOf(ownerC, id)).toEqual([]);
    // Ya en caliente: otra promoción de C va a la misma cuenta de pruebas.
    expect((await run(valid('f3-club-frio-2'))).outcome.status).toBe('creada');
    expect(await keysOf(simC, 'f3-club-frio-2')).toEqual(both('f3-club-frio-2'));
  });

  it('en frío nunca adopta por slug una cuenta que no es su entorno: falla sin escribir nada', async () => {
    await loginAs(u.adminD);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const results = await Promise.all(Array.from({ length: 3 }, () => runPromoPilotAction(valid('f3-club-senuelo'))));
    errors.mockRestore();
    for (const r of results) expect(r.ok).toBe(false);
    expect(await getSimEnvironment(ownerD)).toBeNull();
    expect(await db.select({ id: opsSimEnvironments.id }).from(opsSimEnvironments).where(eq(opsSimEnvironments.simTenantId, decoyD))).toEqual([]);
    expect(await db.select({ key: opsSettings.key }).from(opsSettings).where(inArray(opsSettings.tenantId, [ownerD, decoyD]))).toEqual([]);
  });

  it('un corte a mitad de la escritura no deja ni revisión ni aviso; el reintento deja uno de cada', async () => {
    await loginAs(u.admin);
    const id = 'f3-club-corte';
    const original = db.transaction.bind(db);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const spy = vi.spyOn(db, 'transaction').mockImplementationOnce((async (fn: (tx: unknown) => Promise<unknown>) =>
      original(async (tx) => {
        await fn(tx); // revisión y aviso ya insertados dentro de la transacción…
        throw new Error('corte simulado'); // …y se cae antes de confirmar
      })) as never);
    const cut = await runPromoPilotAction(valid(id));
    spy.mockRestore();
    errors.mockRestore();
    expect(cut.ok).toBe(false);
    expect(await keysOf(simA, id)).toEqual([]);
    const retry = await run(valid(id));
    expect(retry.outcome.status).toBe('creada');
    expect(await keysOf(simA, id)).toEqual(both(id));
  });

  it('marcar revisada y descartar el ensayo; repetir tras descartar vuelve a crear una sola', async () => {
    await loginAs(u.admin);
    const id = 'f3-club-norte';
    const marked = await markPromoReviewedAction(id);
    expect(marked.ok && marked.inbox.reviews.find((r) => r.promoId === id)).toMatchObject({ status: 'revisada', reviewedBy: 'Prueba F3 admin' });
    // Repetir una revisada no la reabre ni duplica.
    const rerun = await run(valid(id));
    expect(rerun.outcome.status === 'ya_en_bandeja' && rerun.outcome.review.status).toBe('revisada');
    const gone = await discardPromoRehearsalAction(id);
    expect(gone.ok && gone.inbox.reviews.some((r) => r.promoId === id)).toBe(false);
    expect(await keysOf(simA, id)).toEqual([]);
    expect((await run(valid(id))).outcome.status).toBe('creada');
    expect(await keysOf(simA, id)).toEqual(both(id));
    // Identificador no válido: error claro, nada borrado.
    const bad = await discardPromoRehearsalAction('../todo');
    expect(bad).toEqual({ ok: false, error: 'Identificador de promoción no válido' });
    const missing = await markPromoReviewedAction('f3-no-existe');
    expect(missing).toEqual({ ok: false, error: 'Esa revisión ya no está.' });
  });

  it('aislamiento: otra cuenta tiene su propia bandeja y no ve, marca ni borra la de la primera', async () => {
    await loginAs(u.adminB);
    const before = await getPromoInboxAction();
    expect(before.ok && before.inbox.reviews).toEqual([]);
    const id = 'f3-club-norte'; // mismo identificador que en la cuenta A
    expect((await run(valid(id))).outcome.status).toBe('creada');
    expect(await keysOf(simB, id)).toEqual(both(id));
    expect(await markPromoReviewedAction('f3-club-concurrente')).toEqual({ ok: false, error: 'Esa revisión ya no está.' });
    await discardPromoRehearsalAction('f3-club-concurrente');
    expect(await keysOf(simA, 'f3-club-concurrente')).toEqual(both('f3-club-concurrente'));
    const inboxB = await getPromoInboxAction();
    expect(inboxB.ok && inboxB.inbox.reviews.map((r) => r.promoId)).toEqual([id]);
    // Cada cuenta tiene su cuenta de pruebas.
    expect(simA).not.toBe(simB);
    expect((await getSimEnvironment(ownerB))?.simTenantId).toBe(simB);
  });

  it('permisos: editor, lector y sin sesión no ensayan, no ven la bandeja ni escriben', async () => {
    const id = 'f3-club-permisos';
    for (const who of [u.editor, u.lector, null]) {
      await loginAs(who);
      for (const r of [await runPromoPilotAction(valid(id)), await getPromoInboxAction(), await markPromoReviewedAction('f3-club-norte'), await discardPromoRehearsalAction('f3-club-norte')]) {
        expect(r.ok).toBe(false);
        expect(!r.ok && r.error).toMatch(/No tienes permiso|No autenticado/);
      }
    }
    expect(await keysOf(simA, id)).toEqual([]);
    expect(await keysOf(simA, 'f3-club-norte')).toEqual(both('f3-club-norte'));
  });

  it('ni una llamada a la red en todo el ensayo', () => {
    expect(outside).toEqual([]);
  });
});
