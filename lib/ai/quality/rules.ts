// Calidad de la IA (agencia autónoma, fase 2): reglas PURAS del juez, la ficha y el mecánico. Sin base de datos ni red;
// se prueban en tests/agencia-fase2.test.ts.

export type CriterionKind = 'codigo' | 'ia';
export type RubricCriterion = { key: string; label: string; weight: number; kind: CriterionKind; must?: boolean };
export type CriterionResult = { key: string; label: string; kind: CriterionKind; weight: number; must: boolean; pass: boolean; reason: string };
export type RubricMode = 'apagado' | 'sombra' | 'previo' | 'muestreo' | 'ambos';
export type HumanOutcome = 'aprobado' | 'corregido' | 'rechazado';

export const RUBRIC_MODES: RubricMode[] = ['apagado', 'sombra', 'previo', 'muestreo', 'ambos'];
export const MODE_LABEL: Record<RubricMode, string> = {
  apagado: 'Apagado',
  sombra: 'En sombra (solo anota)',
  previo: 'Antes de aprobar',
  muestreo: 'Por muestreo',
  ambos: 'Antes de aprobar y por muestreo'
};

/** M8: calibración mínima para que el juez deje de estar en sombra. */
export const CALIBRATION = { minCases: 30, minAgreement: 0.85 } as const;

/** Modelos del juez por defecto (M8: otro modelo de Anthropic distinto del que produjo). */
export const JUDGE_SONNET = 'claude-sonnet-5-5';
export const JUDGE_OPUS = 'claude-opus-5-5';

/** Familia del modelo, para saber si juez y productor comparten puntos ciegos. */
export function modelFamily(model: string | null | undefined): string | null {
  if (!model) return null;
  const m = model.toLowerCase();
  for (const f of ['opus', 'sonnet', 'haiku']) if (m.includes(f)) return `claude-${f}`;
  if (/gpt|^o\d|openai/.test(m)) return 'openai';
  if (m.includes('gemini')) return 'gemini';
  if (m.includes('deepseek')) return 'deepseek';
  return m.replace(/-\d{8}$/, '');
}

/** ¿El juez es independiente del productor? Productor desconocido o misma familia: no (no cuenta para la ficha). */
export function isIndependent(producer: string | null | undefined, judge: string | null | undefined): boolean {
  const p = modelFamily(producer);
  const j = modelFamily(judge);
  if (!p || !j) return false;
  return p !== j;
}

/**
 * Qué juez usar (M8). Otro proveedor solo si la rúbrica lo dice (y eso lo decide el dueño al guardarla). Si la rúbrica fija
 * un modelo de Anthropic, ese. Si no: Sonnet para lo que escribe Opus o Haiku, Opus para lo que escribe Sonnet.
 */
export function chooseJudge(producerModel: string | null, rubric: { judgeProvider: string | null; judgeModel: string | null } | null): { provider: string; model: string | null } {
  const prov = rubric?.judgeProvider?.trim() || 'anthropic';
  if (prov !== 'anthropic') return { provider: prov, model: null };
  const fixed = rubric?.judgeModel?.trim();
  if (fixed && /^claude-[a-z0-9-]+$/.test(fixed)) return { provider: 'anthropic', model: fixed };
  return { provider: 'anthropic', model: modelFamily(producerModel) === 'claude-sonnet' ? JUDGE_OPUS : JUDGE_SONNET };
}

/** Nota ponderada 0-1. Si falla un criterio obligatorio, 0. */
export function weightedScore(results: Pick<CriterionResult, 'weight' | 'pass' | 'must'>[]): number {
  if (!results.length) return 0;
  if (results.some((r) => r.must && !r.pass)) return 0;
  const total = results.reduce((s, r) => s + Math.max(0, r.weight), 0);
  if (total <= 0) return 0;
  return Math.round((results.reduce((s, r) => s + (r.pass ? Math.max(0, r.weight) : 0), 0) / total) * 1000) / 1000;
}

