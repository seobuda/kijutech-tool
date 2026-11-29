// Módulo Google Ads · textos del lote de términos (paso 4; diseño §14). Sin importaciones: lo usa también el navegador.
// 5C: sin códigos del catálogo (TER-04, R2, «regla 5.3»…) en lo que lee la gestora.

export const TERM_MOTIVES = ['fuera_zona', 'empleo_curso', 'gratis', 'no_ofrece', 'informativo', 'competidor', 'juez', 'ngrama', 'sin_resultado', 'revisar_negativa'] as const;
export type TermMotive = (typeof TERM_MOTIVES)[number];

/** Grupos con propuesta del lote, en este orden. «juez»: lo que decidió la IA (grupo aparte, auditoría I3). */
export const MOTIVE_INFO: Record<TermMotive, { label: string; hint: string }> = {
  fuera_zona: { label: 'Fuera de zona', hint: 'Nombran un lugar que la zona de la ficha no atiende. Negativa de frase con el lugar.' },
  empleo_curso: { label: 'Empleo o curso', hint: 'Buscan trabajo o formación para trabajar en el oficio. Negativa de frase con la palabra, o exacta si la palabra es ambigua.' },
  gratis: { label: 'Gratis o hágalo usted mismo', hint: 'Buscan algo gratis, casero, de segunda mano o un tutorial.' },
  no_ofrece: { label: 'Servicio que no ofrece', hint: 'Piden algo de la lista «no ofrece» de la cuenta.' },
  informativo: { label: 'Solo información', hint: 'Definiciones o noticias, sin intención de contratar.' },
  competidor: { label: 'Competidor', hint: 'Buscan a un competidor de la ficha por su nombre. Decide si se puja por él.' },
  juez: { label: 'Según el juez (IA)', hint: 'La IA los ve ajenos al negocio con confianza alta. Siempre en exacta y con revisión a 6 meses: mira la razón de cada uno antes de aprobar.' },
  ngrama: { label: 'Fragmento sin resultado', hint: 'Una palabra que se repite en varios términos que suman gasto sin ninguna conversión. Negativa de frase: puede quitar bastantes búsquedas, míralo con calma.' },
  sin_resultado: { label: 'Sin resultado (estadística)', hint: 'Llevan gastado mucho más que el CPL máximo sin convertir lo que deberían. Exacta, con revisión a 6 meses.' },
  revisar_negativa: { label: 'Revisar negativa (6 meses)', hint: 'Negativas por estadística o por la IA aplicadas hace 6 meses: decide si se mantienen.' }
};

/** Grupos sin propuesta (se ven, no se aprueban). */
export const INFO_GROUPS = { protegido: 'Protegidos', dudoso: 'Dudosos (decide tú)', vigilar: 'Vigilar' } as const;
export type InfoGroup = keyof typeof INFO_GROUPS;

export const DECISION_LABEL: Record<string, string> = { pendiente: 'pendiente', aprobada: 'aprobada', excluida: 'sacada' };

export const MATCH_LABEL: Record<string, string> = { EXACT: 'exacta', PHRASE: 'frase' };

/** Texto para pegar en Google Ads: [exacta] y "frase". */
export function pasteSyntax(text: string, match: string): string {
  return match === 'EXACT' ? `[${text}]` : `"${text}"`;
}

// --- Lote final (revisor de la tanda 6, MEDIO): «pegadas a mano» -------------------------------------------------------------

/** Prefijo de `applied_event` de lo marcado con «Marcar como pegadas a mano»: aplicada según una persona, sin verificar. */
export const BY_HAND_PREFIX = 'a_mano:';
/**
 * ¿Es una marca «a mano, sin verificar»? No se ha visto en el historial de cambios de Google Ads: no cuenta para el informe
 * al cliente ni para lo medible hasta que el historial la confirme (entonces su evento pasa a ser el de Google).
 */
export const isByHand = (appliedEvent: string | null | undefined): boolean => typeof appliedEvent === 'string' && appliedEvent.startsWith(BY_HAND_PREFIX);
