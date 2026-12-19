// Google Ads · Planificación como lista compacta (ADS-17-PLAN, 17 dic 2026). Reglas puras de cada fila: impacto, riesgo,
// estado y siguiente acción, y qué respuestas admite (agrupadas en registrar hecho, aplazar y descartar). Sin React ni
// base de datos: las usan `plan-view.tsx` y `plan-section.tsx`, y las prueba `tests/ads-plan-ui.test.ts`.
// Las respuestas de una fila solo registran una decisión. La ejecución requiere un plan separado y confirmación.
import type { PlanResponse } from '@/lib/ads/plan-labels';
import type { PlanItemView } from '@/lib/ads/plan-views';
import { day } from '@/lib/ads/format';

export type Tone = 'success' | 'warning' | 'danger' | 'neutral' | 'info' | 'outline';

/** «Qué mirar» de una sección: lo que está mal, los argumentos y borradores, y lo informativo que no es solo evidencia. */
export const isMain = (i: PlanItemView) => i.status === 'mal' || i.kind === 'argumento' || i.kind === 'borrador' || (i.status === 'info' && i.kind !== 'evidencia');

/** ¿Quien edita puede responder a este elemento? (la misma regla de siempre). */
export function canRespond(i: PlanItemView): boolean {
  if (i.kind === 'evidencia') return i.status === 'mal';
  return i.status !== 'bien' && i.status !== 'apagada' && i.status !== 'no_comprobado';
}

/** Respuestas que admite el elemento (la misma regla de siempre: borrador, aprobar o descartar; evidencia, sin «hecho»). */
export function responseOptions(i: PlanItemView, all: readonly PlanResponse[]): PlanResponse[] {
  return all.filter((r) => (i.kind === 'borrador' ? r === 'aprobado' || r === 'descartado' : r !== 'aprobado' && r !== 'descartado' && (r !== 'hecho' || i.kind !== 'evidencia')));
}

export type ResponseGroupKey = 'hecho' | 'aplazar' | 'descartar';
export const RESPONSE_GROUP_LABEL: Record<ResponseGroupKey, string> = { hecho: 'Registrar como hecho', aplazar: 'Aplazar', descartar: 'Descartar' };
const GROUP_OF: Record<PlanResponse, ResponseGroupKey> = { hecho: 'hecho', aprobado: 'hecho', mas_tarde: 'aplazar', cliente_lo_quiere: 'descartar', no_aplica: 'descartar', descartado: 'descartar' };

/** Las respuestas en tres grupos, en este orden; los grupos vacíos no salen. */
export function responseGroups(options: PlanResponse[]): { key: ResponseGroupKey; label: string; options: PlanResponse[] }[] {
  return (['hecho', 'aplazar', 'descartar'] as const).map((key) => ({ key, label: RESPONSE_GROUP_LABEL[key], options: options.filter((o) => GROUP_OF[o] === key) })).filter((g) => g.options.length > 0);
}

/** «Probar en la mitad»: solo riesgo bajo, cuatro o más campañas y no un borrador (la regla de siempre). */
export const canExperiment = (i: PlanItemView) => (i.risk === 'R1' || i.risk === 'R0') && i.campaignCount >= 4 && i.kind !== 'borrador';

/** Impacto: el dinero expuesto, solo si el elemento está mal (como antes en la tarjeta). */
export const impactOf = (i: PlanItemView): number | null => (i.exposure !== null && i.status === 'mal' ? i.exposure : null);

/** Riesgo en palabras (sin los códigos R0-R3, como `RISK_LABEL` del glosario pero corto para la columna). */
export function riskOf(i: PlanItemView): { label: string; tone: Tone } {
  if (i.risk === 'RC') return { label: 'cliente', tone: 'info' };
  if (i.risk === 'R3') return { label: 'alto', tone: 'danger' };
  if (i.risk === 'R2') return { label: 'medio', tone: 'warning' };
  if (i.risk === 'R1') return { label: 'bajo', tone: 'neutral' };
  if (i.risk === 'R0') return { label: 'sin riesgo', tone: 'neutral' };
  return { label: i.risk || '—', tone: 'neutral' };
}

