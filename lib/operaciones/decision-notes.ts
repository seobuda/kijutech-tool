import 'server-only';

// Agencia autónoma, fase 3 (11 dic 2026; auditoría M9): Operaciones emite las decisiones del dueño sobre lo que propone
// un agente para que el módulo Agentes aprenda (por el núcleo: emitDecision; Operaciones no conoce a Agentes).
//   - Respuestas de correo (flujo ag:): aprobada tal cual, corregida o descartada. Van marcadas como derivadas de
//     contenido externo, porque la propuesta sale del correo de un cliente.
//   - Motivo opcional al descartar con ✖️ (at:no y ag:no): solo con «Agencia: aprender» encendida el bot lo ofrece, y el
//     motivo se guarda en ops_agent_actions.decision_note y vuelve a emitirse (la corrección se completa, no se duplica).
// Apagado: nadie escribe ni gasta (la puerta está en el oyente) y el bot no pregunta nada (comportamiento de siempre).
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsAgentActions, type OpsAgentAction } from '@/lib/db/schema';
import { emitDecision, readSwitch, type DecisionEvent } from '@/lib/core/capabilities';
import { getAction } from '@/lib/operaciones/agent-actions';

export const LEARN_SWITCH = 'agencia_aprender';
const NOTE_MAX = 1000;

type EmailProposal = { answer?: string };

/** Evento de una respuesta de correo (fuente «ops.email_reply»). Pura: se prueba sin base de datos. */
export function emailReplyEvent(
  tenantId: string,
  action: Pick<OpsAgentAction, 'id' | 'proposal'>,
  outcome: 'aprobado' | 'corregido' | 'rechazado',
  byName: string,
  corrected: string | null,
  note: string | null = null
): DecisionEvent {
  const proposed = String((action.proposal as EmailProposal | null)?.answer ?? '');
  return {
    tenantId,
    source: 'ops.email_reply',
    refId: action.id,
    agentKey: 'correo',
    tool: 'email_reply',
    outcome,
    before: { answer: proposed.slice(0, 4000) },
    after: outcome === 'corregido' && corrected ? { answer: corrected.slice(0, 4000) } : null,
    note,
    byName,
    how: 'dueno',
    at: new Date(),
    untrusted: true
  };
}

/** Emite el evento de una respuesta de correo. Nunca rompe a quien decide. */
export async function emitEmailReplyDecision(tenantId: string, action: Pick<OpsAgentAction, 'id' | 'proposal'>, outcome: 'aprobado' | 'corregido' | 'rechazado', byName: string, corrected: string | null = null): Promise<void> {
  await emitDecision(emailReplyEvent(tenantId, action, outcome, byName, corrected)).catch(() => undefined);
}

/** ¿Pregunta el bot el motivo al descartar? Solo con «Agencia: aprender» encendida (apagado = idéntico). */
export async function wantsRejectReason(tenantId: string): Promise<boolean> {
  return (await readSwitch(tenantId, LEARN_SWITCH)).on;
}

export const REJECT_REASON_PROMPT = '¿Por qué lo descartas? Escríbelo en una frase y los agentes aprenderán de ello (opcional: /cancelar para no decir nada).';

/**
 * Guarda el motivo de un descarte ya hecho y vuelve a emitir la decisión con él. Solo si la propuesta está rechazada y
 * todavía no tenía motivo (una pulsación doble no lo pisa).
 */
export async function addRejectionNote(tenantId: string, actionId: string, note: string, byName: string): Promise<{ ok: boolean; message: string }> {
  const text = note.trim().slice(0, NOTE_MAX);
  if (!text) return { ok: false, message: 'Escribe el motivo (o /cancelar).' };
  const action = await getAction(tenantId, actionId);
  if (!action || (action.kind !== 'agent_tool' && action.kind !== 'email_reply')) return { ok: false, message: 'Esa propuesta ya no existe.' };
  if (action.status !== 'rechazado') return { ok: false, message: 'Esa propuesta no está descartada.' };
  const [saved] = await db
    .update(opsAgentActions)
    .set({ decisionNote: text })
    .where(and(eq(opsAgentActions.id, actionId), eq(opsAgentActions.tenantId, tenantId), isNull(opsAgentActions.decisionNote)))
    .returning({ id: opsAgentActions.id });
  if (!saved) return { ok: false, message: 'Esa propuesta ya tenía motivo.' };
  if (action.kind === 'email_reply') {
    await emitDecision(emailReplyEvent(tenantId, action, 'rechazado', byName, null, text)).catch(() => undefined);
  } else {
    const p = (action.proposal ?? {}) as { tool?: string; data?: Record<string, unknown>; agent?: string; untrusted?: boolean };
    await emitDecision({
      tenantId,
      source: 'ops.agent_tool',
      refId: actionId,
      agentKey: action.agentKey ?? p.agent ?? null,
      tool: action.tool ?? p.tool ?? null,
      outcome: 'rechazado',
      before: p.data ?? null,
      after: null,
      note: text,
      byName,
      how: 'dueno',
      at: new Date(),
      untrusted: p.untrusted === true
    }).catch(() => undefined);
  }
  return { ok: true, message: '📝 Motivo guardado. Gracias: así los agentes aprenden.' };
}
