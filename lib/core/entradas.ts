import 'server-only';

// Núcleo · puerto de entradas del blog (1 ene 2027). SEO escribe el artículo y Web sabe ponerlo en la web del cliente con el
// plugin de Brain, sin conocerse. Publicar es siempre una decisión de una persona: aquí solo se ejecuta.

export type EntradasDonde = { projectId: string; clientId: string | null; webUrl: string | null };
/** `parada`: la web está conectada, pero ahora no se puede trabajar en ella. No se busca otra vía. */
export type EntradasPuede = { ok: true } | { ok: false; parada: boolean; message: string };
export type EntradaNueva = { titulo: string; /** Ya limpio: solo texto y enlaces de la propia web. */ html: string; slug: string | null; descripcion: string | null; /** Para no crearla dos veces. */ ref: string };
export type EntradaEstado = { estado: 'borrador' | 'publicada' | 'otro' | 'borrada'; url: string | null; /** Cambia si alguien toca el texto, el título o la dirección. */ huella: string | null; titulo: string | null; /** Todo lo que se lee en ella, para buscar datos sin confirmar. */ texto: string };
/** Una foto de la biblioteca de la web. `usos`: en cuántas páginas sale ya. */
export type FotoWeb = { id: number; url: string; miniatura: string; alt: string; usos: number };
/** La portada que tiene y las que hablan del tema. `candidatas` null: no se ha podido leer la biblioteca. El hash es de lo que se ha visto: si cambia, no se publica. */
export type Portadas = { actual: { url: string; alt: string } | null; hash: string; candidatas: FotoWeb[] | null };
/** En qué categorías está y las que tiene la web. `opciones` va de la más usada a la menos. */
export type Categorias = { actuales: number[]; hash: string; opciones: { id: number; nombre: string }[] };
/** Lo que se vio de la portada o de la categoría y lo que se elige. `poner` null: se queda como está. */
export type Elegido = { hash: string; poner: number | null };
export type AlPublicar = { portada?: Elegido | null; categoria?: Elegido | null };
export type EntradasWeb = {
  puede: (tenantId: string, d: EntradasDonde) => Promise<EntradasPuede>;
  crear: (tenantId: string, d: EntradasDonde, e: EntradaNueva, by: string) => Promise<{ id: number; editUrl: string; huella: string }>;
  estado: (tenantId: string, d: EntradasDonde, id: number) => Promise<EntradaEstado>;
  /** `temas`: la búsqueda y, si da pocas fotos, las palabras del texto: una de `tema` basta y de `otras` hacen falta dos. Null: en esa web la portada se pone en WordPress. */
  portadas: (tenantId: string, d: EntradasDonde, id: number, temas: { busqueda: string; tema?: string[]; otras?: string[]; orden?: string[] }) => Promise<Portadas | null>;
  /** Null: no se pueden cambiar desde aquí o no se han podido leer. */
  categorias: (tenantId: string, d: EntradasDonde, id: number) => Promise<Categorias | null>;
  /** Solo si sigue como la vio quien lo aprueba. Devuelve su dirección y, si no se ve bien, qué le pasa. */
  publicar: (tenantId: string, d: EntradasDonde, id: number, huella: string, by: string, con?: AlPublicar) => Promise<{ url: string; pega: string | null }>;
  /** En un artículo que ya está publicado. Solo si la portada sigue como la vio quien la elige. */
  ponerPortada: (tenantId: string, d: EntradasDonde, id: number, portada: { hash: string; poner: number }, by: string) => Promise<void>;
  retirar: (tenantId: string, d: EntradasDonde, id: number, by: string) => Promise<void>;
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
