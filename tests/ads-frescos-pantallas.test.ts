// Ads · datos frescos en las pantallas (24 dic 2026, pieza C): los días que aún no cuentan, «hace un año también bajó» y la
// puesta al día de una cuenta nueva. Reglas puras y piezas pintadas, sin base de datos. Lo que necesita datos guardados está en
// tests/ads-v2-cuenta-pantallas.test.ts.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {}, replace() {}, push() {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));

import { AvisoBajada, AvisoBajadaDia } from '@/app/(dashboard)/dashboard/ads/cuentas/_lista/aviso-bajada';
import { TablaCuentas, type Fila } from '@/app/(dashboard)/dashboard/ads/cuentas/_lista/tabla-cuentas';
import { AunNoCuentan, PuestaAlDia } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/resumen-piezas';
import { historyText } from '@/lib/ads/account-header';
import { comparaAno, fraseAno, haceUnAnoDe, recuentoAno, sumaComparada, veredictoAno, type ComparadoAno } from '@/lib/ads/ano-pasado';
import type { AvanceDescarga } from '@/lib/ads/avance-descarga';
import { palabras } from '@/lib/ads/cuenta-v2';
import { filasCuentas, filtraCuentas } from '@/lib/ads/cuentas-vista';
import { diasSinContar, lecturaDe, textoHoyCartera, type DiaReciente, type HoyCuenta } from '@/lib/ads/dias-frescos';
import { draftOf } from '@/lib/ads/diagnostics';
import { maturePeriod } from '@/lib/ads/periodo';
import { addDays, daysBetween } from '@/lib/ads/rules';
import type { PortfolioRow } from '@/lib/ads/views';

const ADS = join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads');
const lee = (...p: string[]) => readFileSync(join(process.cwd(), ...p), 'utf8').replace(/\r\n/g, '\n');
const limpio = (h: string) => h.replace(/[\u00a0\u202f]/g, ' ');
const texto = (h: string) => limpio(h).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const TODAY = '2026-12-24';
const AT = '2026-12-24T10:20:00.000Z'; // 11:20 en Madrid
const leads = palabras('contactos');

