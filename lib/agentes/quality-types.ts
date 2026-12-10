import 'server-only';
// Agencia autónoma, fase 2: tipos de entregable del módulo Agentes para el juez de calidad (núcleo IA, lib/ai/quality).
//  - «agent_job_report»: el informe de un trabajo de un subagente (agt_jobs.result). Criterio clave: no da nada por
//    hecho sin su fuente. No hay decisión humana sobre los informes, así que no cuentan para calibrar al juez.
//  - «team_answer»: la primera respuesta de la IA a una duda del equipo (agt_team_questions). La decisión humana sale de
//    la valoración («sirve» / «no sirve») o de si Enric la corrigió.
// Los escribe un agente con sus instrucciones (no un prompt de IA → Prompts): el mecánico no tiene prompt que arreglar.
import { and, desc, eq, gte, isNotNull } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { agtAgents, agtJobs, agtTeamQuestions } from '@/lib/db/schema';
import { producerModelNear, registerDeliverableType } from '@/lib/ai/quality/registry';
import { OPS_HEAD_KEY } from '@/lib/agentes/store';

const UUID = /^[0-9a-f-]{36}$/i;
const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

export function registerAgentesQualityTypes(): void {
  registerDeliverableType({
    key: 'agent_job_report',
    label: 'Informe de un trabajo de un subagente',
    module: 'agentes',
    actionClass: 'preparar',
    defaultCriteria: [
      { key: 'no_vacio', label: 'Tiene contenido (no está vacío ni es solo un error)', weight: 1, kind: 'codigo', must: true },
      { key: 'cita_fuentes', label: 'Lo que afirma como hecho o como dato lleva su fuente', weight: 3, kind: 'ia', must: true },
      { key: 'responde_encargo', label: 'Responde a lo que se pidió en el encargo', weight: 3, kind: 'ia' }
    ],
    codeChecks(content) {
      const ok = norm(content).length >= 40;
      return [{ name: 'no_vacio', pass: ok, detail: ok ? 'Tiene contenido.' : 'El informe está vacío o es demasiado corto.' }];
    },
    async load(tenantId, refId) {
      if (!UUID.test(refId)) return null;
      const [j] = await db
        .select({ result: agtJobs.result, title: agtJobs.title, instruction: agtJobs.instruction, status: agtJobs.status, finishedAt: agtJobs.finishedAt, createdAt: agtJobs.createdAt, agentKey: agtAgents.key, agentModel: agtAgents.model })
        .from(agtJobs)
        .innerJoin(agtAgents, eq(agtAgents.id, agtJobs.agentId))
        .where(and(eq(agtJobs.tenantId, tenantId), eq(agtJobs.id, refId)))
        .limit(1);
      if (!j || j.status !== 'hecho') return null;
      const at = j.finishedAt ?? j.createdAt;
      return {
        content: j.result ?? '',
        context: `Encargo: ${j.title}\n${(j.instruction ?? '').slice(0, 3000)}`,
        agentKey: j.agentKey,
        producerModel: (await producerModelNear(tenantId, `agt_${j.agentKey}`, at)) ?? j.agentModel ?? null,
        promptKey: null,
        promptVersion: null,
        humanOutcome: null
      };
    },
    async recent(tenantId, since, limit) {
      const rows = await db
        .select({ id: agtJobs.id })
        .from(agtJobs)
        .where(and(eq(agtJobs.tenantId, tenantId), eq(agtJobs.status, 'hecho'), gte(agtJobs.createdAt, since)))
        .orderBy(desc(agtJobs.createdAt))
        .limit(limit);
      return rows.map((r) => r.id);
    }
  });

  registerDeliverableType({
    key: 'team_answer',
    label: 'Respuesta a una duda del equipo',
    module: 'agentes',
    actionClass: 'interno',
    defaultCriteria: [
      { key: 'responde_duda', label: 'Responde a la duda que se planteó', weight: 3, kind: 'ia' },
      { key: 'sin_datos_inventados', label: 'No inventa datos del cliente ni de la tarea', weight: 3, kind: 'ia', must: true },
      { key: 'accionable', label: 'Dice qué hacer a continuación, sin rodeos', weight: 1, kind: 'ia' }
    ],
    async load(tenantId, refId) {
      if (!UUID.test(refId)) return null;
      const [q] = await db.select().from(agtTeamQuestions).where(and(eq(agtTeamQuestions.tenantId, tenantId), eq(agtTeamQuestions.id, refId))).limit(1);
      if (!q) return null;
      const content = q.aiFirstAnswer ?? q.aiAnswer ?? '';
      const corrected = q.answeredBy === 'enric' && q.finalAnswer && norm(q.finalAnswer) !== norm(content);
      const humanOutcome = q.feedback === 'no_sirve' ? 'rechazado' : corrected ? 'corregido' : q.feedback === 'sirve' ? 'aprobado' : null;
      return {
        content,
        context: `Duda de ${q.askedByName}: ${q.question.slice(0, 3000)}`,
        agentKey: OPS_HEAD_KEY,
        producerModel: await producerModelNear(tenantId, `agt_${OPS_HEAD_KEY}`, q.createdAt),
        promptKey: null,
        promptVersion: null,
        humanOutcome
      };
    },
    async recent(tenantId, since, limit) {
      const rows = await db
        .select({ id: agtTeamQuestions.id })
        .from(agtTeamQuestions)
        .where(and(eq(agtTeamQuestions.tenantId, tenantId), isNotNull(agtTeamQuestions.aiFirstAnswer), gte(agtTeamQuestions.createdAt, since)))
        .orderBy(desc(agtTeamQuestions.createdAt))
        .limit(limit);
      return rows.map((r) => r.id);
    }
  });
}
