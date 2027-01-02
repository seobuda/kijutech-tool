// SEO · Plan de mejora: reglas PURAS (Hito 1, 23 nov 2026; docs/DISENO-TECNICO-HITO1.md §3 y §9).
// Convierte los hallazgos abiertos en propuestas de trabajo SIN IA: cada tipo de hallazgo tiene su técnica y su plantilla;
// se agrupan por técnica, se ordenan por gravedad, número de páginas e impresiones en Google de esas páginas, se estiman
// las horas (minutos por página + base) y se marcan las que no caben en las horas del proyecto. Cada propuesta lleva como
// mucho BATCH páginas (las que más se ven primero): un encargo manejable; el resto sale en la siguiente.
// Desde el 26 nov 2026 (Plan A+B): la prioridad también pesa el esfuerzo (a igual impacto, antes lo que cuesta menos), cada
// propuesta lleva los clics al mes que puede traer y el porqué de su puesto, y las propuestas se reparten por meses con
// las horas del proyecto (scheduleMonths).

import { esRotuloComentarios } from '@/lib/core/h1';
import { esContacto, noDebePosicionar } from '@/lib/seo/salud/audit-rules';

export type PlanSeverity = 'critico' | 'importante' | 'aviso' | 'info';
export type PlanFinding = {
  id: string;
  kind: string;
  severity: PlanSeverity;
  url: string | null;
  query?: string | null;
  /** A igualdad de impresiones, qué página va antes. */
  peso?: number | null;
  /** Impresiones de lo que afecta (búsqueda o tema), cuando no es una página entera (90 días). */
  impressions?: number | null;
  /** Valor de negocio del tema (0,5-3) según lo que sabemos del cliente; null = no se sabe. */
  valor?: number | null;
  /** Clics al mes que se podrían ganar (oportunidades del mapa). */
  gain?: number | null;
  /** Textos de los H1 de la página (solo en «varios H1»). */
  h1?: string[] | null;
  /** Título de la página (solo en «título demasiado largo»). */
  titulo?: string | null;
};
export type PlanHypothesis = { metric?: string; direction?: 'sube' | 'baja'; magnitudePct?: number; windowDays?: number };
export type PlanDraft = {
  technique: string;
  title: string;
  description: string;
  findingIds: string[];
  urls: string[];
  priority: 1 | 2 | 3;
  score: number;
  estHours: number;
  hypothesis: PlanHypothesis;
  evidence: {
    kinds: Record<string, number>;
    pages: number;
    pagesTotal: number;
    impressions: number;
    severity: PlanSeverity;
    overHours?: boolean;
    /** Clics al mes que se podrían ganar (suma de las oportunidades del mapa; 0 si es un arreglo sin estimación). */
    gainPerMonth?: number;
    /** Valor de negocio medio de lo que toca (si se sabe). */
    valor?: number | null;
  };
};

export const BATCH = 40;
/** Textos que una persona tiene que leer uno a uno: de veinte en veinte. */
const TANDA: Record<string, number> = { producto_descrito: 20, categoria_presentada: 20 };

type Recipe = { technique: string; title: (n: number) => string; how: string; minutesPerUrl: number; baseHours: number; metric: string; windowDays: number; /** Para hallazgos sin URL que cuentan uno a uno (p. ej. un servicio sin página). */ minutesPerFinding?: number };