/** Muestreo determinista (FNV-1a): el mismo elemento siempre entra o no entra con el mismo porcentaje. */
export function sampled(refId: string, pct: number): boolean {
  if (pct >= 100) return true;
  if (pct <= 0) return false;
  let h = 0x811c9dc5;
  for (let i = 0; i < refId.length; i++) {
    h ^= refId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % 100 < pct;
}

/** Acuerdo juez-persona: solo revisiones independientes con decisión humana; «el juez se equivoca» cuenta como desacuerdo. */
export function agreement(rows: { passed: boolean | null; humanOutcome: string | null; judgeDisputed: boolean; independent: boolean }[]): { n: number; agree: number; pct: number | null } {
  const useful = rows.filter((r) => r.independent && r.passed !== null && (r.humanOutcome === 'aprobado' || r.humanOutcome === 'corregido' || r.humanOutcome === 'rechazado'));
  const agree = useful.filter((r) => !r.judgeDisputed && r.passed === (r.humanOutcome === 'aprobado')).length;
  return { n: useful.length, agree, pct: useful.length ? agree / useful.length : null };
}

export function isCalibrated(a: { n: number; pct: number | null }): boolean {
  return a.n >= CALIBRATION.minCases && a.pct !== null && a.pct >= CALIBRATION.minAgreement;
}

/** M8: el juez nace en sombra; el modo de la rúbrica solo cuenta cuando está calibrado. */
export function effectiveMode(mode: RubricMode, calibrated: boolean): RubricMode {
  if (mode === 'apagado') return 'apagado';
  return calibrated ? mode : 'sombra';
}

/** ¿Este modo revisa por muestreo? (en sombra también, para poder calibrar). */
export const samplesIn = (mode: RubricMode) => mode === 'sombra' || mode === 'muestreo' || mode === 'ambos';
/** ¿Este modo revisa antes de aprobar? (en sombra también, solo anota). */
export const previewsIn = (mode: RubricMode) => mode === 'sombra' || mode === 'previo' || mode === 'ambos';

/** Deriva: la nota de los últimos 7 días cae 10 puntos o más frente a los 28 anteriores tras cambiar el modelo o el prompt. */
export function detectDrift(last7: number | null, prev28: number | null, changed: boolean): boolean {
  if (last7 === null || prev28 === null || !changed) return false;
  return prev28 - last7 >= 0.1;
}

/** Valida los criterios de una rúbrica (al guardar). */
export function validateCriteria(raw: unknown): { ok: true; criteria: RubricCriterion[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || !raw.length) return { ok: false, error: 'La rúbrica necesita al menos un criterio.' };
  if (raw.length > 12) return { ok: false, error: 'Como mucho 12 criterios.' };
  const out: RubricCriterion[] = [];
  const keys = new Set<string>();
  for (const c of raw as Record<string, unknown>[]) {
    const key = String(c?.key ?? '').trim();
    const label = String(c?.label ?? '').trim();
    const weight = Number(c?.weight);
    const kind = c?.kind === 'codigo' ? 'codigo' : c?.kind === 'ia' ? 'ia' : null;
    if (!/^[a-z0-9_]{2,60}$/.test(key)) return { ok: false, error: `Clave de criterio no válida: «${key}» (minúsculas, números y _).` };
    if (keys.has(key)) return { ok: false, error: `Criterio repetido: ${key}.` };
    if (!label || label.length > 200) return { ok: false, error: `El criterio ${key} necesita una descripción (máx. 200).` };
    if (!Number.isInteger(weight) || weight < 1 || weight > 10) return { ok: false, error: `El peso de ${key} debe ser un entero entre 1 y 10.` };
    if (!kind) return { ok: false, error: `El criterio ${key} debe ser «codigo» o «ia».` };
    keys.add(key);
    out.push({ key, label, weight, kind, must: Boolean(c?.must) });
  }
  return { ok: true, criteria: out };
}

/** Lee la respuesta del juez. Un criterio de IA que no evalúe cuenta como no cumplido (nunca se da por bueno). */
export function parseJudgeOutput(raw: string, criteria: RubricCriterion[]): { results: Map<string, { pass: boolean; reason: string }>; comment: string } | null {
  const txt = raw.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  const start = txt.indexOf('{');
  const end = txt.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let data: unknown;
  try {
    data = JSON.parse(txt.slice(start, end + 1));
  } catch {
    return null;
  }
  const list = (data as { criterios?: unknown }).criterios;
  if (!Array.isArray(list)) return null;
  const results = new Map<string, { pass: boolean; reason: string }>();
  for (const c of criteria.filter((x) => x.kind === 'ia')) results.set(c.key, { pass: false, reason: 'El juez no lo evaluó.' });
  for (const item of list as Record<string, unknown>[]) {
    const key = String(item?.clave ?? '');
    if (!results.has(key)) continue;
    results.set(key, { pass: item?.cumple === true, reason: String(item?.motivo ?? '').slice(0, 300) });
  }
  return { results, comment: String((data as { comentario?: unknown }).comentario ?? '').slice(0, 500) };
}

/** Huecos entre llaves de un prompt: el mecánico nunca puede quitar uno. */
export const placeholdersOf = (s: string) => new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));

