// Google Ads v2 · datos frescos, pieza A (24 dic 2026; docs/ads/PLAN-DATOS-FRESCOS-2026-12-24.md): cierre de cada día en el huso de la
// cuenta, estado cada 3 horas, conversiones de ayer que no cuentan hasta las 15:00 y la cuenta que lleva demasiados días
// sin conversiones. Reglas puras.
import { describe, expect, it } from 'vitest';
import { closeAt, dueClose, dueStatus, lastConvDay, markOf, quietAfterClose } from '@/lib/ads/cierre-rules';
import { addDays } from '@/lib/ads/rules';
import { accountSilence, applyPrecedence, inflationTest, ruleMeasurementBroken, silenceBroken, usualPace, type AccountInput, type FindingDraft } from '@/lib/ads/finding-rules';
import { ruleCalls, ruleLaunch, ruleLeadDelivery } from '@/lib/ads/signal-rules';
import { commonCauseEligible, deliveryKey } from '@/lib/ads/avisos-rules';
import { dailyDue } from '@/lib/ads/findings';
import { levelOf, replayAccount, replayDefs } from '@/lib/ads/replay';
import { foto } from './ads-racha-fixture';
import { CALL, FORM, TODAY, YESTERDAY, camp, crm, days, input, series } from './ads-senales-fixture';

const TZ = 'Europe/Madrid';
const ANTEAYER = addDays(YESTERDAY, -1);
/** La misma cuenta antes de las 15:00: ayer aún no cuenta. */
const manana = (over: Partial<AccountInput>) => input({ hour: 10, convThrough: ANTEAYER, ...over });

describe('cierre de ayer y estado, en el huso de la cuenta', () => {
  it('Madrid 03:10; el domingo de marzo 04:10 y el de octubre 02:10; cada cuenta en su huso', () => {
    expect(closeAt('2026-12-23', TZ)?.toISOString()).toBe('2026-12-24T02:10:00.000Z');
    expect(closeAt('2026-03-28', TZ)?.toISOString()).toBe('2026-03-29T02:10:00.000Z'); // 04:10 de verano
    expect(closeAt('2026-10-24', TZ)?.toISOString()).toBe('2026-10-25T01:10:00.000Z'); // 02:10 de invierno
    expect(closeAt('2026-12-23', 'America/New_York')?.toISOString()).toBe('2026-12-24T08:10:00.000Z');
  });

  it('toca una vez, desde su hora y hasta mediodía', () => {
    const at = (h: string) => new Date(`2026-12-24T${h}:00+01:00`);
    expect(dueClose(at('03:09'), TZ, null)).toBeNull();
    expect(dueClose(at('03:10'), TZ, '2026-12-22')).toBe('2026-12-23');
    expect(dueClose(at('03:11'), TZ, '2026-12-23')).toBeNull();
    expect(dueClose(at('11:59'), TZ, null)).toBe('2026-12-23');
    expect(dueClose(at('12:00'), TZ, null)).toBeNull();
  });

  it('estado a las 8, 11, 14, 17 y 20; tras una parada, solo la última', () => {
    const at = (h: string) => new Date(`2026-12-24T${h}:00+01:00`);
    expect(dueStatus(at('07:59'), TZ, null)).toBeNull();
    expect(dueStatus(at('08:00'), TZ, '2026-12-23T20')).toBe('2026-12-24T08');
    expect(dueStatus(at('10:59'), TZ, '2026-12-24T08')).toBeNull();
    expect(dueStatus(at('18:30'), TZ, '2026-12-24T08')).toBe('2026-12-24T17');
    expect(markOf({ '*': '2026-12-20', a: '2026-12-23' }, 'a')).toBe('2026-12-23');
    expect(markOf(undefined, 'a')).toBeNull();
  });

  it('entre el cierre y las 06:30 no se interrumpe', () => {
    const at = (h: string) => new Date(`2026-12-24T${h}:00+01:00`);
    expect([at('03:09'), at('03:10'), at('06:29'), at('06:30'), at('10:00')].map((d) => quietAfterClose(d))).toEqual([false, true, true, false, false]);
  });
});

