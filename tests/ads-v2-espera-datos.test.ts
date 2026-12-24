// Google Ads v2 · la espera de cada madrugada (24 dic 2026): de las 00:00 a la descarga de las 06:30 ayer aún no está. La última
// evaluación se conserva solo mientras lo que falta es ese día y aún no ha habido una descarga capaz de traerlo. Reglas puras.
import { describe, expect, it } from 'vitest';
import { esperandoAyer, trasEsperar } from '@/lib/ads/espera-ayer';
import { ruleDefs, runRule, rulePacing, DEFAULT_THRESHOLDS, type AccountInput } from '@/lib/ads/finding-rules';
import { dataDayText } from '@/lib/ads/format';
import { avisoSinAyer, cuentasSinPonerAlDia } from '@/lib/ads/hoy-cartera';
import { medicionV2 } from '@/lib/ads/medicion-v2';
import { addDays, sourceHealth, SOURCES, zonedParts, type AdsSource, type SourceHealth } from '@/lib/ads/rules';

const TZ = 'Europe/Madrid';
const HOY = '2026-12-24';
const AYER = '2026-12-23';
const madrid = (dia: string, hora: string) => new Date(`${dia}T${hora}:00+01:00`);
/** Días completos: `n` seguidos que acaban en `hasta`. */
const cubre = (hasta: string, n = 40) => new Set(Array.from({ length: n }, (_, i) => addDays(hasta, -i)));
const SANA = Object.fromEntries(SOURCES.map((s) => [s, 'sana'])) as Record<AdsSource, SourceHealth>;

/** Una cuenta a esa hora, con la última descarga buena de métricas y los fallos seguidos que lleve. */
function cuenta(ahora: Date, ultima: Date, hasta: string, fallos = 0): AccountInput {
  const metricas = sourceHealth({ source: 'metricas', lastOkAt: ultima, consecutiveFailures: fallos, expectedEveryMinutes: 480 }, ahora).health;
  const z = zonedParts(ahora, TZ);
  return {
    accountId: 'acc', name: 'Cuenta de prueba', status: 'ENABLED', currency: 'EUR', today: z.date, hour: z.hour, now: ahora,
    campaigns: [], budgets: [], daily: [], covered: cubre(hasta), hourly: [], hourlyDays: new Set(), hourlyThrough: null, policies: [], landing: [], changes: [],
    conversions: [], actions: [], goal: null, health: { ...SANA, metricas }, sourceDetail: { metricas: { lastOkAt: ultima.toISOString(), lastError: null, critical: false } }, t: { ...DEFAULT_THRESHOLDS }
  };
}
const medicion = ruleDefs((d) => zonedParts(d, TZ).date).find((d) => d.kind === 'medicion_rota')!;
const firme = { outcome: 'hallazgo', evaluatedAt: madrid(AYER, '19:10') };
/** Lo que decide `evaluateAccount` con la medición de esa cuenta. */
const decide = (a: AccountInput, previa: Parameters<typeof trasEsperar>[1] = firme) => (esperandoAyer(a, TZ) ? trasEsperar(runRule(medicion, a), previa, a.today, TZ) : 'normal');

