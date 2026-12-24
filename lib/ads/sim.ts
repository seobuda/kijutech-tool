// Módulo Google Ads · modo simulado (credencial «SIM»). NUNCA sale a internet.
//
// Genera, de forma determinista (misma cuenta y mismo día → mismos números), una MCC con 6 cuentas de negocios locales
// inventados, sus campañas de búsqueda y Performance Max, el histórico diario con estacionalidad semanal, conversiones por
// acción (también una acción de la MCC), las horas de hoy, estados, políticas, URL de destino e historial de cambios.
// Responde a las consultas de queries.ts por su clave, con filas con la forma de la API (JSON de REST), para que la
// traducción y la descarga se ejerciten igual que con Google. Sirve para desarrollo, pruebas y pantallas mientras no hay
// acceso real. Las cuentas simuladas se marcan `simulated` y nunca se vinculan a clientes ni generan avisos (diseño §3.4).
// Escenarios deterministas del paso 2 (para que Hoy no salga vacía y las pruebas lo comprueben): «PMax · Reformas» parada
// desde ayer, un grupo de «Urgencias» sin anuncios aprobados (rechazo con gasto), el formulario de Fontanería sin contar
// desde hace 8 días (medición rota), un cambio del dueño de Abogados ayer y una recomendación aplicada por Google en la
// clínica hace 2 días (cambios ajenos). Los demás cambios del historial son de la agencia.
import { createHash } from 'node:crypto';
import { addDays, zonedParts } from '@/lib/ads/rules';
import type { AdsQuery, ApiRow } from '@/lib/ads/queries';
import { planSimRows, type SimPlanCtx } from '@/lib/ads/sim-plan';

export const SIM_MCC = '9990000000';
const TZ = 'Europe/Madrid';

type SimCampaign = {
  id: string;
  name: string;
  type: 'SEARCH' | 'PERFORMANCE_MAX';
  daily: number; // gasto diario medio
  cpc: number;
  cr: number; // tasa de conversión
  weekdaysOnly?: boolean; // programación de anuncios de lunes a viernes, 9 a 19
  removedDaysAgo?: number; // campaña eliminada hace N días (sigue en el histórico)
  sharedBudget?: string;
  limited?: boolean;
  /** Paso 2 (escenario «campaña parada»): sin impresiones desde hace N días (ayer y hoy si N = 1), aunque sigue activa. */
  stoppedDaysAgo?: number;
  /** Paso 5 (escenario «lanzamiento que no arranca»): empezó hace N días y no ha tenido ni una impresión. */
  launchDaysAgo?: number;
  noServe?: boolean;
};
type SimAccount = {
  id: string;
  name: string;
  status: string;
  startDaysAgo: number;
  autoTagging: boolean;
  mccAction?: boolean;
  /** Paso 2 (escenario «medición rota»): la acción «Formulario» deja de contar desde hace N días con los clics de siempre. */
  brokenFormDaysAgo?: number;
  /**
   * Mejora D9 (escenario «medición inflada»): desde hace N días la etiqueta del formulario salta en cada recarga de la
   * página de gracias y la acción cuenta «todas»: Google cuenta `factor` veces cada envío; al CRM llegan los de verdad.
   */
  inflatedForm?: { daysAgo: number; factor: number };
  /** Paso 5: parte de las conversiones que son llamadas (0,4 si no se dice). */
  callShare?: number;
  /** Paso 5 (LLA-03): las llamadas dejan de llegar desde hace N días (número de seguimiento caducado); los formularios no. */
  callsStoppedDaysAgo?: number;
  /** Paso 5 (LLA-01): desde hace N días se pierde más de la mitad de las llamadas de los anuncios. */
  missedCallsDaysAgo?: number;
  /** Paso 5 (MED-17, firma b): al CRM no llega ningún lead (de ningún canal) desde hace N días; Google Ads sí los cuenta. */
  crmBrokenDaysAgo?: number;
  /** Paso 5 (EST-12): leads de anuncios de Google con una campaña que no es de esta cuenta (la agencia anterior). */
  foreignUtmCampaign?: string;
  /** Paso 5 (MED-13): envíos diarios de formularios de Google en la primera campaña. */
  leadFormsPerDay?: number;
  /** Paso 5 (EST-10): cierre del cliente que se siembra en modo simulado (días desde hoy) con los anuncios activos. */
  closure?: { fromDays: number; toDays: number; reason: string };
  /** Paso 5 (MED-18): ruta de la página de destino cuyo formulario ha desaparecido (antes estaba). */
  formGonePath?: string;
  /**
   * Mejora N3 (tanda 3): la web se rehízo y ya no carga el contenedor de etiquetas (todas las páginas llevan uno simulado,
   * «GTM-SIM000N»). Va en Fontanería, la de la medición rota, que es justo lo que suele pasar en la realidad.
   */
  tagGone?: boolean;
  campaigns: SimCampaign[];
};

const ACCOUNTS: SimAccount[] = [
  {
    id: '9990000001',
    name: 'SIM · Clínica dental Norte',
    status: 'ENABLED',
    startDaysAgo: 900,
    autoTagging: true,
    callShare: 0.6,
    callsStoppedDaysAgo: 9,
    foreignUtmCampaign: 'promo-blackfriday',
    campaigns: [
      { id: '1100001', name: 'Búsqueda · Implantes', type: 'SEARCH', daily: 45, cpc: 1.9, cr: 0.06, weekdaysOnly: true },
      { id: '1100002', name: 'PMax · Clínica', type: 'PERFORMANCE_MAX', daily: 30, cpc: 0.9, cr: 0.03 },
      { id: '1100003', name: 'Búsqueda · Ortodoncia (antigua)', type: 'SEARCH', daily: 20, cpc: 1.5, cr: 0.04, removedDaysAgo: 200 }
    ]
  },
  {
    id: '9990000002',
    name: 'SIM · Fontanería Rápida',
    status: 'ENABLED',
    startDaysAgo: 500,
    autoTagging: true,
    brokenFormDaysAgo: 8,
    leadFormsPerDay: 0.7,
    tagGone: true,
    campaigns: [
      { id: '2200001', name: 'Búsqueda · Urgencias', type: 'SEARCH', daily: 60, cpc: 2.6, cr: 0.11 },
      { id: '2200002', name: 'Búsqueda · Reformas de baño', type: 'SEARCH', daily: 25, cpc: 1.7, cr: 0.05 }
    ]
  },
  {
    id: '9990000003',
    name: 'SIM · Abogados Laboral',
    status: 'ENABLED',
    startDaysAgo: 700,
    autoTagging: true,
    missedCallsDaysAgo: 14,
    campaigns: [
      { id: '3300001', name: 'Búsqueda · Despidos', type: 'SEARCH', daily: 35, cpc: 3.1, cr: 0.07, sharedBudget: '3309999' },
      { id: '3300002', name: 'Búsqueda · Accidentes', type: 'SEARCH', daily: 20, cpc: 2.8, cr: 0.05, sharedBudget: '3309999', limited: true },
      // Paso 5 (EST-11): campaña nueva de hace 4 días que no ha tenido ni una impresión.
      { id: '3300003', name: 'Búsqueda · Laboral online (nueva)', type: 'SEARCH', daily: 15, cpc: 2.5, cr: 0.05, launchDaysAgo: 4, noServe: true }
    ]
  },
  {
    id: '9990000004',
    name: 'SIM · Reformas Integrales',
    status: 'ENABLED',
    startDaysAgo: 300,
    autoTagging: false,
    crmBrokenDaysAgo: 4,
    // Mejora D9: formulario contado 3 veces desde hace 7 días (toda la ventana de la prueba). Va en Reformas porque es la
    // única cuenta cuyos escenarios no dependen de sus conversiones (PMax parada, CPC del 17 ago, CRM caído); como el
    // CRM caído (hallazgo 5) manda sobre la medición (12), aquí la medición inflada queda como evidencia del 5.
    inflatedForm: { daysAgo: 7, factor: 3 },
    campaigns: [
      { id: '4400001', name: 'Búsqueda · Reformas', type: 'SEARCH', daily: 40, cpc: 1.4, cr: 0.03 },
      { id: '4400002', name: 'PMax · Reformas', type: 'PERFORMANCE_MAX', daily: 25, cpc: 0.7, cr: 0.02, stoppedDaysAgo: 1 }
    ]
  },
  {
    id: '9990000005',
    name: 'SIM · Academia de Inglés',
    status: 'ENABLED',
    startDaysAgo: 420,
    autoTagging: true,
    mccAction: true,
    closure: { fromDays: -1, toDays: 6, reason: 'Vacaciones de Navidad (simulado)' },
    formGonePath: '/5500001',
    campaigns: [{ id: '5500001', name: 'Búsqueda · Cursos', type: 'SEARCH', daily: 15, cpc: 0.8, cr: 0.04 }]
  },
  {
    id: '9990000006',
    name: 'SIM · Cerrajería (cancelada)',
    status: 'CANCELED',
    startDaysAgo: 400,
    autoTagging: true,
    campaigns: [{ id: '6600001', name: 'Búsqueda · Cerrajero 24h', type: 'SEARCH', daily: 20, cpc: 2.2, cr: 0.08, removedDaysAgo: 90 }]
  }
];

export const SIM_ACCOUNT_IDS = ACCOUNTS.map((a) => a.id);

// --- Lote 6C (R10): modo de carga -----------------------------------------------------------------------------------------
// Cuentas de relleno SIN escenario (gasto normal, dos campañas) para medir Hoy, Cartera, la ficha y la evaluación con 25
// cuentas. APAGADO por defecto: solo lo enciende la prueba de carga (tests/ads-carga.test.ts) en su propio proceso; las
// cuentas y escenarios de siempre no cambian. Ids «99920000NN» (no chocan con los de siempre).
let LOAD_ACCOUNTS: SimAccount[] = [];
export function simSetLoadAccounts(n: number): void {
  const k = Math.max(0, Math.min(99, Math.floor(n)));
  LOAD_ACCOUNTS = Array.from({ length: k }, (_, i) => {
    const nn = String(i + 1).padStart(2, '0');
    return {
      id: `99920000${nn}`,
      name: `SIM · Carga ${nn}`,
      status: 'ENABLED',
      startDaysAgo: 500,
      autoTagging: true,
      campaigns: [
        { id: `77${nn}001`, name: `Búsqueda · Servicio ${nn}`, type: 'SEARCH', daily: 25 + (i % 5) * 8, cpc: 1.2 + (i % 4) * 0.4, cr: 0.05 + (i % 3) * 0.01 },
        { id: `77${nn}002`, name: `PMax · Servicio ${nn}`, type: 'PERFORMANCE_MAX', daily: 15 + (i % 3) * 5, cpc: 0.8, cr: 0.03 }
      ]
    } satisfies SimAccount;
  });
}
/** Las cuentas simuladas: las de siempre y, solo en el modo de carga, las de relleno. */
const allAccounts = (): SimAccount[] => (LOAD_ACCOUNTS.length ? [...ACCOUNTS, ...LOAD_ACCOUNTS] : ACCOUNTS);

// --- Azar determinista ------------------------------------------------------------------------------------------------

