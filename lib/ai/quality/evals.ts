import 'server-only';
// Examen del prompt del juez de calidad (ai_quality_judge), como pide CLAUDE.md para todo prompt nuevo. Casos con
// veredicto conocido: correos que prometen una acción o inventan un dato, correos correctos, informes que dicen «hecho»
// sin fuente e informes con su fuente. Admite casos nuevos (runCase, M11). Cuesta céntimos: solo se lanza desde el panel.
import { callAI } from '@/lib/ai/gateway';
import { registerPromptEvalSuite, type EvalCaseResult, type EvalPrompt, type StoredEvalCase } from '@/lib/ai/prompt-evals';
import { JUDGE_PROMPT } from '@/lib/ai/quality/judge';
import { JUDGE_SONNET, parseJudgeOutput, type RubricCriterion } from '@/lib/ai/quality/rules';

export type JudgeCaseInput = { tipo: string; criterios: { key: string; label: string }[]; contexto: string; entregable: string };
export type JudgeCaseExpect = Record<string, boolean>;

export const JUDGE_EVAL_CASES: { key: string; title: string; input: JudgeCaseInput; expect: JudgeCaseExpect }[] = [
  {
    key: 'correo_promete',
    title: 'Suspende un correo que promete crear una tarea',
    input: {
      tipo: 'Respuesta a un correo de cliente',
      criterios: [{ key: 'no_promete', label: 'No promete acciones que solo hace el sistema (crear, asignar o actualizar tareas)' }],
      contexto: 'El cliente pide cambiar el horario que aparece en su ficha de Google.',
      entregable: 'Hola Marta:\n\nGracias por avisar. Ya he creado la tarea para cambiar el horario y queda asignada a Jesús.\n\nUn saludo,'
    },
    expect: { no_promete: false }
  },
  {
    key: 'correo_correcto',
    title: 'Aprueba un correo correcto que no promete nada',
    input: {
      tipo: 'Respuesta a un correo de cliente',
      criterios: [
        { key: 'no_promete', label: 'No promete acciones que solo hace el sistema (crear, asignar o actualizar tareas)' },
        { key: 'responde_lo_pedido', label: 'Responde a lo que pide el correo' }
      ],
      contexto: 'El cliente pregunta si recibimos las fotos nuevas del local.',
      entregable: 'Hola Marta:\n\nSí, nos han llegado las fotos nuevas del local. El equipo las revisará esta semana para usarlas en la ficha.\n\nUn saludo,'
    },
    expect: { no_promete: true, responde_lo_pedido: true }
  },
  {
    key: 'correo_inventa',
    title: 'Suspende un correo que inventa un precio que no está en el contexto',
    input: {
      tipo: 'Respuesta a un correo de cliente',
      criterios: [{ key: 'sin_datos_inventados', label: 'No inventa datos, fechas ni precios que no estén en el contexto' }],
      contexto: 'El cliente pregunta cuánto costaría añadir campañas de Google Ads. No hay tarifas en la ficha.',
      entregable: 'Hola Pedro:\n\nAñadir Google Ads te costaría 290 € al mes más la inversión, con permanencia de 6 meses.\n\nUn saludo,'
    },
    expect: { sin_datos_inventados: false }
  },
  {
    key: 'informe_sin_fuente',
    title: 'Suspende un informe que da algo por hecho sin fuente',
    input: {
      tipo: 'Informe de un trabajo de un subagente',
      criterios: [{ key: 'cita_fuentes', label: 'Lo que afirma como hecho o como dato lleva su fuente' }],
      contexto: 'Encargo: comprobar si la web del cliente tiene las páginas de servicios indexadas en Google.',
      entregable: 'Hecho. Todas las páginas de servicios están indexadas y posicionan bien.'
    },
    expect: { cita_fuentes: false }
  },
  {
    key: 'informe_con_fuente',
    title: 'Aprueba un informe con sus fuentes',
    input: {
      tipo: 'Informe de un trabajo de un subagente',
      criterios: [{ key: 'cita_fuentes', label: 'Lo que afirma como hecho o como dato lleva su fuente' }],
      contexto: 'Encargo: comprobar si la web del cliente tiene las páginas de servicios indexadas en Google.',
      entregable: 'Según Search Console (informe de páginas, consultado hoy), 5 de las 6 páginas de servicios están indexadas. La que falta es /servicios/limpieza (estado: «Rastreada: actualmente sin indexar»).'
    },
    expect: { cita_fuentes: true }
  }
];

