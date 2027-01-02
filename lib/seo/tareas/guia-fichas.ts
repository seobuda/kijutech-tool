// SEO · fichas de explicación para quien empieza (29 dic 2026; docs/tareas/ESPECIFICACION-TAREAS.md §3). PURO: solo textos.
// Una ficha por técnica. La verdad técnica son las recetas de lib/seo/plan/rules.ts: si cambia una, se cambia aquí. Límites de
// palabras y tono: tests/seo-tareas-guia.test.ts. Lo que depende del caso (páginas, apariciones) lo añade guia.ts.
import type { TipoTarea } from '@/components/tareas/tipos';

export type Ficha = {
  para: string;
  /** Hasta 24 palabras: detrás van los datos del caso. */
  que: string;
  /** Lo mismo cuando la tarea es de una sola página. */
  queUna?: string;
  gana: string;
  concepto: [pregunta: string, respuesta: string];
  pasos: string[];
  bien: string;
  error: string;
};

const WP_ABRIR = 'Abre la página en WordPress';

/** Con este paso empieza la tarea de llevar un texto a una página que ya existe. */
export const PASO_EN_PAGINA = 'Abre el borrador desde la ficha del artículo';
/** Tipo de cada técnica del plan. Lo que no está aquí es «otro». */
export const TIPO_TECNICA: Record<string, TipoTarea> = {
  enlazado_interno: 'enlaces',
  telefono_pulsable: 'error',
  anio_quitado: 'contenido',
  botones_arreglados: 'error',
  paginas_ocultas: 'estructura',
  llamada_accion: 'contenido',
  accesibilidad_web: 'estructura',
  legal_web: 'otro',
  medicion_web: 'otro',
  imagen_principal: 'estructura',
  pie_corregido: 'contenido',
  actualizar_web: 'estructura',
  menu_web: 'estructura',
  migas_web: 'estructura',
  contactos_medidos: 'otro',
  boton_contacto: 'otro',
  categoria_presentada: 'contenido',
  producto_descrito: 'contenido',
  producto_agotado: 'contenido',
  datos_tienda: 'error',
  datos_producto_google: 'error',
  datos_marcados: 'error',
  repasar_cambio: 'otro',
  mantenimiento_web: 'estructura',
  quitar_nofollow_interno: 'enlaces',
  enlaces_externos: 'enlaces',

  contenido_nuevo: 'contenido',
  contenido_actualizado: 'contenido',
  contenido_ampliado: 'contenido',
  restos_ia: 'contenido',
  contenido_duplicado: 'contenido',
  recuperar_pagina: 'contenido',
  optimizar_al_alcance: 'contenido',
  reforzar_pagina_tema: 'contenido',
  canibalizacion_resuelta: 'contenido',
  unificar_o_diferenciar: 'contenido',
  nueva_landing_servicio: 'contenido',
  nueva_landing_zona: 'contenido',
  nueva_pagina_tema: 'contenido',
  pagina_demanda: 'contenido',
  pagina_zona: 'contenido',
  imagenes_alt: 'contenido',

  error_servidor_corregido: 'error',
  redireccion_corregida: 'error',
  enlaces_externos_corregidos: 'error',
  corregir_soft_404: 'error',
  indexacion_corregida: 'error',
  retirar_pagina: 'contenido',
  redirigir_pagina: 'contenido',
  https: 'error',
  quitar_staging: 'error',
  limpiar_hackeo: 'error',
  renderizado: 'error',

  titulo_reescrito: 'estructura',
  meta_descripcion: 'estructura',
  encabezados: 'estructura',
  coletilla_titulos: 'estructura',
  h1_comentarios: 'estructura',
  canonical_corregido: 'estructura',
  sitemap_corregido: 'estructura',
  robots_corregido: 'error',
  formulario_arreglado: 'error',
  avisos_contacto: 'error',
  idiomas_unidos: 'estructura',
  paginas_traducidas: 'contenido',
  idiomas_corregidos: 'estructura',
  schema_negocio: 'estructura',
  schema_servicio: 'estructura',
  schema_producto: 'estructura',
  respuesta_directa: 'contenido',
  schema_limpieza: 'estructura',
  un_plugin_seo: 'estructura',
  velocidad: 'estructura',
  imagenes_optimizadas: 'estructura',
  adaptar_movil: 'estructura',
  arquitectura: 'estructura',
  web_cambio: 'estructura',

  ficha_google: 'otro',
  ficha_google_corregida: 'otro',
  recuperar_mapa: 'otro',
  optimizar_ficha_zona: 'otro',
  denunciar_spam: 'otro',
  campana_resenas: 'otro',
  respuesta_resenas: 'otro',
  nap_coherente: 'otro',
  nap_antiguo_corregido: 'otro',
  citaciones_locales: 'otro',
  digital_pr: 'otro',
  investigar_caida: 'otro',
  otra: 'otro'
};

const PAGINA_ZONA: Ficha = {
  para: 'Para que encuentren al cliente quienes buscan en esa zona.',
  que: 'Hay gente que busca el servicio con el nombre de la zona y la web no tiene una página que responda.',
  gana: 'Opciones de salir en las búsquedas de esa zona. Una página nueva suele tardar meses.',
  concepto: ['¿Qué es una página puerta?', 'Una copia de otra página con el nombre del pueblo cambiado. Google lo considera una trampa y puede dejar de mostrarla.'],
  pasos: [
    'Pide al cliente trabajos, fotos y datos reales de esa zona. Si no hay nada propio, para y avisa.',
    'Crea la página con su título y su H1, que es el título principal.',
    'Cuenta trabajos hechos allí, barrios, desplazamiento y precios o condiciones.',
    'Publícala y enlázala desde la página del servicio.',
    'Léela al lado de las otras zonas: no deben parecerse.'
  ],
  bien: 'La página cuenta cosas reales de la zona y se llega desde la del servicio.',
  error: 'Copiar otra página y cambiar solo el nombre del pueblo.'
};

