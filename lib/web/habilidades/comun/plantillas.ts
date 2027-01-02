import 'server-only';

// Módulo Web · lo que se ve en toda la web (cabecera, pie y laterales) y el ensayo de un cambio antes de proponerlo.
import { direccion, filas, txt, web } from '@/lib/web/habilidades/comun';
import type { Ctx } from '@/lib/web/habilidades/tipos';
import { ConectorError, leer, llamar, operar, type Leido, type Objeto, type Op, type Resultado } from '@/lib/web/runs/protocolo';
import { mismaUrl } from '@/lib/web/runs/rules';

/** La portada, para lo que se ve en toda la web. Sin una dirección en el encargo no se puede comprobar, así que no se empieza. */
export function portadaDe(input: Record<string, unknown>): string | null {
  const u = [txt(input.url), ...filas(input.pages).map((p) => txt(p.url))].find(web);
  return u ? `${new URL(u).origin}/` : null;
}
export type Zona = 'cabecera' | 'cuerpo' | 'pie' | 'lateral' | 'otra';
type Fila = { objeto: Objeto; nombre: string; zona: Zona; editable: boolean };
export type Plantilla = Leido & { zona: Zona };
/** Las plantillas publicadas que se pueden cambiar. Null: el plugin de esa web es antiguo y no las enseña. */
export async function plantillas(ctx: Ctx, zonas: Zona[]): Promise<Plantilla[] | null> {
  let filas: Fila[];
  try {
    filas = (await llamar<{ plantillas: Fila[] }>(ctx.http, ctx.sitio, '/estructura', {})).plantillas;
  } catch (e) {
    if (e instanceof ConectorError && e.code === 'rest_no_route') return null;
    throw e;
  }
  const out: Plantilla[] = [];
  for (const f of filas.filter((x) => x.editable && zonas.includes(x.zona)).slice(0, 40)) {
    const p = await leer(ctx.http, ctx.sitio, f.objeto);
    if (p.estado === 'publish' && p.editable !== false) out.push({ ...p, zona: f.zona });
  }
  return out;
}
export const PLUGIN_ANTIGUO = 'El plugin de Brain de esta web es antiguo y no llega a la cabecera ni al pie: actualízalo.';

export const ZONA: Record<Zona, string> = { cabecera: 'la cabecera', cuerpo: 'una plantilla', pie: 'el pie', lateral: 'el lateral', otra: 'una plantilla' };
/** Por `sitio`, que se crea nuevo en cada tramo. Nunca por `http`: es la misma función para todas las webs. */
const LEIDAS = new WeakMap<object, ReturnType<typeof plantillas>>();
/** Los enlaces a esas direcciones que están en la cabecera, el pie o el lateral: salen en todas las páginas y se arreglan una vez. */
export async function enlacesFijos(ctx: Ctx, hacia: string[]) {
  if (!ctx.puede('enlace.editar')) return [];
  // Una lectura por tramo: con veinte direcciones serían cientos de peticiones iguales.
  const suyas = LEIDAS.get(ctx.sitio) ?? plantillas(ctx, ['cabecera', 'pie', 'lateral', 'otra']);
  LEIDAS.set(ctx.sitio, suyas);
  // Si no se pueden leer, se sigue sin ellas.
  const ps = (await suyas.catch((err: unknown) => { if (err instanceof ConectorError && !err.red && err.status !== 401) return null; LEIDAS.delete(ctx.sitio); throw err; })) ?? [];
  return ps.flatMap((p) => {
    const suyos = p.enlaces.flatMap((l) => { const x = direccion(l.url, ctx.origen); const vieja = x && hacia.find((u) => mismaUrl(x, u)); return vieja ? [{ l, vieja }] : []; }).slice(0, 50);
    return suyos.length ? [{ objeto: p.objeto, zona: ZONA[p.zona], suyos }] : [];
  });
}

const RECHAZOS = new Set(['kiju_valor', 'kiju_no_editable', 'kiju_sin_capacidad', 'kiju_no_encontrado']);
/** Pide el cambio sin escribir nada. Si WordPress no lo admite, devuelve su código. */
export async function simular(ctx: Ctx, objeto: Objeto | null, ops: Op[]): Promise<{ hecho: Resultado } | { no: string }> {
  try {
    return { hecho: await operar(ctx.http, ctx.sitio, 'ensayo', objeto, ops, true) };
  } catch (e) {
    if (e instanceof ConectorError && RECHAZOS.has(e.code ?? '')) return { no: e.code! };
    throw e;
  }
}
/** Los cambios que esa web admite. Uno que no vale (un módulo de Divi, por ejemplo) no puede tumbar a los demás. */
export async function admitidos(ctx: Ctx, objeto: Objeto, ops: Op[]): Promise<Op[]> {
  if (!ops.length || 'hecho' in (await simular(ctx, objeto, ops))) return ops;
  const out: Op[] = [];
  if (ops.length > 1) for (const op of ops) if ('hecho' in (await simular(ctx, objeto, [op]))) out.push(op);
  return out;
}
