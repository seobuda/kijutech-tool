// Google Ads · lote final antes de conectar la primera cuenta real (29 nov 2026; veredicto final de Fable §5 a1-a4 y b7, y
// la revisión de código de la tanda 6):
//  - puro: los pasos del cupo del día 0 sin histórico ni sonda (a1); el paso 1 que vale con token o con nivel del proyecto
//    y la prueba de conexión con su modo (a4); las fases nuevas (días 3 a 7, sombra y «cuándo se enciende cada cosa», b7);
//    las purgas apagadas por defecto; las negativas de la auditoría (a2: exacta frente a frase o amplia no bloquea; a3:
//    lista enlazada vacía = «sin comprobar»); lo «pegado a mano» se distingue; y las marcas de la lista de leads que se quitan;
//  - con la base de datos (cuenta de prueba propia que se borra al terminar): «Quitar la marca» de lo pegado a mano (reabre
//    el lote), lo «a mano» fuera de lo medible, el interruptor de las purgas y quitar una marca de la lista de leads.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsLeadClients, adsLeadLinks, adsLeadLists, adsLeadSettings, adsLeadUploads, adsSettings, adsTermBatches, adsTermProposals, clientLeads, clients, tenants } from '@/lib/db/schema';
import { dayZeroSteps, dayZeroSummary, EXPLORER_OPS, MANUAL_STEP_IDS, purgeEnabledOf, type DayZeroFacts } from '@/lib/ads/dia-cero-rules';
import { ctlNegativeConflicts, negativeConflicts, type AuditInput, type DataSlot } from '@/lib/ads/audit-rules';
import { DEFAULT_THRESHOLDS } from '@/lib/ads/finding-rules';
import { isByHand, BY_HAND_PREFIX } from '@/lib/ads/term-labels';
import { pickedMarks } from '@/lib/ads/lead-list-marks';
import type { NegativesData } from '@/lib/ads/audit-queries';

// --- Día 0 (puro) ----------------------------------------------------------------------------------------------------------

function facts(over: Partial<DayZeroFacts> = {}): DayZeroFacts {
  return {
    simulated: false,
    authMode: 'service_account',
    hasCredentials: true,
    hasDeveloperToken: false,
    baseUrlHost: 'herramienta.kijutech.test',
    lastTest: { at: '2026-12-01T09:00:00Z', ok: true, message: 'la MCC responde y ve 25 cuenta(s).', mode: 'service_account' },
    accounts: { total: 25, tracked: 2, missingCurrencyOrTz: 0 },
    tracked: [
      { name: 'Clínica', hasClient: true, hasGestor: true, hasCpl: true, region: 'madrid', regionFromFicha: true },
      { name: 'Fontanería', hasClient: true, hasGestor: true, hasCpl: true, region: 'cataluna', regionFromFicha: true }
    ],
    agencyDomains: 1,
    agencyEmails: 0,
    switches: { alertsEnabled: false, writesEnabled: false, negativesEnabled: false, pauseEnabled: false, diagnosisEnabled: false, autoTasks: 0, opsBudget: 2500 },
    people: [{ name: 'Eury', missing: [] }],
    compat: { at: '2026-12-01T09:10:00Z', mode: 'service_account', complete: true, critical: 20, criticalFailed: [], failed: [], passedNoRows: 0, datesVariant: 'date', inProgress: false },
    firstPass: { withStructure: 2, withMetrics: 2 },
    usage: { todayOps: 100, todayRegimeOps: 100, todayTop: [], yesterdayOps: 150, yesterdayRegimeOps: 150 },
    historyPending: 0,
    coverage: [{ name: 'Clínica', incomplete: 0, days: 14 }],
    calibration: { at: '2026-12-03T05:00:00Z', mode: 'real', accounts: 2, withinTarget: 2 },
    marks: {},
    purge: { enabled: false, at: null, by: null },
    deepLinkVerified: false,
    routing: { routedKinds: [], taskModes: {} },
    shadow: [],
    ...over
  };
}
const step = (s: ReturnType<typeof dayZeroSteps>, id: string) => s.find((x) => x.id === id)!;
const row = (kind: string, decided: number, useful: number, noise = 0, n = decided) => ({ kind, label: kind, n, decided, useful, noise, sinRespuesta: n - decided });

