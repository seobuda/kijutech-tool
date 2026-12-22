import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { barraRango, epoca, leeFactura, lecturaGasto, lecturaResultado, ritmoDelMes, type Prevision } from '@/lib/ads/mes-v2';
import { closeMonth, monthEnd, prevMonth } from '@/lib/ads/revision-rules';
import { addDays } from '@/lib/ads/rules';
import { loginAs } from './fixtures';
import { agenciaFicticia, cuentaFicticia, pinta, type FixtureV2 } from './ads-v2-fixture';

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
    expect(lecturaGasto(cierre('2026-10-20', { coste: 30 })).tono).toBe('ojo');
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
});
