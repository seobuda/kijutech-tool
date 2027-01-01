// Cómo se ve la página antes y después de un cambio (1 ene 2027).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { jobs, tenants, users, webRunItems, webRuns, webRunShots, webSites, type WebRun } from '@/lib/db/schema';
import { registerSpeedSource, speedSource, type PaginaVista, type SpeedSource } from '@/lib/core/capabilities';
import { leerVista } from '@/lib/agentes/integrations';
import { aceptar, avanzar, leerRun } from '@/lib/web/runs/motor';
import { avisosDe, porMotivo, primeraFilaDistinta, type Cifras } from '@/lib/web/runs/ver-rules';
import { capturasDe, comoVan, esperaAntes, imagenDe, pedirVista, vaciarVistas, ver, vistaDe } from '@/lib/web/runs/ver';

const nada: Cifras = { ilegibles: [], pesoKb: 1000, saltos: 0.01, lcpMs: 2000 };
const blanco = { texto: 'Pide cita', color: '#ffffff', fondo: '#e0e0e0' };
const webp = `data:image/webp;base64,${Buffer.from('imagen').toString('base64')}`;

describe('qué ha empeorado a la vista', () => {
  it('avisa de un texto que se confunde con el fondo, y no de los que ya estaban así', () => {
    expect(avisosDe(nada, { ...nada, ilegibles: [blanco] })).toEqual(['«Pide cita» se confunde con el fondo.']);
    expect(avisosDe({ ...nada, ilegibles: [blanco] }, { ...nada, ilegibles: [blanco] })).toEqual([]);
    expect(avisosDe(nada, { ...nada, ilegibles: [blanco, blanco, { ...blanco, texto: 'Otro' }] })).toEqual(['«Pide cita» se confunde con el fondo, y 1 texto más.']);
  });
  it('sin un antes, o si Google no lo comprobó, no se inventa un aviso', () => {
    expect(avisosDe(null, { ...nada, ilegibles: [blanco] })).toEqual([]);
    expect(avisosDe({ ...nada, ilegibles: null }, { ...nada, ilegibles: [blanco] })).toEqual([]);
  });
  it('el peso y los saltos avisan; los segundos, no', () => {
    expect(avisosDe(nada, { ...nada, pesoKb: 2500 })).toEqual(['La página pesa más: de 1 MB a 2,4 MB.']);
    expect(avisosDe(nada, { ...nada, saltos: 0.3 })).toEqual(['La página da más saltos al cargar.']);
    expect(avisosDe(nada, { ...nada, pesoKb: 1300, saltos: 0.05, lcpMs: 9000 })).toEqual([]);
  });
});
describe('lo que contesta Google', () => {
  it('lee la página entera, los textos y los colores', () => {
    const v = leerVista({ fullPageScreenshot: { screenshot: { data: webp, width: 412, height: 5000 } }, audits: { 'total-byte-weight': { numericValue: 2048 }, 'color-contrast': { score: 0, details: { items: [{ node: { nodeLabel: ' Pide  cita ', explanation: 'Element has insufficient color contrast of 1.32 (foreground color: #ffffff, background color: #E0E0E0, font size: 12pt)' } }] } } } });
    expect(v).toMatchObject({ imagen: { mime: 'image/webp', ancho: 412, alto: 5000, entera: true }, ilegibles: [blanco], pesoKb: 2, saltos: null });
  });
  it('si la entera no vale, la primera pantalla; y sin comprobar los textos no dice que se leen', () => {
    const grande = `data:image/webp;base64,${Buffer.alloc(2_200_000).toString('base64')}`;
    const v = leerVista({ fullPageScreenshot: { screenshot: { data: grande } }, audits: { 'final-screenshot': { details: { data: webp.replace('webp', 'jpeg') } } } });
    expect(v.imagen).toMatchObject({ mime: 'image/jpeg', entera: false });
    expect(v.ilegibles).toBeNull();
    expect(leerVista({ audits: { 'color-contrast': { score: null, scoreDisplayMode: 'error' } } }).ilegibles).toBeNull();
    expect(leerVista({ audits: { 'color-contrast': { score: 1 } } }).ilegibles).toEqual([]);
    expect(leerVista({ fullPageScreenshot: { screenshot: { data: 'data:image/svg+xml;base64,AAAA' } } }).imagen).toBeNull();
  });
});

