// SEO · piloto automático: reglas PURAS (1 ene 2027; docs/web/habilidades/PLAN-MARCA-ENTERA.md). Brain encarga solo lo que sabe
// hacer y siempre lo enseña antes: publicar es de una persona.
import { createHash } from 'node:crypto';

export const PILOTO = 'Piloto automático';
/** Lo que espera a una persona antes de preparar más, y lo que empieza en un día, por proyecto. */
export const MAX_ESPERANDO = 8;
export const MAX_DIA = 5;
/** Tareas que se miran en cada pasada: la primera que se pueda pedir es la que se pide. */
export const MAX_MIRADAS = 15;

/**
 * Trabajos que el piloto puede pedir. Fuera, hasta que se vea su aspecto o se compruebe el destino justo antes de publicar: menú,
 * pie, migas y llamada (diseño); redirigir, retirar, unir y actualizar (lo enseñado puede haber cambiado cuando se aprueba).
 */
export const LO_PIDE_EL_PILOTO: ReadonlySet<string> = new Set([
  'meta', 'encabezados', 'alt', 'enlaces', 'anclas', 'nofollow', 'cadenas', 'salientes', 'rotas', 'canonical', 'indexacion', 'soft404',
  'negocio', 'servicio', 'producto', 'hreflang', 'respuesta', 'mejorar', 'recuperar', 'telefono', 'contacto', 'nombres', 'imagenes',
  'imagen_principal', 'pagina_servicio', 'pagina_zona', 'traducir', 'categoria', 'ficha_producto', 'agotados', 'medir_contactos'
]);

/** Qué se pidió, sin lo que cambia solo (el contexto del negocio): lo mismo no se pide dos veces. */
export function huellaDe(receta: string, input: Record<string, unknown>): string {
  const { contexto: _c, verAntes: _v, piloto: _p, soloPruebas: _s, ...fijo } = input;
  const orden = (x: unknown): unknown => (Array.isArray(x) ? x.map(orden) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, orden(v)])) : x);
  return createHash('sha1').update(JSON.stringify([receta, orden(fijo)])).digest('hex').slice(0, 16);
}
/** Caducó sin que nadie lo mirara: se puede preparar una vez más. La segunda ya cuenta como intentado. */
export function trasCaducar(tries: string[]): string[] {
  const ultima = tries.at(-1);
  return !ultima || ultima.startsWith('c:') || tries.includes(`c:${ultima}`) ? tries : [...tries.slice(0, -1), `c:${ultima}`];
}
