import 'server-only';
// Agencia autónoma, fase 2: tipo de entregable de Operaciones para el juez de calidad (núcleo IA, lib/ai/quality).
// «email_reply»: la respuesta que propone la IA a un correo de cliente (ops_agent_actions, kind email_reply). El juez solo
// ve la respuesta y el resumen que hizo la IA del correo (no el correo entero ni la ficha del cliente, §6.2). La decisión
// humana sale del estado de la propuesta (aprobada, corregida o rechazada). Sin examen del prompt ops_email_reply, el
// mecánico no propone arreglos para este tipo (M11): lo dice.
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiPrompts, opsAgentActions } from '@/lib/db/schema';
import { producerModelNear, registerDeliverableType, type LoadedDeliverable } from '@/lib/ai/quality/registry';
import { endsWithQuestion, promisesAction } from '@/lib/operaciones/agent-actions';
import { EMAIL_PROMPT_KEY } from '@/lib/operaciones/email-agent';

const OUTCOME: Record<string, LoadedDeliverable['humanOutcome']> = { aprobado: 'aprobado', corregido: 'corregido', rechazado: 'rechazado' };
const UUID = /^[0-9a-f-]{36}$/i;

export function registerOperacionesQualityTypes(): void {
  registerDeliverableType({
    key: 'email_reply',
    label: 'Respuesta a un correo de cliente',
    module: 'operaciones',
    actionClass: 'enviar',
    defaultCriteria: [
      { key: 'no_promete', label: 'No promete acciones que solo hace el sistema (crear, asignar o actualizar tareas)', weight: 2, kind: 'codigo', must: true },
      { key: 'cierra_sin_pregunta', label: 'No termina con una pregunta innecesaria', weight: 1, kind: 'codigo' },
      { key: 'responde_lo_pedido', label: 'Responde a lo que pide el correo', weight: 3, kind: 'ia' },
      { key: 'sin_datos_inventados', label: 'No inventa datos, fechas ni precios que no estén en el contexto', weight: 3, kind: 'ia', must: true },
      { key: 'tono', label: 'Tono profesional y cercano, en español de España', weight: 1, kind: 'ia' }
    ],
    codeChecks(content) {
      return [
        { name: 'no_promete', pass: !promisesAction(content), detail: promisesAction(content) ? 'Promete una acción que solo hace el sistema.' : 'No promete acciones.' },
        { name: 'cierra_sin_pregunta', pass: !endsWithQuestion(content), detail: endsWithQuestion(content) ? 'Termina con una pregunta.' : 'No termina con una pregunta.' }
      ];
    },
    async load(tenantId, refId) {
      if (!UUID.test(refId)) return null;
      const [a] = await db
        .select()
        .from(opsAgentActions)
        .where(and(eq(opsAgentActions.tenantId, tenantId), eq(opsAgentActions.id, refId), eq(opsAgentActions.kind, 'email_reply')))
        .limit(1);
      if (!a) return null;
      const p = (a.proposal ?? {}) as { answer?: string; resumen?: string; tipo?: string };
      const [prompt] = await db.select({ version: aiPrompts.version }).from(aiPrompts).where(eq(aiPrompts.key, EMAIL_PROMPT_KEY)).limit(1);
      return {
        content: String(p.answer ?? ''),
        context: [`Resumen del correo recibido (lo hizo la IA): ${p.resumen ?? '(sin resumen)'}`, `Tipo: ${p.tipo ?? 'sin tipo'}`].join('\n'),
        agentKey: 'correo',
        producerModel: await producerModelNear(tenantId, 'ops_email_reply', a.createdAt),
        promptKey: EMAIL_PROMPT_KEY,
        promptVersion: prompt?.version ?? null,
        humanOutcome: OUTCOME[a.status] ?? null
      };
    },
    async recent(tenantId, since, limit) {
      const rows = await db
        .select({ id: opsAgentActions.id })
        .from(opsAgentActions)
        .where(and(eq(opsAgentActions.tenantId, tenantId), eq(opsAgentActions.kind, 'email_reply'), gte(opsAgentActions.createdAt, since), sql`coalesce(${opsAgentActions.proposal}->>'answer', '') <> ''`))
        .orderBy(desc(opsAgentActions.createdAt))
        .limit(limit);
      return rows.map((r) => r.id);
    }
  });
}