function seeded(...parts: string[]): () => number {
  let s = createHash('sha256').update(parts.join('|')).digest().readUInt32LE(0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function poisson(lambda: number, rnd: () => number): number {
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rnd();
  } while (p > L && k < 200);
  return k - 1;
}
const micros = (v: number) => String(Math.round(v * 1_000_000));

// --- Métricas de un día -----------------------------------------------------------------------------------------------

/** `realForm`: formularios que de verdad se enviaron (llegan al CRM aunque la etiqueta de Google no los cuente). */
type DayMetrics = { cost: number; impressions: number; clicks: number; form: number; call: number; whatsapp: number; mcc: number; conv: number; realForm?: number };

/** Peso de cada hora del día (más de 9 a 20). */
const HOUR_WEIGHT = Array.from({ length: 24 }, (_, h) => (h < 7 ? 0.15 : h < 9 ? 0.6 : h < 21 ? 1.4 : 0.5));

function weekday(day: string): number {
  return new Date(`${day}T12:00:00Z`).getUTCDay();
}

function hoursFor(c: SimCampaign): number[] {
  return c.weekdaysOnly ? Array.from({ length: 10 }, (_, i) => 9 + i) : Array.from({ length: 24 }, (_, i) => i);
}

/** Sorteo de un día de una campaña (sin los escenarios de medición): gasto, clics, conversiones y formularios reales. */
function dayDraw(acc: SimAccount, c: SimCampaign, day: string, today: string) {
  const wd = weekday(day);
  const rnd = seeded('sim', acc.id, c.id, day);
  const weekFactor = wd === 0 ? 0.55 : wd === 6 ? 0.7 : wd === 1 ? 1.15 : 1;
  // Paso 6: escenarios del diagnóstico (gasto, coste por clic e impresiones de ese día; sin escenario, todo a 1).
  const sc = diagScenario(acc.id, c.id, day, today);
  const cost = Math.round(c.daily * weekFactor * (0.75 + 0.5 * rnd()) * sc.cost * 100) / 100;
  const clicks = Math.max(1, Math.round(cost / (c.cpc * sc.cpc)));
  const impressions = clicks * (12 + Math.floor(rnd() * 25));
  const conv = poisson(clicks * c.cr, rnd);
  const callBase = Math.floor(conv * (acc.callShare ?? 0.4));
  const mcc = acc.mccAction && conv > 0 ? 1 : 0;
  return { rnd, cost, clicks, impressions, callBase, mcc, realForm: Math.max(0, conv - callBase - mcc) };
}

/** Campaña que sirve todos los días de la cuenta (sin parar, quitar, lanzar ni solo laborables): la que ancla los formularios. */
function anchorCampaign(acc: SimAccount): SimCampaign | undefined {
  return acc.campaigns.find((c) => !c.weekdaysOnly && !c.noServe && c.removedDaysAgo === undefined && c.stoppedDaysAgo === undefined && c.launchDaysAgo === undefined);
}

/** Día entero simulado de una campaña. null = sin impresiones (la API no devuelve fila). */
function fullDay(acc: SimAccount, c: SimCampaign, day: string, today: string): DayMetrics | null {
  if (day > today) return null;
  if (day < addDays(today, -acc.startDaysAgo)) return null;
  if (c.removedDaysAgo !== undefined && day > addDays(today, -c.removedDaysAgo)) return null;
  if (c.stoppedDaysAgo !== undefined && day >= addDays(today, -c.stoppedDaysAgo)) return null;
  if (c.noServe) return null;
  if (c.launchDaysAgo !== undefined && day < addDays(today, -c.launchDaysAgo)) return null;
  const wd = weekday(day);
  if (c.weekdaysOnly && (wd === 0 || wd === 6)) return null;
  const { rnd, cost, clicks, impressions, callBase, mcc, realForm: drawn } = dayDraw(acc, c, day, today);
  // Rachas de azar: con el sorteo de cada día, una cuenta sana podía encadenar días sin un solo formulario (el 30 nov
  // 2026 la clínica llevaba 5 seguidos, p = 0,2 %) y la regla 12 abría una «medición rota» que nadie había simulado,
  // tapando el hallazgo 11 y el diagnóstico de esa cuenta. La campaña ancla (la que sirve todos los días) no deja dos
  // días seguidos sin formulario: si el día anterior tampoco tuvo, entra uno. La medición rota solo sale de su escenario.
  const realForm = drawn === 0 && c.id === anchorCampaign(acc)?.id && dayDraw(acc, c, addDays(day, -1), today).realForm === 0 ? 1 : drawn;
  // Medición rota: el formulario deja de contar (las llamadas siguen); los clics no cambian.
  const broken = acc.brokenFormDaysAgo !== undefined && day >= addDays(today, -acc.brokenFormDaysAgo);
  const inflated = acc.inflatedForm !== undefined && day >= addDays(today, -acc.inflatedForm.daysAgo);
  const form = broken ? 0 : inflated ? realForm * acc.inflatedForm!.factor : realForm;
  // Paso 5 (LLA-03): número de seguimiento caducado: las llamadas desaparecen, los formularios siguen.
  const call = acc.callsStoppedDaysAgo !== undefined && day >= addDays(today, -acc.callsStoppedDaysAgo) ? 0 : callBase;
  const whatsapp = poisson(clicks * 0.02, rnd);
  return { cost, impressions, clicks, form, call, whatsapp, mcc, conv: form + call + mcc, realForm };
}

/** Lo que se ve de un día: hoy, solo las horas ya pasadas. */
function observedDay(acc: SimAccount, c: SimCampaign, day: string, now: Date): DayMetrics | null {
  const local = zonedParts(now, TZ);
  const full = fullDay(acc, c, day, local.date);
  if (!full || day !== local.date) return full;
  const hrs = hoursFor(c);
  const total = hrs.reduce((s, h) => s + HOUR_WEIGHT[h], 0);
  const seen = hrs.filter((h) => h <= local.hour).reduce((s, h) => s + HOUR_WEIGHT[h], 0);
  if (seen <= 0) return null;
  const f = seen / total;
  const scale = (v: number) => Math.floor(v * f);
  const out = { cost: Math.round(full.cost * f * 100) / 100, impressions: scale(full.impressions), clicks: scale(full.clicks), form: scale(full.form), call: scale(full.call), whatsapp: scale(full.whatsapp), mcc: scale(full.mcc), conv: 0 };
  out.conv = out.form + out.call + out.mcc;
  return out.impressions > 0 ? out : null;
}

/** Hoy por horas (latido). */
function hourly(acc: SimAccount, c: SimCampaign, now: Date, day?: string): { hour: number; m: DayMetrics }[] {
  const z = zonedParts(now, TZ);
  // Un día pasado (relleno por horas) tiene todas sus horas; hoy, solo las ya transcurridas.
  const local = day && day < z.date ? { date: day, hour: 23 } : z;
  const full = fullDay(acc, c, local.date, z.date);
  if (!full) return [];
  const hrs = hoursFor(c);
  const total = hrs.reduce((s, h) => s + HOUR_WEIGHT[h], 0);
  return hrs
    .filter((h) => h <= local.hour)
    .map((h) => {
      const f = HOUR_WEIGHT[h] / total;
      const m = { cost: Math.round(full.cost * f * 100) / 100, impressions: Math.round(full.impressions * f), clicks: Math.round(full.clicks * f), form: 0, call: 0, whatsapp: 0, mcc: 0, conv: Math.round(full.conv * f * 100) / 100 };
      return { hour: h, m };
    })
    .filter((x) => x.m.impressions > 0);
}

// --- Paso 6: escenarios que el árbol del diagnóstico debe explicar (diseño «Paso diagnostico») ---------------------------
//
// Clínica: entra un competidor hace 9 días (pierde cuota por ranking, sube el CPC, baja la parte superior; sus dos
// campañas). Sus campañas no están limitadas por presupuesto: el CPC sube y el gasto lo acompaña, con los mismos clics.
// Así no se pisa con «llamadas a cero» del paso 5 (también hace 9 días), que necesita los clics normales para afirmar
// el cero (con menos clics se esperan menos llamadas y el cero deja de ser raro). Abogados: la agencia baja el presupuesto compartido hace 10 días (cuota perdida por presupuesto). Reformas:
// «Búsqueda · Reformas» tiene CPA objetivo y desde el 17 ago 2026 CPC +16 % y cuota perdida por presupuesto 4 % → 33 %
// (cambio de Google). Academia: festivo local simulado ayer (clics a una cuarta parte) y una acción de conversión
// importada de la MCC que madura despacio. Fontanería ya traía la medición rota del paso 2.
const DIAG_AUG17 = '2026-08-17';
const COMPETITOR_DAYS = 9;
const BUDGET_CUT_DAYS = 10;

function diagScenario(acc: string, campaign: string, day: string, today: string): { cost: number; cpc: number } {
  if (acc === '9990000001' && day >= addDays(today, -COMPETITOR_DAYS)) return campaign === '1100001' ? { cost: 1.5, cpc: 1.5 } : { cost: 1.35, cpc: 1.35 };
  if (acc === '9990000003' && day >= addDays(today, -BUDGET_CUT_DAYS)) return { cost: 0.45, cpc: 1 };
  if (acc === '9990000004' && campaign === '4400001' && day >= DIAG_AUG17) return { cost: 1, cpc: 1.16 };
  if (acc === '9990000005' && day === addDays(today, -1)) return { cost: 0.25, cpc: 1 };
  return { cost: 1, cpc: 1 };
}

/** Cuota de impresiones de Búsqueda simulada (suma 1 con sus pérdidas) y parte superior, con un poco de ruido diario. */
function simShare(acc: string, c: SimCampaign, day: string, today: string): { is: number; bl: number; rl: number; top: number } {
  const rnd = seeded('cuota', acc, c.id, day);
  const noise = (rnd() - 0.5) * 0.04;
  let is = 0.42 + noise;
  let bl = c.limited ? 0.31 : 0.05;
  let top = 0.62 + noise;
  if (acc === '9990000001' && day >= addDays(today, -COMPETITOR_DAYS)) {
    is = 0.26 + noise;
    top = 0.38 + noise;
  }
  if (acc === '9990000003' && day >= addDays(today, -BUDGET_CUT_DAYS)) {
    is = 0.22 + noise;
    bl = 0.45;
  }
  if (acc === '9990000004' && c.id === '4400001') {
    is = (day >= DIAG_AUG17 ? 0.31 : 0.4) + noise;
    bl = day >= DIAG_AUG17 ? 0.33 : 0.04;
  }
  return { is, bl, rl: Math.max(0, 1 - is - bl), top: Math.min(is, top) };
}

/** Curva de retraso simulada: casi todo el mismo día, salvo la acción de la MCC de la Academia (lead importado). */
const FAST_LAG: [string, number][] = [['LESS_THAN_ONE_DAY', 0.9], ['ONE_TO_TWO_DAYS', 0.07], ['TWO_TO_THREE_DAYS', 0.03]];
const SLOW_LAG: [string, number][] = [['LESS_THAN_ONE_DAY', 0.4], ['ONE_TO_TWO_DAYS', 0.25], ['TWO_TO_THREE_DAYS', 0.15], ['THREE_TO_FOUR_DAYS', 0.08], ['FOUR_TO_FIVE_DAYS', 0.07], ['SEVEN_TO_EIGHT_DAYS', 0.05]];
const SLOW_F = [0, 0.4, 0.65, 0.8, 0.88, 0.95, 0.95, 0.95, 1];

/** Lo que se ve hoy de las conversiones por fecha de clic de la acción que madura despacio (5.4). */
function matured(acc: SimAccount, v: number, day: string, today: string): number {
  if (acc.id !== '9990000005') return v;
  const age = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000);
  return age >= SLOW_F.length ? v : Math.round(v * SLOW_F[Math.max(0, age)] * 100) / 100;
}

/** Calendario simulado de cada cuenta (el festivo de la Academia): el diagnóstico lo lee en modo simulado. */
export function simDiagEvents(customerId: string, today: string): { day: string; endDay: string | null; kind: 'festivo'; title: string }[] {
  return customerId === '9990000005' ? [{ day: addDays(today, -1), endDay: null, kind: 'festivo', title: 'Festivo local (simulado)' }] : [];
}

function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

// --- Respuestas por consulta ------------------------------------------------------------------------------------------

const actionRes = (acc: string, n: number) => `customers/${acc}/conversionActions/${n}`;
const MCC_ACTION = `customers/${SIM_MCC}/conversionActions/777`;
const campaignStatus = (c: SimCampaign) => (c.removedDaysAgo !== undefined ? 'REMOVED' : 'ENABLED');
const channel = (c: SimCampaign) => c.type;

