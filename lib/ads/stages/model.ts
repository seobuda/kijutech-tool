// Módulo Google Ads · etapas del CRM por oportunidad (ADS-17-MODEL, 17 dic 2026).
// Contrato común con STORE (lib/ads/stages/store.ts) y piezas puras: validación, análisis del recorrido configurable y
// simulación. Aquí no se guarda nada, no se llama a ningún servicio y no se duplica el CRM: entra una lista de eventos de
// etapa y sale un agregado serializable sin identificadores personales (sin location, oportunidad, contacto, envío ni
// evento), apto para el cliente web.
//
// Aislamiento: cada oportunidad se identifica por (locationId, opportunityId); dos oportunidades del mismo contacto
// nunca se mezclan. Si llegan eventos de más de una location (subcuenta = cliente), el informe se bloquea en vez de
// sumar clientes distintos. Solo se analizan los eventos del embudo (pipelineId) configurado.
//
// Genérico para cualquier negocio: las etapas, su número (hasta STAGE_LIMITS.maxSteps) y su orden los pone la
// configuración. «qualified» es la etapa que cada negocio considere cualificada (una visita, una reunión, una demo, una
// asistencia…); el modelo no supone qué significa. La clase gratuita (stageDemo) es solo un ejemplo; stageDemoB2B es
// otro embudo sin clase.

// ── Contrato común ──────────────────────────────────────────────────────────────────────────────────────────────────

export type StageEvent = {
  locationId: string;
  pipelineId: string;
  stageId: string;
  opportunityId: string;
  contactId: string | null;
  submissionId: string | null;
  status: string;
  occurredAt: string;
  timeSource: 'exact' | 'observed';
  eventId: string | null;
};

/**
 * Etapa configurada. kind: 'step' = etapa intermedia; 'qualified' = etapa que el negocio considera cualificada (puede
 * haber varias; su significado lo decide la configuración); 'won' = etapa de venta o cierre (como mucho una).
 */
export type StageStep = { id: string; label: string; kind: 'step' | 'qualified' | 'won' };

export type StageConfig = { pipelineId: string; steps: StageStep[]; enabled: boolean };

// ── Límites y reglas ────────────────────────────────────────────────────────────────────────────────────────────────

export const STAGE_LIMITS = {
  maxSteps: 30,
  maxIdLength: 128,
  maxLabelLength: 80,
  maxStatusLength: 40,
  maxEvents: 50_000,
} as const;

export const STAGE_STEP_KINDS = ['step', 'qualified', 'won'] as const;
export const STAGE_TIME_SOURCES = ['exact', 'observed'] as const;
const WON_STATUSES = new Set(['won']);
const LOST_STATUSES = new Set(['lost', 'abandoned']);
// ISO 8601 con zona horaria obligatoria: sin zona la hora sería ambigua entre el servidor y la subcuenta.
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})$/;

export type StageValidation = { ok: true } | { ok: false; errors: string[] };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isId(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    v.trim().length > 0 &&
    v.length <= STAGE_LIMITS.maxIdLength &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f]/.test(v)
  );
}

function isNullableId(v: unknown): boolean {
  return v === null || isId(v);
}

