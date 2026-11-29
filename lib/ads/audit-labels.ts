// Módulo Google Ads · textos de la auditoría de higiene (paso 3) que usan también las pantallas del navegador. Sin
// importaciones (los componentes de cliente no pueden cargar node:crypto, que usa rules.ts).

export const AUDIT_CONTROLS = [
  'propiedad_accesos',
  'linea_base',
  'conversiones',
  'caduca_feb_2027',
  'ai_max',
  'textos_automaticos',
  'socios_busqueda',
  'display_en_busqueda',
  'presencia_interes',
  'exclusiones_contenido',
  'zona_real',
  'lugares_fuera_zona',
  'marca_generico',
  'pmax_redes',
  'paginas_elegidas',
  'autoaplicadas',
  'recomendaciones',
  'recurso_llamada',
  // Lote 6C (G6, 29 nov): negativas ya puestas que bloquean lo bueno, y enlaces de sitio rotos.
  'negativas_bloquean',
  'enlaces_sitio'
] as const;
export type AuditControl = (typeof AUDIT_CONTROLS)[number];
export type AuditStatus = 'bien' | 'mal' | 'no_comprobado';
export type Risk = 'R0' | 'R1' | 'R2' | 'R3';
export type FichaFact = 'marca' | 'zona' | 'telefono' | 'horario' | 'competidores' | 'sector' | 'servicios';

export const FICHA_FACTS: FichaFact[] = ['marca', 'zona', 'telefono', 'horario', 'competidores', 'sector', 'servicios'];
export const FICHA_FACT_LABEL: Record<FichaFact, string> = {
  marca: 'Marca (nombre y alias)',
  zona: 'Zona que atiende',
  telefono: 'Teléfono',
  horario: 'Horario de atención',
  competidores: 'Competidores',
  sector: 'Sector',
  servicios: 'Servicios que ofrece'
};

/**
 * Bloques de la auditoría (las «tandas» internas 0-3 de la investigación). 5C: lo que lee la gestora dice «Bloque 1-4»
 * y su nombre, sin «Tanda 0». La clave numérica (0-3) no cambia: es la que guarda la base.
 */
export const TANDA_LABEL: Record<number, string> = {
  0: 'Bloque 1 · Propiedad, accesos y línea base',
  1: 'Bloque 2 · Datos y riesgo',
  2: 'Bloque 3 · Gasto recortable sin riesgo',
  3: 'Bloque 4 · Aprendizaje y estructura'
};

/** `capability` es el código del catálogo (EST-01…): solo para «Detalles técnicos», nunca a la vista de la gestora. */
export const CONTROL_INFO: Record<AuditControl, { tanda: number; label: string; capability: string; risk: Risk }> = {
  propiedad_accesos: { tanda: 0, label: 'Propiedad y accesos', capability: 'EST-07', risk: 'R0' },
  linea_base: { tanda: 0, label: 'Línea base congelada de 90 días', capability: 'EST-07', risk: 'R0' },
  conversiones: { tanda: 1, label: 'Conversiones de entrada', capability: 'EST-01', risk: 'R3' },
  caduca_feb_2027: { tanda: 1, label: 'Lo que caduca en febrero de 2027', capability: 'Calendario 9.5', risk: 'R2' },
  ai_max: { tanda: 1, label: 'AI Max y migraciones de Google', capability: 'GOO-03', risk: 'R2' },
  textos_automaticos: { tanda: 1, label: 'Textos e imágenes automáticos', capability: 'EST-01 · GOO-03', risk: 'R1' },
  socios_busqueda: { tanda: 2, label: 'Socios de búsqueda', capability: 'EST-01', risk: 'R2' },
  display_en_busqueda: { tanda: 2, label: 'Display dentro de Búsqueda', capability: 'EST-01', risk: 'R2' },
  presencia_interes: { tanda: 2, label: '«Presencia o interés» en negocio local', capability: 'EST-01', risk: 'R2' },
  exclusiones_contenido: { tanda: 2, label: 'Exclusiones de contenido y aplicaciones', capability: 'EST-01', risk: 'R1' },
  zona_real: { tanda: 2, label: 'Zona real del negocio', capability: 'EST-02', risk: 'R2' },
  lugares_fuera_zona: { tanda: 2, label: 'Términos con lugares fuera de la zona', capability: 'TER-04', risk: 'R1' },
  marca_generico: { tanda: 2, label: 'Marca, genérico y competencia', capability: 'TER-11 · EST-04', risk: 'R2' },
  pmax_redes: { tanda: 2, label: 'Redes de Performance Max', capability: 'GOO-01', risk: 'R2' },
  paginas_elegidas: { tanda: 2, label: 'Páginas elegidas por Google', capability: 'LAN-06', risk: 'R2' },
  autoaplicadas: { tanda: 3, label: 'Recomendaciones que se aplican solas', capability: 'EST-01 · EST-06', risk: 'R1' },
  recomendaciones: { tanda: 3, label: 'Recomendaciones de Google, cribadas', capability: 'GOO-06', risk: 'R1' },
  recurso_llamada: { tanda: 3, label: 'Recurso de llamada', capability: 'LLA-02', risk: 'R1' },
  negativas_bloquean: { tanda: 1, label: 'Negativas que bloquean lo que funciona', capability: 'TER-06 · G6', risk: 'R1' },
  enlaces_sitio: { tanda: 2, label: 'Enlaces de sitio rotos', capability: 'PRO-06 · G6', risk: 'R1' }
};

export const AUDIT_RESPONSES = ['hecho', 'cliente_lo_quiere', 'no_aplica', 'mas_tarde'] as const;
export type AuditResponse = (typeof AUDIT_RESPONSES)[number];
export const AUDIT_RESPONSE_LABEL: Record<AuditResponse, string> = {
  hecho: 'Hecho (corregido a mano en Google Ads)',
  cliente_lo_quiere: 'El cliente lo quiere así',
  no_aplica: 'No aplica a esta cuenta',
  mas_tarde: 'Más tarde'
};
/** Respuestas que piden motivo (son una «no-acción» registrada, APR-01). */
export const AUDIT_RESPONSE_NEEDS_REASON: AuditResponse[] = ['cliente_lo_quiere', 'no_aplica'];

/** 5C: «mal» se dice «a corregir» (lo mismo que en Cartera); la carencia, «no comprobado» como en todo el módulo. */
export const AUDIT_STATUS_LABEL: Record<AuditStatus, string> = { bien: 'bien', mal: 'a corregir', no_comprobado: 'no comprobado' };

/** U18: nombre de cada grupo de datos de la auditoría (antes salía la clave: «ubicacion_usuario»). */
export const AUDIT_DATA_LABEL: Record<string, string> = {
  campanas: 'campañas',
  automatizacion: 'automatizaciones de Google',
  migraciones: 'migraciones de Google',
  tipos_anuncio: 'tipos de anuncio',
  suscripciones: 'recomendaciones que se aplican solas',
  exclusiones: 'exclusiones de contenido',
  llamadas: 'llamadas',
  redes: 'redes de las campañas',
  ubicacion_usuario: 'ubicación de quien busca',
  objetivos_geo: 'zona de las campañas',
  terminos: 'términos de búsqueda',
  recomendaciones: 'recomendaciones de Google',
  negativas: 'negativas y palabras clave',
  enlaces_sitio: 'enlaces de sitio'
};