describe('en un trabajo', () => {
  const SLUG = 'webver-test';
  let tenantId: string;
  let siteId: string;
  let by: { userId: number; name: string };
  let run: WebRun;
  let previa: SpeedSource | null;
  const vista = (p: Partial<PaginaVista> = {}): PaginaVista => ({ ...nada, imagen: { mime: 'image/webp', data: Buffer.from('imagen'), ancho: 412, alto: 900, entera: true }, ...p });
  const mira = vi.fn<(t: string, u: string) => Promise<PaginaVista | null>>();
  const limpiar = async () => { await db.delete(users).where(eq(users.email, `${SLUG}@kijutech.test`)); await db.delete(tenants).where(eq(tenants.slug, SLUG)); };
  const nuevo = async (recipe: string, n: number, status = 'aplicando') => {
    const [r] = await db.insert(webRuns).values({ tenantId, siteId, recipe, recipeVersion: 1, originKind: 'panel', title: 'Prueba', status, input: {}, requestedBy: 'Prueba' }).returning();
    await db.insert(webRunItems).values(Array.from({ length: n }, (_, i) => ({ runId: r.id, tenantId, position: i, targetKey: `p${i}`, url: `https://ejemplo.test/p${i}/`, status: 'preparado' })));
    return r;
  };
  const items = () => db.select().from(webRunItems).where(eq(webRunItems.runId, run.id)).orderBy(webRunItems.position);
  const hecho = async (i: number) => { const it = (await items())[i]; await db.update(webRunItems).set({ status: 'comprobado', changes: [{ id: 'c1' }] }).where(eq(webRunItems.id, it.id)); return (await items())[i]; };
  const foto = async (fase: string, i = 0) => { const it = (await items())[i]; return (await capturasDe(run.id)).find((c) => c.itemId === it.id && c.phase === fase)!; };

  beforeAll(async () => {
    await limpiar();
    const [t] = await db.insert(tenants).values({ name: 'Ver (prueba)', slug: SLUG }).returning();
    tenantId = t.id;
    const [u] = await db.insert(users).values({ email: `${SLUG}@kijutech.test`, name: 'Prueba', passwordHash: 'x', tenantId }).returning();
    by = { userId: u.id, name: 'Prueba' };
    siteId = (await db.insert(webSites).values({ tenantId, name: 'Ejemplo', kind: 'wordpress', ownership: 'propia', domain: 'ejemplo.test', status: 'activa' }).returning())[0].id;
    previa = speedSource();
  });
  beforeEach(async () => {
    await db.delete(webRuns).where(eq(webRuns.tenantId, tenantId));
    await db.delete(jobs).where(eq(jobs.tenantId, tenantId));
    mira.mockReset().mockResolvedValue(vista());
    registerSpeedSource({ hasKey: async () => true, field: async () => null, ver: mira });
  });
  afterEach(() => registerSpeedSource(previa as SpeedSource));
  afterAll(limpiar);

  it('solo mira lo que cambia el aspecto, y tres páginas como mucho', async () => {
    run = await nuevo('meta', 1);
    await pedirVista(run, (await items())[0], 'antes', 'https://ejemplo.test/');
    expect(await capturasDe(run.id)).toHaveLength(0);
    run = await nuevo('seccion', 5);
    for (const it of await items()) await pedirVista(run, it, 'antes', 'https://ejemplo.test/');
    expect(await capturasDe(run.id)).toHaveLength(3);
    // La cuarta no tiene antes: tampoco se pide su después.
    await pedirVista(run, await hecho(3), 'despues', 'https://ejemplo.test/');
    expect(await capturasDe(run.id)).toHaveLength(3);
  });
  it('sin la clave de Google no se pide nada ni se espera', async () => {
    registerSpeedSource({ hasKey: async () => false, field: async () => null, ver: mira });
    run = await nuevo('seccion', 1);
    await pedirVista(run, (await items())[0], 'antes', 'https://ejemplo.test/');
    expect(await esperaAntes(run, (await items())[0])).toBe(false);
  });
  it('con otras por delante espera más, y el tiempo cuenta desde que empieza a mirar', async () => {
    run = await nuevo('seccion', 2);
    for (const it of await items()) await pedirVista(run, it, 'antes', 'https://ejemplo.test/');
    expect((await foto('antes', 1)).expiresAt.getTime() - (await foto('antes', 0)).expiresAt.getTime()).toBeGreaterThan(150_000);
    await db.update(webRunShots).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(webRunShots.id, (await foto('antes')).id));
    mira.mockImplementationOnce(async () => { expect(await esperaAntes(run, (await items())[0])).toBe(true); return vista(); });
    expect(await ver(tenantId, (await foto('antes')).id)).toEqual({ estado: 'vista' });
  });
  it('espera al antes, compara con el después y para si algo deja de leerse', async () => {
    run = await nuevo('seccion', 2);
    await pedirVista(run, (await items())[0], 'antes', 'https://ejemplo.test/');
    expect(await esperaAntes(run, (await items())[0])).toBe(true);
    expect(await ver(tenantId, (await foto('antes')).id)).toEqual({ estado: 'vista' });
    expect(mira.mock.calls[0][1]).toMatch(/^https:\/\/ejemplo\.test\/p0\/\?kiju=/);
    expect(await esperaAntes(run, (await items())[0])).toBe(false);
    const it0 = await hecho(0);
    await pedirVista(run, it0, 'despues', 'https://ejemplo.test/');
    expect(await comoVan(run, await items())).toEqual({ mirando: true, malo: null });
    mira.mockResolvedValue(vista({ ilegibles: [blanco] }));
    await ver(tenantId, (await foto('despues')).id);
    const d = await foto('despues');
    expect(await comoVan(run, await items())).toEqual({ mirando: false, malo: { id: d.id, texto: 'En /p0/: «Pide cita» se confunde con el fondo.' } });
    // Ya visto por una persona: no vuelve a parar por lo mismo.
    expect((await comoVan({ ...run, input: { capturasVistas: [d.id] } }, await items())).malo).toBeNull();
    expect(await imagenDe(tenantId, d.id)).toMatchObject({ mime: 'image/webp' });
    expect(await imagenDe('00000000-0000-4000-8000-000000000000', d.id)).toBeNull();
  });
  it('no se da por bueno mientras mira, y un aviso obliga a mirarlo', async () => {
    run = await nuevo('seccion', 1, 'por_revisar');
    await pedirVista(run, (await items())[0], 'antes', 'https://ejemplo.test/');
    await ver(tenantId, (await foto('antes')).id);
    const it0 = await hecho(0);
    await pedirVista(run, it0, 'despues', 'https://ejemplo.test/');
    await expect(aceptar(tenantId, run.id, [it0.id], by)).rejects.toThrow('todavía está mirando');
    mira.mockResolvedValue(vista({ ilegibles: [blanco] }));
    await ver(tenantId, (await foto('despues')).id);
    await expect(aceptar(tenantId, run.id, [], by)).rejects.toThrow('Queda un cambio por mirar.');
    await aceptar(tenantId, run.id, [it0.id], by);
    expect((await leerRun(tenantId, run.id))!.status).toBe('aceptada');
  });
  it('si no se puede ver, se dice: no es lo mismo que estar bien', async () => {
    run = await nuevo('seccion', 1, 'por_revisar');
    await pedirVista(run, (await items())[0], 'antes', 'https://ejemplo.test/');
    await ver(tenantId, (await foto('antes')).id);
    const it0 = await hecho(0);
    await pedirVista(run, it0, 'despues', 'https://ejemplo.test/');
    mira.mockRejectedValue(new Error('PageSpeed (429)'));
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    expect(await ver(tenantId, (await foto('despues')).id)).toEqual({ estado: 'no_vista' });
    expect(vistaDe(await capturasDe(run.id), it0)).toMatchObject({ mirando: false, sinVer: true, avisos: [] });
    // Una que no llega a tiempo cuenta igual.
    await db.update(webRunShots).set({ status: 'pendiente', expiresAt: new Date(Date.now() - 1000) }).where(eq(webRunShots.id, (await foto('despues')).id));
    expect(vistaDe(await capturasDe(run.id), it0)).toMatchObject({ mirando: false, sinVer: true });
  });
  it('sin el antes se dice que no se ha podido comparar', async () => {
    run = await nuevo('seccion', 1, 'por_revisar');
    await pedirVista(run, (await items())[0], 'antes', 'https://ejemplo.test/');
    mira.mockResolvedValueOnce(null);
    await ver(tenantId, (await foto('antes')).id);
    const it0 = await hecho(0);
    await pedirVista(run, it0, 'despues', 'https://ejemplo.test/');
    await ver(tenantId, (await foto('despues')).id);
    expect(vistaDe(await capturasDe(run.id), it0)).toMatchObject({ sinVer: false, sinComparar: true, mirar: true, avisos: [] });
    await expect(aceptar(tenantId, run.id, [], by)).rejects.toThrow('Queda un cambio por mirar.');
  });
  it('tira la foto si mientras tanto la página cambió', async () => {
    run = await nuevo('seccion', 2);
    await pedirVista(run, (await items())[0], 'antes', 'https://ejemplo.test/');
    await hecho(0);
    expect(await ver(tenantId, (await foto('antes')).id)).toEqual({ estado: 'descartada' });
    await pedirVista(run, (await items())[1], 'antes', 'https://ejemplo.test/');
    await ver(tenantId, (await foto('antes', 1)).id);
    await pedirVista(run, await hecho(1), 'despues', 'https://ejemplo.test/');
    const mia = run;
    run = await nuevo('meta', 2);
    await hecho(1);
    run = mia;
    expect(await ver(tenantId, (await foto('despues', 1)).id)).toEqual({ estado: 'descartada' });
  });
  it('la imagen se borra a la semana de cerrar; las cifras se quedan', async () => {
    run = await nuevo('seccion', 1);
    await pedirVista(run, (await items())[0], 'antes', 'https://ejemplo.test/');
    await ver(tenantId, (await foto('antes')).id);
    await vaciarVistas(tenantId);
    expect((await foto('antes')).tiene).toBe(true);
    await db.update(webRuns).set({ status: 'aceptada', updatedAt: new Date(Date.now() - 8 * 86_400_000) }).where(eq(webRuns.id, run.id));
    await vaciarVistas(tenantId);
    expect(await foto('antes')).toMatchObject({ tiene: false, metrics: { pesoKb: 1000 } });
  });
  it('la web sin conectar sigue parando como siempre', async () => {
    run = await nuevo('seccion', 1);
    expect((await avanzar(tenantId, run.id)).estado).toBe('pausada');
  });
});

