import 'server-only';

// Google Ads · G7 (APR-07, lote 5B de la tanda 5): tasa de avisos útiles que recalibra sola, con una persona que aprueba.
// docs/ads/REVISION-FABLE-29NOV.md G7: «la única forma honesta de sostener la mejor herramienta del mundo con cifras».
//
// Con lo que la gente responde a cada hallazgo (y las marcas «era real» / «falsa» de la calibración) se calcula, por regla
// y por cuenta, qué parte de los avisos sirvió. Si una regla es ruidosa (por debajo de su objetivo de útiles y no por
// azar), se propone mover un umbral hacia «más callado». La propuesta la aprueba o la descarta una persona de administración
// (Aprendizaje); nunca se cambia sola. Tras cada decisión la tasa de esa regla vuelve a contar desde cero.
//
// Tanda 6 (docs/ads/REVISION-FABLE-TANDA5.md, R3 y R3b):
//  - un tipo de hallazgo agrupa varias reglas con umbrales distintos (parada por horas o por día, desbocada, gasto del día y
//    del mes; ritmo y agotado; racha a cero, etiqueta e inflada…). La propuesta se hace POR REGLA: solo si al menos el 80 %
//    del ruido viene de la regla que gobierna ese umbral; si no, se dice de dónde viene y no se propone nada;
//  - el ruido tiene que salir en al menos 2 cuentas y no concentrarse en una (si no, quizá es la cuenta y no la regla);
//  - objetivo por regla: 40 % de útiles en los cinco avisos críticos (un aviso perdido cuesta mucho más que uno de sobra) y
//    60 % en el resto;
//  - los umbrales α se mueven ÷ 3 (no ÷ 10) y la propuesta lo dice en días de silencio;
//  - «Ya lo sabía» ya no cuenta como ruido (es un acuse: «no vuelve a salir en 7 días»). Si en una regla pasa de la mitad
//    de las respuestas, se dice «llega cuando ya se sabe», sin propuesta: subir un umbral no cura un aviso que llega tarde.
//
// Lo que NO mide (se dice en pantalla): lo que no se avisó y luego fue un problema (la otra mitad, con los casos de oro y
// la repetición de 90 días), y los avisos que nadie respondió (no se cuentan ni como útiles ni como ruido).
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsFindingResponses, adsFindings, adsThresholdDecisions } from '@/lib/db/schema';
import { KIND_INFO, RESPONSES, type FindingKind, type ResponseKind } from '@/lib/ads/finding-rules';
import { mergeThresholds, THRESHOLD_LIMITS, type Thresholds } from '@/lib/ads/thresholds';
import { getSettingsRow, listAccounts } from '@/lib/ads/store';
import { findExample, loadCalibration, loadMarkRows } from '@/lib/ads/calibration-store';
import { num } from '@/lib/ads/format';
import { RESPONSE_HISTORY } from '@/lib/ads/glossary';

// --- Clasificación de las respuestas (puro) -----------------------------------------------------------------------------

export type UsefulClass = 'util' | 'ruido' | 'criterio' | 'aplazado' | 'sin_respuesta';

/**
 * Qué dice cada respuesta del aviso (no de la persona), con los nombres del glosario:
 *  - útil: «Ya está arreglado», «Lo arreglo yo», «Crear tarea» (había que hacer algo) y «Esperando al cliente» (era real;
 *    falta un tercero);
 *  - ruido: «Falsa alarma» (el aviso no hacía falta);
 *  - criterio (ni útil ni ruido): «El cliente lo quiere así» (el aviso era correcto, la decisión es del cliente) y «Ya lo
 *    sabía» (tanda 6, R3b: es un acuse, no «este aviso sobraba»; también «Visto» en un aviso «Para que lo sepas»);
 *  - aplazado: «Posponer» (aún no se sabe).
 */
export const RESPONSE_CLASS: Record<ResponseKind, Exclude<UsefulClass, 'sin_respuesta'>> = {
  hecho: 'util',
  lo_hago_yo: 'util',
  encargar: 'util',
  esperando_cliente: 'util',
  no_es_problema: 'ruido',
  ya_lo_sabia: 'criterio',
  cliente_lo_quiere: 'criterio',
  posponer: 'aplazado'
};

/**
 * La última respuesta que cuenta: la última que no sea «Posponer», después de la última reapertura (reabrir deshace la
 * respuesta anterior). null si no hay ninguna; «posponer» si solo hay aplazamientos.
 */
export function lastResponse(responses: { response: string; createdAt: Date }[], reopenedAt: Date[] = []): ResponseKind | null {
  const cut = reopenedAt.reduce((m, d) => Math.max(m, d.getTime()), -Infinity);
  const live = responses.filter((r) => r.createdAt.getTime() > cut && (RESPONSES as readonly string[]).includes(r.response)).sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime());
  const decisive = live.filter((r) => r.response !== 'posponer');
  if (decisive.length) return decisive[decisive.length - 1].response as ResponseKind;
  return live.length ? 'posponer' : null;
}

/**
 * Lo que dijo la gente de un hallazgo (la clase de `lastResponse`). `fyi` se mantiene por compatibilidad: «Visto» en un
 * aviso «Para que lo sepas» ya era criterio (commit 89aefdf5) y lo sigue siendo, igual que «Ya lo sabía» en cualquier aviso.
 */
export function classifyFinding(responses: { response: string; createdAt: Date }[], reopenedAt: Date[] = [], fyi = false): UsefulClass {
  void fyi;
  const last = lastResponse(responses, reopenedAt);
  return last === null ? 'sin_respuesta' : RESPONSE_CLASS[last];
}