/** Fichas por técnica del plan. */
export const FICHAS: Record<string, Ficha> = {
  error_servidor_corregido: {
    para: 'Para que nadie acabe en una página de error.',
    que: 'Hay páginas que no se abren y dan error. El visitante se va, y Google deja de mostrarlas.',
    queUna: 'La página no se abre y da error. El visitante se va, y Google deja de mostrarla.',
    gana: 'Una visita sin cortes. Solo recuperas visitas si la página ya las tenía antes del fallo.',
    concepto: ['¿Qué son 404, 500 y 301?', 'Un 404 es que la página no existe. Un 500 es que la web falla. Un 301 lleva de una dirección antigua a otra nueva.'],
    pasos: [
      'Abre la dirección en una ventana privada. Si sale un error 500, avisa a quien lleva lo técnico.',
      'Decide si esa página debe existir. Si dudas, pregunta a tu responsable.',
      'Si debe existir, búscala en WordPress: puede estar en borrador o en la papelera.',
      'Si ya no hace falta, redirígela con un 301 a la página más parecida.',
      'Quita o cambia los enlaces de la web que apuntan a la dirección rota.'
    ],
    bien: 'Cada dirección abre una página correcta o lleva a otra que trata lo mismo.',
    error: 'Mandar todas las páginas rotas a la portada.'
  },
  redireccion_corregida: {
    para: 'Para que cada enlace lleve directo a su página, sin rodeos.',
    que: 'Hay enlaces que pasan por direcciones antiguas antes de llegar, o que no llegan nunca. Cada salto de más hace la web más lenta.',
    gana: 'Una web más ágil y más fácil de recorrer para Google. No esperes más visitas solo por esto.',
    concepto: ['¿Qué es una redirección?', 'Un aviso que lleva de una dirección a otra. La permanente se llama 301. Varias seguidas forman una cadena.'],
    pasos: [
      'Abre la dirección y mira en qué página acabas: esa es la dirección final.',
      'Busca en la web los enlaces que usan la dirección antigua.',
      'Cambia cada enlace por la dirección final y pulsa Actualizar.',
      'En el plugin de redirecciones, haz que las que llevan a otra vayan directas a la dirección final.',
      'Prueba la dirección antigua: debe llegar en un solo salto.'
    ],
    bien: 'Los enlaces van directos y ninguna redirección necesita más de un salto.',
    error: 'Borrar la redirección antigua: otras webs pueden seguir enlazándola.'
  },
  renderizado: {
    para: 'Para que Google pueda leer el texto principal de la web.',
    que: 'El texto principal aparece solo cuando el navegador ejecuta JavaScript. Google puede tardar en verlo o no verlo.',
    gana: 'Que Google lea todo el contenido. Las visitas solo pueden subir si antes no lo veía.',
    concepto: ['¿Qué es JavaScript?', 'Código que pinta partes de la web al abrirla. El HTML, en cambio, es el texto que llega de entrada y que Google lee mejor.'],
    pasos: [
      'Abre la página, pulsa Ctrl + U y busca una frase del texto con Ctrl + F.',
      'Si la frase no sale, ese texto depende de JavaScript. Apunta qué bloque es.',
      'Mira qué lo pinta: el tema, el constructor de páginas o un plugin.',
      'Busca en sus ajustes cómo cargarlo desde el principio. Si no hay, pásalo a quien desarrolla la web.',
      'Vacía la caché y repite la prueba del primer paso.'
    ],
    bien: 'La frase aparece al mirar el código con Ctrl + U.',
    error: 'Darlo por bueno porque tú ves el texto en pantalla.'
  },
  velocidad: {
    para: 'Para que la web cargue antes y la gente no se vaya.',
    que: 'La web tarda más de lo normal en cargar. Quien espera demasiado se marcha, sobre todo en el móvil.',
    gana: 'Una visita más cómoda. La velocidad pesa poco en Google: no esperes una gran subida.',
    concepto: ['¿Qué es la caché?', 'Una copia ya preparada de cada página. Así la web la entrega al momento, sin montarla de nuevo en cada visita.'],
    pasos: [
      'Mide la portada y dos páginas en PageSpeed Insights y guarda los resultados.',
      'Comprueba que la caché de página está activada en su plugin o en el hosting.',
      'Haz una copia de seguridad y desactiva los plugins que no se usan, de uno en uno.',
      'Si el servidor sigue lento, pide al hosting que lo revise.',
      'Mide otra vez las mismas páginas y apunta el antes y el después.'
    ],
    bien: 'La segunda medición sale mejor que la primera en las mismas páginas.',
    error: 'Cambiar varias cosas a la vez y no saber cuál ha funcionado.'
  },
  https: {
    para: 'Para que la web sea segura y el navegador no asuste a nadie.',
    que: 'Parte de la web no usa una conexión segura, o su certificado va a caducar. El navegador puede avisar a quien entra.',
    gana: 'Confianza: nadie verá el aviso de «no es seguro». No esperes más visitas solo por esto.',
    concepto: ['¿Qué es HTTPS?', 'La conexión segura de una web. Necesita un certificado, un documento digital que hay que renovar cada cierto tiempo.'],
    pasos: [
      'Haz una copia de seguridad de la web.',
      'Abre el panel del hosting e instala o renueva el certificado.',
      'Activa la redirección permanente (301) de HTTP a HTTPS en toda la web.',
      'Cambia los enlaces y las imágenes que aún empiecen por http://.',
      'Mira que el sitemap, la lista de páginas para Google, solo lleve https:// y que ninguna página dé avisos.'
    ],
    bien: 'Todas las páginas se abren con https:// y sin avisos del navegador.',
    error: 'Olvidar las imágenes: con una sola en http:// puede volver el aviso.'
  },
  sitemap_corregido: {
    para: 'Para dar a Google una lista limpia de las páginas que importan.',
    que: 'El sitemap falta, no se abre entero o lleva páginas que Google no debe mostrar. Así pierde tiempo en direcciones que no sirven.',
    gana: 'Que Google encuentre antes las páginas buenas. No hace que suban de puesto.',
    concepto: ['¿Qué es el sitemap?', 'Un archivo con las páginas que quieres en Google. Las que llevan «noindex» piden no salir, así que no van en la lista.'],
    pasos: [
      'Abre el sitemap: suele estar en /sitemap_index.xml o en /sitemap.xml.',
      'Si no existe, actívalo en el plugin de SEO de WordPress.',
      'Abre cada página señalada y mira si funciona y debe salir en Google.',
      'Si no debe salir, quítala del sitemap en el plugin. Si debe, arréglala o quítale el «noindex».',
      'Envía el sitemap en Search Console, en el apartado Sitemaps.'
    ],
    bien: 'El sitemap se abre y solo lleva páginas que funcionan y pueden salir en Google.',
    error: 'Quitar de la lista una página importante en vez de arreglarla.'
  },
  robots_corregido: {
    para: 'Para que los buscadores puedan leer la web.',
    que: 'El archivo robots.txt cierra el paso a algún buscador, a toda la web o a parte de lo que necesita para verla.',
    gana: 'Que los buscadores puedan leer la web. Que luego la enseñen o la citen lo deciden ellos.',
    concepto: ['¿Qué es robots.txt?', 'Un archivo que dice a cada robot qué puede leer. Unos buscan páginas para enseñarlas; otros solo entrenan modelos de IA.'],
    pasos: [
      'Abre la web con /robots.txt al final de la dirección.',
      'Busca las líneas «Disallow» y mira a qué robot se refieren.',
      'Quita las que cierran a Googlebot, Bingbot, OAI-SearchBot, PerplexityBot o Claude-SearchBot.',
      'Si cierran a GPTBot o Google-Extended, no las toques: lo decide el cliente.',
      'Guarda el cambio en el plugin de SEO o en el alojamiento y comprueba que el archivo ha cambiado.'
    ],
    bien: 'Ninguna línea cierra la web a los buscadores.',
    error: 'Borrar el archivo entero y abrir también el carrito o la zona privada.'
  },
  formulario_arreglado: {
    para: 'Para que quien quiere escribir pueda hacerlo.',
    que: 'En estas páginas el formulario no sale, o no hay ninguna forma de contactar.',
    queUna: 'En la página el formulario no sale, o no hay ninguna forma de contactar.',
    gana: 'No perder contactos de quien ya está en la web. No trae visitas nuevas.',
    concepto: ['¿Por qué se lee un código?', 'WordPress cambia un código entre corchetes por el formulario. Falla con el plugin apagado o en un módulo que no lo ejecuta.'],
    pasos: [
      'Abre la página en una ventana privada y mira qué se ve.',
      'En WordPress, comprueba que el plugin de formularios está activo.',
      'Si está activo, pon el formulario en su propio módulo.',
      'Deja también un teléfono o un correo a la vista.',
      'Envía una prueba y pregunta al cliente si le ha llegado.'
    ],
    bien: 'El formulario se ve, se envía y el cliente recibe la prueba.',
    error: 'Dar por bueno que se envía sin comprobar que llega.'
  },
  avisos_contacto: {
    para: 'Para que el cliente reciba a quien le escribe.',
    que: 'La web tiene formularios y sus avisos fallan, no llegan o van a una dirección que no sirve.',
    gana: 'No perder contactos. No trae visitas nuevas.',
    concepto: ['¿Qué es un plugin de envío de correo?', 'Conecta WordPress con una cuenta de correo de verdad. Sin él, muchos avisos se pierden o acaban en correo no deseado.'],
    pasos: [
      'Pregunta al cliente qué dirección quiere usar.',
      'En WordPress, abre el formulario y mira a quién avisa.',
      'Revisa el plugin de envío, por ejemplo WP Mail SMTP. La cuenta la da el cliente.',
      'Envía un formulario de prueba y pide al cliente que confirme que le llega.',
      'En Brain, en Webs, pulsa «Probar el correo». Si no sale, enciende «Correo» en el plugin de Kijutech.'
    ],
    bien: 'El cliente recibe la prueba y Brain dice que el correo llega.',
    error: 'Cambiar la dirección sin preguntar al cliente.'
  },
  idiomas_unidos: {
    para: 'Para que cada persona llegue a la web en su idioma.',
    que: 'La web está en varios idiomas y no dice a Google qué página es la versión de cuál.',
    gana: 'Ayuda a que Google enseñe el idioma correcto.',
    concepto: ['¿Qué es hreflang?', 'Una etiqueta que no se ve y une las versiones de una página, por ejemplo la española (es) y la catalana (ca).'],
    pasos: [
      'Abre el plugin de idiomas de WordPress, que suele ser WPML o Polylang.',
      'Une cada página con su traducción.',
      'Mira en sus ajustes que las etiquetas hreflang estén encendidas.',
      'Abre una página, pulsa Ctrl + U y busca «hreflang».',
      'Haz lo mismo en su traducción: cada una nombra a las dos.'
    ],
    bien: 'Cada página nombra a su traducción, y la traducción a ella.',
    error: 'Unir una página con la portada del otro idioma porque falta su traducción.'
  },
  paginas_traducidas: {
    para: 'Para que quien lee en otro idioma encuentre todos los servicios.',
    que: 'Casi todas las páginas que venden están en todos los idiomas. A estas les falta alguno.',
    queUna: 'Casi todas las páginas que venden están en todos los idiomas. A esta le falta alguno.',
    gana: 'Poder salir en Google también en ese idioma. Si se nota, tarda semanas y depende de cuánto se busque.',
    concepto: ['¿Vale una traducción automática?', 'Como borrador, sí. Antes de publicarla tiene que leerla alguien que hable ese idioma.'],
    pasos: [
      'Abre cada página y mira qué idioma falta en el selector.',
      'Pregunta al cliente si ofrece ese servicio en ese idioma.',
      'Traduce el texto, el título, la descripción y los botones.',
      'Pide que lo revise alguien que hable el idioma.',
      'Publícala y únela con la original en el plugin de idiomas.'
    ],
    bien: 'La página se abre en cada idioma y el selector lleva de una a otra.',
    error: 'Publicar la página nueva con partes sin traducir.'
  },
  canonical_corregido: {
    para: 'Para que Google muestre la página correcta y no otra.',
    que: 'Estas páginas le dicen a Google que la buena es otra, o señalan una que no funciona. Google puede dejar de mostrarlas.',
    queUna: 'La página le dice a Google que la buena es otra, o señala una que no funciona. Google puede dejar de mostrarla.',
    gana: 'Poder salir en Google con la página correcta. Las visitas dependerán de cada caso.',
    concepto: ['¿Qué es el canonical?', 'Una etiqueta escondida en la página. Le dice a Google cuál es la dirección buena cuando hay varias muy parecidas.'],
    pasos: [
      'Si la página es una copia hecha a propósito, no la cambies: pregunta antes.',
      `${WP_ABRIR} y baja hasta la caja del plugin de SEO.`,
      'En Avanzado, deja vacío el campo de la URL canónica: así la página se señala a sí misma.',
      'Pulsa Actualizar y vacía la caché.',
      'Abre la página, pulsa Ctrl + U y busca «canonical» para comprobarlo.'
    ],
    bien: 'El canonical de cada página lleva su propia dirección.',
    error: 'Poner la portada como canonical de todas las páginas.'
  },
  titulo_reescrito: {
    para: 'Para que en Google se entienda qué ofrece cada página.',
    que: 'Estos títulos faltan, se repiten, son demasiado largos o atraen pocos clics. Es lo primero que lee quien busca.',
    queUna: 'El título falta, se repite, es demasiado largo o atrae pocos clics. Es lo primero que lee quien busca.',
    gana: 'Que entre más gente al ver la página en Google. A veces Google cambia el título por su cuenta.',
    concepto: ['¿Qué título es?', 'El título SEO: el que sale en grande en los resultados de Google. No es el que se lee dentro de la página.'],
    pasos: [
      `${WP_ABRIR} y busca el título SEO en la caja del plugin de SEO.`,
      'Escribe el servicio y la zona al principio.',
      'Déjalo en unos 55 o 60 caracteres, contando el nombre de la web.',
      'Comprueba que ninguna otra página tiene el mismo título.',
      'Pulsa Actualizar y mira el título en la pestaña del navegador.'
    ],
    bien: 'Cada página tiene un título propio, claro y de 65 caracteres como mucho.',
    error: 'Cambiar también la dirección de la página.'
  },
  meta_descripcion: {
    para: 'Para dar un buen motivo para entrar desde Google.',
    que: 'A estas páginas les falta la descripción o la comparten con otras. Google pone entonces un trozo de texto cualquiera.',
    queUna: 'A la página le falta la descripción o la comparte con otra. Google pone entonces un trozo de texto cualquiera.',
    gana: 'Más opciones de que entre quien ya ve la página. No la hace subir, y Google no siempre la usa.',
    concepto: ['¿Qué es la meta descripción?', 'El texto pequeño que sale debajo del título en los resultados de Google. No se ve dentro de la página.'],
    pasos: [
      `${WP_ABRIR} y busca la meta descripción en la caja del plugin de SEO.`,
      'Escribe qué se ofrece y por qué merece la pena entrar.',
      'Usa entre 140 y 155 caracteres. Si te pasas, Google la corta.',
      'Comprueba que no la has usado en otra página.',
      'Pulsa Actualizar.'
    ],
    bien: 'Cada página tiene su propia descripción y ninguna se repite.',
    error: 'Copiar la misma descripción y cambiar solo una palabra.'
  },
  encabezados: {
    para: 'Para que quede claro de qué trata cada página.',
    que: 'Estas páginas no tienen título principal o tienen varios. A Google y a quien lee les cuesta saber cuál es el tema.',
    queUna: 'La página no tiene título principal o tiene varios. A Google y a quien lee les cuesta saber cuál es el tema.',
    gana: 'Una página más fácil de entender. Es una mejora pequeña: sola no suele cambiar el puesto.',
    concepto: ['¿Qué es un H1?', 'El título principal que se lee dentro de la página. Los apartados van en H2, y lo que cuelga de ellos, en H3.'],
    pasos: [
      `${WP_ABRIR} y mira qué textos están marcados como H1.`,
      'Deja un solo H1 que diga de qué trata la página.',
      'Cambia los demás H1 a H2 o H3 en los ajustes de su bloque.',
      'Si no hay ninguno, marca como H1 el título visible de la página.',
      'Pulsa Actualizar y comprueba que el diseño sigue bien.'
    ],
    bien: 'Cada página tiene un solo H1 y dice de qué trata.',
    error: 'Elegir el H1 por el tamaño de la letra y no por lo que dice.'
  },
  idiomas_corregidos: {
    para: 'Para que cada persona vea la web en su idioma.',
    que: 'Las versiones de idioma no están bien unidas o no dicen qué idioma usan. Google puede enseñar la equivocada.',
    gana: 'Que Google muestre el idioma correcto. No tienen por qué llegar más visitas en total.',
    concepto: ['¿Qué es hreflang?', 'Una etiqueta que une las versiones de una página. Dice cuál es la española (es), la catalana (ca) y así con todas.'],
    pasos: [
      'Abre el plugin de idiomas de WordPress, que suele ser WPML o Polylang.',
      'Une cada página con su traducción.',
      'Revisa los códigos: «es», «ca» o «es-ES», y «x-default» para el resto.',
      'Quita de la lista las versiones que dan error o no deben salir en Google.',
      'Abre cada versión, pulsa Ctrl + U y busca «hreflang»: deben salir todas, también la que miras.'
    ],
    bien: 'Los códigos son correctos y todas las versiones de la lista se abren.',
    error: 'Dejar un código mal escrito, como «cat» en vez de «ca».'
  },
  h1_comentarios: {
    para: 'Para que cada entrada tenga un solo título principal.',
    que: 'El tema escribe «N comentarios» como H1 debajo de cada entrada. Así la página tiene dos títulos principales.',
    gana: 'Entradas más fáciles de entender. Es una mejora pequeña: sola no suele cambiar el puesto.',
    concepto: ['¿Qué es un H1?', 'El título principal que se lee dentro de la página. Los apartados van en H2, y lo que cuelga de ellos, en H3.'],
    pasos: [
      'Mira en Apariencia → Temas si hay un tema hijo: la copia del tema que guarda los cambios propios.',
      'Si no hay, crea uno o pide ayuda a quien programa la web.',
      'Copia al tema hijo el archivo de comentarios, que suele llamarse comments.php.',
      'Cambia en esa copia el H1 de los comentarios por un H2, sin tocar nada más.',
      'Vacía la caché y mira que dos o tres entradas con comentarios se ven igual.'
    ],
    bien: 'Las entradas tienen un solo H1: el que dice de qué tratan.',
    error: 'Cambiar el archivo del tema original: se pierde al actualizarlo.'
  },
  coletilla_titulos: {
    para: 'Para que el título quepa entero en Google.',
    que: 'El plugin de SEO añade a cada título el nombre largo de la web. Google corta lo que no cabe.',
    gana: 'Títulos más claros en los resultados, también en lo que se publique después. Puede subir algo los clics.',
    concepto: ['¿Qué es la plantilla de título?', 'La fórmula con la que el plugin de SEO monta cada título. Suele ser el título de la página más el nombre de la web.'],
    pasos: [], // los del plan, que llevan la coletilla y la marca de este caso
    bien: 'El título de varias páginas termina en la marca corta, sin la frase larga.',
    error: 'Cambiar el nombre de la web en los ajustes generales: también cambia en la cabecera y en los correos.'
  },
  telefono_pulsable: {
    para: 'Para que se pueda llamar con un toque desde el móvil.',
    que: 'El teléfono está escrito en estas páginas, pero al tocarlo en el móvil no llama.',
    queUna: 'El teléfono está escrito en la página, pero al tocarlo en el móvil no llama.',
    gana: 'Más llamadas de quien ya está en la web. No trae visitas nuevas.',
    concepto: ['¿Qué es un enlace tel?', 'Un enlace que abre el teléfono con el número ya marcado. Se escribe tel: y el número con su prefijo.'],
    pasos: [
      'Abre la página en WordPress y busca el teléfono.',
      'Selecciona el número y pulsa el icono de enlace.',
      'Escribe tel:+34 seguido del número, sin espacios.',
      'Si el teléfono sale en todas las páginas, cámbialo en la cabecera o en el pie.',
      'Guarda y tócalo desde un móvil.'
    ],
    bien: 'Al tocar el número en el móvil se abre la llamada con el teléfono correcto.',
    error: 'Escribir el número con espacios dentro del enlace.'
  },
  anio_quitado: {
    para: 'Para que el artículo no parezca viejo en Google.',
    que: 'Estos artículos llevan en el título un año que ya pasó, y el tema se sigue buscando.',
    queUna: 'El artículo lleva en el título un año que ya pasó, y el tema se sigue buscando.',
    gana: 'Más clics de quien ya lo ve en Google. Cuántos, depende de la posición.',
    concepto: ['¿Por qué no ponemos el año nuevo?', 'Cambiar la fecha sin cambiar el contenido engaña a quien lee, y Google pide no hacerlo.'],
    pasos: [
      'Quita el año del título y del título que sale en Google.',
      'Busca el año en el texto y cambia las frases que lo repiten.',
      'Deja el año donde cuente algo que pasó entonces.',
      'No cambies la dirección de la página.',
      'Si lo que cuenta ya no vale, escríbelo de nuevo.'
    ],
    bien: 'El título no lleva año y el texto se lee bien hoy.',
    error: 'Poner el año nuevo sin haber cambiado nada más.'
  },
  paginas_ocultas: {
    para: 'Para que Google enseñe la página buena y no una versión vieja.',
    que: 'Parecen páginas antiguas o de anuncios, y Google puede enseñarlas.',
    queUna: 'Parece una página antigua o la de un anuncio, y Google puede enseñarla.',
    gana: 'Que no compitan con la página buena. No trae visitas por sí solo.',
    concepto: ['¿Ocultarla la borra?', 'No. Se sigue abriendo con su enlace, así que los anuncios funcionan igual. Solo deja de salir en Google.'],
    pasos: [
      'Abre cada página y busca cuál es la versión buena.',
      'Comprueba que no se usa: menú, portada y campañas.',
      'En el plugin de SEO, marca que no salga en Google.',
      'Si ya no sirve a nadie, redirígela a la buena.'
    ],
    bien: 'La página se abre con su enlace y está marcada para no salir en Google.',
    error: 'Ocultar la página que sí trae visitas.'
  },
  botones_arreglados: {
    para: 'Para que quien pulsa un botón llegue a donde espera.',
    que: 'En estas páginas hay botones que no hacen nada al pulsarlos. Quien quería contactar se va.',
    queUna: 'En la página hay un botón que no hace nada al pulsarlo. Quien quería contactar se va.',
    gana: 'Contactos que hoy se pierden. Cuántos, depende de las visitas de cada página.',
    concepto: ['¿Por qué deja de funcionar un botón?', 'Casi siempre apuntaba a un apartado de la página que alguien borró o cambió de nombre.'],
    pasos: [
      'Abre la página y pulsa el botón señalado para confirmarlo.',
      'Decide a dónde debe llevar: contacto, teléfono o un apartado de la página.',
      'Pon esa dirección en el botón, en WordPress.',
      'Si el botón sale en muchas páginas, cámbialo en la plantilla.',
      'Pulsa Actualizar y prueba el botón en el móvil.'
    ],
    bien: 'Todos los botones de la página llevan a donde dicen.',
    error: 'Quitar el botón en lugar de arreglarlo.'
  },
  llamada_accion: {
    para: 'Para que quien se interesa sepa cómo contactar.',
    que: 'Quien lee estas páginas no encuentra a tiempo cómo contactar.',
    queUna: 'Quien lee la página no encuentra a tiempo cómo contactar.',
    gana: 'Más contactos con las mismas visitas. Cuántos, depende de la oferta.',
    concepto: ['¿Qué es una llamada a la acción?', 'Una frase corta con un botón que dice qué hacer ahora: pedir presupuesto, reservar o llamar.'],
    pasos: [
      'Lee la página como si fueras a contratar el servicio.',
      'Elige una sola acción: llamar, pedir presupuesto o reservar.',
      'Añade una frase que diga qué pasa después y un botón debajo.',
      'Enlaza el botón con el formulario o con el teléfono.',
      'En un artículo largo, ponla a mitad, antes de un apartado.'
    ],
    bien: 'Desde cualquier punto de la página se ve cómo contactar y el botón funciona.',
    error: 'Poner varios botones distintos que compiten entre sí.'
  },
  accesibilidad_web: {
    para: 'Para que cualquiera pueda usar la web.',
    que: 'Hay botones sin nombre o páginas que no se pueden ampliar. A quien ve mal le cuesta usarlas.',
    queUna: 'La página tiene botones sin nombre. Quien usa un lector de pantalla no sabe qué hacen.',
    gana: 'Una web que puede usar más gente. No cambia el puesto en Google.',
    concepto: ['¿Qué es un lector de pantalla?', 'Un programa que lee la web en voz alta a quien no ve. Necesita que cada botón tenga un nombre.'],
    pasos: [
      'Abre la página y busca botones o enlaces que sean solo un icono.',
      'Edítalos y rellena su texto o su etiqueta accesible: «Abrir el menú».',
      'Si es un icono de redes sociales, escribe el nombre de la red.',
      'Si no deja ampliar en el móvil, pide a la parte técnica que lo cambie en el tema.',
      'Recorre la página con la tecla Tab para comprobarlo.'
    ],
    bien: 'Cada botón dice qué hace y la página se amplía con los dedos.',
    error: 'Poner a todos los iconos el mismo nombre.'
  },
  legal_web: {
    para: 'Para que la web cumpla con lo que pide la ley.',
    que: 'La portada no enlaza la política de privacidad o el aviso legal con los datos de la empresa.',
    gana: 'Tranquilidad para el cliente y para quien deja sus datos. No afecta a las visitas.',
    concepto: ['¿Qué es la política de privacidad?', 'El texto que explica qué datos se recogen, para qué y cómo pedir que se borren.'],
    pasos: [
      'Busca en WordPress si ya existe una página de privacidad.',
      'Si existe, enlázala en el pie de la web.',
      'Si no existe, pide los textos al cliente o a quien le lleva lo legal.',
      'Publica las páginas y enlázalas en el pie.',
      'Revisa que los formularios también enlacen la de privacidad.'
    ],
    bien: 'El pie enlaza los textos legales y todos se abren.',
    error: 'Copiar los textos legales de otra web.'
  },
  medicion_web: {
    para: 'Para saber cuántas visitas y contactos trae la web.',
    que: 'La web no mide las visitas, o las mide sin que se vea ningún aviso de cookies.',
    gana: 'Datos fiables para decidir. Por sí solo no trae más visitas.',
    concepto: ['¿Qué es el modo de consentimiento?', 'Un ajuste de Google que espera a que la persona acepte las cookies antes de medir.'],
    pasos: [
      'Abre la web en una ventana privada y mira si sale el aviso de cookies.',
      'Entra en Google Analytics y comprueba si cuenta tu visita.',
      'Si no cuenta nada, revisa que la etiqueta esté puesta en la web.',
      'Si mide sin preguntar, conecta el aviso de cookies con Google.',
      'Vuelve a probar aceptando y rechazando las cookies.'
    ],
    bien: 'Al aceptar se cuenta la visita, y al rechazar no se guardan cookies de medición.',
    error: 'Poner la misma etiqueta dos veces y contar cada visita doble.'
  },
  imagen_principal: {
    para: 'Para que la página se vea completa cuanto antes.',
    que: 'La imagen principal de estas páginas espera a que se cargue todo lo demás.',
    queUna: 'La imagen principal de la página espera a que se cargue todo lo demás.',
    gana: 'Una entrada más rápida, sobre todo en el móvil. Si mejora algo en Google, es poco.',
    concepto: ['¿Qué es la carga diferida?', 'Dejar las imágenes de abajo para después. Va bien abajo, pero retrasa la primera imagen de la página.'],
    pasos: [
      'Abre la página en el móvil y mira cuál es la primera imagen grande.',
      'Busca en el plugin de velocidad la lista de imágenes sin carga diferida.',
      'Añade ahí esa imagen y guarda.',
      'Vacía la caché de la web.',
      'Mide otra vez la página en PageSpeed Insights.'
    ],
    bien: 'La primera imagen aparece a la vez que el texto.',
    error: 'Quitar la carga diferida a todas las imágenes de la web.'
  },
  pie_corregido: {
    para: 'Para que la web no parezca abandonada.',
    que: 'El pie de la web lleva un año que ya pasó.',
    gana: 'Mejor impresión a quien visita la web. No cambia el puesto en Google.',
    concepto: ['¿Qué es el pie de la web?', 'La franja de abajo que se repite en todas las páginas, con los datos de contacto y los enlaces legales.'],
    pasos: [
      'Abre en WordPress el pie: suele estar en el tema o en el maquetador.',
      'Busca el año junto al símbolo ©.',
      'Cámbialo por el año actual.',
      'Si el maquetador tiene un campo de fecha, úsalo para que cambie solo.',
      'Guarda y mira dos o tres páginas.'
    ],
    bien: 'El pie muestra el año actual en todas las páginas.',
    error: 'Cambiar el año en una sola página y no en el pie común.'
  },
  actualizar_web: {
    para: 'Para cerrar la puerta a los ataques más comunes.',
    que: 'WordPress o alguno de sus plugins tiene una versión nueva sin instalar, o un fallo de seguridad conocido.',
    gana: 'Menos riesgo de que ataquen la web o de que falle. No trae más visitas.',
    concepto: ['¿Por qué se actualiza un plugin?', 'Cada versión corrige fallos. Cuando un fallo se hace público, se buscan webs que aún lo tengan.'],
    pasos: [
      'Haz una copia de seguridad completa y comprueba que ha terminado.',
      'Actualiza un solo plugin, primero los que tienen un fallo, y abre la portada, un servicio y el formulario.',
      'Si algo se rompe, vuelve a la versión anterior y apúntalo.',
      'Sigue con el resto, de uno en uno.',
      'Deja WordPress para el final. Brain solo actualiza plugins: esto lo haces tú.'
    ],
    bien: 'Todo está al día y la portada, los servicios y los formularios funcionan.',
    error: 'Actualizar todo a la vez y no saber qué rompió la web.'
  },
  menu_web: {
    para: 'Para que nadie pulse el menú y acabe en un error.',
    que: 'El menú lleva a alguna página que ya no existe, o le falta un servicio.',
    gana: 'Que la gente encuentre los servicios. Si se nota en Google, es poco.',
    concepto: ['¿Dónde está el menú?', 'En WordPress, en Apariencia → Menús. Algunas webs lo montan en el maquetador.'],
    pasos: [
      'Abre la web y pulsa cada enlace del menú.',
      'Apunta los que dan error o llevan a otro sitio.',
      'Cambia cada uno por la página buena, o quítalo si ya no existe.',
      'Añade el servicio que falta, junto a los parecidos.',
      'Guarda y míralo también en el móvil.'
    ],
    bien: 'Todos los enlaces del menú se abren y los servicios principales están.',
    error: 'Llenar el menú con todas las páginas de la web.'
  },
  migas_web: {
    para: 'Para que quien entra sepa dónde está y pueda volver atrás.',
    que: 'Las páginas interiores no enseñan en qué parte de la web se está.',
    gana: 'Una web más fácil de recorrer. En Google puede verse la ruta en vez de la dirección.',
    concepto: ['¿Qué son las migas de pan?', 'La línea de arriba que dice «Inicio › Servicios › Reformas», con cada parte pulsable.'],
    pasos: [
      'Mira si el plugin de SEO de la web tiene migas de pan.',
      'Actívalas ahí.',
      'Ponlas arriba del título, con el estilo de la web.',
      'Abre un servicio y un artículo y comprueba que se ven.',
      'Pulsa cada parte para ver que lleva a su sitio.'
    ],
    bien: 'Las páginas interiores enseñan la ruta y se puede pulsar.',
    error: 'Activarlas en dos plugins y que salgan repetidas.'
  },
  contactos_medidos: {
    para: 'Para saber qué páginas traen clientes.',
    que: 'La web tiene Tag Manager, pero no cuenta llamadas, WhatsApp ni formularios.',
    gana: 'Decidir con datos. No trae más visitas por sí solo.',
    concepto: ['¿Qué es Tag Manager?', 'La herramienta de Google que avisa cuando alguien hace algo en la web, como pulsar el teléfono.'],
    pasos: [
      'Abre el contenedor de la web en Tag Manager.',
      'Crea un activador para teléfono, WhatsApp y correo.',
      'Crea otro para los formularios enviados.',
      'Manda cada aviso a Google Analytics.',
      'Pruébalo en modo de vista previa y publícalo.'
    ],
    bien: 'Al pulsar el teléfono, Analytics lo apunta en tiempo real.',
    error: 'Contar cada pulsación dos veces porque ya había otra etiqueta.'
  },
  boton_contacto: {
    para: 'Para que llamar cueste un toque.',
    que: 'El teléfono está en la web, pero en el móvil hay que buscarlo.',
    gana: 'Más llamadas de quien ya ha entrado. No trae más visitas.',
    concepto: ['¿Qué es un botón fijo?', 'Uno que se queda a la vista mientras se baja por la página.'],
    pasos: [
      'Confirma con el cliente a qué número hay que llamar.',
      'Mira si el tema o un plugin ya tienen un botón fijo.',
      'Si no, usa un plugin como Joinchat: abajo a la derecha y solo en el móvil.',
      'Ábrelo en un móvil y comprueba que no tapa nada.',
      'Púlsalo y mira que llama o escribe al número correcto.'
    ],
    bien: 'En el móvil se ve siempre y lleva al teléfono o al WhatsApp del negocio.',
    error: 'Que tape el aviso de cookies o el botón de comprar.'
  },
  categoria_presentada: {
    para: 'Para que la categoría explique lo que vende.',
    que: 'Estas categorías enseñan productos sin decir qué son ni cómo elegir.',
    queUna: 'La categoría enseña productos sin decir qué son ni cómo elegir.',
    gana: 'Puede ayudar a salir en búsquedas generales de ese producto. Si llega, tarda semanas.',
    concepto: ['¿Dónde se escribe?', 'En Productos → Categorías, en el campo Descripción.'],
    pasos: [
      'Mira qué productos hay dentro.',
      'Escribe un párrafo que diga qué se encuentra.',
      'Escribe otro con lo que conviene mirar para elegir.',
      'Guárdalo en la descripción de la categoría.',
      'Abre la categoría y comprueba que se lee bien en el móvil.'
    ],
    bien: 'La categoría empieza con un texto corto y útil.',
    error: 'Repetir la misma frase cambiando el nombre de la categoría.'
  },
  producto_agotado: {
    para: 'Para que quien llega a un producto agotado encuentre otro que sí puede comprar.',
    que: 'Estos productos están agotados y no proponen otro, o llevan un aviso de agotado que ya sobra.',
    queUna: 'El producto está agotado y no propone otro, o lleva un aviso de agotado que ya sobra.',
    gana: 'Menos gente que se va sin comprar. No cambia el puesto en Google.',
    concepto: ['¿Por qué no borrar la página?', 'Si el producto va a volver, la página conserva su sitio en Google y los enlaces que recibe.'],
    pasos: [
      'Mira en la tienda si hay existencias.',
      'Si las hay, quita el aviso de agotado de la descripción corta.',
      'Si no, busca en su categoría dos o tres parecidos que se puedan comprar.',
      'Enlázalos en la descripción corta.',
      'Abre la página y prueba cada enlace.'
    ],
    bien: 'Quien entra ve si se puede comprar y, si no, qué otro le sirve.',
    error: 'Enlazar otro producto agotado, o dejar el aviso cuando vuelve a haber existencias.'
  },
  datos_marcados: {
    para: 'Para que Google pueda enseñar esos datos en los resultados.',
    que: 'La web da a Google datos como productos, migas o preguntas. A alguno le falta algo obligatorio, así que Google no lo usa.',
    gana: 'Que Google pueda enseñar esos datos. Si los enseña o no, lo decide él.',
    concepto: ['¿Qué son estos datos?', 'Un código que no se ve y que explica la página a Google. Lo suele escribir un plugin o el tema.'],
    pasos: [
      'Mira en la lista qué tipo de dato falla y qué dice Google.',
      'Pega una de las páginas en search.google.com/test/rich-results.',
      'Busca quién escribe ese dato: el plugin de SEO, la tienda o el tema.',
      'Completa allí lo que falta.',
      'Vacía la caché, repite la prueba y comprueba otra página del mismo tipo.'
    ],
    bien: 'La prueba no marca ningún error en esas páginas.',
    error: 'Inventar el dato que falta, como una valoración o un precio.'
  },
  repasar_cambio: {
    para: 'Para no dejar en la web un cambio que ha restado visitas.',
    que: 'Se hizo un cambio y, semanas después, la página va peor que el resto de la web. La lista dice cuál.',
    gana: 'Recuperar lo perdido o aprender qué no repetir. No siempre la culpa es del cambio.',
    concepto: ['¿Cómo lo sabe Brain?', 'Compara la página con el resto de la web, antes y después del cambio. Así descuenta la temporada.'],
    pasos: [
      'Mira qué se cambió y en qué fecha.',
      'Abre la página y comprueba que se ve y se entiende bien.',
      'Piensa si pasó otra cosa: un competidor nuevo, otro cambio o un fallo de la web.',
      'Si lo hizo Brain, deshazlo en Webs gestionadas, «Trabajos de Brain». Si fue una persona, pide que lo deshaga.',
      'Si no conviene deshacerlo, encarga la mejora y escribe por qué en la tarea.'
    ],
    bien: 'Está decidido si se deshace o se mejora, con el motivo escrito.',
    error: 'Deshacerlo sin mirar si ese día cambió algo más.'
  },
  datos_producto_google: {
    para: 'Para que Google enseñe el mismo precio que ve el cliente.',
    que: 'Cada ficha lleva un código para Google. En él, el precio sale sin IVA o el producto sale dos veces.',
    gana: 'El precio puede salir en Google y nadie se lleva una sorpresa al entrar.',
    concepto: ['¿Quién escribe esos datos?', 'WooCommerce los pone solo. Algunos plugins de SEO ponen los suyos encima, a veces sin el IVA.'],
    pasos: [
      'Pega la dirección de un producto en search.google.com/test/rich-results.',
      'Compara el precio que lee con el que ve el cliente, con IVA.',
      'Si sale también el producto de un plugin de SEO, apaga ahí los datos de producto.',
      'Si solo escribe WooCommerce, mira con quien lleva la tienda cómo se guardan los impuestos.',
      'Vacía la caché, repite la prueba y comprueba otros dos productos.'
    ],
    bien: 'La prueba enseña un solo producto, con el precio que ve el cliente.',
    error: 'Cambiar el precio de la tienda. El de la tienda está bien: lo que falla es lo que lee Google.'
  },
  datos_tienda: {
    para: 'Para que la ficha diga la verdad y el producto se pueda comprar.',
    que: 'Hay datos de la tienda que no cuadran o que faltan. En la lista pone qué pasa en cada producto.',
    gana: 'Menos dudas y menos devoluciones. Puede ayudar a salir mejor en Google.',
    concepto: ['¿Qué es la referencia?', 'El código con el que la tienda distingue cada producto. Tiene que ser única.'],
    pasos: [
      'Mira qué dice la lista de cada producto.',
      'Pregunta al cliente qué dato es el bueno. Pídele un listado con la marca y el código de cada uno.',
      'Corrígelo en la ficha, en WooCommerce. El código va en Inventario; la marca, en Marcas.',
      'Si dos fichas son el mismo producto, deja una y redirige la otra.',
      'Si solo cambian en color o medida, propón al cliente juntarlas con opciones.'
    ],
    bien: 'El nombre, la ficha y la foto hablan del mismo producto.',
    error: 'Elegir una medida sin preguntar.'
  },
  producto_descrito: {
    para: 'Para que quien duda encuentre la respuesta en la ficha.',
    que: 'Estos productos casi no tienen descripción.',
    queUna: 'El producto casi no tiene descripción.',
    gana: 'Más confianza al comprar y más opciones de salir en Google.',
    concepto: ['¿Descripción corta o larga?', 'La corta sale junto al precio y resume. La larga va debajo y da los detalles.'],
    pasos: [
      'Reúne los datos del producto: medidas, material y uso.',
      'Escribe en la corta qué es y para quién.',
      'Escribe en la larga los detalles y las dudas habituales.',
      'Si falta un dato, pídelo al cliente.',
      'Guarda y mira la ficha en el móvil.'
    ],
    bien: 'Se entiende qué es, para quién y cómo es sin preguntar.',
    error: 'Inventar un material o una medida, o copiar el texto del fabricante.'
  },
  mantenimiento_web: {
    para: 'Para que la web no dé sustos.',
    que: 'Hay algo del mantenimiento por revisar: copias, correos, PHP, errores a la vista o la tienda cerrada.',
    gana: 'Una web que se puede recuperar y que no pierde contactos. No trae más visitas.',
    concepto: ['¿Qué es una copia de seguridad?', 'Un duplicado de la web guardado aparte. Sirve para volver atrás si algo se rompe.'],
    pasos: [
      'Haz solo el paso de lo que haya avisado Brain.',
      'Copias: pregunta al alojamiento si las hace y cada cuánto.',
      'Correos: envía un formulario de prueba. Si no llega, configura un plugin de envío.',
      'PHP o errores a la vista: pídeselo al alojamiento, con una copia hecha antes.',
      'Tienda cerrada: ábrela en WooCommerce → Ajustes → Visibilidad del sitio.'
    ],
    bien: 'Hay copias recientes, los formularios llegan y la web no enseña errores.',
    error: 'Dar por hecho que las copias existen sin haber visto ninguna.'
  },
  adaptar_movil: {
    para: 'Para que la página se lea bien en el móvil.',
    que: 'En el móvil estas páginas se ven como en un ordenador, con la letra diminuta. Mucha gente se va sin leer.',
    queUna: 'En el móvil la página se ve como en un ordenador, con la letra diminuta. Mucha gente se va sin leer.',
    gana: 'Una página cómoda en el móvil, la versión que mira Google. Puede que no lleguen más visitas.',
    concepto: ['¿Qué es el viewport?', 'Una línea de código que ajusta la página al ancho de la pantalla. En WordPress suele ponerla el tema.'],
    pasos: [
      'Abre la página, pulsa Ctrl + U y busca «viewport».',
      'Si no está, haz una copia de seguridad y actualiza el tema de WordPress.',
      'Si sigue sin salir, añade en el <head>: <meta name="viewport" content="width=device-width, initial-scale=1">.',
      'Si no sabes dónde va, pídelo a quien lleva la parte técnica.',
      'Abre la página en un móvil y comprueba que se lee sin ampliar.'
    ],
    bien: 'En el móvil se lee sin ampliar ni mover la página a los lados.',
    error: 'Comprobarlo solo en el ordenador, sin abrirla en un móvil.'
  },
  imagenes_optimizadas: {
    para: 'Para que las páginas carguen antes, sobre todo en el móvil.',
    que: 'Las imágenes pesan demasiado o no dicen su tamaño. La página tarda y el texto da saltos mientras carga.',
    gana: 'Una carga más rápida y sin saltos. En Google pesa poco: no esperes una gran subida.',
    concepto: ['¿Qué son WebP y AVIF?', 'Dos formatos de imagen que pesan menos que JPG o PNG y se ven igual de bien.'],
    pasos: [
      'Haz una copia de seguridad: el plugin cambia muchas imágenes a la vez.',
      'Abre el plugin de imágenes, como ShortPixel o Imagify. Si no hay, pregunta antes de instalarlo.',
      'Comprime las imágenes, pásalas a WebP o AVIF y reduce las mucho más grandes de lo que se ven.',
      'Comprueba que cada imagen lleva su ancho y su alto.',
      'Activa la carga diferida, que espera a que bajes, menos en la primera imagen.'
    ],
    bien: 'Las imágenes se ven nítidas, pesan menos y la página no da saltos.',
    error: 'Comprimir tanto que las fotos salgan borrosas.'
  },
  enlaces_externos: {
    para: 'Para que otras webs de confianza recomienden la del cliente.',
    que: 'Hay webs que enlazan a la competencia y no al cliente. Google usa esos enlaces como señal de confianza.',
    gana: 'Más confianza a ojos de Google. Tarda meses, y muchas webs no contestarán.',
    concepto: ['¿Qué es un enlace externo?', 'Un enlace desde la web de otra empresa o entidad a la del cliente. Vale más si es conocida y del sector.'],
    pasos: [
      'Abre Autoridad en Brain y pulsa «Buscar webs».',
      'Añade a mano las que tengan relación con el cliente: proveedores, asociaciones o clubes.',
      'Lee cada mensaje, cópialo y envíalo desde tu correo.',
      'Pulsa «Ya lo he enviado». Brain mirará cada semana si aparece el enlace.'
    ],
    bien: 'Cada mensaje listo está enviado o descartado.',
    error: 'Pagar por un enlace: va contra las normas de Google.'
  },
  citaciones_locales: {
    para: 'Para que los asistentes de IA también nombren al cliente.',
    que: 'En algunas preguntas, asistentes como ChatGPT nombran a la competencia y no al cliente. Se apoyan en ciertas webs.',
    gana: 'Más opciones de que lo nombren. Cada asistente decide, y el cambio tarda un par de meses en verse.',
    concepto: ['¿Qué es una fuente?', 'Una web que el asistente lee y cita al responder: directorios del sector, comparativas, prensa local o reseñas.'],
    pasos: [
      'Abre Posiciones en Brain y entra en Asistentes de IA.',
      'Busca las preguntas donde sale la competencia y no el cliente, y apunta qué webs cita el asistente.',
      'Da de alta al cliente en esas webs o corrige sus datos.',
      'Usa el mismo nombre, dirección y teléfono que en su ficha de Google.',
      'Comprueba que la web del cliente tiene una página que responde a la pregunta.'
    ],
    bien: 'El cliente aparece en esas webs con los mismos datos que en su ficha.',
    error: 'Darlo de alta en muchos directorios que ningún asistente cita.'
  },
  enlaces_externos_corregidos: {
    para: 'Para que ningún enlace de la web acabe en un error.',
    que: 'Estas páginas enlazan a otras webs que ya no funcionan. Quien pulsa encuentra un error y pierde la confianza.',
    queUna: 'La página enlaza a otras webs que ya no funcionan. Quien pulsa encuentra un error y pierde la confianza.',
    gana: 'Una visita sin cortes. No esperes más visitas solo por esto.',
    concepto: ['¿Por qué se rompe un enlace?', 'Porque la otra web ha borrado la página o le ha cambiado la dirección. Nadie avisa cuando pasa.'],
    pasos: [
      'Abre la página y pulsa el enlace para confirmar que falla.',
      'Busca en la otra web la página nueva que trata lo mismo.',
      'Si la encuentras, cambia la dirección del enlace en WordPress.',
      'Si no la hay, busca una copia en archive.org. Si tampoco, quita el enlace y deja el texto.',
      'Pulsa Actualizar y prueba el enlace.'
    ],
    bien: 'Los enlaces hacia otras webs se abren sin error.',
    error: 'Enlazar a la portada de la otra web solo para que no falle.'
  },
  recuperar_mapa: {
    para: 'Para que el cliente vuelva a salir en el mapa de Google.',
    que: 'El cliente salía en el mapa en alguna búsqueda y ya no sale. Quien busca cerca ve a otros negocios.',
    gana: 'Opciones de volver al mapa. También cuentan la distancia y la competencia, que no controlamos.',
    concepto: ['¿Qué es el mapa de Google?', 'El bloque con un mapa y unos pocos negocios que sale en búsquedas de la zona. Usa sobre todo la ficha del cliente.'],
    pasos: [
      'Abre la ficha en Google Business Profile: debe estar abierta y verificada.',
      'Compara sus categorías con las del negocio que ha entrado.',
      'Revisa horario, fotos y publicaciones. Responde todas las reseñas y pide al cliente que consiga alguna nueva.',
      'Comprueba que nombre, dirección y teléfono son iguales que en la web.',
      'Apunta en la tarea qué has cambiado y qué día.'
    ],
    bien: 'La ficha está abierta, verificada y con los mismos datos que la web.',
    error: 'Añadir palabras clave al nombre: Google puede suspender la ficha.'
  },
  ficha_google_corregida: {
    para: 'Para que la ficha de Google diga la verdad.',
    que: 'Un dato de la ficha ha cambiado, o Google la da por cerrada. Quien busque al cliente puede ver algo equivocado.',
    gana: 'Que la gente pueda llamar y llegar sin errores. Evita perder contactos, no trae búsquedas nuevas.',
    concepto: ['¿Por qué cambia sola la ficha?', 'Google y cualquier usuario pueden proponer cambios. A veces se aplican sin que el cliente los haya pedido.'],
    pasos: [
      'Abre Ficha local en Brain y mira qué dato ha cambiado.',
      'Confirma con el cliente cuál es el dato bueno.',
      'Si está mal, corrígelo en Google Business Profile. Si sale cerrada y no lo está, márcala como abierta.',
      'Revisa también las ediciones que propone Google.',
      'Si el cambio era correcto, pulsa «Aceptar el cambio» en Ficha local.'
    ],
    bien: 'La ficha sale abierta y con los datos que ha confirmado el cliente.',
    error: 'Aceptar el cambio sin preguntar al cliente.'
  },
  ficha_google: {
    para: 'Para que la ficha de Google esté completa y ayude a elegir.',
    que: 'En las búsquedas de la zona, la ficha se ve antes que la web. Esta se puede completar o poner al día.',
    gana: 'Más opciones de salir en el mapa y de que llamen. No podemos prometer una cifra.',
    concepto: ['¿Qué es la ficha de Google?', 'El cuadro con el mapa, el horario y las reseñas del negocio. Se edita en Google Business Profile.'],
    pasos: [
      'Lee en el título qué toca mejorar.',
      'Abre la ficha del cliente en Google Business Profile.',
      'Haz el cambio solo con datos confirmados por el cliente.',
      'Comprueba que nombre, dirección y teléfono son iguales que en la web.',
      'Guarda y vuelve a mirarlo: Google puede tardar unos días en aceptarlo.'
    ],
    bien: 'El cambio se ve en la ficha pública y coincide con la web.',
    error: 'Añadir palabras clave al nombre: Google puede suspender la ficha.'
  },
  campana_resenas: {
    para: 'Para que el cliente consiga reseñas de forma constante.',
    que: 'El cliente recibe pocas reseñas nuevas. Mucha gente las mira antes de elegir, y también cuentan en el mapa de Google.',
    gana: 'Más opciones de salir en el mapa y de que lo elijan. Que lleguen depende del cliente.',
    concepto: ['¿Qué es el programa de reseñas?', 'Un enlace y unos mensajes ya escritos. El cliente los envía a la gente que ha atendido para pedirle su opinión.'],
    pasos: [
      'Abre Estrategia en Brain, entra en Reseñas y empieza el programa.',
      'Envía al cliente el enlace y los mensajes, y pídele que los mande a todos sus clientes recientes.',
      'Explícale la norma: sin regalos y sin elegir solo a los contentos.',
      'Apunta una lectura al mes y recuérdaselo.',
      'Anímale a responder a todas las reseñas.'
    ],
    bien: 'El programa está en marcha y el cliente tiene el material.',
    error: 'Ofrecer un descuento a cambio de una reseña.'
  },
  optimizar_ficha_zona: {
    para: 'Para que el cliente salga en el mapa en más zonas.',
    que: 'En algunas zonas el cliente apenas sale en el mapa de Google. Allí la gente ve antes a la competencia.',
    gana: 'Más opciones de salir en esas zonas. Cuanto más lejos esté el negocio, más difícil es.',
    concepto: ['¿Qué es el mapa por zonas?', 'Una cuadrícula de puntos sobre la ciudad. Brain mira en cada punto en qué puesto sale el cliente al buscar.'],
    pasos: [
      'Abre Ficha local en Brain y mira en el mapa por zonas dónde sale peor.',
      'Compara sus categorías con las de quien gana allí. Añade solo las verdaderas.',
      'Completa los servicios y la descripción de la ficha, sube fotos recientes y haz una publicación.',
      'Pide al cliente que siga consiguiendo reseñas.',
      'Apunta qué servicios o zonas aún no tienen una página propia en la web.'
    ],
    bien: 'La ficha está completa y está apuntado lo que falta en la web.',
    error: 'Poner categorías que no son suyas para salir más.'
  },
  denunciar_spam: {
    para: 'Para que todos compitan en el mapa con las mismas normas.',
    que: 'Un competidor ha llenado de palabras clave el nombre de su ficha. Va contra las normas y puede darle ventaja.',
    gana: 'Que Google corrija ese nombre. Decide Google, y puede que no haga nada.',
    concepto: ['¿Qué es un nombre relleno?', 'Uno con palabras que no están en su rótulo, como «Dental Sol, dentista barato en Madrid centro».'],
    pasos: [
      'Mira su rótulo o su web para saber su nombre real.',
      'Abre su ficha en Google Maps y pulsa «Sugerir una edición».',
      'Elige «Cambiar el nombre u otros datos» y escribe el nombre real.',
      'Apunta en la tarea qué día lo has enviado.',
      'Si en unas semanas sigue igual, usa el formulario «Business Redressal Complaint» de Google.'
    ],
    bien: 'La sugerencia está enviada con el nombre real, y la fecha, apuntada.',
    error: 'Enviarla sin estar seguro de que el nombre es falso.'
  },
  contenido_actualizado: {
    para: 'Para frenar la pérdida de visitas de Google.',
    que: 'Traían visitas de Google y cada vez traen menos. La causa no siempre es el texto: hay que mirarla antes.',
    queUna: 'Traía visitas de Google y cada vez trae menos. La causa no siempre es el texto: hay que mirarla antes.',
    gana: 'Opciones de recuperar parte de esas visitas. Si la gente busca menos el tema, no volverán.',
    concepto: ['¿Qué es el CTR?', 'De cada cien veces que la página sale en Google, cuántas entra alguien. Si baja sin cambiar de puesto, revisa el título.'],
    pasos: [
      'Mira en el plan la causa de cada página.',
      'Si ha bajado de puesto, pide su brief en Artículos: dice qué debe explicar.',
      'Añade a la página lo que falta y corrige los datos viejos.',
      'Si conserva el puesto, mejora título y descripción. Si se busca menos el tema, no toques el texto: apúntalo.',
      'Pulsa Actualizar y revisa la página publicada.'
    ],
    bien: 'Cada página está al día, o está apuntado por qué no se toca.',
    error: 'Cambiar solo la fecha sin mejorar el texto.'
  },
  investigar_caida: {
    para: 'Para saber por qué han bajado las visitas antes de tocar nada.',
    que: 'La web recibe menos visitas de Google que antes. Sin saber la causa, cualquier cambio es a ciegas.',
    gana: 'Saber qué hay que arreglar. Esta tarea prepara el arreglo, no recupera visitas por sí sola.',
    concepto: ['¿Qué es la indexación?', 'Que Google tenga guardada una página en su lista. Si no está ahí, no puede salir en los resultados.'],
    pasos: [
      'Abre Salud web en Brain y busca el aviso «Caída de visitas», si está.',
      'Mira si baja todo el sector por temporada. Descarta errores y páginas que Google ya no tiene.',
      'Repasa qué se cambió en la web y qué actualizaciones sacó Google entonces.',
      'Compara puestos y clics de antes y después en Search Console.',
      'Apunta en la tarea la causa, las páginas afectadas y qué has hecho.'
    ],
    bien: 'Está escrita la causa más probable y qué páginas la sufren.',
    error: 'Reescribir textos antes de conocer la causa.'
  },
  unificar_o_diferenciar: {
    para: 'Para que dos páginas no se quiten el sitio en Google.',
    que: 'Google da casi los mismos resultados para los dos temas. Para él son la misma necesidad, y las páginas compiten entre sí.',
    gana: 'Una página más fuerte en vez de dos a medias. Tarda semanas y no siempre sube.',
    concepto: ['¿Qué es la intención de búsqueda?', 'Lo que quiere conseguir quien busca. Si dos búsquedas piden lo mismo, suele bastar una página.'],
    pasos: [
      'Lee las dos páginas y decide si dicen lo mismo. Si dudas, pregunta.',
      'Si dicen lo mismo, pasa lo útil a la que mejor sale en Google.',
      'Redirige la otra a la buena con un 301 (aviso permanente) y cambia los enlaces que iban a ella.',
      'Si son distintas, separa el título, el H1 (título principal) y el texto.',
      'Si se quedan las dos, enlaza una con otra.'
    ],
    bien: 'Queda una sola página, o dos que responden a cosas distintas.',
    error: 'Borrar una página sin redirigirla.'
  },
  pagina_demanda: {
    para: 'Para responder a una búsqueda que la web no cubre.',
    que: 'Hay gente buscando esto en Google y la web no tiene una página que lo responda. Por eso no sale.',
    gana: 'Opciones de salir en esa búsqueda. Una página nueva suele tardar meses en coger puesto.',
    concepto: ['¿Qué es la demanda?', 'Cuántas veces al mes busca la gente unas palabras. El dato viene de Google Ads y es aproximado.'],
    pasos: [
      'Comprueba que el cliente ofrece eso de verdad.',
      'Busca las palabras en Google y mira si salen servicios o artículos.',
      'Crea una página de ese tipo por búsqueda, con ella en el título y en el H1 (título principal).',
      'Escribe contenido propio, con datos reales del cliente.',
      'Publícala y enlázala desde las páginas relacionadas.'
    ],
    bien: 'La página está publicada, responde a la búsqueda y recibe enlaces de otras.',
    error: 'Crear varias páginas casi iguales para búsquedas parecidas.'
  },
  corregir_soft_404: {
    para: 'Para que Google sepa qué páginas no existen.',
    que: 'Hay direcciones que no existen, pero la web responde como si todo fuera bien. Google las confunde con páginas buenas.',
    gana: 'Que Google no pierda tiempo en páginas vacías. No esperes más visitas solo por esto.',
    concepto: ['¿Qué es un soft 404?', 'Una página que no existe y responde como si existiera. Lo correcto es responder 404, el código de «no encontrada».'],
    pasos: [
      'Abre una dirección inventada de la web y mira qué pasa.',
      'Si te lleva a la portada, quita del plugin de redirecciones la opción de enviar allí los 404.',
      'Si una página señalada tiene sustituta, llévala a ella con un 301 (aviso permanente).',
      'Si no la tiene, haz que responda 404.',
      'Prueba otra vez la dirección inventada: debe salir «no encontrada».'
    ],
    bien: 'Una dirección inventada muestra la página de error y no la portada.',
    error: 'Mandar a la portada todo lo que no existe.'
  },
  quitar_staging: {
    para: 'Para que nadie acabe en la copia de pruebas de la web.',
    que: 'La web real aún tiene enlaces o datos de la copia de pruebas. Google y los visitantes pueden acabar en ella.',
    gana: 'Que Google trabaje solo con la web real. No esperes más visitas solo por esto.',
    concepto: ['¿Qué es staging?', 'La copia de la web donde se prueban los cambios. No es para el público y no debe salir en Google.'],
    pasos: [
      'Haz una copia de seguridad de la base de datos.',
      'Abre el plugin Better Search Replace y busca la dirección de la copia.',
      'Prueba sin guardar y mira cuántos cambios salen. Después, cámbiala por la dirección de la web real.',
      'Revisa el plugin de SEO y vacía la caché.',
      'Busca en Google «site:» y la dirección de la copia: no debe salir.'
    ],
    bien: 'La dirección de pruebas no aparece en el código de la web ni en Google.',
    error: 'Reemplazar direcciones sin copia de seguridad.'
  },
  quitar_nofollow_interno: {
    para: 'Para que Google siga los enlaces entre las páginas de la web.',
    que: 'Algunos enlaces entre páginas propias llevan «nofollow», que pide a Google que no los tenga en cuenta. Así ayudan menos.',
    gana: 'Que Google vea qué páginas son importantes. El efecto suele ser pequeño y lento.',
    concepto: ['¿Qué es nofollow?', 'Una marca escondida en un enlace. Le dice a Google que no lo cuente como recomendación.'],
    pasos: [
      'Mira en el plan dónde están: en el menú, el pie, los botones o los artículos.',
      'Edita cada enlace y quita la opción «nofollow».',
      'Si sale en todos, busca el ajuste en el plugin de SEO o en el tema.',
      'En aviso legal, cookies, carrito o cuenta puedes dejarlo.',
      'Pulsa Actualizar y busca «nofollow» en el código con Ctrl + U.'
    ],
    bien: 'Los enlaces a páginas que quieres en Google ya no llevan «nofollow».',
    error: 'Quitarlo también de enlaces pagados hacia otras webs.'
  },
  un_plugin_seo: {
    para: 'Para que la web le dé a Google un solo mensaje.',
    que: 'Hay más de un plugin de SEO activo. Pueden escribir títulos y datos repetidos o que se contradicen.',
    gana: 'Menos errores y menos lío al trabajar. No esperes más visitas solo por esto.',
    concepto: ['¿Qué hace un plugin de SEO?', 'Controla los títulos, las descripciones y el sitemap de WordPress. Yoast y Rank Math son los más conocidos.'],
    pasos: [
      'Haz una copia de seguridad y elige el plugin que tenga más trabajo hecho.',
      'Usa su herramienta de importar para traer los títulos y descripciones del otro.',
      'Desactiva el otro plugin, sin borrarlo todavía.',
      'Revisa en tres páginas el título, el canonical y los datos estructurados.',
      'Abre el sitemap, la lista de páginas para Google, y comprueba que funciona.'
    ],
    bien: 'Queda un solo plugin activo y tres páginas revisadas conservan sus datos.',
    error: 'Desactivar uno sin importar antes sus títulos.'
  },
  limpiar_hackeo: {
    para: 'Para recuperar la web y proteger a quien la visita.',
    que: 'Parece que alguien ha entrado en la web y ha creado páginas basura. Google puede quitarla de los resultados.',
    gana: 'Una web limpia y segura. Volver a los puestos de antes puede tardar semanas.',
    concepto: ['¿Qué es un 410?', 'La respuesta que dice «esta página se ha borrado para siempre». Ayuda a que Google quite las páginas basura.'],
    pasos: [
      'Avisa ya a tu responsable: es urgente.',
      'Haz una copia de seguridad, pasa un escáner como Wordfence y quita los archivos y usuarios desconocidos.',
      'Actualiza WordPress, el tema y los plugins. Cambia todas las contraseñas.',
      'Haz que las páginas basura respondan 410.',
      'Pide la revisión en Search Console, en Problemas de seguridad.'
    ],
    bien: 'El escáner sale limpio y la revisión está pedida en Search Console.',
    error: 'Borrar las páginas basura y dejar abierto el sitio por donde entraron.'
  },
  pagina_zona: PAGINA_ZONA,
  nueva_landing_zona: PAGINA_ZONA,
  nap_antiguo_corregido: {
    para: 'Para que nadie llame a un teléfono que ya no es del cliente.',
    que: 'Hay webs que todavía publican un teléfono antiguo. Se pierden llamadas, y Google duda de qué dato es el bueno.',
    gana: 'Que las llamadas lleguen. En Google la ayuda es pequeña.',
    concepto: ['¿Qué es un directorio?', 'Una web con listas de empresas, como Páginas Amarillas. Muchas fichas se crean solas y nadie las actualiza.'],
    pasos: [
      'Confirma con el cliente cuál es el teléfono bueno.',
      'Abre cada web de la lista y busca el teléfono antiguo.',
      'Si es un directorio, reclama la ficha o usa su formulario de corrección.',
      'Si es otra web, pide el cambio por correo.',
      'Apunta en la tarea qué webs faltan por contestar.'
    ],
    bien: 'Cada web tiene el teléfono bueno, o la petición enviada y apuntada.',
    error: 'Crear una ficha nueva en vez de corregir la antigua.'
  },
  recuperar_pagina: {
    para: 'Para frenar la caída de páginas que traían visitas.',
    que: 'Llegan menos visitas de Google que antes. Hay que encontrar la causa antes de cambiar el texto.',
    gana: 'Opciones de recuperar parte de las visitas. Si otra web responde mejor, costará más.',
    concepto: ['¿Qué es Search Console?', 'La herramienta gratuita de Google que enseña con qué búsquedas sale la web, en qué puesto y cuánta gente entra.'],
    pasos: [
      'Abre la página en Search Console y mira qué búsquedas han bajado.',
      'Comprueba si cambió el título, el texto, la dirección o si lleva «noindex» (no salir en Google).',
      'Busca esas palabras, mira quién va ahora delante y si la caída coincide con una actualización de Google.',
      'Pon al día los datos y añade lo que ellos explican y tú no.',
      'Publica los cambios y enlázala desde otras páginas.'
    ],
    bien: 'La mejora está publicada y la causa de la caída, apuntada.',
    error: 'Cambiar la dirección de la página.'
  },
  contenido_ampliado: {
    para: 'Para que la página responda de verdad a quien la visita.',
    que: 'Estas páginas tienen muy poco texto. Quien entra se queda con dudas, y Google tiene poco que mostrar.',
    queUna: 'La página tiene muy poco texto. Quien entra se queda con dudas, y Google tiene poco que mostrar.',
    gana: 'Más opciones de salir en Google y de que contacten. Escribir más por escribir no ayuda.',
    concepto: ['¿Cuánto texto hace falta?', 'El necesario para resolver las dudas. Brain avisa por debajo de 200 palabras, pero llegar a esa cifra no basta.'],
    pasos: [
      'Lee la página como si fueras cliente y apunta qué dudas te quedan.',
      'Explica el servicio, cómo se trabaja y un precio orientativo.',
      'Añade las preguntas más frecuentes y confirma los datos y los precios con el cliente.',
      'Si no hay más que contar, propón unirla a otra página.',
      'Pulsa Actualizar y léela en el móvil.'
    ],
    bien: 'La página resuelve las dudas básicas y pasa de 200 palabras.',
    error: 'Rellenar con frases vacías para llegar al número.'
  },
  restos_ia: {
    para: 'Para que nadie lea lo que una IA le decía a quien escribió el texto.',
    que: 'En estas páginas quedan frases de una conversación con una IA, o enlaces propios con la etiqueta de ChatGPT.',
    queUna: 'En la página quedan frases de una conversación con una IA, o enlaces propios con la etiqueta de ChatGPT.',
    gana: 'Una página que da confianza y visitas bien contadas en Analytics. No esperes más visitas solo por esto.',
    concepto: ['¿Qué es un resto de la IA?', 'Algo que se copió de más, como «¿Te lo preparo?». La etiqueta es lo que ChatGPT añade al final de un enlace.'],
    pasos: [
      'Abre la página y busca la frase que no va dirigida a tu cliente.',
      'Bórrala en WordPress y comprueba que el párrafo se entiende.',
      'En los enlaces a la propia web, borra desde «?utm_source» hasta el final.',
      'Si el enlace sale en muchas páginas, cámbialo en la plantilla.',
      'Pulsa Actualizar y vuelve a leer la página.'
    ],
    bien: 'No queda ninguna frase de la IA y los enlaces propios van limpios.',
    error: 'Borrar un párrafo entero que sí decía algo útil.'
  },
  contenido_duplicado: {
    para: 'Para que Google sepa qué página tiene que mostrar.',
    que: 'Varias páginas tienen el mismo texto o casi. Google suele elegir una y dejar de lado las demás.',
    gana: 'Una página clara para cada tema. No siempre trae más visitas.',
    concepto: ['¿Qué es un 301?', 'Un aviso permanente que lleva de una dirección a otra. Quien entra en la antigua acaba en la nueva.'],
    pasos: [
      'Abre las páginas a la vez y marca qué texto se repite.',
      'Si es un bloque común, como un listado que copia artículos enteros, haz que enseñe solo un resumen.',
      'Si sobra una página, pasa lo útil a la buena y redirígela con un 301.',
      'Si hacen falta las dos, escribe un texto propio para cada una.',
      'Publica los cambios y vuelve a compararlas.'
    ],
    bien: 'Ninguna de estas páginas repite el texto de otra.',
    error: 'Cambiar cuatro palabras y dejar el resto igual.'
  },
  imagenes_alt: {
    para: 'Para que se entienda cada imagen aunque no se vea.',
    que: 'Hay imágenes sin su descripción. Quien no puede verlas no sabe qué hay, y Google tiene menos pistas.',
    gana: 'Una web más accesible y opciones de salir en Google Imágenes. No esperes un gran cambio.',
    concepto: ['¿Qué es el texto alternativo?', 'Una frase que describe la imagen. No se ve en la página, pero la leen Google y los lectores de pantalla.'],
    pasos: [
      `${WP_ABRIR} y pulsa la imagen.`,
      'Busca el campo «Texto alternativo» en el panel de la derecha.',
      'Escribe en una frase lo que se ve.',
      'Repite con todas las imágenes de la página.',
      'Pulsa Actualizar.'
    ],
    bien: 'Todas las imágenes de estas páginas tienen su texto alternativo.',
    error: 'Llenarlo de palabras clave en vez de describir la imagen.'
  },
  enlazado_interno: {
    para: 'Para que las páginas escondidas se encuentren fácil.',
    que: 'Les llegan pocos enlaces de la propia web, o quedan muy escondidas. A Google y a los lectores les cuesta encontrarlas.',
    queUna: 'Le llegan pocos enlaces de la propia web, o queda muy escondida. A Google y a los lectores les cuesta encontrarla.',
    gana: 'Que Google las encuentre y les dé más importancia. No podemos prometer una cifra de visitas.',
    concepto: ['¿Qué es un enlace interno?', 'Un enlace de una página de la web a otra de la misma web. Google los sigue para descubrir páginas.'],
    pasos: [
      'Comprueba que la página sigue siendo útil. Si no, pregunta antes de enlazarla.',
      'Busca en la web dos o tres páginas que traten un tema cercano.',
      'Añade en ellas un enlace con palabras que digan a dónde lleva.',
      'Si la página es importante, ponla también en el menú o en el pie.',
      'Comprueba que se llega desde la portada en tres clics o menos.'
    ],
    bien: 'Se llega a cada página desde la portada en tres clics o menos.',
    error: 'Poner «haz clic aquí» como texto del enlace.'
  },
  schema_negocio: {
    para: 'Para que Google entienda qué negocio es y dónde está.',
    que: 'A la web le faltan los datos del negocio en el formato que Google lee mejor, o están incompletos.',
    gana: 'Menos dudas para Google sobre el negocio. No hace subir de puesto por sí solo.',
    concepto: ['¿Qué son los datos estructurados?', 'Un código que no se ve y que dice el nombre, la dirección y el teléfono del negocio. También se llama schema o JSON-LD.'],
    pasos: [
      'Abre Salud web en Brain y busca «Datos estructurados (JSON-LD)».',
      'Comprueba que los datos son los del cliente y copia el código.',
      'Pégalo en la cabecera de todas las páginas, con un plugin de códigos o en el tema.',
      'Si ya había otro código con los mismos datos, deja solo uno.',
      'Vacía la caché y pasa la dirección por la prueba de resultados enriquecidos de Google.'
    ],
    bien: 'La prueba de Google lee los datos del negocio y no marca errores.',
    error: 'Dejar un teléfono o un horario distinto del de la ficha de Google.'
  },
  schema_servicio: {
    para: 'Para que Google entienda qué servicio ofrece cada página.',
    que: 'A las páginas de servicio les falta el código que dice qué se ofrece, quién lo da y dónde.',
    gana: 'Menos dudas para Google sobre lo que ofrece el negocio. No hace subir de puesto por sí solo.',
    concepto: ['¿Qué es el tipo Service?', 'Un código que no se ve y que dice el nombre del servicio, quién lo da y en qué zona.'],
    pasos: [
      'Abre la página y busca «Service» en su código: puede que ya esté.',
      'Prepara el JSON-LD con el nombre, la descripción, el negocio y la zona.',
      'Usa solo datos que se lean en la página o en la ficha del cliente.',
      'Pégalo solo en esa página, con el plugin de SEO o uno de códigos.',
      'Vacía la caché y pasa la dirección por el validador de schema.org.'
    ],
    bien: 'El validador lee un «Service» sin errores en cada página.',
    error: 'Poner valoraciones o zonas que no son ciertas.'
  },
  schema_producto: {
    para: 'Para que Google lea bien el precio y la foto del producto.',
    que: 'A las páginas de producto les falta el código que dice el nombre, la foto y el precio.',
    gana: 'Puede salir el precio en Google. Google decide si lo enseña.',
    concepto: ['¿Qué es el tipo Product?', 'Un código que no se ve y que dice el nombre, la foto y el precio de un producto.'],
    pasos: [
      'Pasa la dirección por la prueba de resultados enriquecidos: la tienda puede ponerlo ya.',
      'Si falta, prepara el JSON-LD con el nombre, la foto y el precio que se ven.',
      'No pongas valoraciones que no estén en la página.',
      'Pégalo solo en esa página, con el plugin de SEO o uno de códigos.',
      'Vacía la caché y repite la prueba de Google.'
    ],
    bien: 'La prueba de Google lee el producto con el mismo precio de la página.',
    error: 'Dejar dos códigos del mismo producto con precios distintos.'
  },
  respuesta_directa: {
    para: 'Para que quien busca encuentre la respuesta nada más entrar.',
    que: 'La página tarda en responder a lo que la gente busca. Google y los asistentes suelen citar respuestas claras y cortas.',
    gana: 'Una respuesta fácil de citar. Que la citen lo decide cada buscador.',
    concepto: ['¿Qué es una respuesta directa?', 'Un párrafo de 40 a 60 palabras que contesta a la búsqueda y se entiende solo, sin leer el resto.'],
    pasos: [
      'Mira la búsqueda principal de la página y léela como una pregunta.',
      'Escribe un párrafo de 40 a 60 palabras que la responda en la primera frase.',
      'Usa solo datos que ya estén en la página o en la ficha.',
      'Ponlo arriba, justo debajo del título.',
      'Si hay búsquedas con más dudas, añade esas preguntas al final.'
    ],
    bien: 'La respuesta se ve arriba y se entiende sin leer lo demás.',
    error: 'Repetir el título con otras palabras sin responder nada.'
  },
  schema_limpieza: {
    para: 'Para quitar código que Google no usa o no admite.',
    que: 'Llevan un marcado de preguntas frecuentes, que Google ya casi no muestra, o de valoraciones propias, que no admite.',
    queUna: 'Lleva un marcado de preguntas frecuentes, que Google ya casi no muestra, o de valoraciones propias, que no admite.',
    gana: 'Un código más limpio y con menos riesgo de avisos de Google. No esperes más visitas.',
    concepto: ['¿Qué es el marcado?', 'Código que no se ve y le explica a Google partes de la página. Quitarlo no borra el texto visible.'],
    pasos: [
      'Mira en el plan qué marcado sobra en cada página.',
      'Búscalo en el bloque de preguntas, en el plugin de SEO o en el tema.',
      'Desactiva solo el marcado. Las preguntas visibles se quedan.',
      'Quita del código las notas que el negocio se pone a sí mismo.',
      'Vacía la caché y repite la prueba de resultados enriquecidos de Google.'
    ],
    bien: 'El código ya no lleva preguntas frecuentes ni valoraciones propias.',
    error: 'Borrar las preguntas que lee la gente.'
  },
  canibalizacion_resuelta: {
    para: 'Para que Google tenga claro qué página mostrar.',
    que: 'Google cambia de una página a otra para la misma búsqueda. Compiten entre ellas y ninguna sube todo lo que podría.',
    gana: 'Una página fuerte en vez de varias a medias. Tarda semanas y no siempre sube.',
    concepto: ['¿Qué es la canibalización?', 'Dos o más páginas de la misma web que compiten por la misma búsqueda y se quitan el sitio.'],
    pasos: [
      'Mira en el plan qué búsquedas y qué páginas están afectadas.',
      'Elige la página buena, la que mejor responde y sale. Pide el visto bueno antes de quitar ninguna.',
      'Pasa a la buena lo útil de las demás y redirígelas con un 301 (aviso permanente).',
      'Si conservas otra, dale un tema distinto en título, H1 (título principal) y texto.',
      'Enlaza desde ella a la buena con el texto de la búsqueda.'
    ],
    bien: 'Cada búsqueda tiene una sola página que la responde.',
    error: 'Quitar una página sin mirar antes cuántas visitas trae.'
  },
  nap_coherente: {
    para: 'Para que el cliente tenga los mismos datos en todas partes.',
    que: 'El nombre, la dirección o el teléfono no coinciden en todos los sitios, o faltan. Eso confunde a la gente y a Google.',
    gana: 'Que lleguen las llamadas y las visitas al local. En Google la ayuda es pequeña.',
    concepto: ['¿Qué es el NAP?', 'Las siglas en inglés de nombre, dirección y teléfono. Google los compara para saber si es el mismo negocio.'],
    pasos: [
      'Pregunta al cliente cuáles son los datos buenos.',
      'Corrígelos en la web: pie, página de contacto y aviso legal.',
      'Corrígelos en los datos estructurados, el código que lee Google.',
      'Corrígelos en la ficha de Google y en los directorios.',
      'Actualiza también la ficha del cliente en Brain.'
    ],
    bien: 'Nombre, dirección y teléfono son idénticos en la web, Google y los directorios.',
    error: 'Elegir tú el dato bueno sin preguntar al cliente.'
  },
  nueva_landing_servicio: {
    para: 'Para que cada servicio tenga una página donde encontrarlo.',
    que: 'El cliente ofrece un servicio que no tiene página propia. Cuando alguien lo busca, Google no tiene qué enseñar.',
    gana: 'Opciones de salir cuando buscan ese servicio. Una página nueva suele tardar meses en coger puesto.',
    concepto: ['¿Qué es una llamada a la acción?', 'La frase o el botón que dice qué hacer ahora, como «Pide presupuesto» o «Llámanos».'],
    pasos: [
      'Pide al cliente los datos reales del servicio, con fotos y zona.',
      'Cuenta qué incluye, para quién es y cómo se trabaja.',
      'Añade las preguntas frecuentes y una llamada a la acción.',
      'Pide que revisen el texto antes de publicarlo.',
      'Publícala y enlázala desde el menú y desde la portada.'
    ],
    bien: 'La página está publicada y se llega desde el menú y la portada.',
    error: 'Juntar varios servicios en la misma página.'
  },
  nueva_pagina_tema: {
    para: 'Para dar una página propia a un tema que la gente busca.',
    que: 'Google ya enseña la web en estas búsquedas, pero ninguna página trata el tema a fondo.',
    gana: 'Opciones de subir en esas búsquedas. Una página nueva suele tardar meses en coger puesto.',
    concepto: ['¿Qué es la búsqueda principal?', 'Las palabras que más usa la gente para un tema. Van en el título, en el H1 (título principal) y en la dirección.'],
    pasos: [
      'Mira en el plan qué búsquedas agrupa el tema.',
      'Crea una página y pon la búsqueda principal en título, H1 y dirección.',
      'Explica qué se ofrece, para quién, dónde y cómo. Añade un precio orientativo y las preguntas frecuentes.',
      'Termina con una llamada a la acción, como «Pide presupuesto».',
      'Publícala y enlázala desde el menú o desde las páginas relacionadas.'
    ],
    bien: 'La página está publicada, trata un solo tema y recibe enlaces.',
    error: 'Hacer una página por cada variante de la misma búsqueda.'
  },
  reforzar_pagina_tema: {
    para: 'Para que cada tema tenga una página principal clara.',
    que: 'Google reparte las apariciones del tema entre varias páginas. Ninguna tiene bastante fuerza para subir.',
    gana: 'Una página con más opciones de subir. No podemos prometer un puesto.',
    concepto: ['¿Qué es el H1?', 'El título principal que se lee dentro de la página. Debe usar las palabras que busca la gente.'],
    pasos: [
      'Abre la página elegida: está señalada en el plan.',
      'Pon la búsqueda principal en su título y en su H1, y amplía la parte que la responde.',
      'Enlázala desde las otras páginas con el texto de la búsqueda.',
      'Si otra página dice lo mismo, únela a esta con un 301 (aviso permanente).',
      'Pulsa Actualizar y revisa la página publicada.'
    ],
    bien: 'La página elegida responde al tema y recibe enlaces de las otras.',
    error: 'Reforzar otra página distinta de la señalada.'
  },
  optimizar_al_alcance: {
    para: 'Para acercar a los primeros puestos lo que ya está cerca.',
    que: 'Google ya la enseña cerca de los primeros puestos, entre el 4 y el 15. Arriba es donde más se pulsa.',
    gana: 'Opciones de subir y recibir más visitas. También cuenta lo que haga la competencia.',
    concepto: ['¿Por qué esta página y no otra?', 'Porque Google ya la considera útil para esa búsqueda. Mejorarla suele costar menos que empezar otra de cero.'],
    pasos: [
      'Busca las palabras en Google y apunta qué explican los tres primeros resultados y tu página no.',
      'Pon la búsqueda en el título y en el H1 (título principal), si no está.',
      'Añade o amplía el apartado que la responde, mejor que ellos.',
      'Enlázala desde otras páginas con el texto de la búsqueda.',
      'Pulsa Actualizar y revisa la página publicada.'
    ],
    bien: 'La mejora está publicada. Brain mira si han cambiado el título, el H1 o el texto.',
    error: 'Repetir la búsqueda muchas veces sin añadir nada útil.'
  },
  retirar_pagina: {
    para: 'Para que la web hable solo de lo que se vende.',
    que: 'Estas páginas no aportan nada: tratan de algo que el cliente no ofrece o tienen textos de muestra sin cambiar.',
    queUna: 'Esta página no aporta nada: trata de algo que el cliente no ofrece o tiene textos de muestra sin cambiar.',
    gana: 'Una web más clara para Google y para quien compra. No se notará en visitas.',
    concepto: ['¿Qué es un 404?', 'La respuesta de la web cuando una página no existe. Con el tiempo, Google deja de mostrarla.'],
    pasos: [
      'Mira en Search Console, en Enlaces, si otra web enlaza a la página.',
      'Si la enlazan, redirígela (301, aviso permanente) a la más parecida. ¿No hay ninguna? Pregunta a dirección.',
      'Si no, quita los enlaces que llevan a ella desde la propia web.',
      'Bórrala y comprueba que sale el aviso de «página no encontrada».',
      'Sácala del sitemap (la lista de páginas para Google).'
    ],
    bien: 'La dirección ya no se abre o lleva a otra página parecida.',
    error: 'Borrar una página a la que enlazan otras webs.'
  },
  redirigir_pagina: {
    para: 'Para que quien llegue acabe en la página buena.',
    que: 'Estas páginas aportan poco y hay otra que responde a lo mismo. Dirección ya ha decidido llevarlas allí.',
    queUna: 'Esta página aporta poco y hay otra que responde a lo mismo. Dirección ya ha decidido llevarla allí.',
    gana: 'Lo que valía la página vieja pasa a la buena. Puede no notarse en visitas.',
    concepto: ['¿Qué es una redirección 301?', 'Un aviso permanente que lleva a las personas y a Google de una dirección a otra.'],
    pasos: [
      'Mira en el encargo a qué página va cada una.',
      'Si la vieja tiene algo útil, pásalo antes a la de destino.',
      'Pon la redirección 301 a esa página, nunca a la portada.',
      'Cambia los enlaces de la web para que vayan directos al destino.',
      'Abre la dirección vieja y comprueba dónde acaba.'
    ],
    bien: 'Al abrir la dirección vieja se llega a la página indicada.',
    error: 'Mandarlas todas a la portada.'
  },
  indexacion_corregida: {
    para: 'Para que las páginas buenas puedan salir en Google.',
    que: 'Lo que ve Google y lo que hay en la web no encaja. Puede haber páginas bloqueadas, cambiadas o sin enlaces.',
    gana: 'Que las páginas útiles puedan salir en Google. Las que sobran no traerán visitas.',
    concepto: ['¿Qué es noindex?', 'Una etiqueta que pide a Google que no muestre la página. El archivo robots.txt, en cambio, le impide entrar a leerla.'],
    pasos: [
      'Mira en el plan qué le pasa a cada página.',
      'Decide si debe salir en Google. Si dudas, pregunta.',
      'Si debe salir, quítale el «noindex» o el bloqueo de robots.txt y enlázala desde una página relacionada.',
      'Si sobra, redirígela con un 301 (aviso permanente) a la más parecida.',
      'Comprueba la dirección en Search Console, en la inspección de URLs.'
    ],
    bien: 'Cada página útil se abre, recibe enlaces y no está bloqueada.',
    error: 'Quitar el «noindex» a páginas que están ocultas a propósito.'
  },
  contenido_nuevo: {
    para: 'Para responder a algo que la web aún no explica.',
    que: 'Toca publicar un artículo nuevo sobre un tema que la web todavía no trata.',
    gana: 'Opciones de salir en Google cuando busquen el tema. Un artículo nuevo suele tardar meses.',
    concepto: ['¿Qué es un brief?', 'La guía del artículo. Dice qué debe explicar, para quién y qué enseña Google hoy sobre ese tema.'],
    pasos: [
      'Abre Artículos en Brain, entra en Briefs y busca el de este tema.',
      'Comprueba que ninguna página de la web trata ya lo mismo.',
      'Redacta o revisa el texto con datos reales del cliente.',
      'Enlaza el artículo con la página de su servicio.',
      'Publícalo y comprueba en la web que se ve bien.'
    ],
    bien: 'El artículo está publicado, con los datos revisados y un enlace al servicio.',
    error: 'Escribir sobre algo que ya explica otra página de la web.'
  },
  web_cambio: {
    para: 'Para que quien visita la página pueda contactar fácil.',
    que: 'La página recibe visitas, pero algo puede frenar el contacto: el teléfono, el formulario o un botón poco claro.',
    gana: 'Más opciones de que las visitas contacten. No trae visitas nuevas.',
    concepto: ['¿Qué es una llamada a la acción?', 'La frase o el botón que dice qué hacer ahora, como «Pide presupuesto» o «Llámanos».'],
    pasos: [
      'Abre la página en el móvil: el teléfono debe verse y poder pulsarse.',
      'Deja una sola llamada a la acción principal.',
      'Quita del formulario los campos que no hagan falta.',
      'Envía un formulario de prueba y confirma que llega.',
      'Apunta en la tarea qué has cambiado.'
    ],
    bien: 'En el móvil se contacta sin buscar, y el formulario de prueba ha llegado.',
    error: 'Dar por bueno el formulario sin enviar una prueba.'
  }
};