/** Plantilla por técnica (lo que verá el equipo en el encargo). */
const RECIPES: Record<string, Recipe> = {
  error_servidor_corregido: { technique: 'error_servidor_corregido', title: (n) => `Arreglar ${n} página(s) que dan error`, how: 'Revisa cada URL: si la página debe existir, arréglala; si no, redirígela (301) a la más parecida y quita los enlaces que apuntan a ella.', minutesPerUrl: 10, baseHours: 0.5, metric: 'clics', windowDays: 28 },
  redireccion_corregida: { technique: 'redireccion_corregida', title: (n) => (n === 1 ? 'Corregir 1 redirección' : `Corregir ${n} redirecciones`), how: 'Cambia los enlaces internos para que apunten directamente a la URL final y deja las cadenas de redirecciones en un solo salto.', minutesPerUrl: 5, baseHours: 0.5, metric: 'clics', windowDays: 42 },
  renderizado: { technique: 'renderizado', title: () => 'Hacer visible el contenido sin JavaScript', how: 'El contenido principal se pinta con JavaScript y Google puede no verlo. Revisa el tema o el constructor para servirlo en el HTML.', minutesPerUrl: 0, baseHours: 3, metric: 'impresiones', windowDays: 56 },
  velocidad: { technique: 'velocidad', title: () => 'Mejorar la velocidad del servidor', how: 'La web tarda en responder. Revisa la caché de página, el hosting y los plugins que más cargan; mide antes y después.', minutesPerUrl: 0, baseHours: 4, metric: 'clics', windowDays: 56 },
  https: { technique: 'https', title: () => 'Arreglar la conexión segura de la web (HTTPS)', how: 'Instala el certificado, redirige todo HTTP a HTTPS (301) y actualiza los enlaces internos y el sitemap.', minutesPerUrl: 0, baseHours: 2, metric: 'clics', windowDays: 56 },
  sitemap_corregido: { technique: 'sitemap_corregido', title: (n) => (n ? `Limpiar el sitemap (${n} URL)` : 'Crear el sitemap'), how: 'El sitemap solo debe llevar páginas que respondan 200 y se puedan indexar. Quita las demás o corrige su estado, y envíalo en Search Console.', minutesPerUrl: 2, baseHours: 0.5, metric: 'impresiones', windowDays: 42 },
  robots_corregido: { technique: 'robots_corregido', title: () => 'Abrir la web a los buscadores', how: 'Quita del archivo robots.txt las líneas que cierran el paso a Google, a Bing o a los buscadores de IA. Cerrar solo a los que entrenan modelos (GPTBot, Google-Extended) es decisión del cliente.', minutesPerUrl: 0, baseHours: 0.5, metric: 'impresiones', windowDays: 42 },
  formulario_arreglado: { technique: 'formulario_arreglado', title: (n) => `Arreglar el formulario o el contacto de ${n} página(s)`, how: 'Mira si el plugin de formularios está activo. Si lo está, el código está donde no se ejecuta: pon el formulario en su propio módulo. Envía una prueba. Deja también un teléfono o un correo a la vista.', minutesPerUrl: 20, baseHours: 0.5, metric: 'clics', windowDays: 56 },
  idiomas_unidos: { technique: 'idiomas_unidos', title: () => 'Unir idiomas que no lo están', how: 'Di a Google qué página es la versión de cuál. Lo pone el plugin de idiomas (WPML o Polylang) al unir cada página con su traducción.', minutesPerUrl: 0, baseHours: 1, metric: 'impresiones', windowDays: 56 },
  paginas_traducidas: { technique: 'paginas_traducidas', title: (n) => `Traducir ${n} página(s) que faltan en algún idioma`, how: 'Mira qué idioma falta en cada página y confirma con el cliente que las quiere. Traduce, que lo revise alguien que hable el idioma y une cada versión con su original.', minutesPerUrl: 60, baseHours: 0.5, metric: 'impresiones', windowDays: 90 },
  canonical_corregido: { technique: 'canonical_corregido', title: (n) => `Corregir el canonical de ${n} página(s)`, how: 'Cada página debe apuntar a sí misma salvo que sea una copia de otra. Corrige los canonical que señalan a otra URL o a una página rota.', minutesPerUrl: 5, baseHours: 0.5, metric: 'impresiones', windowDays: 42 },
  titulo_reescrito: { technique: 'titulo_reescrito', title: (n) => `Reescribir el título de ${n} página(s)`, how: 'Un título único por página, de unos 55-60 caracteres, con el servicio y la zona al principio. Revisa también el nombre del sitio que se añade al final.', minutesPerUrl: 6, baseHours: 0.5, metric: 'ctr', windowDays: 28 },
  meta_descripcion: { technique: 'meta_descripcion', title: (n) => `Escribir la meta descripción de ${n} página(s)`, how: 'Una descripción única por página, de unos 140-155 caracteres, que diga qué se ofrece y por qué hacer clic.', minutesPerUrl: 5, baseHours: 0.5, metric: 'ctr', windowDays: 28 },
  encabezados: { technique: 'encabezados', title: (n) => `Ordenar el H1 de ${n} página(s)`, how: 'Un único H1 por página que diga de qué trata; el resto de títulos, H2 y H3.', minutesPerUrl: 4, baseHours: 0.5, metric: 'posicion', windowDays: 42 },
  idiomas_corregidos: { technique: 'idiomas_corregidos', title: (n) => `Corregir idiomas mal unidos en ${n} página(s)`, how: 'Cada versión de idioma debe enlazar a todas las demás y a sí misma con su código correcto (es, ca, es-ES, x-default). Enlaza solo hacia páginas que respondan 200 y sean indexables. Pon también lang="…" en la etiqueta <html>. En WordPress suele arreglarse en el plugin de idiomas (WPML o Polylang).', minutesPerUrl: 10, baseHours: 0.5, metric: 'impresiones', windowDays: 56 },
  adaptar_movil: { technique: 'adaptar_movil', title: (n) => `Adaptar al móvil ${n} página(s)`, how: 'Añade en el <head> la etiqueta <meta name="viewport" content="width=device-width, initial-scale=1"> (en WordPress la pone el tema). Comprueba la página en un móvil.', minutesPerUrl: 10, baseHours: 0.5, metric: 'impresiones', windowDays: 56 },
  imagenes_optimizadas: { technique: 'imagenes_optimizadas', title: (n) => `Aligerar las imágenes de ${n} página(s)`, how: 'Comprime las imágenes y súbelas a WebP o AVIF, del tamaño en que se muestran. Declara ancho y alto y activa la carga diferida (loading="lazy") salvo la primera. En WordPress, un plugin de optimización (ShortPixel, Imagify o similar) lo hace en lote.', minutesPerUrl: 20, baseHours: 0.5, metric: 'clics', windowDays: 56 },
  enlaces_externos: { technique: 'enlaces_externos', title: () => 'Conseguir enlaces de las webs que ya enlazan a la competencia', how: 'Abre la pestaña Autoridad y pulsa «Buscar webs»: Brain elige las que encajan y escribe el mensaje. Lo envías tú. En «Huecos» están las webs que enlazan a dos o más competidores y no al cliente. Para cada una, mira por qué enlazan (asociación, patrocinio, proveedor, prensa local, directorio sectorial de calidad) y pide lo mismo para el cliente. Nunca comprar enlaces ni usar redes de blogs. Apunta en el encargo qué webs se contactaron y cuáles aceptaron.', minutesPerUrl: 0, baseHours: 3, metric: 'posicion', windowDays: 90 },
  citaciones_locales: { technique: 'citaciones_locales', title: () => 'Aparecer en las fuentes que citan los asistentes de IA', how: 'Abre Posiciones → Asistentes de IA y busca las preguntas donde sale la competencia y no el cliente. Mira qué webs citan los asistentes (directorios del sector, comparativas, prensa local, reseñas). Da de alta o corrige al cliente en esas fuentes con el mismo nombre, dirección y teléfono que su ficha de Google. Asegúrate de que su web tiene una página clara que responde a esa pregunta. Se comprueba en el panel de los dos meses siguientes.', minutesPerUrl: 0, baseHours: 2, metric: 'impresiones', windowDays: 90 },
  telefono_pulsable: { technique: 'telefono_pulsable', title: (n) => (n ? `Poner el teléfono pulsable en ${n} página(s)` : 'Poner el teléfono pulsable en toda la web'), how: 'Convierte cada teléfono escrito en un enlace para llamar. Si se repite en todas las páginas, cámbialo en la cabecera o el pie.', minutesPerUrl: 4, baseHours: 0.25, metric: 'clics', windowDays: 56 },
  anio_quitado: { technique: 'anio_quitado', title: (n) => `Quitar un año ya pasado de ${n} artículo(s)`, how: 'Quita el año del título, del título de Google y de las frases que lo repiten. No pongas el año nuevo si no has cambiado el contenido. La dirección se queda como está.', minutesPerUrl: 15, baseHours: 0, metric: 'clics', windowDays: 56 },
  botones_arreglados: { technique: 'botones_arreglados', title: (n) => `Arreglar los botones que no llevan a nada en ${n} página(s)`, how: 'Pulsa cada botón señalado. Ponle la dirección de la página de contacto, el teléfono o el apartado al que debía llevar.', minutesPerUrl: 5, baseHours: 0, metric: 'clics', windowDays: 56 },
  paginas_ocultas: { technique: 'paginas_ocultas', title: (n) => `Ocultar a Google ${n} página(s) antiguas o de anuncios`, how: 'Mira cuál es la página buena. Pon «noindex» en la antigua o en la del anuncio con el plugin de SEO. Sigue abierta para quien tenga el enlace.', minutesPerUrl: 5, baseHours: 0, metric: 'impresiones', windowDays: 56 },
  llamada_accion: { technique: 'llamada_accion', title: (n) => `Añadir una llamada a la acción en ${n} página(s)`, how: 'Pon un botón o una frase que lleve a contactar, a pedir presupuesto o a reservar, según lo que venda el cliente.', minutesPerUrl: 10, baseHours: 0.25, metric: 'clics', windowDays: 56 },
  accesibilidad_web: { technique: 'accesibilidad_web', title: (n) => (n ? `Quitar barreras de accesibilidad en ${n} página(s)` : 'Quitar barreras de accesibilidad en toda la web'), how: 'Pon nombre a los botones que son solo un icono y deja que la página se amplíe en el móvil.', minutesPerUrl: 8, baseHours: 0.5, metric: 'clics', windowDays: 56 },
  legal_web: { technique: 'legal_web', title: () => 'Completar los textos legales de la web', how: 'Pide al cliente su política de privacidad, su aviso legal y su política de cookies, y enlázalos en el pie. Los redacta quien le lleva lo legal.', minutesPerUrl: 0, baseHours: 1, metric: 'clics', windowDays: 56 },
  medicion_web: { technique: 'medicion_web', title: () => 'Revisar cómo se miden las visitas', how: 'Comprueba que Google Analytics cuenta las visitas y que espera al permiso de cookies antes de medir.', minutesPerUrl: 0, baseHours: 1, metric: 'clics', windowDays: 56 },
  imagen_principal: { technique: 'imagen_principal', title: (n) => `Cargar antes la imagen principal de ${n} página(s)`, how: 'Quita la carga diferida a la primera imagen grande de la página y deja que se pida la primera.', minutesPerUrl: 5, baseHours: 0.25, metric: 'clics', windowDays: 56 },
  pie_corregido: { technique: 'pie_corregido', title: () => 'Poner al día el año del pie', how: 'Cambia el año del pie por el actual o, mejor, por uno que cambie solo.', minutesPerUrl: 0, baseHours: 0.25, metric: 'clics', windowDays: 56 },
  actualizar_web: { technique: 'actualizar_web', title: () => 'Actualizar WordPress y sus plugins', how: 'Haz una copia, actualiza de uno en uno y comprueba la web después de cada paso. Empieza por los que tienen fallos de seguridad.', minutesPerUrl: 0, baseHours: 1, metric: 'clics', windowDays: 56 },
  avisos_contacto: { technique: 'avisos_contacto', title: () => 'Hacer que lleguen los avisos del formulario', how: 'Mira a qué dirección avisa cada formulario y si el plugin de envío de correo conecta. Corrígelo, envía una prueba y pide al cliente que confirme que le llega.', minutesPerUrl: 0, baseHours: 1, metric: 'clics', windowDays: 56 },
  mantenimiento_web: { technique: 'mantenimiento_web', title: () => 'Revisar el mantenimiento de la web', how: 'Comprueba las copias de seguridad, que lleguen los avisos de los formularios, los trabajos programados de WordPress y que no se enseñen errores.', minutesPerUrl: 0, baseHours: 1, metric: 'clics', windowDays: 56 },
  menu_web: { technique: 'menu_web', title: () => 'Arreglar el menú de la web', how: 'En Apariencia → Menús, quita o cambia los enlaces que dan error y añade los servicios que faltan.', minutesPerUrl: 0, baseHours: 0.5, metric: 'clics', windowDays: 56 },
  migas_web: { technique: 'migas_web', title: () => 'Poner migas de pan en la web', how: 'Actívalas en el plugin de SEO y comprueba que se ven arriba en las páginas interiores.', minutesPerUrl: 0, baseHours: 0.5, metric: 'clics', windowDays: 56 },
  contactos_medidos: { technique: 'contactos_medidos', title: () => 'Contar los contactos que llegan desde la web', how: 'En Tag Manager, crea un activador para cada llamada, WhatsApp, correo y formulario enviado.', minutesPerUrl: 0, baseHours: 1, metric: 'clics', windowDays: 56 },
  h1_comentarios: { technique: 'h1_comentarios', title: (n) => `Quitar el H1 de los comentarios (${n} páginas)`, how: 'En la plantilla de comentarios del tema, cambia ese H1 por un H2 y mira que se ve igual.', minutesPerUrl: 0, baseHours: 0.5, metric: 'posicion', windowDays: 42 },
  boton_contacto: { technique: 'boton_contacto', title: () => 'Poner un botón de contacto en el móvil', how: 'Pon un botón fijo para llamar o escribir por WhatsApp y comprueba que no tapa nada.', minutesPerUrl: 0, baseHours: 1, metric: 'clics', windowDays: 56 },
  categoria_presentada: { technique: 'categoria_presentada', title: (n) => `Presentar ${n} categoría(s) de la tienda`, how: 'Escribe dos párrafos: qué hay en la categoría y cómo elegir. Solo con lo que consta en los productos.', minutesPerUrl: 15, baseHours: 0.25, metric: 'impresiones', windowDays: 56 },
  producto_agotado: { technique: 'producto_agotado', title: (n) => (n === 1 ? 'Poner al día un producto agotado' : `Poner al día ${n} productos agotados`), how: 'Si sigue agotado, enlaza en su descripción corta otros parecidos que se puedan comprar. Si vuelve a haber, quita el aviso.', minutesPerUrl: 10, baseHours: 0.25, metric: 'clics', windowDays: 56 },
  producto_descrito: { technique: 'producto_descrito', title: (n) => `Describir ${n} producto(s) de la tienda`, how: 'Explica qué es, para quién y sus características. Solo con datos del producto o del cliente.', minutesPerUrl: 15, baseHours: 0.25, metric: 'impresiones', windowDays: 56 },
  datos_tienda: { technique: 'datos_tienda', title: (n) => (n ? `Revisar los datos de ${n} producto(s)` : 'Poner marca y código a los productos'), how: 'Abre cada producto y mira qué dato está mal. Pregunta al cliente cuál es el bueno. Corrígelo en WooCommerce.', minutesPerUrl: 5, baseHours: 0.5, metric: 'impresiones', windowDays: 56 },
  datos_marcados: { technique: 'datos_marcados', title: () => 'Corregir los datos que Google marca con error', how: 'Abre una de las páginas en la prueba de Google y mira qué dato falta. Complétalo en el plugin que lo escribe y repite la prueba.', minutesPerUrl: 0, baseHours: 1, metric: 'impresiones', windowDays: 56 },
  repasar_cambio: { technique: 'repasar_cambio', title: (n) => (n > 1 ? `Repasar cambios que no han ido bien en ${n} páginas` : 'Repasar un cambio que no ha ido bien'), how: 'Mira qué se cambió y cuándo. Decide si se deshace o si se mejora la página. Deja escrito por qué.', minutesPerUrl: 0, baseHours: 0.5, metric: 'clics', windowDays: 56 },
  datos_producto_google: { technique: 'datos_producto_google', title: () => 'Corregir los datos de producto que lee Google', how: 'Mira qué plugin escribe los datos del producto. Deja solo los de WooCommerce. Si solo escribe él, revisa los impuestos con quien lleva la tienda. Comprueba que el precio es el que ve el cliente.', minutesPerUrl: 0, baseHours: 1, metric: 'impresiones', windowDays: 56 },
  enlaces_externos_corregidos: { technique: 'enlaces_externos_corregidos', title: (n) => `Arreglar enlaces rotos hacia otras webs en ${n} página(s)`, how: 'En cada página, quita el enlace roto o cámbialo por la página nueva de esa web (búscala o usa archive.org si era una fuente). En WordPress, un plugin como Broken Link Checker ayuda a encontrarlos todos.', minutesPerUrl: 5, baseHours: 0.25, metric: 'impresiones', windowDays: 42 },
  recuperar_mapa: { technique: 'recuperar_mapa', title: (n) => (n === 1 ? 'Recuperar el puesto en el mapa de Google' : `Recuperar el mapa de Google en ${n} búsquedas`), how: 'En su ficha de Google Business Profile: revisa que siga abierta y verificada, la categoría principal y las secundarias (compáralas con quien ha entrado). Mira también el horario, las fotos, las publicaciones y las reseñas (pide alguna nueva y responde todas). Comprueba que el nombre, la dirección y el teléfono coinciden con la web.', minutesPerUrl: 0, baseHours: 1.5, metric: 'impresiones', windowDays: 42 },
  ficha_google_corregida: { technique: 'ficha_google_corregida', title: () => 'Corregir la ficha de Google', how: 'Entra en Business Profile del cliente: si aparece cerrada sin estarlo, márcala abierta; si cambió el nombre, la categoría, el teléfono, la web o el horario sin pedirlo, revisa las «ediciones de Google» y corrígelas. Si el cambio era correcto, pulsa «Aceptar el cambio» en la pestaña Ficha local.', minutesPerUrl: 0, baseHours: 0.5, metric: 'impresiones', windowDays: 28 },
  campana_resenas: { technique: 'campana_resenas', title: () => 'Campaña para conseguir reseñas', how: 'Abre Estrategia → Reseñas y empieza el programa. Entrega al cliente el enlace y los mensajes. Pídele que los mande a todos sus clientes recientes, sin regalos ni elegir solo a los contentos. Apunta una lectura al mes y recuérdaselo. Responder a todas las reseñas también ayuda.', minutesPerUrl: 0, baseHours: 1, metric: 'impresiones', windowDays: 56 },
  optimizar_ficha_zona: { technique: 'optimizar_ficha_zona', title: () => 'Mejorar la presencia en el mapa por zonas', how: 'En su ficha de Google, pon la categoría principal y las secundarias de quien le gana en cada zona. Añade servicios y descripción con las búsquedas, fotos y publicaciones recientes. Consigue reseñas nuevas que mencionen el servicio y la población. En la web: una página por servicio y, si atiende fuera de su población, páginas de zona útiles (no copias). Mide de nuevo el mapa por zonas al mes.', minutesPerUrl: 0, baseHours: 2, metric: 'impresiones', windowDays: 56 },
  denunciar_spam: { technique: 'denunciar_spam', title: () => 'Sugerir a Google la corrección de un competidor', how: 'Abre su ficha en Google Maps → «Sugerir una edición» → «Cambiar el nombre u otros datos». Pon su nombre real (el de su rótulo o su web). Si no se corrige en unas semanas, usa el formulario «Business Redressal Complaint» de Google. Hazlo solo si el nombre es claramente relleno de palabras clave.', minutesPerUrl: 0, baseHours: 0.25, metric: 'impresiones', windowDays: 42 },
  contenido_actualizado: { technique: 'contenido_actualizado', title: (n) => `Actualizar ${n} página(s) que pierden tráfico`, how: 'Mira la causa en cada aviso. Si pierde posición: pide un brief de su búsqueda principal (Artículos → Briefs). Actualiza la página con lo que falta (subtemas, datos al día, fecha). Si pierde CTR con la misma posición: mejora título y descripción. Si baja la demanda, no toques el contenido: apúntalo.', minutesPerUrl: 45, baseHours: 0.5, metric: 'clics', windowDays: 56 },
  investigar_caida: { technique: 'investigar_caida', title: () => 'Investigar la caída de visitas', how: 'Abre el aviso «Caída de visitas» en Salud: lista las causas posibles por capas. Revisa en este orden: demanda (si cae en todo el sector, es temporada), problemas técnicos e indexación. Sigue con los cambios en la web en esas semanas, las posiciones y el CTR. Apunta en la tarea qué se encontró y qué se hizo.', minutesPerUrl: 0, baseHours: 1.5, metric: 'clics', windowDays: 56 },
  unificar_o_diferenciar: { technique: 'unificar_o_diferenciar', title: (n) => (n === 1 ? 'Unir o diferenciar dos páginas con la misma intención' : `Unir o diferenciar ${n} pares de páginas con la misma intención`), how: 'Google da casi los mismos resultados para los dos temas: para él es una sola necesidad. Si las dos páginas dicen lo mismo, une el contenido en la que mejor posiciona y redirige la otra (301). Si de verdad atienden necesidades distintas, diferéncialas (título, H1 y contenido para cada una) y enlázalas entre sí.', minutesPerUrl: 30, baseHours: 0.5, metric: 'posicion', windowDays: 56 },
  pagina_demanda: { technique: 'pagina_demanda', title: (n) => (n === 1 ? 'Crear una página para una búsqueda con demanda' : `Crear ${n} páginas para búsquedas con demanda`), how: 'Hay demanda (Google Ads) y la web no tiene página: Google todavía no la muestra. Antes de crearla, comprueba que encaja con lo que ofrece el cliente y mira qué tipo de página sale en Google (servicio o artículo). Una página por búsqueda principal, con su título y H1, contenido propio y enlaces desde las páginas relacionadas.', minutesPerUrl: 0, baseHours: 3, metric: 'impresiones', windowDays: 84 },
  corregir_soft_404: { technique: 'corregir_soft_404', title: () => 'Corregir las páginas vacías que parecen buenas', how: 'Que una dirección que no existe responda 404 de verdad (en el servidor o el plugin, quita «redirigir todos los 404 a la portada»). Que las páginas que dicen «no encontrada» respondan 404 o redirijan con 301 a su página buena.', minutesPerUrl: 10, baseHours: 1, metric: 'impresiones', windowDays: 56 },
  quitar_staging: { technique: 'quitar_staging', title: () => 'Quitar los restos de la web de pruebas', how: 'Buscar y reemplazar en la base de datos las direcciones de staging por las de la web real (Better Search Replace o WP-CLI search-replace). Revisar el plugin de SEO (canonical y schema) y la caché. Comprobar que la copia de pruebas no está indexada.', minutesPerUrl: 0, baseHours: 1, metric: 'impresiones', windowDays: 56 },
  quitar_nofollow_interno: { technique: 'quitar_nofollow_interno', title: () => 'Quitar el nofollow de los enlaces internos', how: 'En los enlaces a páginas propias que queremos posicionar (menú, pie, botones, artículos), quitar rel="nofollow". Mantenerlo solo en aviso legal, cookies, carrito o cuenta si se quiere.', minutesPerUrl: 0, baseHours: 1, metric: 'impresiones', windowDays: 56 },
  un_plugin_seo: { technique: 'un_plugin_seo', title: () => 'Dejar un solo plugin de SEO', how: 'Elegir uno (normalmente el que tiene más configuración hecha), importar en él los títulos y descripciones del otro con su herramienta de migración. Desactivar el otro y comprobar título, canonical, schema y sitemap en 3 páginas.', minutesPerUrl: 0, baseHours: 1.5, metric: 'impresiones', windowDays: 56 },
  limpiar_hackeo: { technique: 'limpiar_hackeo', title: () => 'Limpiar la web hackeada', how: 'Es urgente. Copia de seguridad y escáner (Wordfence o el del hosting). Limpiar archivos y usuarios desconocidos. Actualizar WordPress, tema y plugins. Cambiar todas las contraseñas. Quitar las páginas basura (410) y pedir la revisión en Search Console (Problemas de seguridad).', minutesPerUrl: 0, baseHours: 3, metric: 'impresiones', windowDays: 56 },
  pagina_zona: { technique: 'pagina_zona', title: (n) => (n === 1 ? 'Crear una página de zona con contenido propio' : `Crear ${n} páginas de zona con contenido propio`), how: 'Para cada población, una página del servicio con información REAL de allí. Usa trabajos hechos en esa zona con fotos, tiempo de desplazamiento, barrios donde trabajáis, precios o condiciones. Dale su propio título y H1, y que quede enlazada desde la página del servicio. Nunca copiar otra página cambiando el nombre del pueblo: eso son páginas puerta.', minutesPerUrl: 0, baseHours: 2, metric: 'impresiones', windowDays: 70 },
  nap_antiguo_corregido: { technique: 'nap_antiguo_corregido', title: () => 'Corregir teléfonos antiguos publicados', how: 'Mira cada web donde aparece el teléfono antiguo (ver las URLs del hallazgo). Si es un directorio, reclama la ficha o usa su formulario de corrección; si es una web ajena, pide el cambio por correo. Apunta en la tarea qué webs quedan pendientes.', minutesPerUrl: 0, baseHours: 1, metric: 'impresiones', windowDays: 56 },
  recuperar_pagina: { technique: 'recuperar_pagina', title: (n) => (n === 1 ? 'Recuperar una página que pierde clics' : `Recuperar ${n} páginas que pierden clics`), how: 'Han perdido muchos clics de Google en 4 semanas y no es temporada. Para cada una: mira en Search Console qué búsquedas bajaron y en qué posición estaban; comprueba si la página cambió (título, contenido, noindex, redirección), quién la ha adelantado en Google y si coincide con una actualización de Google. Luego actualiza el contenido (fecha, datos, lo que ahora tienen los primeros) y refuerza sus enlaces internos.', minutesPerUrl: 60, baseHours: 0, metric: 'clics', windowDays: 56 },
  contenido_ampliado: { technique: 'contenido_ampliado', title: (n) => `Ampliar el contenido de ${n} página(s)`, how: 'Páginas con muy poco texto. Amplíalas con lo que el cliente necesita saber (servicio, proceso, precios orientativos, preguntas frecuentes) o únelas a otra.', minutesPerUrl: 45, baseHours: 0, metric: 'impresiones', windowDays: 56 },
  restos_ia: { technique: 'restos_ia', title: (n) => `Quitar los restos de la IA en ${n} página(s)`, how: 'Quedan frases de una conversación con una IA o enlaces propios con la etiqueta de ChatGPT. Quita la frase y deja el enlace con su dirección limpia.', minutesPerUrl: 5, baseHours: 0, metric: 'impresiones', windowDays: 56 },
  contenido_duplicado: { technique: 'contenido_duplicado', title: (n) => `Quitar contenido duplicado en ${n} página(s)`, how: 'Páginas con el mismo texto (o casi). Busca qué bloque las repite (p. ej. un listado de entradas que incrusta otras completas). Une las que sobran con una 301 o diferencia su contenido.', minutesPerUrl: 15, baseHours: 1, metric: 'clics', windowDays: 56 },
  imagenes_alt: { technique: 'imagenes_alt', title: (n) => `Texto alternativo en las imágenes de ${n} página(s)`, how: 'Describe cada imagen en su atributo alt (qué se ve, sin rellenar con palabras clave).', minutesPerUrl: 5, baseHours: 0.5, metric: 'impresiones', windowDays: 56 },
  enlazado_interno: { technique: 'enlazado_interno', title: (n) => `Enlazar ${n} página(s) que están aisladas o muy profundas`, how: 'Enlaza estas páginas desde el menú, el pie o páginas relacionadas, para que estén a 3 clics o menos de la portada.', minutesPerUrl: 5, baseHours: 1, metric: 'posicion', windowDays: 42 },
  schema_negocio: { technique: 'schema_negocio', title: () => 'Poner los datos estructurados del negocio', how: 'Pega el código JSON-LD de la pantalla Salud web (generado con la ficha del cliente) en todas las páginas. Compruébalo con la prueba de resultados enriquecidos.', minutesPerUrl: 0, baseHours: 1, metric: 'impresiones', windowDays: 56 },
  schema_servicio: { technique: 'schema_servicio', title: (n) => `Poner los datos estructurados de ${n} servicio(s)`, how: 'En cada página de servicio, un JSON-LD de tipo Service con el nombre, la descripción, quién lo da y la zona. Solo datos que estén en la página o en la ficha.', minutesPerUrl: 10, baseHours: 0.5, metric: 'impresiones', windowDays: 56 },
  schema_producto: { technique: 'schema_producto', title: (n) => `Poner los datos estructurados de ${n} producto(s)`, how: 'Mira primero si la tienda ya los pone. Si no, un JSON-LD de tipo Product con el nombre, la foto y el precio que se ve en la página. Nunca valoraciones inventadas.', minutesPerUrl: 10, baseHours: 0.5, metric: 'ctr', windowDays: 56 },
  respuesta_directa: { technique: 'respuesta_directa', title: (n) => `Poner la respuesta al principio de ${n} página(s)`, how: 'Pon arriba un párrafo de 40 a 60 palabras que responda a la búsqueda principal y se entienda solo. Usa datos que ya estén en la página.', minutesPerUrl: 20, baseHours: 0, metric: 'impresiones', windowDays: 56 },
  schema_limpieza: { technique: 'schema_limpieza', title: (n) => `Quitar datos estructurados que no aportan en ${n} página(s)`, how: 'Quita el marcado de preguntas frecuentes (Google ya no lo muestra para casi ninguna web) y las valoraciones del propio negocio (no las admite).', minutesPerUrl: 3, baseHours: 0.5, metric: 'impresiones', windowDays: 56 },
  canibalizacion_resuelta: { technique: 'canibalizacion_resuelta', title: (n) => `Resolver la canibalización de ${n} página(s)`, how: 'Para cada búsqueda afectada (en «Qué ha encontrado»), Google alterna entre varias páginas. Elige la buena: une el contenido de las demás en ella y redirígelas (301). O diferencia cada página para una intención distinta y enlaza a la buena con el texto de la búsqueda.', minutesPerUrl: 30, baseHours: 0.5, metric: 'posicion', windowDays: 42 },
  nap_coherente: { technique: 'nap_coherente', title: () => 'Unificar nombre, dirección y teléfono', how: 'El nombre, la dirección y el teléfono deben ser idénticos en la web, la ficha de Google y los directorios. Confirma con el cliente cuáles son los buenos, corrige la web y actualiza la ficha del cliente.', minutesPerUrl: 0, baseHours: 1, metric: 'impresiones', windowDays: 56 },
  nueva_landing_servicio: { technique: 'nueva_landing_servicio', title: (n) => `Crear la página de ${n} servicio(s)`, how: 'Cada servicio necesita su propia página: qué incluye, para quién, cómo se trabaja, zona, preguntas frecuentes y llamada a la acción. Enlázala desde el menú y desde la portada.', minutesPerUrl: 0, baseHours: 0, minutesPerFinding: 240, metric: 'impresiones', windowDays: 90 },
  nueva_pagina_tema: { technique: 'nueva_pagina_tema', title: (n) => (n === 1 ? 'Crear una página para búsquedas que no tienen ninguna' : `Crear ${n} páginas para búsquedas que no tienen ninguna`), how: 'Google ya muestra la web para estas búsquedas, pero ninguna página trata el tema. Crea una página por tema, pensada para la búsqueda principal (en el título, el H1 y la URL). Cuenta qué ofreces, para quién, zona, precio orientativo o proceso, preguntas frecuentes y llamada a la acción. Enlázala desde el menú o desde las páginas relacionadas.', minutesPerUrl: 0, baseHours: 0, minutesPerFinding: 240, metric: 'clics', windowDays: 90 },
  reforzar_pagina_tema: { technique: 'reforzar_pagina_tema', title: (n) => (n === 1 ? 'Elegir y reforzar la página de un tema que Google reparte' : `Elegir y reforzar la página de ${n} temas que Google reparte`), how: 'Para cada tema, Google reparte las impresiones entre varias páginas. Usa la página indicada (ya sale en el top 20) y pon la búsqueda principal en su título y H1. Amplía la parte que responde a esas búsquedas y enlázala desde las otras páginas con ese texto. Si las otras dicen lo mismo, únelas a esta con una 301.', minutesPerUrl: 90, baseHours: 0, metric: 'clics', windowDays: 56 },
  optimizar_al_alcance: { technique: 'optimizar_al_alcance', title: (n) => (n === 1 ? 'Subir al top 3 una página que ya está cerca' : `Subir al top 3: ${n} páginas que ya están cerca`), how: 'Estas páginas salen entre la posición 4 y la 15 para las búsquedas indicadas. En cada una, lleva la búsqueda al título y al H1 si no está. Añade o amplía la sección que la responde. Revisa que el contenido sea mejor que el de los tres primeros y enlázala desde otras páginas con el texto de la búsqueda.', minutesPerUrl: 30, baseHours: 0.5, metric: 'clics', windowDays: 42 },
  retirar_pagina: { technique: 'retirar_pagina', title: (n) => (n === 1 ? 'Retirar 1 página que no aporta' : `Retirar ${n} páginas que no aportan`), how: 'Antes de borrar, mira en Search Console → Enlaces si alguna web enlaza a la página. Si tiene enlaces, no la borres: redirígela (301) a la más parecida. Si no, quita los enlaces internos hacia ella, bórrala y sácala del sitemap. Debe responder 404 o 410.', minutesPerUrl: 10, baseHours: 0.5, metric: 'impresiones', windowDays: 56 },
  redirigir_pagina: { technique: 'redirigir_pagina', title: (n) => (n === 1 ? 'Redirigir 1 página a su equivalente' : `Redirigir ${n} páginas a su equivalente`), how: 'Mira si la página tiene algo útil que le falte a la de destino y pásalo. Pon una redirección 301 a la página indicada, nunca a la portada. Cambia los enlaces internos para que vayan directos al destino.', minutesPerUrl: 10, baseHours: 0.5, metric: 'impresiones', windowDays: 56 },
  indexacion_corregida: { technique: 'indexacion_corregida', title: (n) => `Revisar ${n} página(s) que salen en Google y no encontramos en la web`, how: 'Salen en Search Console pero el rastreo no llega a ellas: enlázalas si deben existir o redirígelas si sobran.', minutesPerUrl: 5, baseHours: 0.5, metric: 'impresiones', windowDays: 42 }
};

