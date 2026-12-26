// SEO v2 · a qué clientes toca una novedad (26 dic 2026; especificación §7). PURO, sin IA: temas por palabras.
export type NewsTopic = 'local' | 'contenido' | 'tecnico' | 'enlaces' | 'ia' | 'general';
export const TOPIC_LABEL: Record<NewsTopic, string> = { local: 'Ficha y mapa', contenido: 'Contenido', tecnico: 'Técnico', enlaces: 'Enlaces', ia: 'Asistentes de IA', general: 'Buscador en general' };
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const WORDS: [NewsTopic, RegExp][] = [
  ['local', /\b(business profile|google maps|local pack|local seo|local search|ficha de google|resenas?|reviews?)\b/],
  ['ia', /\b(ai overviews?|ai mode|gemini|chatgpt|perplexity|llms?|asistentes? de ia|vision(es)? creadas? con ia)\b/],
  ['enlaces', /\b(link spam|backlinks?|enlaces|disavow|link building)\b/],
  ['contenido', /\b(helpful content|content|contenidos?|e-?e-?a-?t|scaled|articulos?|discover)\b/],
  ['tecnico', /\b(crawl(ing|er)?|index(ing|acion)?|robots|sitemaps?|structured data|datos estructurados|schema|core web vitals|inp|javascript|canonical|hreflang|googlebot|rastreo)\b/]
];
export function newsTopics(i: { title: string; summary: string | null; kind: string }): NewsTopic[] {
  const t = norm(`${i.title} ${i.summary ?? ''}`);
  const hit = WORDS.filter(([, re]) => re.test(t)).map(([k]) => k);
  return i.kind === 'core_update' ? ['general', ...hit] : hit;
}

export type ProjectProfile = { id: string; isLocal: boolean; articles: number; technical: number; hasLinksLine: boolean; hasAiPanel: boolean };
/** Motivo por cliente; sin motivo comprobable, no se dice que le afecta. */
export function impactsOf(topics: NewsTopic[], ps: ProjectProfile[]): { projectId: string; reason: string }[] {
  return ps.flatMap((p) => {
    const why: string[] = [];
    for (const t of topics) {
      if (t === 'local' && p.isLocal) why.push('Depende de la ficha y del mapa');
      if (t === 'contenido' && p.articles > 0) why.push(`Tiene ${p.articles === 1 ? '1 artículo publicado' : `${p.articles} artículos publicados`}`);
      if (t === 'tecnico' && p.technical > 0) why.push(`Tiene ${p.technical === 1 ? '1 aviso técnico abierto' : `${p.technical} avisos técnicos abiertos`}`);
      if (t === 'enlaces' && p.hasLinksLine) why.push('Su plan incluye conseguir enlaces');
      if (t === 'ia' && p.hasAiPanel) why.push('Se mide en los asistentes de IA');
      if (t === 'general') why.push('Cambio general del buscador: vigilar sus clics');
    }
    return why.length ? [{ projectId: p.id, reason: [...new Set(why)].join(' · ') }] : [];
  });
}

export type Period = { clicks: number; impressions: number; position: number | null };
export type ExperimentResult = { testPct: number | null; controlPct: number | null; diff: number | null; verdict: 'funciona' | 'no_funciona' | 'sin_diferencia' | 'sin_datos' };
export const RESULT_LABEL: Record<ExperimentResult['verdict'], string> = { funciona: 'Funciona', no_funciona: 'No funciona', sin_diferencia: 'Sin diferencia clara', sin_datos: 'Faltan datos' };
/** Páginas de prueba frente a páginas de control: cuenta la diferencia de variación, no la subida a secas. */
export function compareExperiment(metric: string, test: { before: Period; after: Period }, control: { before: Period; after: Period } | null): ExperimentResult {
  const none: ExperimentResult = { testPct: null, controlPct: null, diff: null, verdict: 'sin_datos' };
  if (metric === 'posicion') {
    if (test.before.position == null || test.after.position == null || test.before.impressions < 100 || test.after.impressions < 100) return none;
    const t = test.before.position - test.after.position;
    const c = control && control.before.position != null && control.after.position != null ? control.before.position - control.after.position : null;
    const d = Math.round((t - (c ?? 0)) * 10) / 10;
    return { testPct: Math.round(t * 10) / 10, controlPct: c == null ? null : Math.round(c * 10) / 10, diff: d, verdict: d >= 1 ? 'funciona' : d <= -1 ? 'no_funciona' : 'sin_diferencia' };
  }
  const key = metric === 'impresiones' ? 'impressions' : 'clicks';
  const min = key === 'clicks' ? 30 : 300;
  if (test.before[key] < min) return none;
  const pct = (x: { before: Period; after: Period }) => Math.round(((x.after[key] - x.before[key]) / x.before[key]) * 100);
  const t = pct(test);
  const c = control && control.before[key] >= min ? pct(control) : null;
  const d = t - (c ?? 0);
  return { testPct: t, controlPct: c, diff: d, verdict: d >= 15 ? 'funciona' : d <= -15 ? 'no_funciona' : 'sin_diferencia' };
}