// --- Tasa y veredicto (puro) --------------------------------------------------------------------------------------------

/** Parte de avisos útiles por debajo de la cual una regla es ruidosa (la condición del día 17 del encendido: 60 %). */
export const USEFUL_TARGET = 0.6;
/**
 * Tanda 6 (Fable §3): en los cinco avisos críticos un aviso perdido cuesta mucho más que uno de sobra, así que se tolera
 * más ruido antes de proponer callarlos: objetivo del 40 %.
 */
export const CRITICAL_KINDS: ReadonlySet<FindingKind> = new Set<FindingKind>(['medicion_rota', 'lead_no_llega', 'llamadas', 'campana_parada_desbocada', 'rechazo_con_gasto']);
export const USEFUL_TARGET_CRITICAL = 0.4;
export const usefulTarget = (kind: FindingKind): number => (CRITICAL_KINDS.has(kind) ? USEFUL_TARGET_CRITICAL : USEFUL_TARGET);
/** Respuestas que dicen útil o ruido (con las marcas) por debajo de las que no se dice nada. */
export const MIN_DECIDED = 5;
/** Días hacia atrás que se miran. */
export const USEFUL_WINDOW_DAYS = 90;
/** Tanda 6 (R3): parte mínima del ruido que debe venir de la regla del umbral para proponer moverlo. */
export const RULE_NOISE_SHARE = 0.8;
/** Tanda 6 (Fable §3): cuentas distintas con ruido para proponer (con una sola, quizá es la cuenta y no la regla). */
export const MIN_NOISE_ACCOUNTS = 2;

/** Intervalo de Wilson al 95 % de una proporción (k de n). n = 0 → [0, 1]. */
export function wilson(k: number, n: number, z = 1.96): { low: number; high: number } {
  if (n <= 0) return { low: 0, high: 1 };
  const p = k / n;
  const den = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return { low: Math.max(0, mid - half), high: Math.min(1, mid + half) };
}

export type UsefulCounts = { util: number; ruido: number; criterio: number; aplazado: number; sinRespuesta: number; resueltoSolo: number; marcasReal: number; marcasFalsa: number; /** Tanda 6 (R3b): respuestas «Ya lo sabía» (no «Visto» en un aviso informativo). */ yaLoSabia?: number };
export type UsefulVerdict = 'sin_datos' | 'util' | 'dudosa' | 'ruidosa';

const emptyCounts = (): UsefulCounts => ({ util: 0, ruido: 0, criterio: 0, aplazado: 0, sinRespuesta: 0, resueltoSolo: 0, marcasReal: 0, marcasFalsa: 0, yaLoSabia: 0 });
const pct = (v: number) => `${Math.round(v * 100)} %`;

/** Útiles y ruido (respuestas y marcas) → tasa, intervalo y veredicto frente a `target`, con su texto. */
export function usefulVerdict(c: UsefulCounts, target: number = USEFUL_TARGET): { decided: number; useful: number; rate: number | null; low: number | null; high: number | null; verdict: UsefulVerdict; text: string } {
  const useful = c.util + c.marcasReal;
  const decided = useful + c.ruido + c.marcasFalsa;
  if (decided < MIN_DECIDED) {
    return { decided, useful, rate: decided ? useful / decided : null, low: null, high: null, verdict: 'sin_datos', text: `Sin datos: ${decided} respuesta${decided === 1 ? '' : 's'} que diga${decided === 1 ? '' : 'n'} si sirvió (hacen falta ${MIN_DECIDED}).` };
  }
  const rate = useful / decided;
  const { low, high } = wilson(useful, decided);
  const base = { decided, useful, rate, low, high };
  if (rate >= target) return { ...base, verdict: 'util', text: `Útil: ${useful} de ${decided} avisos sirvieron (${pct(rate)}).` };
  if (high < target) return { ...base, verdict: 'ruidosa', text: `Ruidosa: solo ${useful} de ${decided} avisos sirvieron (${pct(rate)}; con estos datos, como mucho un ${pct(high)}, por debajo del ${pct(target)}).` };
  return { ...base, verdict: 'dudosa', text: `Por debajo del ${pct(target)} (${useful} de ${decided}, ${pct(rate)}), pero con tan pocas respuestas puede ser azar: entre un ${pct(low)} y un ${pct(high)}.` };
}

// --- Reglas dentro de un tipo de hallazgo (puro; tanda 6, R3) -----------------------------------------------------------

/** Las reglas de cada tipo que agrupa varias (con umbrales distintos). Los demás tipos son una sola regla: su propio nombre. */
export const SUB_RULES: Partial<Record<FindingKind, string[]>> = {
  campana_parada_desbocada: ['parada_horas', 'parada_dia', 'desbocada', 'desbocada_dia', 'desbocada_mes'],
  ritmo_gasto: ['ritmo', 'agotado'],
  medicion_rota: ['racha', 'etiqueta', 'inflada'],
  lead_no_llega: ['latido', 'conciliacion'],
  llamadas: ['llamadas_cero', 'llamadas_perdidas'],
  lanzamiento: ['arranque', 'sin_lead'],
  pausado_aportaba: ['pausado', 'cierre', 'reactivar']
};

/** Regla de las marcas de la calibración de un tipo con varias reglas: la marca no dice de cuál es. */
export const UNKNOWN_RULE = 'desconocida';