/** ¿El arreglo conserva todos los huecos del prompt original? */
export function keepsPlaceholders(before: { system: string; user: string }, after: { system: string; user: string }): string[] {
  const had = new Set([...placeholdersOf(before.system), ...placeholdersOf(before.user)]);
  const has = new Set([...placeholdersOf(after.system), ...placeholdersOf(after.user)]);
  return [...had].filter((p) => !has.has(p));
}

/** Coseno entre dos vectores. */
export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Agrupa por parecido (voraz, umbral de coseno). Devuelve grupos de índices. Sin vectores, cada uno va solo. */
export function groupBySimilarity(vectors: (number[] | null)[], threshold = 0.82): number[][] {
  const groups: { centroid: number[] | null; idx: number[] }[] = [];
  vectors.forEach((v, i) => {
    if (!v) {
      groups.push({ centroid: null, idx: [i] });
      return;
    }
    const best = groups.map((g, gi) => ({ gi, s: g.centroid ? cosine(g.centroid, v) : -1 })).sort((a, b) => b.s - a.s)[0];
    if (best && best.s >= threshold) groups[best.gi].idx.push(i);
    else groups.push({ centroid: v, idx: [i] });
  });
  return groups.map((g) => g.idx);
}

/** ¿El arreglo mejora? Exige no empeorar el examen y que el caso añadido (el que falló) pase con el arreglo. */
export function fixVerdict(scoreBefore: number | null, scoreAfter: number | null, addedCasePassedAfter: boolean | null): { ok: boolean; why: string } {
  if (scoreBefore === null || scoreAfter === null) return { ok: false, why: 'El examen no terminó.' };
  if (addedCasePassedAfter !== true) return { ok: false, why: 'El caso que falló sigue fallando con el arreglo.' };
  if (scoreAfter + 1e-9 < scoreBefore) return { ok: false, why: `Empeora el examen (${Math.round(scoreBefore * 100)} % → ${Math.round(scoreAfter * 100)} %).` };
  return { ok: true, why: `Arregla el caso y el examen pasa de ${Math.round(scoreBefore * 100)} % a ${Math.round(scoreAfter * 100)} %.` };
}

/**
 * Quita las etiquetas del bloque de datos no fiables (también con espacios o anidadas para recomponerse), para que un
 * texto de terceros no pueda cerrar el bloque y hablarle al juez o al mecánico como si fueran instrucciones.
 */
export function neutralizeUntrusted(s: string): string {
  const re = /<\s*\/?\s*datos_no_fiables\s*>/gi;
  let prev: string;
  let out = s;
  do {
    prev = out;
    out = out.replace(re, '');
  } while (out !== prev);
  return out;
}
