import 'server-only';

import { norm, ruta, textoDe, txt } from '@/lib/web/habilidades/comun';
import { borradorBien, encargoDe, entradasNuevas, escribirPagina, MAX_NUEVAS_MES, muestrasDe, nuevasEsteMes, SIN_PAGINA, textoPagina, todoLoQueHay, TOPE_MES, yaExiste } from '@/lib/web/habilidades/comun/pagina-nueva';
import type { Ctx, Receta } from '@/lib/web/habilidades/tipos';
import { escribirZona, repasar } from '@/lib/web/runs/ia';
import { leer, type Contenido } from '@/lib/web/runs/protocolo';
import { palabrasClave, raiz } from '@/lib/web/runs/rules';

/** Con más de esto, es la de otra zona con el nombre cambiado. */
export const REPETIDO_MAX = 0.3;
const nombra = (texto: string, zona: string) => ` ${norm(texto).replace(/[^\p{L}\p{N}]+/gu, ' ')} `.includes(` ${norm(zona).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `);
/** El local de la ficha que está en esa zona. La zona de servicio no cuenta: no dice nada propio de allí. */
export function localEn(conocido: string, zona: string): string | null {
  try {
    const locales = (JSON.parse(conocido) as unknown[]).at(-1);
    const l = Array.isArray(locales) ? locales.find((x): x is string => typeof x === 'string' && nombra(x, zona)) : null;
    return l ? `El negocio tiene un local allí: ${l}` : null;
  } catch {
    return null;
  }
}
const TRABAJO = /\/(proyecto|trabajo|caso|obra|portfolio|realiza|cliente|projecte|treball)/i;
/** Un trabajo hecho allí que la web ya cuenta. */
async function trabajoEn(ctx: Ctx, zona: string, publicadas: Contenido[]): Promise<string | null> {
  const c = publicadas.find((x) => (TRABAJO.test(ruta(x.url)) || x.objeto.subtipo === 'project') && nombra(`${x.titulo} ${ruta(x.url)}`, zona));
  return c ? `Un trabajo hecho allí, contado en ${ruta(c.url)}: ${textoDe(await leer(ctx.http, ctx.sitio, c.objeto)).slice(0, 1500)}` : null;
}

export const pagina_zona: Receta = {
  key: 'pagina_zona',
  area: 'contenido',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'alto',
  accion: 'Crear la página en borrador',
  necesita: ['contenido.crear', 'meta'],
  antes: true,
  sigueViva: false,
  entradas: (i) => entradasNuevas(i.nuevas),
  planificar: async (ctx, e) => {
    const zona = txt(e.datos.zona, 120);
    if (!zona) return { tipo: 'manual', motivo: 'El encargo no dice de qué zona es la página.' };
    const encargo = encargoDe(e.datos);
    const todas = await todoLoQueHay(ctx);
    const ya = yaExiste(ctx, encargo.tema, todas);
    if (ya) return ya;
    const publicadas = todas.filter((c) => c.estado === 'publish');
    const propio = [encargo.dato, localEn(ctx.conocido, zona), ctx.nota].filter(Boolean).join('\n');
    const dato = [propio, await trabajoEn(ctx, zona, publicadas)].filter(Boolean).join('\n');
    if (!dato) return { tipo: 'manual', elige: true, motivo: `Falta un dato propio de ${zona}: un trabajo hecho, un cliente, un local o lo que tardáis en llegar.` };
    const nuevas = await nuevasEsteMes(ctx);
    if (nuevas.length >= MAX_NUEVAS_MES) return TOPE_MES;
    const muestras = await muestrasDe(ctx, encargo.tema, publicadas);
    // Las demás de ese servicio, también las que esperan en borrador: son las que se podrían repetir.
    const servicio = new Set(palabrasClave(encargo.tema).filter((w) => !palabrasClave(zona).includes(w)).map(raiz));
    const hermanas = todas.filter((c) => ruta(c.url) !== '/' && !muestras.some((m) => m.url === c.url) && palabrasClave(c.titulo).some((w) => servicio.has(raiz(w)))).slice(0, 12);
    const textos = [...muestras.map((m) => textoDe(m.pagina)), ...nuevas];
    for (const h of hermanas) textos.push(textoDe(await leer(ctx.http, ctx.sitio, h.objeto)));
    const otrasZonas = [...muestras.map((m) => m.pagina.titulo), ...hermanas.map((h) => h.titulo)].flatMap((t) => palabrasClave(t).filter((w) => !servicio.has(raiz(w))));
    const propias = [...new Set(palabrasClave(dato))].filter((w) => w.length > 3 && !servicio.has(raiz(w)) && !palabrasClave(zona).includes(w));
    return escribirPagina(ctx, {
      habilidad: 'pagina_zona', encargo: { ...encargo, dato }, propio, escribir: escribirZona, repasar, publicadas, muestras,
      comparar: { textos, tapar: [zona, ...otrasZonas], max: REPETIDO_MAX },
      exige: (p) => {
        const t = `${p.titulo} ${textoPagina(p)}`;
        if (!nombra(t, zona)) return `no habla de ${zona}`;
        const w = new Set(palabrasClave(t).map(raiz));
        return propias.filter((x) => w.has(raiz(x))).length >= Math.min(2, propias.length) ? null : `no cuenta el dato propio de ${zona}`;
      },
      vistas: [{ etiqueta: `Lo propio de ${zona}`, antes: null, despues: dato.slice(0, 400), eco: true }]
    });
  },
  comprobar: SIN_PAGINA,
  borrador: borradorBien
};