export const RULE_LABEL: Record<string, string> = {
  parada_horas: 'parada (horas sin impresiones)',
  parada_dia: 'parada (caída del día)',
  parada: 'parada',
  desbocada: 'gasto desbocado de hoy',
  desbocada_dia: 'gasto de un día por encima del presupuesto',
  desbocada_mes: 'gasto del mes por encima del presupuesto',
  ritmo: 'ritmo del mes',
  agotado: 'presupuesto agotado antes de hora',
  racha: 'conversiones a cero',
  etiqueta: 'etiqueta de conversión perdida',
  inflada: 'conversiones de más',
  latido: 'ningún lead de ningún canal',
  conciliacion: 'menos leads de los que cuenta Google',
  llamadas_cero: 'llamadas a cero',
  llamadas_perdidas: 'llamadas que nadie coge',
  arranque: 'campaña que no arranca',
  sin_lead: 'gasto sin el primer lead',
  pausado: 'algo pausado que aportaba',
  cierre: 'cierre del cliente sin pausar',
  reactivar: 'reactivar tras el cierre',
  [UNKNOWN_RULE]: 'marcas de la calibración (no dicen de qué regla son)',
  otra: 'otra regla'
};
export const ruleLabel = (rule: string): string => RULE_LABEL[rule] ?? (rule in KIND_INFO ? KIND_INFO[rule as FindingKind].label.toLowerCase() : rule.replace(/_/g, ' '));

/**
 * La regla de un hallazgo dentro de su tipo, por su clave de causa (y, en la parada, por la rama guardada en la evidencia:
 * por horas o por día comparten clave). Los tipos de una sola regla devuelven el propio tipo.
 */
export function ruleOf(kind: FindingKind, causeKey: string, data?: unknown): string {
  const [p, ...rest] = String(causeKey ?? '').split(':');
  const last = rest[rest.length - 1] ?? '';
  switch (kind) {
    case 'campana_parada_desbocada': {
      if (p === 'parada') {
        const b = (data as { branch?: unknown } | null | undefined)?.branch;
        return b === 'dia' ? 'parada_dia' : b === 'horas' ? 'parada_horas' : 'parada';
      }
      if (p === 'desbocadadia') return 'desbocada_dia';
      if (p === 'desbocadames') return 'desbocada_mes';
      return p === 'desbocada' ? 'desbocada' : 'otra';
    }
    case 'ritmo_gasto':
      return p === 'agotado' ? 'agotado' : 'ritmo';
    case 'medicion_rota':
      return causeKey.includes(':etiqueta:') ? 'etiqueta' : causeKey.endsWith(':inflada') ? 'inflada' : 'racha';
    case 'lead_no_llega':
      return last === 'google' ? 'conciliacion' : 'latido';
    case 'llamadas':
      return p === 'llamadas_perdidas' ? 'llamadas_perdidas' : 'llamadas_cero';
    case 'lanzamiento':
      return last === 'arranque' ? 'arranque' : 'sin_lead';
    case 'pausado_aportaba':
      return p === 'cierre' ? 'cierre' : p === 'reactivar' ? 'reactivar' : 'pausado';
    default:
      return kind;
  }
}

// --- Propuesta de umbral (puro) -----------------------------------------------------------------------------------------

/**
 * El umbral que hace más callada cada REGLA (tanda 6, R3: antes uno por tipo) y cómo se mueve un paso (siempre hacia
 * avisar menos). Los α se mueven ÷ 3 (Fable §3: ÷ 10 alargaba un 50 % los días de silencio antes de avisar; ÷ 3, un 24 %).
 */
export const KNOBS: Record<string, { key: keyof Thresholds; step: (v: number) => number; why: string }> = {
  parada_horas: { key: 'paradaMinImpresiones', step: (v) => v * 1.5, why: 'pide más impresiones esperadas en el tramo antes de llamar «parada» a un cero' },
  parada_dia: { key: 'caidaPct', step: (v) => v + 0.1, why: 'pide una caída de impresiones mayor frente a lo normal de ese día' },
  desbocada: { key: 'desbocadaFactorTipico', step: (v) => v + 0.5, why: 'pide gastar más veces lo típico a esa hora antes de avisar' },
  desbocada_dia: { key: 'desbocadaDiaFactor', step: (v) => v + 0.3, why: 'pide que el gasto de un día pase más veces su presupuesto' },
  desbocada_mes: { key: 'desbocadaMesFactor', step: (v) => v + 0.05, why: 'pide que el gasto del mes pase más de lo que permite el presupuesto' },
  ritmo: { key: 'ritmoBanda', step: (v) => v * 1.5, why: 'ensancha la banda del ritmo desde el día 16; si el ruido llega en la primera quincena, las bandas de los días 1 a 15 se cambian a mano en Ajustes' },
  agotado: { key: 'agotadoMinDias', step: (v) => v + 1, why: 'pide más días de la semana con el presupuesto agotado antes de hora' },
  racha: { key: 'medicionAlfa', step: (v) => v / 3, why: 'pide una racha a cero tres veces más improbable antes de llamarla rota' },
  inflada: { key: 'medicionInfladaRatio', step: (v) => v + 0.5, why: 'pide que la tasa de conversión suba más veces antes de llamarla inflada' },
  latido: { key: 'leadsAlfa', step: (v) => v / 3, why: 'pide un silencio de leads tres veces más improbable' },
  conciliacion: { key: 'conciliacionAlfa', step: (v) => v / 3, why: 'pide una diferencia entre Google Ads y los leads recibidos tres veces más improbable' },
  llamadas_cero: { key: 'llamadasAlfa', step: (v) => v / 3, why: 'pide un silencio de llamadas tres veces más improbable' },
  llamadas_perdidas: { key: 'llamadasPerdidasPct', step: (v) => v + 0.1, why: 'pide que se pierda más parte de las llamadas' },
  sin_lead: { key: 'lanzamientoFactorCpa', step: (v) => v + 1, why: 'espera a más gasto sin el primer lead' },
  pausado: { key: 'pausadoPct', step: (v) => v * 2, why: 'solo avisa si lo pausado aportaba más parte de los leads' },
  rechazo_con_gasto: { key: 'rechazoPctInterrupcion', step: (v) => v * 2, why: 'interrumpe solo si el rechazo se lleva más parte del gasto (el resto va al parte)' },
  termino_come_gasto: { key: 'terminosNuevoPctDia', step: (v) => v * 1.5, why: 'pide que el término nuevo se lleve más parte del gasto del día' },
  caida_leads: { key: 'diagMinCambio', step: (v) => v + 0.1, why: 'pide un cambio mayor de leads o de CPL' }
};
/**
 * La regla de un aviso que gobierna un umbral (`ads_threshold_decisions.threshold_key`); null si ninguna regla de ese
 * aviso tiene ese umbral (decisiones de antes de la tanda 6 o umbrales que se cambian a mano).
 */