describe('la espera de los datos de ayer', () => {
  it('antes de las 06:30: solo falta ayer, así que vale la última evaluación', () => {
    const a = cuenta(madrid(HOY, '00:30'), madrid(AYER, '19:02'), addDays(HOY, -2));
    expect(runRule(medicion, a)).toMatchObject({ outcome: 'no_comprobado', missingDays: [AYER] });
    expect(decide(a)).toBe('conservar');
    expect(decide(cuenta(madrid(HOY, '06:29'), madrid(AYER, '19:02'), addDays(HOY, -2)))).toBe('conservar');
  });

  it('tras las 06:30, con ayer completo, se evalúa como siempre', () => {
    const a = cuenta(madrid(HOY, '06:35'), madrid(HOY, '06:32'), AYER);
    expect(esperandoAyer(a, TZ)).toBe(false);
    expect(runRule(medicion, a).outcome).not.toBe('no_comprobado');
  });

  it('la descarga llegó pero ayer no cuadra: es un hueco de verdad y sale «sin comprobar»', () => {
    expect(decide(cuenta(madrid(HOY, '06:35'), madrid(HOY, '06:32'), addDays(HOY, -2)))).toBe('normal');
  });

  it('una descarga de madrugada, antes del cierre de ayer, no acaba la espera', () => {
    expect(decide(cuenta(madrid(HOY, '02:10'), madrid(HOY, '02:00'), addDays(HOY, -2)))).toBe('conservar');
  });

  it('pasada fallida: aguanta los reintentos y deja de esperar al tercer fallo o a las 16 h', () => {
    const hasta = addDays(HOY, -2);
    expect(decide(cuenta(madrid(HOY, '06:36'), madrid(AYER, '19:00'), hasta, 2))).toBe('conservar');
    expect(decide(cuenta(madrid(HOY, '06:40'), madrid(AYER, '19:00'), hasta, 3))).toBe('normal');
    // Sin fallos anotados (cupo agotado o pasada que no llegó a salir): el límite es la antigüedad.
    expect(decide(cuenta(madrid(HOY, '10:55'), madrid(AYER, '19:00'), hasta))).toBe('conservar');
    expect(decide(cuenta(madrid(HOY, '11:05'), madrid(AYER, '19:00'), hasta))).toBe('normal');
  });

  it('cuenta sin datos durante días: nunca se conserva', () => {
    expect(decide(cuenta(madrid(HOY, '00:30'), madrid(addDays(HOY, -3), '19:00'), addDays(HOY, -4)))).toBe('normal');
    // Aunque la descarga vaya bien, si tampoco está anteayer no es la espera de una noche.
    expect(decide(cuenta(madrid(HOY, '00:30'), madrid(AYER, '19:00'), addDays(HOY, -3)))).toBe('normal');
  });

  it('sin una evaluación firme de ayer no hay nada que conservar', () => {
    const a = cuenta(madrid(HOY, '00:30'), madrid(AYER, '19:02'), addDays(HOY, -2));
    expect(trasEsperar(runRule(medicion, a), undefined, a.today, TZ)).toBe('normal');
    expect(decide(a, { outcome: 'no_comprobado', evaluatedAt: madrid(AYER, '19:10') })).toBe('normal');
    expect(decide(a, { outcome: 'ok', evaluatedAt: madrid(addDays(HOY, -2), '19:10') })).toBe('normal');
  });

  it('otra fuente caída no se tapa: la regla no dice que le falte ayer', () => {
    const a = cuenta(madrid(HOY, '00:30'), madrid(AYER, '19:02'), addDays(HOY, -2));
    const r = runRule(ruleDefs((d) => zonedParts(d, TZ).date).find((d) => d.kind === 'rechazo_con_gasto')!, { ...a, health: { ...a.health, estructura: 'caida' } });
    expect(r.outcome).toBe('no_comprobado');
    expect(r.missingDays).toBeUndefined();
    expect(trasEsperar(r, firme, HOY, TZ)).toBe('normal');
  });

  it('una causa sin mirar por ayer no arrastra a la regla; si falta otro día, sí', () => {
    expect(trasEsperar({ outcome: 'ok', missingDays: [AYER] }, firme, HOY, TZ)).toBe('parcial');
    expect(trasEsperar({ outcome: 'ok', missingDays: [AYER, addDays(HOY, -5)] }, firme, HOY, TZ)).toBe('normal');
    expect(trasEsperar({ outcome: 'ok', missingDays: [] }, firme, HOY, TZ)).toBe('normal');
  });

  it('el ritmo del mes dice qué días le faltan', () => {
    const a = cuenta(madrid(HOY, '00:30'), madrid(AYER, '19:02'), addDays(HOY, -2));
    const r = rulePacing({ ...a, goal: { kind: 'acordado', cplMax: null, budgetUsual: 1000 } });
    expect(r).toMatchObject({ outcome: 'no_comprobado', missingDays: [AYER] });
  });
});