export function parseOccurredAt(v: unknown): number | null {
  if (typeof v !== 'string' || !ISO_WITH_ZONE.test(v)) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

export function normalizeStatus(status: string): string {
  return status.trim().toLowerCase();
}

// ── Validación ──────────────────────────────────────────────────────────────────────────────────────────────────────

export function validateStageConfig(input: unknown): StageValidation {
  if (!isRecord(input)) return { ok: false, errors: ['config'] };
  const errors: string[] = [];
  if (!isId(input.pipelineId)) errors.push('pipelineId');
  if (typeof input.enabled !== 'boolean') errors.push('enabled');
  const steps = input.steps;
  if (!Array.isArray(steps) || steps.length === 0) {
    errors.push('steps');
  } else {
    if (steps.length > STAGE_LIMITS.maxSteps) errors.push('steps_too_many');
    const seen = new Set<string>();
    let won = 0;
    steps.forEach((s, i) => {
      if (!isRecord(s)) {
        errors.push(`steps[${i}]`);
        return;
      }
      if (!isId(s.id)) errors.push(`steps[${i}].id`);
      else if (seen.has(s.id)) errors.push(`steps[${i}].id_duplicate`);
      else seen.add(s.id);
      if (typeof s.label !== 'string' || !s.label.trim() || s.label.length > STAGE_LIMITS.maxLabelLength) {
        errors.push(`steps[${i}].label`);
      }
      if (!STAGE_STEP_KINDS.includes(s.kind as StageStep['kind'])) errors.push(`steps[${i}].kind`);
      if (s.kind === 'won') won += 1;
    });
    if (won > 1) errors.push('won_multiple');
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}

export function validateStageEvent(input: unknown): StageValidation {
  if (!isRecord(input)) return { ok: false, errors: ['event'] };
  const errors: string[] = [];
  for (const key of ['locationId', 'pipelineId', 'stageId', 'opportunityId'] as const) {
    if (!isId(input[key])) errors.push(key);
  }
  for (const key of ['contactId', 'submissionId', 'eventId'] as const) {
    if (!isNullableId(input[key])) errors.push(key);
  }
  if (
    typeof input.status !== 'string' ||
    !input.status.trim() ||
    input.status.length > STAGE_LIMITS.maxStatusLength
  ) {
    errors.push('status');
  }
  if (parseOccurredAt(input.occurredAt) === null) errors.push('occurredAt');
  if (!STAGE_TIME_SOURCES.includes(input.timeSource as StageEvent['timeSource'])) errors.push('timeSource');
  return errors.length ? { ok: false, errors } : { ok: true };
}

/** Clave estable de una oportunidad: la location va delante para que nunca se crucen clientes. */
export function opportunityKey(e: Pick<StageEvent, 'locationId' | 'opportunityId'>): string {
  return `${e.locationId}\u0000${e.opportunityId}`;
}

/** Clave de deduplicación: el eventId si existe (por location); si no, el contenido del evento. */
export function stageEventDedupKey(e: StageEvent): string {
  if (e.eventId) return `id\u0000${e.locationId}\u0000${e.eventId}`;
  return [
    'k',
    e.locationId,
    e.opportunityId,
    e.stageId,
    normalizeStatus(e.status),
    String(parseOccurredAt(e.occurredAt)),
  ].join('\u0000');
}

// ── Informe ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export type StageReportBlocked = 'invalid_config' | 'disabled' | 'mixed_locations' | 'too_many_events' | null;

export type StageReportStage = {
  id: string;
  label: string;
  kind: StageStep['kind'];
  /** Oportunidades con al menos un evento observado en la etapa. */
  reached: number;
  /** Oportunidades cuya última etapa observada es esta. */
  current: number;
  /** Oportunidades que la saltaron (pasaron de una anterior a una posterior sin evento en ella). */
  skipped: number;
  /** Oportunidades cuyo primer evento observado es esta etapa. */
  firstObserved: number;
};

export type StageReportTransition = {
  fromId: string;
  fromLabel: string;
  toId: string;
  toLabel: string;
  direction: 'forward' | 'skip' | 'backward';
  count: number;
};

/**
 * Pareja de etapas configuradas (A antes que B en el orden de la configuración), contiguas o no. Unidad: oportunidades
 * únicas. No se infieren pasos: solo cuentan los eventos observados en A y en B, nunca una etapa saltada.
 */
export type StageReportPair = {
  fromId: string;
  toId: string;
  /** Oportunidades con al menos un evento observado en A (igual que stages[A].reached). */
  fromCount: number;
  /** Oportunidades con un evento en B posterior a uno en A, ambos con hora exacta y sin empate: paso seguro. */
  both: number;
  /** both / fromCount (3 decimales); null si fromCount es 0. No incluye las inciertas. */
  rate: number | null;
  /**
   * Oportunidades con eventos en A y en B cuyo orden A→B no se puede afirmar (hora observada en alguno de los dos o
   * misma hora exacta) y que no tienen un paso seguro. No se suman a both ni a rate.
   */
  uncertain: number;
};

export type StageReport = {
  version: 1;
  pipelineId: string;
  enabled: boolean;
  blocked: StageReportBlocked;
  configErrors: string[];
  input: {
    received: number;
    invalid: number;
    otherPipeline: number;
    unknownStage: number;
    duplicates: number;
    analysed: number;
  };
  opportunities: number;
  /** Contactos con más de una oportunidad: solo el conteo; cada oportunidad se analiza por separado. */
  contactsWithSeveralOpportunities: number;
  stages: StageReportStage[];
  transitions: StageReportTransition[];
  /** Todas las parejas (i < j) de etapas configuradas, en el orden de la configuración. */
  pairs: StageReportPair[];
  anomalies: {
    skippedOpportunities: number;
    skippedSteps: number;
    /** El primer evento observado no es la primera etapa (alta importada o seguimiento empezado tarde). */
    startedMidway: number;
    repeatedOpportunities: number;
    /** Eventos consecutivos con la misma etapa y estado (reenvío sin eventId repetido). */
    repeatedEvents: number;
    /** Vuelta a una etapa que ya se había dejado. */
    reentries: number;
    regressionOpportunities: number;
    regressions: number;
    /** Eventos llegados después de otro con fecha posterior (orden de llegada ≠ orden cronológico). */
    outOfOrderOpportunities: number;
    outOfOrderEvents: number;
    uncertainTimeOpportunities: number;
    observedTimeEvents: number;
    /** Etapas distintas con la misma hora exacta en una oportunidad: su orden no se puede afirmar. */
    sameTimeTies: number;
  };
  outcome: {
    /** Falso si la configuración no tiene ninguna etapa «qualified»: entonces los conteos son null, no cero. */
    qualifiedTracked: boolean;
    /** Oportunidades con al menos un evento observado en una etapa «qualified». */
    qualified: number | null;
    /** De ellas, las ganadas. */
    qualifiedWon: number | null;
    /** qualifiedWon / qualified; null si no hay cualificadas o no se sigue la etapa. */
    qualifiedToWonRate: number | null;
    /** Ganadas sin evento observado en una etapa «qualified»: no se cuentan como cualificadas. */
    wonWithoutObservedQualified: number;
    /** @deprecated Alias compatible de qualifiedTracked (nombre del primer ejemplo, la clase gratuita). */
    attendanceTracked: boolean;
    /** @deprecated Alias compatible de qualified. */
    attendees: number | null;
    /** @deprecated Alias compatible de qualifiedWon. */
    attendeesWhoBought: number | null;
    /** @deprecated Alias compatible de qualifiedToWonRate. */
    attendeeToBuyerRate: number | null;
    won: number;
    /** @deprecated Alias compatible de wonWithoutObservedQualified. */
    wonWithoutObservedAttendance: number;
    /** Ganadas solo por el estado «won», sin pasar por la etapa de venta. */
    wonByStatusOnly: number;
    lost: number;
    open: number;
  };
};

function rate(num: number, den: number): number | null {
  if (den <= 0) return null;
  return Math.round((num / den) * 1000) / 1000;
}

function emptyPairs(steps: StageStep[]): StageReportPair[] {
  const out: StageReportPair[] = [];
  for (let i = 0; i < steps.length; i++) {
    for (let j = i + 1; j < steps.length; j++) {
      out.push({ fromId: steps[i].id, toId: steps[j].id, fromCount: 0, both: 0, rate: null, uncertain: 0 });
    }
  }
  return out;
}

function emptyReport(config: StageConfig, configErrors: string[], blocked: StageReportBlocked): StageReport {
  const steps = configErrors.length ? [] : config.steps;
  const tracked = steps.some((s) => s.kind === 'qualified');
  return {
    version: 1,
    pipelineId: isRecord(config) && typeof config.pipelineId === 'string' ? config.pipelineId : '',
    enabled: isRecord(config) && config.enabled === true,
    blocked,
    configErrors,
    input: { received: 0, invalid: 0, otherPipeline: 0, unknownStage: 0, duplicates: 0, analysed: 0 },
    opportunities: 0,
    contactsWithSeveralOpportunities: 0,
    stages: steps.map((s) => ({
      id: s.id,
      label: s.label,
      kind: s.kind,
      reached: 0,
      current: 0,
      skipped: 0,
      firstObserved: 0,
    })),
    transitions: [],
    pairs: emptyPairs(steps),
    anomalies: {
      skippedOpportunities: 0,
      skippedSteps: 0,
      startedMidway: 0,
      repeatedOpportunities: 0,
      repeatedEvents: 0,
      reentries: 0,
      regressionOpportunities: 0,
      regressions: 0,
      outOfOrderOpportunities: 0,
      outOfOrderEvents: 0,
      uncertainTimeOpportunities: 0,
      observedTimeEvents: 0,
      sameTimeTies: 0,
    },
    outcome: {
      qualifiedTracked: tracked,
      qualified: tracked ? 0 : null,
      qualifiedWon: tracked ? 0 : null,
      qualifiedToWonRate: null,
      wonWithoutObservedQualified: 0,
      attendanceTracked: tracked,
      attendees: tracked ? 0 : null,
      attendeesWhoBought: tracked ? 0 : null,
      attendeeToBuyerRate: null,
      won: 0,
      wonWithoutObservedAttendance: 0,
      wonByStatusOnly: 0,
      lost: 0,
      open: 0,
    },
  };
}

type Ev = { e: StageEvent; ms: number; arrival: number; idx: number; status: string };

/**
 * Analiza el recorrido de cada oportunidad por las etapas configuradas y devuelve un agregado sin datos personales.
 * No modifica la entrada. Un cliente (location) por informe; varias locations bloquean el informe.
 */
export function stageReport(events: StageEvent[], config: StageConfig): StageReport {
  const cfg = validateStageConfig(config);
  if (!cfg.ok) return emptyReport(config, cfg.errors, 'invalid_config');
  const report = emptyReport(config, [], null);
  const list = Array.isArray(events) ? events : [];
  report.input.received = list.length;
  if (!config.enabled) return { ...report, blocked: 'disabled' };
  if (list.length > STAGE_LIMITS.maxEvents) return { ...report, blocked: 'too_many_events' };

  const stepIndex = new Map(config.steps.map((s, i) => [s.id, i]));
  const wonIndex = config.steps.findIndex((s) => s.kind === 'won');
  const qualifiedIdx = new Set(config.steps.flatMap((s, i) => (s.kind === 'qualified' ? [i] : [])));
  const n = config.steps.length;

  // 1. Validar, filtrar por embudo y etapa, deduplicar.
  const seen = new Set<string>();
  const kept: Ev[] = [];
  const locations = new Set<string>();
  list.forEach((raw, arrival) => {
    if (!validateStageEvent(raw).ok) {
      report.input.invalid += 1;
      return;
    }
    if (raw.pipelineId !== config.pipelineId) {
      report.input.otherPipeline += 1;
      return;
    }
    const idx = stepIndex.get(raw.stageId);
    if (idx === undefined) {
      report.input.unknownStage += 1;
      return;
    }
    const key = stageEventDedupKey(raw);
    if (seen.has(key)) {
      report.input.duplicates += 1;
      return;
    }
    seen.add(key);
    locations.add(raw.locationId);
    kept.push({ e: raw, ms: parseOccurredAt(raw.occurredAt)!, arrival, idx, status: normalizeStatus(raw.status) });
  });
  if (locations.size > 1) return { ...report, blocked: 'mixed_locations' };
  report.input.analysed = kept.length;

  // 2. Agrupar por oportunidad (location + oportunidad), nunca por contacto.
  const byOpp = new Map<string, Ev[]>();
  const oppsByContact = new Map<string, Set<string>>();
  for (const ev of kept) {
    const k = opportunityKey(ev.e);
    const arr = byOpp.get(k);
    if (arr) arr.push(ev);
    else byOpp.set(k, [ev]);
    if (ev.e.contactId) {
      const ck = `${ev.e.locationId}\u0000${ev.e.contactId}`;
      const set = oppsByContact.get(ck) ?? new Set<string>();
      set.add(k);
      oppsByContact.set(ck, set);
    }
  }
  report.opportunities = byOpp.size;
  report.contactsWithSeveralOpportunities = [...oppsByContact.values()].filter((s) => s.size > 1).length;

  const transitions = new Map<string, StageReportTransition & { fromIdx: number; toIdx: number }>();
  const a = report.anomalies;
  const o = report.outcome;

  for (const evs of byOpp.values()) {
    // Fuera de orden: en orden de llegada, un evento con fecha anterior a otro ya llegado.
    let maxMs = -Infinity;
    let outOfOrder = 0;
    for (const ev of evs) {
      if (ev.ms < maxMs) outOfOrder += 1;
      maxMs = Math.max(maxMs, ev.ms);
    }
    if (outOfOrder) {
      a.outOfOrderEvents += outOfOrder;
      a.outOfOrderOpportunities += 1;
    }

    const chrono = [...evs].sort((x, y) => x.ms - y.ms || x.arrival - y.arrival);
    let uncertain = false;
    for (let i = 0; i < chrono.length; i++) {
      if (chrono[i].e.timeSource === 'observed') {
        a.observedTimeEvents += 1;
        uncertain = true;
      }
      if (i > 0 && chrono[i].ms === chrono[i - 1].ms && chrono[i].idx !== chrono[i - 1].idx) {
        a.sameTimeTies += 1;
        uncertain = true;
      }
    }
    if (uncertain) a.uncertainTimeOpportunities += 1;

    // Horas por etapa para las parejas: solo las exactas sirven para afirmar un orden.
    const timeByStage = new Map<number, { minExact: number; maxExact: number; observed: boolean }>();
    for (const ev of chrono) {
      const t = timeByStage.get(ev.idx) ?? { minExact: Infinity, maxExact: -Infinity, observed: false };
      if (ev.e.timeSource === 'exact') {
        t.minExact = Math.min(t.minExact, ev.ms);
        t.maxExact = Math.max(t.maxExact, ev.ms);
      } else {
        t.observed = true;
      }
      timeByStage.set(ev.idx, t);
    }
    for (const [i, ta] of timeByStage) {
      for (const [j, tb] of timeByStage) {
        if (j <= i) continue;
        const p = report.pairs[pairIndex(i, j, n)];
        // Seguro: alguna hora exacta en A estrictamente anterior a alguna hora exacta en B.
        if (ta.minExact < tb.maxExact) p.both += 1;
        // Incierto: hay hora observada en A o B, o el único orden posible es un empate exacto.
        else if (ta.observed || tb.observed || ta.minExact === tb.maxExact) p.uncertain += 1;
      }
    }

    const visited = new Set<number>();
    const skippedHere = new Set<number>();
    let repeated = false;
    let regressed = false;
    let wonStep = false;
    let wonStatus = false;
    let prev: Ev | null = null;

    for (const ev of chrono) {
      if (WON_STATUSES.has(ev.status)) wonStatus = true;
      if (ev.idx === wonIndex) wonStep = true;
      if (!prev) {
        report.stages[ev.idx].firstObserved += 1;
        if (ev.idx > 0) a.startedMidway += 1;
      } else if (ev.idx === prev.idx) {
        // Misma etapa: cambio de estado (no es repetición) o reenvío idéntico (sí lo es).
        if (ev.status === prev.status) {
          a.repeatedEvents += 1;
          repeated = true;
        }
      } else {
        if (visited.has(ev.idx)) {
          a.reentries += 1;
          repeated = true;
        }
        let direction: StageReportTransition['direction'] = 'forward';
        if (ev.idx < prev.idx) {
          direction = 'backward';
          a.regressions += 1;
          regressed = true;
        } else if (ev.idx > prev.idx + 1) {
          direction = 'skip';
          a.skippedSteps += ev.idx - prev.idx - 1;
          for (let j = prev.idx + 1; j < ev.idx; j++) skippedHere.add(j);
        }
        const tk = `${prev.idx}>${ev.idx}`;
        const t = transitions.get(tk);
        if (t) t.count += 1;
        else {
          const from = config.steps[prev.idx];
          const to = config.steps[ev.idx];
          transitions.set(tk, {
            fromId: from.id,
            fromLabel: from.label,
            toId: to.id,
            toLabel: to.label,
            direction,
            count: 1,
            fromIdx: prev.idx,
            toIdx: ev.idx,
          });
        }
      }
      visited.add(ev.idx);
      prev = ev;
    }

    for (const i of visited) report.stages[i].reached += 1;
    // Una etapa saltada y visitada después (por una regresión) no cuenta como saltada.
    for (const i of skippedHere) if (!visited.has(i)) report.stages[i].skipped += 1;
    if ([...skippedHere].some((i) => !visited.has(i))) a.skippedOpportunities += 1;
    if (repeated) a.repeatedOpportunities += 1;
    if (regressed) a.regressionOpportunities += 1;

    const last = chrono[chrono.length - 1];
    report.stages[last.idx].current += 1;

    const isQualified = [...visited].some((i) => qualifiedIdx.has(i));
    const won = wonStep || wonStatus;
    if (won) {
      o.won += 1;
      if (!wonStep) o.wonByStatusOnly += 1;
      if (!isQualified) o.wonWithoutObservedQualified += 1;
    } else if (LOST_STATUSES.has(last.status)) {
      o.lost += 1;
    } else {
      o.open += 1;
    }
    if (o.qualifiedTracked && isQualified) {
      o.qualified = (o.qualified ?? 0) + 1;
      if (won) o.qualifiedWon = (o.qualifiedWon ?? 0) + 1;
    }
  }

  report.transitions = [...transitions.values()]
    .sort((x, y) => x.fromIdx - y.fromIdx || x.toIdx - y.toIdx)
    .map(({ fromIdx: _f, toIdx: _t, ...rest }) => rest);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const p = report.pairs[pairIndex(i, j, n)];
      p.fromCount = report.stages[i].reached;
      p.rate = rate(p.both, p.fromCount);
    }
  }
  if (o.qualifiedTracked) o.qualifiedToWonRate = rate(o.qualifiedWon ?? 0, o.qualified ?? 0);
  // Aliases compatibles (mismos valores, nombres del primer ejemplo).
  o.attendees = o.qualified;
  o.attendeesWhoBought = o.qualifiedWon;
  o.attendeeToBuyerRate = o.qualifiedToWonRate;
  o.wonWithoutObservedAttendance = o.wonWithoutObservedQualified;
  return report;
}

