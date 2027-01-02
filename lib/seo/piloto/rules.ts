// SEO · piloto automático: reglas PURAS (1 ene 2027; docs/web/habilidades/PLAN-MARCA-ENTERA.md). Brain encarga solo lo que sabe
// hacer y siempre lo enseña antes: publicar es de una persona.
import { createHash } from 'node:crypto';

export const PILOTO = 'Piloto automático';
/** Lo que espera a una persona antes de preparar más, y lo que empieza en un día, por proyecto. */
export const MAX_ESPERANDO = 8;
export const MAX_DIA = 5;
export const lleno = (n: number) => `Hay ${n} trabajos esperando tu visto bueno. Seguirá cuando los mires.`;
/** Trabajos que se intentan pedir en cada pasada. Lo que hace una persona o ya se pidió no gasta intento. */
export const MAX_MIRADAS = 15;

/**
 * Trabajos que el piloto puede pedir. Fuera, hasta que se vea su aspecto o se compruebe el destino justo antes de publicar: menú,
 * pie, migas y llamada (diseño); redirigir, retirar, unir y actualizar (lo enseñado puede haber cambiado cuando se aprueba).
 */
export const LO_PIDE_EL_PILOTO: ReadonlySet<string> = new Set([
  'meta', 'encabezados', 'alt', 'enlaces', 'anclas', 'nofollow', 'cadenas', 'salientes', 'rotas', 'canonical', 'indexacion', 'soft404',
  'negocio', 'servicio', 'producto', 'hreflang', 'respuesta', 'mejorar', 'recuperar', 'telefono', 'contacto', 'nombres', 'imagenes',
  'imagen_principal', 'pagina_servicio', 'pagina_zona', 'traducir', 'categoria', 'ficha_producto', 'agotados', 'medir_contactos',
  'coletilla', 'comentarios', 'mapa_sitio', 'restos', 'botones', 'al_dia', 'ocultar'
]);

const corta = (x: string) => createHash('sha1').update(x).digest('hex').slice(0, 10);
const pagina = (u: string) => u.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '');
/** Las páginas de un encargo, estén en `pages`, `links`, `pairs` o dentro de un grupo. */
function paginasDe(x: unknown): string[] {
  if (Array.isArray(x)) return x.flatMap(paginasDe);
  if (!x || typeof x !== 'object') return [];
  const o = x as Record<string, unknown>;
  // Una página que aún no existe se reconoce por su tema y su zona.
  if (typeof o.tema === 'string') return [`nueva:${[o.tema, o.zona].map((v) => String(v ?? '').trim().toLowerCase()).join('|')}`];
  const suya = typeof o.url === 'string' ? o.url : typeof o.from === 'string' ? o.from : null;
  return suya ? [pagina(suya)] : Object.values(o).flatMap(paginasDe);
}
/** Lo que se pidió, página a página: `receta|huella,huella`. Si no lleva páginas, la huella del encargo entero. */
export function pedidoDe(receta: string, input: Record<string, unknown>): string {
  const ps = [...new Set(paginasDe(input))].sort();
  return `${receta}|${ps.length ? ps.map(corta).join(',') : huellaDe(receta, input)}`;
}
/**
 * ¿Ya se pidió ese trabajo para alguna de sus páginas? Basta una: la persona pudo quitarla, cancelarlo o deshacerlo, y volver a
 * prepararla sería no hacerle caso. Lo que caducó sin que nadie lo mirara no cuenta.
 */
export function yaPedido(tries: string[], pedido: string): boolean {
  const [receta, ps] = pedido.split('|');
  const suyas = new Set(ps.split(','));
  return tries.some((t) => { const [r, x = ''] = t.split('|'); return r === receta && x.split(',').some((h) => suyas.has(h)); });
}
/** Una persona ya canceló o deshizo lo último, o viene de antes de que se apuntara qué se pidió. */
export const loDecidioAlguien = (t: { execRef: string | null; execState: string | null; execTries: string[] }): boolean =>
  Boolean(t.execRef) && (!t.execTries.length || (['cancelada', 'deshecha'].includes(t.execState ?? '') && !t.execTries.at(-1)!.startsWith('c:')));

/** Qué se pidió, sin lo que cambia solo (el contexto del negocio). */
export function huellaDe(receta: string, input: Record<string, unknown>): string {
  const { contexto: _c, verAntes: _v, piloto: _p, soloPruebas: _s, ...fijo } = input;
  const orden = (x: unknown): unknown => (Array.isArray(x) ? x.map(orden) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, orden(v)])) : x);
  return createHash('sha1').update(JSON.stringify([receta, orden(fijo)])).digest('hex').slice(0, 16);
}
/** Caducó sin que nadie lo mirara: se puede preparar una vez más. La segunda ya cuenta como intentado. */
export function trasCaducar(tries: string[]): string[] {
  const ultima = tries.at(-1);
  const antes = tries.filter((t) => t.startsWith('c:')).map((t) => t.slice(2));
  return !ultima || ultima.startsWith('c:') || yaPedido(antes, ultima) ? tries : [...tries.slice(0, -1), `c:${ultima}`];
}
