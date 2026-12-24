// Google Ads v2 · Cambios por revisar y Todas las cuentas: autor y efecto de un cambio, estado por tareas, filtros y grupos.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TablaCuentas, type Fila } from '@/app/(dashboard)/dashboard/ads/cuentas/_lista/tabla-cuentas';
import { autorDe, esDelActor, esPausaAjena, filtroDe, pasaFiltro, tieneEfecto } from '@/lib/ads/cambios-revisar';
import { agrupaCuentas, filasCuentas, filtraCuentas, verDe } from '@/lib/ads/cuentas-vista';
import type { Tarea } from '@/lib/ads/tareas-v2';
import type { PortfolioRow } from '@/lib/ads/views';

describe('cambios', () => {
  const e = (o: object) => ({ resourceType: 'ASSET', operation: 'CREATE', changedFields: [] as string[], ...o });
  it('efecto: estado, presupuesto, puja o quitar algo; un texto nuevo, no', () => {
    expect(tieneEfecto(e({}))).toBe(false);
    expect(tieneEfecto(e({ operation: 'REMOVE' }))).toBe(true);
    expect(tieneEfecto(e({ resourceType: 'CAMPAIGN', operation: 'UPDATE', changedFields: ['campaign.status'] }))).toBe(true);
    expect(tieneEfecto(e({ resourceType: 'CAMPAIGN_BUDGET', operation: 'UPDATE' }))).toBe(true);
    expect(tieneEfecto(e({ resourceType: 'CAMPAIGN', operation: 'UPDATE', changedFields: ['name'] }))).toBe(false);
  });
  it('autor: lo que no se sabe no se atribuye a nadie', () => {
    expect([autorDe('google'), autorDe('desconocido'), autorDe('a@b.test')]).toEqual(['google', 'desconocido', 'cliente']);
    expect(esDelActor({ actorClass: 'cliente', userEmail: 'A@b.test' }, 'a@b.test')).toBe(true);
    expect(esDelActor({ actorClass: 'desconocido', userEmail: null }, 'cliente')).toBe(false);
  });
  it('la campaña en pausa se cita solo si la pausó otro; un cierre del cliente no es un cambio', () => {
    const t = (titulo: string, texto = 'Pausada el 3 de mayo por el cliente.') => ({ kind: 'pausado_aportaba', titulo, pruebas: [{ texto }] });
    expect(esPausaAjena(t('«A» lleva 3 días pausada y aportaba el 40 % de los leads'))).toBe(true);
    expect(esPausaAjena(t('«A» lleva 3 días pausada y aportaba el 40 % de los leads', 'La pausó la agencia: es solo para que lo sepas.'))).toBe(false);
    expect(esPausaAjena(t('El cliente está cerrado y 1 campaña sigue activa'))).toBe(false);
  });
  it('filtros: sin información del autor, solo sale en «Todos»', () => {
    expect(pasaFiltro(undefined, 'todos')).toBe(true);
    expect(pasaFiltro(undefined, 'efecto')).toBe(false);
    expect(pasaFiltro({ autor: 'google', efecto: false }, 'google')).toBe(true);
    expect(filtroDe('otra')).toBeNull();
  });
});

const fila = (n: string, o: Partial<PortfolioRow> = {}) =>
  ({ accountId: n, name: `Cuenta ${n}`, customerIdLabel: '123-456-7890', clientId: null, clientName: null, checked: true, simulated: false, currency: 'EUR', goalKind: 'provisional', target: { value: 20, kind: 'provisional' }, paceRatio: null, reference: null, paceComplete: true, pacePending: false, paceBand: 0.1, problems: [], ...o }) as PortfolioRow;
const t = (accountIds: string[], o: Partial<Tarea> = {}) => ({ id: accountIds.join(), titulo: 'Algo que hacer', confianza: 'confirmado', accountIds, avisoIds: ['x'], ...o }) as Tarea;

describe('todas las cuentas', () => {
  const rows = [fila('a'), fila('b', { clientId: 'c1', clientName: 'Clínica' }), fila('c', { clientId: 'c1', clientName: 'Clínica' }), fila('d', { checked: false })];
  const filas = filasCuentas(rows, { hacer: [t(['z']), t(['c'])], duda: [t(['b'], { confianza: 'por_comprobar' })] }, new Map([['a', 'tienda']]));
  const de = (x: string) => filas.find((f) => f.r.accountId === x)!;
  it('el estado sale de las tareas; sin comprobar hoy no es «sin novedad»', () => {
    expect(['a', 'b', 'c', 'd'].map((x) => de(x).estado)).toEqual(['sin_novedad', 'por_comprobar', 'con_tarea', 'sin_datos']);
    expect(de('c').puesto).toBe(2);
    expect(de('b').puesto).toBeNull();
    expect(filas[0].r.accountId).toBe('c');
  });
  it('filtra por estado y busca sin tildes ni guiones', () => {
    expect(filtraCuentas(filas, 'comprobar', '').map((f) => f.r.accountId)).toEqual(['b', 'd']);
    expect(filtraCuentas(filas, 'todas', 'clinica')).toHaveLength(2);
    expect(filtraCuentas(filas, 'todas', '1234567890')).toHaveLength(4);
    expect(filtraCuentas(filas, 'todas', 'nada')).toHaveLength(0);
    expect(verDe('x')).toBe('cliente');
  });
  it('agrupa solo clientes con dos cuentas o más, sin perder ninguna', () => {
    const g = agrupaCuentas(filas);
    expect(g.grupos.map((x) => [x.nombre, x.filas.length])).toEqual([['Clínica', 2]]);
    expect(g.otras).toHaveLength(2);
  });
  it('la tabla no inventa ceros ni usa el objetivo provisional', () => {
    const cur = { cost: 100, conversions: 0, cpl: null }, p = (c: object | null) => ({ accountId: 'a', cur: c, prev: null, gapCur: 0, gapPrev: 0 });
    const h = renderToStaticMarkup(createElement(TablaCuentas, { etiqueta: 'x', filas: [de('a'), de('d')] as Fila[], periodos: { a: p(cur), d: p(null) } as never }));
    expect(h).toContain('sin ventas · 100');
    expect(h).toContain('sin datos');
    expect(h).toContain('Tipo sin confirmar');
    expect(h).not.toContain('objetivo 20');
    const con = renderToStaticMarkup(createElement(TablaCuentas, { etiqueta: 'x', filas: [de('a')] as Fila[], periodos: { a: p({ cost: 100, conversions: 5, cpl: 20 }) } as never }));
    expect(con).toContain('sin objetivo fiable');
  });
});