describe('a1 · los pasos del cupo cuentan el régimen, no el histórico ni la sonda', () => {
  it('primera pasada: con el histórico bajando ya no sale «Comprobado» por defecto; cuenta solo vigilancia y diaria', () => {
    // 2 cuentas, 400 operaciones hoy de las que 300 son histórico y sonda: 50 por cuenta en régimen → bien.
    const ok = dayZeroSteps(facts({ historyPending: 2, usage: { todayOps: 400, todayRegimeOps: 100, todayTop: [], yesterdayOps: null, yesterdayRegimeOps: null } }));
    expect(step(ok, 'cupo_primera').status).toBe('ok');
    expect(step(ok, 'cupo_primera').detail.join(' ')).toMatch(/más 300 de histórico y sonda/);
    // 160 por cuenta en régimen: «Revisar» aunque haya histórico pendiente (antes salía «Comprobado»).
    const bad = dayZeroSteps(facts({ historyPending: 2, usage: { todayOps: 600, todayRegimeOps: 320, todayTop: [], yesterdayOps: null, yesterdayRegimeOps: null } }));
    expect(step(bad, 'cupo_primera').status).toBe('revisar');
    // Solo histórico: aún no hay régimen que medir.
    expect(step(dayZeroSteps(facts({ usage: { todayOps: 300, todayRegimeOps: 0, todayTop: [], yesterdayOps: null, yesterdayRegimeOps: null } })), 'cupo_primera').status).toBe('pendiente');
  });

  it('24 h: la proyección a 25 cuentas sale del régimen (no suma el histórico ni la sonda) y lo demás se dice aparte', () => {
    const s = dayZeroSteps(facts({ usage: { todayOps: 0, todayRegimeOps: 0, todayTop: [], yesterdayOps: 520, yesterdayRegimeOps: 160 } }));
    const c = step(s, 'coste_24h');
    expect(c.status).toBe('ok');
    expect(c.detail[0]).toMatch(/unas 80 por cuenta seguida; proyección a 25 cuentas: 2\.000/);
    expect(c.detail[1]).toMatch(/Más 360 de histórico y sonda/);
  });
});

describe('a4 · el paso 1 (nivel de acceso) y la prueba de conexión con su modo', () => {
  it('el paso 1 dice qué comprobar en los dos casos (proyecto de Google Cloud o token) sin afirmar cuál vale', () => {
    const b = step(dayZeroSteps(facts()), 'basic');
    expect(b.title).toMatch(/proyecto de Google Cloud o del token/);
    const d = b.detail.join(' ');
    expect(d).toMatch(/Sin verificar cuál de las dos vale/);
    expect(d).toMatch(/consola de Google Cloud/);
    expect(d).toMatch(/Centro de API/);
    expect(d).toMatch(/no se puede leer desde aquí/);
    expect(step(dayZeroSteps(facts()), 'probar').accept).toMatch(/nivel de acceso/);
  });

  it('una prueba del simulado (o sin modo) no vale tras pegar la clave real', () => {
    expect(step(dayZeroSteps(facts()), 'probar').status).toBe('ok');
    const sim = step(dayZeroSteps(facts({ lastTest: { ...facts().lastTest!, mode: 'sim' } })), 'probar');
    expect(sim.status).toBe('pendiente');
    expect(sim.detail.join(' ')).toMatch(/vuelve a «Probar conexión»/);
    expect(step(dayZeroSteps(facts({ lastTest: { ...facts().lastTest!, mode: null } })), 'probar').status).toBe('pendiente');
  });
});

