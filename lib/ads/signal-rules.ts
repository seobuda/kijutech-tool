// Módulo Google Ads · reglas puras del paso 5: lo que no se ve desde las métricas de campaña (sin base de datos ni red;
// pruebas en tests/ads-senales.test.ts). Diseño: docs/ads/DISENO-TECNICO-ADS.md §15. Investigación: 3.B (MED-02, MED-03,
// MED-08, MED-13, MED-16 a 18), 3.C (LLA-01, LLA-03), 2.3 (NEG-03, EST-10), 3.L (EST-11, EST-12), 4.2 (las tres firmas) y
// 4.8 (casos de oro, APR-06).
//
// Hallazgos visibles (lista cerrada de 15, no crece): 5 «el lead no llega» (lead_no_llega), 7 «llamadas a cero o que nadie
// coge» (llamadas), 14 «lanzamiento que no arranca» (lanzamiento) y, dentro de los que ya existían, 6 «cierre del cliente
// sin pausar» (pausado_aportaba), 3 «formulario caído» (landing_caida) y 12 con la firma (a) del CRM (medicion_rota).
//
// MED-00: sin CRM con datos al día, lo que depende de él dice «sin comprobar», nunca «bien» ni «roto».
import { addDays, daysBetween } from '@/lib/ads/rules';
import {
  campaignActiveOn,
  cname,
  convDay,
  dayValue,
  draft,
  estimateKInfo,
  hourSum,
  isCallAction,
  kText,
  money,
  nbZeroRunProbability,
  pctText,
  round2,
  ruleDefs,
  servesOnDay,
  weekdayOf,
  type AccountInput,
  type ActionIn,
  type FindingDraft,
  type FindingKind,
  type RuleDef,
  type RuleResult
} from '@/lib/ads/finding-rules';

// --- Tipos de entrada (los rellena lib/ads/signals.ts) -----------------------------------------------------------------

/** Leads del CRM de un día (hora de Madrid): todos los canales, los de anuncios y los de anuncios de Google. */
export type LeadDayIn = { day: string; total: number; paid: number; google: number };
export type CrmHealth = 'sana' | 'atrasada' | 'caida';
export type CrmIn = {
  provider: 'gohighlevel' | 'simulado';
  health: CrmHealth;
  lastOkAt: Date | null;
  lastError: string | null;
  /** Primer día con datos (la conexión no trae lo anterior) y último día completo (el anterior a la última descarga). */
  dataFrom: string | null;
  completeThrough: string | null;
  days: LeadDayIn[];
};
/** Llamadas de los anuncios (detalle de llamadas de Google Ads [por comprobar en v26]), agregadas por día, hora y estado. */
export type CallRowIn = { day: string; hour: number; campaignNativeId: string | null; status: 'atendida' | 'perdida'; n: number; long: number; durSum: number };
export type CallsIn = { ok: boolean; error: string | null; syncedAt: Date | null; from: string | null; to: string | null; rows: CallRowIn[] };
export type LeadFormsIn = { ok: boolean; error: string | null; syncedAt: Date | null; rows: { day: string; campaignNativeId: string | null; n: number }[] };
export type ClosurePlan = 'pausar' | 'solo_formulario' | 'seguir';
export type ClosureIn = { id: string; startsOn: string; endsOn: string; reason: string; plan: ClosurePlan };

// --- Utilidades -------------------------------------------------------------------------------------------------------

/** P(X ≤ c) de una Poisson de media λ. */
export function poissonCdf(c: number, lambda: number): number {
  if (lambda <= 0) return 1;
  let term = Math.exp(-lambda);
  let sum = term;
  for (let k = 1; k <= c; k++) {
    term *= lambda / k;
    sum += term;
  }
  return Math.min(1, sum);
}

const FORM_CATEGORIES = new Set(['SUBMIT_LEAD_FORM', 'REQUEST_QUOTE', 'BOOK_APPOINTMENT', 'SIGNUP', 'CONTACT_FORM']);
/** ¿Acción de formulario de la web? (la que se compara con los leads del CRM). */
export function isFormAction(x: Pick<ActionIn, 'category' | 'type' | 'name'>): boolean {
  if (isCallAction(x)) return false;
  if (x.category && FORM_CATEGORIES.has(x.category)) return true;
  return x.type === 'WEBPAGE' && /formulario|form|contacto|presupuesto/i.test(String(x.name ?? ''));
}

const primaryActions = (a: AccountInput, pick: (x: ActionIn) => boolean) => a.actions.filter((x) => x.primaryForGoal && x.includeInConversions !== false && x.status !== 'REMOVED' && pick(x));

function convByDay(a: AccountInput, actions: ActionIn[]): Map<string, number> {
  const set = new Set(actions.map((x) => x.resourceName));
  const m = new Map<string, number>();
  for (const c of a.conversions) if (set.has(c.conversionAction)) m.set(c.day, (m.get(c.day) ?? 0) + c.conversionsByConvDate);
  return m;
}

function clicksByDay(a: AccountInput): Map<string, number> {
  const m = new Map<string, number>();
  for (const d of a.daily) m.set(d.day, (m.get(d.day) ?? 0) + d.clicks);
  return m;
}

const fmtDay = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;

/** Cierre que silencia alarmas hoy: del primer día al siguiente al último (el día de vuelta aún arranca). */
export function activeClosure(a: Pick<AccountInput, 'closures' | 'today'>): ClosureIn | null {
  return (a.closures ?? []).find((c) => c.plan !== 'seguir' && c.startsOn <= a.today && a.today <= addDays(c.endsOn, 1)) ?? null;
}

/**
 * Mejora D1: media de cada día de la semana (0 = domingo) en los días de la base. Un día de la semana sin ningún día en
 * la base toma la media plana `fallback`.
 */
