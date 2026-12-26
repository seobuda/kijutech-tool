import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { barraRango, epoca, leeFactura, lecturaGasto, lecturaResultado, prontoParaProyectar, proyeccionGasto, puedeCerrar, ritmoDelMes, type Prevision } from '@/lib/ads/mes-v2';
import { closeMonth, monthEnd, prevMonth } from '@/lib/ads/revision-rules';
import { addDays } from '@/lib/ads/rules';
import { diaDelRitmo } from '@/lib/ads/cierre-rules';
import { createElement } from 'react';
import { and, eq, gte } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsBudgets, adsCampaigns, adsDailyCampaign, adsDailyCoverage, adsMonthCloses } from '@/lib/db/schema';
import { mesDatos } from '@/lib/ads/mes-datos';
import { loginAs } from './fixtures';
import { agenciaFicticia, cuentaFicticia, pinta, type FixtureV2 } from './ads-v2-fixture';

it('de madrugada el ritmo se calcula como la noche anterior; el día 1 y desde las 07:00, no', () => {
  const tz = 'Europe/Madrid', hasta24 = new Set(['2026-12-23', '2026-12-24']);
  expect(diaDelRitmo(new Date('2026-12-25T23:17:00Z'), tz, hasta24)).toEqual({ today: '2026-12-25', hasta: '2026-12-24' });
  expect(diaDelRitmo(new Date('2026-12-26T05:59:00Z'), tz, hasta24).hasta).toBe('2026-12-24');
  expect(diaDelRitmo(new Date('2026-12-26T06:00:00Z'), tz, hasta24)).toEqual({ today: '2026-12-26', hasta: null });
  expect(diaDelRitmo(new Date('2026-12-26T03:00:00Z'), tz, new Set(['2026-12-25']))).toEqual({ today: '2026-12-26', hasta: null });
  // El día 2 la fecha es de otro mes: no se ve, porque hasta el día 10 no hay previsión.
  expect(prontoParaProyectar('2027-01-02')).toBe(true);
  expect(diaDelRitmo(new Date('2027-01-01T23:17:00Z'), tz, new Set())).toEqual({ today: '2027-01-01', hasta: '2026-12-31' });
  expect(diaDelRitmo(new Date('2026-12-31T23:17:00Z'), tz, new Set())).toEqual({ today: '2027-01-01', hasta: null });
});

it('el día 10 es el primero con 7 días maduros: antes no se proyecta', () => {
  expect(['2027-01-01', '2027-01-09', '2027-01-10', '2027-01-31'].map(prontoParaProyectar)).toEqual([true, true, false, false]);
});

vi.mock('next/navigation', () => ({
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  notFound: () => { throw new Error('NEXT_NOT_FOUND'); },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/dashboard/ads',
  useSearchParams: () => new URLSearchParams()
}));

const dias = (de: string, a: string) => { const o: string[] = []; for (let d = de; d <= a; d = addDays(d, 1)) o.push(d); return o; };
const cierre = (hoy: string, o: { porDia?: number; coste?: number; faltan?: string[]; ref?: number | null } = {}) => {
  const lista = dias('2026-10-01', hoy);
  return closeMonth({
    month: '2026-10-01', today: hoy, daily: lista.map((day) => ({ day, cost: o.coste ?? 10, conversions: o.porDia ?? 1, clicks: 5 })), covered: new Set(lista.filter((d) => !o.faltan?.includes(d))),
    reference: o.ref === null ? null : { amount: o.ref ?? 310, mode: 'presupuestos' }, band: null
  });
};
const prev = (o: Partial<Prevision> = {}): Prevision => ({ mes: '2026-10-01', ok: true, bajo: 14, probable: 36, alto: 75, gasto: 300, motivo: null, temporada: 1, ...o });