describe('b7 · la lista llega hasta el final del plan', () => {
  it('fases nuevas con sus pasos; el último de los días 1 a 3 ya no se llama «18»', () => {
    const s = dayZeroSteps(facts());
    const phases = new Set(s.map((x) => x.phase));
    for (const p of ['antes', 'dia0', 'dias1a3', 'dias3a7', 'sombra', 'encendido']) expect(phases.has(p as never), p).toBe(true);
    expect(s.filter((x) => x.n === '18').map((x) => x.id)).toEqual(['ampliar_5']);
    expect(step(s, 'google_cuota').n).toBe('17b');
    for (const id of ['festivos', 'hora_conexion', 'enlace_google', 'ampliar_5', 'ampliar_resto', 'carga_25', 'auditoria_manual', 'sombra_marcas', 'sombra_terminos', 'sombra_ia', 'aviso_prueba_eury', 'encender_tecnico', 'encender_hechos_dueno', 'encender_hechos_gestor', 'encender_parte_eury', 'encender_tareas_aprobacion', 'encender_ceros', 'encender_parada', 'encender_diagnostico', 'encender_tareas_auto', 'encender_negativas', 'encender_pausa'])
      expect(s.some((x) => x.id === id), id).toBe(true);
    // Ningún id repetido.
    expect(new Set(s.map((x) => x.id)).size).toBe(s.length);
  });

  it('ampliar a 5: proyección por debajo del 70 % del cupo Explorer; si no, «Revisar» con qué hacer', () => {
    const cap = Math.round(EXPLORER_OPS * 0.7);
    // 7 cuentas, 70 por cuenta → 1.750 a 25: bien.
    expect(step(dayZeroSteps(facts({ accounts: { total: 25, tracked: 7, missingCurrencyOrTz: 0 }, usage: { todayOps: 0, todayRegimeOps: 0, todayTop: [], yesterdayOps: 900, yesterdayRegimeOps: 490 } })), 'ampliar_5').status).toBe('ok');
    // 7 cuentas, 100 por cuenta → 2.500 a 25: por encima del límite.
    const hi = step(dayZeroSteps(facts({ accounts: { total: 25, tracked: 7, missingCurrencyOrTz: 0 }, usage: { todayOps: 0, todayRegimeOps: 0, todayTop: [], yesterdayOps: 700, yesterdayRegimeOps: 700 } })), 'ampliar_5');
    expect(hi.status).toBe('revisar');
    expect(hi.detail[0]).toMatch(/3 pasadas o espera al nivel Basic/);
    expect(hi.detail.join(' ')).toContain(`Límite para seguir: ${cap === 2016 ? '2.016' : cap}`);
    // Con 2 cuentas aún no se ha ampliado.
    expect(step(dayZeroSteps(facts({ usage: { todayOps: 0, todayRegimeOps: 0, todayTop: [], yesterdayOps: 120, yesterdayRegimeOps: 120 } })), 'ampliar_5').status).toBe('pendiente');
  });

  it('D4: ampliado y avisos encendidos tras la repetición real no salen en rojo en «antes»', () => {
    const on = facts({ accounts: { total: 25, tracked: 7, missingCurrencyOrTz: 0 }, switches: { ...facts().switches, alertsEnabled: true } });
    expect(step(dayZeroSteps(on), 'dos_cuentas').status).toBe('ok');
    expect(step(dayZeroSteps(on), 'interruptores').status).toBe('ok');
    // Sin repetición real todavía, siguen en «Revisar».
    const early = { ...on, calibration: null };
    expect(step(dayZeroSteps(early), 'dos_cuentas').status).toBe('revisar');
    expect(step(dayZeroSteps(early), 'interruptores').status).toBe('revisar');
  });

  it('sombra: marcas de Hoy por tipo; más de la mitad sin respuesta = pendiente', () => {
    expect(step(dayZeroSteps(facts({ shadow: [row('ritmo_gasto', 6, 4, 2, 8)] })), 'sombra_marcas').status).toBe('ok');
    expect(step(dayZeroSteps(facts({ shadow: [row('ritmo_gasto', 1, 1, 0, 8)] })), 'sombra_marcas').status).toBe('pendiente');
    expect(step(dayZeroSteps(facts({ shadow: null })), 'sombra_marcas').status).toBe('pendiente');
  });

  it('día 5 · hechos al dueño: cero falsos y al menos una respuesta; encendido sin cumplirla = «Revisar»', () => {
    const id = 'encender_hechos_dueno';
    expect(step(dayZeroSteps(facts({ shadow: [row('landing_caida', 3, 3)] })), id).status).toBe('ok');
    expect(step(dayZeroSteps(facts({ shadow: [row('landing_caida', 3, 2, 1)] })), id).status).toBe('revisar');
    expect(step(dayZeroSteps(facts()), id).status).toBe('pendiente');
    expect(step(dayZeroSteps(facts({ switches: { ...facts().switches, alertsEnabled: true } })), id).status).toBe('revisar');
    expect(step(dayZeroSteps(facts()), id).detail.join(' ')).toMatch(/deja en «Nada»/);
  });

  it('día 17 · parte a Eury: 60 % útiles; un tipo por debajo del 40 % no entra', () => {
    const id = 'encender_parte_eury';
    const ok = step(dayZeroSteps(facts({ shadow: [row('ritmo_gasto', 10, 8), row('cambio_ajeno', 5, 1)] })), id);
    expect(ok.status).toBe('ok'); // 9 de 15 = 60 %
    expect(ok.detail.join(' ')).toMatch(/No entran .*cambio_ajeno/);
    expect(step(dayZeroSteps(facts({ shadow: [row('ritmo_gasto', 10, 5)] })), id).status).toBe('revisar');
    expect(step(dayZeroSteps(facts({ shadow: [row('ritmo_gasto', 3, 3)] })), id).status).toBe('pendiente');
  });

  it('día 17 · tareas con aprobación: reparto de los tres hechos y gestor en todas', () => {
    const id = 'encender_tareas_aprobacion';
    const all = { routedKinds: ['cuenta_no_sirve', 'rechazo_con_gasto', 'landing_caida'], taskModes: {} };
    expect(step(dayZeroSteps(facts({ routing: all })), id).status).toBe('ok');
    expect(step(dayZeroSteps(facts()), id).status).toBe('pendiente');
    expect(step(dayZeroSteps(facts({ routing: { routedKinds: [], taskModes: { landing_caida: 'aprobacion' } } })), id).status).toBe('revisar');
  });

  it('filas manuales de encendido: «Revisar» si se encienden sin marcar la condición; una marca las deja en «hecho»', () => {
    const on = facts({ switches: { ...facts().switches, pauseEnabled: true, negativesEnabled: true } });
    expect(step(dayZeroSteps(on), 'encender_pausa').status).toBe('revisar');
    expect(step(dayZeroSteps(on), 'encender_negativas').status).toBe('revisar');
    expect(step(dayZeroSteps({ ...on, marks: { encender_pausa: { at: 'x', by: 'Enric' } } }), 'encender_pausa').status).toBe('hecho');
    expect(MANUAL_STEP_IDS).toContain('encender_pausa');
    // Lo que bloquea sigue siendo solo del día 0.
    expect(dayZeroSummary(dayZeroSteps(on)).blocking).toBeNull();
  });
});