export function weekdayMeans(days: string[], value: (d: string) => number, fallback: number): number[] {
  const sum = [0, 0, 0, 0, 0, 0, 0];
  const n = [0, 0, 0, 0, 0, 0, 0];
  for (const d of days) {
    const w = weekdayOf(d);
    sum[w] += value(d);
    n[w]++;
  }
  return sum.map((s, w) => (n[w] ? s / n[w] : fallback));
}

// --- Regla 5: el lead no llega al cliente (MED-17, MED-02, MED-03 firmas b y c) ----------------------------------------

/**
 * 1. Latido de todos los canales (MED-17): días seguidos hasta el último completo del CRM sin NINGÚN lead, frente a su
 *    ritmo de las 8 semanas anteriores (binomial negativa con k de sus propios días). Si en esos días Google Ads sí contó
 *    formularios, la entrega está rota (firma b): interrupción. Si tampoco, el formulario o la web (firma c).
 * 2. Conciliación de lo de Google (MED-02): 7 días de formularios contados por Google Ads frente a los leads de anuncios
 *    de Google que llegan al CRM, con la proporción de sus 8 semanas anteriores. Prueba de recuento (Poisson), no un
 *    cociente fijo: con pocos leads, 12 frente a 10 no es señal.
 * «Ads < CRM» no es este hallazgo: es consentimiento o etiqueta y se dice en el motivo.
 * R9 · D1: en tiendas se conserva todo lo que se basa en datos (CRM, conversiones guardadas de Google Ads, estadística y
 * conciliación). Solo se quitan las inferencias sobre un formulario físico ausente o roto: el latido usa un título y una
 * recomendación neutros (CRM e integración), `data.branch: 'crm'` y el mismo causeKey (mismo episodio).
 * Lo mismo en una cuenta sin tipo cuando ninguna de sus páginas ha tenido nunca un formulario visto: no se afirma nada
 * sobre un formulario que no consta. Solo cambian textos y rama; estadística, datos y conciliación son los mismos.
 */
