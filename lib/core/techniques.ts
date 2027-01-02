// Núcleo: taxonomía de técnicas (Hito 1 SEO, 23 nov 2026; docs/DISENO-MODULO-SEO.md §7.3). PURO, sin imports.
// Cada intervención (encargo hecho) lleva una técnica de esta lista y la versión de la lista: así se puede medir qué
// funciona por técnica y por tipo de negocio. Si una técnica cambia de significado, se sube TAXONOMY_VERSION; nunca se
// reutiliza una clave para otra cosa. Las de Ads llegarán con su dominio.

export const TAXONOMY_VERSION = 1;

export type TechniqueDomain = 'seo' | 'ads' | 'web' | 'otro';
export type Technique = { key: string; domain: TechniqueDomain; label: string; /** Métrica que normalmente mueve (hipótesis por defecto). */ metric: string; windowDays: number };

export const TECHNIQUES: Technique[] = [
  // Técnico
  { key: 'error_servidor_corregido', domain: 'seo', label: 'Corregir errores de servidor o páginas rotas', metric: 'clics', windowDays: 28 },
  { key: 'redireccion_corregida', domain: 'seo', label: 'Corregir redirecciones y enlaces a redirecciones', metric: 'clics', windowDays: 42 },
  { key: 'canonical_corregido', domain: 'seo', label: 'Corregir etiquetas canonical', metric: 'impresiones', windowDays: 42 },
  { key: 'sitemap_corregido', domain: 'seo', label: 'Corregir o crear el sitemap', metric: 'impresiones', windowDays: 42 },
  { key: 'indexacion_corregida', domain: 'seo', label: 'Corregir indexación (noindex, páginas no rastreadas)', metric: 'impresiones', windowDays: 42 },
  { key: 'velocidad', domain: 'seo', label: 'Mejorar la velocidad del servidor o de la web', metric: 'clics', windowDays: 56 },
  { key: 'https', domain: 'seo', label: 'Pasar a HTTPS', metric: 'clics', windowDays: 56 },
  { key: 'renderizado', domain: 'seo', label: 'Contenido visible sin JavaScript', metric: 'impresiones', windowDays: 56 },
  // En la página
  { key: 'titulo_reescrito', domain: 'seo', label: 'Reescribir títulos', metric: 'ctr', windowDays: 28 },
  { key: 'meta_descripcion', domain: 'seo', label: 'Escribir meta descripciones', metric: 'ctr', windowDays: 28 },
  { key: 'encabezados', domain: 'seo', label: 'Ordenar encabezados (H1)', metric: 'posicion', windowDays: 42 },
  { key: 'contenido_ampliado', domain: 'seo', label: 'Ampliar contenido escaso', metric: 'impresiones', windowDays: 56 },
  { key: 'restos_ia', domain: 'seo', label: 'Quitar los restos de la IA', metric: 'impresiones', windowDays: 56 },
  { key: 'idiomas_corregidos', domain: 'seo', label: 'Corregir idiomas mal unidos', metric: 'impresiones', windowDays: 56 },
  { key: 'adaptar_movil', domain: 'seo', label: 'Adaptar la página al móvil', metric: 'impresiones', windowDays: 56 },
  { key: 'imagenes_optimizadas', domain: 'seo', label: 'Optimizar imágenes', metric: 'clics', windowDays: 56 },
  { key: 'enlaces_externos_corregidos', domain: 'seo', label: 'Arreglar enlaces rotos hacia otras webs', metric: 'impresiones', windowDays: 42 },
  { key: 'recuperar_mapa', domain: 'seo', label: 'Recuperar el puesto en el mapa de Google', metric: 'impresiones', windowDays: 42 },
  { key: 'ficha_google_corregida', domain: 'seo', label: 'Corregir la ficha de Google', metric: 'impresiones', windowDays: 28 },
  { key: 'campana_resenas', domain: 'seo', label: 'Campaña para conseguir reseñas', metric: 'impresiones', windowDays: 56 },
  { key: 'optimizar_ficha_zona', domain: 'seo', label: 'Mejorar la presencia en el mapa por zonas', metric: 'impresiones', windowDays: 56 },
  { key: 'denunciar_spam', domain: 'seo', label: 'Sugerir a Google la corrección de un competidor', metric: 'impresiones', windowDays: 42 },
  { key: 'investigar_caida', domain: 'seo', label: 'Investigar y frenar una caída de visitas', metric: 'clics', windowDays: 56 },
  { key: 'unificar_o_diferenciar', domain: 'seo', label: 'Unir o diferenciar dos páginas con la misma intención', metric: 'posicion', windowDays: 56 },
  { key: 'pagina_demanda', domain: 'seo', label: 'Página nueva para una demanda que la web no cubre', metric: 'impresiones', windowDays: 84 },
  { key: 'corregir_soft_404', domain: 'seo', label: 'Corregir soft 404 (que lo que no existe dé 404)', metric: 'impresiones', windowDays: 56 },
  { key: 'quitar_staging', domain: 'seo', label: 'Quitar restos de la web de pruebas', metric: 'impresiones', windowDays: 56 },
  { key: 'quitar_nofollow_interno', domain: 'seo', label: 'Quitar nofollow de enlaces internos', metric: 'impresiones', windowDays: 56 },
  { key: 'un_plugin_seo', domain: 'seo', label: 'Dejar un solo plugin de SEO', metric: 'impresiones', windowDays: 56 },
  { key: 'limpiar_hackeo', domain: 'seo', label: 'Limpiar una web hackeada', metric: 'impresiones', windowDays: 56 },
  { key: 'pagina_zona', domain: 'seo', label: 'Página de zona con contenido propio', metric: 'impresiones', windowDays: 70 },
  { key: 'nap_antiguo_corregido', domain: 'seo', label: 'Corregir teléfonos antiguos publicados', metric: 'impresiones', windowDays: 56 },
  { key: 'recuperar_pagina', domain: 'seo', label: 'Recuperar una página que pierde clics', metric: 'clics', windowDays: 56 },
  { key: 'canibalizacion_resuelta', domain: 'seo', label: 'Resolver una canibalización (una página por búsqueda)', metric: 'posicion', windowDays: 42 },
  { key: 'contenido_duplicado', domain: 'seo', label: 'Quitar o unificar contenido duplicado', metric: 'clics', windowDays: 56 },
  { key: 'imagenes_alt', domain: 'seo', label: 'Texto alternativo en imágenes', metric: 'impresiones', windowDays: 56 },
  { key: 'contenido_nuevo', domain: 'seo', label: 'Crear contenido nuevo', metric: 'impresiones', windowDays: 90 },
  { key: 'contenido_actualizado', domain: 'seo', label: 'Actualizar contenido existente', metric: 'clics', windowDays: 56 },
  { key: 'nueva_landing_servicio', domain: 'seo', label: 'Crear página por servicio', metric: 'impresiones', windowDays: 90 },
  { key: 'nueva_landing_zona', domain: 'seo', label: 'Crear página por zona', metric: 'impresiones', windowDays: 90 },
  // Oportunidades del mapa de palabras (26 nov 2026).
  { key: 'nueva_pagina_tema', domain: 'seo', label: 'Crear página para un tema que no tiene ninguna', metric: 'clics', windowDays: 90 },
  { key: 'reforzar_pagina_tema', domain: 'seo', label: 'Elegir y reforzar la página de un tema repartido', metric: 'clics', windowDays: 56 },
  { key: 'optimizar_al_alcance', domain: 'seo', label: 'Subir al top 3 búsquedas al alcance (posición 4-15)', metric: 'clics', windowDays: 42 },
  // Estructura
  { key: 'enlazado_interno', domain: 'seo', label: 'Mejorar el enlazado interno', metric: 'posicion', windowDays: 42 },
  { key: 'arquitectura', domain: 'seo', label: 'Reorganizar la arquitectura de la web', metric: 'clics', windowDays: 90 },
  // Quitar lo que sobra (30 dic 2026): no se mide en clics, se comprueba que la página ya no está.
  { key: 'retirar_pagina', domain: 'seo', label: 'Retirar una página que no aporta', metric: 'impresiones', windowDays: 56 },
  { key: 'redirigir_pagina', domain: 'seo', label: 'Redirigir una página a su equivalente', metric: 'impresiones', windowDays: 56 },
  // Datos estructurados
  { key: 'schema_negocio', domain: 'seo', label: 'Datos estructurados del negocio', metric: 'impresiones', windowDays: 56 },
  // Las propone el diagnóstico de las webs conectadas, la estrategia o una persona (31 dic 2026).
  { key: 'schema_servicio', domain: 'seo', label: 'Datos estructurados de los servicios', metric: 'impresiones', windowDays: 56 },
  { key: 'schema_producto', domain: 'seo', label: 'Datos estructurados de los productos', metric: 'ctr', windowDays: 56 },
  { key: 'respuesta_directa', domain: 'seo', label: 'Responder arriba de la página a lo que se busca', metric: 'impresiones', windowDays: 56 },
  { key: 'schema_limpieza', domain: 'seo', label: 'Quitar datos estructurados que no aportan', metric: 'impresiones', windowDays: 56 },
  // Local
  { key: 'ficha_google', domain: 'seo', label: 'Optimizar la ficha de Google', metric: 'impresiones', windowDays: 42 },
  { key: 'respuesta_resenas', domain: 'seo', label: 'Responder reseñas', metric: 'clics', windowDays: 56 },
  { key: 'nap_coherente', domain: 'seo', label: 'Unificar nombre, dirección y teléfono', metric: 'impresiones', windowDays: 56 },
  { key: 'citaciones_locales', domain: 'seo', label: 'Altas en directorios locales', metric: 'impresiones', windowDays: 90 },
  // Autoridad
  { key: 'enlaces_externos', domain: 'seo', label: 'Conseguir enlaces externos', metric: 'posicion', windowDays: 90 },
  { key: 'digital_pr', domain: 'seo', label: 'Apariciones en medios', metric: 'impresiones', windowDays: 90 },
  // Otros
  // Diagnóstico de las webs conectadas (31 dic 2026)
  { key: 'coletilla_titulos', domain: 'seo', label: 'Acortar la coletilla de los títulos', metric: 'ctr', windowDays: 28 },
  { key: 'h1_comentarios', domain: 'seo', label: 'Quitar el H1 de los comentarios', metric: 'posicion', windowDays: 42 },
  { key: 'telefono_pulsable', domain: 'seo', label: 'Hacer que el teléfono se pueda pulsar', metric: 'clics', windowDays: 56 },
  { key: 'anio_quitado', domain: 'seo', label: 'Quitar un año ya pasado de un artículo', metric: 'clics', windowDays: 56 },
  { key: 'botones_arreglados', domain: 'seo', label: 'Arreglar botones que no llevan a nada', metric: 'clics', windowDays: 56 },
  { key: 'paginas_ocultas', domain: 'seo', label: 'Ocultar a Google páginas antiguas o de anuncios', metric: 'impresiones', windowDays: 56 },
  { key: 'llamada_accion', domain: 'seo', label: 'Añadir una llamada a la acción', metric: 'clics', windowDays: 56 },
  { key: 'accesibilidad_web', domain: 'seo', label: 'Quitar barreras de accesibilidad', metric: 'clics', windowDays: 56 },
  { key: 'legal_web', domain: 'seo', label: 'Completar los textos legales', metric: 'clics', windowDays: 56 },
  { key: 'medicion_web', domain: 'seo', label: 'Medir la web con permiso', metric: 'clics', windowDays: 56 },
  { key: 'imagen_principal', domain: 'seo', label: 'Cargar antes la imagen principal', metric: 'clics', windowDays: 56 },
  { key: 'pie_corregido', domain: 'seo', label: 'Poner al día el pie de la web', metric: 'clics', windowDays: 56 },
  { key: 'actualizar_web', domain: 'seo', label: 'Actualizar WordPress y sus plugins', metric: 'clics', windowDays: 56 },
  { key: 'mantenimiento_web', domain: 'seo', label: 'Revisar el mantenimiento de la web', metric: 'clics', windowDays: 56 },
  { key: 'menu_web', domain: 'seo', label: 'Arreglar el menú', metric: 'clics', windowDays: 56 },
  { key: 'migas_web', domain: 'seo', label: 'Poner migas de pan', metric: 'clics', windowDays: 56 },
  { key: 'contactos_medidos', domain: 'seo', label: 'Contar los contactos', metric: 'clics', windowDays: 56 },
  { key: 'boton_contacto', domain: 'seo', label: 'Poner un botón de contacto en el móvil', metric: 'clics', windowDays: 56 },
  { key: 'categoria_presentada', domain: 'seo', label: 'Presentar una categoría de la tienda', metric: 'impresiones', windowDays: 56 },
  { key: 'producto_descrito', domain: 'seo', label: 'Describir un producto', metric: 'impresiones', windowDays: 56 },
  { key: 'datos_marcados', domain: 'seo', label: 'Corregir datos que Google marca con error', metric: 'impresiones', windowDays: 56 },
  { key: 'repasar_cambio', domain: 'seo', label: 'Repasar un cambio que no ha ido bien', metric: 'clics', windowDays: 56 },
  { key: 'datos_producto_google', domain: 'seo', label: 'Corregir datos de producto para Google', metric: 'impresiones', windowDays: 56 },
  { key: 'datos_tienda', domain: 'seo', label: 'Revisar datos de los productos', metric: 'impresiones', windowDays: 56 },
  { key: 'producto_agotado', domain: 'seo', label: 'Proponer otros productos en los agotados', metric: 'clics', windowDays: 56 },
  { key: 'robots_corregido', domain: 'seo', label: 'Abrir la web a los buscadores (robots.txt)', metric: 'impresiones', windowDays: 42 },
  { key: 'formulario_arreglado', domain: 'seo', label: 'Arreglar el formulario o la página de contacto', metric: 'clics', windowDays: 56 },
  { key: 'avisos_contacto', domain: 'seo', label: 'Hacer que lleguen los avisos del formulario', metric: 'clics', windowDays: 56 },
  { key: 'idiomas_unidos', domain: 'seo', label: 'Unir idiomas que no lo están', metric: 'impresiones', windowDays: 56 },
  { key: 'paginas_traducidas', domain: 'seo', label: 'Traducir las páginas que faltan', metric: 'impresiones', windowDays: 90 },
  { key: 'web_cambio', domain: 'web', label: 'Cambio en la web (diseño o funcionalidad)', metric: 'clics', windowDays: 56 },
  { key: 'otra', domain: 'otro', label: 'Otra técnica', metric: 'clics', windowDays: 56 }
];