function campaignRow(acc: SimAccount, c: SimCampaign): ApiRow {
  return {
    campaign: {
      resourceName: `customers/${acc.id}/campaigns/${c.id}`,
      id: c.id,
      name: c.name,
      status: campaignStatus(c),
      servingStatus: 'SERVING',
      primaryStatus: c.limited ? 'LIMITED' : 'ELIGIBLE',
      primaryStatusReasons: c.limited ? ['BUDGET_CONSTRAINED'] : [],
      advertisingChannelType: channel(c),
      biddingStrategyType: acc.id === '9990000004' && c.type === 'SEARCH' ? 'TARGET_CPA' : 'MAXIMIZE_CONVERSIONS',
      ...(acc.id === '9990000004' && c.type === 'SEARCH' ? { biddingStrategy: `customers/${acc.id}/biddingStrategies/4440001` } : {}),
      campaignBudget: `customers/${acc.id}/campaignBudgets/${c.sharedBudget ?? `${c.id}9`}`
      // Objetivos de puja y fechas: en sus consultas aisladas (`campaign_targets`, `campaign_dates`; mejora D2).
    }
  };
}

function rowsFor(acc: SimAccount, query: AdsQuery, now: Date): ApiRow[] {
  const today = zonedParts(now, TZ).date;
  const live = acc.campaigns.filter((c) => c.removedDaysAgo === undefined);
  const p = query.params;
  switch (query.key) {
    case 'customer':
      return [{ customer: { id: acc.id, descriptiveName: acc.name, currencyCode: 'EUR', timeZone: TZ, status: acc.status, autoTaggingEnabled: acc.autoTagging, manager: false, testAccount: false } }];
    case 'campaigns':
      return live.map((c) => campaignRow(acc, c));
    // Mejora D2: fechas (solo la variante `start_date_time`; la otra da «campo no reconocido»), objetivos y Smart Bidding.
    case 'campaign_dates':
      return live.map((c) => ({ campaign: { id: c.id, startDateTime: `${addDays(today, -(c.launchDaysAgo ?? acc.startDaysAgo))} 00:00:00` } }));
    case 'campaign_targets':
      return live.map((c) => ({ campaign: { id: c.id, ...(c.type === 'PERFORMANCE_MAX' ? { maximizeConversions: { targetCpaMicros: micros(40) } } : {}) } }));
    case 'campaign_bidding_status':
      return live.map((c) => ({ campaign: { id: c.id, biddingStrategySystemStatus: 'ENABLED' } }));
    case 'budgets': {
      const seen = new Map<string, ApiRow>();
      for (const c of live) {
        const id = c.sharedBudget ?? `${c.id}9`;
        const prev = seen.get(id);
        const amount = (prev ? Number((prev.campaignBudget as { amountMicros: string }).amountMicros) / 1e6 : 0) + c.daily * 1.2;
        seen.set(id, { campaignBudget: { id, name: c.sharedBudget ? 'Presupuesto compartido' : `Presupuesto ${c.name}`, amountMicros: micros(amount), period: 'DAILY', explicitlyShared: Boolean(c.sharedBudget), deliveryMethod: 'STANDARD', status: 'ENABLED', referenceCount: String(live.filter((x) => (x.sharedBudget ?? `${x.id}9`) === id).length) } });
      }
      return [...seen.values()];
    }
    case 'bidding_strategies':
      return acc.id === '9990000004' ? [{ biddingStrategy: { id: '4440001', name: 'CPA objetivo reformas', type: 'TARGET_CPA', status: 'ENABLED', targetCpa: { targetCpaMicros: micros(35) } } }] : [];
    case 'ad_schedules':
      return live
        .filter((c) => c.weekdaysOnly)
        .flatMap((c) =>
          ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'].map((day, i) => ({
            campaign: { id: c.id },
            campaignCriterion: { criterionId: String(100 + i), adSchedule: { dayOfWeek: day, startHour: 9, startMinute: 'ZERO', endHour: 19, endMinute: 'ZERO' } }
          }))
        );
    case 'conversion_actions': {
      const base = [
        { n: 1, name: 'Formulario de contacto', category: 'SUBMIT_LEAD_FORM', type: 'WEBPAGE', primary: true, include: true, counting: acc.inflatedForm ? 'MANY_PER_CLICK' : 'ONE_PER_CLICK' },
        { n: 2, name: 'Llamada desde el anuncio', category: 'PHONE_CALL_LEAD', type: 'AD_CALL', primary: true, include: true, counting: 'ONE_PER_CLICK' },
        { n: 3, name: 'Clic en WhatsApp', category: 'CONTACT', type: 'WEBPAGE', primary: false, include: false, counting: 'MANY_PER_CLICK' }
      ];
      return base.map((a) => ({
        conversionAction: { resourceName: actionRes(acc.id, a.n), id: String(a.n), name: a.name, category: a.category, type: a.type, status: 'ENABLED', primaryForGoal: a.primary, includeInConversionsMetric: a.include, countingType: a.counting, ownerCustomer: `customers/${acc.id}` }
      }));
    }
    case 'ad_policies':
      return live
        .filter((c) => c.type === 'SEARCH')
        .flatMap((c) =>
          [1, 2].flatMap((g) =>
            [1, 2, 3].map((n) => {
              const broken = acc.id === '9990000002' && c.id === '2200001' && g === 2;
              const approval = broken ? 'DISAPPROVED' : n === 3 ? 'APPROVED_LIMITED' : 'APPROVED';
              return { campaign: { id: c.id }, adGroup: { id: `${c.id}${g}`, name: `Grupo ${g} · ${c.name}`, status: 'ENABLED' }, adGroupAd: { status: 'ENABLED', policySummary: { approvalStatus: approval } } };
            })
          )
        );
    case 'keyword_policies':
      return acc.id === '9990000002' ? [{ campaign: { id: '2200001' }, adGroup: { id: '22000012', name: 'Grupo 2 · Búsqueda · Urgencias', status: 'ENABLED' }, adGroupCriterion: { criterionId: '901', approvalStatus: 'DISAPPROVED' } }] : [];
    case 'landing_pages':
    case 'expanded_landing_pages': {
      const n = acc.id.slice(-1);
      return live
        .filter((c) => (query.key === 'landing_pages' ? true : c.type === 'PERFORMANCE_MAX'))
        .map((c) => {
          let cost = 0;
          let clicks = 0;
          for (const d of eachDay(String(p.from), String(p.to))) {
            const m = observedDay(acc, c, d, now);
            if (m) {
              cost += m.cost;
              clicks += m.clicks;
            }
          }
          const url = query.key === 'landing_pages' ? `https://sim${n}.example/${c.id}?utm_source=google&utm_medium=cpc` : `https://sim${n}.example/contacto`;
          const view = query.key === 'landing_pages' ? { landingPageView: { unexpandedFinalUrl: url } } : { expandedLandingPageView: { expandedFinalUrl: url } };
          return { ...view, campaign: { id: c.id }, metrics: { costMicros: micros(cost), clicks: String(clicks) } };
        })
        .filter((r) => Number((r.metrics as { clicks: string }).clicks) > 0);
    }
    case 'campaign_daily':
      return acc.campaigns.flatMap((c) =>
        eachDay(String(p.from), String(p.to)).flatMap((d) => {
          const m = observedDay(acc, c, d, now);
          if (!m) return [];
          const conv = m.form + m.call + m.mcc;
          // Paso 6: por fecha de clic, la acción que madura despacio aún no ha llegado entera; por fecha de conversión, sí.
          const convByClick = m.form + m.call + matured(acc, m.mcc, d, today);
          const sh = simShare(acc.id, c, d, today);
          return [
            {
              campaign: { id: c.id, name: c.name, status: campaignStatus(c), advertisingChannelType: channel(c) },
              segments: { date: d },
              metrics: {
                costMicros: micros(m.cost),
                impressions: String(m.impressions),
                clicks: String(m.clicks),
                conversions: convByClick,
                conversionsValue: 0,
                allConversions: conv + m.whatsapp,
                conversionsByConversionDate: conv,
                ...(c.type === 'SEARCH' ? { searchImpressionShare: sh.is, searchBudgetLostImpressionShare: sh.bl, searchRankLostImpressionShare: sh.rl, searchTopImpressionShare: sh.top } : {})
              }
            }
          ];
        })
      );
    // Lote 5A (D5): la cuota de la ventana entera, como la da Google: la de los días ponderada por las elegibles (la misma
    // simulación que `campaign_daily`, para que la foto y los días cuadren). Solo Búsqueda y campañas no eliminadas.
    case 'campaign_share_window':
    case 'campaign_share_extra':
      return live
        .filter((c) => c.type === 'SEARCH')
        .flatMap((c) => {
          let imp = 0;
          let clicks = 0;
          let elig = 0;
          let bl = 0;
          let rl = 0;
          let top = 0;
          for (const d of eachDay(String(p.from), String(p.to))) {
            const m = observedDay(acc, c, d, now);
            if (!m || m.impressions <= 0) continue;
            const sh = simShare(acc.id, c, d, today);
            const e = m.impressions / sh.is;
            imp += m.impressions;
            clicks += m.clicks;
            elig += e;
            bl += sh.bl * e;
            rl += sh.rl * e;
            top += sh.top * e;
          }
          if (imp <= 0) return [];
          const is = imp / elig;
          return [
            {
              campaign: { id: c.id },
              metrics: {
                impressions: String(imp),
                clicks: String(clicks),
                searchImpressionShare: is,
                searchBudgetLostImpressionShare: bl / elig,
                searchRankLostImpressionShare: rl / elig,
                searchTopImpressionShare: top / elig,
                searchAbsoluteTopImpressionShare: (top / elig) * 0.55,
                searchExactMatchImpressionShare: Math.min(0.9001, is + 0.12),
                searchClickShare: is * 0.9
              }
            }
          ];
        });
    case 'conversion_daily':
      return acc.campaigns.flatMap((c) =>
        eachDay(String(p.from), String(p.to)).flatMap((d) => {
          const m = observedDay(acc, c, d, now);
          if (!m) return [];
          const parts: [string, number, boolean][] = [
            [actionRes(acc.id, 1), m.form, true],
            [actionRes(acc.id, 2), m.call, true],
            [actionRes(acc.id, 3), m.whatsapp, false],
            [MCC_ACTION, m.mcc, true]
          ];
          return parts
            .filter(([, v]) => v > 0)
            .map(([action, v, primary]) => ({
              campaign: { id: c.id },
              segments: { date: d, conversionAction: action },
              metrics: { conversions: primary ? (action === MCC_ACTION ? matured(acc, v, d, today) : v) : 0, allConversions: v, conversionsValue: 0, conversionsByConversionDate: primary ? v : 0, allConversionsByConversionDate: v }
            }));
        })
      );
    // Paso 6 (5.4): reparto de las conversiones por días entre el clic y la conversión, por acción.
    case 'diag_conversion_lag': {
      const total = (action: string) => (action === MCC_ACTION ? 60 : 200);
      const actions = [actionRes(acc.id, 1), actionRes(acc.id, 2), ...(acc.mccAction ? [MCC_ACTION] : [])];
      return actions.flatMap((action) =>
        (action === MCC_ACTION ? SLOW_LAG : FAST_LAG).map(([bucket, share]) => ({
          segments: { conversionAction: action, conversionLagBucket: bucket },
          metrics: { conversions: Math.round(total(action) * share * 100) / 100 }
        }))
      );
    }
    case 'customer_daily':
      return eachDay(String(p.from), String(p.to)).flatMap((d) => {
        let cost = 0;
        let impressions = 0;
        let clicks = 0;
        for (const c of acc.campaigns) {
          const m = observedDay(acc, c, d, now);
          if (m) {
            cost += m.cost;
            impressions += m.impressions;
            clicks += m.clicks;
          }
        }
        return impressions > 0 ? [{ segments: { date: d }, metrics: { costMicros: micros(cost), impressions: String(impressions), clicks: String(clicks) } }] : [];
      });
    case 'campaign_status':
      return live.map((c) => ({
        campaign: { id: c.id, name: c.name, status: 'ENABLED', primaryStatus: c.limited ? 'LIMITED' : 'ELIGIBLE', primaryStatusReasons: c.limited ? ['BUDGET_CONSTRAINED'] : [], servingStatus: 'SERVING', advertisingChannelType: channel(c) },
        campaignBudget: { amountMicros: micros(c.daily * 1.2) }
      }));
    case 'campaign_hourly':
      if (p.from !== undefined)
        return eachDay(String(p.from), String(p.to)).flatMap((d) =>
          live.flatMap((c) =>
            hourly(acc, c, now, d).map(({ hour, m }) => ({
              campaign: { id: c.id, name: c.name, status: 'ENABLED', advertisingChannelType: channel(c) },
              segments: { date: d, hour },
              metrics: { impressions: String(m.impressions), clicks: String(m.clicks), costMicros: micros(m.cost), conversions: m.conv }
            }))
          )
        );
      if (String(p.day) !== today) return [];
      return live.flatMap((c) =>
        hourly(acc, c, now).map(({ hour, m }) => ({
          campaign: { id: c.id, name: c.name, status: 'ENABLED', advertisingChannelType: channel(c) },
          segments: { hour },
          metrics: { impressions: String(m.impressions), clicks: String(m.clicks), costMicros: micros(m.cost), conversions: m.conv }
        }))
      );
    case 'change_events': {
      const out: ApiRow[] = [];
      for (let i = 0; i <= 25; i++) {
        const d = addDays(today, -i);
        const rnd = seeded('cambios', acc.id, d);
        if (rnd() > 0.45) continue;
        const c = live[Math.floor(rnd() * live.length)] ?? acc.campaigns[0];
        // Los cambios de cada día los hace la agencia; los ajenos son los escenarios fijos de abajo (paso 2).
        rnd();
        const local = `${d} ${String(9 + Math.floor(rnd() * 9)).padStart(2, '0')}:${String(Math.floor(rnd() * 60)).padStart(2, '0')}:00.000000`;
        if (local.slice(0, 19) < String(p.from) || local.slice(0, 19) > String(p.to)) continue;
        const stamp = Date.parse(`${d}T00:00:00Z`) * 1000 + i;
        out.push({
          changeEvent: {
            resourceName: `customers/${acc.id}/changeEvents/${stamp}~0~0`,
            changeDateTime: local,
            userEmail: 'gestor@kijutech.com',
            clientType: 'GOOGLE_ADS_WEB_CLIENT',
            changeResourceType: 'CAMPAIGN_BUDGET',
            changeResourceName: `customers/${acc.id}/campaignBudgets/${c.sharedBudget ?? `${c.id}9`}`,
            campaign: `customers/${acc.id}/campaigns/${c.id}`,
            resourceChangeOperation: 'UPDATE',
            changedFields: 'amountMicros',
            oldResource: { campaignBudget: { amountMicros: micros(c.daily) } },
            newResource: { campaignBudget: { amountMicros: micros(c.daily * 1.2) } }
          }
        });
      }
      // Escenarios del paso 2 («cambio ajeno»): el dueño de Abogados cambia un presupuesto ayer y Google aplica una
      // recomendación en la clínica hace 2 días. Deterministas y sobre campañas con gasto en 14 días.
      const foreign: { acc: string; days: number; email: string; clientType: string; campaign: string; budget: string }[] = [
        // Presupuesto compartido (Despidos y Accidentes): el cambio no es de una campaña. Si colgara de «Despidos», la caída
        // del recorte del paso 6 (parada de campaña, más precedencia) lo taparía según la fecha y la prueba fallaba a ratos.
        { acc: '9990000003', days: 1, email: 'dueno.cliente@gmail.com', clientType: 'GOOGLE_ADS_WEB_CLIENT', campaign: '', budget: '3309999' },
        { acc: '9990000001', days: 2, email: '', clientType: 'GOOGLE_ADS_RECOMMENDATIONS_SUBSCRIPTION', campaign: '1100002', budget: '11000029' }
      ];
      for (const f of foreign.filter((x) => x.acc === acc.id)) {
        const d = addDays(today, -f.days);
        const local = `${d} 11:00:00.000000`;
        if (local.slice(0, 19) < String(p.from) || local.slice(0, 19) > String(p.to)) continue;
        out.push({
          changeEvent: {
            resourceName: `customers/${acc.id}/changeEvents/${Date.parse(`${d}T00:00:00Z`) * 1000 + 999}~0~0`,
            changeDateTime: local,
            userEmail: f.email,
            clientType: f.clientType,
            changeResourceType: 'CAMPAIGN_BUDGET',
            changeResourceName: `customers/${acc.id}/campaignBudgets/${f.budget}`,
            ...(f.campaign ? { campaign: `customers/${acc.id}/campaigns/${f.campaign}` } : {}),
            resourceChangeOperation: 'UPDATE',
            changedFields: 'amountMicros',
            oldResource: { campaignBudget: { amountMicros: micros(40) } },
            newResource: { campaignBudget: { amountMicros: micros(70) } }
          }
        });
      }
      // Paso 6 (diagnóstico): la agencia bajó hace 10 días el presupuesto compartido de Abogados (66 → 30 al día).
      if (acc.id === '9990000003') {
        const d = addDays(today, -BUDGET_CUT_DAYS);
        const local = `${d} 10:15:00.000000`;
        if (local.slice(0, 19) >= String(p.from) && local.slice(0, 19) <= String(p.to)) {
          out.push({
            changeEvent: {
              resourceName: `customers/${acc.id}/changeEvents/${Date.parse(`${d}T00:00:00Z`) * 1000 + 555}~0~0`,
              changeDateTime: local,
              userEmail: 'gestor@kijutech.com',
              clientType: 'GOOGLE_ADS_WEB_CLIENT',
              changeResourceType: 'CAMPAIGN_BUDGET',
              changeResourceName: `customers/${acc.id}/campaignBudgets/3309999`,
              campaign: `customers/${acc.id}/campaigns/3300001`,
              resourceChangeOperation: 'UPDATE',
              changedFields: 'amountMicros',
              oldResource: { campaignBudget: { amountMicros: micros(66) } },
              newResource: { campaignBudget: { amountMicros: micros(30) } }
            }
          });
        }
      }
      // Paso 4 (cierre del lote por el historial): la agencia añadió ayer la negativa de frase «barcelona» en Urgencias.
      if (acc.id === '9990000002') {
        const d = addDays(today, -1);
        const local = `${d} 12:30:00.000000`;
        if (local.slice(0, 19) >= String(p.from) && local.slice(0, 19) <= String(p.to)) {
          out.push({
            changeEvent: {
              resourceName: `customers/${acc.id}/changeEvents/${Date.parse(`${d}T00:00:00Z`) * 1000 + 777}~0~0`,
              changeDateTime: local,
              userEmail: 'gestor@kijutech.com',
              clientType: 'GOOGLE_ADS_WEB_CLIENT',
              changeResourceType: 'CAMPAIGN_CRITERION',
              changeResourceName: `customers/${acc.id}/campaignCriteria/2200001~880001`,
              campaign: `customers/${acc.id}/campaigns/2200001`,
              resourceChangeOperation: 'CREATE',
              changedFields: 'keyword.text,keyword.matchType,negative',
              newResource: { campaignCriterion: { negative: true, keyword: { text: 'barcelona', matchType: 'PHRASE' } } }
            }
          });
        }
      }
      out.sort((a, b) => String((a.changeEvent as { changeDateTime: string }).changeDateTime).localeCompare(String((b.changeEvent as { changeDateTime: string }).changeDateTime)));
      return out.slice(0, Number(p.limit ?? 10_000));
    }
    default:
      return auditRows(acc, query, now) ?? termRows(acc, query, now) ?? signalRows(acc, query, now) ?? writeRows(acc, query) ?? planSimRows(planCtx(acc, now), query) ?? [];
  }
}