export function ruleLeadDelivery(a: AccountInput): RuleResult {
  const crm = a.crm;
  if (!crm) return { outcome: 'no_comprobado', reason: 'sin CRM conectado (GoHighLevel en la ficha del cliente): no se puede saber si el lead llega', findings: [], dataThrough: null };
  if (crm.health !== 'sana') return { outcome: 'no_comprobado', reason: `CRM ${crm.health === 'caida' ? 'caído' : 'atrasado'}${crm.lastError ? `: ${crm.lastError.slice(0, 120)}` : ''}`, findings: [], dataThrough: null };
  const yesterday = addDays(a.today, -1);
  const through = crm.completeThrough && crm.completeThrough < yesterday ? crm.completeThrough : yesterday;
  if (!crm.completeThrough || daysBetween(through, yesterday) > 1) return { outcome: 'no_comprobado', reason: 'el CRM aún no tiene completos los últimos días', findings: [], dataThrough: null };
  if (!crm.dataFrom) return { outcome: 'no_comprobado', reason: 'el CRM aún no tiene datos', findings: [], dataThrough: null };
  const missingDays: string[] = [];
  const leads = new Map(crm.days.map((d) => [d.day, d]));
  const all = (d: string) => leads.get(d)?.total ?? 0;
  const google = (d: string) => leads.get(d)?.google ?? 0;
  const forms = primaryActions(a, isFormAction);
  const adsForms = convByDay(a, forms);
  const ads = (d: string) => adsForms.get(d) ?? 0;
  const findings: FindingDraft[] = [];
  const notes: string[] = [];
  const store = a.accountType === 'tienda';
  // Textos neutros (CRM e integración): tienda siempre; sin tipo, si no hay ningún formulario visto antes.
  const neutral = store || (a.accountType !== 'contactos' && !a.landing.some((l) => Boolean(l.formSeenAt)));
  // Causas que esta vez no se pudieron afirmar: su hallazgo vivo no se resuelve a ciegas (revisor, 29 nov).
  const unchecked: string[] = [];

  // 1. Latido de todos los canales.
  let run = 0;
  for (let d = through; run < 60 && d >= crm.dataFrom && all(d) === 0; d = addDays(d, -1)) run++;
  const runFrom = addDays(through, -(run - 1));
  const baseTo = addDays(runFrom, -1);
  const baseFrom = addDays(baseTo, -55) < crm.dataFrom ? crm.dataFrom : addDays(baseTo, -55);
  const baseDays: string[] = [];
  for (let d = baseFrom; d <= baseTo; d = addDays(d, 1)) baseDays.push(d);
  const baseTotal = baseDays.reduce((s, d) => s + all(d), 0);
  const rate = baseDays.length ? baseTotal / baseDays.length : 0;
  let heartbeat = false;
  if (run >= 2 && baseDays.length >= 14 && baseTotal >= a.t.leadsMinBase) {
    // Mejora D1: la esperanza de cada día es la media de SU día de la semana (un negocio sin leads en fin de semana no
    // infla la dispersión ni hace raro un domingo a cero) y la racha se prueba día a día.
    const byWd = weekdayMeans(baseDays, all, rate);
    const eOf = (d: string) => byWd[weekdayOf(d)];
    const ki = estimateKInfo(baseDays.map((d) => ({ x: all(d), e: eOf(d) })), a.t.medicionKDefecto);
    const runDays: string[] = [];
    for (let d = runFrom; d <= through; d = addDays(d, 1)) runDays.push(d);
    const expectedRun = runDays.reduce((s, d) => s + eOf(d), 0);
    const p0 = nbZeroRunProbability(runDays.map((d) => ({ e: eOf(d) })), ki.k);
    if (p0 < a.t.leadsAlfa) {
      heartbeat = true;
      let adsRun = 0;
      let adsCovered = true;
      for (let d = runFrom; d <= through; d = addDays(d, 1)) {
        if (!a.covered.has(d)) adsCovered = false;
        adsRun += ads(d);
      }
      const formsOk = forms.length > 0 && adsRun >= 1;
      // D1 · R9: solo evidencia de formulario elegible. Tienda: ninguna. Desconocido: solo con formulario visto antes.
      // «No comprobable» no es un formulario visto ni una ausencia.
      const formChecks = store
        ? []
        : a.landing.filter((l) => l.cost7d > 0 && l.formStatus && l.formStatus !== 'no_comprobable' && (a.accountType === 'contactos' || Boolean(l.formSeenAt)));
      const noForm = formChecks.filter((l) => l.formStatus === 'sin_formulario');
      findings.push(
        draft({
          kind: 'lead_no_llega',
          scope: 'cuenta',
          campaignNativeId: null,
          causeKey: `entrega:${a.accountId}:latido`,
          channel: 'interrupcion',
          severity: 'alta',
          title: neutral
            ? `El CRM no recibe ningún lead desde el ${fmtDay(runFrom)} (${run} días seguidos)`
            : formsOk
              ? `El lead no llega: Google Ads contó ${Math.round(adsRun)} formulario${adsRun >= 2 ? 's' : ''} y al CRM no ha llegado ninguno en ${run} días`
              : `Ni el CRM ni Google Ads reciben formularios desde el ${fmtDay(runFrom)}: el formulario o la web pueden estar rotos`,
          lines: [
            `Ningún lead de ningún canal (anuncios, orgánico, directo) en el CRM del ${runFrom} al ${through}.`,
            `Lo normal en sus 8 semanas anteriores: ${rate.toFixed(1)} al día (${expectedRun.toFixed(1)} esperados en estos ${run} días según su día de la semana); probabilidad de ${run} días a cero en una web sana: ${pctText(p0)} (binomial negativa día a día, ${kText(ki)}).`,
            ...(neutral
              ? [
                  ...(forms.length ? [`Google Ads contó ${Math.round(adsRun)} conversiones de contacto en esos días${adsCovered ? '' : ' (faltan días completos de Google Ads)'}.`] : []),
                  'Revisa la conexión con el CRM (integración o webhook) y el correo de avisos (spam) antes de tocar las campañas.'
                ]
              : [
                  formsOk
                    ? 'Firma (b), entrega: el formulario envía (Google lo cuenta) pero el lead no llega. Mira primero el webhook o la integración con el CRM y el correo de avisos (spam): es un lead pagado que el cliente no ha visto.'
                    : forms.length
                      ? `Firma (c): Google Ads tampoco contó formularios${adsCovered ? '' : ' (faltan días completos de Google Ads)'}. Prueba el formulario tú mismo y mira las llamadas: si también caen, es la web.`
                      : 'La cuenta no mide formularios en Google Ads: no se puede separar entrega de formulario roto. Prueba el formulario tú mismo.'
                ]),
            ...(noForm.length ? [`La prueba sin envío no encuentra formulario en ${noForm.length} página${noForm.length > 1 ? 's' : ''} con gasto (mira «página de destino caída»).`] : formChecks.length ? ['La prueba sin envío ve el formulario en las páginas con gasto: carga, pero eso no dice si envía.'] : [])
          ],
          data: { branch: neutral ? 'crm' : formsOk ? 'entrega' : 'formulario', run, runFrom, through, rate: round2(rate), expected: round2(expectedRun), p0, k: round2(ki.k), kSource: ki.source, adsRun },
          exposure: null,
          confidence: run >= 3 ? 'alta' : 'media'
        })
      );
    }
  } else if (run >= 2) {
    notes.push(`latido: menos de ${a.t.leadsMinBase} leads o de 14 días de base, sin datos para afirmar`);
    unchecked.push(`entrega:${a.accountId}:latido`);
  }

  // 2. Conciliación de lo de Google (solo si el latido no saltó: si no llega nada, ya está dicho).
  if (!heartbeat && forms.length) {
    // El CRM ya tiene ayer entero, pero Google aún está contando: se comparan los mismos 7 días, hasta el último maduro.
    const until = through < convDay(a) ? through : convDay(a);
    const from7 = addDays(until, -6);
    let a7 = 0;
    let c7 = 0;
    let complete = true;
    for (let d = from7; d <= until; d = addDays(d, 1)) {
      if (!a.covered.has(d)) {
        complete = false;
        missingDays.push(d);
      }
      a7 += ads(d);
      c7 += google(d);
    }
    const bTo = addDays(from7, -1);
    const bFrom = addDays(bTo, -55) < crm.dataFrom ? crm.dataFrom : addDays(bTo, -55);
    let aB = 0;
    let cB = 0;
    for (let d = bFrom; d <= bTo; d = addDays(d, 1)) {
      if (!a.covered.has(d)) continue;
      aB += ads(d);
      cB += google(d);
    }
    if (!complete || aB < 10 || cB < 5) {
      notes.push(!complete ? 'conciliación: faltan días completos de Google Ads' : 'conciliación: pocos formularios en 8 semanas para comparar');
      unchecked.push(`entrega:${a.accountId}:google`);
    }
    else {
      const ratio = cB / aB;
      const expected = a7 * ratio;
      const p = poissonCdf(Math.round(c7), expected);
      if (a7 >= 5 && c7 < expected && p < a.t.conciliacionAlfa) {
        findings.push(
          draft({
            kind: 'lead_no_llega',
            scope: 'cuenta',
            campaignNativeId: null,
            causeKey: `entrega:${a.accountId}:google`,
            channel: 'parte',
            severity: 'media',
            title: `Llegan menos leads de los que cuenta Google Ads: ${Math.round(a7)} formularios contados y ${Math.round(c7)} recibidos en 7 días`,
            lines: [
              `Del ${from7} al ${until}: Google Ads contó ${Math.round(a7)} formularios; al CRM llegaron ${Math.round(c7)} leads de anuncios de Google.`,
              `Lo normal en sus 8 semanas anteriores: llega el ${Math.round(ratio * 100)} % de lo que cuenta Google (esperados ${expected.toFixed(1)}); una diferencia así por azar: ${(p * 100).toFixed(2)} %.`,
              'Primero la entrega (webhook, integración, correo en spam): es un lead pagado que el cliente no ha visto. Solo después, doble conteo en la etiqueta.',
              'Si los leads llegan sin UTM o sin identificador de clic, el CRM los cuenta como «otros»: mira también la fuga de identificadores.'
            ],
            data: { branch: 'conciliacion', ads: round2(a7), crm: c7, ratio: round2(ratio), expected: round2(expected), p },
            exposure: null,
            confidence: a7 >= 10 ? 'alta' : 'media'
          })
        );
      } else if (c7 > a7 * 1.5 && c7 - a7 >= 5) notes.push('el CRM recibe bastantes más leads de Google que los que cuenta Google Ads: consentimiento o etiqueta (mira la medición)');
    }
  }
  return { outcome: findings.length ? 'hallazgo' : 'ok', reason: notes.length ? notes.join('; ') : null, findings, dataThrough: through, uncheckedCauses: unchecked, missingDays };
}

