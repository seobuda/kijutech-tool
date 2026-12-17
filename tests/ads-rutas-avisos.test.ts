// Google Ads · ADS-17-AVISOS: rutas de los avisos de términos y promesa del parte.
//  - Los avisos de gasto en búsquedas (hallazgo 9) y del lote (10) llevan a Términos de SU cuenta, no a Hoy genérico. La
//    ruta sale del `accountId` de la fila (nunca de la evidencia) y la absoluta solo con una BASE_URL http(s).
//  - El parte solo recoge el canal `parte`; el lote va por `lote`. La lista del día 0 ya no promete el lote en el parte ni
//    lo cuenta para encenderlo. Sin envíos nuevos: mismas claves del parte, mismo filtro de canal y mismos destinatarios.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { termFindingPath, termFindingUrl, TERM_FINDING_KINDS } from '@/lib/ads/terms';
import { dayZeroSteps, OUTSIDE_PARTE_KINDS, PARTE_KINDS, type DayZeroFacts } from '@/lib/ads/dia-cero-rules';
import { KIND_INFO } from '@/lib/ads/finding-rules';
import { terminosHref } from '@/lib/ads/vistas';

const ACC = '0b9e8c1a-4f2d-4c3b-9a1e-2d3c4b5a6f70';
const read = (p: string) => readFileSync(p, 'utf8');

