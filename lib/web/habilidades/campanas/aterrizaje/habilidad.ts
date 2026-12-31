import 'server-only';

import { filas, txt } from '@/lib/web/habilidades/comun';
import { borradorBien, slugDe, escribirPagina, muestrasDe, SIN_PAGINA, todoLoQueHay } from '@/lib/web/habilidades/comun/pagina-nueva';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { escribirAterrizaje, repasar } from '@/lib/web/runs/ia';

const palabrasDe = (v: unknown) => (Array.isArray(v) ? v.map((x) => txt(x, 200)).filter(Boolean).slice(0, 20) : []);

export const aterrizaje: Receta = {
  key: 'aterrizaje',
  area: 'campanas',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'alto',
  accion: 'Crear la página en borrador',
  necesita: ['contenido.crear', 'meta'],
  antes: true,
  sigueViva: false,
  // «campanas»: [{ nombre?, anuncia, publico?, palabras?: [], oferta? }]
  entradas: (i) => filas(i.campanas).map((c) => { const anuncia = txt(c.anuncia, 160); const nombre = txt(c.nombre, 160) || anuncia || 'campaña sin nombre'; return { url: '', clave: `campana:${slugDe(nombre)}`, etiqueta: `Página para la campaña: ${nombre}`, datos: { anuncia, publico: txt(c.publico, 500), palabras: palabrasDe(c.palabras), oferta: txt(c.oferta, 500) } }; }),
  planificar: async (ctx, e) => {
    const anuncia = txt(e.datos.anuncia, 160);
    if (!anuncia) return { tipo: 'manual', motivo: 'El encargo no dice qué se anuncia.' };
    const palabras = palabrasDe(e.datos.palabras);
    const [publico, oferta] = [txt(e.datos.publico, 500), txt(e.datos.oferta, 500)];
    const publicadas = (await todoLoQueHay(ctx)).filter((c) => c.estado === 'publish');
    const muestras = await muestrasDe(ctx, anuncia, publicadas);
    return escribirPagina(ctx, {
      habilidad: 'aterrizaje', escribir: escribirAterrizaje, repasar, publicadas, muestras, noindex: true,
      encargo: { tema: anuncia, busqueda: palabras[0] ?? null, busquedas: palabras, detalle: publico ? `A quién se dirige: ${publico}` : '', dato: oferta || null },
      vistas: [{ etiqueta: 'En la web', antes: null, despues: 'No sale en Google. El menú se queda: Brain todavía no sabe quitarlo.' }]
    });
  },
  comprobar: SIN_PAGINA,
  borrador: borradorBien
};