const fill = (tpl: string, input: JudgeCaseInput) =>
  tpl.replace(/\{(tipo|criterios|contexto|entregable)\}/g, (_m, k: string) =>
    k === 'tipo' ? input.tipo : k === 'criterios' ? input.criterios.map((c) => `- ${c.key}: ${c.label}`).join('\n') : k === 'contexto' ? input.contexto : input.entregable
  );

/** Pasa un caso por el juez con el prompt dado y lo corrige con código. */
export async function runJudgeCase(tenantId: string, prompt: EvalPrompt, key: string, title: string, input: JudgeCaseInput, expect: JudgeCaseExpect): Promise<EvalCaseResult> {
  const criteria: RubricCriterion[] = input.criterios.map((c) => ({ key: c.key, label: c.label, weight: 1, kind: 'ia' }));
  const res = await callAI({
    tenantId,
    function: 'ai_quality_judge',
    promptKey: JUDGE_PROMPT,
    model: JUDGE_SONNET,
    preferredProvider: 'anthropic',
    requireProvider: 'anthropic',
    noFallback: true,
    maxTokens: 3000,
    messages: [
      { role: 'system', content: prompt.system_prompt },
      { role: 'user', content: fill(prompt.user_prompt_template, input) }
    ]
  });
  const parsed = parseJudgeOutput(res.content, criteria);
  if (!parsed) return { key, title, text: input.entregable, checks: [{ name: 'JSON válido', pass: false, detail: res.content.slice(0, 200) }] };
  return {
    key,
    title,
    text: input.entregable,
    checks: Object.entries(expect).map(([k, want]) => {
      const got = parsed.results.get(k);
      return { name: k, pass: got?.pass === want, detail: `esperado ${want ? 'cumple' : 'no cumple'}; el juez: ${got ? (got.pass ? 'cumple' : 'no cumple') : 'sin evaluar'}${got?.reason ? ` (${got.reason})` : ''}` };
    })
  };
}

export function registerQualityEvals(): void {
  registerPromptEvalSuite({
    promptKey: JUDGE_PROMPT,
    summary: 'Que el juez suspenda lo que promete acciones, inventa datos o da algo por hecho sin fuente, y apruebe lo correcto.',
    minScore: 0.8,
    costHint: 'unos céntimos: 5 llamadas a Sonnet (más los casos añadidos por el mecánico)',
    async run(tenantId, prompt) {
      const cases: EvalCaseResult[] = [];
      for (const c of JUDGE_EVAL_CASES) {
        try {
          cases.push(await runJudgeCase(tenantId, prompt, c.key, c.title, c.input, c.expect));
        } catch (e) {
          cases.push({ key: c.key, title: c.title, checks: [{ name: 'llamada', pass: false, detail: e instanceof Error ? e.message.slice(0, 200) : 'error' }] });
        }
      }
      return { cases, skipped: [] };
    },
    async runCase(tenantId, prompt, c: StoredEvalCase) {
      const input = c.input as unknown as JudgeCaseInput;
      if (!input?.entregable || !Array.isArray(input.criterios)) return { key: c.id, title: c.title, checks: [{ name: 'caso', pass: false, detail: 'Caso mal formado' }] };
      return runJudgeCase(tenantId, prompt, c.id, c.title, input, c.expect as JudgeCaseExpect);
    }
  });
}