/** Posición de la pareja (i < j) en StageReport.pairs para n etapas. */
function pairIndex(i: number, j: number, n: number): number {
  return i * n - (i * (i + 1)) / 2 + (j - i - 1);
}

// ── Simulaciones (ejemplos, no reglas del modelo) ───────────────────────────────────────────────────────────────────

export const STAGE_DEMO_LOCATION = 'loc-demo-clase';
export const STAGE_DEMO_PIPELINE = 'pipe-demo-clase-gratis';
export const STAGE_DEMO_B2B_LOCATION = 'loc-demo-b2b';
export const STAGE_DEMO_B2B_PIPELINE = 'pipe-demo-b2b-ventas';

/**
 * Ejemplo B2B sin clase: venta de software a empresas en seis etapas, donde la etapa cualificada es «Demo realizada».
 * Identificadores inventados, sin datos reales. Recoge salto, horas observadas, empate exacto, regresión, venta por
 * estado sin demo, llegada fuera de orden, contacto con dos oportunidades y alta importada a mitad del recorrido.
 */
export function stageDemoB2B(): { config: StageConfig; events: StageEvent[] } {
  const config: StageConfig = {
    pipelineId: STAGE_DEMO_B2B_PIPELINE,
    enabled: true,
    steps: [
      { id: 'st-lead', label: 'Lead entrante', kind: 'step' },
      { id: 'st-descubrimiento', label: 'Llamada de descubrimiento', kind: 'step' },
      { id: 'st-demo', label: 'Demo realizada', kind: 'qualified' },
      { id: 'st-propuesta', label: 'Propuesta enviada', kind: 'step' },
      { id: 'st-negociacion', label: 'Negociación', kind: 'step' },
      { id: 'st-firmado', label: 'Contrato firmado', kind: 'won' },
    ],
  };
  let n = 0;
  const ev = (
    opp: number,
    contact: number,
    stage: string,
    status: string,
    occurredAt: string,
    timeSource: 'exact' | 'observed' = 'exact',
  ): StageEvent => ({
    locationId: STAGE_DEMO_B2B_LOCATION,
    pipelineId: STAGE_DEMO_B2B_PIPELINE,
    stageId: `st-${stage}`,
    opportunityId: `opp-b2b-${String(opp).padStart(2, '0')}`,
    contactId: `contact-b2b-${String(contact).padStart(2, '0')}`,
    submissionId: null,
    status,
    occurredAt,
    timeSource,
    eventId: `evt-b2b-${String(++n).padStart(3, '0')}`,
  });

  const events: StageEvent[] = [
    // 1: recorrido completo y firma.
    ev(1, 1, 'lead', 'open', '2026-12-01T09:00:00+01:00'),
    ev(1, 1, 'descubrimiento', 'open', '2026-12-02T10:00:00+01:00'),
    ev(1, 1, 'demo', 'open', '2026-12-04T12:00:00+01:00'),
    ev(1, 1, 'propuesta', 'open', '2026-12-07T09:30:00+01:00'),
    ev(1, 1, 'negociacion', 'open', '2026-12-09T16:00:00+01:00'),
    ev(1, 1, 'firmado', 'won', '2026-12-14T11:00:00+01:00'),
    // 2: llega a propuesta y se pierde.
    ev(2, 2, 'lead', 'open', '2026-12-01T11:00:00+01:00'),
    ev(2, 2, 'descubrimiento', 'open', '2026-12-03T10:00:00+01:00'),
    ev(2, 2, 'demo', 'open', '2026-12-05T10:00:00+01:00'),
    ev(2, 2, 'propuesta', 'open', '2026-12-08T10:00:00+01:00'),
    ev(2, 2, 'propuesta', 'lost', '2026-12-15T10:00:00+01:00'),
    // 3: salta el descubrimiento (no se infiere que lo hizo).
    ev(3, 3, 'lead', 'open', '2026-12-02T09:00:00+01:00'),
    ev(3, 3, 'demo', 'open', '2026-12-06T10:00:00+01:00'),
    ev(3, 3, 'propuesta', 'open', '2026-12-10T10:00:00+01:00'),
    // 4: firma por estado sin demo ni etapa de firma (no se cuenta como cualificada).
    ev(4, 4, 'lead', 'open', '2026-12-02T15:00:00+01:00'),
    ev(4, 4, 'descubrimiento', 'open', '2026-12-04T10:00:00+01:00'),
    ev(4, 4, 'descubrimiento', 'won', '2026-12-11T10:00:00+01:00'),
    // 5: horas observadas por el sondeo: el orden lead → descubrimiento → demo no es seguro.
    ev(5, 5, 'lead', 'open', '2026-12-03T00:00:00Z', 'observed'),
    ev(5, 5, 'descubrimiento', 'open', '2026-12-05T00:00:00Z', 'observed'),
    ev(5, 5, 'demo', 'open', '2026-12-09T10:00:00+01:00'),
    // 6: demo y propuesta con la misma hora exacta: su orden no se puede afirmar.
    ev(6, 6, 'lead', 'open', '2026-12-03T10:00:00+01:00'),
    ev(6, 6, 'descubrimiento', 'open', '2026-12-04T10:00:00+01:00'),
    ev(6, 6, 'demo', 'open', '2026-12-10T16:00:00+01:00'),
    ev(6, 6, 'propuesta', 'open', '2026-12-10T16:00:00+01:00'),
    // 7: la negociación vuelve a propuesta.
    ev(7, 7, 'lead', 'open', '2026-12-04T09:00:00+01:00'),
    ev(7, 7, 'descubrimiento', 'open', '2026-12-05T09:00:00+01:00'),
    ev(7, 7, 'demo', 'open', '2026-12-08T09:00:00+01:00'),
    ev(7, 7, 'propuesta', 'open', '2026-12-11T09:00:00+01:00'),
    ev(7, 7, 'negociacion', 'open', '2026-12-14T09:00:00+01:00'),
    ev(7, 7, 'propuesta', 'open', '2026-12-16T09:00:00+01:00'),
    // 8: el contacto 1 abre otra oportunidad (ampliación); no se mezcla con la 1.
    ev(8, 1, 'lead', 'open', '2026-12-15T09:00:00+01:00'),
    // 9: el webhook entrega el descubrimiento antes que el lead.
    ev(9, 8, 'descubrimiento', 'open', '2026-12-08T10:00:00+01:00'),
    ev(9, 8, 'lead', 'open', '2026-12-06T10:00:00+01:00'),
    // 10: importada ya en negociación y firmada.
    ev(10, 9, 'negociacion', 'open', '2026-12-10T10:00:00+01:00'),
    ev(10, 9, 'firmado', 'won', '2026-12-17T10:00:00+01:00'),
  ];
  return { config, events };
}