export const TECHNIQUE_BY_KEY = new Map(TECHNIQUES.map((t) => [t.key, t]));

export function techniqueLabel(key: string): string {
  return TECHNIQUE_BY_KEY.get(key)?.label ?? key;
}

/** Una técnica válida o «otra» (nunca se guarda una clave inventada). */
export function normalizeTechnique(key: string | null | undefined): string {
  return key && TECHNIQUE_BY_KEY.has(key) ? key : 'otra';
}

/**
 * Técnica aproximada a partir de la categoría de trabajo de Estrategia (contenido, onpage, tecnico, enlaces, gbp, web…).
 * La categoría es más gruesa que la técnica: sirve para no perder la intervención; la fina la pone quien la aprueba.
 */
export function techniqueFromCategory(category: string | null | undefined): string {
  switch (category) {
    case 'contenido':
      return 'contenido_nuevo';
    case 'onpage':
      return 'titulo_reescrito';
    case 'tecnico':
      return 'indexacion_corregida';
    case 'enlaces':
      return 'enlaces_externos';
    case 'gbp':
      return 'ficha_google';
    case 'web':
      return 'web_cambio';
    default:
      return 'otra';
  }
}

/**
 * Cómo se comprueba cada técnica (SEO parte 1, 26 nov 2026). Las que corrigen algo técnico se comprueban primero con una
 * nueva auditoría (el hallazgo debe desaparecer); las de velocidad, con la medición de velocidad; las de contenido y
 * posiciones, solo con el resultado en Search Console. Después, siempre, el efecto en la métrica de la hipótesis.
 */