describe('Mes v2: lectura de las cifras', () => {
  it('no proyecta con menos de una semana madura ni con días sin descargar', () => {
    expect(ritmoDelMes(cierre('2026-10-02'))).toBeNull();
    expect(ritmoDelMes(cierre('2026-10-08'))).toBeNull();
    expect(ritmoDelMes(cierre('2026-10-20', { faltan: ['2026-10-05'] }))).toBeNull();
    expect(ritmoDelMes(cierre('2026-10-20'))).toBeCloseTo(31);
  });
  it('sin referencia o con huecos no dice que el gasto es normal', () => {
    expect(lecturaGasto(cierre('2026-10-20', { ref: null })).tono).toBe('neutro');
    expect(lecturaGasto(cierre('2026-10-20', { faltan: ['2026-10-05'] })).tono).toBe('neutro');
    expect(lecturaGasto(cierre('2026-10-20'))).toEqual({ texto: 'Normal: no hay que tocar presupuestos.', tono: 'bien' });
    expect(lecturaGasto(cierre('2026-10-20', { coste: 30 }))).toEqual({ texto: 'Por encima de los presupuestos diarios: díselo a tu responsable.', tono: 'ojo' });
    // Solo se dice «pactado» si hay un acuerdo con el cliente.
    expect(lecturaGasto({ ...cierre('2026-10-20', { coste: 30 }), reference: { amount: 310, mode: 'acuerdo' } }).texto).toContain('Por encima de lo pactado');
    // Un solo día flojo no permite decir que una campaña se ha parado.
    expect(lecturaGasto(cierre('2026-10-04', { coste: 1 }))).toMatchObject({ tono: 'neutro', texto: expect.stringContaining('pronto') });
  });
  it('usa el ritmo que le dan y, con el presupuesto recién cambiado, no dice cómo acabará', () => {
    const base = { month: '2026-10-01', today: '2026-10-20', daily: dias('2026-10-01', '2026-10-20').map((day) => ({ day, cost: 10, conversions: 1 })), covered: new Set(dias('2026-10-01', '2026-10-20')), reference: { amount: 310, mode: 'presupuestos' as const }, band: null };
    const c = closeMonth({ ...base, pace: { projection: 200, pending: null, complete: true } });
    expect(c).toMatchObject({ projection: 200, verdict: 'por_debajo', deviation: -0.3548 });
    expect(proyeccionGasto(c)).toBe(200);
    const recien = closeMonth({ ...base, pace: { projection: 200, pending: 'cambio', complete: true } });
    expect(proyeccionGasto(recien)).toBeNull();
    expect(lecturaGasto(recien)).toMatchObject({ tono: 'neutro', texto: expect.stringContaining('acaba de cambiar') });
    // Sin presupuesto previsto no hay cifra, como en Resumen y Revisión.
    expect(proyeccionGasto(closeMonth({ ...base, reference: null, pace: { projection: 200, pending: null, complete: true } }))).toBeNull();
    // Un mes terminado y maduro es lo gastado, no una previsión.
    expect(closeMonth({ ...base, today: '2026-11-10', pace: { projection: 999, pending: 'cambio', complete: false } })).toMatchObject({ projection: 200, monthMature: true });
  });
  it('compara el ritmo con el rango, no solo con lo más probable', () => {
    expect(lecturaResultado(45, prev())!.texto).toBe('Vas por encima.');
    expect(lecturaResultado(20, prev())!.tono).toBe('neutro');
    expect(lecturaResultado(5, prev())!.tono).toBe('ojo');
    expect(lecturaResultado(45, prev({ ok: false }))).toBeNull();
    expect(lecturaResultado(null, prev())).toBeNull();
  });
  it('la barra cabe siempre entre 0 y 100', () => {
    const b = barraRango(prev(), 200)!;
    for (const x of [b.desde, b.hasta, b.probable, b.ritmo!]) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(100); }
    expect(barraRango(prev({ ok: false }), 10)).toBeNull();
  });
  it('solo habla de la época si se nota', () => {
    expect(epoca(prev({ temporada: 0.95 }))).toBeNull();
    expect(epoca(prev({ temporada: 0.6 }))).toEqual({ flojo: true, porcentaje: 40 });
  });
  it('lee la factura con un margen pequeño', () => {
    expect(leeFactura('', null, 100).estado).toBe('vacia');
    expect(leeFactura('x', null, 100).estado).toBe('ilegible');
    expect(leeFactura('100,50', 100.5, 100).estado).toBe('coincide');
    expect(leeFactura('150', 150, 100)).toEqual({ estado: 'difiere', diferencia: 50 });
  });
  it('no deja confirmar el cierre con una factura que no se entiende ni con el mes a medias', () => {
    expect(puedeCerrar(null, leeFactura('1.2.3,', null, 100))).toBe(false);
    expect(puedeCerrar('Faltan días.', leeFactura('100', 100, 100))).toBe(false);
    expect(puedeCerrar(null, leeFactura('', null, 100))).toBe(true);
    expect(puedeCerrar(null, leeFactura('150', 150, 100))).toBe(true);
  });
});

