// Módulo Google Ads · textos de planificación (solo importa el glosario, que no tiene importaciones: los usan también las
// pantallas del navegador).
import { LIGHT_LABEL } from '@/lib/ads/glossary';

/** 5C: el semáforo sale del glosario único («sin datos», no «sin dato»). */
export { LIGHT_LABEL };

export const PLAN_RESPONSES = ['hecho', 'cliente_lo_quiere', 'no_aplica', 'mas_tarde', 'aprobado', 'descartado'] as const;
export type PlanResponse = (typeof PLAN_RESPONSES)[number];
export const PLAN_RESPONSE_LABEL: Record<PlanResponse, string> = {
  hecho: 'Hecho (aplicado a mano)',
  cliente_lo_quiere: 'El cliente lo quiere así',
  no_aplica: 'No aplica',
  mas_tarde: 'Más tarde',
  aprobado: 'Borrador aprobado',
  descartado: 'Borrador descartado'
};
export const PLAN_RESPONSE_NEEDS_REASON: PlanResponse[] = ['cliente_lo_quiere', 'no_aplica', 'descartado'];

/** Secciones de la revisión, en el orden del guion de revisión de cuenta (7.1). */
export const PLAN_SECTIONS: { key: string; label: string; description: string }[] = [
  { key: 'margen', label: '5 · ¿Dónde hay margen?', description: 'Presupuesto, pujas, estructura y escalado: propuestas con su predicción y argumentos para el cliente.' },
  { key: 'dinero', label: '4 · ¿Dónde se va el dinero sin resultado? (complemento de la auditoría)', description: 'Palabras, nivel de calidad, sintonía, CPC, deriva y lo que Google esconde.' },
  { key: 'anuncios', label: 'Anuncios y recursos', description: 'Cobertura, recursos flojos, cumplimiento y coherencia con la ficha. Borradores solo a petición.' },
  { key: 'planificacion', label: 'Planificación', description: 'Escenarios, reducción honesta, estacionalidad, expansión, benchmark interno y revisión trimestral.' },
  { key: 'terceros', label: '6 · ¿Qué se espera de terceros?', description: 'Web, SEO y venta adicional con evidencia. Nunca se envía sola al cliente.' }
];

export const VERDICT_LABEL: Record<string, string> = { funciono: 'funcionó', no_concluyente: 'no concluyente', perjudico: 'perjudicó' };