/** Qué técnica resuelve cada tipo de hallazgo de Salud técnica. */
/**
 * Tipo de trabajo del encargo según la técnica (simulación del 27 nov, atasco 3): así Operaciones mide cuánto tarda el
 * equipo de verdad en cada tipo. Claves por defecto de Operaciones; si la cuenta no tiene esa clave, se deja vacío.
 */
const NEW_PAGE = new Set(['nueva_landing_servicio', 'nueva_landing_zona', 'pagina_zona', 'pagina_demanda', 'nueva_pagina_tema']);
const WRITING = new Set(['contenido_nuevo', 'contenido_ampliado', 'contenido_actualizado', 'reforzar_pagina_tema']);
export function techniqueWorkType(technique: string): string {
  if (NEW_PAGE.has(technique)) return 'landing';
  if (WRITING.has(technique)) return 'articulo';
  return 'cambio_web';
}

/** La receta («cómo») de una técnica, para quien hace el encargo (p. ej. el jefe de Operaciones). */
export function techniqueRecipe(technique: string): string | null {
  return RECIPES[technique]?.how ?? null;
}
/** Horas de un trabajo que no sale de hallazgos, con la misma cuenta que los demás. */
export function techniqueHours(technique: string, pages: number): number {
  const x = RECIPES[technique];
  return x ? Math.min(40, Math.max(0.5, round1(x.baseHours + (x.minutesPerUrl * pages) / 60))) : 1;
}
/** El trabajo se repite página a página: cada una es un punto del checklist. */
export const techniquePerPage = (technique: string): boolean => (RECIPES[technique]?.minutesPerUrl ?? 0) > 0;

