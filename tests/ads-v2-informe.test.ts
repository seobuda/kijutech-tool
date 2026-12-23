import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsClientReports, clientMessages } from '@/lib/db/schema';
import { componInforme, frase as fraseCruda, leeInforme, palabrasTecnicas, partesIniciales, type DatosInforme } from '@/lib/ads/informe-v2';
import { prevMonth, monthEnd } from '@/lib/ads/revision-rules';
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

const datos = (o: Partial<DatosInforme> = {}): DatosInforme => ({
  tipo: 'tienda', mes: 'octubre', mesSiguiente: 'noviembre', cliente: 'Negocio Inventado', moneda: 'EUR', gasto: 1000, resultados: 20, coste: 50,
  referencia: null, medicionRota: false, origen: { nuevos: 10, marca: 6, automatica: 4 },
  prevision: { mes: '2026-11-01', ok: true, bajo: 10, probable: 18, alto: 30, gasto: 1000, motivo: null, temporada: 1 }, pendientes: [], ...o
});

/** El formato de moneda usa un espacio duro: aquí se compara como se lee. */
const frase = (d: DatosInforme) => fraseCruda(d).replace(/\s/g, ' ');

describe('Informe v2: texto', () => {
  it('la frase usa la palabra del tipo y no compara con un objetivo provisional', () => {
    expect(frase(datos())).toBe('En octubre invertiste 1.000 € y conseguiste 20 ventas, a 50 € cada una.');
    expect(frase(datos({ tipo: 'contactos', resultados: 20.4 }))).toContain('unos 20 contactos');
    expect(frase(datos({ tipo: null }))).toContain('20 resultados');
    expect(frase(datos({ referencia: { value: 10, kind: 'provisional' } }))).not.toMatch(/pactamos|media/);
    expect(frase(datos({ referencia: { value: 100, kind: 'linea_base' } }))).toContain('50 % más barato');
  });
  it('si la medición falló lo dice y no presume del coste', () => {
    const f = frase(datos({ medicionRota: true, referencia: { value: 100, kind: 'acordado' } }));
    expect(f).toMatch(/pueden no ser exactas/);
    expect(f).not.toMatch(/pactamos/);
  });
  it('sin resultados no divide ni inventa', () => {
    expect(frase(datos({ resultados: 0, coste: null }))).toContain('no llegó ninguna venta');
    expect(frase(datos({ resultados: 0.3, coste: 1000 }))).toMatch(/no llegó ni una venta entera/);
    expect(frase(datos({ resultados: 0.3, coste: 1000 }))).not.toMatch(/unas 0|1\.?000 € cada/);
    expect(componInforme(datos({ resultados: 0, coste: null }), partesIniciales(datos()))).toContain('Sin datos');
  });
  it('«Qué hicimos» empieza vacío y no promete sin previsión', () => {
    expect(partesIniciales(datos()).hicimos).toBe('');
    expect(partesIniciales(datos({ prevision: { ...datos().prevision, ok: false } })).esperamos).toMatch(/no tenemos datos suficientes/);
  });
  it('se guarda y se recupera por partes; un texto de otra forma no se toca', () => {
    const p = { hicimos: 'Cambiamos los anuncios.\n\nY las páginas.', esperamos: 'Unas 18.', necesitamos: 'Nada.' };
    expect(leeInforme(datos(), componInforme(datos(), p))).toEqual(p);
    expect(leeInforme(datos(), 'Hola,\n\nTexto escrito a mano.')).toBeNull();
    // Si las cifras cambiaron desde que se guardó, se respeta lo guardado en vez de mezclar.
    expect(leeInforme(datos({ gasto: 2000 }), componInforme(datos(), p))).toBeNull();
  });
  it('señala las palabras técnicas y el texto de Brain no trae ninguna', () => {
    expect(palabrasTecnicas('Bajó el CPL y las pujas').map((x) => x.palabra)).toEqual(['CPL', 'pujas']);
    for (const tipo of ['tienda', 'contactos', null] as const) expect(palabrasTecnicas(componInforme(datos({ tipo }), partesIniciales(datos({ tipo }))))).toEqual([]);
  });
});

