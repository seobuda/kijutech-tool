import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { apartaSinPrincipal, medicionV2, queSeCuenta } from '@/lib/ads/medicion-v2';
import type { Tarea } from '@/lib/ads/tareas-v2';
import { loginAs } from './fixtures';
import { agenciaFicticia, cuentaFicticia, pinta, type FixtureV2 } from './ads-v2-fixture';

vi.mock('next/navigation', () => ({
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  notFound: () => { throw new Error('NEXT_NOT_FOUND'); },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/dashboard/ads/medicion',
  useSearchParams: () => new URLSearchParams()
}));

type Fila = Parameters<typeof medicionV2>[0][number];
const fila = (id: string, o: Partial<Fila> = {}): Fila => ({ accountId: id, name: `Cuenta ${id}`, simulated: false, currency: 'EUR', measurement: 'sana', cost30: 100, conv30: 10, conv7: 5, conv7Prev: 5, ...o });
const tarea = (kind: string, accountIds: string[]): Tarea => ({ id: `${kind}:${accountIds[0]}`, kind, bandeja: 'hacer', titulo: `Aviso ${kind}`, porQue: '', pruebas: [], pasos: [], confianza: 'por_comprobar', nivel: 'tu', prioridad: 1, minutos: 5, accountId: accountIds[0], ambito: 'Grupo ficticio', accountIds, avisoIds: [], impacto: null, dias: 1, esperaDatos: false, simulada: false });
const calcula = (filas: Fila[], hacer: Tarea[] = [], tipos: [string, 'contactos' | 'tienda' | null][] = [], valores: [string, number][] = []) => medicionV2(filas, { hacer, duda: [] }, new Map(tipos), new Map(valores));