describe('purgas apagadas por defecto (línea roja hasta el OK de Enric)', () => {
  it('solo `purgeEnabled === true` las enciende; el paso lo dice y register.ts las deja detrás del interruptor', () => {
    expect(purgeEnabledOf(null)).toBe(false);
    expect(purgeEnabledOf({})).toBe(false);
    expect(purgeEnabledOf({ purgeEnabled: 'true' })).toBe(false);
    expect(purgeEnabledOf({ purgeEnabled: true })).toBe(true);
    const p = step(dayZeroSteps(facts()), 'purgas');
    expect(p.status).toBe('pendiente');
    expect(p.detail[0]).toMatch(/Apagadas: pendiente del OK de Enric/);
    expect(step(dayZeroSteps(facts({ purge: { enabled: true, at: '2026-12-01T10:00:00Z', by: 'Enric' } })), 'purgas').status).toBe('ok');
    const reg = readFileSync('lib/ads/register.ts', 'utf8');
    for (const fn of ['purgePolicyDays', 'purgeDeliveries']) expect(reg).toMatch(new RegExp(`\\(await adsPurgeOn\\(tenantId\\)\\) \\? ${fn}\\(`));
    const map = readFileSync('lib/ads/process-map.ts', 'utf8');
    expect(map).toMatch(/purga apagada: pendiente del OK de Enric/);
  });
});

