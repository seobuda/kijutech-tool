// SEO · cómo se le cuenta cada trabajo a un cliente (2 ene 2027). PURO. Sin palabras del oficio: nada de H1, canonical ni schema.
// La misma frase vale para lo hecho y para lo que viene. tests/seo-vivo.test.ts falla si una técnica de SEO no tiene la suya.
import { sameSite } from '@/lib/core/crawl-extract';

export const PARA_CLIENTE: Record<string, string> = {
  error_servidor_corregido: 'Páginas que daban error',
  redireccion_corregida: 'Enlaces que daban un rodeo antes de llegar',
  canonical_corregido: 'Indicarle a Google qué página es la buena cuando hay varias parecidas',
  sitemap_corregido: 'La lista de páginas que lee Google',
  indexacion_corregida: 'Páginas que Google no podía guardar',
  velocidad: 'Una web más rápida',
  https: 'Conexión segura en toda la web',
  renderizado: 'Textos que Google no llegaba a leer',
  titulo_reescrito: 'Títulos más claros en los resultados de Google',
  meta_descripcion: 'Descripciones nuevas para los resultados de Google',
  encabezados: 'Titulares ordenados dentro de las páginas',
  contenido_ampliado: 'Páginas con poco texto, más completas',
  restos_ia: 'Textos repasados: fuera frases que sobraban',
  idiomas_corregidos: 'Versiones en otros idiomas, bien enlazadas',
  adaptar_movil: 'Páginas que se ven mejor en el móvil',
  imagenes_optimizadas: 'Imágenes más ligeras',
  enlaces_externos_corregidos: 'Enlaces a otras webs que ya no funcionaban',
  recuperar_mapa: 'Recuperar el puesto en el mapa de Google',
  ficha_google_corregida: 'Datos corregidos en la ficha de Google',
  campana_resenas: 'Conseguir más reseñas',
  optimizar_ficha_zona: 'Más presencia en el mapa por zonas',
  denunciar_spam: 'Revisar los negocios que salen en el mapa',
  investigar_caida: 'Averiguar por qué bajan las visitas',
  unificar_o_diferenciar: 'Páginas que competían entre sí',
  pagina_demanda: 'Una página nueva para algo que la gente busca',
  corregir_soft_404: 'Páginas vacías que Google tomaba por buenas',
  quitar_staging: 'Restos de la web de pruebas',
  quitar_nofollow_interno: 'Enlaces de la propia web que Google no seguía',
  un_plugin_seo: 'Quitar herramientas repetidas de la web',
  limpiar_hackeo: 'Limpieza de la web tras un ataque',
  pagina_zona: 'Una página para cada zona',
  nap_antiguo_corregido: 'Teléfonos antiguos que seguían publicados',
  recuperar_pagina: 'Recuperar páginas que pierden visitas',
  canibalizacion_resuelta: 'Páginas que competían por la misma búsqueda',
  contenido_duplicado: 'Textos repetidos en varias páginas',
  imagenes_alt: 'Imágenes con su descripción',
  contenido_nuevo: 'Artículos y páginas nuevas',
  contenido_actualizado: 'Páginas puestas al día',
  nueva_landing_servicio: 'Una página nueva para un servicio',
  nueva_landing_zona: 'Una página nueva para una zona',
  nueva_pagina_tema: 'Una página nueva para un tema que faltaba',
  reforzar_pagina_tema: 'Reforzar la página principal de un tema',
  optimizar_al_alcance: 'Mejorar las páginas que están cerca de los primeros puestos',
  enlazado_interno: 'Más enlaces entre las páginas de la web',
  arquitectura: 'Reorganizar las secciones de la web',
  retirar_pagina: 'Retirar páginas que no aportaban',
  redirigir_pagina: 'Direcciones antiguas que ahora llevan a su página',
  schema_negocio: 'Los datos del negocio, en el formato que lee Google',
  schema_servicio: 'Los datos de los servicios, en el formato que lee Google',
  schema_producto: 'Los datos de los productos, en el formato que lee Google',
  respuesta_directa: 'Responder al principio de la página a lo que se busca',
  schema_limpieza: 'Datos para Google que sobraban',
  ficha_google: 'Mejorar la ficha de Google',
  respuesta_resenas: 'Responder a las reseñas',
  nap_coherente: 'El mismo nombre, dirección y teléfono en todas partes',
  citaciones_locales: 'Altas en directorios de la zona',
  enlaces_externos: 'Conseguir que otras webs enlacen a la suya',
  digital_pr: 'Aparecer en medios',
  coletilla_titulos: 'Títulos más cortos, que se leen enteros en Google',
  h1_comentarios: 'Un solo titular principal en cada artículo',
  telefono_pulsable: 'Teléfonos que se pueden pulsar para llamar',
  anio_quitado: 'Artículos que se leen bien cualquier año',
  botones_arreglados: 'Botones que no funcionaban y ahora llevan a contactar',
  paginas_ocultas: 'Páginas antiguas que ya no compiten con las buenas',
  llamada_accion: 'Invitaciones a contactar más claras',
  accesibilidad_web: 'Una web más fácil de usar para todo el mundo',
  legal_web: 'Textos legales completos',
  medicion_web: 'Medir las visitas con permiso de cada persona',
  imagen_principal: 'La imagen principal, más rápida',
  pie_corregido: 'El pie de la web, al día',
  actualizar_web: 'Actualización de la web',
  mantenimiento_web: 'Mantenimiento de la web',
  menu_web: 'El menú, corregido',
  migas_web: 'Un camino para saber en qué parte de la web se está',
  contactos_medidos: 'Contar los contactos que llegan desde la web',
  boton_contacto: 'Un botón para contactar desde el móvil',
  categoria_presentada: 'Categorías de la tienda con su presentación',
  producto_descrito: 'Productos con su descripción',
  datos_marcados: 'Datos que Google marcaba con error',
  repasar_cambio: 'Repasar cambios anteriores',
  datos_producto_google: 'Los datos de los productos, como los pide Google',
  datos_tienda: 'Repasar los datos de los productos',
  producto_agotado: 'Alternativas en los productos agotados',
  robots_corregido: 'Abrir la web a los buscadores',
  formulario_arreglado: 'El formulario de contacto, arreglado',
  avisos_contacto: 'Avisos del formulario que no llegaban',
  idiomas_unidos: 'Versiones en otros idiomas, unidas',
  paginas_traducidas: 'Páginas traducidas'
};