export const KIND_TECHNIQUE: Record<string, string> = {
  'seo.http_5xx': 'error_servidor_corregido',
  'seo.http_4xx': 'error_servidor_corregido',
  'seo.fetch_error': 'error_servidor_corregido',
  'seo.redirect_chain': 'redireccion_corregida',
  'seo.link_to_redirect': 'redireccion_corregida',
  'seo.js_rendered': 'renderizado',
  'seo.slow_server': 'velocidad',
  'seo.not_https': 'https',
  'seo.sitemap_missing': 'sitemap_corregido',
  'seo.noindex_in_sitemap': 'sitemap_corregido',
  'seo.thanks_indexable': 'sitemap_corregido',
  'seo.old_page': 'paginas_ocultas',
  'seo.non200_in_sitemap': 'sitemap_corregido',
  'seo.canonical_other': 'canonical_corregido',
  'seo.canonical_broken': 'canonical_corregido',
  'seo.title_missing': 'titulo_reescrito',
  'seo.title_duplicate': 'titulo_reescrito',
  'seo.title_long': 'titulo_reescrito',
  'seo.meta_description_missing': 'meta_descripcion',
  'seo.meta_description_duplicate': 'meta_descripcion',
  'seo.h1_missing': 'encabezados',
  'seo.h1_multiple': 'encabezados',
  'seo.thin_content': 'contenido_ampliado',
  'seo.duplicate_content': 'contenido_duplicado',
  'seo.near_duplicate': 'contenido_duplicado',
  'seo.sample_page': 'retirar_pagina',
  'seo.past_year': 'anio_quitado',
  'seo.broken_form': 'formulario_arreglado',
  'seo.dead_button': 'botones_arreglados',
  'seo.ai_leftover': 'restos_ia',
  'seo.ai_tagged_links': 'restos_ia',
  'seo.images_without_alt': 'imagenes_alt',
  'seo.orphan_in_sitemap': 'enlazado_interno',
  'seo.deep_page': 'enlazado_interno',
  'seo.schema_org_missing': 'schema_negocio',
  'seo.schema_fields_missing': 'schema_negocio',
  'seo.schema_faq': 'schema_limpieza',
  'seo.schema_self_reviews': 'schema_limpieza',
  'seo.gsc_page_not_crawled': 'indexacion_corregida',
  'seo.nap_name_mismatch': 'nap_coherente',
  'seo.nap_phone_mismatch': 'nap_coherente',
  'seo.nap_phone_missing': 'nap_coherente',
  'seo.nap_address_mismatch': 'nap_coherente',
  'seo.service_page_missing': 'nueva_landing_servicio',
  'seo.cannibalization': 'canibalizacion_resuelta',
  'seo.topic_new_page': 'nueva_pagina_tema',
  'seo.topic_unclear_page': 'reforzar_pagina_tema',
  'seo.striking_distance': 'optimizar_al_alcance',
  'seo.low_ctr': 'titulo_reescrito',
  // Vigilancia continua (parte 0, 26 nov 2026).
  'seo.page_drop': 'recuperar_pagina',
  'seo.redirect_loop': 'redireccion_corregida',
  'seo.zone_page_missing': 'pagina_zona',
  'seo.serp_same_intent': 'unificar_o_diferenciar',
  'seo.traffic_drop_diagnosed': 'investigar_caida',
  'seo.content_decay': 'contenido_actualizado',
  'seo.demand_no_page': 'pagina_demanda',
  'seo.soft_404': 'corregir_soft_404',
  'seo.soft_404_site': 'corregir_soft_404',
  'seo.staging_links': 'quitar_staging',
  'seo.internal_nofollow': 'quitar_nofollow_interno',
  'seo.schema_inconsistent': 'nap_coherente',
  'seo.seo_plugins_conflict': 'un_plugin_seo',
  'seo.hacked_queries': 'limpiar_hackeo',
  'seo.hacked_pages': 'limpiar_hackeo',
  'seo.money_page_changed': 'indexacion_corregida',
  'seo.money_pages_unreadable': 'indexacion_corregida',
  'seo.old_nap_found': 'nap_antiguo_corregido',
  'seo.doorway_pages': 'contenido_duplicado',
  'seo.geogrid_weak': 'optimizar_ficha_zona',
  'seo.geogrid_drop': 'optimizar_ficha_zona',
  'seo.maps_spam': 'denunciar_spam',
  'seo.gbp_closed': 'ficha_google_corregida',
  'seo.gbp_changed': 'ficha_google_corregida',
  'seo.reviews_behind': 'campana_resenas',
  'seo.reviews_stalled': 'campana_resenas',
  'seo.rank_drop': 'recuperar_pagina',
  'seo.lost_local_pack': 'recuperar_mapa',
  'seo.robots_blocks_resources': 'robots_corregido',
  'seo.sitemap_blocked': 'sitemap_corregido',
  'seo.ai_crawlers_blocked': 'robots_corregido',
  'seo.external_broken': 'enlaces_externos_corregidos',
  'seo.link_gap': 'enlaces_externos',
  'seo.ai_competitor_only': 'citaciones_locales',
  'seo.ai_question_gap': 'respuesta_directa',
  'seo.page_regressed': 'error_servidor_corregido',
  'seo.viewport_missing': 'adaptar_movil',
  'seo.mixed_content': 'https',
  'seo.images_unsized': 'imagenes_optimizadas',
  'seo.images_heavy': 'imagenes_optimizadas',
  'seo.anchor_generic': 'enlazado_interno',
  'seo.hreflang_invalid': 'idiomas_corregidos',
  'seo.hreflang_not_reciprocal': 'idiomas_corregidos',
  'seo.hreflang_broken': 'idiomas_corregidos',
  'seo.lang_missing': 'idiomas_corregidos',
  'seo.site_down': 'error_servidor_corregido',
  'seo.home_error': 'error_servidor_corregido',
  'seo.home_noindex': 'indexacion_corregida',
  'seo.robots_block_all': 'robots_corregido',
  'seo.not_indexed': 'indexacion_corregida',
  'seo.google_sin_indexar': 'contenido_ampliado',
  'seo.google_sin_rastrear': 'enlazado_interno',
  'seo.google_datos_error': 'datos_marcados',
  'seo.google_sitemap': 'sitemap_corregido',
  'seo.cambio_peor': 'repasar_cambio',
  'seo.ssl_expiring': 'https',
  'seo.cwv_slow': 'velocidad',
  'seo.cwv_average': 'velocidad',
  // Diagnóstico de las webs conectadas (lib/web/diagnostico, 31 dic 2026).
  'web.telefono_sin_enlace': 'telefono_pulsable',
  'web.sin_llamada': 'llamada_accion',
  'web.articulo_sin_llamada': 'llamada_accion',
  'web.boton_sin_nombre': 'accesibilidad_web',
  'web.zoom_bloqueado': 'accesibilidad_web',
  'web.sin_textos_legales': 'legal_web',
  'web.sin_aviso_legal': 'legal_web',
  'web.medir_sin_permiso': 'medicion_web',
  'web.sin_medicion': 'medicion_web',
  'web.imagen_principal_tarde': 'imagen_principal',
  'web.texto_de_relleno': 'contenido_ampliado',
  'web.anio_antiguo': 'pie_corregido',
  'web.menu_roto': 'menu_web',
  'web.fuera_del_menu': 'menu_web',
  'web.sin_migas': 'migas_web',
  'web.contactos_sin_medir': 'contactos_medidos',
  'web.sin_boton_contacto': 'boton_contacto',
  'web.contacto_vacio': 'formulario_arreglado',
  'web.formulario_roto': 'formulario_arreglado',
  'web.mapa_roto': 'sitemap_corregido',
  'web.idiomas_sin_unir': 'idiomas_unidos',
  'web.sin_traducir': 'paginas_traducidas',
  'web.pregunta_sin_respuesta': 'respuesta_directa',
  'web.servicio_sin_datos': 'schema_servicio',
  'web.producto_sin_datos': 'schema_producto',
  'web.categoria_sin_texto': 'categoria_presentada',
  'web.producto_sin_texto': 'producto_descrito',
  'web.producto_repetido': 'datos_tienda',
  'web.medidas_no_cuadran': 'datos_tienda',
  'web.producto_incompleto': 'datos_tienda',
  'web.texto_copiado': 'datos_tienda',
  'web.productos_sin_codigo': 'datos_tienda',
  'web.precio_sin_iva': 'datos_producto_google',
  'web.producto_dos_veces': 'datos_producto_google',
  'web.aviso_agotado_de_mas': 'producto_agotado',
  'web.agotado_en_google': 'producto_agotado',
  'web.wordpress_antiguo': 'actualizar_web',
  'web.plugins_antiguos': 'actualizar_web',
  'web.plugin_con_fallo': 'actualizar_web',
  'web.sin_copias': 'mantenimiento_web',
  'web.errores_a_la_vista': 'mantenimiento_web',
  'web.tienda_cerrada': 'mantenimiento_web',
  'web.php_antiguo': 'mantenimiento_web',
  'web.tareas_atrasadas': 'mantenimiento_web',
  'web.correo_sin_configurar': 'mantenimiento_web',
  'web.avisos_fallan': 'avisos_contacto',
  'web.formulario_sin_destino': 'avisos_contacto',
  'web.destino_no_recibe': 'avisos_contacto',
  'web.correo_no_llega': 'avisos_contacto'
};

