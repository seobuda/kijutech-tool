// Google Ads v2 · qué se le ofrece a una persona en una tarea y cómo se cuenta lo que ha pasado al responder. Puro: lo usan la
// pieza de tarea (ads/_ui/tarea*.tsx), la acción (tarea-actions.ts) y las pruebas. El motor de respuestas es el de siempre.
import { comprobacionesDe, type Landing, type Tarea } from '@/lib/ads/tareas-v2';

/** Verbo del botón de una fila, según quién puede hacerla y lo segura que está Brain. */
export function verboTarea(t: Pick<Tarea, 'nivel' | 'confianza'>, esResponsable = false): 'Preguntar' | 'Decidir' | 'Comprobar' | 'Empezar' | 'Ver' {
  if (t.nivel === 'responsable') return esResponsable ? 'Decidir' : 'Preguntar';
  if (t.confianza === 'por_comprobar') return 'Comprobar';
  return t.nivel === 'revision' ? 'Empezar' : 'Ver';
}

export const hrefTarea = (t: Pick<Tarea, 'avisoIds'>): string => `/dashboard/ads/hallazgos/${t.avisoIds[0]}`;

export type Rapida = { pregunta?: string; /** Texto de partida para pedir la pausa. */ pausa?: string; falsa: string; real: string; motivo: string; siReal: string };
/**
 * Comprobaciones que una persona resuelve mirando una cosa. `motivo` es lo que queda escrito al pulsar «falsa alarma»: dice
 * que se ha comprobado a mano, nada que Brain no sepa. Los demás tipos usan «Otra respuesta», con su motivo escrito.
 */
type Comprobable = Pick<Tarea, 'kind' | 'subcausa' | 'comprobaciones'>;
export function comprobacionRapida({ kind, subcausa, comprobaciones }: Comprobable): Rapida | null {
  // Una persona mira una cosa. Con varias direcciones o avisos, un clic descartaría lo que nadie ha comprobado.
  if (comprobaciones !== 1) return null;
  if (kind === 'landing_caida' && !subcausa) return null;
  if (kind === 'landing_caida' && subcausa === 'formulario')
    return { pregunta: '¿El formulario está y envía?', falsa: 'Está y envía: falsa alarma', real: 'No está o no envía: es real', motivo: 'Comprobado a mano: el formulario está en la página y envía.', siReal: 'Hay que arreglar el formulario. Pausar la campaña solo lo decide tu responsable.', pausa: 'Propongo pausar la campaña: he comprobado que el formulario no está o no envía.' };
  if (kind === 'landing_caida')
    return { falsa: 'Sí carga: falsa alarma', real: 'No carga: es real', motivo: 'Comprobado a mano: la página carga bien.', siReal: 'Hay que arreglar la página. Pausar la campaña solo lo decide tu responsable.', pausa: 'Propongo pausar la campaña: he comprobado que la página no carga.' };
  if (kind === 'medicion_rota' || kind === 'lead_no_llega')
    return { falsa: 'Funciona: falsa alarma', real: 'No funciona: es real', motivo: 'Comprobado a mano: la prueba se ha contado bien.', siReal: 'Hay que arreglar la medición. Mientras tanto, no toques pujas ni presupuestos.' };
  if (kind === 'llamadas')
    return { falsa: 'Contestan: falsa alarma', real: 'No contestan: es real', motivo: 'Comprobado a mano: el teléfono suena y contestan.', siReal: 'Hay que avisar al cliente. Mientras tanto, no toques la campaña.' };
  return null;
}

/** Por qué podría no ser verdad. Solo lo que se puede sostener con el tipo de aviso y la dirección comprobada. */
export function dudasDe(t: Pick<Tarea, 'kind' | 'esperaDatos' | 'accountIds' | 'subcausa' | 'tienda'>, o: { marcaGoogle?: boolean } = {}): string[] {
  const out: string[] = [];
  if (t.kind === 'landing_caida' && t.subcausa === 'formulario') out.push('Algunos formularios se cargan después de abrir la página y la comprobación automática no los ve.');
  else if (t.kind === 'landing_caida') {
    if (o.marcaGoogle) out.push('La dirección lleva una marca de Google que el visitante no llega a ver. Puede fallar la prueba y no la página.');
    out.push('Algunas webs bloquean las visitas automáticas y cargan bien a una persona.');
  }
  if (t.kind === 'medicion_rota') out.push('Los resultados también bajan por la época del año. Una prueba lo aclara.');
  if (t.kind === 'lead_no_llega') out.push(`${t.tienda ? 'La venta' : 'El lead'} puede haber llegado por otra vía o con retraso.`);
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

/** Más avisos que estos en una tarea se rechazan con un mensaje: nunca se responde solo a una parte sin decirlo. */
export const MAX_AVISOS = 200;
/** Avisos distintos y con forma de identificador. */
export function limpiaAvisos(ids: unknown): string[] {
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  return Array.isArray(ids) ? [...new Set(ids.filter((x): x is string => typeof x === 'string' && uuid.test(x)))] : [];
}

const DE_COMPROBAR = new Set(['landing_caida', 'medicion_rota', 'lead_no_llega', 'llamadas']);
/**
 * Respuestas que valen para la tarea entera. Con varios avisos no se crea una tarea de ClickUp por cada uno, y «No es un
 * problema» (calla 90 días) o «El cliente lo quiere así» (un año) no se dan de golpe a varias direcciones o mediciones: se responden en el aviso concreto.
 */
export function permitidaEnGrupo(respuesta: string, t: Comprobable & { avisos: number }): boolean {
  if (respuesta === 'encargar') return t.avisos <= 1;
  return (respuesta !== 'no_es_problema' && respuesta !== 'cliente_lo_quiere') || t.avisos <= 1 || t.comprobaciones === 1 || !DE_COMPROBAR.has(t.kind);
}

/** Lo que el servidor sabe de los avisos que va a responder: se decide con esto, no con lo que diga el navegador. */
export type AvisoGuardado = { id: string; kind: string; landing: Landing | null };
export function resumenDe(avisos: readonly AvisoGuardado[]): Comprobable & { avisos: number } {
  const tipos = new Set(avisos.map((a) => a.kind)), sub = new Set(avisos.map((a) => a.landing?.tipo ?? null));
  return {
    // Si llegan mezclados, manda el tipo que hay que comprobar: es el criterio más estricto.
    kind: avisos.find((a) => DE_COMPROBAR.has(a.kind))?.kind ?? avisos[0]?.kind ?? '',
    subcausa: tipos.size === 1 && sub.size === 1 ? [...sub][0] : null, comprobaciones: comprobacionesDe(avisos), avisos: avisos.length
  };
}