// --- Regla 7: llamadas a cero o que nadie coge (LLA-03, LLA-01, NEG-03) ------------------------------------------------

export const CALL_BANDS: { key: string; label: string; from: number; to: number }[] = [
  { key: 'manana', label: 'de 8 a 14', from: 8, to: 14 },
  { key: 'tarde', label: 'de 14 a 20', from: 14, to: 20 },
  { key: 'resto', label: 'de 20 a 8', from: 20, to: 32 }
];

/** Llamadas de un periodo: total, perdidas y por franja. */
export function callStats(rows: CallRowIn[], from: string, to: string): { n: number; missed: number; answered: number; long: number; durSum: number; bands: { label: string; n: number; missed: number }[] } {
  let n = 0;
  let missed = 0;
  let long = 0;
  let durSum = 0;
  const bands = CALL_BANDS.map((b) => ({ label: b.label, n: 0, missed: 0 }));
  for (const r of rows) {
    if (r.day < from || r.day > to) continue;
    n += r.n;
    if (r.status === 'perdida') missed += r.n;
    else {
      long += r.long;
      durSum += r.durSum;
    }
    const h = r.hour < 8 ? r.hour + 24 : r.hour;
    const i = CALL_BANDS.findIndex((b) => h >= b.from && h < b.to);
    if (i >= 0) {
      bands[i].n += r.n;
      if (r.status === 'perdida') bands[i].missed += r.n;
    }
  }
  return { n, missed, answered: n - missed, long, durSum, bands };
}

/**
 * Dos ramas. (LLA-03) Una acción de llamada lleva días a cero con los clics de siempre (binomial negativa sobre clics,
 * como la medición) y los formularios siguen llegando: número de seguimiento caducado o mal desviado. Si los formularios
 * también caen, no es esto (lo ven la medición y «el lead no llega»). (LLA-01 y NEG-03) En 14 días, la parte de llamadas
 * de los anuncios perdidas supera el umbral: la campaña funciona y el lead se pierde después del clic.
 */
