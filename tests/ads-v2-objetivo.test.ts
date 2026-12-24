import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsGoals } from '@/lib/db/schema';
import { acuerdoRapido, maximo, problemaRespuesta, provisionales, respuestasDe, type Respuestas } from '@/lib/ads/objetivo-rapido';
import { emptyAgreement } from '@/lib/ads/revision-rules';
import { loginAs } from './fixtures';
import { agenciaFicticia, cuentaFicticia, pinta, type FixtureV2 } from './ads-v2-fixture';

vi.mock('next/navigation', () => ({
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  notFound: () => { throw new Error('NEXT_NOT_FOUND'); },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/dashboard/ads',
  useSearchParams: () => new URLSearchParams()
}));

const base = emptyAgreement('2026-12-01');
const HOY = '2026-12-20';
const r = (uno: number | null, dos: number | null, parte: number | null): Respuestas => ({ uno, dos, parte, fuente: 'cliente' });

describe('Objetivo rápido: cálculo', () => {
  it('los ejemplos que se enseñan son ciertos', () => {
    expect(maximo(base, 'tienda', r(60, 4, 25), null).valor).toBe(60);
    expect(maximo(base, 'contactos', r(600, 2, 25), null).valor).toBe(30);
  });
  it('sin las tres respuestas no hay cifra, ni un cero', () => {
    expect(maximo(base, 'tienda', r(60, null, 25), null)).toEqual({ valor: null, error: null });
    expect(maximo(base, 'tienda', r(0, 2, 25), null).valor).toBeNull();
    expect(maximo(base, 'contactos', r(600, 11, 25), null).valor).toBeNull();
    expect(problemaRespuesta('tienda', 'parte', 120)).toMatch(/entre 1 y 100/);
    expect(problemaRespuesta('tienda', 'dos', null)).toBeNull();
  });
  it('va y vuelve del acuerdo sin perder nada', () => {
    for (const tipo of ['tienda', 'contactos'] as const) expect(respuestasDe(acuerdoRapido(base, tipo, r(60, 3, 25), HOY), tipo)).toEqual(r(60, 3, 25));
  });
  it('un acuerdo completo no se resume en tres respuestas', () => {
    const f = acuerdoRapido(base, 'tienda', r(60, 3, 25), HOY);
    expect(respuestasDe({ ...f, services: [{ ...f.services[0], margin: 0.4 }] }, 'tienda')).toBeNull();
    expect(respuestasDe({ ...f, services: [f.services[0], f.services[0]] }, 'tienda')).toBeNull();
  });
  it('citas o leads cualificados son un acuerdo completo: pactar rápido no los cambia sin avisar', () => {
    const c = acuerdoRapido(base, 'contactos', r(600, 2, 25), HOY);
    expect(respuestasDe({ ...c, outcome: 'citas' }, 'contactos')).toBeNull();
    expect(respuestasDe({ ...c, leadType: 'cualificado' }, 'contactos')).toBeNull();
    expect(respuestasDe({ ...acuerdoRapido(base, 'tienda', r(60, 3, 25), HOY), leadType: 'cualificado' }, 'tienda')).toBeNull();
  });
  it('un pacto nuevo empieza hoy, no en la fecha del que sustituye', () => {
    expect(acuerdoRapido({ ...base, agreedOn: '2026-01-15' }, 'tienda', r(60, 3, 25), HOY).agreedOn).toBe(HOY);
  });
  it('conserva las reglas, el calendario y la capacidad que ya hubiera', () => {
    const f = acuerdoRapido({ ...base, rulesNoTocar: 'La campaña de marca', capacityPerWeek: 5 }, 'contactos', r(600, 2, 25), HOY);
    expect(f).toMatchObject({ rulesNoTocar: 'La campaña de marca', capacityPerWeek: 5, outcome: 'leads' });
  });
  it('solo critica los provisionales si suspende la mayoría', () => {
    const fila = (value: number, cpl30: number | null, kind = 'provisional') => ({ target: { value, kind }, cpl30 });
    expect(provisionales([fila(10, 20), fila(10, 20)])).toBeNull();
    expect(provisionales([fila(10, 20), fila(10, 20), fila(10, 5), fila(10, null), fila(10, 90, 'acordado')])).toEqual({ total: 3, incumplen: 2 });
    expect(provisionales([fila(10, 5), fila(10, 20), fila(10, 5)])).toBeNull();
  });
});