describe('días que aún no cuentan', () => {
  it('criterio 1: Mi día no gana ningún bloque y la leyenda va en la ayuda', () => {
    const src = lee('app', '(dashboard)', 'dashboard', 'ads', 'page.tsx');
    const cuerpo = src.slice(src.lastIndexOf('\n    <Pantalla>'), src.lastIndexOf('\n    </Pantalla>'));
    expect((cuerpo.match(/^ {6}[{<][^/]/gm) ?? []).length).toBeLessThanOrEqual(12);
    expect(cuerpo).not.toContain('<ul className="flex flex-wrap gap-x-5');
    expect(cuerpo).toContain('<InfoTip label="Qué significa cada etiqueta">');
    expect(cuerpo).toContain('textoHoyCartera(hoy,');
  });

  it('criterio 2: ninguna pantalla llama «provisional» a un día ni a unas cifras, ni dice «Datos completos»', () => {
    const fuentes = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
      const f = join(dir, n);
      return statSync(f).isDirectory() ? fuentes(f) : /\.tsx?$/.test(n) ? [readFileSync(f, 'utf8')] : [];
    });
    const todo = [...fuentes(ADS), lee('lib', 'ads', 'hoy-cartera.ts'), lee('lib', 'ads', 'hour-matrix.ts'), lee('lib', 'ads', 'period-labels.ts')].join('\n');
    expect(todo).not.toMatch(/Datos completos|[Cc]ifras? provisional|capturas intradía provisionales|\(provisional, intradía\)|· prov\.|\(prov\.\)|«prov\.»/);
  });

  it('criterio 3: son justo los que el periodo maduro deja fuera, hasta hoy', () => {
    const { latestMatureDay } = maturePeriod({ p: '30' }, TODAY);
    const dias = diasSinContar(TODAY);
    expect(dias).toEqual(['2026-12-22', '2026-12-23', '2026-12-24']);
    expect(dias[0]).toBe(addDays(latestMatureDay, 1));
    expect(dias).toHaveLength(daysBetween(latestMatureDay, TODAY));
  });

  const pinta = (o: Partial<Parameters<typeof AunNoCuentan>[0]> = {}) => renderToStaticMarkup(createElement(AunNoCuentan, {
    hoy: { at: AT, atrasada: false, madrugada: false, cifras: { gasto: 6.2, clics: 14, resultados: 1 } },
    dias: [{ day: '2026-12-22', cerrado: true, cifras: { gasto: 9, clics: 20, resultados: 2 } }, { day: '2026-12-23', cerrado: false, cifras: { gasto: 8.5, clics: 19, resultados: 0 } }],
    today: TODAY, moneda: 'EUR', tipo: 'contactos', href: '/dashboard/ads/cuentas/a/datos?vista=horas&dia=2026-12-24', ...o
  }));

  it('criterio 5: un cero es «sin leads todavía», y no hay coste por lead ni color de bien o mal', () => {
    const h = pinta({ hoy: { at: AT, atrasada: false, madrugada: false, cifras: { gasto: 6.2, clics: 14, resultados: 0 } } });
    expect(texto(h)).toContain('Hoy 6,20 € · 14 clics · sin leads todavía');
    expect(texto(h)).toContain('a las 11:20');
    expect(texto(h)).not.toMatch(/\b0 leads|CPL|[Cc]oste|%|▲|▼/);
    expect(h).not.toMatch(/text-success|text-destructive/);
    expect(texto(pinta({ tipo: 'tienda' }))).toContain('1 venta');
    expect(texto(pinta({ tipo: null }))).not.toMatch(/\b(leads?|ventas?)\b/);
  });

  it('criterio 6: ayer descargado y sin cerrar enseña sus cifras marcadas; cerrado, sin palabra', () => {
    const t = texto(pinta());
    expect(t).toContain('Ayer · 8,50 € · 19 clics · sin leads todavía · sin cerrar');
    expect(t).toMatch(/mar 22 · 9 € · 20 clics · 2 leads(?! · sin cerrar)/);
    expect(t).not.toContain('aún no han llegado');
    expect(texto(pinta({ dias: [{ day: '2026-12-23', cerrado: false, cifras: null }] }))).toContain('Ayer · sin cerrar');
  });

  it('la lectura de hoy: sin lectura, de madrugada, sin filas, atrasada y con fallo', () => {
    const hoy = (o: object) => texto(pinta({ hoy: { at: AT, atrasada: false, madrugada: false, cifras: null, ...o } }));
    expect(hoy({ at: null })).toContain('Hoy — sin lectura todavía');
    expect(hoy({ at: null, madrugada: true })).toContain('Hoy, desde las 07:00');
    expect(hoy({})).toContain('sin actividad todavía');
    expect(hoy({ atrasada: true })).toContain('a las 11:20 · atrasado');
    expect(texto(pinta({ hoy: null, dias: null }))).toContain('No se ha podido cargar');
  });

  it('lecturaDe: la de ayer no vale para hoy y una vieja se marca', () => {
    const estado = (iso: string) => ({ lastOkAt: new Date(iso), consecutiveFailures: 0, expectedEveryMinutes: 60 });
    const ahora = new Date('2026-12-24T17:00:00Z');
    expect(lecturaDe(estado('2026-12-23T20:00:00Z'), ahora, 'Europe/Madrid')).toMatchObject({ at: null, madrugada: false });
    expect(lecturaDe(estado('2026-12-24T16:40:00Z'), ahora, 'Europe/Madrid')).toMatchObject({ at: '2026-12-24T16:40:00.000Z', atrasada: false });
    expect(lecturaDe(estado('2026-12-24T07:00:00Z'), ahora, 'Europe/Madrid').atrasada).toBe(true);
    expect(lecturaDe(null, new Date('2026-12-24T04:00:00Z'), 'Europe/Madrid')).toEqual({ at: null, atrasada: false, madrugada: true });
  });

  it('la línea de Mi día no suma monedas, nombra lo que cuenta cada tipo y calla si no hay nada', () => {
    const c = (o: Partial<HoyCuenta> = {}): HoyCuenta => ({ moneda: 'EUR', tipo: 'contactos', at: AT, cifras: { gasto: 100, clics: 10, resultados: 4 }, ...o });
    expect(textoHoyCartera([], ['EUR'])).toBeNull();
    expect(textoHoyCartera([c({ cifras: null })], ['EUR'])).toBeNull();
    expect(limpio(textoHoyCartera([c(), c({ cifras: { gasto: 112, clics: 3, resultados: 5 } }), c({ moneda: 'USD' })], ['EUR', null, 'USD'])!)).toBe('Hoy, a las 11:20: 212 € y 9 leads en 2 cuentas + 1 en otra moneda');
    // A la tercera en euros le falta la lectura: se dice.
    expect(limpio(textoHoyCartera([c(), c({ moneda: 'USD' })], ['EUR', 'EUR', 'EUR', 'USD'])!)).toContain('en 1 de 3 cuentas + 1 en otra moneda');
    expect(textoHoyCartera([c(), c({ tipo: 'tienda' })], ['EUR', 'EUR'])).toContain('8 leads y ventas');
    expect(textoHoyCartera([c(), c({ tipo: null })], ['EUR', 'EUR'])).toContain('8 conversiones');
    expect(textoHoyCartera([c({ cifras: { gasto: 3, clics: 1, resultados: 0 } })], ['EUR'])).toContain('sin leads todavía');
  });
});