/** Mejoran la web o el negocio, no los clics de Google: no se promete lo que no se va a ver. */
export const SIN_CLICS: ReadonlySet<string> = new Set(['telefono_pulsable', 'botones_arreglados', 'paginas_ocultas', 'llamada_accion', 'accesibilidad_web', 'legal_web', 'medicion_web', 'imagen_principal', 'pie_corregido', 'actualizar_web', 'mantenimiento_web', 'menu_web', 'migas_web', 'contactos_medidos', 'boton_contacto', 'datos_tienda', 'datos_producto_google', 'datos_marcados', 'repasar_cambio', 'robots_corregido', 'formulario_arreglado', 'avisos_contacto', 'idiomas_unidos', 'producto_agotado', 'coletilla_titulos', 'restos_ia', 'h1_comentarios']);

/** Avisos con receta que no crean propuesta: pedir reseñas depende del cliente y lo cubre su programa (Estrategia → Reseñas). */
export const NO_PROPOSAL: ReadonlySet<string> = new Set(['seo.reviews_behind', 'seo.reviews_stalled']);

/** Trabajos de texto para Google: no se proponen en páginas que no deben posicionar. */
const PARA_POSICIONAR = new Set(['titulo_reescrito', 'meta_descripcion', 'encabezados', 'contenido_ampliado']);
/** Cerrar la web solo a los que entrenan modelos es una decisión, no un fallo: el repaso lo deja como informativo. */
const soloEntrenan = (f: PlanFinding) => f.kind === 'seo.ai_crawlers_blocked' && f.severity === 'info';
const sobra = (technique: string, url: string | null) => Boolean(url) && ((PARA_POSICIONAR.has(technique) && noDebePosicionar(url!)) || (technique === 'contenido_ampliado' && esContacto(url!)));