const GSC_ONLY = new Set(['investigar_caida', 'unificar_o_diferenciar', 'pagina_demanda', 'corregir_soft_404', 'quitar_staging', 'quitar_nofollow_interno', 'un_plugin_seo', 'limpiar_hackeo', 'pagina_zona', 'nap_antiguo_corregido', 'optimizar_ficha_zona', 'denunciar_spam', 'ficha_google_corregida', 'campana_resenas', 'recuperar_mapa', 'optimizar_al_alcance', 'reforzar_pagina_tema', 'nueva_pagina_tema', 'nueva_landing_servicio', 'canibalizacion_resuelta', 'contenido_ampliado', 'recuperar_pagina', 'enlazado_interno', 'titulo_reescrito', 'meta_descripcion']);
const SPEED = new Set(['velocidad', 'imagenes_optimizadas']);
const METRIC_LABEL: Record<string, string> = { clics: 'los clics', impresiones: 'las impresiones', ctr: 'el CTR', posicion: 'la posición media' };

export function verifyPlan(technique: string, metric: string, windowDays: number): { check: 'reauditoria' | 'velocidad' | 'gsc'; checkAfterDays: number; how: string } {
  const effect = `y a las ${Math.round(windowDays / 7)} semanas se compara ${METRIC_LABEL[metric] ?? metric} de esas páginas en Search Console con el periodo anterior y con páginas parecidas que no se han tocado (si hay pocos datos, el resultado será «no concluyente»)`;
  if (SPEED.has(technique)) return { check: 'velocidad', checkAfterDays: 7, how: `A la semana se vuelve a medir la velocidad (laboratorio y, al mes, usuarios reales) ${effect}.` };
  if (GSC_ONLY.has(technique)) return { check: 'gsc', checkAfterDays: windowDays, how: `Se comprueba que el cambio está publicado ${effect}.` };
  return { check: 'reauditoria', checkAfterDays: 14, how: `A las 2 semanas, una nueva auditoría debe dejar de encontrar el problema (o pulsa «Comprobar ahora» en Salud) ${effect}.` };
}