describe('Mes v2: pantalla, permisos y cierre', () => {
  let fx: FixtureV2;
  let otra: FixtureV2;
  let tienda: Awaited<ReturnType<typeof cuentaFicticia>>;
  let sinTipo: Awaited<ReturnType<typeof cuentaFicticia>>;
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  const anterior = prevMonth(hoy);
  beforeAll(async () => {
    fx = await agenciaFicticia('mes');
    otra = await agenciaFicticia('mes-otra');
    tienda = await cuentaFicticia(fx.tenantId, { nombre: 'Tienda Inventada', tipo: 'tienda', leads: 2, dias: 160 });
    sinTipo = await cuentaFicticia(fx.tenantId, { nombre: 'Cuenta Sin Tipo', leads: 1, dias: 40 });
  });
  afterAll(async () => { await loginAs(null); await fx.borrar(); await otra.borrar(); });
  const abre = async (accountId: string, sp: Record<string, string> = {}) =>
    pinta((await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/mes/page')).default({ params: Promise.resolve({ accountId }), searchParams: Promise.resolve(sp) }));

  it('abre el mes en curso y ofrece cerrar el anterior', async () => {
    await loginAs(fx.users.editor);
    const { texto, html } = await abre(tienda.id);
    expect(texto).toContain('Mes y presupuesto');
    expect(texto).toMatch(/va así/);
    expect(texto).toMatch(/está sin cerrar/);
    expect(texto).toContain('Coste por venta');
    expect(texto).toContain('de 3 pasos');
    expect(html).toContain(`/informe?mes=${anterior}`);
    // Nada de lo anterior desaparece.
    for (const t of ['Presupuestos diarios propuestos', 'aciertos anteriores', 'escenarios de presupuesto', 'Recalcular ahora']) expect(texto).toContain(t);
  });
  it('Mes y Resumen dan la misma previsión de gasto, también si el gasto acaba de subir', async () => {
    const { portfolioView } = await import('@/lib/ads/views');
    const ahora = new Date(`${anterior.slice(0, 8)}20T12:00:00Z`);
    const cuenta = await cuentaFicticia(fx.tenantId, { nombre: 'Gasto Que Sube', tipo: 'contactos', leads: 1, dias: 120 });
    await db.insert(adsBudgets).values({ tenantId: fx.tenantId, accountId: cuenta.id, nativeId: 'ritmo-1', amount: '20', period: 'DAILY', status: 'ENABLED' });
    await db.update(adsCampaigns).set({ budgetNativeId: 'ritmo-1' }).where(eq(adsCampaigns.id, cuenta.campaignId));
    await db.update(adsDailyCampaign).set({ cost: '30' }).where(and(eq(adsDailyCampaign.accountId, cuenta.id), gte(adsDailyCampaign.day, `${anterior.slice(0, 8)}13`)));
    const mes = (await mesDatos(fx.tenantId, cuenta.id, null, ahora))!.mes.computed.close;
    const fila = (await portfolioView(fx.tenantId, ahora)).rows.find((r) => r.accountId === cuenta.id)!;
    expect(fila.projection).toEqual(expect.any(Number));
    expect(proyeccionGasto(mes)).toBe(fila.projection);
    expect(mes.reference).toEqual(fila.reference);
    // De madrugada ayer aún no puede estar cerrado: se mantiene la previsión de la noche anterior, con su fecha.
    const noche = (await portfolioView(fx.tenantId, new Date(`${anterior.slice(0, 8)}19T18:00:00Z`))).rows.find((r) => r.accountId === cuenta.id)!;
    await db.update(adsDailyCoverage).set({ complete: false }).where(and(eq(adsDailyCoverage.accountId, cuenta.id), eq(adsDailyCoverage.day, `${anterior.slice(0, 8)}19`)));
    const madrugada = new Date(`${anterior.slice(0, 8)}20T00:17:00Z`);
    const filaMadrugada = (await portfolioView(fx.tenantId, madrugada)).rows.find((r) => r.accountId === cuenta.id)!;
    const mesMadrugada = (await mesDatos(fx.tenantId, cuenta.id, null, madrugada))!;
    expect(filaMadrugada).toMatchObject({ projection: noche.projection, paceComplete: true, paceHasta: `${anterior.slice(0, 8)}18` });
    expect(noche.paceHasta).toBeNull();
    expect(proyeccionGasto(mesMadrugada.mes.computed.close)).toBe(noche.projection);
    const { VaAsi } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/mes/bloques');
    expect((await pinta(createElement(VaAsi, { d: mesMadrugada }))).texto).toMatch(/Suma de presupuestos diarios: .*con datos hasta el 18/);
    // Pasada la espera, sin descargar ayer, la previsión lo contaría como 0: ninguna de las dos la da y ambas dicen el mismo motivo.
    const sinAyer = (await mesDatos(fx.tenantId, cuenta.id, null, ahora))!.mes.computed;
    const filaSinAyer = (await portfolioView(fx.tenantId, ahora)).rows.find((r) => r.accountId === cuenta.id)!;
    expect(sinAyer.close.complete).toBe(true);
    expect(proyeccionGasto(sinAyer.close)).toBeNull();
    expect(filaSinAyer.paceComplete).toBe(false);
    const { motivoSinRitmo } = await import('@/lib/ads/cartera-rules');
    expect(lecturaGasto(sinAyer.close).texto).toBe(motivoSinRitmo(filaSinAyer)!.frase);
    // La cuenta por igual entre días daría otra cifra: si coincidieran, la prueba no diría nada.
    expect(Math.abs((mes.spend! / mes.elapsed) * 30 - fila.projection!)).toBeGreaterThan(50);
  });
  it('solo el responsable ve el botón de cerrar', async () => {
    await loginAs(fx.users.editor);
    const junior = (await abre(tienda.id)).html;
    expect(junior).not.toContain('>Cerrar el mes</button>');
    expect(junior).toContain('Pasar a mi responsable');
    await loginAs(fx.users.admin);
    expect((await abre(tienda.id)).html).toContain('>Cerrar el mes</button>');
    await loginAs(fx.users.lector);
    const lector = (await abre(tienda.id)).html;
    expect(lector).not.toContain('Importe de la factura');
    expect(lector).not.toContain('Pasar a mi responsable');
  });
  it('sin tipo de cuenta no dice leads ni ventas', async () => {
    await loginAs(fx.users.editor);
    const { texto } = await abre(sinTipo.id);
    expect(texto).toContain('Coste por conversión');
    expect(texto).not.toMatch(/Coste por (lead|venta)/);
  });
  it('un mes pasado se abre para cerrarlo a él', async () => {
    await loginAs(fx.users.admin);
    const { texto } = await abre(tienda.id, { mes: prevMonth(anterior) });
    expect(texto).toMatch(/fue así/);
  });
  it('una cuenta de otra agencia o inventada no existe', async () => {
    await loginAs(otra.users.admin);
    await expect(abre(tienda.id)).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(abre('no-es-un-id')).rejects.toThrow('NEXT_NOT_FOUND');
  });
  it('cerrar y pactar solo lo puede hacer el responsable, también en el servidor', async () => {
    const { closeAdsMonthAction, saveAdsAgreementAction } = await import('@/lib/ads/revision-actions');
    for (const rol of ['lector', 'editor'] as const) {
      await loginAs(fx.users[rol]);
      expect(await closeAdsMonthAction(tienda.id, anterior, null, null)).toMatchObject({ ok: false, error: 'No tienes permiso para hacer esto' });
      expect(await saveAdsAgreementAction(tienda.id, {}, null)).toMatchObject({ ok: false, error: 'No tienes permiso para hacer esto' });
    }
    await loginAs(otra.users.admin);
    expect((await closeAdsMonthAction(tienda.id, anterior, null, null)).ok).toBe(false);
  });
  const cierra = async (d: NonNullable<Awaited<ReturnType<typeof mesDatos>>>, o: { canEdit?: boolean; isAdmin?: boolean } = {}) => {
    const { Cierre } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/mes/bloques');
    return pinta(createElement(Cierre, { d, canEdit: o.canEdit ?? true, isAdmin: o.isAdmin ?? true }));
  };
  const SIN_JUICIO = /dentro de lo que|fuera de lo que|sobre lo pactado|sobre los presupuestos|mejor que|peor que/;
  it('acabado pero sin madurar: cifras parciales, sin comparar, sin cotejar la factura y sin poder cerrar', async () => {
    // Día 1 del mes siguiente: los últimos días del mes aún no han madurado.
    const d = (await mesDatos(fx.tenantId, tienda.id, null, new Date(`${hoy.slice(0, 7)}-01T12:00:00Z`)))!;
    expect(d.cierre.finished).toBe(true);
    expect(d.cierre.computed.blockedReason).toMatch(/madurar/);
    const { texto, html } = await cierra(d);
    expect(texto.match(/parcial, hasta el/g)).toHaveLength(3);
    expect(texto).not.toMatch(SIN_JUICIO);
    expect(texto).toContain('coincide con el gasto del mes');
    expect(texto).not.toContain('Importe de la factura');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Cerrar el mes/);
    const { VaAsi } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/mes/bloques');
    const va = (await pinta(createElement(VaAsi, { d: { ...d, mes: d.cierre } }))).texto;
    expect(va).toMatch(/, de momento/);
    expect(va).toMatch(/Gastado hasta el/);
    expect(va).not.toMatch(/fue así/);
    // Quien solo mira no tiene nada que pulsar.
    expect((await cierra(d, { canEdit: false, isAdmin: false })).html).not.toMatch(/<button|Pasar a mi responsable/);
  });
  it('con días sin descargar también son parciales, y lo dice', async () => {
    const dia = and(eq(adsDailyCoverage.accountId, tienda.id), eq(adsDailyCoverage.day, addDays(anterior, 4)));
    await db.update(adsDailyCoverage).set({ complete: false }).where(dia);
    try {
      const d = (await mesDatos(fx.tenantId, tienda.id, null))!;
      expect(d.cierre.computed.blockedReason).not.toBeNull();
      const { texto } = await cierra(d);
      expect(texto).toMatch(/con 1 día sin descargar/);
      expect(texto).not.toMatch(SIN_JUICIO);
      expect(texto).not.toContain('Importe de la factura');
    } finally {
      await db.update(adsDailyCoverage).set({ complete: true }).where(dia);
    }
  });
  it('sin ningún día maduro no enseña ceros', async () => {
    const vacia = await cuentaFicticia(fx.tenantId, { nombre: 'Cuenta Vacía', tipo: 'contactos', dias: 0 });
    const { texto } = await cierra((await mesDatos(fx.tenantId, vacia.id, null))!);
    expect(texto).not.toMatch(/(?:^|[^\d.,])0 leads/);
    expect(texto).not.toContain('Importe de la factura');
  });
  it('la barra del gasto solo es verde cuando la lectura es buena', async () => {
    const { VaAsi } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/mes/bloques');
    const d = (await mesDatos(fx.tenantId, tienda.id, prevMonth(anterior)))!;
    const barra = async (close: ReturnType<typeof cierre>) =>
      (await pinta(createElement(VaAsi, { d: { ...d, mes: { ...d.mes, computed: { ...d.mes.computed, close } } } }))).html.match(/rounded-full (bg-[a-z-]+)" style="width/)?.[1];
    expect(await barra(cierre('2026-10-20'))).toBe('bg-success');
    expect(await barra(cierre('2026-10-20', { coste: 30 }))).toBe('bg-warning-strong');
    expect(await barra(cierre('2026-10-20', { faltan: ['2026-10-05'] }))).toBe('bg-muted-foreground');
  });
  it('con menos de una semana no enseña en cuánto acabará el gasto', async () => {
    const { VaAsi } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/mes/bloques');
    const d = (await mesDatos(fx.tenantId, tienda.id, prevMonth(anterior)))!;
    const texto = async (close: ReturnType<typeof cierre>) => (await pinta(createElement(VaAsi, { d: { ...d, mes: { ...d.mes, computed: { ...d.mes.computed, close } } } }))).texto;
    const pronto = await texto(cierre('2026-10-08'));
    expect(pronto).toContain('Aún es pronto');
    expect(pronto).not.toMatch(/Acabará en|A este ritmo/);
    expect(await texto(cierre('2026-10-20'))).toMatch(/Acabará en unos/);
  });
  it('cerrado por el responsable, la pantalla lo refleja', async () => {
    // Los tres primeros días del mes el anterior aún no está maduro: entonces el servidor no deja cerrar.
    const maduro = addDays(hoy, -3) >= monthEnd(anterior);
    const { closeAdsMonthAction } = await import('@/lib/ads/revision-actions');
    await loginAs(fx.users.admin);
    const r = await closeAdsMonthAction(tienda.id, anterior, 300, 'Nota ficticia');
    expect(r.ok).toBe(maduro);
    if (!maduro) return;
    const { texto } = await abre(tienda.id);
    expect(texto).not.toMatch(/está sin cerrar/);
    expect(texto).toContain('2 de 3 pasos');
    expect(texto).toContain('Nota ficticia');
  });
  it('con el mes cerrado manda lo que se fijó, y un segundo cierre no pisa el primero', async () => {
    // Dos meses atrás: siempre está maduro, se ejecute el día que se ejecute.
    const mes = prevMonth(anterior);
    const { closeAdsMonthAction } = await import('@/lib/ads/revision-actions');
    const { closeIfDraft } = await import('@/lib/ads/revision-store');
    await loginAs(fx.users.admin);
    expect((await closeAdsMonthAction(tienda.id, mes, 300, 'Primera nota')).ok).toBe(true);
    const fila = async () => (await db.select().from(adsMonthCloses).where(and(eq(adsMonthCloses.accountId, tienda.id), eq(adsMonthCloses.month, mes))))[0];
    const fijado = await fila();
    // Google corrige un día después del cierre.
    await db.update(adsDailyCampaign).set({ cost: '5000', conversions: '900' }).where(and(eq(adsDailyCampaign.accountId, tienda.id), eq(adsDailyCampaign.day, addDays(mes, 9))));
    const d = (await mesDatos(fx.tenantId, tienda.id, mes))!;
    for (const v of [d.mes, d.cierre]) expect(v.computed.close).toMatchObject({ spend: Number(fijado.spend), conversions: Number(fijado.conversions), cpl: Number(fijado.cpl) });
    const { texto } = await abre(tienda.id, { mes });
    const gasto = Number(fijado.spend).toLocaleString('es-ES');
    expect(texto).toContain(`Gastado: ${gasto}`);
    expect(texto).toContain(`coincide con ${gasto}`);
    expect(texto).not.toMatch(/5\.\d{3}/);
    // Otra persona llega tarde: no cambia ni la factura ni la nota.
    expect((await closeAdsMonthAction(tienda.id, mes, 999, 'Segunda nota')).ok).toBe(false);
    expect(await closeIfDraft(fx.tenantId, fijado.id, { status: 'cerrado', notes: 'Segunda nota' })).toBe(false);
    expect(await fila()).toEqual(fijado);
  });
});
