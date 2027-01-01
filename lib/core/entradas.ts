import 'server-only';

// Núcleo · puerto de entradas del blog (1 ene 2027). SEO escribe el artículo y Web sabe ponerlo en la web del cliente con el
// plugin de Brain, sin conocerse. Publicar es siempre una decisión de una persona: aquí solo se ejecuta.

export type EntradasDonde = { projectId: string; clientId: string | null; webUrl: string | null };
/** `parada`: la web está conectada, pero ahora no se puede trabajar en ella. No se busca otra vía. */
export type EntradasPuede = { ok: true } | { ok: false; parada: boolean; message: string };
export type EntradaNueva = { titulo: string; /** Ya limpio: solo texto y enlaces de la propia web. */ html: string; slug: string | null; descripcion: string | null; /** Para no crearla dos veces. */ ref: string };
export type EntradaEstado = { estado: 'borrador' | 'publicada' | 'otro' | 'borrada'; url: string | null; /** Cambia si alguien toca el texto, el título o la dirección. */ huella: string | null; titulo: string | null };
export type EntradasWeb = {
  puede: (tenantId: string, d: EntradasDonde) => Promise<EntradasPuede>;
  crear: (tenantId: string, d: EntradasDonde, e: EntradaNueva, by: string) => Promise<{ id: number; editUrl: string; huella: string }>;
  estado: (tenantId: string, d: EntradasDonde, id: number) => Promise<EntradaEstado>;
  /** Solo si sigue como la vio quien lo aprueba. Devuelve su dirección y, si no se ve bien, qué le pasa. */
  publicar: (tenantId: string, d: EntradasDonde, id: number, huella: string, by: string) => Promise<{ url: string; pega: string | null }>;
  retirar: (tenantId: string, d: EntradasDonde, id: number, by: string) => Promise<{ huella: string | null }>;
  /** Como la ve cualquiera. Null: bien. */
  mirar: (url: string, titulo: string | null) => Promise<string | null>;
};
/** Mensaje para la persona. */
export class EntradaError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'EntradaError';
  }
}

const G = globalThis as unknown as { __kijuEntradas?: EntradasWeb | null };
export function registerEntradasWeb(e: EntradasWeb | null): void {
  G.__kijuEntradas = e;
}
export const entradasWeb = (): EntradasWeb | null => G.__kijuEntradas ?? null;
