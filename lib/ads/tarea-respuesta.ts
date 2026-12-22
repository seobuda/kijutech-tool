// Google Ads v2 · qué se le ofrece a una persona en una tarea y cómo se cuenta lo que ha pasado al responder. Puro: lo usan la
// pieza de tarea (ads/_ui/tarea*.tsx), la acción (tarea-actions.ts) y las pruebas. El motor de respuestas es el de siempre.
import type { Tarea } from '@/lib/ads/tareas-v2';

/** Verbo del botón de una fila, según quién puede hacerla y lo segura que está Brain. */
export function verboTarea(t: Pick<Tarea, 'nivel' | 'confianza'>): 'Preguntar' | 'Comprobar' | 'Empezar' | 'Ver' {
  if (t.nivel === 'responsable') return 'Preguntar';
  if (t.confianza === 'por_comprobar') return 'Comprobar';
  return t.nivel === 'revision' ? 'Empezar' : 'Ver';
}

export const hrefTarea = (t: Pick<Tarea, 'avisoIds'>): string => `/dashboard/ads/hallazgos/${t.avisoIds[0]}`;

export type Rapida = { falsa: string; real: string; motivo: string; siReal: string };
/**
 * Comprobaciones que una persona resuelve mirando una cosa. `motivo` es lo que queda escrito al pulsar «falsa alarma»: dice
 * que se ha comprobado a mano, nada que Brain no sepa. Los demás tipos usan «Otra respuesta», con su motivo escrito.
 */
export function comprobacionRapida(kind: string): Rapida | null {
  if (kind === 'landing_caida')
    return { falsa: 'Sí carga: falsa alarma', real: 'No carga: es real', motivo: 'Comprobado a mano: la página carga bien.', siReal: 'Hay que arreglar la página. Pausar la campaña solo lo decide tu responsable.' };
  if (kind === 'medicion_rota' || kind === 'lead_no_llega')
    return { falsa: 'Funciona: falsa alarma', real: 'No funciona: es real', motivo: 'Comprobado a mano: la prueba se ha contado bien.', siReal: 'Hay que arreglar la medición. Mientras tanto, no toques pujas ni presupuestos.' };
  if (kind === 'llamadas')
    return { falsa: 'Contestan: falsa alarma', real: 'No contestan: es real', motivo: 'Comprobado a mano: el teléfono suena y contestan.', siReal: 'Hay que avisar al cliente. Mientras tanto, no toques la campaña.' };
  return null;
}

/** Por qué podría no ser verdad. Solo lo que se puede sostener con el tipo de aviso y la dirección comprobada. */
export function dudasDe(t: Pick<Tarea, 'kind' | 'esperaDatos' | 'accountIds'>, o: { marcaGoogle?: boolean } = {}): string[] {
  const out: string[] = [];
  if (t.kind === 'landing_caida') {
    if (o.marcaGoogle) out.push('La dirección lleva una marca de Google que el visitante no llega a ver. Puede fallar la prueba y no la página.');
    out.push('Algunas webs bloquean las visitas automáticas y cargan bien a una persona.');
  }
  if (t.kind === 'medicion_rota') out.push('Los leads también bajan por la época del año. Una prueba lo aclara.');
  if (t.kind === 'lead_no_llega') out.push('El lead puede haber llegado por otra vía o con retraso.');
  if (t.kind === 'caida_leads') out.push('Una bajada corta puede ser casualidad o la época del año.');
  if (t.esperaDatos) out.push('Faltan los datos de ese día. Brain lo vuelve a mirar cuando lleguen.');
  if (t.accountIds.length > 1) out.push('No está confirmado que todas las cuentas tengan la misma causa.');
  return out;
}

export type ResultadoAviso = { id: string; ok: boolean; texto: string };
export type ResultadoTarea = { ok: boolean; guardados: string[]; total: number; mensaje: string };

/** Lo que se le dice a la persona cuando la respuesta va a varios avisos: nunca «hecho» si alguno ha fallado. */
export function resumeRespuestas(rs: readonly ResultadoAviso[]): ResultadoTarea {
  const guardados = rs.filter((r) => r.ok).map((r) => r.id);
  const total = rs.length;
  const fallos = [...new Set(rs.filter((r) => !r.ok).map((r) => r.texto))].join(' ');
  if (!total) return { ok: false, guardados, total, mensaje: 'La tarea no tiene avisos que responder.' };
  if (guardados.length === total) return { ok: true, guardados, total, mensaje: total === 1 ? rs[0].texto : `Guardado en los ${total} avisos. ${rs[0].texto}` };
  if (!guardados.length) return { ok: false, guardados, total, mensaje: total === 1 ? fallos : `No se ha guardado en ninguno de los ${total} avisos. ${fallos}` };
  return { ok: false, guardados, total, mensaje: `Guardado en ${guardados.length} de ${total} avisos. En los demás no: ${fallos}` };
}

/** Avisos distintos y con forma de identificador; como mucho 50 por tarea. */
export function limpiaAvisos(ids: unknown): string[] {
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  return Array.isArray(ids) ? [...new Set(ids.filter((x): x is string => typeof x === 'string' && uuid.test(x)))].slice(0, 50) : [];
}

/** Con varios avisos no se crea una tarea de ClickUp por cada uno: se encarga desde el aviso concreto. */
export const permitidaEnGrupo = (respuesta: string, avisos: number): boolean => respuesta !== 'encargar' || avisos <= 1;