describe('Medición v2: clasificación', () => {
  it('una cuenta sin evaluar no es buena ni rota', () => {
    const m = calcula([fila('a', { measurement: 'sin_evaluar' }), fila('b', { measurement: 'sin_datos', cost30: 0, conv30: 0 }), fila('c')]);
    expect(m.sinComprobar.map((x) => x.accountId)).toEqual(['a', 'b']);
    expect(m.cuentas).toEqual({ no: 0, duda: 2, bien: 1 });
  });
  it('lo roto va primero, con su puesto en Mi día', () => {
    const m = calcula([fila('a', { conv30: 0 }), fila('b', { measurement: 'rota' })], [tarea('ritmo_gasto', ['a']), tarea('medicion_rota', ['b'])]);
    expect(m.malas.map((f) => [f.id, f.estado])).toEqual([['b', 'no'], ['a', 'comprobar']]);
    expect(m.malas[0]).toMatchObject({ resumen: 'Aviso medicion_rota', tarea: { posicion: 2 } });
    expect(calcula([fila('b', { measurement: 'rota' })]).malas[0].resumen).toBe('Puede haber un fallo al contar');
    // Una tarea que no es de medición no se enlaza como si lo fuera.
    expect(m.malas[1].tarea).toBeNull();
  });
  it('agrupa las cuentas de una misma tarea y las cuenta una a una', () => {
    const m = calcula([fila('a'), fila('b'), fila('c')], [tarea('lead_no_llega', ['a', 'b'])]);
    expect(m.malas).toHaveLength(1);
    expect(m.malas[0]).toMatchObject({ nombre: 'Grupo ficticio · 2 cuentas', accountIds: ['a', 'b'] });
    expect(m.cuentas).toEqual({ no: 0, duda: 2, bien: 1 });
  });
  it('sin tipo de cuenta no elige leads ni ventas', () => {
    expect(calcula([fila('a', { conv30: 0 })]).malas[0].resumen).toContain('0 conversiones');
    expect(calcula([fila('a', { conv30: 0 })], [], [['a', 'tienda']]).malas[0].resumen).toContain('0 ventas');
  });
  it('avisa si una tienda no trae el importe y no opina con pocos datos', () => {
    expect(calcula([fila('a')], [], [['a', 'tienda']]).buenas[0].nota).toMatch(/Falta leer el importe/);
    expect(calcula([fila('a')], [], [['a', 'tienda']], [['a', 900]]).buenas[0].nota).toBeNull();
    expect(calcula([fila('a', { conv7: 1, conv7Prev: 4 })]).buenas[0].nota).toBeNull();
    expect(calcula([fila('a', { conv7: 2, conv7Prev: 10 })], [], [['a', 'contactos']]).buenas[0].nota).toContain('2 leads');
  });
  it('aparta las cuentas sin acción principal y no las confunde con las que no se han leído', () => {
    const m = calcula([fila('a', { measurement: 'sin_datos' }), fila('b', { measurement: 'sin_datos' }), fila('c', { conv30: 0 }), fila('d', { conv30: 0 }), fila('e', { measurement: 'sin_datos' })], [tarea('llamadas', ['d'])]);
    const x = apartaSinPrincipal(m, new Map([['a', 'Ninguna acción principal'], ['b', null], ['c', 'Ninguna acción principal'], ['d', 'Ninguna acción principal'], ['e', 'Llamada']]));
    expect(x.sinPrincipal.map((c) => c.accountId)).toEqual(['a', 'c']);
    expect(x.sinPrincipal[1].resumen).toContain('gastados y 0');
    expect(x.malas.map((f) => f.id)).toEqual(['d']); // con tarea: manda la tarea
    expect(x.resto.map((c) => [c.accountId, c.motivo])).toEqual([['b', 'Acciones de conversión sin leer todavía'], ['e', 'Sin datos suficientes para afirmarlo']]);
  });
  it('dice qué se cuenta solo con acciones principales activas', () => {
    const a = (category: string, primary = true, status = 'ENABLED') => ({ category, primary, status, include: true });
    expect(queSeCuenta(undefined)).toBeNull();
    expect(queSeCuenta([a('PAGE_VIEW', false)])).toBe('Ninguna acción principal');
    expect(queSeCuenta([a('SUBMIT_LEAD_FORM'), a('SUBMIT_LEAD_FORM'), a('PHONE_CALL_LEAD', true, 'HIDDEN')])).toBe('Formulario enviado');
  });
});

describe('Medición v2: pantalla y permisos', () => {
  let fx: FixtureV2;
  beforeAll(async () => {
    fx = await agenciaFicticia('medicion');
    await cuentaFicticia(fx.tenantId, { nombre: 'Taller Inventado', tipo: 'contactos', leads: 0, accion: 'SUBMIT_LEAD_FORM' });
    await cuentaFicticia(fx.tenantId, { nombre: 'Tienda Inventada', tipo: 'tienda', leads: 2, accion: 'PURCHASE' });
  });
  afterAll(async () => { await loginAs(null); await fx.borrar(); });
  const abre = async () => pinta((await import('@/app/(dashboard)/dashboard/ads/medicion/page')).default());

  it('el junior ve las cuentas, no lo legal ni la credencial', async () => {
    for (const rol of ['lector', 'editor'] as const) {
      await loginAs(fx.users[rol]);
      const { texto } = await abre();
      expect(texto).toContain('Taller Inventado');
      expect(texto).toMatch(/gastados y 0 leads/);
      expect(texto).toContain('Formulario enviado');
      expect(texto).toContain('de 2');
      expect(texto).not.toMatch(/Consulta legal sin hacer|credencial|cuenta de servicio/);
    }
  });
  it('el responsable conserva permisos, plan y configuración', async () => {
    await loginAs(fx.users.admin);
    const { texto } = await abre();
    expect(texto).toContain('Clientes, permisos y plan de medición');
    expect(texto).toMatch(/Consulta legal/);
  });
  it('sin sesión no se abre', async () => {
    await loginAs(null);
    await expect(abre()).rejects.toThrow(/NEXT_REDIRECT:\/sign-in/);
  });
});
