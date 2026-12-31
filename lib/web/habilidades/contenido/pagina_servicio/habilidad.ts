import 'server-only';

import { borradorBien, encargoDe, entradasNuevas, escribirPagina, MAX_NUEVAS_MES, muestrasDe, nuevasEsteMes, SIN_PAGINA, todoLoQueHay, TOPE_MES, yaExiste } from '@/lib/web/habilidades/comun/pagina-nueva';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { escribirServicio, repasar } from '@/lib/web/runs/ia';

export const pagina_servicio: Receta = {
  key: 'pagina_servicio',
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
    const encargo = encargoDe(e.datos);
    const todas = await todoLoQueHay(ctx);
    const ya = yaExiste(ctx, encargo.tema, todas);
    if (ya) return ya;
    if ((await nuevasEsteMes(ctx)).length >= MAX_NUEVAS_MES) return TOPE_MES;
    const publicadas = todas.filter((c) => c.estado === 'publish');
    const muestras = await muestrasDe(ctx, encargo.tema, publicadas);
    return escribirPagina(ctx, { habilidad: 'pagina_servicio', encargo, escribir: escribirServicio, repasar, publicadas, muestras });
  },
  comprobar: SIN_PAGINA,
  borrador: borradorBien
};