describe('lo que dice la pantalla', () => {
  type F = Parameters<typeof avisoSinAyer>[0];
  const texto = (hasta: string | null, ahora: Date, o: Partial<F> = {}) => {
    const a = avisoSinAyer({ completeUntil: hasta, behind: 0, lastDownload: madrid(AYER, '19:02').toISOString(), metricsOk: true, ...o }, ahora);
    return a && `${a.titulo} ${a.texto}`.trim();
  };
  const PROMESA = 'ves la última comprobación';
  it('hasta la hora del cierre (03:10) no falta nada: sin aviso', () => {
    expect(texto('2026-12-22', madrid(HOY, '00:30'))).toBeNull();
    expect(texto('2026-12-22', madrid(HOY, '03:09'))).toBeNull();
    // Tampoco con la descarga atrasada: «Ayer sin cerrar» no sale nunca antes de su hora.
    for (const h of ['00:00', '01:30', '03:09']) {
      expect(texto('2026-12-22', madrid(HOY, h), { metricsOk: false })).toBeNull();
      expect(texto('2026-12-22', madrid(HOY, h), { metricsOk: false, behind: 3 })).toBe('3 cuentas van por detrás.');
    }
    expect(texto('2026-12-22', madrid(HOY, '03:10'), { metricsOk: false })).toMatch(/^Ayer sin cerrar\./);
  });
  it('pasada su hora y sin cerrar, dice la próxima descarga; la promesa dura lo que dura la espera', () => {
    expect(texto('2026-12-22', madrid(HOY, '03:30'))).toBe('Ayer sin cerrar. Próxima descarga: 06:30. Mientras, ves la última comprobación.');
    expect(texto('2026-12-22', madrid(HOY, '09:45'))).toBe('Ayer sin cerrar. Próxima descarga: 13:00. Mientras, ves la última comprobación.');
    const vencida = texto('2026-12-22', madrid(HOY, '11:05'), { metricsOk: false })!;
    expect(vencida).not.toContain(PROMESA);
    expect(vencida).toContain('verás «sin comprobar»');
    expect(texto('2026-12-22', madrid(HOY, '20:00'), { metricsOk: false })).toContain('Próxima descarga: mañana, 03:10.');
  });
  it('no promete nada si la descarga llegó sin ayer, si no se sabe la salud o si faltan más días', () => {
    const sinPromesa = [
      texto('2026-12-22', madrid(HOY, '06:40'), { lastDownload: madrid(HOY, '06:32').toISOString() }),
      texto('2026-12-22', madrid(HOY, '05:00'), { metricsOk: undefined }),
      texto('2026-12-22', madrid(HOY, '05:00'), { lastDownload: null }),
      texto('2026-12-19', madrid(HOY, '00:30'))
    ];
    for (const t of sinPromesa) expect(t).toContain('verás «sin comprobar»');
    expect(sinPromesa[3]).toMatch(/^Faltan datos por descargar\./);
  });
  it('no repite la fecha de los datos: la dice la línea de arriba', () => {
    for (const hasta of [AYER, '2026-12-22', '2026-12-19']) {
      const t = texto(hasta, madrid(HOY, '07:00'), { behind: 2 })!;
      expect(t).toContain('van por detrás.');
      expect(t).not.toMatch(/datos hasta/i);
    }
  });
  it('dice cuántas cuentas van por detrás de la más adelantada', () => {
    expect(texto(AYER, madrid(HOY, '07:00'), { behind: 1 })).toContain('1 cuenta va por detrás.');
    const t = texto('2026-12-22', madrid(HOY, '00:30'), { behind: 2 })!;
    expect(t).toContain('2 cuentas van por detrás.');
    expect(t).not.toContain(PROMESA);
  });
  it('«Ver cuáles» enseña las que van por detrás y las no comprobadas, con su motivo', () => {
    const cta = (id: string, lastCoverage: string | null) => ({ id, name: `Cuenta ${id}`, customerIdLabel: id, lastCoverage });
    const ok = (accountId: string) => ({ accountId, checked: true, problems: [] });
    const lista = cuentasSinPonerAlDia(
      [cta('a', AYER), cta('b', '2026-12-21'), cta('c', null), cta('d', AYER)],
      [ok('a'), ok('b'), ok('c'), { accountId: 'd', checked: false, problems: [{ source: 'cambios', label: 'historial de cambios', health: 'caida', lastError: null }] }],
      AYER
    );
    expect(lista.map((x) => x.id)).toEqual(['b', 'c', 'd']);
    expect(lista[0].motivo).toMatch(/^Datos hasta el 21 dic/);
    expect(lista[1].motivo).toBe('Sin ningún día cerrado');
    expect(lista[2].motivo).toBe('Descarga caída: cambios');
  });
  it('con ayer descargado en todas, o sin ningún día, no hay aviso', () => {
    expect(texto(AYER, madrid(HOY, '07:00'))).toBeNull();
    expect(texto(null, madrid(HOY, '07:00'))).toBeNull();
  });
  it('cabecera del menú: día, cuentas por detrás y hora de la descarga', () => {
    const descarga = madrid(HOY, '06:34').toISOString();
    expect(dataDayText({ hasta: AYER, atras: 0, descarga }, madrid(HOY, '10:00'))).toMatch(/^datos hasta el 23 dic\.? · descarga: hoy 0?6:34$/);
    expect(dataDayText({ hasta: AYER, atras: 2, descarga }, madrid(HOY, '10:00'))).toContain(' · 2 por detrás · ');
    expect(dataDayText({ hasta: null, atras: 29, descarga: null })).toBeNull();
    expect(dataDayText(undefined)).toBeNull();
  });
  it('Medición da el motivo de cada cuenta sin comprobar', () => {
    const fila = (id: string, measurement: 'sin_datos' | 'no_comprobado') => ({ accountId: id, name: id, simulated: false, currency: 'EUR', measurement, cost30: 1, conv30: 1, conv7: 1, conv7Prev: 1 });
    const m = medicionV2([fila('a', 'sin_datos'), fila('b', 'no_comprobado')], { hacer: [], duda: [] }, new Map(), new Map());
    expect(m.sinComprobar.map((x) => x.motivo)).toEqual(['Sin datos suficientes para afirmarlo', 'Faltan datos para comprobarlo']);
  });
});