describe('hace un año también bajó', () => {
  const c = (prev: number, cur: number, gapCur = 0, gapPrev = 0): ComparadoAno => ({ cur: { conversions: cur }, prev: { conversions: prev }, gapCur, gapPrev });

  it('criterio 8: los tres recuentos suman las que bajan', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const r = recuentoAno(ids, new Map([['a', c(14, 9)], ['b', c(11, 12)], ['c', c(6, 4)], ['d', c(20, 10, 1)]]));
    expect(r).toEqual({ tambien: ['a'], no: ['b'], sinComparar: ['c', 'd', 'e'] });
    expect(r.tambien.length + r.no.length + r.sinComparar.length).toBe(ids.length);
    const bajada = { bajan: 5, comparables: 6, mediana: 0.22, ids };
    const t = texto(renderToStaticMarkup(createElement(AvisoBajada, { bajada, ano: r, nombres: new Map([['b', 'Clínica B']]) })));
    expect(t).toContain('5 de 6 cuentas bajan a la vez; la mitad, un 22 % o más.');
    expect(t).toMatch(/también bajó 1 de esas 5\. La que no: Clínica B ?\. Sin datos de entonces, o muy pocos: 3\./);
    const dia = texto(renderToStaticMarkup(createElement(AvisoBajadaDia, { bajada, ano: r })));
    expect(dia).toContain('5 de 6 cuentas con menos leads o ventas que los 30 días anteriores; hace un año, 1 también (3 sin datos suficientes).');
    expect(dia).toContain('Ver la que no');
  });

  it('sin datos de hace un año se dice; si falla la lectura, también', () => {
    const bajada = { bajan: 2, comparables: 5, mediana: 0.3, ids: ['a', 'b'] };
    const nada = recuentoAno(bajada.ids, new Map());
    expect(texto(renderToStaticMarkup(createElement(AvisoBajada, { bajada, ano: nada, nombres: new Map() })))).toContain('Hace un año: sin datos para comparar.');
    expect(texto(renderToStaticMarkup(createElement(AvisoBajadaDia, { bajada, ano: nada })))).toContain('de hace un año no hay datos para comparar');
    for (const P of [AvisoBajada, AvisoBajadaDia]) expect(texto(renderToStaticMarkup(createElement(P as typeof AvisoBajada, { bajada, ano: null, nombres: new Map() })))).toMatch(/no se pudo leer/);
  });

  it('ninguna bajó entonces: se dice sobre las que se pueden comparar; y siempre se llega a ver todas las que no', () => {
    const ids = Array.from({ length: 8 }, (_, i) => `c${i}`);
    const bajada = { bajan: 8, comparables: 9, mediana: 0.3, ids };
    const pinta = (P: typeof AvisoBajada | typeof AvisoBajadaDia, ano: ReturnType<typeof recuentoAno>) => renderToStaticMarkup(createElement(P as typeof AvisoBajada, { bajada, ano, nombres: new Map(ids.map((x) => [x, `Cuenta ${x}`])) }));
    const ninguna = recuentoAno(ids, new Map(ids.map((x) => [x, c(10, 12)])));
    expect(texto(pinta(AvisoBajada, ninguna))).toContain('Hace un año no bajó ninguna de esas 8.');
    expect(texto(pinta(AvisoBajadaDia, ninguna))).toContain('; hace un año no bajó ninguna.');
    expect(texto(pinta(AvisoBajada, recuentoAno(ids, new Map([['c0', c(10, 12)]]))))).toContain('Hace un año no bajó la única que se puede comparar.');
    expect(texto(pinta(AvisoBajadaDia, recuentoAno(ids, new Map([['c0', c(10, 12)]]))))).toContain('; hace un año no bajó ninguna (7 sin datos suficientes).');
    const una = recuentoAno(ids, new Map(ids.map((x, i) => [x, i ? c(10, 12) : c(20, 10)])));
    const h = pinta(AvisoBajada, una);
    expect(texto(h)).toContain('Ver las 7 que no');
    for (const x of ids.slice(1)) expect(h).toContain(`/dashboard/ads/cuentas/${x}"`);
    expect(h).toContain('id="hace-un-ano"');
    expect(pinta(AvisoBajadaDia, una)).toContain('/dashboard/ads/cuentas#hace-un-ano');
  });

  it('una bajada mínima de hace un año no cuenta como «también bajó»', () => {
    expect([veredictoAno(c(100, 99)), veredictoAno(c(100, 91)), veredictoAno(c(100, 90)), veredictoAno(c(20, 18))]).toEqual(['no', 'no', 'tambien', 'tambien']);
    expect(fraseAno(c(100, 99), leads)).toBe('Hace un año apenas cambió: 100 → 99 leads.');
  });

  it('criterio 9: la misma comparación 364 días antes, y sin cobertura de los dos periodos no se compara', () => {
    const r = { from: '2026-12-01', to: '2026-12-07', prevFrom: '2026-11-24', prevTo: '2026-11-30' };
    const antes = haceUnAnoDe(r);
    expect(antes).toEqual({ from: '2025-12-02', to: '2025-12-08', prevFrom: '2025-11-25', prevTo: '2025-12-01' });
    expect(new Date(`${antes.from}T12:00:00Z`).getUTCDay()).toBe(new Date(`${r.from}T12:00:00Z`).getUTCDay());
    const dias = Array.from({ length: 14 }, (_, i) => ({ day: addDays(antes.prevFrom, i), conversions: i < 7 ? 2 : 1 }));
    const todos = new Set(dias.map((d) => d.day));
    expect(sumaComparada(antes, dias, todos)).toEqual(c(14, 7));
    todos.delete(antes.prevFrom);
    const hueco = sumaComparada(antes, dias, todos);
    expect(hueco.gapPrev).toBe(1);
    expect([veredictoAno(hueco), veredictoAno(undefined), veredictoAno(c(9, 2)), veredictoAno(c(10, 9)), veredictoAno(c(10, 10))]).toEqual(['sin_datos', 'sin_datos', 'pocos', 'tambien', 'no']);
  });

  it('las frases: también, no, pocos y sin datos; en tienda, ventas', () => {
    expect(fraseAno(c(14, 9), leads)).toBe('Hace un año también bajó: 14 → 9 leads.');
    expect(fraseAno(c(11, 12), palabras('tienda'))).toBe('Hace un año no bajó: 11 → 12 ventas.');
    expect(fraseAno(c(6, 4), leads)).toBe('Hace un año: 6 → 4 leads (pocos para comparar).');
    expect(fraseAno(c(14, 9, 0, 2), leads)).toBe('Hace un año: sin datos.');
    expect(limpio(comparaAno(c(14, 9), { antes: 12, ahora: 8 }, leads))).toBe('Hace un año, mismas fechas: 14 → 9 leads (▼ 36 %). Ahora: 12 → 8 (▼ 33 %).');
    expect(comparaAno(c(14, 9, 0, 3), { antes: 12, ahora: 8 }, leads)).toBe('Hace un año, mismas fechas: 9 leads. Ahora: 8.');
    expect(comparaAno(null, { antes: 12, ahora: 8 }, leads)).toContain('sin datos');
  });

  it('criterio 12: el aviso de la caída solo gana la línea, y sale entre lo que manda Telegram si hay datos', () => {
    const d = { window: { from: '2026-12-14', to: '2026-12-20' }, lines: { que: 'Q.', porQue: 'P.', creo: 'C.', haria: 'H.' }, causes: [], facts: [], numbers: {}, observations: [], unchecked: [], discarded: [], where: [], confidence: 'media', exposure: null, causeKey: 'k', title: 't' } as unknown as Parameters<typeof draftOf>[0];
    const base = draftOf(d, 'x');
    const con = draftOf({ ...d, haceUnAno: { frase: 'Hace un año también bajó: 14 → 9 leads.', hayDatos: true } }, 'x');
    const sin = draftOf({ ...d, haceUnAno: { frase: 'Hace un año: sin datos.', hayDatos: false } }, 'x');
    expect(con.lines).toEqual(['Qué pasa. Q. Hace un año también bajó: 14 → 9 leads.', ...base.lines.slice(1)]);
    expect(sin.lines).toEqual([...base.lines, 'Hace un año: sin datos.']);
    for (const f of [con, sin]) expect({ ...f, lines: [] }).toEqual({ ...base, lines: [] });
  });
});