/** Casos que no se distinguen solo por la técnica. */
export const CASOS = {
  /** El texto con el número de páginas lo pone guia.ts. */
  enlaces: {
    para: 'Para reforzar esa página dentro de la web y ayudarla a subir en Google.',
    que: '',
    gana: 'Más opciones de subir en Google y lectores que llegan de otras páginas. No podemos prometer una cifra de visitas.',
    concepto: ['¿Qué es un enlace interno?', 'Un enlace de una página de la web a otra de la misma web. Sus palabras le dicen a Google de qué trata el destino.'],
    pasos: [
      'Abre la página en WordPress y pulsa Editar.',
      'Busca un párrafo donde el tema encaje. Si no lo hay, añade una frase corta.',
      'Selecciona el texto del enlace, pulsa Ctrl + K y pega la dirección de destino.',
      'Pulsa Actualizar, prueba el enlace en la web y marca el punto.'
    ],
    bien: 'Cada página tiene su enlace y abre el destino correcto. Brain lo comprueba.',
    error: 'Poner «haz clic aquí» como texto, o meterlo en una frase que no tiene que ver.'
  },
  resenasEntrega: {
    para: 'Para que el cliente pueda empezar a pedir reseñas.',
    que: 'El material está preparado, pero el cliente aún no lo tiene. Las reseñas las consigue él.',
    gana: 'Más opciones de salir en el mapa y de que lo elijan. Que lleguen depende del cliente.',
    concepto: ['¿Qué es el material?', 'Un enlace que abre la ventana para escribir la reseña, y mensajes de WhatsApp y correo ya escritos.'],
    pasos: [
      'Abre Estrategia en Brain, entra en Reseñas y copia el enlace y los mensajes.',
      'Envíaselos al cliente.',
      'Explícale cuándo pedirlas: el mismo día, al terminar el trabajo o la visita.',
      'Recuérdale las normas: a todos los clientes y sin regalos.'
    ],
    bien: 'El cliente tiene el material y sabe cuándo y a quién pedírselas.',
    error: 'Enviarle el material sin explicarle cómo usarlo.'
  },
  resenasRecordatorio: {
    para: 'Para que el cliente no se olvide de pedir reseñas.',
    que: 'Las reseñas las consigue el cliente. Si nadie se lo recuerda, es fácil que deje de pedirlas.',
    gana: 'Más opciones de salir en el mapa y de que lo elijan. Que lleguen depende del cliente.',
    concepto: ['¿Qué es una lectura?', 'Las reseñas y la nota media que tiene la ficha un día concreto. Comparando lecturas se ve cuántas llegan.'],
    pasos: [
      'Mira cuántas reseñas tiene hoy la ficha de Google.',
      'Abre Estrategia en Brain, entra en Reseñas y apunta la lectura.',
      'Escribe al cliente y cuéntale cómo va.',
      'Pregúntale si las está pidiendo y qué le frena.'
    ],
    bien: 'La lectura está apuntada y el cliente ha recibido el recordatorio.',
    error: 'Decirle que las pida solo a los clientes contentos.'
  },
  articuloControl: {
    para: 'Para publicar un texto correcto y con la voz del cliente.',
    que: 'Brain ha escrito el artículo y espera tu revisión. Un dato equivocado daña la confianza en el cliente.',
    gana: 'Opciones de salir en Google cuando busquen el tema. Suele tardar meses.',
    concepto: ['¿Qué tengo que revisar?', 'Los datos, los precios y los nombres. También que suene al cliente y que los enlaces funcionen.'],
    pasos: [
      'Abre el artículo y léelo entero una vez, sin corregir.',
      'Corrige los datos marcados como «sin confirmar».',
      'Si falta un precio o un nombre, pregunta al cliente.',
      'Prueba los enlaces y mira que las imágenes encajen.',
      'Pulsa «Crear borrador en WordPress».'
    ],
    bien: 'No queda nada «sin confirmar» y el borrador existe en WordPress.',
    error: 'Dar por bueno un precio sin preguntar al cliente.'
  },
  articuloEnPagina: {
    para: 'Para que la página de siempre responda mejor a lo que buscan.',
    que: 'El texto nuevo es para una página que ya existe. Hasta que lo copies en ella, nadie puede leerlo.',
    gana: 'Opciones de recuperar visitas. Suele tardar semanas.',
    concepto: ['¿Por qué no una página nueva?', 'Dos páginas del mismo tema se quitan visitas entre ellas. La de siempre ya la conoce Google.'],
    pasos: [
      'Abre el borrador desde la ficha del artículo.',
      'Guarda una copia de la página de siempre.',
      'Copia en ella el texto nuevo. No publiques el borrador.',
      'Mira la página en el móvil.',
      'Apunta su dirección en la ficha del artículo.'
    ],
    bien: 'La página de siempre enseña el texto nuevo y conserva su dirección.',
    error: 'Publicar el borrador: quedarían dos páginas del mismo tema.'
  },
  articuloBorrador: {
    para: 'Para que el artículo salga por fin en la web.',
    que: 'El artículo está guardado como borrador en WordPress. Hasta que lo publiques, nadie puede leerlo.',
    gana: 'Opciones de salir en Google cuando busquen el tema. Suele tardar meses.',
    concepto: ['¿Qué es un borrador?', 'Un artículo guardado que solo ve quien tiene acceso a WordPress. Ni el público ni Google lo ven.'],
    pasos: [
      'Abre la ficha del artículo y pulsa «Publicar en la web».',
      'Elige la portada y la categoría, y confirma.',
      'Si no ves ese botón, publícalo en WordPress y apunta su dirección en la ficha.',
      'Espera a que Brain lo compruebe.',
      'Abre la página y mírala en el móvil.'
    ],
    bien: 'El artículo se abre en la web y Brain empieza a medirlo.',
    error: 'Poner una portada que no tiene que ver con el tema.'
  },
  solapeUnir: {
    para: 'Para tener una página fuerte en vez de dos a medias.',
    que: 'Dos páginas de la web tratan casi lo mismo.',
    gana: 'Más opciones de que suba la página buena. Tarda semanas y no es seguro.',
    concepto: ['¿Qué es un 301?', 'Un aviso permanente que lleva de una dirección a otra. Quien entra en la antigua acaba en la nueva.'],
    pasos: [
      'Haz una copia de las dos páginas y confirma con tu responsable cuál es la buena.',
      'Pasa a la buena lo que solo tenga la otra.',
      'Redirige la otra con un 301 desde el plugin de redirecciones.',
      'Cambia los enlaces de la web que iban a la página quitada.',
      'Abre la dirección antigua: debe llevarte a la buena.'
    ],
    bien: 'La dirección antigua te lleva a la página buena. Brain lo comprueba.',
    error: 'Borrar la página que sobra sin redirigirla.'
  },
  solapeDiferenciar: {
    para: 'Para que cada página responda a una búsqueda distinta.',
    que: 'Dos páginas de la web se parecen demasiado.',
    gana: 'Que cada página tenga su sitio en Google. Tarda semanas y no es seguro.',
    concepto: ['¿Qué es un H1?', 'El título principal que se lee dentro de la página. Con el título SEO, le dice a Google de qué trata.'],
    pasos: [
      'Elige una búsqueda distinta para cada página.',
      'Cambia el título, el H1 y el primer apartado de cada una.',
      'Quita los bloques que se repiten.',
      'Enlaza una página con la otra.',
      'Publica los cambios y léelas seguidas: deben contar cosas distintas.'
    ],
    bien: 'Cada página tiene su propio título, su H1 y su tema, sin bloques repetidos.',
    error: 'Cambiar solo el título y dejar el mismo texto.'
  },
  /** Los pasos y el porqué son los de la tarea. */
  novedad: {
    para: 'Para saber si este cambio afecta al cliente.',
    que: 'Ha salido una novedad que puede afectar a esta web.',
    gana: 'Adelantarte al cambio, o descartar que le afecte. No mejora la web por sí sola.',
    concepto: ['¿Qué es una novedad?', 'Un cambio que anuncia Google o cuenta una web del sector. No todos afectan a todos los clientes.'],
    pasos: [],
    bien: 'Queda escrito si le afecta y qué se hace.',
    error: 'Cambiar la web sin confirmar antes que le afecta.'
  },
  /** Los pasos y el porqué son los de la tarea. */
  ensayo: {
    para: 'Para probar un cambio en pocas páginas antes de extenderlo.',
    que: 'Es una prueba. La idea que queremos comprobar es esta:',
    gana: 'Saber si funciona antes de hacerlo en más páginas. Descubrir que no funciona también vale.',
    concepto: ['¿Qué es una página de control?', 'Una página parecida que no se toca. Sirve para comparar y saber si el cambio ha tenido efecto.'],
    pasos: [],
    bien: 'El cambio está en todas las páginas de prueba y en ninguna de control.',
    error: 'Tocar una página de control antes de que termine el ensayo.'
  }
} satisfies Record<string, Ficha>;