// --- Auditoría: negativas (puro) -------------------------------------------------------------------------------------------

const NOW = new Date('2026-11-25T10:00:00Z');
function input(over: Partial<AuditInput> = {}): AuditInput {
  return {
    accountId: 'acc',
    name: 'Cuenta',
    currency: 'EUR',
    today: '2026-11-25',
    now: NOW,
    autoTagging: true,
    campaigns: [{ nativeId: '1', name: 'Búsqueda · Dentista', status: 'ENABLED', channelType: 'SEARCH' }],
    daily: [],
    covered: new Set(),
    actions: [],
    conversions: [],
    landing: [],
    changes: [],
    data: {},
    ficha: null,
    t: { ...DEFAULT_THRESHOLDS },
    ...over
  };
}
const slot = <T,>(rows: T): DataSlot<never> => ({ ok: true, error: null, syncedAt: NOW, from: null, to: null, rows: rows as never });
const neg = (text: string, match: 'EXACT' | 'PHRASE' | 'BROAD', level: 'campana' | 'lista' = 'campana', listId: string | null = null) => ({ level, campaignNativeId: level === 'campana' ? '1' : null, listId, listName: listId ? 'Generales' : null, text, match });

describe('a2 · negativa exacta frente a palabra clave de frase o amplia: no es «mal»', () => {
  it('exacta igual a una frase o amplia no bloquea; frente a una exacta o un término que convirtió, sí', () => {
    const data: NegativesData = {
      negatives: [neg('dentista madrid', 'EXACT'), neg('urgencias', 'EXACT')],
      links: [],
      keywords: [
        { campaignNativeId: '1', text: 'dentista madrid', match: 'PHRASE' },
        { campaignNativeId: '1', text: 'urgencias', match: 'EXACT' }
      ]
    };
    const c = negativeConflicts(data, [{ campaignNativeId: '1', termNorm: 'dentista madrid', conversions: 2 }]);
    expect(c.map((x) => [x.what, x.text])).toEqual([
      ['termino', 'dentista madrid'],
      ['palabra_clave', 'urgencias']
    ]);
    // Sin el término que convirtió y sin la exacta igual a una exacta: «bien».
    const ok = ctlNegativeConflicts(input({ data: { negativas: slot({ ...data, keywords: [data.keywords[0]] }) }, convertingTerms: [] }));
    expect(ok.status).toBe('bien');
    expect(ok.lines.join(' ')).toMatch(/negativa exacta igual a una palabra clave de frase o amplia no cuenta/);
  });
  it('una negativa de frase sigue bloqueando a una palabra clave amplia', () => {
    const data: NegativesData = { negatives: [neg('gratis', 'PHRASE')], links: [], keywords: [{ campaignNativeId: '1', text: 'dentista gratis', match: 'BROAD' }] };
    expect(negativeConflicts(data, null)).toHaveLength(1);
  });
});