// --- Paso 10: planificación (sus casos viven en lib/ads/sim-plan.ts) ------------------------------------------------------

function planCtx(acc: SimAccount, now: Date): SimPlanCtx {
  return {
    id: acc.id,
    today: zonedParts(now, TZ).date,
    campaigns: acc.campaigns.filter((c) => c.removedDaysAgo === undefined).map((c) => ({ id: c.id, name: c.name, type: c.type, cpc: c.cpc, cr: c.cr })),
    period: (campaignId, from, to) => {
      const c = acc.campaigns.find((x) => x.id === campaignId);
      if (!c) return { cost: 0, clicks: 0, conv: 0, impressions: 0 };
      let impressions = 0;
      for (const d of eachDay(from, to)) impressions += observedDay(acc, c, d, now)?.impressions ?? 0;
      return { ...periodSum(acc, c, from, to, now), impressions };
    }
  };
}

/** Contexto simulado de planificación de una cuenta (para las fuentes que no son de Google Ads). null si no existe. */
export function simPlanContext(customerId: string, now: Date = new Date()): SimPlanCtx | null {
  const acc = allAccounts().find((a) => a.id === customerId);
  return acc ? planCtx(acc, now) : null;
}

// --- Paso 3: auditoría de higiene (un caso de cada control; diseño §13.3) ---------------------------------------------
//
// Clínica: Display dentro de Búsqueda en «Implantes», textos automáticos y AI Max en sector sanitario, recomendaciones
// que se aplican solas, marca y competidor dentro de lo genérico; con exclusiones y llamada correctas.
// Fontanería: socios de búsqueda sin conversiones, anuncio solo de llamada, teléfono distinto del de la ficha e informes
// de llamada apagados, término con Barcelona (atiende Madrid), recomendaciones útiles pendientes.
// Abogados: «presencia o interés» y 22 % del gasto fuera de la zona, un grupo DSA, término con Málaga (atiende Sevilla) y
// la zona de la ficha confirmada hace 200 días (NEG-07).
// Reformas: PMax con Display y vídeo desproporcionados y sin exclusiones de contenido (y el autoetiquetado apagado del
// paso 1). Academia: migrada a AI Max por Google hace 40 días, sin recurso de llamada y la ficha nunca confirmada.

/** Ficha simulada de cada cuenta (las simuladas nunca se vinculan a clientes reales), con fechas de confirmación. */
export type SimFicha = { brands: string[]; competitors: string[]; zoneText: string; phones: string[]; hours: string; sector: string; services: string; confirmedDaysAgo: Partial<Record<'marca' | 'zona' | 'telefono' | 'horario' | 'competidores' | 'sector' | 'servicios', number>>; notOffered?: string[] };
const all = (d: number) => ({ marca: d, zona: d, telefono: d, horario: d, competidores: d, sector: d, servicios: d });
export const SIM_FICHAS: Record<string, SimFicha> = {
  '9990000001': { brands: ['Clínica Dental Norte', 'Dental Norte'], competitors: ['Sonrisas Bilbao'], zoneText: 'Bilbao, Getxo y Barakaldo (Bizkaia)', phones: ['944 000 001'], hours: 'L-V 9:00-20:00', sector: 'Clínica dental (sanidad)', services: 'Implantes, ortodoncia, limpieza', confirmedDaysAgo: all(40), notOffered: ['blanqueamiento'] },
  '9990000002': { brands: ['Fontanería Rápida'], competitors: ['Fontaneros Express'], zoneText: 'Madrid capital y Alcobendas', phones: ['910 000 002'], hours: 'Todos los días, 24 h', sector: 'Fontanería', services: 'Urgencias, desatascos, reformas de baño', confirmedDaysAgo: all(20), notOffered: ['caldera', 'calderas', 'electricista'] },
  '9990000003': { brands: ['Abogados Laboral'], competitors: [], zoneText: 'Sevilla y provincia', phones: ['954 000 003'], hours: 'L-V 9:00-18:00', sector: 'Abogados (laboral)', services: 'Despidos, accidentes laborales', confirmedDaysAgo: { ...all(60), zona: 200 }, notOffered: ['divorcio'] },
  '9990000004': { brands: ['Reformas Integrales Levante'], competitors: [], zoneText: 'Valencia y área metropolitana', phones: ['960 000 004'], hours: 'L-S 8:00-20:00', sector: 'Reformas', services: 'Reformas de cocina y baño', confirmedDaysAgo: all(10), notOffered: ['piscina', 'piscinas'] },
  '9990000005': { brands: ['Academia Centro'], competitors: [], zoneText: 'Zaragoza', phones: ['976 000 005'], hours: 'L-V 10:00-21:00', sector: 'Academia de idiomas', services: 'Inglés para adultos y niños', confirmedDaysAgo: {}, notOffered: ['frances', 'aleman'] }
};