export function ruleCalls(a: AccountInput): RuleResult {
  const findings: FindingDraft[] = [];
  const notes: string[] = [];
  const unchecked: string[] = [];
  const yesterday = addDays(a.today, -1);
  const callActs = primaryActions(a, isCallAction);
  const formActs = primaryActions(a, isFormAction);
  let tracked = false;
  // Las conversiones de ayer cuentan desde las 15:00 de la cuenta: hasta entonces, la racha llega a anteayer.
  const last = convDay(a);
  const missingDays = callActs.length && !a.covered.has(last) ? [last] : [];

  // LLA-03: llamadas a cero con formularios normales.
  if (callActs.length && !a.covered.has(last)) unchecked.push(`llamadas_cero:${a.accountId}`);
  if (callActs.length && a.covered.has(last)) {
    tracked = true;
    const calls = convByDay(a, callActs);
    const forms = convByDay(a, formActs);
    const clicks = clicksByDay(a);
    const c = (d: string) => calls.get(d) ?? 0;
    let run = 0;
    // Una llamada ya contada después de ese día rompe la racha.
    const back = c(yesterday) > 0 || c(a.today) > 0;
    for (let d = last; !back && run < 90 && a.covered.has(d) && c(d) === 0; d = addDays(d, -1)) run++;
    const causeKey = `llamadas_cero:${a.accountId}`;
    if (run >= 2) {
      const runFrom = addDays(last, -(run - 1));
      const baseTo = addDays(runFrom, -1);
      const baseDays: string[] = [];
      for (let d = addDays(baseTo, -55); d <= baseTo; d = addDays(d, 1)) if (a.covered.has(d)) baseDays.push(d);
      const callsBase = baseDays.reduce((s, d) => s + c(d), 0);
      const clicksBase = baseDays.reduce((s, d) => s + (clicks.get(d) ?? 0), 0);
      let clicksRun = 0;
      let formsRun = 0;
      for (let d = runFrom; d <= last; d = addDays(d, 1)) {
        clicksRun += clicks.get(d) ?? 0;
        formsRun += forms.get(d) ?? 0;
      }
      const formsBase = baseDays.reduce((s, d) => s + (forms.get(d) ?? 0), 0);
      if (baseDays.length < 50 || callsBase < a.t.llamadasMinConversiones || clicksBase <= 0) {
        notes.push(`llamadas a cero: menos de ${a.t.llamadasMinConversiones} llamadas en 8 semanas, sin datos para afirmar`);
        unchecked.push(causeKey);
      } else {
        const rate = callsBase / clicksBase;
        const mu = clicksRun * rate;
        // Mejora D1: la racha se prueba día a día (esperanza de cada día = sus clics × la tasa de la base).
        const ki = estimateKInfo(baseDays.map((d) => ({ x: c(d), e: (clicks.get(d) ?? 0) * rate })), a.t.medicionKDefecto);
        const runDays: string[] = [];
        for (let d = runFrom; d <= last; d = addDays(d, 1)) runDays.push(d);
        const p0 = nbZeroRunProbability(runDays.map((d) => ({ e: (clicks.get(d) ?? 0) * rate })), ki.k);
        const formsExpected = clicksBase > 0 ? (formsBase / clicksBase) * clicksRun : 0;
        const formsNormal = formActs.length > 0 && formsRun >= Math.max(1, formsExpected * 0.5);
        if (p0 < a.t.llamadasAlfa && formsNormal) {
          findings.push(
            draft({
              kind: 'llamadas',
              scope: 'cuenta',
              campaignNativeId: null,
              causeKey,
              channel: 'parte',
              severity: 'alta',
              title: `Llamadas a cero desde hace ${run} días y los formularios siguen llegando: ¿número de seguimiento caducado?`,
              lines: [
                `Ninguna llamada contada desde el ${runFrom}; con ${Math.round(clicksRun)} clics y su tasa de 8 semanas (${(rate * 100).toFixed(2)} %) se esperaban ${mu.toFixed(1)}.`,
                `Probabilidad de un cero así en una cuenta sana: ${pctText(p0)} (binomial negativa día a día, ${kText(ki)}). Formularios en esos días: ${Math.round(formsRun)} (lo normal, ${formsExpected.toFixed(1)}).`,
                'Llama tú al número del anuncio: si no suena o no desvía al del cliente, el número de seguimiento está caducado o mal configurado. Si suena, mira la etiqueta de la acción de llamada.'
              ],
              data: { branch: 'cero', run, mu: round2(mu), p0, k: round2(ki.k), kSource: ki.source, formsRun },
              exposure: null,
              confidence: run >= 3 ? 'alta' : 'media'
            })
          );
        } else if (p0 < a.t.llamadasAlfa) notes.push('llamadas y formularios a cero a la vez: lo miran la medición y «el lead no llega»');
      }
    }
  }

  // LLA-01 y NEG-03: llamadas perdidas (detalle de llamadas).
  const causeMissed = `llamadas_perdidas:${a.accountId}`;
  // Detalle atrasado (más de 2 días sin llegar hasta ayer): no se afirma con él.
  const callsFresh = Boolean(a.calls?.ok && a.calls.to && a.calls.to >= addDays(yesterday, -1));
  if (a.calls?.ok && callsFresh) {
    tracked = true;
    const from = addDays(a.today, -14);
    const s = callStats(a.calls.rows, from, yesterday);
    const base = callStats(a.calls.rows, addDays(from, -56), addDays(from, -1));
    if (s.n < a.t.llamadasMinPerdidas) {
      notes.push(`llamadas perdidas: ${s.n} llamadas en 14 días, pocas para afirmar`);
      unchecked.push(causeMissed);
    }
    else {
      const pct = s.missed / s.n;
      if (pct >= a.t.llamadasPerdidasPct) {
        const perMonth = Math.round((s.missed / 14) * 30);
        const worst = [...s.bands].filter((b) => b.n >= 3).sort((x, y) => y.missed / y.n - x.missed / x.n)[0];
        findings.push(
          draft({
            kind: 'llamadas',
            scope: 'cuenta',
            campaignNativeId: null,
            causeKey: causeMissed,
            channel: 'parte',
            severity: 'media',
            title: `Nadie coge el teléfono: ${s.missed} de ${s.n} llamadas de los anuncios perdidas en 14 días (${Math.round(pct * 100)} %)`,
            lines: [
              `La campaña funciona: se pierden unas ${perMonth} llamadas al mes después del clic (respuesta ${a.accountType === 'tienda' ? 'a quien llama' : 'al lead'}, NEG-03).`,
              base.n >= a.t.llamadasMinPerdidas ? `En las 8 semanas anteriores se perdía el ${Math.round((base.missed / base.n) * 100)} % (${base.missed} de ${base.n}).` : 'Sin 8 semanas anteriores con llamadas suficientes para comparar.',
              ...s.bands.filter((b) => b.n > 0).map((b) => `Franja ${b.label}: ${b.missed} de ${b.n} perdidas.`),
              worst && worst.missed / worst.n >= 0.5 ? `Si en la franja ${worst.label} no puede atender, programa el recurso de llamada fuera de ella (sin pausar la campaña: ${a.accountType === 'tienda' ? 'las ventas de la web' : 'los formularios'} siguen).` : 'Habla con el cliente: quién coge el teléfono y en qué horario.'
            ],
            data: { branch: 'perdidas', n: s.n, missed: s.missed, pct: round2(pct), perMonth, bands: s.bands },
            exposure: null,
            confidence: s.n >= 20 ? 'alta' : 'media'
          })
        );
      }
    }
  } else {
    unchecked.push(causeMissed);
    notes.push(a.calls?.ok ? 'detalle de llamadas atrasado' : a.calls ? `detalle de llamadas no disponible${a.calls.error ? `: ${a.calls.error.slice(0, 100)}` : ''}` : 'detalle de llamadas aún sin descargar');
  }
  if (!tracked) return { outcome: callActs.length ? 'no_comprobado' : 'ok', reason: callActs.length ? notes.join('; ') || 'faltan días completos' : 'la cuenta no mide llamadas (ni acción de llamada ni detalle)', findings: [], dataThrough: null, uncheckedCauses: unchecked, missingDays };
  return { outcome: findings.length ? 'hallazgo' : 'ok', reason: notes.length ? notes.join('; ') : null, findings, dataThrough: yesterday, uncheckedCauses: unchecked, missingDays };
}

