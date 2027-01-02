import 'server-only';

// Módulo Web · puerta única a lo que decide la IA en las habilidades. Cada una tiene lo suyo en su carpeta; las pruebas
// simulan este archivo para no gastar.
export { repasar, type ConCoste, type Pieza, type QuienPide, type Repaso } from '@/lib/web/habilidades/ia';
export { describirImagenes } from '@/lib/web/habilidades/accesibilidad/alt/ia';
export { quitarAnio, type TextoFechado } from '@/lib/web/habilidades/contenido/al_dia/ia';
export { escribirMeta } from '@/lib/web/habilidades/contenido/meta/ia';
export { proponerMejoras } from '@/lib/web/habilidades/contenido/mejorar/ia';
export { proponerAnclas, type AnclaPedida } from '@/lib/web/habilidades/enlaces_internos/anclas/ia';
export { elegirSitio, type SitioEnlace } from '@/lib/web/habilidades/enlaces_internos/enlaces/ia';
export { escribirAterrizaje } from '@/lib/web/habilidades/campanas/aterrizaje/ia';
export { escribirServicio } from '@/lib/web/habilidades/contenido/pagina_servicio/ia';
export { escribirZona } from '@/lib/web/habilidades/contenido/pagina_zona/ia';
export { elegirQuePasar } from '@/lib/web/habilidades/contenido/unir/ia';
export { escribirRespuesta } from '@/lib/web/habilidades/geo/respuesta/ia';
export { ordenarMenu, type MenuPedido } from '@/lib/web/habilidades/estructura/menu/ia';
export { escribirCategoria, type CategoriaPedida } from '@/lib/web/habilidades/tienda/categoria/ia';
export { escribirFicha, type FichaPedida } from '@/lib/web/habilidades/tienda/ficha_producto/ia';
export { escribirLlamada, type Llamada } from '@/lib/web/habilidades/conversion/llamada/ia';
export { escribirSeccion } from '@/lib/web/habilidades/diseno/seccion/ia';
export { ordenarFichas, type TipoFicha } from '@/lib/web/habilidades/marca/equipo_casos/ia';
export { traducirTextos, type TextoPedido, type TraduccionPedida } from '@/lib/web/habilidades/idiomas/traducir/ia';
