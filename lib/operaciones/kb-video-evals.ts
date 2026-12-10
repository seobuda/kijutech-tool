import 'server-only';
// Examen del prompt «Convertir la transcripción de un vídeo en una entrada» (ops_kb_video_entrada), 10 dic 2026. Se pasa
// desde IA → Prompts (cuesta céntimos: 3 llamadas a un modelo pequeño). Transcripciones inventadas, sin datos reales.
import type { EvalCaseResult, EvalCheck, EvalPrompt, PromptEvalSuite } from '@/lib/ai/prompt-evals';
import { KB_VIDEO_PROMPT, structureTranscript } from '@/lib/operaciones/kb-videos';

type VideoCase = { key: string; title: string; transcript: string; minSteps: number; maxSteps?: number; category?: string; mustNotContain?: string[] };

export const KB_VIDEO_EVAL_CASES: VideoCase[] = [
  {
    key: 'redireccion-rank-math',
    title: 'Saca los pasos de un tutorial de WordPress y quita el nombre del cliente',
    transcript:
      'Hola, os enseño cómo hacer una redirección en la web de Panadería Martínez. [En pantalla: entra en el escritorio de WordPress] Vamos a Rank Math, Redirecciones. [En pantalla: pulsa Añadir nueva] En URL de origen ponemos la antigua, en destino la nueva, tipo 301 permanente. Guardamos. Y luego lo comprobáis abriendo la URL antigua en una ventana de incógnito.',
    minSteps: 3,
    category: 'web',
    mustNotContain: ['Panadería Martínez', 'Martínez']
  },
  {
    key: 'negativas-ads',
    title: 'Clasifica en Google Ads un tutorial de palabras clave negativas',
    transcript:
      'En este vídeo vemos cómo añadir negativas. [En pantalla: abre Google Ads, la campaña] Vamos a Palabras clave, Términos de búsqueda, miramos los que no tienen sentido, los marcamos y Añadir como palabra clave negativa, a nivel de campaña o a la lista compartida. Esto hay que hacerlo cada semana.',
    minSteps: 3,
    category: 'google_ads'
  },
  {
    key: 'sin-contenido',
    title: 'No inventa pasos si el vídeo no explica nada',
    transcript: '[En pantalla: escritorio sin cambios] Vale, ¿se oye? Bueno, luego lo grabo otra vez.',
    minSteps: 0,
    maxSteps: 0
  }
];

function gradeCase(c: VideoCase, solution: string | null, category: string | null, all: string): EvalCheck[] {
  const steps = solution ? (solution.match(/^\d+\.\s/gm) ?? []).length : 0;
  const checks: EvalCheck[] = [{ name: 'borrador válido', pass: Boolean(solution), detail: solution ? 'ok' : 'sin título o sin solución' }];
  checks.push({ name: 'pasos', pass: steps >= c.minSteps && (c.maxSteps === undefined || steps <= c.maxSteps), detail: `${steps} pasos (esperado ${c.minSteps}${c.maxSteps !== undefined ? `-${c.maxSteps}` : '+'})` });
  if (c.category) checks.push({ name: 'departamento', pass: category === c.category, detail: `«${category ?? ''}» (esperado «${c.category}»)` });
  for (const bad of c.mustNotContain ?? []) checks.push({ name: `sin «${bad}»`, pass: !all.includes(bad), detail: all.includes(bad) ? 'aparece' : 'ok' });
  return checks;
}

export async function runKbVideoEval(tenantId: string, prompt: EvalPrompt): Promise<{ cases: EvalCaseResult[]; skipped: string[] }> {
  const cases: EvalCaseResult[] = [];
  for (const c of KB_VIDEO_EVAL_CASES) {
    let checks: EvalCheck[];
    try {
      const r = await structureTranscript(tenantId, 'Tutorial', c.transcript, prompt);
      const d = r.draft;
      checks = gradeCase(c, d?.solution ?? null, d?.category ?? null, d ? `${d.title}\n${d.problem}\n${d.solution}` : '');
    } catch (e) {
      checks = [{ name: 'respuesta', pass: false, detail: e instanceof Error ? e.message.slice(0, 300) : String(e) }];
    }
    cases.push({ key: c.key, title: c.title, text: c.transcript, checks });
  }
  return { cases, skipped: [] };
}

export const KB_VIDEO_EVAL_SUITE: PromptEvalSuite = {
  promptKey: KB_VIDEO_PROMPT,
  summary: 'Convierte tres transcripciones inventadas y comprueba los pasos, el departamento, que quita el nombre del cliente y que no inventa pasos.',
  minScore: 0.85,
  costHint: 'unos céntimos (3 llamadas a un modelo pequeño)',
  run: (tenantId, prompt) => runKbVideoEval(tenantId, prompt)
};

export const __test = { gradeCase };