describe('las conversiones de ayer cuentan desde las 15:00', () => {
  it('último día maduro, y las reglas diarias se repiten a esa hora', () => {
    expect([lastConvDay(TODAY, 14), lastConvDay(TODAY, 15)]).toEqual([ANTEAYER, YESTERDAY]);
    const last = { outcome: 'ok', evaluatedAt: new Date('2026-12-24T13:50:00+01:00') };
    expect(dailyDue(last, new Date('2026-12-24T14:55:00+01:00'), TZ, null)).toBe(false);
    expect(dailyDue(last, new Date('2026-12-24T15:01:00+01:00'), TZ, null)).toBe(true);
  });

  it('medición: ayer a cero no alarga la racha; se evalúa con anteayer y no sale «sin comprobar»', () => {
    // 5 al día. A cero desde hace 3 días: por la mañana son 2 y no basta; por la tarde, 3.
    const s = series((d) => (d >= addDays(YESTERDAY, -2) ? 0 : 3), (d) => (d >= addDays(YESTERDAY, -2) ? 0 : 2));
    const am = ruleMeasurementBroken(manana(s));
    expect(am.outcome).not.toBe('no_comprobado');
    expect(am.dataThrough).toBe(ANTEAYER);
    expect(am.findings.filter((f) => f.data.silence)).toEqual([]);
    expect(ruleMeasurementBroken(input(s)).findings[0].data).toMatchObject({ silence: true, run: 3 });
    // Aunque ayer no haya cerrado: solo hace falta anteayer.
    expect(ruleMeasurementBroken(manana({ ...s, covered: new Set(days(119, ANTEAYER)) })).outcome).not.toBe('no_comprobado');
  });

  it('una conversión de ayer, aunque falten más, rompe la racha', () => {
    const s = series((d) => (d >= addDays(YESTERDAY, -6) && d < YESTERDAY ? 0 : 3), () => 0);
    expect(ruleMeasurementBroken(manana({ ...s, actions: [FORM] })).findings).toEqual([]);
  });

  it('inflada, llamadas, conciliación y lanzamiento terminan en el último día maduro', () => {
    const s = series(() => 3, (d) => (d >= addDays(YESTERDAY, -4) ? 0 : 2));
    expect(inflationTest(manana(s), () => 3, () => 40, 15)).toMatchObject({ status: 'probada', to: ANTEAYER });
    const run = (a: AccountInput) => ruleCalls(a).findings.find((f) => f.causeKey.startsWith('llamadas_cero'))?.data.run;
    expect([run(manana(s)), run(input(s))]).toEqual([4, 5]);
    // El CRM ya tiene ayer entero y Google aún no: no se comparan días distintos.
    const from7 = addDays(ANTEAYER, -6);
    const c = crm((d) => ({ day: d, total: 5, paid: 4, google: d >= from7 ? 0 : 3 }));
    const r = ruleLeadDelivery(manana({ ...series(() => 3, () => 0), crm: c }));
    expect(r.findings.find((f) => f.causeKey.endsWith(':google'))?.lines[0]).toContain(`Del ${from7} al ${ANTEAYER}`);
  });

  it('lanzamiento: si solo el gasto de ayer lo haría saltar, espera a las 15:00', () => {
    // CPL de referencia 10 €; avisa a partir de 20 €. Hasta anteayer, 12 €; con ayer, 32 €.
    const nueva = [{ d: ANTEAYER, cost: 6 }, { d: addDays(ANTEAYER, -1), cost: 6 }, { d: YESTERDAY, cost: 20 }].map((x) => ({ campaignNativeId: '9', day: x.d, cost: x.cost, impressions: 400, clicks: 10, conversions: 0 }));
    const s = series(() => 3, () => 2);
    const base = { ...s, daily: [...s.daily, ...nueva], campaigns: [camp('1'), camp('9', { startDate: addDays(ANTEAYER, -1) })] };
    const am = ruleLaunch(manana(base));
    expect(am.findings).toEqual([]);
    expect(am.uncheckedCauses).toContain('lanzamiento:acc:9:sin_lead');
    expect(ruleLaunch(input(base)).findings[0].causeKey).toBe('lanzamiento:acc:9:sin_lead');
  });
});

