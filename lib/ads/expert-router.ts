// Módulo Google Ads · rediseño E9b (2 dic 2026; docs/ads/REDISENO-ADS.md §10.3): de la pregunta libre a la vista. Puro y
// SIN IA (directiva de optimización de CLAUDE.md, pregunta 3): elegir entre una docena de vistas es clasificar, y unas
// palabras clave con peso lo resuelven gratis y de forma comprobable. La sección desempata (sus vistas pesan más). Si nada
// encaja con claridad, no se adivina: se responde «todavía no sé responder eso», se ofrecen las preguntas de la sección y la
// pregunta queda registrada (si muchas fallan, se añaden palabras o vistas, o se pasa a un clasificador con Haiku).
import { normTerm } from '@/lib/ads/term-rules';
import { questionsFor, type ExpertSection, type ExpertViewKey } from '@/lib/ads/expert-questions';

/** Palabras (ya normalizadas: minúsculas, sin tildes) y su peso para cada vista. Una raíz basta («convers» → conversiones). */
const KEYS: Record<Exclude<ExpertViewKey, 'fila'>, [string, number][]> = {
  why_conversiones: [['convers', 2], ['lead', 2], ['contacto', 1], ['llamada', 1], ['formulario', 1], ['por que', 1], ['baj', 1], ['caid', 1], ['sub', 1], ['menos', 1], ['mas', 1], ['cambi', 1]],
  why_cpl: [['cpl', 3], ['coste por', 3], ['costo por', 3], ['cpa', 3], ['caro', 1], ['por que', 1], ['sub', 1], ['baj', 1], ['cambi', 1], ['encarec', 2]],
  campanas: [['campa', 3], ['cada campa', 2], ['como va', 1], ['resumen', 1], ['gasto', 1]],
  kw_sin_convertir: [['palabra', 2], ['keyword', 2], ['kw', 2], ['sin convert', 4], ['no convierte', 4], ['sin conversion', 4], ['gast', 1], ['desperdic', 3], ['tir', 1]],
  kw_cpl_alto: [['palabra', 2], ['keyword', 2], ['cpl', 2], ['caras', 3], ['caro', 2], ['coste por', 2]],
  grupos_peores: [['grupo', 4], ['peor', 2], ['flojo', 1]],
  calidad_baja: [['calidad', 4], ['nivel de calidad', 3], ['quality', 3], ['qs', 3]],
  anuncios_flojos: [['anuncio', 3], ['ctr', 2], ['texto', 1], ['titular', 2], ['flojo', 1], ['fuerza', 2]],
  cuota_perdida: [['cuota', 4], ['impresion', 2], ['visibilidad', 3], ['perd', 2], ['presupuesto', 2], ['ranking', 3], ['posicion', 2], ['aparec', 2], ['salimos', 2]],
  terminos: [['termino', 4], ['busqueda', 2], ['negativ', 4], ['excluir', 3], ['bloquear', 2]],
  pendientes: [['urgente', 4], ['pendiente', 3], ['aviso', 3], ['alerta', 3], ['hacer hoy', 3], ['prioridad', 3], ['que hago', 2], ['problema', 2]]
};

export type RouteResult = { view: ExpertViewKey; score: number } | null;

/** Vista para una pregunta libre, o null si ninguna encaja con claridad (puntuación mínima y ventaja sobre la segunda). */
export function routeQuestion(text: string, section: ExpertSection, row: boolean = false): RouteResult {
  const t = ` ${normTerm(text)} `;
  if (!t.trim()) return null;
  // Con una fila elegida, «esta», «esto», «por qué va así» hablan de la fila.
  if (row && /\b(esta|este|esto|aqui|fila)\b/.test(t)) return { view: 'fila', score: 99 };
  const inSection = new Set(questionsFor(section).map((q) => q.view));
  const scored = (Object.keys(KEYS) as Exclude<ExpertViewKey, 'fila'>[])
    .map((view) => {
      let s = 0;
      for (const [k, w] of KEYS[view]) if (t.includes(k)) s += w;
      if (s > 0 && inSection.has(view)) s += 1;
      return { view: view as ExpertViewKey, score: s };
    })
    .sort((a, b) => b.score - a.score);
  const [first, second] = scored;
  if (!first || first.score < 4) return null;
  if (second && first.score - second.score < 2) return null;
  return first;
}
