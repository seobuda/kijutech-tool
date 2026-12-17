// Google Ads · Recorrido de la medición (ADS-17-TAGS, 17 dic 2026): técnicas T04, T06, T09 y T10 de
// docs/ads/OPTIMIZACION-PPC.md. Etapas, escenarios y textos. PURO y apto para el navegador: sin base de datos, sin red,
// sin importaciones de servidor, sin secretos ni datos personales. El simulador razona sobre un escenario que elige el gestor: nunca
// abre la web, nunca envía un formulario y nunca afirma haber leído la cuenta.

/** Etapas en el orden en que las recorre un lead. */
export const TRACE_STAGES = ['consentimiento', 'gtm', 'formulario', 'ga4', 'conversion_ads', 'clic_id', 'crm'] as const;
export type TraceStage = (typeof TRACE_STAGES)[number];

export const TRACE_STAGE_LABEL: Record<TraceStage, string> = {
  consentimiento: 'Consentimiento',
  gtm: 'Gestor de etiquetas (GTM)',
  formulario: 'Formulario (GHL)',
  ga4: 'Evento en GA4',
  conversion_ads: 'Conversión en Google Ads',
  clic_id: 'Identificador de clic',
  crm: 'Lead en el CRM'
};

/** Técnica de OPTIMIZACION-PPC.md que cubre cada etapa (solo para «Detalles técnicos»). */
export const TRACE_STAGE_TECHNIQUE: Record<TraceStage, string> = {
  consentimiento: 'T04',
  gtm: 'T04',
  formulario: 'T09',
  ga4: 'T04',
  conversion_ads: 'T04',
  clic_id: 'T06',
  crm: 'T10'
};

export const SCENARIO_OPTIONS = {
  consentimiento: ['aceptado', 'rechazado_avanzado', 'rechazado_basico', 'sin_modo'],
  gtm: ['carga', 'no_carga'],
  formulario: ['ghl_pagina_gracias', 'ghl_iframe_con_escucha', 'ghl_iframe_sin_escucha', 'caido'],
  ga4: ['dispara', 'no_dispara'],
  duplicados: ['una_vez', 'dos_veces'],
  clic_id: ['se_conserva', 'se_pierde'],
  crm: ['llega', 'no_llega']
} as const;
export type ScenarioKey = keyof typeof SCENARIO_OPTIONS;
export type TraceScenario = { [K in ScenarioKey]: (typeof SCENARIO_OPTIONS)[K][number] };
export const SCENARIO_KEYS = Object.keys(SCENARIO_OPTIONS) as ScenarioKey[];

export const SCENARIO_KEY_LABEL: Record<ScenarioKey, string> = {
  consentimiento: 'Banner de cookies',
  gtm: 'GTM',
  formulario: 'Formulario',
  ga4: 'Evento GA4',
  duplicados: 'Disparos por envío',
  clic_id: 'gclid en el formulario',
  crm: 'Paso al CRM'
};

export const SCENARIO_OPTION_LABEL: Record<string, string> = {
  aceptado: 'Acepta',
  rechazado_avanzado: 'Rechaza · modo avanzado',
  rechazado_basico: 'Rechaza · modo básico',
  sin_modo: 'Sin modo de consentimiento',
  carga: 'Carga',
  no_carga: 'No carga',
  ghl_pagina_gracias: 'Redirige a página de gracias',
  ghl_iframe_con_escucha: 'En iframe, con escucha',
  ghl_iframe_sin_escucha: 'En iframe, sin escucha',
  caido: 'Caído',
  dispara: 'Dispara',
  no_dispara: 'No dispara',
  una_vez: 'Una vez',
  dos_veces: 'Dos veces',
  se_conserva: 'Se conserva',
  se_pierde: 'Se pierde',
  llega: 'Llega',
  no_llega: 'No llega'
};

export const DEFAULT_SCENARIO: TraceScenario = {
  consentimiento: 'aceptado',
  gtm: 'carga',
  formulario: 'ghl_pagina_gracias',
  ga4: 'dispara',
  duplicados: 'una_vez',
  clic_id: 'se_conserva',
  crm: 'llega'
};

/** Escenarios típicos para cargar de un clic. */
export const TRACE_PRESETS: { id: string; label: string; scenario: TraceScenario }[] = [
  { id: 'todo_bien', label: 'Todo bien', scenario: DEFAULT_SCENARIO },
  { id: 'rechaza', label: 'Rechaza cookies', scenario: { ...DEFAULT_SCENARIO, consentimiento: 'rechazado_avanzado' } },
  { id: 'iframe', label: 'GHL en iframe', scenario: { ...DEFAULT_SCENARIO, formulario: 'ghl_iframe_sin_escucha' } },
  { id: 'sin_gclid', label: 'Se pierde el gclid', scenario: { ...DEFAULT_SCENARIO, clic_id: 'se_pierde' } },
  { id: 'doble', label: 'Doble disparo', scenario: { ...DEFAULT_SCENARIO, duplicados: 'dos_veces' } },
  { id: 'sin_crm', label: 'No llega al CRM', scenario: { ...DEFAULT_SCENARIO, crm: 'no_llega' } },
  { id: 'caido', label: 'Formulario caído', scenario: { ...DEFAULT_SCENARIO, formulario: 'caido' } }
];

export function isScenario(x: unknown): x is TraceScenario {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const o = x as Record<string, unknown>;
  if (Object.keys(o).length !== SCENARIO_KEYS.length) return false;
  return SCENARIO_KEYS.every((k) => typeof o[k] === 'string' && (SCENARIO_OPTIONS[k] as readonly string[]).includes(o[k] as string));
}

export function isTraceStage(x: unknown): x is TraceStage {
  return typeof x === 'string' && (TRACE_STAGES as readonly string[]).includes(x);
}