/** Riesgo alto: se consulta antes de aplicarlo (en las reglas, «R3: con Enric»). */
export const needsConsult = (i: PlanItemView) => i.risk === 'R3' && canRespond(i) && !i.response;

export function statusOf(s: string): { label: string; tone: Tone } {
  if (s === 'mal') return { label: 'a mirar', tone: 'danger' };
  if (s === 'bien') return { label: 'bien', tone: 'success' };
  if (s === 'apagada') return { label: 'apagada por volumen', tone: 'outline' };
  if (s === 'info') return { label: 'información', tone: 'neutral' };
  return { label: 'sin comprobar', tone: 'warning' };
}

/**
 * Siguiente acción de la fila, en pocas palabras (siempre visible). Lo ya respondido dice cómo quedó; lo bloqueado, hasta
 * cuándo; lo pendiente, qué toca según el riesgo: alto se consulta antes, medio se aplica a mano y se mide, bajo se aplica
 * a mano. La decisión y el cambio en Google Ads se revisan por separado. `decide` marca las filas con una
 * decisión pendiente (la fila se pinta como control).
 */
export function nextStep(i: PlanItemView): { label: string; tone: Tone; decide: boolean } {
  const done = (label: string, tone: Tone) => ({ label, tone, decide: false });
  const todo = (label: string, tone: Tone) => ({ label, tone, decide: true });
  if (!i.response && (i.changedSincePlan || i.appliedAt)) return todo('Revisar historial', 'warning');
  if (i.response === 'mas_tarde') return done('Aplazado', 'neutral');
  if (i.response === 'hecho' || i.response === 'aprobado') return done(i.response === 'hecho' ? 'Registrado como hecho' : 'Borrador aprobado', 'success');
  if (i.response) return done('Descartado con motivo', 'neutral');
  if (i.blockedUntil) return done(`Esperar al ${day(i.blockedUntil)}`, 'warning');
  if (i.status === 'no_comprobado') return done('Faltan datos', 'warning');
  if (i.status === 'apagada') return done('Nada (sin volumen)', 'neutral');
  if (i.status === 'bien') return done('Nada', 'neutral');
  if (i.kind === 'borrador') return todo('Revisar el borrador', 'warning');
  if (i.risk === 'RC' || i.kind === 'argumento') return todo('Hablarlo con el cliente', 'info');
  if (needsConsult(i)) return todo('Consultar antes de aplicar', 'danger');
  if (i.measurementIssue) return todo('Revisar medición', 'warning');
  if (i.status === 'mal' && i.operations?.length) return todo('Revisar cambio', 'outline');
  if (i.status === 'mal' && i.todo.length) return i.risk === 'R2' ? todo('Aplicar a mano y medir', 'warning') : todo('Aplicar a mano', 'outline');
  if (i.status === 'mal') return todo('Revisar', 'danger');
  return canRespond(i) ? todo('Leer y decidir', 'neutral') : done('Leer', 'neutral');
}

/** ¿Sigue pendiente de una decisión? (sin responder, sin aplicar y con algo que decidir). */
export const isPending = (i: PlanItemView) => !i.response && canRespond(i);

/**
 * Orden de la lista: lo pendiente primero; dentro, lo que está mal y con más dinero expuesto; el resto, en el orden de la
 * revisión (estable).
 */
export function sortRows(items: PlanItemView[]): PlanItemView[] {
  return items
    .map((i, k) => ({ i, k }))
    .sort((a, b) => {
      const pa = isPending(a.i) ? 0 : 1;
      const pb = isPending(b.i) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      const ma = a.i.status === 'mal' ? 0 : 1;
      const mb = b.i.status === 'mal' ? 0 : 1;
      if (ma !== mb) return ma - mb;
      const ea = impactOf(a.i) ?? -1;
      const eb = impactOf(b.i) ?? -1;
      if (ea !== eb) return eb - ea;
      return a.k - b.k;
    })
    .map((x) => x.i);
}
