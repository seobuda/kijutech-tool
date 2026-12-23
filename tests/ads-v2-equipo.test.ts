import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db/drizzle';
import { adsFindingResponses, adsFindings } from '@/lib/db/schema';
import { calidad, cifrasEquipo, falsasAlarmas, pasanPorTi, porDondeEmpezar } from '@/lib/ads/equipo-v2';
import type { Tarea } from '@/lib/ads/tareas-v2';
import { loginAs } from './fixtures';
import { agenciaFicticia, cuentaFicticia, pinta, type FixtureV2 } from './ads-v2-fixture';

vi.mock('next/navigation', () => ({
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  notFound: () => { throw new Error('NEXT_NOT_FOUND'); },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/dashboard/ads',
  useSearchParams: () => new URLSearchParams()
}));

const fila = (o: Partial<Parameters<typeof cifrasEquipo>[0][number]> = {}) => ({ accountId: randomUUID(), name: 'Cuenta', clientId: null, clientName: null, currency: 'EUR', cost30: 100, goalKind: null, lastReview: null, reviewOverdue: false, lastComplete: '2026-12-20', simulated: false, ...o });
const aviso = (o: Record<string, unknown> = {}) => ({ kind: 'medicion_rota', label: 'Medición rota', sinRespuesta: 0, decided: 0, criterio: 0, aplazado: 0, ruido: 0, proposal: null, ...o });

describe('Equipo: cuentas', () => {
  it('nunca revisada no está al día, y sin día completo no hay datos', () => {
    expect(cifrasEquipo([fila(), fila({ lastReview: {}, goalKind: 'acordado' }), fila({ lastReview: {}, reviewOverdue: true, lastComplete: null, goalKind: 'provisional' })], '2026-12-20')).toEqual({ total: 3, objetivos: 1, revisiones: 1, sinDatos: 1 });
  });
  it('lo del responsable va primero y lo del junior no sale', () => {
    const t = (id: string, nivel: Tarea['nivel']) => ({ id, nivel }) as Tarea;
    expect(pasanPorTi([t('a', 'tu'), t('b', 'revision'), t('c', 'responsable')]).map((x) => x.id)).toEqual(['c', 'b']);
  });
  it('ordena los avisos por los que nadie contesta y dice dónde van', () => {
    const r = calidad([aviso({ sinRespuesta: 1, decided: 3 }), aviso({ kind: 'cambio_ajeno', sinRespuesta: 8 }), aviso({ kind: 'llamadas' })]);
    expect(r.map((x) => x.kind)).toEqual(['cambio_ajeno', 'medicion_rota']);
    expect(r[0]).toMatchObject({ total: 8, aplicado: true });
    expect(r[0].destino).toContain('Cambios por revisar');
    expect(falsasAlarmas([aviso({ decided: 4, ruido: 1 }), aviso()])).toEqual([{ aviso: 'Medición rota', ruido: 1, de: 4 }]);
  });
  it('agrupa por cliente, no mezcla monedas y quita lo ya pactado', () => {
    const r = porDondeEmpezar([
      fila({ clientId: 'x', clientName: 'Equis', cost30: 300 }), fila({ clientId: 'x', clientName: 'Equis', cost30: 200 }), fila({ clientId: 'y', clientName: 'Y', cost30: 100 }), fila({ clientId: 'z', clientName: 'Z', cost30: 50 }),
      fila({ goalKind: 'acordado', cost30: 350 }), fila({ currency: 'USD', cost30: 900 })
    ]);
    expect(r.clientes.map((c) => [c.nombre, c.gasto, c.cuentas])).toEqual([['Equis', 500, 2], ['Y', 100, 1], ['Z', 50, 1]]);
    expect(r).toMatchObject({ moneda: 'EUR', cubren: 60, otraMoneda: 1 });
  });
});

describe('Equipo: pantalla', () => {
  let fx: FixtureV2;
  let otra: FixtureV2;
  beforeAll(async () => {
    fx = await agenciaFicticia('equipo');
    otra = await agenciaFicticia('equipo-otra');
    const a = await cuentaFicticia(fx.tenantId, { nombre: 'Tienda Inventada', tipo: 'tienda' });
    const [f] = await db.insert(adsFindings).values({ tenantId: fx.tenantId, accountId: a.id, kind: 'medicion_rota', causeKey: `prueba:${randomUUID()}`, title: 'Aviso ficticio respondido', severity: 'alta', channel: 'interrupcion', status: 'resuelto' }).returning();
    await db.insert(adsFindingResponses).values({ tenantId: fx.tenantId, findingId: f.id, userId: fx.users.editor.id, response: 'hecho' });
    const [d] = await db.insert(adsFindings).values({ tenantId: fx.tenantId, accountId: a.id, kind: 'llamadas', causeKey: `prueba:${randomUUID()}`, title: 'Aviso ficticio deshecho', severity: 'alta', channel: 'interrupcion', status: 'abierto' }).returning();
    await db.insert(adsFindingResponses).values({ tenantId: fx.tenantId, findingId: d.id, userId: fx.users.editor.id, response: 'no_es_problema' });
  });
  afterAll(async () => { await loginAs(null); await fx.borrar(); await otra.borrar(); });
  const abre = async () => pinta((await import('@/app/(dashboard)/dashboard/ads/equipo/page')).default());

  it('ni el junior ni quien solo mira entran', async () => {
    for (const rol of ['editor', 'lector'] as const) {
      await loginAs(fx.users[rol]);
      await expect(abre()).rejects.toThrow();
    }
  });
  it('el responsable ve las cifras, lo hecho hoy y lo que antes estaba en otras pantallas', async () => {
    await loginAs(fx.users.admin);
    const { texto } = await abre();
    for (const t of ['Objetivos pactados 0 de 1', 'Hoy pasará por ti', 'Aviso ficticio respondido', 'Prueba editor', 'Calidad de los avisos', 'Cliente de Tienda Inventada', 'Por supervisar', 'Avisos útiles y propuestas de umbral', 'Descargas y conexión con Google', 'Preguntas a la IA', 'Horas y rentabilidad por cuenta']) expect(texto).toContain(t);
    expect(texto).not.toMatch(/no ha podido cargar/);
  });
  it('lo que se respondió y se deshizo sigue abierto: no sale como hecho', async () => {
    const { hechoHoy } = await import('@/lib/ads/equipo-datos');
    const titulos = (await hechoHoy(fx.tenantId, false)).map((h) => h.titulo);
    expect(titulos).toEqual(['Aviso ficticio respondido']);
  });
  it('otra agencia no ve nada de esta', async () => {
    await loginAs(otra.users.admin);
    const { texto } = await abre();
    expect(texto).not.toMatch(/Tienda Inventada|Aviso ficticio|Prueba editor/);
  });
});
