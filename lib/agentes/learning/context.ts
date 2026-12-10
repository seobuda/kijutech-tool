import 'server-only';

// Agencia autónoma, fase 3 (11 dic 2026): lo aprendido entra en el prompt del agente por `extraSystem` (systemPrompt no
// cambia de firma). Con «Agencia: aprender» apagada devuelve '' y el prompt es exactamente el de siempre.
import { readSwitch } from '@/lib/core/capabilities';
import { formatLearningBlock, LEARN_SWITCH } from '@/lib/agentes/learning/rules';
import { activeRulesFor, markUsed, relevantProcedures } from '@/lib/agentes/learning/skills';
import { memoriesFor } from '@/lib/agentes/learning/memory';

export async function learningContext(tenantId: string, agent: { key: string; tools: string[] }, userText: string, opts: { memories?: boolean } = {}): Promise<string> {
  try {
    if (!(await readSwitch(tenantId, LEARN_SWITCH)).on) return '';
    const [rules, procedures, memories] = await Promise.all([activeRulesFor(tenantId, agent.key, agent.tools), relevantProcedures(tenantId, agent.key, userText, undefined, agent.tools), opts.memories === false ? Promise.resolve([]) : memoriesFor(tenantId, agent.key)]);
    const ids = [...rules, ...procedures].map((s) => s.id);
    if (ids.length) void markUsed(tenantId, ids).catch(() => undefined);
    return formatLearningBlock(rules, procedures, memories);
  } catch (e) {
    // Lo aprendido nunca rompe una conversación: sin bloque, el agente responde como siempre.
    console.error('[agentes] contexto de aprendizaje:', e instanceof Error ? e.message : e);
    return '';
  }
}