describe('avisos de términos: llevan a Términos de su cuenta', () => {
  it('gasto en búsquedas y lote → /dashboard/ads/cuentas/<cuenta>/terminos (vista Lote)', () => {
    for (const kind of ['termino_come_gasto', 'lote_terminos']) {
      expect(termFindingPath({ kind, accountId: ACC })).toBe(`/dashboard/ads/cuentas/${ACC}/terminos`);
      expect(termFindingPath({ kind, accountId: ACC })).toBe(terminosHref(ACC, 'lote'));
    }
    expect([...TERM_FINDING_KINDS].sort()).toEqual(['lote_terminos', 'termino_come_gasto']);
  });

  it('otros tipos, sin cuenta o con una cuenta no válida: null (se usa el enlace normal del hallazgo)', () => {
    expect(termFindingPath({ kind: 'ritmo_gasto', accountId: ACC })).toBeNull();
    expect(termFindingPath({ kind: 'termino_come_gasto', accountId: null })).toBeNull();
    expect(termFindingPath({ kind: 'termino_come_gasto' })).toBeNull();
    expect(termFindingPath({ kind: 'lote_terminos', accountId: '../ajustes' })).toBeNull();
    expect(termFindingPath({ kind: 'lote_terminos', accountId: `${ACC}/../../x` })).toBeNull();
  });

  it('URL absoluta solo con BASE_URL http(s); quita la barra final', () => {
    const f = { kind: 'termino_come_gasto', accountId: ACC };
    expect(termFindingUrl('https://herramienta.kijutech.test/', f)).toBe(`https://herramienta.kijutech.test/dashboard/ads/cuentas/${ACC}/terminos`);
    expect(termFindingUrl('', f)).toBeNull();
    expect(termFindingUrl(null, f)).toBeNull();
    expect(termFindingUrl('javascript:alert(1)', f)).toBeNull();
    expect(termFindingUrl('https://herramienta.kijutech.test', { kind: 'cambio_ajeno', accountId: ACC })).toBeNull();
  });

  it('alerts.ts usa la ruta de Términos en el aviso suelto, el agrupado y cada línea del parte', () => {
    const src = read('lib/ads/alerts.ts');
    expect(src).toMatch(/import \{ termFindingPath, termFindingUrl \} from '@\/lib\/ads\/terms'/);
    // Aviso suelto: los de términos no caen en findingUrl ni en «Hoy».
    expect(src).toMatch(/isTerm \? termFindingUrl\(baseUrl\(\), f\) : findingUrl\(baseUrl\(\), f\.id\)/);
    expect(src).toMatch(/→ Términos\./);
    // Agrupado y parte: el sufijo con el enlace en cada línea; si todo es de términos, sin el «Hoy» genérico.
    expect((src.match(/termLinkSuffix\(/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(src).toMatch(/items\.length && !allTerms \? `\\nResponde en Google Ads → Hoy/);
  });

  it('la evidencia del lote usa la misma ruta', () => {
    expect(read('lib/ads/terms.ts')).toMatch(/href: termFindingPath\(\{ kind: 'lote_terminos', accountId: acc\.id \}\)/);
  });
});

describe('sin envíos nuevos: canal, claves y destinatarios del parte intactos', () => {
  it('el lote se guarda con canal «lote» y el parte solo recoge «parte»', () => {
    expect(read('lib/ads/terms.ts')).toMatch(/kind: 'lote_terminos', causeKey, episodeStartedAt: now, channel: 'lote'/);
    expect(read('lib/ads/term-rules.ts')).toMatch(/kind: 'termino_come_gasto',[\s\S]{0,200}channel: 'parte'/);
    const alerts = read('lib/ads/alerts.ts');
    expect(alerts).toMatch(/f\.status === 'abierto' && f\.channel === 'parte' && !f\.simulated/);
    expect(alerts).toContain('ads:parte:${target}:${local.date}:telegram');
    expect(alerts).toContain('ads:parte:${target}:${local.date}:email');
    // El reparto sigue saliendo de ctx.resolve: no se añade ningún destinatario.
    expect(alerts).toMatch(/const res = ownerIfNobody\(await ctx\.resolve\(\{ kind: f\.kind, clientId: f\.clientId \}\)\);/);
  });
});

function facts(over: Partial<DayZeroFacts> = {}): DayZeroFacts {
  return {
    simulated: false,
    authMode: 'service_account',
    hasCredentials: true,
    hasDeveloperToken: false,
    baseUrlHost: 'herramienta.kijutech.test',
    lastTest: null,
    accounts: { total: 2, tracked: 2, missingCurrencyOrTz: 0 },
    tracked: [],
    agencyDomains: 1,
    agencyEmails: 0,
    switches: { alertsEnabled: false, writesEnabled: false, negativesEnabled: false, pauseEnabled: false, diagnosisEnabled: false, autoTasks: 0, opsBudget: 2500 },
    people: [],
    compat: null,
    firstPass: { withStructure: 0, withMetrics: 0 },
    usage: { todayOps: 0, todayRegimeOps: 0, todayTop: [], yesterdayOps: null, yesterdayRegimeOps: null },
    historyPending: 0,
    coverage: [],
    calibration: null,
    marks: {},
    purge: { enabled: false, at: null, by: null },
    deepLinkVerified: false,
    routing: null,
    shadow: [],
    ...over
  };
}
const row = (kind: string, decided: number, useful: number) => ({ kind, label: kind, n: decided, decided, useful, noise: decided - useful, sinRespuesta: 0 });
const parteStep = (f: DayZeroFacts) => dayZeroSteps(f).find((s) => s.id === 'encender_parte_eury')!;

describe('día 0 · la promesa del parte coincide con su canal', () => {
  it('el parte no promete el lote; mide el término que se come el gasto', () => {
    expect(PARTE_KINDS as readonly string[]).not.toContain('lote_terminos');
    expect(PARTE_KINDS as readonly string[]).toContain('termino_come_gasto');
    for (const k of [...PARTE_KINDS, ...OUTSIDE_PARTE_KINDS]) expect(Object.hasOwn(KIND_INFO, k), k).toBe(true);
    const s = parteStep(facts());
    expect(s.title).not.toMatch(/lote/i);
    expect(s.title).toMatch(/término que se come el gasto/);
    expect(s.detail.join(' ')).toMatch(/Lote de términos de la cuenta: no va en el parte; se revisa en Términos/);
  });

  it('las respuestas al lote no cuentan para encender el parte', () => {
    // Solo lote, aunque todo sea ruido: no hay respuestas del parte que juzgar.
    expect(parteStep(facts({ shadow: [row('lote_terminos', 20, 0)] })).status).toBe('pendiente');
    // El término que se come el gasto sí cuenta.
    expect(parteStep(facts({ shadow: [row('termino_come_gasto', 10, 8)] })).status).toBe('ok');
    expect(parteStep(facts({ shadow: [row('termino_come_gasto', 10, 3)] })).status).toBe('revisar');
  });

  it('la sombra del lote dice dónde se revisa', () => {
    const s = dayZeroSteps(facts()).find((x) => x.id === 'sombra_terminos')!;
    expect(s.detail.join(' ')).toMatch(/Términos de cada cuenta/);
  });
});