describe('a3 · lista enlazada que llega vacía: «sin comprobar», no «bien»', () => {
  it('sin conflictos y con una lista vacía, el control no se da por bueno y dice cuál', () => {
    const data: NegativesData = { negatives: [], links: [{ campaignNativeId: '1', listId: 'L', listName: 'MCC generales' }], keywords: [{ campaignNativeId: '1', text: 'x', match: 'PHRASE' }], emptyLists: ['MCC generales'] };
    const r = ctlNegativeConflicts(input({ data: { negativas: slot(data) }, convertingTerms: [] }));
    expect(r.status).toBe('no_comprobado');
    expect(r.reason).toMatch(/1 lista enlazada llegó sin negativas \(pueden ser de la MCC\): míralas a mano/);
    expect(r.lines.join(' ')).toMatch(/«MCC generales»/);
    // Lo guardado antes del lote final (sin `emptyLists`) sigue dando «bien».
    const { emptyLists: _e, ...old } = data;
    expect(ctlNegativeConflicts(input({ data: { negativas: slot(old) }, convertingTerms: [] })).status).toBe('bien');
  });
  it('con un conflicto real, sigue siendo «mal» (y la lista vacía se anota)', () => {
    const data: NegativesData = { negatives: [neg('gratis', 'PHRASE')], links: [{ campaignNativeId: '1', listId: 'L', listName: 'MCC' }], keywords: [{ campaignNativeId: '1', text: 'dentista gratis', match: 'BROAD' }], emptyLists: ['MCC'] };
    const r = ctlNegativeConflicts(input({ data: { negativas: slot(data) }, convertingTerms: [] }));
    expect(r.status).toBe('mal');
    expect(r.lines.join(' ')).toMatch(/llegó sin negativas/);
  });
});

// --- «A mano» y marcas de la lista (puro) ----------------------------------------------------------------------------------

describe('revisor · «pegadas a mano» y marcas de la lista', () => {
  it('isByHand solo con el prefijo a_mano:', () => {
    expect(BY_HAND_PREFIX).toBe('a_mano:');
    expect(isByHand('a_mano:12')).toBe(true);
    expect(isByHand('customers/1/changeEvents/2')).toBe(false);
    expect(isByHand('herramienta:abc')).toBe(false);
    expect(isByHand(null)).toBe(false);
  });
  it('«Sin marcar» en un contacto marcado desde una lista manda «nuevo»; uno marcado a mano en el lead, no', () => {
    const items = [
      { n: 1, saved: { stage: 'valido' as const, invalidReason: null, fromList: true } },
      { n: 2, saved: { stage: 'venta' as const, invalidReason: null, fromList: false } },
      { n: 3, saved: null }
    ];
    const marks = { 1: { stage: '' as const, reason: '' as const }, 2: { stage: '' as const, reason: '' as const }, 3: { stage: 'valido' as const, reason: '' as const } };
    expect(pickedMarks(marks, items)).toEqual([
      { n: 3, stage: 'valido', invalidReason: null },
      { n: 1, stage: 'nuevo', invalidReason: null }
    ]);
    expect(pickedMarks(marks)).toHaveLength(1);
  });
  it('previa-actions comprueba el tipo con Object.hasOwn (no `in`, que acepta lo heredado)', () => {
    const src = readFileSync('lib/ads/previa-actions.ts', 'utf8');
    expect(src).toMatch(/Object\.hasOwn\(KIND_INFO, k\)/);
    expect(src).not.toMatch(/\(k in KIND_INFO\)/);
  });
});

// --- Con la base de datos ---------------------------------------------------------------------------------------------------