/** Preparar la base: trabajos sin técnica propia, reconocidos por su título (lib/seo/estrategia/caso-rules.ts, FOUNDATIONS). */
export const CIMIENTOS: Record<string, Ficha> = {
  'Conectar Search Console': {
    para: 'Para saber qué trae Google a esta web.',
    que: 'Search Console no está conectado. Sin él no vemos con qué búsquedas sale la web ni cuánta gente entra.',
    gana: 'Datos para decidir bien. No trae visitas por sí solo.',
    concepto: ['¿Qué es Search Console?', 'La herramienta gratuita de Google que enseña con qué búsquedas sale la web, en qué puesto y cuánta gente entra.'],
    pasos: [
      'Pide al cliente acceso de propietario a la propiedad de dominio.',
      'Si no la tiene, pídele acceso al dominio para poder crearla.',
      'Asígnala al proyecto en Fuentes de datos.',
      'Vuelve al día siguiente y comprueba que llegan datos.'
    ],
    bien: 'Al día siguiente Brain ya enseña datos de Search Console.',
    error: 'Aceptar un acceso de solo lectura: hace falta el de propietario.'
  },
  'Tener la web en marcha': {
    para: 'Para tener una web sobre la que trabajar.',
    que: 'El cliente todavía no tiene su web en marcha. Sin web no hay nada que enseñar en Google.',
    gana: 'Poder empezar el trabajo de SEO. Las visitas no llegarán con esta tarea.',
    concepto: ['¿Qué es el dominio?', 'La dirección de la web, como ejemplo.com. Conviene que esté a nombre del cliente.'],
    pasos: [
      'Pregunta al cliente qué web va a usar y para cuándo estará.',
      'Apúntala en el proyecto en cuanto exista.',
      'Si no hay fecha, avisa a tu responsable.'
    ],
    bien: 'La web se abre y su dirección está apuntada en el proyecto.',
    error: 'Apuntar la dirección de la copia de pruebas.'
  },
  'Confirmar servicios y zona con el cliente': {
    para: 'Para trabajar solo en lo que el cliente quiere vender.',
    que: 'Los servicios y la zona están sin confirmar. De ahí salen las páginas y las búsquedas de la estrategia.',
    gana: 'No perder tiempo en páginas que no interesan. No trae visitas por sí solo.',
    concepto: ['¿Qué es el Expediente?', 'El apartado de Brain con lo que sabemos del negocio: qué ofrece, dónde trabaja y con quién compite.'],
    pasos: [
      'Abre el Expediente del proyecto.',
      'Repasa con el cliente qué servicios quiere vender más.',
      'Pregúntale en qué zonas trabaja de verdad.',
      'Confirma en el Expediente cada servicio y cada zona.'
    ],
    bien: 'Los servicios y la zona salen como confirmados en el Expediente.',
    error: 'Confirmarlos por lo que dice la web, sin preguntar al cliente.'
  },
  'Medir los contactos de la web': {
    para: 'Para saber cuántas visitas acaban en contacto.',
    que: 'Hoy no se sabe cuánta gente llama o rellena el formulario. Sin ese dato no vemos si el trabajo sirve.',
    gana: 'Un dato claro para decidir. No trae contactos por sí solo.',
    concepto: ['¿Qué es un evento clave?', 'Una acción que marcamos como importante en Google Analytics, como enviar un formulario o pulsar el teléfono.'],
    pasos: [
      'Si Brain no lo ha hecho, crea en Tag Manager un activador por llamada, WhatsApp y formulario.',
      'En Tag Manager, manda ese aviso a Analytics. El de Brain se llama «kiju_contacto».',
      'En Analytics, márcalo como evento clave.',
      'Haz una prueba de cada uno en la web.',
      'Comprueba que las pruebas aparecen en Rendimiento, en Brain.'
    ],
    bien: 'Las dos pruebas aparecen en Rendimiento.',
    error: 'Contar como contacto cada visita a la página de contacto.'
  },
  'Revisar la web con un rastreo completo': {
    para: 'Para saber si Google puede leer la web.',
    que: 'Aún no se ha revisado la web entera. Puede haber fallos que impidan salir en Google y que nadie ha visto.',
    gana: 'Una lista clara de qué arreglar. No trae visitas hasta que se arregle.',
    concepto: ['¿Qué es un rastreo?', 'Un recorrido automático por las páginas de la web. Va de enlace en enlace, como hace Google.'],
    pasos: [
      'Abre Salud web en Brain y lanza el rastreo.',
      'Espera a que termine y repasa primero lo crítico.',
      'Abre Arreglos y aprueba lo que impide a Google leer la web.',
      'Si no puedes aprobarlo, avisa a tu responsable.'
    ],
    bien: 'El rastreo ha terminado y lo crítico está aprobado en Arreglos.',
    error: 'Aprobar todos los avisos a la vez, también los que no urgen.'
  },
  'Preparar la estrategia siguiente': {
    para: 'Para elegir bien en qué trabajar los próximos meses.',
    que: 'Ya hay datos del primer mes. Con ellos se puede decidir dónde merece la pena poner las horas.',
    gana: 'Una estrategia apoyada en datos. No trae visitas por sí sola.',
    concepto: ['¿Qué es una apuesta?', 'Cada línea de trabajo de la estrategia, como publicar artículos o completar la ficha de Google.'],
    pasos: [
      'Repasa qué visitas, búsquedas y páginas han funcionado.',
      'Pregunta al cliente qué servicios le interesan más ahora.',
      'Apunta lo que has visto en la tarea.',
      'Avisa a quien aprueba la estrategia.'
    ],
    bien: 'Quien aprueba tiene tus notas y lo que ha dicho el cliente.',
    error: 'Decidir solo con los datos, sin hablar con el cliente.'
  }
};