export function ruleOfThreshold(kind: FindingKind, key: string): string | null {
  return (SUB_RULES[kind] ?? [kind]).find((r) => KNOBS[r]?.key === key) ?? null;
}

/** Por qué no hay umbral que tocar en los tipos sin ninguno. */
export const NO_KNOB: Partial<Record<FindingKind, string>> = {
  cuenta_no_sirve: 'Es un hecho comprobado, no un umbral: si avisa de más, falla la comprobación (díselo al técnico).',
  landing_caida: 'Es un hecho comprobado, no un umbral: si avisa de más, falla la comprobación de la página (díselo al técnico).',
  fuente_sin_datos: 'Es un hecho de nuestras descargas, no un umbral: si avisa de más, díselo al técnico.',
  cambio_ajeno: 'No tiene un umbral que lo haga más callado. Si avisa de cambios de la propia agencia, añade sus correos o su dominio en Ajustes; si es el cliente, «El cliente lo quiere así».',
  lote_terminos: 'Es la rutina semanal de términos, no una alarma.'
};

/** Redondeo a 3 cifras significativas (0,15 y no 0,15000000000000002). */
const nice = (v: number) => Number(v.toPrecision(3));
const numEs = (v: number) => num(v, 6);

/** Los α de silencio: con qué ritmo se cuentan los días de silencio en la frase llana. */
const SILENCE_UNIT: Partial<Record<keyof Thresholds, { per: string; none: string }>> = {
  medicionAlfa: { per: '1 conversión al día', none: 'conversiones' },
  leadsAlfa: { per: '1 lead al día', none: 'leads' },
  llamadasAlfa: { per: '1 llamada al día', none: 'llamadas' }
};
/** Días de silencio para que un cero sea tan improbable como α con 1 al día (Poisson: e^−d = α). */
export const silenceDays = (alpha: number): number => -Math.log(alpha);

export type ThresholdProposal = {
  key: keyof Thresholds;
  label: string;
  from: number;
  to: number;
  /** La propuesta en palabras llanas (para la gestora). */
  text: string;
  /** El umbral y sus valores (va en «Detalles técnicos»). */
  detail: string;
  /** La regla cuyo umbral se mueve. */
  rule: string;
};

/** Un paso hacia «más callado» del umbral de una regla (o de un tipo de una sola regla), dentro de sus límites; null + motivo si no hay propuesta. */
export function proposeThreshold(rule: string, t: Thresholds): { proposal: ThresholdProposal | null; reason: string | null } {
  const k = KNOBS[rule];
  if (!k) return { proposal: null, reason: NO_KNOB[rule as FindingKind] ?? `«${ruleLabel(rule)}» no tiene un umbral que se ajuste solo: se cambia a mano en Ajustes o se revisa con el técnico.` };
  const lim = THRESHOLD_LIMITS[k.key];
  const from = t[k.key];
  const to = nice(Math.min(lim.max, Math.max(lim.min, k.step(from))));
  if (to === from) return { proposal: null, reason: `«${lim.label}» ya está en su límite (${numEs(from)}): revisa la regla con el técnico.` };
  const detail = `«${lim.label}» de ${numEs(from)} a ${numEs(to)}.`;
  const unit = SILENCE_UNIT[k.key];
  // Fable (§4): «umbral α de 0,01 a 0,001» no se entiende. En palabras: días de silencio antes de avisar.
  const text = unit
    ? `Propuesta: esperar más días de silencio antes de avisar. En una cuenta de ${unit.per}, avisaría tras unos ${num(silenceDays(to), 1)} días sin ${unit.none} en vez de ${num(silenceDays(from), 1)} (cálculo sencillo; con la variación real de cada cuenta, algo más).`
    : `Propuesta: avisar menos. El cambio ${k.why}.`;
  return { proposal: { key: k.key, label: lim.label, from, to, text, detail, rule }, reason: null };
}

// --- Recuento por regla y por cuenta (puro) -----------------------------------------------------------------------------

/** Un hallazgo ya clasificado. */
export type FindingFact = {
  kind: FindingKind;
  accountId: string;
  cls: UsefulClass;
  startedAt: Date;
  resolvedAlone: boolean;
  /** Horas hasta la primera respuesta (null sin respuesta). */
  hours: number | null;
  /** Tanda 6 (R3): la regla dentro del tipo (`ruleOf`); sin ella, el propio tipo. */
  rule?: string;
  /** Tanda 6 (R3b): la respuesta que cuenta es «Ya lo sabía» en un aviso que no es «Para que lo sepas». */
  known?: boolean;
  /** Para casar con los episodios de la vista previa (hueco 1 de Fable). */
  causeKey?: string;
};
/** Una marca de la calibración ya resuelta (regla y cuenta). */
export type MarkFact = { kind: FindingKind; accountId: string; mark: 'real' | 'falsa'; at: Date };

