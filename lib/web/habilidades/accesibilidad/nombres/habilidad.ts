import 'server-only';

import { abrirTextos, filas, norm, txt, web } from '@/lib/web/habilidades/comun';
import { nombreDeDestino } from '@/lib/web/habilidades/comun/destinos';
import { admitidos, plantillas, PLUGIN_ANTIGUO, portadaDe } from '@/lib/web/habilidades/comun/plantillas';
import { fotoDe } from '@/lib/web/habilidades/comun/foto';
import { claveEnlace, enlacesVistos, fotosMudas, soloCuerpo } from '@/lib/web/habilidades/comun/vista';
import type { Receta, Vista } from '@/lib/web/habilidades/tipos';
import { mirarPagina } from '@/lib/web/diagnostico/reglas';
import type { Leido } from '@/lib/web/runs/protocolo';
import { decodificar } from '@/lib/web/runs/rules';

const mudos = (html: string, url: string) => {
  const n = new Map<string, number>();
  const vistos = enlacesVistos(html, url);
  const conNombre = new Set(vistos.filter((l) => l.nombre && !l.oculto).map((l) => l.clave));
  for (const l of vistos) if (!l.nombre && !l.oculto && !(l.saltado && conNombre.has(l.clave))) n.set(l.clave, (n.get(l.clave) ?? 0) + 1);
  return n;
};
/** Cómo se llama la web: es lo que dice su logotipo. */
const suNombre = (html: string): string | null => { const m = /<meta\b[^>]*property=["']og:site_name["'][^>]*>/i.exec(html)?.[0]; const t = m && decodificar(/\bcontent=(["'])(.*?)\1/i.exec(m)?.[2] ?? '').trim(); return t && t.length <= 80 ? t : null; };
export const nombres: Receta = {
  key: 'nombres',
  area: 'accesibilidad',
  version: 2,
  fase: 'probada',
  estreno: true,
  piensa: 'codigo',
  accion: 'Poner nombre a los botones',
  necesita: ['enlace.editar'],
  antes: false,
  sigueViva: true,
  entradas: (i) => {
    const portada = i.plantilla ? portadaDe(i) : null;
    return [
      ...(portada ? [{ url: portada, clave: 'plantilla', etiqueta: 'Botones de la cabecera y el pie', datos: { plantilla: true } }] : []),
      ...filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Botones sin nombre', datos: { conPlantilla: Boolean(portada) } }))
    ];
  },
  planificar: async (ctx, e) => {
    let sitios: Leido[];
    let html: string | null;
    if (e.datos.plantilla === true) {
      const ps = await plantillas(ctx, ['cabecera', 'pie', 'lateral', 'otra']);
      if (!ps) return { tipo: 'manual', motivo: PLUGIN_ANTIGUO };
      sitios = ps;
      html = await ctx.publica(e.url);
    } else {
      const a = await abrirTextos(ctx, e.url);
      if ('plan' in a) return a.plan;
      sitios = [a.pagina];
      html = a.html;
    }
    if (html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver sus botones.' };
    const total = mirarPagina(html).sinNombre;
    if (!total) return { tipo: 'ya', motivo: 'Todos los botones tienen nombre.' };
    const quedan = mudos(html, e.url);
    const cuantos = () => [...quedan.values()].reduce((n, x) => n + x, 0);
    const habia = cuantos();
    // WordPress no dice si un icono ya tiene nombre: si hay otro igual que sí lo tiene, no se sabe cuál es cuál.
    const conNombre = new Set(enlacesVistos(html, e.url).filter((l) => l.nombre && !l.texto).map((l) => l.clave));
    const idioma = /<html[^>]*\blang=["']?([a-z]{2})/i.exec(html)?.[1].toLowerCase() ?? 'es';
    const peticiones = [];
    const vista: Vista[] = [];
    const puestos = new Set<string>();
    for (const p of sitios) {
      const suyos = p.enlaces.filter((l) => !norm(l.texto)).map((l) => ({ l, clave: claveEnlace(l.url, e.url) })).filter((x) => quedan.has(x.clave) && !conNombre.has(x.clave));
      const ops = await admitidos(ctx, p.objeto, suyos.flatMap(({ l, clave }) => { const aria = nombreDeDestino(clave, ctx.origen, idioma); return aria ? [{ op: 'enlace.editar', ref: l.ref, hash: l.hash, aria }] : []; }));
      if (!ops.length) continue;
      peticiones.push({ objeto: p.objeto, ops });
      for (const o of ops) {
        const { l, clave } = suyos.find((x) => x.l.ref === o.ref)!;
        quedan.set(clave, Math.max(0, quedan.get(clave)! - 1));
        puestos.add(clave);
        vista.push({ etiqueta: 'Nombre del icono', antes: null, despues: String(o.aria), contexto: `Lleva a ${l.url.slice(0, 120)}` });
      }
    }
    // El logotipo suele ser una foto de la biblioteca: se le pone texto allí y queda bien en toda la web.
    const marca = e.datos.plantilla === true && ctx.puede('imagen.alt') ? suNombre(html) : null;
    const inicio = claveEnlace('/', ctx.origen);
    const logos = marca && !puestos.has(inicio) && quedan.get(inicio) ? fotosMudas(html, e.url).filter((f) => f.enlace === inicio) : [];
    for (const id of new Set(logos.map((f) => f.id))) {
      const im = await fotoDe(ctx, id);
      if (!im || im.alt.trim()) continue;
      peticiones.push({ objeto: { tipo: 'medio', id }, ops: [{ op: 'imagen.alt', ref: im.ref, hash: im.hash, alt: marca! }] });
      quedan.set(inicio, Math.max(0, quedan.get(inicio)! - logos.filter((f) => f.id === id).length));
      puestos.add(inicio);
      vista.push({ etiqueta: 'Texto del logotipo', antes: null, despues: marca!, contexto: 'Lleva a la portada.' });
    }
    if (!peticiones.length) return e.datos.conPlantilla && !mirarPagina(soloCuerpo(html)).sinNombre ? { tipo: 'omitir', motivo: 'Los botones son de la cabecera o el pie: se arreglan allí, en este mismo trabajo.' } : { tipo: 'manual', motivo: 'No está claro qué hace cada icono, o los pone el tema: ponles nombre en WordPress.' };
    const resto = total - (habia - cuantos());
    return {
      tipo: 'cambiar',
      peticiones,
      vista,
      // En una página se ven también los de la cabecera y el pie: solo se cuentan los suyos.
      dudoso: resto > 0 && e.datos.plantilla === true ? `${resto === 1 ? 'Queda un botón' : `Quedan ${resto} botones`} sin nombre: Brain no sabe qué hacen.` : null,
      espera: { quedan: [...puestos].map((c) => [c, quedan.get(c)!]) }
    };
  },
  comprobar: (p, espera, url) => {
    if (!p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    const hay = mudos(p.html, url);
    return (espera.quedan as [string, number][]).every(([c, n]) => (hay.get(c) ?? 0) <= n) ? null : 'El botón sigue saliendo sin nombre.';
  }
};