// --- Regla 14: lanzamiento que no arranca (EST-11) ----------------------------------------------------------------------

export const LAUNCH_DAYS = 14;

/** CPL de referencia: el del acuerdo o el de la cuenta en 90 días (sin la campaña nueva); null si no hay. */
export function referenceCpa(a: AccountInput, exclude: string): number | null {
  if (a.goal?.cplMax) return a.goal.cplMax;
  const from = addDays(a.today, -90);
  let cost = 0;
  let conv = 0;
  for (const d of a.daily) {
    if (d.day < from || d.day >= a.today || d.campaignNativeId === exclude) continue;
    cost += d.cost;
    conv += d.conversions;
  }
  return conv >= 5 ? cost / conv : null;
}

/**
 * Campaña con fecha de inicio en los últimos 14 días y al menos 2 días de servicio completos: umbrales absolutos (las
 * reglas con línea base no le sirven aún). «No arranca»: menos de N impresiones desde el inicio. «Gasta sin el primer
 * lead»: más de 2 × CPL de referencia sin ninguna conversión. La lista previa va en la evidencia.
 */
export function ruleLaunch(a: AccountInput): RuleResult {
  const findings: FindingDraft[] = [];
  const notes: string[] = [];
  const unchecked: string[] = [];
  const yesterday = addDays(a.today, -1);
  const idx = new Map(a.daily.map((d) => [`${d.campaignNativeId}|${d.day}`, d]));
  const budgets = new Map(a.budgets.map((b) => [b.nativeId, b]));
  // Mejora D2: sin fechas leídas hoy no se sabe qué campaña está en sus primeros 14 días: ni hallazgo ni «todo bien».
  const datesError = a.campaigns.find((c) => c.status === 'ENABLED' && c.datesError)?.datesError;
  if (datesError) return { outcome: 'no_comprobado', reason: `No se pudieron leer las fechas de inicio de las campañas: ${datesError}`.slice(0, 600), findings: [], dataThrough: null };
  let launching = 0;
  const missingDays = new Set<string>();
  for (const c of a.campaigns) {
    if (c.status !== 'ENABLED' || !c.startDate) continue;
    const age = daysBetween(c.startDate, a.today);
    if (age < 0 || age > LAUNCH_DAYS) continue;
    launching++;
    const days: string[] = [];
    for (let d = c.startDate; d <= yesterday; d = addDays(d, 1)) if (campaignActiveOn(c, d) && servesOnDay(c.adSchedule, weekdayOf(d))) days.push(d);
    if (days.length < 2) {
      notes.push(`${c.name ?? c.nativeId}: menos de 2 días de servicio desde el inicio`);
      continue;
    }
    const causeBase = `lanzamiento:${a.accountId}:${c.nativeId}`;
    if (days.some((d) => !a.covered.has(d))) {
      for (const d of days) if (!a.covered.has(d)) missingDays.add(d);
      notes.push(`${c.name ?? c.nativeId}: faltan días completos`);
      unchecked.push(`${causeBase}:arranque`, `${causeBase}:sin_lead`);
      continue;
    }
    let impr = 0;
    let cost = 0;
    let conv = 0;
    for (const d of days) {
      impr += dayValue(idx, a.covered, c.nativeId, d, 'impressions') ?? 0;
      cost += dayValue(idx, a.covered, c.nativeId, d, 'cost') ?? 0;
      conv += dayValue(idx, a.covered, c.nativeId, d, 'conversions') ?? 0;
    }
    const todayCost = a.hourlyThrough !== null ? hourSum(a.hourly, a.today, Array.from({ length: a.hourlyThrough + 1 }, (_, h) => h), c.nativeId, 'cost') : 0;
    const budget = c.budgetNativeId ? budgets.get(c.budgetNativeId) : undefined;
    const checklist = `Lista previa: presupuesto ${budget?.amount ? `${money(budget.amount, a.currency)}/día` : 'sin dato'} · horario ${c.adSchedule?.length ? 'programado' : 'todo el día'} · fecha de fin ${c.endDate ?? 'ninguna'} · tipo ${c.channelType ?? '—'}. Zona, redes, negativas y conversiones: en la auditoría de higiene.`;
    if (impr < a.t.lanzamientoMinImpresiones) {
      findings.push(
        draft({
          kind: 'lanzamiento',
          scope: 'campana',
          campaignNativeId: c.nativeId,
          causeKey: `${causeBase}:arranque`,
          channel: 'parte',
          severity: 'media',
          title: `${cname(c, c.nativeId)} no arranca: ${impr} impresiones en ${days.length} días desde que empezó (${c.startDate})`,
          lines: [`Desde el ${c.startDate}: ${impr} impresiones, ${money(cost, a.currency)} de gasto.`, 'Mira rechazos, puja o CPA objetivo demasiado bajo, zona y presupuesto. Los primeros 14 días se vigilan con umbrales fijos.', checklist],
          data: { branch: 'arranque', impressions: impr, days: days.length },
          exposure: null
        })
      );
      continue;
    }
    const cpa = referenceCpa(a, c.nativeId);
    if (cpa === null) {
      notes.push(`${c.name ?? c.nativeId}: sin CPL de referencia para «gasta sin el primer lead»`);
      continue;
    }
    // Con las conversiones de ayer aún llegando, «sin el primer lead» se mide con el gasto hasta el último día maduro. Si ya
    // hay una conversión de ayer, cuenta.
    const last = convDay(a);
    const full = cost + todayCost;
    const spent = last >= yesterday ? full : days.reduce((s, d) => s + (d <= last ? (dayValue(idx, a.covered, c.nativeId, d, 'cost') ?? 0) : 0), 0);
    const reaches = (v: number) => v >= a.t.lanzamientoFactorCpa * cpa && v >= a.t.sueloMoneda;
    if (conv === 0 && !reaches(spent) && reaches(full)) {
      notes.push(`${c.name ?? c.nativeId}: aún pueden llegar conversiones de ayer, se mira desde las 15:00`);
      unchecked.push(`${causeBase}:sin_lead`);
    }
    const tienda = a.accountType === 'tienda';
    if (conv === 0 && reaches(spent)) {
      findings.push(
        draft({
          kind: 'lanzamiento',
          scope: 'campana',
          campaignNativeId: c.nativeId,
          causeKey: `${causeBase}:sin_lead`,
          channel: 'parte',
          severity: 'media',
          title: `${cname(c, c.nativeId)} lleva ${money(spent, a.currency)} ${tienda ? 'sin la primera venta' : 'sin el primer lead'} (${(spent / cpa).toFixed(1)} × el ${tienda ? 'coste por venta' : 'CPL'} de referencia)`,
          lines: [`Desde el ${c.startDate}: ${impr} impresiones, ${money(spent, a.currency)} y ninguna conversión.`, `${tienda ? 'Coste por venta' : 'CPL'} de referencia: ${money(cpa, a.currency)} (${a.goal?.cplMax ? 'del acuerdo' : 'de la cuenta en 90 días'}). Se avisa a partir de ${a.t.lanzamientoFactorCpa} ×.`, 'Mira los términos de búsqueda a diario estos días y que la conversión esté bien puesta en la página.', checklist],
          data: { branch: 'sin_lead', spent: round2(spent), cpa: round2(cpa) },
          exposure: round2(spent - cpa)
        })
      );
    }
  }
  if (!launching) return { outcome: 'ok', reason: 'ninguna campaña en sus primeros 14 días', findings: [], dataThrough: yesterday };
  return { outcome: findings.length ? 'hallazgo' : 'ok', reason: notes.length ? notes.join('; ') : null, findings, dataThrough: yesterday, uncheckedCauses: unchecked, missingDays: [...missingDays] };
}