export type AccountUsefulness = UsefulCounts & { accountId: string; name: string; decided: number; useful: number };
export type RuleNoise = { rule: string; label: string; noise: number };
export type KindUsefulness = UsefulCounts & {
  kind: FindingKind;
  label: string;
  n: number;
  /** Objetivo de útiles de este tipo (40 % en los críticos, 60 % en el resto). */
  target: number;
  decided: number;
  useful: number;
  rate: number | null;
  low: number | null;
  high: number | null;
  verdict: UsefulVerdict;
  text: string;
  /** Mediana de horas hasta la primera respuesta. */
  medianHours: number | null;
  /** Desde cuándo cuenta (la última decisión sobre su umbral o el inicio de la ventana). */
  since: string;
  sinceDecision: boolean;
  /** Revisor de la tanda 5: en un aviso de varias reglas, desde cuándo cuenta cada regla con una decisión de umbral. */
  ruleSince?: { rule: string; label: string; since: string }[];
  accounts: AccountUsefulness[];
  /** Tanda 6 (R3): de qué regla viene el ruido (solo si hay ruido), de más a menos. */
  noiseByRule: RuleNoise[];
  /** Si el ruido viene casi todo de una cuenta, se dice (quizá es la cuenta y no la regla). */
  concentration: string | null;
  /** Tanda 6 (R3b): «llega cuando ya se sabe» si «Ya lo sabía» pasa de la mitad de las respuestas. */
  knownHint: string | null;
  /** Tanda 6: más de la mitad sin respuesta (señal de cansancio). */
  silenceHint: string | null;
  proposal: ThresholdProposal | null;
  /** Por qué no hay propuesta (solo si la regla es ruidosa). */
  noProposal: string | null;
};

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function add(c: UsefulCounts, f: FindingFact) {
  if (f.cls === 'util') c.util++;
  else if (f.cls === 'ruido') c.ruido++;
  else if (f.cls === 'criterio') {
    c.criterio++;
    if (f.known) c.yaLoSabia = (c.yaLoSabia ?? 0) + 1;
  } else if (f.cls === 'aplazado') c.aplazado++;
  else {
    c.sinRespuesta++;
    if (f.resolvedAlone) c.resueltoSolo++;
  }
}

/** Qué se responde en una cuenta concreta cuando el ruido es suyo (con los textos de los botones). */
const ACCOUNT_ADVICE = `En esa cuenta, responde «${RESPONSE_HISTORY.cliente_lo_quiere}» si es una decisión del cliente, o «${RESPONSE_HISTORY.no_es_problema}» si el aviso sobra.`;

/**
 * Propuesta (o su motivo) de un tipo ruidoso (tanda 6, R3): ruido en al menos 2 cuentas y sin concentrarse en una; al
 * menos el 80 % del ruido de una sola regla; y esa regla con un umbral que mover.
 */
function proposalFor(kind: FindingKind, t: Thresholds, noiseByRule: RuleNoise[], noise: number, noiseAccounts: AccountUsefulness[], concentration: string | null): { proposal: ThresholdProposal | null; reason: string | null } {
  const rules = SUB_RULES[kind] ?? [kind];
  if (!rules.some((r) => KNOBS[r])) return { proposal: null, reason: NO_KNOB[kind] ?? 'Sin umbral que ajustar.' };
  if (noiseAccounts.length < MIN_NOISE_ACCOUNTS)
    return { proposal: null, reason: `El ruido sale de una sola cuenta${noiseAccounts[0] ? ` («${noiseAccounts[0].name}»)` : ''}: no se cambia el umbral de todas. ${ACCOUNT_ADVICE}` };
  if (concentration) return { proposal: null, reason: `No se propone cambiar el umbral de todas las cuentas. ${ACCOUNT_ADVICE}` };
  const top = noiseByRule[0];
  if (!top || noise <= 0 || top.noise / noise < RULE_NOISE_SHARE) {
    const parts = noiseByRule.map((r) => `${r.label} ${r.noise}`).join(', ');
    return { proposal: null, reason: `El ruido viene de varias reglas de este aviso (${parts}): ningún umbral solo lo arregla. Míralas a mano en Ajustes.` };
  }
  const p = proposeThreshold(top.rule, t);
  if (!p.proposal && !KNOBS[top.rule]) return { proposal: null, reason: `El ruido viene de «${top.label}» (${top.noise} de ${noise}): su umbral se cambia a mano en Ajustes o se revisa con el técnico.` };
  return p;
}

/**
 * Recuento por regla: los hallazgos y las marcas desde `sinceOf(kind)` (la última decisión sobre su umbral, o el inicio de
 * la ventana), su veredicto (con el objetivo del tipo) y, si es ruidosa, la propuesta de umbral con los umbrales de hoy.
 */