describe('lote final con la base de datos (modo simulado)', () => {
  const SLUG = 'prueba-ads-final-cuenta';
  let tid = '';
  let userId = 0;
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads lote final', slug: SLUG }).returning();
    tid = t.id;
    const [u] = [...(await db.execute<{ id: number }>(sql`SELECT id FROM users ORDER BY id LIMIT 1`))];
    userId = Number(u?.id ?? 0);
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync } = await import('@/lib/ads/sync');
    await saveCredentials(tid, 'SIM', 'prueba');
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 4, agencyEmailDomains: ['kijutech.com'] }, 'prueba');
    expect((await runFullSync(tid)).errors).toEqual([]);
  }, 300_000);
  afterAll(cleanup);
  const accountId = async (customerId: string) => (await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tid), eq(adsAccounts.customerId, customerId))))[0].id;

  it('pegadas a mano: «sin verificar», fuera de lo medible, y «Quitar la marca» las devuelve a «por pegar» y reabre el lote', async () => {
    const { syncTerms, decideProposals, markPastedByHand, unmarkPastedByHand } = await import('@/lib/ads/terms');
    const { termBatchView } = await import('@/lib/ads/term-views');
    const { applicableFromOtherSteps } = await import('@/lib/ads/plan-store');
    const acc = await accountId('9990000002');
    await syncTerms(tid, acc, { forceBatch: true });
    const [batch] = await db.select().from(adsTermBatches).where(and(eq(adsTermBatches.tenantId, tid), eq(adsTermBatches.accountId, acc), eq(adsTermBatches.status, 'abierto')));
    const all = await db.select().from(adsTermProposals).where(eq(adsTermProposals.batchId, batch.id));
    const pending = all.filter((p) => !p.appliedAt && p.kind === 'negativa' && p.decision === 'pendiente');
    expect(pending.length).toBeGreaterThan(0);
    // Todo lo pendiente aprobado (también lo que no es negativa pendiente se decide para que el lote pueda cerrarse).
    const others = all.filter((p) => !p.appliedAt && p.decision === 'pendiente' && p.kind !== 'negativa').map((p) => p.id);
    if (others.length) await decideProposals(tid, { id: userId }, others, 'excluida', null);
    await decideProposals(tid, { id: userId }, pending.map((p) => p.id), 'aprobada', null);
    const m = await markPastedByHand(tid, { id: userId, label: 'Prueba' }, batch.id);
    expect(m.message).toMatch(/sin verificar/);
    const view = (await termBatchView(tid, acc))!;
    const byHand = view.groups.flatMap((g) => g.proposals).filter((p) => p.byHand);
    expect(byHand.map((p) => p.id).sort()).toEqual([...m.ids].sort());
    // Las R2 marcadas a mano salen de applicableFromOtherSteps con su evento, para que plan.ts las excluya.
    const other = await applicableFromOtherSteps(tid);
    for (const t of other.terms.filter((x) => m.ids.includes(x.id))) expect(isByHand(t.appliedEvent)).toBe(true);
    const [closed] = await db.select().from(adsTermBatches).where(eq(adsTermBatches.id, batch.id));
    expect(closed.status).toBe('cerrado');
    // Quitar la marca: vuelven a «aprobada · por pegar» y el lote se reabre.
    const u = await unmarkPastedByHand(tid, batch.id);
    expect(u.ids.sort()).toEqual([...m.ids].sort());
    const after = await db.select().from(adsTermProposals).where(eq(adsTermProposals.batchId, batch.id));
    for (const p of after.filter((x) => m.ids.includes(x.id))) {
      expect(p.appliedAt).toBeNull();
      expect(p.appliedEvent).toBeNull();
      expect(p.decision).toBe('aprobada');
    }
    expect((await db.select().from(adsTermBatches).where(eq(adsTermBatches.id, batch.id)))[0].status).toBe('abierto');
    await expect(unmarkPastedByHand(tid, batch.id)).rejects.toThrow(/No hay nada marcado a mano/);
    // Un lote que ya no es el vigente no se puede desmarcar.
    await markPastedByHand(tid, { id: userId, label: 'Prueba' }, batch.id);
    await db.update(adsTermBatches).set({ status: 'sustituido' }).where(eq(adsTermBatches.id, batch.id));
    await expect(unmarkPastedByHand(tid, batch.id)).rejects.toThrow(/sustituido/);
  }, 300_000);

  it('a3 en simulado: Abogados enlaza una lista que llega vacía; el control sigue en «mal» y la anota', async () => {
    const { runAudit } = await import('@/lib/ads/audit');
    const { adsAuditItems } = await import('@/lib/db/schema');
    const abog = await accountId('9990000003');
    expect('mode' in (await runAudit(tid, abog))).toBe(true);
    const [it0] = await db.select().from(adsAuditItems).where(and(eq(adsAuditItems.tenantId, tid), eq(adsAuditItems.accountId, abog), eq(adsAuditItems.control, 'negativas_bloquean')));
    expect(it0?.status).toBe('mal');
    expect(JSON.stringify(it0?.evidence)).toMatch(/Negativas de la MCC/);
  }, 300_000);

  it('purgas: apagadas por defecto; el interruptor guarda quién y cuándo sin pisar el resto del estado', async () => {
    const { adsPurgeOn, setPurgeEnabled, dayZeroView } = await import('@/lib/ads/dia-cero');
    expect(await adsPurgeOn(tid)).toBe(false);
    await setPurgeEnabled(tid, true, 'Enric');
    expect(await adsPurgeOn(tid)).toBe(true);
    const [s] = await db.select().from(adsSettings).where(eq(adsSettings.tenantId, tid));
    const st = s.state as { purgeChanged?: { by?: string }; lastTest?: unknown };
    expect(st.purgeChanged?.by).toBe('Enric');
    const v = await dayZeroView(tid);
    expect(v.steps.find((x) => x.id === 'purgas')?.status).toBe('ok');
    await setPurgeEnabled(tid, false, 'Enric');
    expect(await adsPurgeOn(tid)).toBe(false);
    // El día 0 lee el cupo por clases y la prueba de conexión guarda el modo.
    const { testConnection } = await import('@/lib/ads/access');
    await testConnection(tid);
    const v2 = await dayZeroView(tid);
    expect(v2.steps.find((x) => x.id === 'probar')?.status).toBe('simulado');
    expect(v2.steps.find((x) => x.id === 'cupo_primera')?.detail.join(' ')).toMatch(/operaciones en total/);
  }, 300_000);

  it('lista de leads: «Sin marcar» quita la marca de la lista; no si ya se subió a Google ni si se marcó a mano en el lead', async () => {
    const { confirmListMarks, createListFor, markListSentElsewhere } = await import('@/lib/ads/lead-store');
    const [c] = await db.insert(clients).values({ tenantId: tid, name: 'Cliente leads lote final' }).returning();
    await db.insert(adsLeadSettings).values({ tenantId: tid, legalDone: true }).onConflictDoNothing();
    await db.insert(adsLeadClients).values({ tenantId: tid, clientId: c.id, authorized: true, sensitive: false, weeklyList: true });
    for (let i = 0; i < 3; i++) await db.insert(clientLeads).values({ tenantId: tid, clientId: c.id, provider: 'gohighlevel', externalId: `fin-${i}`, submittedAt: new Date(`2026-11-1${7 + i}T10:00:00Z`), channel: 'pago', hasGclid: false });
    expect(await createListFor(tid, c.id, '2026-11-16')).toBe(true);
    const [list] = await db.select().from(adsLeadLists).where(eq(adsLeadLists.clientId, c.id));
    await markListSentElsewhere(tid, list.id, 'prueba');
    await confirmListMarks(tid, list.id, [{ n: 1, stage: 'valido' }, { n: 2, stage: 'venta' }, { n: 3, stage: 'cualificado' }], 'prueba', { close: false });
    const linkOf = async (n: number) => (await db.select().from(adsLeadLinks).where(eq(adsLeadLinks.leadId, list.items.find((i) => i.n === n)!.leadId)))[0];
    // El 2 ya tiene una subida; el 3 se marcó a mano en el lead después.
    await db.insert(adsLeadUploads).values({ tenantId: tid, clientId: c.id, linkId: (await linkOf(2)).id, kind: 'venta', transactionId: 'fin-2', status: 'simulada' });
    await db.update(adsLeadLinks).set({ stageSource: 'manual' }).where(eq(adsLeadLinks.id, (await linkOf(3)).id));
    const r = await confirmListMarks(tid, list.id, [{ n: 1, stage: 'nuevo' }, { n: 2, stage: 'nuevo' }, { n: 3, stage: 'nuevo' }], 'prueba', { close: false });
    expect(r).toEqual({ marked: 0, closed: false, reverted: 1, kept: 1 });
    expect((await linkOf(1)).stage).toBe('nuevo');
    expect((await linkOf(2)).stage).toBe('venta');
    expect((await linkOf(3)).stage).toBe('cualificado');
  });
});
