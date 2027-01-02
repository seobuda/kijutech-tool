// SEO · quién hace cada tipo de trabajo (30 dic 2026; protocolo «Brain ejecuta y comprueba, la persona revisa»). PURO.
// Ningún tipo de trabajo puede faltar aquí: tests/seo-ejecutor.test.ts falla. «persona» lleva siempre su motivo, para que se
// vea qué falta por automatizar y por qué.
import { FOUNDATIONS } from '@/lib/seo/estrategia/caso-rules';
import type { TaskOrigin } from '@/lib/seo/tareas/rules';

export const MEDIR_CONTACTOS = FOUNDATIONS['cimientos:contactos'].title;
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
  // Todavía en pruebas: en las webs de clientes salen «a mano» hasta que su habilidad esté probada.
  redireccion_corregida: brain('cadenas'),
  canonical_corregido: brain('canonical'),
  indexacion_corregida: brain('indexacion'),
  sitemap_corregido: brain('mapa_sitio'),
  corregir_soft_404: brain('soft404'),
  enlaces_externos_corregidos: brain('salientes'),
  schema_negocio: brain('negocio'),
  schema_servicio: brain('servicio'),
  schema_producto: brain('producto'),
  respuesta_directa: brain('respuesta'),
  nueva_landing_servicio: brain('pagina_servicio'),
  nueva_pagina_tema: brain('pagina_servicio'),
  pagina_demanda: brain('pagina_servicio'),
  nueva_landing_zona: brain('pagina_zona'),
  pagina_zona: brain('pagina_zona'),
  canibalizacion_resuelta: brain('unir'),
  contenido_duplicado: brain('unir'),
  unificar_o_diferenciar: brain('unir'),
  redirigir_pagina: brain('redirigir'),
  retirar_pagina: brain('retirar'),
  contenido_ampliado: brain('mejorar'),
  restos_ia: brain('restos'),
  contenido_actualizado: brain('mejorar'),
  reforzar_pagina_tema: brain('mejorar'),
  optimizar_al_alcance: brain('mejorar'),
  // Se pueden automatizar más adelante
  schema_limpieza: luego('Lo pone otro plugin de la web: hay que apagarlo allí.'),
  nap_coherente: brain('contacto'),
  nap_antiguo_corregido: persona(FUERA),
  idiomas_corregidos: luego('Depende del plugin de idiomas de cada web.'),
  idiomas_unidos: brain('hreflang'),
  paginas_traducidas: brain('traducir'),
  imagenes_optimizadas: brain('imagenes'),
  recuperar_mapa: luego('Hay que volver a poner el mapa donde estaba.'),
  recuperar_pagina: brain('recuperar'),
  contenido_nuevo: luego('Tiene su propio camino en Artículos.'),
  arquitectura: luego('Cambia el menú de toda la web.'),
  // Diagnóstico de las webs conectadas
  telefono_pulsable: brain('telefono'),
  coletilla_titulos: brain('coletilla'),
  h1_comentarios: brain('comentarios'),
  anio_quitado: brain('al_dia'),
  botones_arreglados: brain('botones'),
  paginas_ocultas: brain('ocultar'),
  llamada_accion: brain('llamada'),
  accesibilidad_web: brain('nombres'),
  imagen_principal: brain('imagen_principal'),
  pie_corregido: brain('pie'),
  actualizar_web: brain('actualizar'),
  menu_web: brain('menu'),
  migas_web: brain('migas'),
  contactos_medidos: brain('medir_contactos'),
  boton_contacto: brain('boton_contacto'),
  categoria_presentada: brain('categoria'),
  producto_descrito: brain('ficha_producto'),
  producto_agotado: brain('agotados'),
  datos_marcados: persona('Depende del plugin o del tema que escribe esos datos.'),
  repasar_cambio: persona('Deshacer o mejorar lo decide quien conoce al cliente.'),
  datos_producto_google: persona('Depende del plugin que escribe esos datos y de los impuestos de la tienda.'),
  datos_tienda: persona('Qué dato es el bueno lo sabe el cliente.'),
  formulario_arreglado: luego('Hay que mirar el plugin de formularios y enviar una prueba.'),
  avisos_contacto: persona('La dirección la confirma el cliente y el correo se configura en WordPress.'),
  robots_corregido: persona('Se cambia en el robots.txt, desde el plugin de SEO o el alojamiento.'),
  legal_web: persona('Los textos legales los da el cliente o quien le lleva lo legal.'),
  medicion_web: persona('Se configura en las cuentas de Google y en el aviso de cookies.'),
  mantenimiento_web: persona(SERVIDOR),
  // Las hace una persona
  https: persona(SERVIDOR),
  limpiar_hackeo: persona('Una web atacada la limpia una persona con una copia de seguridad delante.'),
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
  solape: persona('Brain todavía no sabe separar dos páginas que se parecen.'),
  articulo: persona('Tiene su propio camino en Artículos.'),
  novedad: persona('Es leer una novedad de Google y decidir.'),
  ensayo: persona('Es una prueba que se sigue a mano.')
};
/** `clave`: un solape que una persona decidió unir ya lo puede hacer Brain; separar dos páginas, todavía no. */
export function ejecutorDe(origin: string, technique: string | null | undefined, clave = '', titulo = ''): Ejecutor {
  // Nace de la estrategia, sin aviso de la web: Brain apunta los contactos y en Analytics los marca una persona.
  if (origin === 'plan' && titulo === MEDIR_CONTACTOS) return brain('medir_contactos');
  if (origin === 'solape' && clave.endsWith(':unir')) return brain('unir');
  if (origin !== 'plan' && origin !== 'hallazgo') return EJECUTOR_ORIGEN[origin as keyof typeof EJECUTOR_ORIGEN] ?? persona('Es un encargo a medida.');
  return EJECUTOR[technique ?? 'otra'] ?? EJECUTOR.otra;
}