// --- Regla 6 ampliada: cierre del cliente sin pausar y reactivación (EST-10) -----------------------------------------

/**
 * Desde `cierreAvisoDias` antes del cierre hasta su último día: si el plan es «pausar» y hay campañas activas, hallazgo
 * (con el gasto de ayer y de hoy). «Solo formulario»: recordatorio de quitar o programar el recurso de llamada. En los 7
 * días siguientes al cierre: campañas pausadas que gastaban antes del cierre → reactivar (enlaza con PRO-13).
 */
export function ruleClosures(a: AccountInput): RuleResult {
  const findings: FindingDraft[] = [];
  const yesterday = addDays(a.today, -1);
  for (const cl of a.closures ?? []) {
    if (cl.plan === 'seguir') continue;
    const warnFrom = addDays(cl.startsOn, -a.t.cierreAvisoDias);
    if (a.today >= warnFrom && a.today <= cl.endsOn) {
      const active = a.campaigns.filter((c) => campaignActiveOn(c, a.today) || campaignActiveOn(c, cl.startsOn));
      if (!active.length) continue;
      const started = a.today >= cl.startsOn;
      const ids = new Set(active.map((c) => c.nativeId));
      const costY = a.daily.filter((d) => d.day === yesterday && ids.has(d.campaignNativeId)).reduce((s, d) => s + d.cost, 0);
      const costT = a.hourlyThrough !== null ? active.reduce((s, c) => s + hourSum(a.hourly, a.today, Array.from({ length: a.hourlyThrough! + 1 }, (_, h) => h), c.nativeId, 'cost'), 0) : 0;
      if (cl.plan === 'pausar') {
        findings.push(
          draft({
            kind: 'pausado_aportaba',
            scope: 'cuenta',
            campaignNativeId: null,
            causeKey: `cierre:${a.accountId}:${cl.id}`,
            channel: 'parte',
            severity: started ? 'alta' : 'media',
            title: started ? `El cliente está cerrado (${cl.reason}) hasta el ${cl.endsOn} y ${active.length} campaña${active.length > 1 ? 's siguen' : ' sigue'} activa${active.length > 1 ? 's' : ''}` : `El cliente cierra del ${cl.startsOn} al ${cl.endsOn} (${cl.reason}): pausa ${active.length} campaña${active.length > 1 ? 's' : ''} antes`,
            lines: [
              `Plan acordado: pausar durante el cierre. Campañas activas: ${active.map((c) => c.name ?? c.nativeId).slice(0, 5).join(', ')}${active.length > 5 ? '…' : ''}.`,
              started ? `Gasto de ayer ${money(costY, a.currency)}${a.hourlyThrough !== null ? ` y de hoy hasta ahora ${money(costT, a.currency)}` : ''}: el anuncio sigue y nadie contesta.` : 'Pausa el día antes y apunta la reactivación para la vuelta.',
              'Mientras dura el cierre, las alarmas de parada, medición, leads y llamadas de esta cuenta están en silencio.'
            ],
            data: { closure: cl.id, campaigns: active.map((c) => c.nativeId), costY: round2(costY), costT: round2(costT) },
            exposure: started ? round2(costY) : null
          })
        );
      } else if (!started || a.today === cl.startsOn) {
        findings.push(
          draft({
            kind: 'pausado_aportaba',
            scope: 'cuenta',
            campaignNativeId: null,
            causeKey: `cierre:${a.accountId}:${cl.id}`,
            channel: 'parte',
            severity: 'baja',
            fyi: true,
            title: `Cierre del ${cl.startsOn} al ${cl.endsOn} (${cl.reason}): solo formulario, quita o programa las llamadas`,
            lines: ['Plan acordado: seguir con formularios y sin llamadas (nadie las atiende).', 'Quita el recurso de llamada o prográmalo fuera del cierre; los anuncios de solo llamada, en pausa.'],
            data: { closure: cl.id },
            exposure: null
          })
        );
      }
      continue;
    }
    if (a.today > cl.endsOn && a.today <= addDays(cl.endsOn, 7)) {
      const before = new Set(a.daily.filter((d) => d.day >= addDays(cl.startsOn, -14) && d.day < cl.startsOn && d.cost > 0).map((d) => d.campaignNativeId));
      const still = a.campaigns.filter((c) => c.status === 'PAUSED' && before.has(c.nativeId));
      if (!still.length) continue;
      findings.push(
        draft({
          kind: 'pausado_aportaba',
          scope: 'cuenta',
          campaignNativeId: null,
          causeKey: `reactivar:${a.accountId}:${cl.id}`,
          channel: 'parte',
          severity: 'media',
          title: `El cierre terminó el ${cl.endsOn} y ${still.length} campaña${still.length > 1 ? 's siguen pausadas' : ' sigue pausada'}: reactívala${still.length > 1 ? 's' : ''}`,
          lines: [`Pausadas que gastaban antes del cierre: ${still.map((c) => c.name ?? c.nativeId).slice(0, 5).join(', ')}.`, 'Si el cliente aún no ha vuelto, alarga el cierre en la cuenta; si sí, reactívalas.'],
          data: { closure: cl.id, campaigns: still.map((c) => c.nativeId) },
          exposure: null
        })
      );
    }
  }
  return { outcome: findings.length ? 'hallazgo' : 'ok', reason: null, findings, dataThrough: a.today };
}