/** El H1 de plantilla va como cambio de la web: lo hace una persona en el tema, no Brain página a página. */
const PLANTILLA = 'web_cambio';
/** Páginas con el mismo H1 sobrante a partir de las cuales se entiende que lo pone la plantilla. */
export const MIN_PLANTILLA = 5;
// La cifra del principio no cuenta: «0 comentarios» y «3 comentarios» son el mismo H1; «Habitación 1» y «Habitación 2», no.
const claveH1 = (t: string) => esRotuloComentarios(t) ? 'comentarios' : t.trim().replace(/\s+/g, ' ').replace(/^\d+ /, '').toLowerCase();
/**
 * H1 que se repiten igual en muchas páginas con varios H1: los pone la plantilla del tema y son UN arreglo. Una página solo
 * entra si, sin ellos, le queda como mucho un H1; si no, sigue necesitando trabajo a mano.
 */
/** El rótulo de los comentarios lo arregla Brain para toda la web; los demás H1 de la plantilla, una persona. */
const COMENTARIOS = 'h1_comentarios';
function h1DePlantilla(list: PlanFinding[]): { textos: string[]; suyos: PlanFinding[] } {
  const paginas = new Map<string, { texto: string; n: number }>();
  for (const f of list) {
    for (const [k, t] of new Map((f.h1 ?? []).map((t) => [claveH1(t), t.trim().replace(/\s+/g, ' ')]))) {
      if (k) paginas.set(k, { texto: paginas.get(k)?.texto ?? t, n: (paginas.get(k)?.n ?? 0) + 1 });
    }
  }
  const repetidos = new Map([...paginas].filter(([, v]) => v.n >= MIN_PLANTILLA));
  const suyos = list.filter((f) => {
    const quedan = (f.h1 ?? []).filter((t) => !repetidos.has(claveH1(t)));
    return quedan.length <= 1 && quedan.length < (f.h1?.length ?? 0);
  });
  const vistos = new Set(suyos.flatMap((f) => (f.h1 ?? []).map(claveH1)));
  return { textos: [...repetidos].filter(([k]) => vistos.has(k)).sort((a, b) => b[1].n - a[1].n).map(([, v]) => v.texto), suyos };
}
export const COLETILLA = 'coletilla_titulos';
const LARGO_TITULO = 65;
/** «Tema - Nombre largo de la web | Marca» → tema, lo que se repite y la marca corta. Sin dos tramos detrás no hay marca corta que proponer. */
function partirTitulo(t: string): { tema: string; cola: string; marca: string } | null {
  // Trozos y separadores alternos: el tema puede llevar los suyos, así que se cuentan los dos últimos tramos.
  const x = t.trim().replace(/\s+/g, ' ').split(/( [-–—|·»] )/);
  const marca = x.at(-1)!;
  return x.length >= 5 && marca.length >= 2 && marca.length <= 25 ? { tema: x.slice(0, -4).join(''), cola: x.slice(-4).join('').trim(), marca } : null;
}
/**
 * Títulos largos por la misma coletilla: la pone el plugin de SEO y se arregla una vez. Solo entran los que caben con la marca
 * corta; el resto hay que escribirlos de nuevo. Los avisos no se tocan: si esta propuesta se descarta, vuelven a pedirse uno a uno (plan.ts).
 */
