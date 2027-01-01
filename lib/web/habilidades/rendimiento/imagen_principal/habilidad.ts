import 'server-only';

import { abrir, filas, txt, web } from '@/lib/web/habilidades/comun';
import { simular } from '@/lib/web/habilidades/comun/plantillas';
import { claveImagen, imagenesVistas } from '@/lib/web/habilidades/comun/vista';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { mirarPagina } from '@/lib/web/diagnostico/reglas';

export const imagen_principal: Receta = {
  key: 'imagen_principal',
  area: 'rendimiento',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'codigo',
  accion: 'Cargar antes la imagen principal',
  necesita: ['imagen.carga'],
  antes: false, aspecto: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Imagen principal', datos: {} })),
  planificar: async (ctx, e) => {
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const html = await ctx.publica(e.url);
    if (html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver sus imágenes.' };
    // La del encargo puede haber cambiado: manda la que se ve hoy.
    const src = mirarPagina(html).imagenTarde;
    if (!src) return { tipo: 'ya', motivo: 'La imagen principal ya carga la primera.' };
    const clave = claveImagen(src, e.url);
    const img = clave ? a.pagina.imagenes.find((x) => claveImagen(x.src, a.pagina.url) === clave) : null;
    const delTema = { tipo: 'manual' as const, motivo: 'Esa imagen la pone el tema o un plugin de velocidad: cámbialo en sus ajustes.' };
    if (!img) return delTema;
    const ops = [{ op: 'imagen.carga', ref: img.ref, hash: img.hash, carga: 'normal', prioridad: 'alta' }];
    if ('no' in (await simular(ctx, a.pagina.objeto, ops))) return delTema;
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: a.pagina.objeto, ops }],
      vista: [{ etiqueta: 'Imagen principal', antes: 'Espera a que cargue lo demás', despues: 'Carga la primera', contexto: clave!.split('/').pop() }],
      espera: { clave }
    };
  },
  comprobar: (p, espera, url) => {
    const suya = imagenesVistas(p.html ?? '', url).find((x) => x.clave === espera.clave);
    if (!suya) return 'La imagen principal no se ve en la página.';
    return suya.tarde || !suya.prioritaria ? 'La imagen principal sigue cargando tarde: puede cambiarla un plugin de velocidad.' : null;
  }
};