describe('la cuenta lleva demasiados días sin conversiones', () => {
  /** Una conversión cada `cada` días (formulario) y nada en los últimos `cero`. */
  const cuenta = (cada: number, cero: number, over: Partial<AccountInput> = {}) => {
    const s = series((d, i) => (d > addDays(YESTERDAY, -cero) ? 0 : i % cada === 0 ? 1 : 0), () => 0);
    return input({ ...s, actions: [FORM], accountType: 'contactos', ...over });
  };
  const racha = (a: AccountInput) => ruleMeasurementBroken(a).findings.filter((f) => f.data.silence);

  it('mínimo 3 días completos, aunque sea rarísimo', () => {
    const s = (cero: number) => input({ ...series((d) => (d > addDays(YESTERDAY, -cero) ? 0 : 10), () => 0), actions: [FORM], accountType: 'contactos' });
    expect(racha(s(2))).toEqual([]);
    expect(racha(s(3))[0]).toMatchObject({ channel: 'interrupcion', severity: 'alta', confidence: 'alta', title: 'Cuenta lleva 3 días sin leads (lo normal son 10,0 al día)' });
  });

  it('se adapta al volumen: una al día avisa mucho antes que una cada 3 días', () => {
    const primero = (cada: number) => Array.from({ length: 40 }, (_, i) => i + 1).find((n) => racha(cuenta(cada, n)).length > 0)!;
    const diaria = primero(1);
    expect(diaria).toBeGreaterThanOrEqual(5);
    expect(diaria).toBeLessThanOrEqual(6);
    expect(primero(3)).toBeGreaterThan(diaria + 5);
  });

  it('con tan poco volumen que ni en 21 días sería raro, se queda en el panel', () => {
    // Una cada 7 días: 12 en su base (el mínimo se baja a 8 para llegar a la prueba). En 21 días, un cero sale el 4 %.
    const s = accountSilence(cuenta(7, 38, { t: { ...input().t, medicionMinConversionesCuenta: 8 } }), (d) => cuenta(7, 38).conversions.filter((c) => c.day === d).reduce((x, c) => x + c.conversionsByConvDate, 0), () => 40);
    expect(s).toMatchObject({ status: 'racha', reachable: false });
    expect(racha(cuenta(7, 38, { t: { ...input().t, medicionMinConversionesCuenta: 8 } }))[0]).toMatchObject({ channel: 'parte', severity: 'media' });
  });

  it('si los clics también se hunden, no afirma ni cierra lo que hubiera', () => {
    const a = cuenta(1, 8);
    const r = ruleMeasurementBroken({ ...a, daily: a.daily.map((d) => (d.day > addDays(YESTERDAY, -8) ? { ...d, clicks: 10 } : d)) });
    expect(r.findings).toEqual([]);
    expect(r.uncheckedCauses).toContain(`medicion:acc:${FORM.resourceName}`);
  });

  it('cuenta todas las acciones, también las llamadas; una sola llamada la rompe', () => {
    const desde = addDays(YESTERDAY, -7);
    const cero = series((d) => (d >= desde ? 0 : 1), (d) => (d >= desde ? 0 : 1));
    expect(racha(input(cero))[0]).toMatchObject({ causeKey: 'medicion:acc:cuenta', data: { actions: [FORM.resourceName, CALL.resourceName] } });
    expect(racha(input(series((d) => (d >= desde ? 0 : 1), (d) => (d >= desde && d !== YESTERDAY ? 0 : 1))))).toEqual([]);
  });

  it('una causa, un aviso: sustituye a los de cada acción y va por delante de «el lead no llega»', () => {
    const desde = addDays(YESTERDAY, -7);
    const s = series((d) => (d >= desde ? 0 : 3), () => 0);
    const a = input({ ...s, accountType: 'contactos', crm: crm((d) => ({ day: d, total: d >= desde ? 0 : 4, paid: 0, google: d >= desde ? 0 : 3 })) });
    const med = ruleMeasurementBroken(a).findings;
    expect(med.filter((f) => f.data.branch === 'cero')).toHaveLength(1);
    const lead = ruleLeadDelivery(a).findings;
    expect(lead).toHaveLength(1);
    const { emit, suppressed } = applyPrecedence([...lead, ...med]);
    expect(emit.map((f) => f.kind)).toEqual(['medicion_rota']);
    expect(suppressed.map((x) => x.draft.kind)).toEqual(['lead_no_llega']);
  });

  it('una página caída en toda la cuenta no la tapa: va dentro como causa probable; una cuenta que no sirve, sí', () => {
    const [r] = racha(cuenta(1, 8));
    const otro = (kind: FindingDraft['kind'], title: string): FindingDraft => ({ ...r, kind, title, causeKey: `${kind}:acc`, data: {} });
    const caida = applyPrecedence([r, otro('landing_caida', 'La página x.es no carga')]);
    expect(caida.emit.map((f) => f.kind)).toEqual(['medicion_rota', 'landing_caida']);
    expect(caida.emit[0].lines[1]).toBe('Causa probable: La página x.es no carga.');
    expect(applyPrecedence([r], [otro('landing_caida', 'La página x.es no carga')]).emit[0].lines[1]).toMatch(/^Causa probable/);
    expect(applyPrecedence([r, otro('cuenta_no_sirve', 'Suspendida')]).emit.map((f) => f.kind)).toEqual(['cuenta_no_sirve']);
  });

  it('si se queda en el panel, no tapa «el lead no llega»', () => {
    const [r] = racha(cuenta(1, 8));
    const lead: FindingDraft = { ...r, kind: 'lead_no_llega', causeKey: 'entrega:acc:latido', data: {} };
    const panel: FindingDraft = { ...r, channel: 'parte', data: { ...r.data, reachable: false } };
    expect(applyPrecedence([panel, lead]).emit.map((f) => f.kind)).toEqual(['lead_no_llega']);
    expect(applyPrecedence([lead], [panel]).emit.map((f) => f.kind)).toEqual(['lead_no_llega']);
    expect(applyPrecedence([lead], [r]).emit).toEqual([]);
  });

  it('con poco volumen, la primera conversión la termina y la siguiente racha vuelve a contar', () => {
    // Una cada 3 días; 20 días a cero, una conversión suelta (6 oct) y otros 30 días a cero.
    const conv = (d: string) => (d === '2026-10-06' || (d < '2026-09-16' && Date.parse(d) / 86_400_000 % 3 === 0) ? 1 : 0);
    const [primera] = racha(foto('acc', '2026-10-06', conv));
    expect(primera).toMatchObject({ causeKey: 'medicion:acc:cuenta', channel: 'interrupcion' });
    // Dos días después ya no hay base para probar nada, pero se sabe que la racha terminó.
    const r = ruleMeasurementBroken(foto('acc', '2026-10-09', conv));
    expect(r.findings.filter((f) => f.data.silence)).toEqual([]);
    expect(r.uncheckedCauses).toContain('medicion:acc:cuenta');
    expect(silenceBroken(primera.data, r.lastConversionDay)).toBe(true);
    expect(silenceBroken(primera.data, ruleMeasurementBroken(foto('acc', '2026-10-06', (d) => (d === '2026-10-06' ? 0 : conv(d)))).lastConversionDay)).toBe(false);
    const dia = (d: Date) => d.toISOString().slice(0, 10);
    const t = replayAccount(foto('acc', '2026-11-06', conv), replayDefs(dia).filter((d) => d.kind === 'medicion_rota'), '2026-09-20', '2026-11-05', dia).rules.medicion_rota!;
    expect(t).toMatchObject({ episodes: 2, interrupciones: 2 });
  });

  it('festivos: no cuentan como día esperado', () => {
    const a = cuenta(1, 6);
    expect(racha(a)).toHaveLength(1);
    expect(racha({ ...a, holidays: [{ day: addDays(YESTERDAY, -3), endDay: addDays(YESTERDAY, -1), title: 'Navidad' }] })).toEqual([]);
  });

  it('en una tienda dice «ventas»; sin tipo y sin acciones de contacto, «conversiones»', () => {
    const COMPRA = { ...FORM, name: 'Compra', category: 'PURCHASE' };
    expect(racha(cuenta(1, 8, { accountType: 'tienda', actions: [COMPRA] }))[0].title).toBe('Cuenta lleva 8 días sin ventas (lo normal es una al día)');
    expect(racha(cuenta(1, 8, { accountType: null, actions: [COMPRA] }))[0].title).toContain('sin conversiones');
    expect([usualPace(1.52, 'uno'), usualPace(3, 'uno'), usualPace(0.4, 'una')]).toEqual(['lo normal es uno cada 1,5 días', 'lo normal es uno cada 3 días', 'lo normal son 2,5 al día']);
  });

  it('un solo mensaje por racha, y la repetición de 90 días la cuenta una vez', () => {
    const [f] = racha(cuenta(1, 8));
    // Mientras dura, la causa y el episodio son los mismos: la misma clave de envío.
    const [otroDia] = racha(cuenta(1, 9));
    expect(otroDia.causeKey).toBe(f.causeKey);
    const desde = new Date('2026-11-20T10:00:00Z');
    expect(deliveryKey({ kind: f.kind, causeKey: f.causeKey, episodeStartedAt: desde }, 'dueno', 'telegram')).toBe(deliveryKey({ kind: f.kind, causeKey: otroDia.causeKey, episodeStartedAt: desde }, 'dueno', 'telegram'));
    expect(levelOf(f)).toBe('cero · alarma');
    const defs = replayDefs((d) => d.toISOString().slice(0, 10)).filter((d) => d.kind === 'medicion_rota');
    const t = replayAccount(cuenta(1, 12), defs, addDays(TODAY, -30), YESTERDAY, (d) => d.toISOString().slice(0, 10)).rules.medicion_rota!;
    expect(t).toMatchObject({ episodes: 1, interrupciones: 1 });
  });

  it('por encima de 0,1 % va con confianza media y no abre un aviso de causa común', () => {
    const f = racha(cuenta(1, 6))[0];
    expect(f).toMatchObject({ confidence: 'media', channel: 'interrupcion', data: { level: 'racha' } });
    expect(commonCauseEligible({ kind: f.kind, causeKey: f.causeKey, confidence: f.confidence, evidence: { data: f.data } })).toBe(false);
  });
});
