// Módulo Web · ¿llegan los avisos de los formularios? (1 ene 2027). Solo reglas: nada de red ni de base de datos.

/** La misma dirección que lleva fija el plugin (class-v21-correo.php). Nunca se guarda lo que llega aquí. */
export const BUZON = 'prueba-web@equipo.kijutech.com';
export const ASUNTO = 'Kijutech: prueba de correo';

/** Lo que se guarda en web_sites.env.correo. Ninguna dirección ni texto. */
export type EstadoCorreo = {
  /** Los que aún pueden llegar; cada uno vale una vez. */
  codigos?: string[];
  /** Cuándo se pidió el último: los códigos caducan a la semana. */
  pedida?: string;
  enviada?: string;
  intento?: number;
  /** Por qué no salió de la web, si lo dijo ella. */
  clase?: string | null;
  /** El correo que Brain se manda a sí mismo antes de decir que una web falla. */
  control?: { codigo: string; at: string; llega?: string } | null;
  ultima?: { at: string; ok: boolean; clase?: string | null };
};

export const codigoDe = (asunto: string): string | null => /^(?:re:\s*)?Kijutech: prueba de correo ([a-f0-9]{32})$/i.exec(asunto.trim())?.[1].toLowerCase() ?? null;
export const esBuzon = (para: string): boolean => para.toLowerCase().includes(BUZON);

const H = 3_600_000;
/** Un correo puede tardar: la primera vez se espera y se repite. */
export const ESPERA_H = 5;
export const CADUCA_H = 7 * 24;
const hace = (iso: string | undefined, ahora: Date): number => (iso ? (ahora.getTime() - Date.parse(iso)) / H : Infinity);

export const esperando = (c: EstadoCorreo): boolean => Boolean(c.enviada && (!c.ultima || Date.parse(c.ultima.at) < Date.parse(c.enviada)));

/** Qué toca con esta web. «control»: la prueba no llega y falta saber si el buzón de Brain recibe. */
export function queToca(c: EstadoCorreo, ahora: Date): 'enviar' | 'esperar' | 'control' | 'no_llega' {
  const edad = hace(c.enviada, ahora);
  if (!esperando(c)) return edad > (c.ultima?.ok === false ? 20 : 6.5 * 24) ? 'enviar' : 'esperar';
  if (edad < ESPERA_H) return 'esperar';
  if ((c.intento ?? 0) < 2) return 'enviar';
  // Si la propia web dijo dos veces que no salía, no hace falta mirar el buzón.
  if (c.clase) return 'no_llega';
  if (!c.control || Date.parse(c.control.at) < Date.parse(c.enviada!)) return 'control';
  if (c.control.llega) return 'no_llega';
  return hace(c.control.at, ahora) > 24 ? 'control' : 'esperar';
}

export const CLASES: Record<string, string> = { clave: 'la contraseña del correo no vale', conexion: 'la web no conecta con su servidor de correo', direccion: 'la web no acepta la dirección', otro: 'la web no ha podido enviarlo' };

const dia = (iso: string) => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' }).format(new Date(iso));
/** Una línea para la tarjeta de la web. */
export function resumen(c: EstadoCorreo | null | undefined): { tono: 'success' | 'danger' | 'neutral'; texto: string } | null {
  if (!c?.enviada) return null;
  if (esperando(c)) return { tono: 'neutral', texto: `Correo: prueba enviada el ${dia(c.enviada)}` };
  return c.ultima!.ok ? { tono: 'success', texto: `Correo: llegó el ${dia(c.ultima!.at)}` } : { tono: 'danger', texto: 'Correo: no llega' };
}