export function titulosConColetilla<T extends { url: string | null; titulo?: string | null }>(list: T[]): { cola: string; marca: string; suyos: T[] } | null {
  const grupos = new Map<string, { marca: string; suyos: T[] }>();
  for (const f of list) {
    const p = f.url && f.titulo ? partirTitulo(f.titulo) : null;
    if (!p || `${p.tema} | ${p.marca}`.length > LARGO_TITULO) continue;
    const g = grupos.get(p.cola) ?? { marca: p.marca, suyos: [] };
    g.suyos.push(f);
    grupos.set(p.cola, g);
  }
  const [mayor] = [...grupos].sort((a, b) => b[1].suyos.length - a[1].suyos.length);
  return mayor && mayor[1].suyos.length >= MIN_PLANTILLA ? { cola: mayor[0], ...mayor[1] } : null;
}
function recetaColetilla(cola: string, marca: string): Recipe {
  return {
    technique: COLETILLA,
    title: (n) => `Acortar la coletilla de los títulos (${n} páginas)`,
    // La guía de la tarea usa estos pasos: así se ven la coletilla y la marca de este caso.
    how: `En el plugin de SEO, abre la plantilla de título de las entradas (Yoast: Ajustes, Tipos de contenido).\nAl final está el nombre de la web, que da «${cola}».\nQuítalo y escribe en su lugar «${marca}».\nHaz lo mismo en la plantilla de las páginas, si también lo lleva.\nGuarda y vacía la caché de la web.\nAbre dos o tres páginas: en la pestaña del navegador, el título acaba en «${marca}».`,
    minutesPerUrl: 0,
    baseHours: 0.5,
    metric: 'ctr',
    windowDays: 28
  };
}
function recetaPlantilla(textos: string[]): Recipe {
  const corto = (t: string) => `«${t.length > 60 ? `${t.slice(0, 60)}…` : t}»`;
  return {
    technique: PLANTILLA,
    title: (n) => `Quitar de la plantilla el H1 ${corto(textos[0])} (${n} páginas)`,
    how: `Busca en la plantilla del tema el H1 que se repite: ${corto(textos[0])}.${textos.length > 1 ? ` También: ${textos.slice(1, 3).map(corto).join(', ')}.` : ''}\nCámbialo allí una sola vez por un H2 o un párrafo, con el mismo aspecto.\nNo lo cambies página a página: al salir igual en tantas, casi seguro lo pone la plantilla.\nMira después dos o tres páginas: debe quedar un solo H1, el que dice de qué trata.`,
    minutesPerUrl: 0,
    baseHours: 1,
    metric: 'posicion',
    windowDays: 42
  };
}

const SEV_WEIGHT: Record<PlanSeverity, number> = { critico: 8, importante: 4, aviso: 2, info: 1 };
const SEV_ORDER: PlanSeverity[] = ['critico', 'importante', 'aviso', 'info'];

const round1 = (n: number) => Math.round(n * 10) / 10;
/** «1 página(s)» → «1 página»; «3 página(s)» → «3 páginas» (también servicio, tema). */
export const plural = (t: string) => t.replace(/\b1 (página|servicio|tema|producto|categoría)\(s\)/g, '1 $1').replace(/(\d+) (página|servicio|tema|producto|categoría)\(s\)/g, '$1 $2s');

/**
 * Propuestas a partir de los hallazgos abiertos. «impressions» = impresiones (90 días) por URL en Search Console;
 * «monthlyHours» = horas del proyecto al mes (null = sin límite). Las propuestas salen ordenadas por prioridad.
 */
