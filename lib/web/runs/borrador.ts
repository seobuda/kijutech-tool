import 'server-only';

// Módulo Web · trabajos que crean una página en borrador (31 dic 2026). La página no existe hasta que se crea y nadie la ve
// hasta que una persona la publica: lo que sigue se hace sobre lo recién creado y se comprueba leyéndolo en WordPress.
import type { ConnectorSite } from '@/lib/web/connector';
import type { HttpFn } from '@/lib/web/http';
import type { Peticion, Receta } from '@/lib/web/habilidades/tipos';
import { ConectorError, leer, type Cambio, type Objeto, type Op } from '@/lib/web/runs/protocolo';

export const creado = (hechos: Cambio[]): Objeto | null => hechos.findLast((c) => c.op === 'contenido.crear')?.objeto ?? null;
/** Una petición `nuevo` va contra lo que creó la anterior. Repetirla es seguro: la clave es la misma y el plugin no escribe dos veces. */
export async function sobreNuevo(http: HttpFn, sitio: ConnectorSite, pet: Peticion, hechos: Cambio[]): Promise<Peticion> {
  if (!pet.nuevo) return pet;
  const objeto = creado(hechos);
  if (!objeto) throw new ConectorError(500, 'kiju_no_objeto', 'WordPress no ha dicho qué página ha creado.');
  const p = await leer(http, sitio, objeto);
  return { objeto, ops: pet.ops.map((o) => (o.op === 'meta' ? { ...o, hash: p.meta.hash } : o)) };
}
/** Los enlaces de una petición `busca`, por su contenido: quitar uno cambia la posición de los que van detrás. */
export function enSuSitio(ops: Op[], enlaces: { ref: string; hash: string }[]): Op[] {
  const usados = new Set<string>();
  return ops.map((o) => {
    if (o.op !== 'enlace.editar') return o;
    const iguales = enlaces.filter((l) => l.hash === o.hash && !usados.has(l.ref));
    const suyo = iguales.find((l) => l.ref === o.ref) ?? iguales[0];
    if (!suyo) return o;
    usados.add(suyo.ref);
    return { ...o, ref: suyo.ref };
  });
}
export const alEscribir = async (http: HttpFn, sitio: ConnectorSite, pet: Peticion, hechos: Cambio[]): Promise<Peticion> =>
  pet.busca && pet.objeto ? { objeto: pet.objeto, ops: enSuSitio(pet.ops, (await leer(http, sitio, pet.objeto)).enlaces) } : sobreNuevo(http, sitio, pet, hechos);
/** Dónde se mira y se publica el borrador. Null si no se creó o ya se quitó. */
export function enWordPress(domain: string, hechos: (Cambio & { deshecho?: unknown })[]): string | null {
  const id = creado(hechos.filter((c) => !c.deshecho))?.id;
  return id ? `https://${domain}/wp-admin/post.php?post=${id}&action=edit` : null;
}
/** Null: el borrador está como se pidió. */
export async function mirarBorrador(http: HttpFn, sitio: ConnectorSite, receta: Pick<Receta, 'borrador'>, hechos: Cambio[], espera: Record<string, unknown>): Promise<string | null> {
  const objeto = creado(hechos);
  return objeto ? receta.borrador!(await leer(http, sitio, objeto), espera) : 'WordPress no ha dicho qué página ha creado.';
}