/** Coste, clics y conversiones de una campaña en un periodo. */
function periodSum(acc: SimAccount, c: SimCampaign, from: string, to: string, now: Date): { cost: number; clicks: number; conv: number } {
  let cost = 0;
  let clicks = 0;
  let conv = 0;
  for (const d of eachDay(from, to)) {
    const m = observedDay(acc, c, d, now);
    if (m) {
      cost += m.cost;
      clicks += m.clicks;
      conv += m.form + m.call + m.mcc;
    }
  }
  return { cost, clicks, conv };
}

/** Reparto por redes de cada campaña: [red, parte del gasto, parte de las conversiones]. */
function networkSplit(acc: SimAccount, c: SimCampaign): [string, number, number][] {
  if (acc.id === '9990000002' && c.type === 'SEARCH') return [['SEARCH', 0.88, 1], ['SEARCH_PARTNERS', 0.12, 0]];
  if (acc.id === '9990000001' && c.id === '1100001') return [['SEARCH', 0.9, 0.95], ['CONTENT', 0.1, 0.05]];
  if (acc.id === '9990000004' && c.type === 'PERFORMANCE_MAX') return [['SEARCH', 0.55, 0.95], ['CONTENT', 0.3, 0.03], ['YOUTUBE', 0.15, 0.02]];
  if (c.type === 'PERFORMANCE_MAX') return [['SEARCH', 0.85, 0.9], ['CONTENT', 0.1, 0.07], ['YOUTUBE', 0.05, 0.03]];
  return [['SEARCH', 1, 1]];
}

/** Términos de búsqueda simulados: [término, parte del gasto de la campaña, parte de sus conversiones]. */
function simTerms(acc: SimAccount, c: SimCampaign): [string, number, number][] {
  switch (c.id) {
    case '1100001':
      return [['implantes dentales bilbao', 0.45, 0.6], ['clinica dental norte', 0.12, 0.2], ['dental norte opiniones', 0.06, 0.05], ['sonrisas bilbao implantes', 0.05, 0], ['precio implante dental', 0.32, 0.15]];
    case '2200001':
      return [['fontanero urgente madrid', 0.5, 0.6], ['fontanero alcobendas', 0.12, 0.15], ['fontanero barcelona', 0.08, 0], ['desatascos 24 horas', 0.28, 0.25], ['fontaneria rapida telefono', 0.02, 0]];
    case '2200002':
      return [['reforma baño madrid', 0.7, 0.8], ['plato de ducha precio', 0.3, 0.2]];
    case '3300001':
      return [['abogado despido sevilla', 0.6, 0.7], ['abogado laboral malaga', 0.1, 0], ['indemnizacion por despido', 0.3, 0.3]];
    case '3300002':
      return [['abogado accidente laboral', 0.8, 0.9], ['abogados laboral sevilla opiniones', 0.2, 0.1]];
    case '4400001':
      return [['reformas valencia', 0.6, 0.7], ['reforma cocina precio', 0.4, 0.3]];
    case '5500001':
      return [['academia ingles zaragoza', 0.7, 0.8], ['clases de ingles online', 0.3, 0.2]];
    default:
      return [];
  }
}

const GEO: Record<string, { id: string; name: string; type: string }[]> = {
  '9990000001': [{ id: '9000001', name: 'Bilbao', type: 'City' }, { id: '9000002', name: 'Getxo', type: 'City' }],
  '9990000002': [{ id: '9000010', name: 'Madrid', type: 'City' }],
  '9990000003': [{ id: '9000020', name: 'Andalucía', type: 'Region' }],
  '9990000005': [{ id: '9000030', name: 'Zaragoza', type: 'City' }]
};
const GEO_NAMES = new Map(Object.values(GEO).flat().map((g) => [g.id, g]));

function auditRows(acc: SimAccount, query: AdsQuery, now: Date): ApiRow[] | null {
  const today = zonedParts(now, TZ).date;
  const live = acc.campaigns.filter((c) => c.removedDaysAgo === undefined);
  const p = query.params;
  const search = live.filter((c) => c.type === 'SEARCH');
  switch (query.key) {
    case 'audit_campaigns':
      return live.map((c) => ({
        campaign: {
          id: c.id,
          name: c.name,
          status: 'ENABLED',
          advertisingChannelType: c.type,
          networkSettings: { targetGoogleSearch: true, targetSearchNetwork: c.type === 'SEARCH' && acc.id === '9990000002', targetContentNetwork: c.id === '1100001' },
          geoTargetTypeSetting: { positiveGeoTargetType: acc.id === '9990000003' ? 'PRESENCE_OR_INTEREST' : 'PRESENCE', negativeGeoTargetType: 'PRESENCE' }
        }
      }));
    case 'audit_automation':
      return live.map((c) => ({
        campaign: {
          id: c.id,
          aiMaxSetting: { enableAiMax: c.id === '5500001' || c.id === '1100001' },
          assetAutomationSettings: [{ assetAutomationType: 'TEXT_ASSET_AUTOMATION', assetAutomationStatus: acc.id === '9990000001' && c.type === 'SEARCH' ? 'OPTED_IN' : 'OPTED_OUT' }]
        }
      }));
    case 'audit_migrations':
      return live.map((c) => ({ campaign: { id: c.id, ...(c.id === '5500001' ? { acaMigrationDateTime: `${addDays(today, -40)} 00:00:00` } : {}) } }));
    case 'audit_ad_types':
      return search.flatMap((c) => [
        ...[1, 2].flatMap((g) => [1, 2].map((n) => ({ campaign: { id: c.id }, adGroup: { id: `${c.id}${g}`, name: `Grupo ${g} · ${c.name}`, type: 'SEARCH_STANDARD' }, adGroupAd: { ad: { type: c.id === '2200001' && g === 1 && n === 2 ? 'CALL_AD' : 'RESPONSIVE_SEARCH_AD' } } }))),
        ...(c.id === '3300002' ? [{ campaign: { id: c.id }, adGroup: { id: `${c.id}3`, name: 'Dinámicos · Accidentes', type: 'SEARCH_DYNAMIC_ADS' }, adGroupAd: { ad: { type: 'EXPANDED_DYNAMIC_SEARCH_AD' } } }] : [])
      ]);
    case 'audit_rec_subscriptions':
      return acc.id === '9990000001' ? [{ recommendationSubscription: { type: 'CAMPAIGN_BUDGET', status: 'ENABLED' } }] : acc.id === '9990000003' ? [{ recommendationSubscription: { type: 'SITELINK_ASSET', status: 'PAUSED' } }] : [];
    case 'audit_exclusions':
      return acc.id === '9990000001'
        ? [
            { customerNegativeCriterion: { id: '1', type: 'CONTENT_LABEL', contentLabel: { type: 'SEXUALLY_SUGGESTIVE' } } },
            { customerNegativeCriterion: { id: '2', type: 'MOBILE_APP_CATEGORY', mobileAppCategory: { mobileAppCategoryConstant: 'mobileAppCategoryConstants/60008' } } }
          ]
        : [];
    case 'audit_call_assets_campaign':
      return acc.id === '9990000002' ? [{ campaign: { id: '2200001' }, asset: { id: '8800002', callAsset: { phoneNumber: '+34 910 999 999', countryCode: 'ES', callConversionReportingState: 'DISABLED', adScheduleTargets: [] } }, campaignAsset: { status: 'ENABLED' } }] : [];
    case 'audit_call_assets_customer': {
      const phone: Record<string, string> = { '9990000001': '+34944000001', '9990000003': '+34954000003', '9990000004': '+34960000004' };
      const ph = phone[acc.id];
      return ph ? [{ asset: { id: `88${acc.id.slice(-4)}`, callAsset: { phoneNumber: ph, countryCode: 'ES', callConversionReportingState: 'USE_ACCOUNT_LEVEL_CALL_CONVERSION_ACTION', adScheduleTargets: [{ dayOfWeek: 'MONDAY', startHour: 9, endHour: 20 }] } }, customerAsset: { status: 'ENABLED' } }] : [];
    }
    case 'audit_networks':
      return live.flatMap((c) => {
        const s = periodSum(acc, c, String(p.from), String(p.to), now);
        if (s.cost <= 0) return [];
        return networkSplit(acc, c).map(([network, costShare, convShare]) => ({
          campaign: { id: c.id, advertisingChannelType: c.type },
          segments: { adNetworkType: network },
          metrics: { costMicros: micros(s.cost * costShare), clicks: String(Math.round(s.clicks * costShare)), conversions: Math.round(s.conv * convShare * 100) / 100 }
        }));
      });
    case 'audit_user_location': {
      const outside = acc.id === '9990000003' ? 0.22 : 0.03;
      return live.flatMap((c) => {
        const s = periodSum(acc, c, String(p.from), String(p.to), now);
        if (s.cost <= 0) return [];
        return [
          { campaign: { id: c.id }, userLocationView: { countryCriterionId: '2724', targetingLocation: true }, metrics: { costMicros: micros(s.cost * (1 - outside)), clicks: String(Math.round(s.clicks * (1 - outside))), conversions: Math.round(s.conv * (1 - outside / 2) * 100) / 100 } },
          { campaign: { id: c.id }, userLocationView: { countryCriterionId: '2724', targetingLocation: false }, metrics: { costMicros: micros(s.cost * outside), clicks: String(Math.round(s.clicks * outside)), conversions: Math.round(((s.conv * outside) / 2) * 100) / 100 } }
        ];
      });
    }
    case 'audit_geo_targets':
      return live.flatMap((c): ApiRow[] =>
        acc.id === '9990000004'
          ? [{ campaign: { id: c.id }, campaignCriterion: { criterionId: '1', type: 'PROXIMITY', negative: false, proximity: { radius: 30, radiusUnits: 'KILOMETERS', address: { cityName: 'Valencia' } } } }]
          : (GEO[acc.id] ?? []).map((g) => ({ campaign: { id: c.id }, campaignCriterion: { criterionId: g.id, type: 'LOCATION', negative: false, location: { geoTargetConstant: `geoTargetConstants/${g.id}` } } }))
      );
    case 'audit_geo_names':
      return String(p.ids ?? '')
        .split(',')
        .map((id) => GEO_NAMES.get(id))
        .filter((g): g is { id: string; name: string; type: string } => Boolean(g))
        .map((g) => ({ geoTargetConstant: { id: g.id, name: g.name, canonicalName: `${g.name},Spain`, targetType: g.type } }));
    case 'audit_search_terms':
      return search
        .flatMap((c) => {
          const s = periodSum(acc, c, String(p.from), String(p.to), now);
          return simTerms(acc, c).map(([term, costShare, convShare]) => ({ searchTermView: { searchTerm: term }, campaign: { id: c.id }, metrics: { costMicros: micros(s.cost * costShare), clicks: String(Math.round(s.clicks * costShare)), conversions: Math.round(s.conv * convShare * 100) / 100 } }));
        })
        .filter((r) => Number((r.metrics as { costMicros: string }).costMicros) > 0)
        .slice(0, Number(p.limit ?? 1000));
    case 'audit_recommendations':
      return acc.id === '9990000002'
        ? [
            { recommendation: { resourceName: `customers/${acc.id}/recommendations/1`, type: 'SITELINK_ASSET', campaign: `customers/${acc.id}/campaigns/2200001` } },
            { recommendation: { resourceName: `customers/${acc.id}/recommendations/2`, type: 'CAMPAIGN_BUDGET', campaign: `customers/${acc.id}/campaigns/2200001` } }
          ]
        : acc.id === '9990000003'
          ? [{ recommendation: { resourceName: `customers/${acc.id}/recommendations/3`, type: 'USE_BROAD_MATCH_KEYWORD', campaign: `customers/${acc.id}/campaigns/3300001` } }]
          : [];
    case 'audit_optimization_score':
      return [{ customer: { id: acc.id, optimizationScore: acc.id === '9990000002' ? 0.64 : 0.81 } }];
    // Lote 6C (G6). Abogados: la negativa de frase «laboral» de «Accidentes» bloquea su palabra clave «abogado accidente
    // laboral», y su lista «Negativas generales» (con «gratis») no bloquea nada. Fontanería: un enlace de sitio de campaña
    // lleva a una página que ya no existe (404). El resto, sin conflictos y con enlaces que responden.
    case 'audit_negatives_campaign':
      return acc.id === '9990000003' ? [{ campaign: { id: '3300002' }, campaignCriterion: { keyword: { text: 'laboral', matchType: 'PHRASE' } } }, { campaign: { id: '3300001' }, campaignCriterion: { keyword: { text: 'curso', matchType: 'BROAD' } } }] : [];
    // Lote final (Fable N2): Abogados enlaza además «Negativas de la MCC», que llega sin negativas (como una lista de la MCC
    // vista desde la cuenta cliente): el control lo anota; sigue en «mal» por la negativa de arriba.
    case 'audit_negative_list_links':
      return acc.id === '9990000003'
        ? [
            ...search.map((c) => ({ campaign: { id: c.id }, sharedSet: { id: '3390001', name: 'Negativas generales' }, campaignSharedSet: { status: 'ENABLED' } })),
            ...search.slice(0, 1).map((c) => ({ campaign: { id: c.id }, sharedSet: { id: '3390002', name: 'Negativas de la MCC' }, campaignSharedSet: { status: 'ENABLED' } }))
          ]
        : [];
    case 'audit_negative_list_items':
      return acc.id === '9990000003' ? [{ sharedSet: { id: '3390001' }, sharedCriterion: { keyword: { text: 'gratis', matchType: 'PHRASE' } } }] : [];
    case 'audit_sitelinks_campaign':
      return acc.id === '9990000002'
        ? [
            { campaign: { id: '2200001' }, asset: { id: '7700021', sitelinkAsset: { linkText: 'Contacto' }, finalUrls: ['https://sim2.example/contacto'] } },
            { campaign: { id: '2200001' }, asset: { id: '7700022', sitelinkAsset: { linkText: 'Ofertas de verano' }, finalUrls: ['https://sim2.example/ofertas-verano'] } }
          ]
        : [];
    case 'audit_sitelinks_customer':
      return acc.id === '9990000001' ? [{ asset: { id: '7700011', sitelinkAsset: { linkText: 'Pide cita' }, finalUrls: ['https://sim1.example/cita'] } }] : [];
    default:
      return null;
  }
}