export function tallyUsefulness(
  facts: FindingFact[],
  marks: MarkFact[],
  opts: { from: Date; decidedAt: Partial<Record<FindingKind, Date>>; names: Map<string, string>; t: Thresholds; decidedAtByRule?: Record<string, Date> }
): Record<FindingKind, KindUsefulness> {
  const out = {} as Record<FindingKind, KindUsefulness>;
  const later = (a: Date, b: Date | undefined) => (b && b > a ? b : a);
  for (const kind of Object.keys(KIND_INFO) as FindingKind[]) {
    // Revisor de la tanda 5 (punto medio): tras decidir el umbral de UNA regla, solo esa regla vuelve a contar desde cero;
    // las demás reglas del mismo aviso siguen con su recuento. `decidedAt` (por tipo) queda para las decisiones antiguas
    // cuyo umbral no corresponde a ninguna regla: esas reinician el tipo entero, como antes.
    const kindDec = opts.decidedAt[kind];
    const rules = SUB_RULES[kind] ?? [kind];
    const ruleDecs = rules.map((r) => opts.decidedAtByRule?.[r]).filter((d): d is Date => Boolean(d));
    const sinceOfRule = (rule: string | undefined) => later(later(opts.from, kindDec), opts.decidedAtByRule?.[rule ?? kind]);
    // Las marcas de un aviso de varias reglas no dicen de cuál son: cuentan desde la decisión más reciente del aviso (prudente).
    const sinceMarks = ruleDecs.reduce((m, d) => later(m, d), later(opts.from, kindDec));
    const since = sinceMarks;
    const dec = since > opts.from ? since : undefined;
    const fs = facts.filter((f) => f.kind === kind && f.startedAt >= sinceOfRule(f.rule));
    const ms = marks.filter((m) => m.kind === kind && m.at >= sinceMarks);
    const c = emptyCounts();
    const per = new Map<string, UsefulCounts>();
    const of = (id: string) => per.get(id) ?? (per.set(id, emptyCounts()), per.get(id)!);
    const multi = Boolean(SUB_RULES[kind]);
    const byRule = new Map<string, number>();
    const noiseIn = (rule: string) => byRule.set(rule, (byRule.get(rule) ?? 0) + 1);
    for (const f of fs) {
      add(c, f);
      add(of(f.accountId), f);
      if (f.cls === 'ruido') noiseIn(f.rule ?? (multi ? UNKNOWN_RULE : kind));
    }
    for (const m of ms) {
      if (m.mark === 'real') {
        c.marcasReal++;
        of(m.accountId).marcasReal++;
      } else {
        c.marcasFalsa++;
        of(m.accountId).marcasFalsa++;
        // Una marca no dice de qué regla es: en un tipo de varias reglas cuenta en contra de la propuesta (prudente).
        noiseIn(multi ? UNKNOWN_RULE : kind);
      }
    }
    const target = usefulTarget(kind);
    const v = usefulVerdict(c, target);
    const accounts: AccountUsefulness[] = [...per].map(([accountId, a]) => ({ ...a, accountId, name: opts.names.get(accountId) ?? 'Cuenta', useful: a.util + a.marcasReal, decided: a.util + a.marcasReal + a.ruido + a.marcasFalsa })).sort((x, y) => y.ruido + y.marcasFalsa - (x.ruido + x.marcasFalsa) || x.name.localeCompare(y.name));
    const noise = c.ruido + c.marcasFalsa;
    const top = accounts[0];
    const topNoise = top ? top.ruido + top.marcasFalsa : 0;
    const concentration = accounts.length > 1 && noise >= 3 && topNoise / noise >= 0.6 ? `El ruido viene sobre todo de «${top.name}» (${topNoise} de ${noise}): quizá es esa cuenta y no la regla. Mírala antes de cambiar el umbral para todas.` : null;
    const noiseByRule: RuleNoise[] = [...byRule].map(([rule, n]) => ({ rule, label: ruleLabel(rule), noise: n })).sort((x, y) => y.noise - x.noise || x.label.localeCompare(y.label));
    const noiseAccounts = accounts.filter((a) => a.ruido + a.marcasFalsa > 0);
    const p = v.verdict === 'ruidosa' ? proposalFor(kind, opts.t, noiseByRule, noise, noiseAccounts, concentration) : { proposal: null, reason: null };
    // R3b: «Ya lo sabía» en más de la mitad de las respuestas (con al menos 3) → llega tarde o avisa de cambios propios.
    const answered = c.util + c.ruido + c.criterio;
    const known = c.yaLoSabia ?? 0;
    const knownHint = known >= 3 && known / answered > 0.5 ? `Llega cuando ya se sabe (${known} de ${answered} respuestas son «${RESPONSE_HISTORY.ya_lo_sabia}»): mira si llega tarde o si avisa de cambios propios. Subir un umbral no lo arregla.` : null;
    const silenceHint = fs.length >= MIN_DECIDED && c.sinRespuesta / fs.length > 0.5 ? `Más de la mitad se quedaron sin respuesta (${c.sinRespuesta} de ${fs.length}): puede ser cansancio de avisos.` : null;
    out[kind] = {
      ...c,
      kind,
      label: KIND_INFO[kind].label,
      n: KIND_INFO[kind].n,
      target,
      ...v,
      medianHours: median(fs.map((f) => f.hours).filter((h): h is number => h !== null)),
      since: since.toISOString(),
      sinceDecision: Boolean(dec && dec > opts.from),
      ruleSince: SUB_RULES[kind] ? rules.filter((r) => opts.decidedAtByRule?.[r] && opts.decidedAtByRule[r] > opts.from).map((r) => ({ rule: r, label: ruleLabel(r), since: opts.decidedAtByRule![r].toISOString() })) : [],
      accounts,
      noiseByRule,
      concentration,
      knownHint,
      silenceHint,
      proposal: p.proposal,
      noProposal: p.reason
    };
  }
  return out;
}

// --- Con la base de datos -----------------------------------------------------------------------------------------------

