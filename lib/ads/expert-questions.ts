// Módulo Google Ads · rediseño E9a (2 dic 2026; docs/ads/REDISENO-ADS.md §10.3): el catálogo de preguntas del experto.
// Puro, sin servidor ni IA.
//
// Un solo motor, muchas entradas: el botón «Pregunta a la IA» de cada sección ofrece las preguntas de esa sección, y el
// chat de la ficha, todas. Cada pregunta la responde una VISTA calculada por el código (lib/ads/expert-views.ts); el modelo
// solo la explica. Una pregunta preestablecida va directa a su vista; el texto libre lo clasifica el modelo pequeño entre
// las vistas de la sección primero (menos candidatas, más acierto) y, si no encaja, entre todas.

export type ExpertSection = 'resumen' | 'rendimiento' | 'terminos' | 'hoy' | 'cartera' | 'datos' | 'planificacion' | 'ficha';
export const EXPERT_SECTIONS: ExpertSection[] = ['resumen', 'rendimiento', 'terminos', 'hoy', 'cartera', 'datos', 'planificacion', 'ficha'];

export type ExpertViewKey =
  | 'why_conversiones'
  | 'why_cpl'
  | 'campanas'
  | 'kw_sin_convertir'
  | 'kw_cpl_alto'
  | 'grupos_peores'
  | 'calidad_baja'
  | 'anuncios_flojos'
  | 'cuota_perdida'
  | 'terminos'
  | 'pendientes'
  | 'fila';

export type ExpertQuestion = {
  id: string;
  text: string;
  /** Secciones donde se ofrece como botón (la ficha las ofrece todas). */
  sections: ExpertSection[];
  view: ExpertViewKey;
  /** Para el clasificador: de qué va la vista, en pocas palabras. */
  about: string;
};

export const EXPERT_QUESTIONS: ExpertQuestion[] = [
  { id: 'why_conv', text: '¿Por qué han cambiado las conversiones?', sections: ['resumen', 'datos', 'hoy', 'cartera'], view: 'why_conversiones', about: 'causas de la subida o bajada de conversiones o leads frente al periodo anterior' },
  { id: 'why_cpl', text: '¿Por qué ha cambiado el CPL?', sections: ['resumen', 'datos', 'cartera'], view: 'why_cpl', about: 'causas de la subida o bajada del coste por lead o por conversión frente al periodo anterior' },
  { id: 'campanas', text: '¿Cómo va cada campaña?', sections: ['resumen', 'rendimiento', 'datos', 'cartera'], view: 'campanas', about: 'gasto, conversiones y CPL de cada campaña, mejores y peores' },
  { id: 'kw_sin_conv', text: '¿Qué palabras gastan sin convertir?', sections: ['rendimiento', 'terminos'], view: 'kw_sin_convertir', about: 'palabras clave con gasto y clics pero sin conversiones' },
  { id: 'kw_cpl', text: '¿Qué palabras tienen el CPL más alto?', sections: ['rendimiento'], view: 'kw_cpl_alto', about: 'palabras clave caras: coste por lead por encima del objetivo' },
  { id: 'grupos', text: '¿Qué grupo de anuncios va peor?', sections: ['rendimiento'], view: 'grupos_peores', about: 'grupos de anuncios con peor CPL o sin conversiones' },
  { id: 'calidad', text: '¿Qué palabras tienen mal nivel de calidad?', sections: ['rendimiento'], view: 'calidad_baja', about: 'nivel de calidad bajo de las palabras clave' },
  { id: 'anuncios', text: '¿Qué anuncios flojean?', sections: ['rendimiento'], view: 'anuncios_flojos', about: 'anuncios con calidad baja o CTR bajo' },
  { id: 'cuota', text: '¿Dónde perdemos impresiones?', sections: ['rendimiento', 'resumen', 'cartera'], view: 'cuota_perdida', about: 'cuota de impresiones perdida por presupuesto o por ranking, visibilidad, posición' },
  { id: 'terminos', text: '¿Qué términos de búsqueda debería negativizar?', sections: ['terminos'], view: 'terminos', about: 'términos de búsqueda propuestos como negativos y por qué' },
  { id: 'pendientes', text: '¿Qué es lo más urgente de esta cuenta?', sections: ['hoy', 'resumen', 'planificacion', 'cartera'], view: 'pendientes', about: 'avisos y hallazgos abiertos de la cuenta y qué hacer con ellos' }
];

/** Las preguntas que ofrece una sección (la ficha, todas). */
export function questionsFor(section: ExpertSection): ExpertQuestion[] {
  return section === 'ficha' ? EXPERT_QUESTIONS : EXPERT_QUESTIONS.filter((q) => q.sections.includes(section));
}

export function questionById(id: string | null | undefined): ExpertQuestion | null {
  return EXPERT_QUESTIONS.find((q) => q.id === id) ?? null;
}

/** Candidatas para el clasificador: primero las de la sección, después el resto (sin repetir vista). */
export function routeCandidates(section: ExpertSection): ExpertQuestion[] {
  const first = questionsFor(section);
  const seen = new Set(first.map((q) => q.view));
  return [...first, ...EXPERT_QUESTIONS.filter((q) => !seen.has(q.view) && (seen.add(q.view), true))];
}

export type ExpertLevel = 'campanas' | 'grupos' | 'palabras' | 'anuncios';

/** Contexto que manda el botón. Lo valida el servidor; solo acota la vista, nunca elige otra cuenta. */
export type ExpertContext = {
  section: ExpertSection;
  days: 7 | 14 | 30 | 90;
  /** Fila elegida en Rendimiento (nivel e id de la tabla), para «¿qué pasa con esta?». */
  row: { level: ExpertLevel; id: string } | null;
};

const LEVELS: ExpertLevel[] = ['campanas', 'grupos', 'palabras', 'anuncios'];

export function parseExpertContext(input: { section?: unknown; days?: unknown; level?: unknown; rowId?: unknown }): ExpertContext {
  const section = EXPERT_SECTIONS.includes(input.section as ExpertSection) ? (input.section as ExpertSection) : 'ficha';
  const d = Number(input.days);
  const days = ([7, 14, 30, 90] as const).find((x) => x === d) ?? 30;
  const level = LEVELS.includes(input.level as ExpertLevel) ? (input.level as ExpertLevel) : null;
  // Los ids de fila son «grupo|entidad» o el id nativo de la campaña: solo dígitos, guiones bajos, barras y letras.
  const rowId = typeof input.rowId === 'string' && /^[\w|-]{1,80}$/.test(input.rowId) ? input.rowId : null;
  return { section, days, row: level && rowId ? { level, id: rowId } : null };
}

/** Evento del navegador para abrir «Pregunta a la IA» desde otra pieza (p. ej. una fila de Rendimiento). */
export const EXPERT_ASK_EVENT = 'ads-expert-ask';
/** Abre el panel de la cuenta desde el pie del menú. */
export const EXPERT_OPEN_EVENT = 'ads-expert-open';
export type ExpertAskEventDetail = { level: ExpertLevel; rowId: string; name: string };

/** Sección de la cuenta según la ruta (el botón vive en el marco de la cuenta y sabe dónde está). */
export function sectionFromPath(path: string): ExpertSection {
  const seg = path.split('/dashboard/ads/cuentas/')[1]?.split('/')[1] ?? '';
  if (seg === '' || seg === 'porque') return 'resumen';
  if (seg === 'tecnicas') return 'planificacion'; // la misma pantalla con su dirección nueva
  if (seg === 'rendimiento' || seg === 'terminos' || seg === 'datos' || seg === 'planificacion') return seg;
  return 'ficha';
}