/** Lote 6C: estado HTTP simulado de la página de un enlace de sitio (las cuentas simuladas nunca salen a internet). */
export function simSitelinkStatus(url: string): number {
  return /\/ofertas-verano(\/|$|\?)/.test(url) ? 404 : 200;
}

// --- Paso 4: términos de búsqueda por día (lote de términos) ------------------------------------------------------------
// [término, parte del gasto diario de la campaña, parte de sus conversiones, opciones]. Un caso de cada motivo por sector:
// buenos (con conversiones), marca, fuera de zona, empleo o curso, gratis o casero, servicio que no ofrece, competidor,
// dudosos para el juez, un término «sin resultado» para la estadística (aparece después del primer día descargado), un
// fragmento repetido sin resultado («ikea»), uno ya excluido por Google y un término nuevo que se come el gasto de los dos
// últimos días en Fontanería (hallazgo 9). Mejora D7/D8: búsquedas que venden y que el léxico ya no bloquea («primera
// consulta gratuita», «salario» para el laboralista, «presupuesto gratis», una calle con nombre de ciudad) y una cola larga
// de «leroy merlin» de poco gasto que el juez agrupa en una frase R2. Lo que no suma 1 es gasto en términos ocultos por
// privacidad.
type SimTerm = [string, number, number, { from?: number; status?: string }?];
const SIM_TERMS: Record<string, SimTerm[]> = {
  '1100001': [['implantes dentales bilbao', 0.3, 0.45], ['clinica dental norte', 0.08, 0.15], ['dental norte opiniones', 0.04, 0.05], ['precio implante dental', 0.18, 0.2], ['implante dental getxo', 0.06, 0.1], ['sonrisas bilbao implantes', 0.04, 0], ['implantes dentales madrid', 0.04, 0], ['curso de higienista dental', 0.03, 0], ['trabajo auxiliar clinica dental bilbao', 0.02, 0], ['blanqueamiento dental casero', 0.03, 0], ['implantes dentales turquia', 0.03, 0], ['dentista barato bizkaia', 0.05, 0, { from: 75 }]],
  '1100002': [['clinica dental bilbao', 0.2, 0.3], ['ortodoncia invisible precio', 0.1, 0.1], ['dentista urgencias', 0.05, 0]],
  '2200001': [['fontanero urgente madrid', 0.28, 0.4], ['fontanero alcobendas', 0.1, 0.15], ['desatascos 24 horas', 0.18, 0.25], ['fontanero barcelona', 0.04, 0], ['curso de fontanero', 0.03, 0], ['trabajo de fontanero madrid', 0.02, 0], ['como desatascar un fregadero', 0.03, 0], ['reparar caldera madrid', 0.04, 0], ['fontaneros express', 0.03, 0], ['fontaneria rapida telefono', 0.02, 0.05], ['fontanero precio hora', 0.04, 0.05], ['tuberia de cobre leroy merlin', 0.02, 0], ['fontanero gratis', 0.01, 0, { status: 'EXCLUDED' }], ['electricista urgente madrid', 0.5, 0, { from: 2 }]],
  '2200002': [['reforma baño madrid', 0.6, 0.8], ['plato de ducha precio', 0.2, 0.2], ['mampara ducha ikea', 0.05, 0]],
  '3300001': [['abogado despido sevilla', 0.45, 0.6], ['indemnizacion por despido', 0.2, 0.3], ['abogado laboral malaga', 0.06, 0], ['calcular indemnizacion despido gratis', 0.04, 0], ['abogado divorcio sevilla', 0.05, 0], ['oposiciones justicia', 0.02, 0], ['modelo carta despido pdf', 0.03, 0], ['abogado primera consulta gratuita', 0.05, 0], ['reclamar salario impagado abogado', 0.05, 0]],
  '3300002': [['abogado accidente laboral', 0.7, 0.9], ['abogados laboral sevilla opiniones', 0.15, 0.1], ['baja por accidente laboral cuanto cobro', 0.05, 0]],
  '4400001': [['reformas valencia', 0.4, 0.55], ['reforma cocina precio', 0.25, 0.45], ['reformas madrid', 0.04, 0], ['empresa de reformas trabajo', 0.03, 0], ['construccion de piscinas valencia', 0.05, 0], ['reformas low cost', 0.1, 0, { from: 80 }], ['cocinas ikea valencia', 0.05, 0], ['muebles ikea montaje', 0.05, 0], ['ikea armarios a medida', 0.05, 0], ['azulejos leroy merlin', 0.03, 0], ['presupuesto gratis reforma baño', 0.02, 0], ['reformas calle madrid valencia', 0.03, 0], ['pintura leroy merlin', 0.02, 0], ['grifos leroy merlin', 0.02, 0]],
  '4400002': [['reformas integrales levante', 0.3, 0.4], ['muebles de cocina', 0.1, 0]],
  '5500001': [['academia ingles zaragoza', 0.4, 0.55], ['curso de ingles zaragoza', 0.15, 0.2], ['clases de ingles online', 0.1, 0.05], ['trabajo profesor de ingles', 0.04, 0], ['clases de frances zaragoza', 0.05, 0], ['ingles gratis', 0.04, 0], ['academia centro opiniones', 0.03, 0.03]]
};
/** Palabras clave positivas activas simuladas (TER-06). */
const SIM_KEYWORDS: Record<string, [string, string][]> = {
  '1100001': [['implantes dentales', 'PHRASE'], ['clinica dental', 'BROAD']],
  '2200001': [['fontanero urgente', 'PHRASE'], ['desatascos', 'BROAD'], ['fontanero', 'BROAD']],
  '2200002': [['reforma baño', 'PHRASE']],
  '3300001': [['abogado despido', 'PHRASE'], ['indemnizacion despido', 'BROAD']],
  '3300002': [['abogado accidente laboral', 'EXACT']],
  '4400001': [['reformas', 'BROAD'], ['reforma cocina', 'PHRASE']],
  '5500001': [['academia ingles', 'PHRASE'], ['curso ingles', 'BROAD']]
};

function termDays(acc: SimAccount, c: SimCampaign, from: string, to: string, now: Date): ApiRow[] {
  const list = SIM_TERMS[c.id];
  if (!list) return [];
  const today = zonedParts(now, TZ).date;
  const out: ApiRow[] = [];
  for (const d of eachDay(from, to)) {
    if (d >= today) continue;
    const m = observedDay(acc, c, d, now);
    if (!m) continue;
    const live = list.filter(([, , , o]) => o?.from === undefined || d >= addDays(today, -o.from));
    // Conversiones del día repartidas entre los términos según su parte (determinista).
    const conv = new Map<string, number>();
    const rnd = seeded('terminos', acc.id, c.id, d);
    const weights = live.filter(([, , cs]) => cs > 0);
    const wsum = weights.reduce((s, [, , cs]) => s + cs, 0);
    for (let k = 0; k < m.form + m.call + m.mcc; k++) {
      let x = rnd() * Math.max(1, wsum);
      for (const [t, , cs] of weights) {
        x -= cs;
        if (x <= 0) {
          conv.set(t, (conv.get(t) ?? 0) + 1);
          break;
        }
      }
    }
    for (const [t, share, , o] of live) {
      const j = 0.6 + 0.8 * seeded('termino', acc.id, c.id, t, d)();
      const clicks = Math.round(m.clicks * share * j);
      if (clicks <= 0) continue;
      const cost = Math.round(m.cost * share * j * 100) / 100;
      out.push({ t, d, clicks, cost, conv: conv.get(t) ?? 0, status: o?.status ?? 'NONE', ag: `${c.id}1` } as unknown as ApiRow);
    }
  }
  return out;
}

function termRows(acc: SimAccount, query: AdsQuery, now: Date): ApiRow[] | null {
  const p = query.params;
  const live = acc.campaigns.filter((c) => c.removedDaysAgo === undefined);
  type Raw = { t: string; d: string; clicks: number; cost: number; conv: number; status: string; ag: string };
  switch (query.key) {
    case 'terms_daily':
      return live
        .filter((c) => c.type === 'SEARCH')
        .flatMap((c) =>
          (termDays(acc, c, String(p.from), String(p.to), now) as unknown as Raw[]).map((r) => ({
            searchTermView: { searchTerm: r.t, status: r.status },
            campaign: { id: c.id },
            adGroup: { id: r.ag },
            segments: { date: r.d },
            metrics: { impressions: String(r.clicks * 9), clicks: String(r.clicks), costMicros: micros(r.cost), conversions: r.conv }
          }))
        );
    case 'terms_pmax':
      return live
        .filter((c) => c.type === 'PERFORMANCE_MAX')
        .flatMap((c) =>
          (termDays(acc, c, String(p.from), String(p.to), now) as unknown as Raw[]).map((r) => ({
            campaignSearchTermView: { searchTerm: r.t },
            campaign: { id: c.id },
            segments: { date: r.d },
            metrics: { impressions: String(r.clicks * 9), clicks: String(r.clicks), costMicros: micros(r.cost), conversions: r.conv }
          }))
        );
    case 'terms_match_source':
      return live
        .filter((c) => c.type === 'SEARCH')
        .flatMap((c) =>
          (SIM_TERMS[c.id] ?? []).map(([t], i) => ({
            searchTermView: { searchTerm: t },
            campaign: { id: c.id },
            segments: { searchTermMatchSource: (c.id === '5500001' || c.id === '1100001') && i % 3 === 2 ? 'AI_MAX_KEYWORDLESS' : 'ADVERTISER_PROVIDED_KEYWORD' },
            metrics: { clicks: '10', costMicros: micros(10) }
          }))
        );
    case 'terms_keywords':
      return live.flatMap((c) => (SIM_KEYWORDS[c.id] ?? []).map(([text, matchType]) => ({ campaign: { id: c.id }, adGroup: { id: `${c.id}1` }, adGroupCriterion: { keyword: { text, matchType } } })));
    default:
      return null;
  }
}