describe('Objetivo: pantalla y permisos', () => {
  let fx: FixtureV2;
  let tienda: Awaited<ReturnType<typeof cuentaFicticia>>;
  let contactos: Awaited<ReturnType<typeof cuentaFicticia>>;
  let sinTipo: Awaited<ReturnType<typeof cuentaFicticia>>;
  beforeAll(async () => {
    fx = await agenciaFicticia('objetivo');
    tienda = await cuentaFicticia(fx.tenantId, { nombre: 'Tienda Inventada', tipo: 'tienda', dias: 100 });
    contactos = await cuentaFicticia(fx.tenantId, { nombre: 'Taller Inventado', tipo: 'contactos', dias: 100, leads: 0 });
    sinTipo = await cuentaFicticia(fx.tenantId, { nombre: 'Cuenta Sin Tipo' });
  });
  afterAll(async () => { await loginAs(null); await fx.borrar(); });
  const abre = async (accountId: string) => pinta((await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/objetivo/page')).default({ params: Promise.resolve({ accountId }) }));

  it('las preguntas son las del tipo de cuenta', async () => {
    await loginAs(fx.users.editor);
    const a = (await abre(tienda.id)).texto;
    expect(a).toContain('¿Cuánto paga un cliente en su primer pedido?');
    expect(a).toContain('Coste máximo por venta');
    expect(a).toMatch(/ahora cada venta cuesta unos 10/);
    expect(a).toContain('no descuentan producto, envíos ni devoluciones');
    // Sin cuota en el acuerdo no se dice que falte restarla.
    expect(a).not.toContain('Falta restar la cuota');
    expect(a).toContain('Acuerdo completo');
    expect(a).toContain('Versiones');
    const b = (await abre(contactos.id)).texto;
    expect(b).toContain('De cada 10 contactos, ¿cuántos acaban comprando?');
    expect(b).toContain('Todavía no hay leads para comparar');
  });
  it('sin tipo no se pregunta nada y se dice quién lo elige', async () => {
    await loginAs(fx.users.editor);
    const e = await abre(sinTipo.id);
    expect(e.texto).toContain('Lo elige tu responsable');
    expect(e.texto).not.toMatch(/primer pedido|de cada 10 contactos/i);
    expect(e.html).not.toContain('/dashboard/ads/alta');
    await loginAs(fx.users.admin);
    expect((await abre(sinTipo.id)).html).toContain(`/dashboard/ads/alta?cuenta=${sinTipo.id}`);
  });
  it('pactar solo se ofrece al responsable', async () => {
    await loginAs(fx.users.editor);
    const e = (await abre(tienda.id)).texto;
    expect(e).toContain('Copiar para mi responsable');
    expect(e).not.toContain('Pactar el objetivo');
    await loginAs(fx.users.admin);
    expect((await abre(tienda.id)).texto).toContain('Pactar el objetivo');
    await loginAs(fx.users.lector);
    expect((await abre(tienda.id)).texto).not.toMatch(/Guardar borrador|Pactar el objetivo|Copiar para mi responsable/);
  });
  it('lo pactado con tres respuestas se guarda con la fórmula de siempre', async () => {
    const { saveAdsAgreementAction } = await import('@/lib/ads/revision-actions');
    const form = { ...acuerdoRapido(emptyAgreement('2026-12-01'), 'tienda', r(60, 4, 25), '2026-12-01'), agreedWith: 'Persona ficticia', budgetUsual: 300 };
    await loginAs(fx.users.editor);
    expect((await saveAdsAgreementAction(tienda.id, form, null)).ok).toBe(false);
    const filas = () => db.select().from(adsGoals).where(and(eq(adsGoals.tenantId, fx.tenantId), eq(adsGoals.clientId, tienda.clienteId!)));
    expect(await filas()).toHaveLength(0);
    await loginAs(fx.users.admin);
    expect(await saveAdsAgreementAction(tienda.id, form, null)).toMatchObject({ ok: true, cplMax: 60 });
    expect(await filas()).toHaveLength(1);
    const { texto } = await abre(tienda.id);
    expect(texto).toContain('máximo pactado: 60');
    expect(texto).toContain('1 versión');
  });
  it('el segundo pacto vale desde hoy en la zona de la cuenta y no pisa una versión más nueva', async () => {
    const { saveAdsAgreementAction } = await import('@/lib/ads/revision-actions');
    const { objetivoDatos } = await import('@/lib/ads/objetivo-datos');
    const { insertGoalVersion } = await import('@/lib/ads/revision-store');
    await loginAs(fx.users.admin);
    const filas = () => db.select().from(adsGoals).where(and(eq(adsGoals.tenantId, fx.tenantId), eq(adsGoals.clientId, tienda.clienteId!))).orderBy(adsGoals.version);
    const [primera] = await filas();
    expect(primera.validFrom).toBe('2026-12-01');
    // 23:30 UTC ya es el día siguiente en Madrid.
    expect((await objetivoDatos(fx.tenantId, tienda.id, true, new Date('2026-12-22T23:30:00Z')))!.hoy).toBe('2026-12-23');
    const d = (await objetivoDatos(fx.tenantId, tienda.id, true))!;
    const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
    const nuevo = { ...acuerdoRapido(d.vista.form, 'tienda', r(60, 2, 25), d.hoy), agreedWith: 'Persona ficticia', budgetUsual: 300 };
    expect(d.vista.form.agreedOn).toBe('2026-12-01');
    expect(await saveAdsAgreementAction(tienda.id, nuevo, 'Cambian los pedidos', 1)).toMatchObject({ ok: true, version: 2, cplMax: 30 });
    expect((await filas())[1]).toMatchObject({ validFrom: hoy });
    // Quien seguía mirando la versión 1 (o creía que no había ninguna) no la pisa.
    for (const vieja of [1, null]) expect(await saveAdsAgreementAction(tienda.id, nuevo, 'Otro cambio', vieja)).toMatchObject({ ok: false, error: expect.stringMatching(/ha cambiado mientras/) });
    // También dentro del bloqueo, por si las dos llegan a la vez.
    const { id: _id, version: _v, ...copia } = primera;
    expect(await insertGoalVersion(copia, 1)).toBeNull();
    expect(await filas()).toHaveLength(2);
  });
  it('un acuerdo por citas no se puede sustituir desde el objetivo rápido', async () => {
    const { saveAdsAgreementAction } = await import('@/lib/ads/revision-actions');
    await loginAs(fx.users.admin);
    const citas = { ...acuerdoRapido(emptyAgreement('2026-12-01'), 'contactos', r(600, 2, 25), '2026-12-01'), outcome: 'citas', agreedWith: 'Persona ficticia', budgetUsual: 300 };
    expect((await saveAdsAgreementAction(contactos.id, citas, null, null)).ok).toBe(true);
    const { texto, html } = await abre(contactos.id);
    expect(texto).toContain('ya tiene un acuerdo completo');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Pactar el objetivo/);
  });
});
