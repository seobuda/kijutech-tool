// Módulo Web · qué es una habilidad (31 dic 2026; docs/web/habilidades/PLAN.md).
import type { Area } from '@/lib/core/areas-web';
import type { HttpFn } from '@/lib/web/http';
import type { ConnectorSite } from '@/lib/web/connector';
import type { Contenido, Leido, Objeto, Op } from '@/lib/web/runs/protocolo';
import type { QuienPide } from '@/lib/web/habilidades/ia';

export type Peticion = { objeto: Objeto | null; ops: Op[]; /** Se hace sobre lo que ha creado una petición anterior del mismo trabajo (runs/borrador.ts). */ nuevo?: true; /** Sus enlaces se buscan por su contenido al escribir: otro cambio del mismo trabajo puede haberlos movido de sitio. */ busca?: true };
/** Lo que ve la persona que revisa: qué había y qué hay. */
export type Vista = { etiqueta: string; antes: string | null; despues: string; /** Texto en el que resaltar `despues`. */ contexto?: string; /** Otras propuestas válidas, para cambiarla con un clic. */ otras?: string[]; /** Es lo que nos han contado, no lo que se publica. */ eco?: true; /** La página donde se ve, si no es la de la tarjeta. */ url?: string; /** Va fijo al pie de la pantalla: en la foto sale al final. */ alPie?: true };
export type Plan =
  | { tipo: 'cambiar'; peticiones: Peticion[]; vista: Vista[]; dudoso?: string | null; espera: Record<string, unknown> }
  | { tipo: 'ya'; motivo: string }
  | { tipo: 'omitir' | 'manual'; motivo: string; /** Una persona puede desatascarlo escribiendo algo: el motivo dice qué. */ elige?: boolean; /** No es que no proceda: la página está bien como está. Al aceptarlo, no se vuelve a pedir. */ bien?: true };
export type Entrada = { url: string; clave: string; etiqueta: string; datos: Record<string, unknown> };
export type Ctx = { /** Lo que esperan ver las demás páginas de este trabajo ya preparadas o hechas. */ hermanas?: Record<string, unknown>[]; /** Lo que la persona contestó cuando Brain se lo pidió: es un dato bueno, no una indicación. */ contesta?: string | null; /** Lo que se esperaba ver antes de que la persona pidiera cambiarlo. */ previa?: Record<string, unknown> | null; /** La página como la ve cualquiera, sin caché. Null: no se ha podido abrir. */ publica: (url: string) => Promise<string | null>; /** Cómo contesta una dirección, siguiendo redirecciones. 0: no se ha podido abrir. */ estado: (url: string) => Promise<{ status: number; finalUrl: string }>; /** Lo publicado en la web. Se pide una vez por tramo. */ publicadas: () => Promise<Contenido[]>; /** ¿El plugin de esa web deja hacer esto? */ puede: (op: string) => boolean; http: HttpFn; sitio: ConnectorSite; origen: string; q: QuienPide; gasto: (usd: number) => void; nota: string | null; conocido: string };
/** La página como la ve cualquiera, ya leída por el motor. */
export type Publica = { status: number; html: string | null; finalUrl: string };

export type Receta = {
  key: string;
  area: Area;
  /** Sube con cada cambio de comportamiento: se cuenta por versión lo aprobado, corregido y deshecho. */
  version: number;
  /** Sin su prueba real aprobada, solo trabaja en las webs de prueba. */
  fase: 'probada' | 'en_prueba';
  /** Recién enseñada: los tres primeros trabajos se ven siempre antes de publicarse. */
  estreno?: boolean;
  /** Sin IA («codigo») o con cuánto esfuerzo piensa. */
  piensa: 'codigo' | 'medio' | 'alto';
  /** «Poner los enlaces»: el botón y los títulos. */
  accion: string;
  necesita: string[];
  /** Una persona lo aprueba viéndolo antes. Si no, lo revisa después. */
  antes: boolean;
  /** Lo que cambia se ve en toda la web (menú, pie, estilos, plugins): sin copia previa no se toca. */
  alcance?: 'web';
  /** Cambia cómo se ve la página: Brain la mira antes y después (runs/ver.ts). */
  aspecto?: true;
  /** Se comprueba que la página sigue abriéndose (retirar y redirigir la quitan a propósito). */
  sigueViva: boolean;
  entradas: (input: Record<string, unknown>) => Entrada[];
  planificar: (ctx: Ctx, e: Entrada) => Promise<Plan>;
  /** Justo antes de publicar: entre que se enseña y se aprueba pueden pasar días. Null: sigue tocando. */
  sigueTocando?: (ctx: Ctx, url: string, espera: Record<string, unknown>) => Promise<{ hecho: boolean; motivo: string } | null>;
  /** Si se guarda y no se ve, no sirve de nada tenerlo puesto: se quita solo. */
  siNoSeVe?: 'quitar';
  /** Null: se ve. Texto: qué falta. */
  comprobar: (p: Publica, espera: Record<string, unknown>, url: string) => string | null;
  /** Crea un borrador: no hay página pública, se comprueba leyéndolo en WordPress. Null: está bien. */
  borrador?: (p: Leido, espera: Record<string, unknown>) => string | null;
};
