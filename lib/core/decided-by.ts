// Núcleo · quién decidió que un cambio se ejecute (tanda 2, 12 dic 2026). Pura, sin base de datos: la usan el registro de
// capacidades (lib/core/capabilities.ts, que la reexporta), el motor de propuestas y aprobaciones de Operaciones (que la
// rellena) y las reglas de un módulo (p. ej. lib/web/rules.ts) sin cargar la base de datos.
//
// «persona» lleva al menos un identificador comprobado por quien llama: el id de usuario de la herramienta (decisión en el
// panel, tras su guard) o el id de ClickUp del miembro vinculado a Telegram que pulsó el botón (el servidor lo saca del
// chat, nunca del botón). «agente» (el agente actuando solo), «plazo» (plazo vencido del registro de aprobaciones) y
// «sistema» (sin dato) nunca son una persona.

export type DecidedBy = { kind: 'persona'; userId: number | null; clickupUserId: string | null } | { kind: 'agente' | 'plazo' | 'sistema' };

/** ¿Decidió una persona identificada? Sin dato (ejecutor llamado sin decidedBy) = no. */
export function isIdentifiedPerson(d: DecidedBy | null | undefined): boolean {
  if (!d || d.kind !== 'persona') return false;
  const byUser = typeof d.userId === 'number' && Number.isInteger(d.userId) && d.userId > 0;
  const byClickup = typeof d.clickupUserId === 'string' && d.clickupUserId.trim().length > 0;
  return byUser || byClickup;
}