describe('puesta al día de una cuenta nueva', () => {
  const avance = (o: Partial<AvanceDescarga> = {}): AvanceDescarga => ({
    pasos: [
      { paso: 'campanas', estado: 'hecho', hecho: 14, objetivo: 14 }, { paso: 'busquedas', estado: 'descargando', hecho: 3, objetivo: 12 },
      { paso: 'detalle', estado: 'sin_cupo', hecho: null, objetivo: null }, { paso: 'cambios', estado: 'hecho', hecho: 29, objetivo: null }, { paso: 'revision', estado: 'en_cola', hecho: null, objetivo: null }
    ], hechos: 2, campanasListas: true, terminado: false, ...o
  });

  it('criterio 10: cinco pasos con su estado, sin porcentajes ni hora de llegada', () => {
    const h = renderToStaticMarkup(createElement(PuestaAlDia, { avance: avance(), base: '/dashboard/ads/cuentas/a' }));
    const t = texto(h);
    for (const x of ['Poniendo al día la cuenta · 2 de 5', '14 de 14 meses', 'descargando · 3 de 12 meses', 'sin cupo hoy: sigue mañana', '29 días (Google no da más)', 'al acabar la descarga', 'Objetivo rápido · 2 min', 'Comprobar la medición', 'Ver campañas']) expect(t).toContain(x);
    expect(t).not.toMatch(/%|\d{1,2}:\d{2}|Faltan días por descargar/);
    expect(h).toContain('text-warning-strong');
    expect(h).toContain('/dashboard/ads/cuentas/a/integraciones');
    const vacia = avance({ hechos: 0, campanasListas: false, pasos: avance().pasos.map((p) => ({ ...p, estado: 'fallo' as const })) });
    expect(texto(renderToStaticMarkup(createElement(PuestaAlDia, { avance: vacia, base: '/x' })))).not.toContain('Ver campañas');
  });

  it('criterio 11: en Todas las cuentas sale «Descargando», también en «Por comprobar», y una tarea manda más', () => {
    const fila = (accountId: string) => ({ accountId, name: accountId, customerIdLabel: '', clientId: null, clientName: null, checked: false, simulated: false, currency: 'EUR', target: null, paceRatio: null, reference: null, paceComplete: true, pacePending: false, paceBand: 0.1, problems: [] }) as unknown as PortfolioRow;
    const tarea = { id: 't', titulo: 'Algo', confianza: 'confirmado', accountIds: ['c'], avisoIds: ['x'] } as never;
    const filas = filasCuentas(['a', 'b', 'c'].map(fila), { hacer: [tarea], duda: [] }, new Map(), new Set(['a', 'c']));
    expect(Object.fromEntries(filas.map((f) => [f.r.accountId, f.estado]))).toEqual({ a: 'descargando', b: 'sin_datos', c: 'con_tarea' });
    expect(filtraCuentas(filas, 'comprobar', '').map((f) => f.r.accountId)).toEqual(['a', 'b']);
    const h = renderToStaticMarkup(createElement(TablaCuentas, { etiqueta: 'x', filas: filas.filter((f) => f.r.accountId === 'a') as Fila[], periodos: null }));
    expect(h).toContain('Descargando');
    expect(h).toContain('/dashboard/ads/cuentas/a/objetivo');
  });

  it('una cuenta antigua que rellena de fondo lo dice en una línea de su cabecera; una nueva o acabada, no', () => {
    expect(historyText(null)).toBeNull();
    expect(historyText(avance())).toBeNull();
    expect(historyText(avance({ terminado: true }))).toBe('Historia guardada: búsquedas 3 de 12 meses');
    expect(historyText(avance({ terminado: true, pasos: avance().pasos.map((p) => ({ ...p, estado: 'hecho' as const })) }))).toBeNull();
  });

  it('criterio 12: las pantallas nuevas no añaden acciones de servidor', () => {
    for (const f of ['dias-frescos.ts', 'ano-pasado.ts', 'ano-pasado-datos.ts']) expect(lee('lib', 'ads', f)).not.toMatch(/'use server'|\.(insert|update|delete)\(/);
  });
});
