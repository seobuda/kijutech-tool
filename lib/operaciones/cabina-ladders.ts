// Las dos escaleras del modelo operativo (§6.9; M3, 13 dic 2026). Puras: sin base de datos, así se prueban enteras.
//
// A · Calidad de la IA por tipo de trabajo → cuánto se verifica después de ejecutar: «todo» o «muestra» (1 de cada 5).
//     Sube con 30+ tareas verificadas del tipo en 90 días, menos del 10 % con «algo está mal» o deshechas y ningún
//     deshacer. Un deshacer en la ventana la baja. Sin volumen, todo se verifica (nivel 1).
// B · Calibración del piloto por familia → cuándo se pide la pregunta de comprobación: en riesgo medio y alto
//     («siempre») o solo en riesgo alto. Sube con 3+ trampas en 90 días y 80 % detectadas, y 10+ preguntas con 90 %
//     acertadas. Sin muestra suficiente no se sube. Informar «algo está mal» nunca baja la B (escaleras separadas).
// Revisión Fable (13 dic), cambios aplicados:
// - Lo que gasta, publica, envía o borra (clases de acción) nunca baja de escalón: se verifica todo y la pregunta va
//   también en riesgo medio. Las escaleras solo relajan el trabajo interno y de preparación.
// - La A cuenta en contra lo que no se verificó (caducadas y «no puedo»): con más del 20 % sin verificar, no sube.
// - Desviación del §6.9 que queda apuntada: la frecuencia de trampas NO sube sola en los meses de poco volumen (fija,
//   ~40 por persona; editable en Mi cabina → Pilotos). Con poco volumen la B no sube: falla hacia el lado seguro.
// - La A no tiene aún el contraste de la muestra de Enric (§6.8): se apunta como pendiente.
// Decisión (13 dic): la B no despliega «Ver por qué» por defecto aunque el §6.9 hable de «tarjeta desplegada»: chocaría con
// el recorte de texto que pidió Eury (≤ 150 palabras por vista). Solo cambia la pregunta.
import { needsCheck, type CheckCardLike } from '@/lib/operaciones/cabina-check';

export const LADDER_A = { minVerified: 30, maxBadRate: 0.1, sampleEvery: 5, maxUncheckedRate: 0.2 } as const;
/** Clases que nunca se relajan (gastan dinero, salen fuera o borran). */
export const NEVER_RELAX = ['enviar', 'gastar', 'publicar', 'borrar'] as const;
export const relaxable = (actionClass: string | null | undefined) => !NEVER_RELAX.includes((actionClass ?? '') as (typeof NEVER_RELAX)[number]);
export const LADDER_B = { minTraps: 3, minTrapRate: 0.8, minQuestions: 10, minQuestionRate: 0.9 } as const;

export type AiLevel = 'todo' | 'muestra';
export type PilotLevel = 'siempre' | 'solo_alto';

/** unchecked: caducadas y «no puedo comprobarlo» (ejecutadas y sin verificar). */
export type TypeStats = { verified: number; bad: number; undone: number; unchecked?: number };
export type PilotStats = { preguntas: { ok: number; total: number }; trampas: { detectadas: number; total: number } };

const uncheckedRate = (s: TypeStats) => (s.unchecked ?? 0) / Math.max(1, s.verified + (s.unchecked ?? 0));

export function aiLevel(s: TypeStats | null | undefined, actionClass?: string | null): AiLevel {
  if (!s || !relaxable(actionClass) || s.undone > 0 || s.verified < LADDER_A.minVerified) return 'todo';
  if (uncheckedRate(s) > LADDER_A.maxUncheckedRate) return 'todo';
  return s.bad / s.verified < LADDER_A.maxBadRate ? 'muestra' : 'todo';
}

/** Qué le falta a un tipo para pasar a muestra (para enseñarlo), o null si ya está. */
export function aiLevelGap(s: TypeStats | null | undefined, actionClass?: string | null): string | null {
  if (aiLevel(s, actionClass) === 'muestra') return null;
  if (!relaxable(actionClass)) return 'gasta, publica o envía: siempre se verifica';
  const v = s?.verified ?? 0;
  if (s && uncheckedRate(s) > LADDER_A.maxUncheckedRate) return `${Math.round(100 * uncheckedRate(s))} % sin verificar (máximo ${Math.round(LADDER_A.maxUncheckedRate * 100)} %)`;
  if (s && s.undone > 0) return `${s.undone} deshecha${s.undone === 1 ? '' : 's'} en 90 días`;
  if (v < LADDER_A.minVerified) return `faltan ${LADDER_A.minVerified - v} verificadas`;
  return `${Math.round((100 * (s?.bad ?? 0)) / v)} % con algo mal (máximo ${Math.round(LADDER_A.maxBadRate * 100)} %)`;
}

/** Número estable a partir de un texto (la misma ejecución cae siempre del mismo lado de la muestra). */
function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** ¿Esta ejecución se verifica? En «todo», siempre; en «muestra», 1 de cada 5 (estable por elemento). */
export function inSample(key: string, level: AiLevel): boolean {
  return level === 'todo' || seedOf(key) % LADDER_A.sampleEvery === 0;
}

export function pilotLevel(s: PilotStats | null | undefined): PilotLevel {
  if (!s) return 'siempre';
  const t = s.trampas;
  const q = s.preguntas;
  if (t.total < LADDER_B.minTraps || q.total < LADDER_B.minQuestions) return 'siempre';
  return t.detectadas / t.total >= LADDER_B.minTrapRate && q.ok / q.total >= LADDER_B.minQuestionRate ? 'solo_alto' : 'siempre';
}

/** ¿Esta persona tiene que responder la pregunta antes de aplicar esta tarjeta? */
export function checkRequired(card: CheckCardLike, level: PilotLevel, actionClass?: string | null): boolean {
  if (!needsCheck(card, { urgent: card.severity === 'critico' })) return false;
  return level === 'siempre' || card.risk === 'alto' || !relaxable(actionClass);
}
