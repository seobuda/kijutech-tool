// SEO · quién hace cada tipo de trabajo (30 dic 2026; protocolo «Brain ejecuta y comprueba, la persona revisa»). PURO.
// Ningún tipo de trabajo puede faltar aquí: tests/seo-ejecutor.test.ts falla. «persona» lleva siempre su motivo, para que se
// vea qué falta por automatizar y por qué.
import type { TaskOrigin } from '@/lib/seo/tareas/rules';

export type Ejecutor = { quien: 'brain'; receta: string } | { quien: 'persona'; motivo: string; /** Se puede llegar a automatizar. */ pendiente?: boolean };
const brain = (receta: string): Ejecutor => ({ quien: 'brain', receta });
const luego = (motivo: string): Ejecutor => ({ quien: 'persona', motivo, pendiente: true });
const persona = (motivo: string): Ejecutor => ({ quien: 'persona', motivo });

const SERVIDOR = 'Se arregla en el servidor o en el alojamiento, no en la página.';
const FUERA = 'Se hace fuera de la web, en otra empresa o en la ficha de Google.';
const TEMA = 'Depende del tema o de un plugin de la web: puede romper el diseño.';

export const EJECUTOR: Record<string, Ejecutor> = {
  // Lo hace Brain
  enlazado_interno: brain('enlaces'),
  quitar_nofollow_interno: brain('nofollow'),
  // Solo las que dan 404; los errores del servidor los sigue arreglando una persona.
  error_servidor_corregido: brain('rotas'),
  titulo_reescrito: brain('meta'),
  meta_descripcion: brain('meta'),
  encabezados: brain('encabezados'),
  imagenes_alt: brain('alt'),
  redirigir_pagina: brain('redirigir'),
  retirar_pagina: brain('retirar'),
  contenido_ampliado: brain('mejorar'),
  contenido_actualizado: brain('mejorar'),
  reforzar_pagina_tema: brain('mejorar'),
  optimizar_al_alcance: brain('mejorar'),
  // Se pueden automatizar más adelante
  redireccion_corregida: luego('Son redirecciones en cadena o en bucle y enlaces a direcciones antiguas: falta la receta.'),
  canonical_corregido: luego('El plugin ya sabe cambiarlo; falta decidir solo el destino correcto.'),
  indexacion_corregida: luego('Hay que decidir si la página debe salir en Google.'),
  corregir_soft_404: luego('Hay que decidir si la página se completa o se quita.'),
  enlaces_externos_corregidos: luego('Hay que elegir por qué enlace se cambia.'),
  schema_negocio: luego('El plugin ya sabe ponerlo; falta sacarlo de la ficha del cliente.'),
  schema_limpieza: luego('Lo pone otro plugin de la web: hay que apagarlo allí.'),
  nap_coherente: luego('Hay que cambiar el pie y las páginas de contacto.'),
  nap_antiguo_corregido: luego('Hay que cambiar el pie y las páginas de contacto.'),
  idiomas_corregidos: luego('Depende del plugin de idiomas de cada web.'),
  imagenes_optimizadas: luego('Hay que volver a subir las imágenes.'),
  recuperar_mapa: luego('Hay que volver a poner el mapa donde estaba.'),
  recuperar_pagina: luego('Hay que decidir qué versión se recupera.'),
  contenido_nuevo: luego('Tiene su propio camino en Artículos.'),
  pagina_demanda: luego('Crear páginas nuevas llega en la siguiente versión.'),
  pagina_zona: luego('Crear páginas nuevas llega en la siguiente versión.'),
  nueva_landing_servicio: luego('Crear páginas nuevas llega en la siguiente versión.'),
  nueva_landing_zona: luego('Crear páginas nuevas llega en la siguiente versión.'),
  nueva_pagina_tema: luego('Crear páginas nuevas llega en la siguiente versión.'),
  canibalizacion_resuelta: luego('Primero una persona decide qué página se queda.'),
  contenido_duplicado: luego('Primero una persona decide qué página se queda.'),
  unificar_o_diferenciar: luego('Primero una persona decide qué página se queda.'),
  arquitectura: luego('Cambia el menú de toda la web.'),
  // Las hace una persona
  https: persona(SERVIDOR),
  limpiar_hackeo: persona('Una web atacada la limpia una persona con una copia de seguridad delante.'),
  sitemap_corregido: persona(TEMA),
  velocidad: persona(TEMA),
  renderizado: persona(TEMA),
  adaptar_movil: persona(TEMA),
  quitar_staging: persona(SERVIDOR),
  un_plugin_seo: persona(TEMA),
  investigar_caida: persona('Es investigar, no cambiar la web.'),
  ficha_google: persona(FUERA),
  ficha_google_corregida: persona(FUERA),
  optimizar_ficha_zona: persona(FUERA),
  denunciar_spam: persona(FUERA),
  campana_resenas: persona(FUERA),
  respuesta_resenas: persona(FUERA),
  citaciones_locales: persona(FUERA),
  enlaces_externos: persona(FUERA),
  digital_pr: persona(FUERA),
  web_cambio: persona('Es un cambio a medida.'),
  otra: persona('Es un encargo a medida.')
};
/** Las tareas que no salen del plan. `plan` y `hallazgo` se miran por su técnica. */
export const EJECUTOR_ORIGEN: Record<Exclude<TaskOrigin, 'plan' | 'hallazgo'>, Ejecutor> = {
  enlaces: brain('enlaces'),
  solape: luego('Primero una persona decide qué página se queda.'),
  articulo: persona('Tiene su propio camino en Artículos.'),
  novedad: persona('Es leer una novedad de Google y decidir.'),
  ensayo: persona('Es una prueba que se sigue a mano.')
};
export function ejecutorDe(origin: string, technique: string | null | undefined): Ejecutor {
  if (origin !== 'plan' && origin !== 'hallazgo') return EJECUTOR_ORIGEN[origin as keyof typeof EJECUTOR_ORIGEN] ?? persona('Es un encargo a medida.');
  return EJECUTOR[technique ?? 'otra'] ?? EJECUTOR.otra;
}