// --- Composición: reglas del paso 2 + las del paso 5 -----------------------------------------------------------------

/** Reglas que se callan durante un cierre del cliente (EST-10: «silencia las alarmas de ese periodo»). */
export const QUIET_IN_CLOSURE: FindingKind[] = ['campana_parada_desbocada', 'medicion_rota', 'lead_no_llega', 'llamadas', 'lanzamiento'];

function quiet(def: RuleDef): RuleDef {
  return {
    ...def,
    run: (a) => {
      const cl = activeClosure(a);
      // Con «solo formulario» los formularios siguen llegando: su entrega no se calla (revisor, 29 nov).
      if (cl && QUIET_IN_CLOSURE.includes(def.kind) && !(cl.plan === 'solo_formulario' && def.kind === 'lead_no_llega')) return { outcome: 'no_comprobado', reason: `cierre del cliente del ${cl.startsOn} al ${cl.endsOn} (${cl.reason}): alarmas en silencio`, findings: [], dataThrough: null };
      return def.run(a);
    }
  };
}

/**
 * Todas las reglas de una cuenta: las del paso 2 (con la 6 ampliada con los cierres) y las del paso 5. Las del paso 5
 * son diarias y dependen de las métricas y la estructura (sus otras fuentes, CRM y llamadas, las comprueba cada regla).
 */
export function allRuleDefs(changeDayOf: (d: Date) => string): RuleDef[] {
  const base = ruleDefs(changeDayOf).map((d) => {
    if (d.kind !== 'pausado_aportaba') return d;
    const run = d.run;
    return {
      ...d,
      run: (a: AccountInput): RuleResult => {
        const closures = ruleClosures(a);
        // Durante un cierre, lo pausado es lo acordado: solo se mira el cierre.
        if (activeClosure(a)) return closures;
        const paused = run(a);
        const findings = [...closures.findings, ...paused.findings];
        return { ...paused, outcome: findings.length ? 'hallazgo' : paused.outcome, findings };
      }
    };
  });
  const extra: RuleDef[] = [
    { kind: 'lead_no_llega', sources: ['metricas', 'estructura'], windowDays: 0, cadence: 'diaria', run: ruleLeadDelivery },
    { kind: 'llamadas', sources: ['metricas', 'estructura'], windowDays: 0, cadence: 'diaria', run: ruleCalls },
    { kind: 'lanzamiento', sources: ['metricas', 'estructura'], windowDays: 0, cadence: 'diaria', run: ruleLaunch }
  ];
  return [...base, ...extra].map(quiet);
}

// --- Lo que va al expediente, no como aviso (MED-08, MED-13, NEG-03, EST-12) ------------------------------------------

/** MED-08: llamadas atendidas por duración, para fijar el umbral con datos (Google usa 60 s por defecto). */
export function callDurationSummary(rows: CallRowIn[], from: string, to: string): { answered: number; long: number; avgSeconds: number | null } {
  const s = callStats(rows, from, to);
  return { answered: s.answered, long: s.long, avgSeconds: s.answered ? Math.round(s.durSum / s.answered) : null };
}

/** EST-12: ¿es nuestra una campaña de un UTM? Por id nativo o por nombre (sin mayúsculas, espacios ni signos). */
export function isOurCampaign(utmCampaign: string, campaigns: { nativeId: string; name: string | null }[]): boolean {
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
  const u = norm(utmCampaign);
  if (!u) return true;
  return campaigns.some((c) => c.nativeId === utmCampaign.trim() || (c.name && norm(c.name) === u) || (c.name && norm(c.name).includes(u) && u.length >= 6));
}