describe('Informe v2: pantalla y permisos', () => {
  let fx: FixtureV2;
  let cuenta: Awaited<ReturnType<typeof cuentaFicticia>>;
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  const mes = prevMonth(hoy);
  const maduro = addDays(hoy, -3) >= monthEnd(mes);
  beforeAll(async () => {
    fx = await agenciaFicticia('informe');
    cuenta = await cuentaFicticia(fx.tenantId, { nombre: 'Tienda Inventada', tipo: 'tienda', leads: 2, dias: 160 });
  });
  afterAll(async () => { await loginAs(null); await fx.borrar(); });
  const abre = async (sp: Record<string, string> = {}) =>
    pinta((await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/informe/page')).default({ params: Promise.resolve({ accountId: cuenta.id }), searchParams: Promise.resolve(sp) }));

  it.runIf(maduro)('enseña el documento, la lista y la ficha a quien prepara', async () => {
    await loginAs(fx.users.editor);
    const { texto, html } = await abre();
    expect(texto).toContain('Informe al cliente');
    expect(texto).toMatch(/invertiste .* y conseguiste/);
    for (const t of ['Antes de pasarlo', 'Pasar a mi responsable', 'Guardar borrador', 'Ficha para la reunión', 'Brain no manda nada al cliente por su cuenta', 'Usar el texto largo de Brain']) expect(texto).toContain(t);
    expect(html).toContain('Escribe aquí 2 o 3 cosas');
  });
  it('con el envío fallido no se puede volver a pasar el mismo texto', async () => {
    const { createElement } = await import('react');
    const { Editor } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/informe/editor');
    const editor = (envioFallido: boolean) => pinta(createElement(Editor, {
      accountId: cuenta.id, month: mes, cliente: 'Negocio Inventado', datos: null, inicial: { asunto: 'Asunto', partes: null, texto: 'Texto aprobado.' }, anotaciones: [], automatico: null,
      canEdit: true, guardado: true, noSePuede: null, envioFallido, reunion: ''
    }));
    expect((await editor(true)).html).toMatch(/<button[^>]*disabled=""[^>]*>Pasar a mi responsable/);
    expect((await editor(true)).texto).toContain('El envío falló. Corrige el texto para volver a pasarlo.');
    expect((await editor(false)).texto).not.toContain('El envío falló');
  });
  it('quien solo mira no puede editar ni pasar', async () => {
    await loginAs(fx.users.lector);
    const { texto } = await abre();
    expect(texto).not.toMatch(/Guardar borrador|Pasar a mi responsable/);
  });
  it('el enlace antiguo del mes abre el informe', async () => {
    await loginAs(fx.users.editor);
    const { texto } = await pinta((await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/mes/page')).default({ params: Promise.resolve({ accountId: cuenta.id }), searchParams: Promise.resolve({ vista: 'informe', mes }) }));
    expect(texto).toContain('Informe al cliente');
  });
  it.runIf(maduro)('un borrador guardado vuelve por partes y no sale nada al cliente', async () => {
    await loginAs(fx.users.editor);
    const { saveAdsReportAction } = await import('@/lib/ads/revision-actions');
    expect((await saveAdsReportAction(cuenta.id, mes, 'Asunto escrito', 'Hola,\n\nUn texto escrito a mano, largo de sobra.')).ok).toBe(true);
    expect((await abre()).html).toContain('Un texto escrito a mano');
    const [r] = await db.select().from(adsClientReports).where(and(eq(adsClientReports.tenantId, fx.tenantId), eq(adsClientReports.accountId, cuenta.id)));
    expect(r).toMatchObject({ status: 'borrador', edited: true });
    expect(await db.select().from(clientMessages).where(eq(clientMessages.tenantId, fx.tenantId))).toHaveLength(0);
  });
});