/** Respuesta simulada a una consulta, con la forma de la API. Determinista; nunca sale a internet. */
/**
 * Mejora D2: un error de Google simulado (el cliente lo traduce con `translateApiError`, como uno real). Clase propia y no
 * `AdsApiError` para no importar client.ts desde aquí (client.ts importa este archivo).
 */
export class SimApiFailure extends Error {
  constructor(
    public readonly status: number,
    public readonly body: unknown
  ) {
    super('SIM: error de Google simulado');
    this.name = 'SimApiFailure';
  }
}

/**
 * Mejora D2: campos que el simulador «no reconoce», para probar la rama de error de la sonda de compatibilidad y la
 * variante de respaldo: en el simulador las fechas de la campaña solo existen como `start_date_time` / `end_date_time`
 * (cuál vale en la API real está sin verificar; esto NO afirma que sea así en v26).
 */
export const SIM_UNRECOGNIZED_FIELDS = ['campaign.start_date', 'campaign.end_date'];

function simUnrecognizedField(gaql: string): string | null {
  // El nombre exacto: `campaign.start_date` sí, `campaign.start_date_time` no.
  for (const f of SIM_UNRECOGNIZED_FIELDS) if (new RegExp(`${f.replace(/\./g, '\\.')}(?![\\w.])`).test(gaql)) return f;
  return null;
}

export function simQuery(customerId: string, query: AdsQuery, now: Date = new Date()): ApiRow[] {
  const bad = simUnrecognizedField(query.gaql);
  if (bad) {
    throw new SimApiFailure(400, {
      error: {
        code: 400,
        message: 'Request contains an invalid argument.',
        status: 'INVALID_ARGUMENT',
        details: [{ errors: [{ errorCode: { queryError: 'UNRECOGNIZED_FIELD' }, message: `Unrecognized field in the query: '${bad}'.` }] }]
      }
    });
  }
  if (query.key === 'customer_clients' && query.params.tree) return simCustomerTree(customerId);
  if (customerId === SIM_MCC) {
    if (query.key !== 'customer_clients') return [];
    return [
      { customerClient: { id: SIM_MCC, descriptiveName: 'SIM · MCC de la agencia', currencyCode: 'EUR', timeZone: TZ, status: 'ENABLED', manager: true, testAccount: false, level: '0' } },
      ...allAccounts().map((a) => ({ customerClient: { id: a.id, descriptiveName: a.name, currencyCode: 'EUR', timeZone: TZ, status: a.status, manager: false, testAccount: false, level: '1' } })),
      { customerClient: { id: '9990000099', descriptiveName: 'SIM · Sub-MCC', currencyCode: 'EUR', timeZone: TZ, status: 'ENABLED', manager: true, testAccount: false, level: '1' } },
      { customerClient: { id: '9990000098', descriptiveName: 'SIM · Cuenta de prueba', currencyCode: 'EUR', timeZone: TZ, status: 'ENABLED', manager: false, testAccount: true, level: '1' } }
    ];
  }
  const acc = allAccounts().find((a) => a.id === customerId);
  return acc ? rowsFor(acc, query, now) : [];
}

// --- Paso 5: lo que no se ve desde las métricas de campaña (diseño §15.6) ----------------------------------------------
//
// Un caso de cada cosa. Clínica: llamadas a cero desde hace 9 días con los formularios normales (LLA-03) y leads de una
// campaña que no es de la cuenta (EST-12). Fontanería: el CRM sigue recibiendo los formularios que la etiqueta ya no cuenta
// (firma a de la medición rota) y formularios de Google (MED-13). Abogados: desde hace 14 días se pierden más de la mitad
// de las llamadas (LLA-01, NEG-03) y una campaña nueva no arranca (EST-11). Reformas: al CRM no llega ningún lead desde
// hace 4 días y Google Ads sí los cuenta (MED-17, firma b). Academia: cierre de Navidad con los anuncios activos (EST-10;
// sus alarmas callan) y el formulario de su página de búsqueda desaparecido (MED-18).

const SIM_LOCAL = (day: string, hour: number, min: number) => `${day} ${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:00`;

function signalRows(acc: SimAccount, query: AdsQuery, now: Date): ApiRow[] | null {
  const today = zonedParts(now, TZ).date;
  const p = query.params;
  const from = String(p.from ?? '').slice(0, 10);
  const to = String(p.to ?? '').slice(0, 10);
  const days = from && to ? eachDay(from, to < today ? to : addDays(today, -1)) : [];
  switch (query.key) {
    case 'signal_calls': {
      const out: ApiRow[] = [];
      for (const c of acc.campaigns.filter((x) => x.type === 'SEARCH')) {
        for (const d of days) {
          const m = fullDay(acc, c, d, today);
          if (!m) continue;
          if (acc.callsStoppedDaysAgo !== undefined && d >= addDays(today, -acc.callsStoppedDaysAgo)) continue;
          const rnd = seeded('llamadas', acc.id, c.id, d);
          const n = poisson(m.clicks * 0.08, rnd);
          const missRate = acc.missedCallsDaysAgo !== undefined && d >= addDays(today, -acc.missedCallsDaysAgo) ? 0.6 : 0.1;
          for (let i = 0; i < n; i++) {
            const hour = c.weekdaysOnly ? 9 + Math.floor(rnd() * 10) : 8 + Math.floor(rnd() * 13);
            const missed = rnd() < missRate;
            out.push({ callView: { callStatus: missed ? 'MISSED' : 'RECEIVED', callDurationSeconds: missed ? '0' : String(20 + Math.floor(rnd() * 280)), startCallDateTime: SIM_LOCAL(d, hour, Math.floor(rnd() * 60)) }, campaign: { id: c.id } });
          }
        }
      }
      return out;
    }
    case 'signal_lead_forms': {
      if (!acc.leadFormsPerDay) return [];
      const c = acc.campaigns[0];
      const out: ApiRow[] = [];
      for (const d of days) {
        const rnd = seeded('formularios_google', acc.id, d);
        const n = poisson(acc.leadFormsPerDay, rnd);
        for (let i = 0; i < n; i++) out.push({ leadFormSubmissionData: { submissionDateTime: SIM_LOCAL(d, 9 + Math.floor(rnd() * 10), Math.floor(rnd() * 60)), campaign: `customers/${acc.id}/campaigns/${c.id}` } });
      }
      return out;
    }
    default:
      return null;
  }
}

/** Leads simulados del CRM de una cuenta (las simuladas nunca se vinculan a clientes ni leen el CRM real). */
export function simCrm(customerId: string, now: Date = new Date()): { dataFrom: string; completeThrough: string; days: { day: string; total: number; paid: number; google: number }[]; utmCampaigns: { name: string; n: number }[] } | null {
  const acc = allAccounts().find((a) => a.id === customerId);
  if (!acc) return null;
  const today = zonedParts(now, TZ).date;
  const dataFrom = addDays(today, -130);
  const days: { day: string; total: number; paid: number; google: number }[] = [];
  const foreign = new Map<string, number>();
  for (const d of eachDay(dataFrom, addDays(today, -1))) {
    if (acc.crmBrokenDaysAgo !== undefined && d >= addDays(today, -acc.crmBrokenDaysAgo)) {
      days.push({ day: d, total: 0, paid: 0, google: 0 });
      continue;
    }
    const rnd = seeded('crm', acc.id, d);
    let forms = 0;
    for (const c of acc.campaigns) forms += fullDay(acc, c, d, today)?.realForm ?? 0;
    // Casi todos los formularios de los anuncios llegan (alguno sin UTM cae en «otros»); y los de los otros canales.
    const google = forms - (forms > 0 && rnd() < 0.15 ? 1 : 0);
    const organic = poisson(1.2, rnd);
    const direct = poisson(0.3, rnd);
    let extra = 0;
    if (acc.foreignUtmCampaign && d >= addDays(today, -20)) {
      extra = poisson(0.35, rnd);
      if (extra) foreign.set(acc.foreignUtmCampaign, (foreign.get(acc.foreignUtmCampaign) ?? 0) + extra);
    }
    days.push({ day: d, total: forms + organic + direct + extra, paid: google + extra, google: google + extra });
  }
  return { dataFrom, completeThrough: addDays(today, -1), days, utmCampaigns: [...foreign].map(([name, n]) => ({ name, n })) };
}

/** Cierre que se siembra en modo simulado (EST-10), en días desde hoy. */
export function simClosure(customerId: string): { fromDays: number; toDays: number; reason: string } | null {
  return allAccounts().find((a) => a.id === customerId)?.closure ?? null;
}