/** Trabajos de base y a medida: su técnica no dice nada, así que se reconocen por el título. */
const POR_TITULO: [RegExp, string][] = [
  [/^Conectar Search Console/, 'Conectar la web con los datos de Google'],
  [/^Tener la web en marcha/, 'Tener la web en marcha'],
  [/^Confirmar servicios y zona/, 'Confirmar con usted los servicios y la zona'],
  [/^Medir los contactos/, 'Contar los contactos que llegan desde la web'],
  [/^Revisar la web con un rastreo/, 'Una revisión completa de la web'],
  [/^Preparar la estrategia/, 'Preparar el plan de los próximos meses'],
  [/plantilla/i, 'Un fallo que se repetía en muchas páginas']
];
/** Nulo: un trabajo interno sin una frase para el cliente. No se enseña. */
export const fraseDe = (technique: string, title: string): string | null => PARA_CLIENTE[technique] ?? POR_TITULO.find(([r]) => r.test(title))?.[1] ?? (technique === 'web_cambio' ? title : null);

export type Hecho = { technique: string; title: string; verdict: string | null; urls: string[] };
/** Un renglón por tipo de trabajo, con sus páginas sumadas. El resultado solo se dice si es el mismo en todos. */
export function hechoParaCliente(work: Hecho[]): { title: string; verdict: string | null }[] {
  const grupos = new Map<string, { paginas: Set<string>; resultados: Set<string | null> }>();
  for (const w of work) {
    const k = fraseDe(w.technique, w.title);
    if (!k) continue;
    const g = grupos.get(k) ?? { paginas: new Set<string>(), resultados: new Set<string | null>() };
    for (const u of w.urls) g.paginas.add(u);
    g.resultados.add(w.verdict);
    grupos.set(k, g);
  }
  return [...grupos].map(([k, g]) => ({ title: g.paginas.size > 1 ? `${k} (${g.paginas.size} páginas)` : k, verdict: g.resultados.size === 1 ? [...g.resultados][0] : null }));
}
/** Lo mismo, visto desde cada página de su web. Hay trabajos sobre páginas de otros (un teléfono antiguo en un directorio): esas no son suyas. */
export function hechoPorPagina(work: Hecho[], web: string | null): { pagina: string; hecho: string[] }[] {
  const paginas = new Map<string, Set<string>>();
  for (const w of work) {
    const k = fraseDe(w.technique, w.title);
    if (!k) continue;
    for (const u of w.urls) {
      let pagina: string;
      try {
        if (!web || !sameSite(u, web)) continue;
        const x = new URL(u);
        // «/?page_id=12» no es la portada.
        pagina = `${decodeURI(x.pathname).replace(/(.)\/$/, '$1')}${x.pathname === '/' ? x.search : ''}`;
      } catch {
        continue;
      }
      paginas.set(pagina, (paginas.get(pagina) ?? new Set<string>()).add(k));
    }
  }
  return [...paginas].map(([p, h]) => ({ pagina: p === '/' ? 'La portada' : p, hecho: [...h] })).sort((a, b) => b.hecho.length - a.hecho.length || a.pagina.localeCompare(b.pagina, 'es'));
}
export const vieneParaCliente = (items: { technique: string; title: string }[]): string[] => [...new Set(items.flatMap((i) => fraseDe(i.technique, i.title) ?? []))];