export function buildPlan(findings: PlanFinding[], impressions: Map<string, number>, monthlyHours: number | null, labels: Record<string, string> = {}, techniqueFactor: Map<string, number> = new Map()): PlanDraft[] {
  const byTech = new Map<string, PlanFinding[]>();
  for (const f of findings) {
    const t = KIND_TECHNIQUE[f.kind];
    if (!t || NO_PROPOSAL.has(f.kind) || soloEntrenan(f) || sobra(t, f.url)) continue;
    byTech.set(t, [...(byTech.get(t) ?? []), f]);
  }
  const deH1 = h1DePlantilla((byTech.get('encabezados') ?? []).filter((f) => f.kind === 'seo.h1_multiple' && f.url));
  const { textos } = deH1;
  // Una página cuyos H1 parecen todos el rótulo (una titulada «Comentarios») no es de plantilla: se mira a mano.
  const suyos = deH1.suyos.filter((f) => !f.h1!.every(esRotuloComentarios));
  if (suyos.length) {
    const aMano = byTech.get('encabezados')!.filter((f) => !suyos.includes(f));
    if (aMano.length) byTech.set('encabezados', aMano);
    else byTech.delete('encabezados');
    const suelta = (f: PlanFinding) => f.h1!.filter((t) => !esRotuloComentarios(t)).length === 1;
    const coment = suyos.filter((f) => suelta(f) && f.h1!.some(esRotuloComentarios));
    const otros = suyos.filter((f) => !coment.includes(f));
    if (coment.length) byTech.set(COMENTARIOS, coment);
    if (otros.length) byTech.set(PLANTILLA, otros);
  }
  const coletilla = titulosConColetilla((byTech.get('titulo_reescrito') ?? []).filter((f) => f.kind === 'seo.title_long'));
  if (coletilla) {
    const resto = byTech.get('titulo_reescrito')!.filter((f) => !coletilla.suyos.includes(f));
    if (resto.length) byTech.set('titulo_reescrito', resto);
    else byTech.delete('titulo_reescrito');
    byTech.set(COLETILLA, coletilla.suyos);
  }
  const drafts: PlanDraft[] = [];
  for (const [technique, list] of byTech) {
    const plantilla = technique === PLANTILLA || technique === COMENTARIOS || technique === COLETILLA;
    const r = technique === PLANTILLA ? recetaPlantilla(textos.filter((t) => !esRotuloComentarios(t))) : technique === COLETILLA ? recetaColetilla(coletilla!.cola, coletilla!.marca) : RECIPES[technique];
    // URLs únicas, las que más se ven primero; los hallazgos sin URL (de todo el sitio) siempre entran.
    const urlImpr = new Map<string, number>();
    for (const f of list) if (f.url) urlImpr.set(f.url, impressions.get(f.url) ?? 0);
    const peso = new Map<string, number>();
    for (const f of list) if (f.url && f.peso) peso.set(f.url, Math.max(peso.get(f.url) ?? 0, f.peso));
    const ranked = [...urlImpr.entries()].sort((a, b) => b[1] - a[1] || (peso.get(b[0]) ?? 0) - (peso.get(a[0]) ?? 0) || a[0].localeCompare(b[0]));
    const batch = ranked.slice(0, plantilla ? ranked.length : (TANDA[technique] ?? BATCH)).map(([u]) => u);
    const inBatch = new Set(batch);
    const chosen = list.filter((f) => !f.url || inBatch.has(f.url));
    const severity = SEV_ORDER.find((s) => chosen.some((f) => f.severity === s)) ?? 'info';
    // Impacto: lo que se ven esas páginas o, si es mayor, lo que se ven las búsquedas o temas afectados (una canibalización
    // o un tema sin página pesan por sus búsquedas, no por una página concreta).
    const pageImpr = batch.reduce((s, u) => s + (urlImpr.get(u) ?? 0), 0);
    const findingImpr = chosen.reduce((s, f) => s + (f.impressions ?? 0), 0);
    const impr = Math.max(pageImpr, findingImpr);
    const pages = batch.length;
    // Valor de negocio (si se sabe): un servicio prioritario del cliente pesa más; lo que no le interesa, menos.
    const vals = chosen.map((f) => f.valor).filter((v): v is number => typeof v === 'number');
    const valor = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
    const valueFactor = valor !== null ? 0.6 + 0.2 * valor : 1;
    const perFindingH = r.minutesPerFinding ? (r.minutesPerFinding * chosen.filter((f) => !f.url).length) / 60 : 0;
    const hours = Math.min(40, Math.max(0.5, round1(r.baseHours + (r.minutesPerUrl * pages) / 60 + perFindingH)));
    // Esfuerzo: a igual impacto, antes lo que cuesta menos (0,5 h → ×0,98; 4 h → ×0,83; 20 h → ×0,5).
    const effortFactor = 1 / (1 + hours / 20);
    const gainPerMonth = Math.round(chosen.reduce((a, f) => a + (f.gain ?? 0), 0));
    const score = round1(SEV_WEIGHT[severity] * (1 + Math.log10(1 + Math.max(pages, 1))) * (1 + Math.log10(1 + impr) / 2) * valueFactor * effortFactor * 1.2);
    // Lo importante nunca baja de media: un 404 en dos páginas no es «baja» aunque se vea poco.
    const priority: 1 | 2 | 3 = severity === 'critico' || score >= 14 ? 1 : severity === 'importante' || score >= 5 ? 2 : 3;
    const estHours = hours;
    const queries = chosen
      .filter((f) => f.query)
      .sort((a, b) => (b.impressions ?? 0) - (a.impressions ?? 0))
      .map((f) => `${f.query}${f.impressions ? ` (${f.impressions} impresiones en 90 días)` : ''}`);
    const kinds: Record<string, number> = {};
    for (const f of chosen) kinds[f.kind] = (kinds[f.kind] ?? 0) + 1;
    const rest = ranked.length - batch.length;
    // De esta descripción salen los pasos de la tarea (web_cambio no tiene receta fija): solo pasos y unos ejemplos.
    const lines = plantilla ? [r.how, `Páginas de ejemplo: ${batch.filter((u) => !esContacto(u)).slice(0, 3).join(' ')}`, 'Cuando esté hecho, vuelve a pasar la auditoría (Proyectos → Salud): lo arreglado se cierra solo.'] : [
      r.how,
      '',
      '**Qué ha encontrado la auditoría:**',
      ...Object.entries(kinds).map(([k, n]) => `- ${labels[k] ?? k}: ${n}`),
      ...(queries.length ? ['', '**Cuáles:**', ...queries.map((q) => `- ${q}`)] : []),
      ...(batch.length ? ['', `**Páginas (${batch.length}${rest > 0 ? ` de ${ranked.length}; el resto irá en la siguiente tanda` : ''}):**`, ...batch.map((u) => `- ${u}${urlImpr.get(u) ? ` (${urlImpr.get(u)} impresiones en 90 días)` : ''}`)] : []),
      '',
      'Cuando esté hecho, vuelve a pasar la auditoría (Proyectos → Salud): lo arreglado se cierra solo.'
    ];
    drafts.push({
      technique,
      // Una página nueva dice de qué es: sin eso, quien la coge no sabe qué crear.
      title: NEW_PAGE.has(technique) && chosen.length === 1 && chosen[0].query ? `Crear una página sobre «${chosen[0].query.slice(0, 80)}»` : plural(r.title(r.minutesPerFinding ? chosen.length : pages)),
      description: lines.join('\n'),
      findingIds: chosen.map((f) => f.id),
      // Sin páginas: es un arreglo del tema. Lo que se comprueba, página a página, son sus hallazgos.
      urls: plantilla ? [] : batch,
      priority,
      score,
      estHours,
      hypothesis: SIN_CLICS.has(technique) ? {} : { metric: r.metric, direction: 'sube', windowDays: r.windowDays },
      evidence: { kinds, pages, pagesTotal: ranked.length, impressions: impr, severity, gainPerMonth, valor, ...(techniqueFactor.has(technique) ? { factorTecnica: techniqueFactor.get(technique) } : {}) }
    });
  }
  // Parte 11: lo aprendido entre clientes solo ordena DENTRO de cada prioridad (nunca sube ni baja de prioridad).
  const f = (d: PlanDraft) => d.score * (techniqueFactor.get(d.technique) ?? 1);
  drafts.sort((a, b) => a.priority - b.priority || f(b) - f(a));
  if (monthlyHours !== null && monthlyHours > 0) {
    let used = 0;
    for (const d of drafts) {
      used += d.estHours;
      if (used > monthlyHours) d.evidence.overHours = true;
    }
  }
  return drafts;
}

// --- Reparto por meses (26 nov 2026) -------------------------------------------------------------------------------

export type ScheduleItem = { id: string; estHours: number; priority: number; severity?: string | null };
/**
 * Reparte las propuestas pendientes (ya ordenadas por prioridad) en meses con las horas del proyecto: el mes actual
 * tiene lo que queda tras lo aprobado este mes. Lo crítico va siempre este mes. Una propuesta más grande que un mes
 * entero ocupa su propio mes. Sin horas definidas, todo es «este mes». Devuelve el índice de mes de cada una (0 = este).
 */
export function scheduleMonths(items: ScheduleItem[], monthlyHours: number | null, usedThisMonth: number): Map<string, number> {
  const out = new Map<string, number>();
  if (!monthlyHours || monthlyHours <= 0) {
    for (const i of items) out.set(i.id, 0);
    return out;
  }
  const used: number[] = [Math.max(0, usedThisMonth)];
  for (const i of items) {
    if (i.severity === 'critico') {
      out.set(i.id, 0);
      used[0] += i.estHours;
      continue;
    }
    let m = 0;
    for (;;) {
      used[m] ??= 0;
      const room = monthlyHours - used[m];
      if (i.estHours <= room + 1e-9 || (used[m] === 0 && i.estHours > monthlyHours)) break;
      m++;
      if (m > 24) break;
    }
    used[m] = (used[m] ?? 0) + i.estHours;
    out.set(i.id, m);
  }
  return out;
}

/** Por qué una propuesta está donde está, en una línea (para la pantalla). */
export function whyLine(e: { impressions?: number; gainPerMonth?: number; valor?: number | null; severity?: string }, estHours: number): string {
  const parts: string[] = [];
  if (e.severity === 'critico') parts.push('es grave: va primero');
  else if (e.severity === 'importante') parts.push('es importante');
  if (e.impressions) parts.push(`${e.impressions.toLocaleString('es-ES')} impresiones en 90 días`);
  if (e.gainPerMonth) parts.push(`≈ +${e.gainPerMonth.toLocaleString('es-ES')} clics/mes posibles (${Math.round(e.gainPerMonth / Math.max(estHours, 0.5)).toLocaleString('es-ES')} por hora de trabajo)`);
  if (e.valor != null) parts.push(e.valor >= 3 ? 'toca un servicio prioritario del cliente' : e.valor >= 2 ? 'toca un servicio del cliente' : e.valor <= 0.5 ? 'puede no interesarle al cliente' : 'no es un servicio suyo');
  parts.push(`${estHours.toLocaleString('es-ES', { maximumFractionDigits: 1 })} h`);
  return parts.join(' · ');
}