/** HTML simulado de una página de destino (MED-18). `past`: antes del escenario (el formulario aún estaba). */
export function simLandingHtml(url: string, past = false): string {
  const m = url.match(/^https?:\/\/sim(\d)\.example(\/[^?#]*)?/);
  const acc = m ? ACCOUNTS.find((a) => a.id === `999000000${m[1]}`) : undefined;
  const path = m?.[2] ?? '/';
  const gone = !past && acc?.formGonePath !== undefined && path === acc.formGonePath;
  const form =
    acc?.id === '9990000001'
      ? '<iframe src="https://api.leadconnectorhq.com/widget/form/sim-clinica" title="Formulario"></iframe>'
      : '<form action="/enviar" method="post"><input name="nombre" required><input type="tel" name="telefono" required><textarea name="mensaje"></textarea><input type="hidden" name="origen" value="ads"><button type="submit">Enviar</button></form>';
  // Mejora N3: contenedor de etiquetas simulado; en el escenario «tagGone» ya no está (ahora), pero sí estaba (pasado).
  const gtm = acc && !(acc.tagGone && !past) ? `<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-SIM000${acc.id.slice(-1)}"></script>` : '';
  return `<!doctype html><html lang="es"><head><title>${acc?.name ?? 'SIM'}</title>${gtm}</head><body><h1>${acc?.name ?? 'SIM'}</h1><p>Página simulada.</p>${gone ? '<p>Llámanos o escríbenos.</p>' : form}<a href="tel:+34900000000">Llamar</a></body></html>`;
}

// --- Paso 7: acuerdo de objetivos simulado (las cuentas simuladas no tienen cliente, así que su acuerdo vive aquí) ------
// Clínica: acordado con economía por servicio, capacidad y cierre en Navidad. Fontanería: acordado hace más de 6 meses
// (disparador de revisión). Abogados: provisional de hace 100 días (disparador de 90 días). Reformas: sin acuerdo.
// Academia: acordado con datos «supuesto de sector».
export type SimAgreement = { kind: 'acordado' | 'provisional'; daysAgo: number; cplMax?: number; budgetUsual?: number; form: Record<string, unknown> | null };
const svc = (name: string, ticket: number, margin: number, closeRate: number, recurrence: number, share: number, capacityPerWeek: number | null, q: 'crm' | 'cliente' | 'sector') => ({
  name,
  ticket,
  margin,
  closeRate,
  recurrence,
  share,
  capacityPerWeek,
  quality: { ticket: q, margin: q, closeRate: q, recurrence: q }
});
const simForm = (f: Record<string, unknown>) => ({
  outcome: 'leads',
  leadType: 'bruto',
  investShareQuality: 'cliente',
  calendar: [],
  validLead: 'Formulario o llamada de más de 30 s de alguien que pide el servicio.',
  qualifiedLead: '',
  whoMarks: 'El cliente, en la lista semanal',
  rulesNoHace: '',
  rulesNoTocar: '',
  rulesSeparaciones: '',
  notes: 'Acuerdo simulado (modo SIM): no corresponde a ningún cliente real.',
  ...f
});
export const SIM_AGREEMENTS: Record<string, SimAgreement> = {
  '9990000001': {
    kind: 'acordado',
    daysAgo: 120,
    form: simForm({
      outcome: 'citas',
      services: [svc('Implantes', 2500, 0.45, 0.25, 1, 0.6, 8, 'cliente'), svc('Ortodoncia', 3000, 0.4, 0.2, 1, 0.4, 4, 'cliente')],
      investShare: 0.15,
      agencyFeeMonthly: 300,
      budgetMin: 1800,
      budgetUsual: 2100,
      budgetMax: 2500,
      capacityPerWeek: 12,
      calendar: [{ from: '2026-12-24', to: '2026-12-26', kind: 'cierre', note: 'Navidad' }, { from: '2027-08-01', to: '2027-08-31', kind: 'cierre', note: 'Vacaciones de agosto' }],
      rulesNoHace: 'Blanqueamiento',
      rulesNoTocar: 'Campaña de marca',
      agreedWith: 'Gerente de la clínica (simulado)'
    })
  },
  '9990000002': {
    kind: 'acordado',
    daysAgo: 200,
    form: simForm({
      services: [svc('Urgencias', 180, 0.5, 0.6, 1.2, 0.7, 30, 'crm'), svc('Reformas de baño', 4500, 0.3, 0.15, 1, 0.3, 5, 'cliente')],
      investShare: 0.25,
      investShareQuality: 'cliente',
      agencyFeeMonthly: 250,
      budgetMin: 2300,
      budgetUsual: 2600,
      budgetMax: 3000,
      capacityPerWeek: 40,
      rulesNoHace: 'Calderas, electricidad',
      agreedWith: 'Dueño (simulado)'
    })
  },
  '9990000003': { kind: 'provisional', daysAgo: 100, cplMax: 45, budgetUsual: 1650, form: null },
  '9990000005': {
    kind: 'acordado',
    daysAgo: 30,
    form: simForm({
      outcome: 'leads_cualificados',
      leadType: 'cualificado',
      services: [svc('Inglés adultos', 600, 0.6, 0.35, 2, 0.6, 10, 'sector'), svc('Inglés niños', 900, 0.55, 0.4, 2.5, 0.4, 8, 'sector')],
      investShare: 0.12,
      investShareQuality: 'sector',
      agencyFeeMonthly: 150,
      budgetMin: 350,
      budgetUsual: 450,
      budgetMax: 600,
      capacityPerWeek: 15,
      calendar: [{ from: '2027-07-15', to: '2027-08-31', kind: 'cierre', note: 'Verano' }, { from: '2027-09-01', to: '2027-09-30', kind: 'pico', note: 'Matrícula' }],
      agreedWith: 'Directora (simulado)'
    })
  }
};
// --- Escritura (paquete C): estado simulado en memoria del proceso ------------------------------------------------------
// `simMutate` aplica las operaciones permitidas sobre un estado en memoria (listas, vínculos, negativas y estado de las
// campañas) y las lecturas `write_*` responden desde ese estado: así deshacer, «¿sigue existiendo?» y «¿la tocó alguien?»
// se ejercitan igual que con Google. Nunca sale a internet. `validateOnly` no cambia nada.

type SimWriteState = { seq: number; sets: Map<string, { name: string }>; links: Map<string, { campaign: string; sharedSet: string }>; criteria: Map<string, { text: string; matchType: string }>; status: Map<string, string>; changes: { campaign: string; at: string; userEmail: string | null; clientType: string }[] };
const GW = globalThis as unknown as { __kijuAdsSimWrites?: Map<string, SimWriteState> };
/** Correo con el que el modo simulado firma sus cambios en el historial simulado. */
export const SIM_WRITE_EMAIL = 'escritura@sim.kijutech.invalid';
const simNowLocal = () => zonedParts(new Date(), TZ);
const localStamp = () => {
  const z = simNowLocal();
  return `${z.date} ${String(z.hour).padStart(2, '0')}:${String(z.minute).padStart(2, '0')}:00`;
};

function simWriteState(customerId: string): SimWriteState {
  const all = (GW.__kijuAdsSimWrites ??= new Map());
  let s = all.get(customerId);
  if (!s) all.set(customerId, (s = { seq: 1000, sets: new Map(), links: new Map(), criteria: new Map(), status: new Map(), changes: [] }));
  return s;
}

/** Para pruebas: simula que una persona cambió el estado de una campaña (sale en el historial con su correo). */
export function simTouchCampaign(customerId: string, campaignId: string, status: string, userEmail: string): void {
  const s = simWriteState(customerId);
  s.status.set(campaignId, status);
  s.changes.push({ campaign: campaignId, at: localStamp(), userEmail, clientType: 'GOOGLE_ADS_WEB_CLIENT' });
}

/** Para pruebas: borra el estado simulado de escritura. */
export function simResetWrites(): void {
  GW.__kijuAdsSimWrites?.clear();
}

export function simMutate(customerId: string, operations: Record<string, unknown>[], validateOnly: boolean): { resourceName: string }[] {
  const s = simWriteState(customerId);
  const temp = new Map<string, string>();
  const out: { resourceName: string }[] = [];
  for (const op of operations) {
    const [type] = Object.keys(op);
    const body = op[type] as Record<string, unknown>;
    if (type === 'sharedSetOperation') {
      const c = body.create as Record<string, unknown>;
      const id = `customers/${customerId}/sharedSets/${++s.seq}`;
      temp.set(String(c.resourceName), id);
      if (!validateOnly) s.sets.set(id, { name: String(c.name) });
      out.push({ resourceName: id });
    } else if (type === 'campaignSharedSetOperation') {
      const c = body.create as Record<string, unknown>;
      const set = temp.get(String(c.sharedSet)) ?? String(c.sharedSet);
      const id = `customers/${customerId}/campaignSharedSets/${String(c.campaign).split('/').pop()}~${set.split('/').pop()}`;
      if (!validateOnly) s.links.set(id, { campaign: String(c.campaign), sharedSet: set });
      out.push({ resourceName: id });
    } else if (type === 'sharedCriterionOperation') {
      if (typeof body.remove === 'string') {
        if (!s.criteria.has(body.remove)) throw new Error(`SIM: no existe ${body.remove}`);
        if (!validateOnly) s.criteria.delete(body.remove);
        out.push({ resourceName: body.remove });
        continue;
      }
      const c = body.create as Record<string, unknown>;
      const set = temp.get(String(c.sharedSet)) ?? String(c.sharedSet);
      if (!s.sets.has(set) && !temp.has(String(c.sharedSet))) throw new Error(`SIM: no existe ${set}`);
      const kw = c.keyword as { text: string; matchType: string };
      const id = `customers/${customerId}/sharedCriteria/${set.split('/').pop()}~${++s.seq}`;
      if (!validateOnly) s.criteria.set(id, { text: kw.text, matchType: kw.matchType });
      out.push({ resourceName: id });
    } else if (type === 'campaignOperation') {
      const u = body.update as Record<string, unknown>;
      const campId = String(u.resourceName).split('/').pop()!;
      if (!validateOnly) {
        s.status.set(campId, String(u.status));
        s.changes.push({ campaign: campId, at: localStamp(), userEmail: SIM_WRITE_EMAIL, clientType: 'GOOGLE_ADS_API' });
      }
      out.push({ resourceName: String(u.resourceName) });
    }
  }
  return out;
}

function writeRows(acc: SimAccount, query: AdsQuery): ApiRow[] | null {
  const s = simWriteState(acc.id);
  const p = query.params;
  const inList = (v: string, list: unknown) => String(list ?? '').split(',').includes(v);
  switch (query.key) {
    case 'write_campaigns':
      return acc.campaigns
        .filter((c) => inList(c.id, p.campaignIds))
        .map((c) => ({ campaign: { id: c.id, name: c.name, status: s.status.get(c.id) ?? (c.removedDaysAgo !== undefined ? 'REMOVED' : 'ENABLED'), advertisingChannelType: c.type } }));
    case 'write_campaign_changes':
      return s.changes.filter((c) => c.campaign === String(p.campaignId) && c.at >= String(p.from)).map((c) => ({ changeEvent: { changeDateTime: c.at, userEmail: c.userEmail, clientType: c.clientType, changeResourceType: 'CAMPAIGN', changedFields: 'status' } }));
    case 'write_shared_sets':
      return [...s.sets].filter(([id]) => inList(id, p.list)).map(([id, v]) => ({ sharedSet: { resourceName: id, name: v.name, status: 'ENABLED', type: 'NEGATIVE_KEYWORDS' } }));
    case 'write_campaign_shared_sets':
      return [...s.links].filter(([, v]) => inList(v.sharedSet, p.list)).map(([id, v]) => ({ campaignSharedSet: { resourceName: id, campaign: v.campaign, sharedSet: v.sharedSet, status: 'ENABLED' } }));
    case 'write_shared_criteria':
      return [...s.criteria].filter(([id]) => inList(id, p.list)).map(([id, v]) => ({ sharedCriterion: { resourceName: id, keyword: v } }));
    case 'write_negative_lists':
      return [...s.sets.keys()].map((id) => ({ sharedSet: { resourceName: id } }));
    case 'write_ad_urls':
      return acc.campaigns.filter((c) => c.id === String(p.campaignId)).map((c) => ({ campaign: { id: c.id }, adGroupAd: { ad: { finalUrls: [`https://sim${acc.id.slice(-1)}.example/${c.id}?utm_source=google&utm_medium=cpc`] } } }));
    default:
      return null;
  }
}

// --- Conexión OAuth simulada (30 nov 2026; diseño «Conexión OAuth y bloqueo de escrituras») -----------------------------
// El correo simulado ve: la MCC simulada (con todas sus cuentas, la sub-MCC y una cuenta CANCELADA que no se ofrece), la
// sub-MCC directamente (con la segunda cuenta debajo: dos rutas posibles) y la primera cuenta directamente (también dos
// rutas). Nada sale a internet. `simDenyLogin` hace que Google diga «sin permiso» por una MCC concreta (la herramienta
// prueba la ruta siguiente y la recuerda).

/** Correo que «conecta» en el modo simulado. */
export const SIM_OAUTH_EMAIL = 'enric@sim.kijutech.invalid';
export const SIM_SUB_MCC = '9990000099';
export const SIM_CANCELED_ACCOUNT = '9990000097';

/** `customers:listAccessibleCustomers` simulado: las cuentas a las que el correo tiene acceso directo. */
export function simAccessibleCustomers(): string[] {
  return [SIM_MCC, SIM_SUB_MCC, allAccounts()[0].id];
}

function simCustomerTree(customerId: string): ApiRow[] {
  const row = (id: string, name: string, status: string, manager: boolean, level: number, test = false) => ({ customerClient: { id, descriptiveName: name, currencyCode: 'EUR', timeZone: TZ, status, manager, testAccount: test, level: String(level) } });
  if (customerId === SIM_MCC)
    return [
      row(SIM_MCC, 'SIM · MCC de la agencia', 'ENABLED', true, 0),
      ...allAccounts().map((a) => row(a.id, a.name, a.status, false, 1)),
      row(SIM_SUB_MCC, 'SIM · Sub-MCC', 'ENABLED', true, 1),
      row('9990000098', 'SIM · Cuenta de prueba', 'ENABLED', false, 1, true),
      row(SIM_CANCELED_ACCOUNT, 'SIM · Cuenta cancelada', 'CANCELED', false, 1)
    ];
  if (customerId === SIM_SUB_MCC) {
    const second = allAccounts()[1];
    return [row(SIM_SUB_MCC, 'SIM · Sub-MCC', 'ENABLED', true, 0), row(second.id, second.name, second.status, false, 1)];
  }
  const acc = allAccounts().find((a) => a.id === customerId);
  return acc ? [row(acc.id, acc.name, acc.status, false, 0)] : [];
}

const GD = globalThis as unknown as { __kijuAdsSimDenied?: Set<string> };
/** Para pruebas: Google dirá «sin permiso» a toda consulta que entre por esa MCC (null = ninguna). */
export function simDenyLogin(loginCustomerId: string | null): void {
  if (loginCustomerId) (GD.__kijuAdsSimDenied ??= new Set()).add(loginCustomerId);
  else GD.__kijuAdsSimDenied?.clear();
}
export function simLoginDenied(loginCustomerId: string): boolean {
  return Boolean(GD.__kijuAdsSimDenied?.has(loginCustomerId));
}
/** Error con la forma de Google para una MCC sin permiso. */
export function simPermissionDenied(): SimApiFailure {
  return new SimApiFailure(403, { error: { code: 403, message: "The caller does not have permission", status: 'PERMISSION_DENIED', details: [{ errors: [{ errorCode: { authorizationError: 'USER_PERMISSION_DENIED' }, message: "User doesn't have permission to access customer." }] }] } });
}