describe('dónde empieza el cambio entre dos capturas', () => {
  const foto = (...filas: number[]) => filas.flatMap((v) => Array(8).fill(v));
  it('la primera fila distinta, sin contar el ruido de la compresión', () => {
    expect(primeraFilaDistinta(foto(10, 20, 30), foto(12, 20, 90, 30), 2)).toBe(2);
  });
  it('lo añadido al final también cuenta; si son iguales, nada', () => {
    expect(primeraFilaDistinta(foto(10, 20), foto(10, 20, 30), 2)).toBe(2);
    expect(primeraFilaDistinta(foto(10, 20), foto(11, 21), 2)).toBeNull();
  });
});

describe('lo que Brain no ha podido', () => {
  const c = (motivo: string | null, over = {}) => ({ estado: 'manual', motivo, elige: false, tocada: false, ...over });
  it('junta lo que se repite y deja suelto lo que pide algo', () => {
    const r = porMotivo([c('menú'), c('menú'), c('menú'), c('otro'), c('menú', { elige: true }), c('menú', { tocada: true }), c('menú', { estado: 'falta' }), c('lista'), c('lista'), c('lista'), c('lista')]);
    expect(r.grupos.map((g) => [g.motivo, g.paginas.length])).toEqual([['lista', 4], ['menú', 3]]);
    expect(r.sueltas).toHaveLength(4);
  });
});