/** Fechas de las reaperturas guardadas en la evidencia (`evidence.reopened[].at`). */
function reopenDates(evidence: unknown): Date[] {
  const list = (evidence as { reopened?: unknown } | null)?.reopened;
  if (!Array.isArray(list)) return [];
  return list.map((e) => new Date(String((e as { at?: unknown })?.at ?? ''))).filter((d) => Number.isFinite(d.getTime()));
}

/** Hallazgos de la ventana (cuentas del modo actual) con sus respuestas, ya clasificados. */
async function loadFacts(tenantId: string, simulated: boolean, from: Date): Promise<FindingFact[]> {
  const rows = await db
    .select({ id: adsFindings.id, kind: adsFindings.kind, causeKey: adsFindings.causeKey, accountId: adsFindings.accountId, status: adsFindings.status, startedAt: adsFindings.episodeStartedAt, evidence: adsFindings.evidence })
    .from(adsFindings)
    .innerJoin(adsAccounts, eq(adsAccounts.id, adsFindings.accountId))
    .where(and(eq(adsFindings.tenantId, tenantId), eq(adsAccounts.simulated, simulated), gte(adsFindings.episodeStartedAt, from)));
  if (!rows.length) return [];
  const byFinding = new Map<string, { response: string; createdAt: Date }[]>();
  // Por tandas de 500 ids: con 25 cuentas y 90 días caben de sobra en una o dos.
  for (let i = 0; i < rows.length; i += 500) {
    const ids = rows.slice(i, i + 500).map((r) => r.id);
    const rs = await db
      .select({ findingId: adsFindingResponses.findingId, response: adsFindingResponses.response, createdAt: adsFindingResponses.createdAt })
      .from(adsFindingResponses)
      .where(and(eq(adsFindingResponses.tenantId, tenantId), inArray(adsFindingResponses.findingId, ids)));
    for (const r of rs) byFinding.set(r.findingId, [...(byFinding.get(r.findingId) ?? []), r]);
  }
  return rows
    .filter((r) => r.accountId && r.kind in KIND_INFO)
    .map((r) => {
      const rs = byFinding.get(r.id) ?? [];
      const first = rs.reduce<Date | null>((m, x) => (!m || x.createdAt < m ? x.createdAt : m), null);
      const ev = r.evidence as { fyi?: unknown; data?: unknown } | null;
      const last = lastResponse(rs, reopenDates(r.evidence));
      const cls: UsefulClass = last === null ? 'sin_respuesta' : RESPONSE_CLASS[last];
      const kind = r.kind as FindingKind;
      return {
        kind,
        accountId: r.accountId!,
        cls,
        startedAt: r.startedAt,
        resolvedAlone: cls === 'sin_respuesta' && r.status === 'resuelto',
        hours: first ? Math.max(0, (first.getTime() - r.startedAt.getTime()) / 3_600_000) : null,
        // Tanda 6 (R3): la regla dentro del tipo; (R3b) «Ya lo sabía» fuera de los avisos «Para que lo sepas».
        rule: ruleOf(kind, r.causeKey, ev?.data),
        causeKey: r.causeKey,
        known: last === 'ya_lo_sabia' && ev?.fyi !== true
      };
    });
}

/**
 * Hueco 1 (Fable, veredicto final): las respuestas reales de Hoy (útil o falsa alarma) de los hallazgos de la ventana, para
 * que «qué habrías perdido» no dé un visto verde sin saber. Quien llama ya comprobó el permiso.
 */
export async function loadAnswerFacts(tenantId: string, simulated: boolean, from: Date): Promise<{ accountId: string; causeKey: string; day: string; cls: UsefulClass }[]> {
  return (await loadFacts(tenantId, simulated, from)).filter((f) => f.cls === 'util' || f.cls === 'ruido').map((f) => ({ accountId: f.accountId, causeKey: f.causeKey ?? '', day: f.startedAt.toISOString().slice(0, 10), cls: f.cls }));
}

/** Las marcas de la calibración, con su regla y su cuenta (las copiadas de antes se buscan en la repetición guardada). */
async function loadMarkFacts(tenantId: string, accountIds: Set<string>, from: Date): Promise<MarkFact[]> {
  const rows = (await loadMarkRows(tenantId)).filter((m) => m.markedAt >= from);
  // Solo las marcas copiadas de antes (sin regla ni cuenta) necesitan la repetición guardada; las que ya no están en ella
  // no se pueden atribuir y quedan fuera de la tasa.
  const st = rows.some((m) => !m.kind || !m.accountId) ? await loadCalibration(tenantId) : null;
  const out: MarkFact[] = [];
  for (const m of rows) {
    if (m.markedAt < from) continue;
    const where = m.kind && m.accountId ? { kind: m.kind as FindingKind, accountId: m.accountId } : findExample(st, m.id);
    if (!where || !(where.kind in KIND_INFO) || !accountIds.has(where.accountId)) continue;
    out.push({ kind: where.kind, accountId: where.accountId, mark: m.mark, at: m.markedAt });
  }
  return out;
}

export type ThresholdDecisionRow = { id: string; kind: FindingKind; label: string; thresholdKey: string; from: number; to: number; decision: 'aprobada' | 'descartada'; useful: number; noise: number; note: string | null; by: string | null; at: string };