/**
 * Ejemplo sintético de una academia con clase gratuita (12 nov 2026). Identificadores inventados, sin datos reales.
 * Es uno de los embudos posibles: aquí la etapa «qualified» es la asistencia, en otro negocio será otra.
 * Recoge los casos que el informe debe distinguir: salto, regresión y reentrada, llegada fuera de orden, hora
 * observada, venta por estado sin asistencia, reintento del webhook, contacto con dos oportunidades, alta a mitad del
 * recorrido y oportunidades perdidas.
 */
export function stageDemo(): { config: StageConfig; events: StageEvent[] } {
  const config: StageConfig = {
    pipelineId: STAGE_DEMO_PIPELINE,
    enabled: true,
    steps: [
      { id: 'st-registro', label: 'Reserva de plaza', kind: 'step' },
      { id: 'st-confirmado', label: 'Confirmó asistencia', kind: 'step' },
      { id: 'st-asistio', label: 'Asistió a la clase', kind: 'qualified' },
      { id: 'st-propuesta', label: 'Propuesta enviada', kind: 'step' },
      { id: 'st-compra', label: 'Compró el curso', kind: 'won' },
    ],
  };
  let n = 0;
  const ev = (
    opp: number,
    contact: number,
    stage: string,
    status: string,
    occurredAt: string,
    opts: { timeSource?: 'exact' | 'observed'; eventId?: string; submission?: boolean } = {},
  ): StageEvent => ({
    locationId: STAGE_DEMO_LOCATION,
    pipelineId: STAGE_DEMO_PIPELINE,
    stageId: `st-${stage}`,
    opportunityId: `opp-demo-${String(opp).padStart(2, '0')}`,
    contactId: `contact-demo-${String(contact).padStart(2, '0')}`,
    submissionId: opts.submission ? `sub-demo-${String(opp).padStart(2, '0')}` : null,
    status,
    occurredAt,
    timeSource: opts.timeSource ?? 'exact',
    eventId: opts.eventId ?? `evt-demo-${String(++n).padStart(3, '0')}`,
  });

  const events: StageEvent[] = [
    // 1: recorrido completo y compra.
    ev(1, 1, 'registro', 'open', '2026-11-03T09:12:00+01:00', { submission: true }),
    ev(1, 1, 'confirmado', 'open', '2026-11-05T10:00:00+01:00'),
    ev(1, 1, 'asistio', 'open', '2026-11-12T19:05:00+01:00'),
    ev(1, 1, 'propuesta', 'open', '2026-11-13T11:00:00+01:00'),
    ev(1, 1, 'compra', 'won', '2026-11-15T12:30:00+01:00'),
    // 2: asiste y queda con la propuesta abierta.
    ev(2, 2, 'registro', 'open', '2026-11-03T13:40:00+01:00', { submission: true }),
    ev(2, 2, 'confirmado', 'open', '2026-11-06T09:00:00+01:00'),
    ev(2, 2, 'asistio', 'open', '2026-11-12T19:02:00+01:00'),
    ev(2, 2, 'propuesta', 'open', '2026-11-13T12:00:00+01:00'),
    // 3: confirma, no viene y se da por perdida.
    ev(3, 3, 'registro', 'open', '2026-11-04T08:20:00+01:00', { submission: true }),
    ev(3, 3, 'confirmado', 'open', '2026-11-07T18:00:00+01:00'),
    ev(3, 3, 'confirmado', 'lost', '2026-11-20T10:00:00+01:00'),
    // 4: salta la confirmación y compra.
    ev(4, 4, 'registro', 'open', '2026-11-04T17:10:00+01:00', { submission: true }),
    ev(4, 4, 'asistio', 'open', '2026-11-12T19:10:00+01:00'),
    ev(4, 4, 'propuesta', 'open', '2026-11-13T10:00:00+01:00'),
    ev(4, 4, 'compra', 'won', '2026-11-18T16:45:00+01:00'),
    // 5: regresión de propuesta a asistió y reentrada en propuesta.
    ev(5, 5, 'registro', 'open', '2026-11-05T11:00:00+01:00', { submission: true }),
    ev(5, 5, 'confirmado', 'open', '2026-11-08T11:00:00+01:00'),
    ev(5, 5, 'asistio', 'open', '2026-11-12T19:00:00+01:00'),
    ev(5, 5, 'propuesta', 'open', '2026-11-13T09:30:00+01:00'),
    ev(5, 5, 'asistio', 'open', '2026-11-14T10:00:00+01:00'),
    ev(5, 5, 'propuesta', 'open', '2026-11-16T10:00:00+01:00'),
    // 6: el webhook entrega la confirmación antes que la reserva.
    ev(6, 6, 'confirmado', 'open', '2026-11-09T09:00:00+01:00'),
    ev(6, 6, 'registro', 'open', '2026-11-06T20:15:00+01:00', { submission: true }),
    // 7: horas observadas por el sondeo, no exactas.
    ev(7, 7, 'registro', 'open', '2026-11-06T00:00:00Z', { timeSource: 'observed', submission: true }),
    ev(7, 7, 'confirmado', 'open', '2026-11-09T00:00:00Z', { timeSource: 'observed' }),
    ev(7, 7, 'asistio', 'open', '2026-11-12T19:07:00+01:00'),
    // 8: compra marcada por estado sin asistencia registrada (no se inventa).
    ev(8, 8, 'registro', 'open', '2026-11-07T10:30:00+01:00', { submission: true }),
    ev(8, 8, 'confirmado', 'open', '2026-11-09T12:00:00+01:00'),
    ev(8, 8, 'confirmado', 'won', '2026-11-19T17:00:00+01:00'),
    // 9: reintento del webhook con el mismo eventId.
    ev(9, 9, 'registro', 'open', '2026-11-08T15:00:00+01:00', { eventId: 'evt-demo-retry', submission: true }),
    ev(9, 9, 'registro', 'open', '2026-11-08T15:00:00+01:00', { eventId: 'evt-demo-retry', submission: true }),
    // 10: el contacto 1 se apunta a la siguiente clase (otra oportunidad, no se mezcla con la 1).
    ev(10, 1, 'registro', 'open', '2026-11-20T09:00:00+01:00', { submission: true }),
    // 11: importada ya confirmada (empieza a mitad del recorrido).
    ev(11, 10, 'confirmado', 'open', '2026-11-10T09:00:00+01:00'),
    // 12: asiste y la pierde.
    ev(12, 11, 'registro', 'open', '2026-11-09T10:00:00+01:00', { submission: true }),
    ev(12, 11, 'confirmado', 'open', '2026-11-10T12:00:00+01:00'),
    ev(12, 11, 'asistio', 'open', '2026-11-12T19:03:00+01:00'),
    ev(12, 11, 'asistio', 'lost', '2026-11-21T09:00:00+01:00'),
  ];
  return { config, events };
}
