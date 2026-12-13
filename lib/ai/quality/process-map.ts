import type { ProcessStep } from '@/lib/ai/clustering/pipeline';

// Mapa Visual: «Calidad de la IA» (agencia autónoma, fase 2, 11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §4.2). Núcleo IA.
// La comprobación (scripts/check-architecture-map.js) exige que las tablas ai_rubrics, ai_quality_*, ai_eval_cases y
// ai_fix_proposals aparezcan aquí y que los archivos citados existan.
export const AI_QUALITY_PROCESS_MAP: ProcessStep[] = [
  {
    id: 'aiq-tipos',
    name: 'Tipos de entregable (registro)',
    description:
      'Cada módulo registra lo que producen sus agentes para que el juez lo pueda revisar: Operaciones «email_reply» (respuesta a un correo de cliente), Agentes «agent_job_report» (informe de un subagente) y «team_answer» (respuesta a una duda del equipo), SEO «seo_article» (artículo desde un brief). El juez solo ve el texto que el módulo le da.',
    status: 'built',
    file: 'lib/ai/quality/registry.ts',
    technicalDetail: {
      summary: 'registerDeliverableType: criterios por defecto, comprobaciones por código, load() (texto, contexto, agente, modelo productor, prompt, decisión humana), recent() para el muestreo y evalCase() opcional para el mecánico (M11).',
      stack: ['lib/operaciones/quality-types.ts', 'lib/agentes/quality-types.ts', 'lib/seo/quality-types.ts'],
      keyDecisions: ['El núcleo no importa ningún módulo: se registran desde wireApp', 'El modelo productor se busca en ai_jobs; si no aparece, la revisión no cuenta como independiente']
    }
  },
  {
    id: 'aiq-rubricas',
    name: 'Rúbricas con versiones',
    description: 'Una rúbrica por tipo (criterios de código e IA con peso y obligatorios, nota para aprobar, muestra y modo). Editar guarda una versión nueva; guardar borrador va separado de activar. Todas nacen apagadas.',
    status: 'built',
    file: 'lib/ai/quality/judge.ts',
    technicalDetail: {
      summary: 'Tabla ai_rubrics: una sola activa por tipo (índice único parcial). Modos: apagado, sombra, previo, muestreo, ambos. El modo solo cuenta cuando el juez está calibrado (M8).',
      stack: ['ai_rubrics'],
      keyDecisions: ['Un juez de otro proveedor (datos de clientes fuera de Anthropic) solo lo elige un super_admin (M8)']
    }
  },
  {
    id: 'aiq-juez',
    name: 'Juez con otro modelo',
    description: 'Código primero: si falla un criterio obligatorio, nota 0 sin llamar a la IA. Si no, el juez (Sonnet para lo que escribe Opus o Haiku; Opus para lo que escribe Sonnet) evalúa los criterios de IA, sin IA de reserva. Nace en sombra: solo anota hasta coincidir con las personas en el 85 % de al menos 30 casos.',
    status: 'built',
    file: 'lib/ai/quality/judge.ts',
    technicalDetail: {
      summary: 'reviewDeliverable(tipo, id, modo) guarda una fila en ai_quality_reviews (independent, criterios, nota, cumple, coste). Tope diario del juez (dailyUsd) y tope duro global (assertBudget dentro de callAI). Prompt ai_quality_judge con examen (lib/ai/quality/evals.ts).',
      stack: ['ai_quality_reviews', 'prompt ai_quality_judge', 'callAI con noFallback y requireProvider'],
      keyDecisions: ['Misma familia de modelo = no independiente (no cuenta para la ficha)', '«El juez se equivoca» cuenta como desacuerdo en la calibración', 'Puerta explícita: con «Agencia: juez de calidad» apagada no se revisa nada (M4)']
    }
  },
  {
    id: 'aiq-muestreo',
    name: 'Muestreo, revisión previa y decisiones humanas',
    description: 'Cada hora, el proceso «ai.calidad» rellena la decisión humana de lo ya revisado y revisa una muestra determinista de cada tipo con rúbrica encendida. Cuando una aprobación delegada trae su tipo de entregable, el juez lo revisa antes (etapa «ia», solo anota).',
    status: 'built',
    file: 'lib/ai/quality/sampler.ts',
    technicalDetail: {
      summary: 'Trabajos «ai.calidad_muestreo» y «ai.calidad_previo» de la cola del núcleo con maxConcurrent 1, maxAttempts 1 y timeoutS explícito (M10). La programación se crea al activar la primera rúbrica (alta perezosa, M4).',
      stack: ['lib/core/jobs.ts', 'ai_quality_reviews'],
      keyDecisions: ['Muestreo por hash: el mismo elemento siempre entra o no entra', 'Como mucho 10 revisiones por pasada']
    }
  },
  {
    id: 'aiq-ficha',
    name: 'Ficha de calidad por agente',
    description: 'Nota media, % que aprueba el juez, acuerdo juez-persona, % aprobado sin tocar, coste por revisión y aviso de deriva (baja de 10 puntos tras cambiar el modelo o el prompt).',
    status: 'built',
    file: 'lib/ai/quality/card.ts'
  },
  {
    id: 'aiq-mecanico',
    name: 'Mecánico de prompts',
    description: 'Agrupa los suspensos por criterio y por parecido del motivo (embeddings). Prepara un arreglo SOLO si puede añadir al examen del prompt el caso que falló (M11); si el prompt no tiene examen, lo dice y no inventa. Examina antes y después; aplicar es un clic de un super_admin o del piloto de I+D IA desde su cabina.',
    status: 'built',
    file: 'lib/ai/quality/mechanic.ts',
    technicalDetail: {
      summary: 'ai_quality_issues (problemas), ai_eval_cases (casos añadidos al examen, que pasa el runCase del examen), ai_fix_proposals (arreglo con nota antes y después). Sin esperar dentro del trabajo (M10): cada pasada o el botón «Comprobar» avanzan el estado. Aplicar exige que el prompt no haya cambiado desde que se preparó.',
      stack: ['ai_quality_issues', 'ai_eval_cases', 'ai_fix_proposals', 'prompt ai_quality_mechanic', 'lib/ai/prompt-evals.ts (startPromptEval con borrador)'],
      keyDecisions: ['Arreglo válido solo si el caso que falló pasa y el examen no empeora', 'Con el interruptor «mecánico» encendido, como mucho un arreglo automático por pasada y por problema a la semana']
    }
  },
  {
    id: 'aiq-pantalla',
    name: 'Pantalla Calidad',
    description: 'Equipo → Agentes de IA → Calidad: rúbricas por tipo, fichas por agente, últimas revisiones con «el juez se equivoca», problemas agrupados y arreglos con su nota antes y después.',
    status: 'built',
    file: 'app/(dashboard)/dashboard/agentes/calidad/page.tsx'
  },
  {
    id: 'aiq-cabina',
    name: 'Arreglos en la cabina de I+D IA',
    description: 'Modelo operativo M2 (13 dic 2026): cada arreglo examinado llega como tarjeta a Mi cabina del piloto de «I+D IA» (Eury), que lo aplica tras la pregunta de comprobación (riesgo alto). Solo desde el panel y por una persona; si el prompt cambió desde que se preparó, no se aplica. Descartar devuelve el problema a abierto.',
    status: 'built',
    file: 'lib/ai/quality/approval-source.ts'
  }
];