async function loadDecisions(tenantId: string): Promise<ThresholdDecisionRow[]> {
  const rows = await db.select().from(adsThresholdDecisions).where(eq(adsThresholdDecisions.tenantId, tenantId)).orderBy(desc(adsThresholdDecisions.decidedAt)).limit(200);
  return rows
    .filter((r) => r.kind in KIND_INFO)
    .map((r) => ({ id: r.id, kind: r.kind as FindingKind, label: KIND_INFO[r.kind as FindingKind].label, thresholdKey: r.thresholdKey, from: Number(r.fromValue), to: Number(r.toValue), decision: r.decision === 'aprobada' ? 'aprobada' : 'descartada', useful: r.useful, noise: r.noise, note: r.note, by: r.decidedByName, at: r.decidedAt.toISOString() }));
}

export type UsefulnessView = { simulated: boolean; from: string; kinds: KindUsefulness[]; decisions: ThresholdDecisionRow[]; totals: { decided: number; useful: number; rate: number | null; sinRespuesta: number } };

/** Lo que enseña Aprendizaje: la tasa de cada regla (en el orden del catálogo), las propuestas y las decisiones. */
export async function usefulnessView(tenantId: string, now: Date = new Date()): Promise<UsefulnessView> {
  const settings = await getSettingsRow(tenantId);
  const simulated = settings?.authMode === 'sim';
  const from = new Date(now.getTime() - USEFUL_WINDOW_DAYS * 86_400_000);
  const accounts = await listAccounts(tenantId, { simulated });
  const names = new Map(accounts.map((a) => [a.id, a.name ?? a.customerId]));
  const [facts, marks, decisions] = await Promise.all([loadFacts(tenantId, simulated, from), loadMarkFacts(tenantId, new Set(names.keys()), from), loadDecisions(tenantId)]);
  const decidedAt: Partial<Record<FindingKind, Date>> = {};
  const decidedAtByRule: Record<string, Date> = {};
  // Las decisiones vienen de la más reciente a la más antigua: la primera de cada regla (o de cada tipo) es la que cuenta.
  for (const d of decisions) {
    const rule = ruleOfThreshold(d.kind, d.thresholdKey);
    if (rule) {
      if (!decidedAtByRule[rule]) decidedAtByRule[rule] = new Date(d.at);
    } else if (!decidedAt[d.kind]) decidedAt[d.kind] = new Date(d.at);
  }
  const byKind = tallyUsefulness(facts, marks, { from, decidedAt, decidedAtByRule, names, t: mergeThresholds((settings?.state as { thresholds?: unknown } | undefined)?.thresholds) });
  const kinds = Object.values(byKind).sort((x, y) => x.n - y.n);
  const decided = kinds.reduce((s, k) => s + k.decided, 0);
  const useful = kinds.reduce((s, k) => s + k.useful, 0);
  return { simulated, from: from.toISOString(), kinds, decisions: decisions.slice(0, 20), totals: { decided, useful, rate: decided ? useful / decided : null, sinRespuesta: kinds.reduce((s, k) => s + k.sinRespuesta, 0) } };
}

/** Solo la tasa por regla (para la calibración de Ajustes). */
export async function usefulByKind(tenantId: string, now: Date = new Date()): Promise<Record<FindingKind, KindUsefulness>> {
  const v = await usefulnessView(tenantId, now);
  return Object.fromEntries(v.kinds.map((k) => [k.kind, k])) as Record<FindingKind, KindUsefulness>;
}

/** Error con un mensaje para el usuario (el resto, genérico). */
export class UsefulnessError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
  }
}

/**
 * Aprobar o descartar la propuesta de umbral de una regla. Se recalcula en el servidor (nunca se fía del navegador) y debe
 * coincidir con lo que vio la persona (`expectTo`): si cambió entretanto, no se aplica. Aprobar cambia el umbral con el
 * guardado normal de Ajustes (dentro de sus límites); las dos dejan rastro y la tasa de esa regla vuelve a contar.
 */
export async function decideThresholdProposal(
  tenantId: string,
  kind: FindingKind,
  decision: 'aprobada' | 'descartada',
  expect: { key: string; to: number },
  user: { id: number; name: string },
  note: string | null,
  apply: (key: keyof Thresholds, value: number) => Promise<void>
): Promise<ThresholdProposal> {
  // Revisor: en una transacción con un candado por agencia y aviso. Dos personas aprobando a la vez: la segunda espera,
  // recalcula, ve la decisión de la primera (la cuenta se reinició) y no encuentra propuesta. El rastro se escribe antes
  // de cambiar el umbral: si el cambio falla, la transacción deshace el rastro; nunca queda un umbral movido sin rastro.
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`ads_umbral:${tenantId}:${kind}`}))`);
    const view = await usefulnessView(tenantId);
    const k = view.kinds.find((x) => x.kind === kind);
    const p = k?.proposal;
    if (!k || !p) throw new UsefulnessError('Ya no hay ninguna propuesta para ese aviso: recarga la página.');
    if (p.key !== expect.key || p.to !== expect.to) throw new UsefulnessError('La propuesta ha cambiado desde que abriste la página: recarga y vuelve a mirarla.');
    // Fable (tanda 5, B1): los umbrales son de toda la agencia. Con datos simulados no se cambia ninguno de verdad.
    if (decision === 'aprobada' && view.simulated) throw new UsefulnessError('En modo simulado no se cambian los umbrales de verdad: las cifras son de cuentas de prueba.');
    await tx.insert(adsThresholdDecisions).values({
      tenantId,
      kind,
      thresholdKey: p.key,
      fromValue: String(p.from),
      toValue: String(p.to),
      decision,
      useful: k.useful,
      noise: k.decided - k.useful,
      note: note ? note.slice(0, 500) : null,
      decidedBy: user.id,
      decidedByName: user.name.slice(0, 120)
    });
    if (decision === 'aprobada') await apply(p.key, p.to);
    return p;
  });
}
