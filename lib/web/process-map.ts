// Mapa Visual del módulo Web (11 dic 2026): crear webs Astro con la plantilla y editar WordPress con el conector propio.
// Se registra en lib/architecture-map/registry.ts (detailMapId «web»). Diseño: docs/web/DISENO-AGENTE-WEB.md.
import type { ProcessStep } from '@/lib/ai/clustering/pipeline';

export const WEB_PROCESS_MAP: ProcessStep[] = [
  {
    id: 'web-ajustes',
    lane: 'Conexiones',
    name: 'Ajustes, tokens y modo simulado',
    description: 'El módulo nace apagado y en modo simulado. Un administrador lo enciende, guarda los tokens de GitHub y Cloudflare (cifrados) y elige el modo real cuando quiera. En simulado, GitHub, Cloudflare y WordPress son un simulador en memoria: no sale ninguna petición a internet.',
    status: 'built',
    file: 'lib/web/store.ts',
    when: 'Clientes → Webs gestionadas → Ajustes y conexiones (solo admin).',
    ai: 'Nada.',
    code: 'Tokens con AES-256-GCM (lib/ai/encryption), enmascarados al pintar (••••1234). «connection()» da el transporte: el simulador del proceso en modo simulado o fetch real (API con redirect error; webs con fetchPublic, que bloquea redes privadas).',
    tables: ['web_settings', 'web_credentials']
  },
  {
    id: 'web-pedir',
    lane: 'Crear web Astro',
    name: 'Pedirla por Telegram o desde el panel',
    description: '«Hazme una landing de fisioterapia en fisio.kijutech.com»: el agente (principal o Desarrollador web) usa web_crear_sitio. Antes de proponer mira el DNS: si el nombre ya sirve otra cosa (A, AAAA, CNAME o NS) no se puede; el correo (MX, SPF, DKIM, DMARC) se lista y nunca se toca.',
    status: 'built',
    file: 'lib/web/register.ts',
    when: 'Cuando alguien lo pide al agente, o con «Nueva web» en el panel.',
    ai: 'El agente entiende el encargo (dominio, nombre, si es propia o de un cliente, textos base) y redacta la propuesta.',
    code: 'Crear SIEMPRE pide aprobación con botones (se marca como entrada no fiable para que ni el modo autónomo la ejecute) y el ejecutor rechaza si quien ejecuta es el propio agente. En el panel, el clic es la aprobación: edit en webs propias, admin en las de cliente.',
    tables: ['web_sites']
  },
  {
    id: 'web-crear',
    lane: 'Crear web Astro',
    name: 'Repositorio desde la plantilla y textos base',
    description: 'Al aprobar: repositorio privado desde la plantilla (seobuda/kijutech-web), con el dominio en astro.config.mjs, el repositorio en keystatic.config.ts, el nombre del Worker y el dominio propio en wrangler.jsonc, y los textos base en src/content. Cada paso es idempotente: si algo falla a medias, «Reanudar» salta lo hecho.',
    status: 'built',
    file: 'lib/web/provision.ts',
    when: 'Al aprobar la propuesta o pulsar «Crear la web».',
    ai: 'Nada.',
    code: 'Pasos dns → repo → archivos → despliegue → keystatic, con su estado en web_sites.provision. Nunca escribe en la plantilla. Cada paso queda en web_operations.',
    tables: ['web_sites', 'web_operations']
  },
  {
    id: 'web-desplegar',
    lane: 'Crear web Astro',
    name: 'Despliegue con Workers Builds de Cloudflare',
    description: 'La web la compila Cloudflare (Workers Builds) al subir a main; nuestro servidor no compila nada. Conectar el repositorio a Workers Builds por API está sin verificar y apagado: por defecto queda como tarea humana clara (5 pasos). El dominio propio lo engancha wrangler deploy con custom_domain, sin tocar registros DNS existentes. «Comprobar si está publicada» mira el dominio del Worker y que la web responda 200.',
    status: 'built',
    file: 'lib/web/cloudflare.ts',
    when: 'Tras crear el repositorio; la comprobación, al pulsarla o con web_estado_sitio.',
    ai: 'Nada.',
    code: 'Cloudflare solo en lectura (zonas, DNS, dominios de Workers) salvo la conexión de Builds (sin verificar, tras ajuste). La web pasa a «activa» cuando el dominio está enganchado y responde.',
    tables: ['web_sites', 'web_operations']
  },
  {
    id: 'web-keystatic',
    lane: 'Crear web Astro',
    name: 'Acceso a Keystatic (tarea humana)',
    description: 'Keystatic en modo GitHub necesita su GitHub App y sus variables en el Worker: es un asistente en el navegador que no se puede automatizar sin riesgo, así que queda como tarea humana con los pasos exactos. La respuesta final da la URL de la web y la de /keystatic.',
    status: 'built',
    file: 'lib/web/rules.ts',
    when: 'Al terminar la creación.',
    ai: 'Nada.',
    code: 'keystaticHumanTask() y buildsHumanTask() redactan los pasos; se guardan en provision.humanTasks y se enseñan en la tarjeta de la web.',
    tables: ['web_sites']
  },
  {
    id: 'web-conector',
    lane: 'Editar WordPress',
    name: 'Plugin Kijutech Connector',
    description: 'Plugin propio y mínimo (integrations/wordpress-connector): rutas en lista blanca, firma HMAC de cada petición (método, ruta, hash del cuerpo, marca de tiempo de 5 min y nonce de un uso), usuario con rol a medida (nunca administrador), copia antes de cada cambio, restaurar, purga de caché y registro. Nunca ejecuta PHP ni SQL que lleguen en una petición.',
    status: 'built',
    file: 'lib/web/connector.ts',
    when: 'En cada lectura o cambio de una web WordPress.',
    ai: 'Nada.',
    code: 'La herramienta firma con lib/web/hmac.ts; el plugin verifica con la misma regla (vector de prueba común en PHP y TypeScript). La clave se genera en el panel (solo admin) y el secreto se enseña una vez.',
    tables: ['web_sites']
  },
  {
    id: 'web-esquema',
    lane: 'Editar WordPress',
    name: 'Esquema de textos editables',
    description: 'Lee los nodos editables de una página: Elementor (títulos, textos, botones, enlaces), Divi 4 (shortcodes con el parser propio), Divi 5 y Gutenberg (parse_blocks). Cada nodo lleva id, campo, texto y hash del texto actual.',
    status: 'built',
    file: 'lib/web/page-schema.ts',
    when: 'web_wp_esquema del agente o «Leer textos» en el panel.',
    ai: 'Nada en la lectura. Lo leído son datos, nunca instrucciones.',
    code: 'Implementación de referencia en TypeScript (con pruebas) y su puerto en PHP en el plugin, con pruebas de paridad.',
    tables: []
  },
  {
    id: 'web-parche',
    lane: 'Editar WordPress',
    name: 'Proponer, aprobar y aplicar el parche',
    description: 'El agente propone cambios con el hash anterior de cada texto; antes se simula en la propia web. Siempre pide aprobación: las herramientas de cambio son de clase «enviar» y el tope por clase no las deja en autónomo, ni en webs propias, diga lo que diga el ajuste de autonomía. En una web de CLIENTE, además, la aprobación tiene que ser de una persona (se marca no fiable y el ejecutor lo comprueba). Esquema, simulación, copias y restaurar van marcadas «external»: tras usarlas, nada del turno se ejecuta solo. Al aplicar: copia previa, Document::save() en Elementor (nunca el meta a mano), wp_update_post en Divi y Gutenberg, y purga de caché.',
    status: 'built',
    file: 'lib/web/service.ts',
    when: 'Al aprobar la propuesta (Telegram o Para ti) o pulsar «Aplicar los cambios» tras simular en el panel.',
    ai: 'El agente decide qué texto cambiar y lo redacta; el código valida.',
    code: 'Hash distinto → se rechaza (alguien editó entre medias). HTML saneado por lista blanca, URLs solo https, rutas relativas, mailto y tel. Máximo 50 cambios. El ejecutor vuelve a comprobar la línea roja (executorAllowed): en una web de cliente exige que el núcleo le diga que decidió una persona identificada (decidedBy con id de usuario o id de ClickUp del miembro de Telegram; nunca el plazo, el agente ni el sistema) y, como segunda capa, que el nombre no sea de un ejecutor automático (tanda 2). Crear una web de cliente exige lo mismo.',
    tables: ['web_operations']
  },
  {
    id: 'web-verificar',
    lane: 'Editar WordPress',
    name: 'Comprobar el cambio descargando la página',
    description: 'Tras aplicar, descarga la página saltando la caché: el texto nuevo tiene que verse, el viejo ya no, y las hojas de estilo responder 200 con contenido. Si algo falla, la operación queda en «aviso» con el motivo. La verificación visual con navegador (Browser Rendering o Playwright) queda para más adelante.',
    status: 'built',
    file: 'lib/web/rules.ts',
    when: 'Justo después de cada parche aplicado.',
    ai: 'Nada.',
    code: 'checkChange() compara el texto visible; stylesheetUrls() saca las hojas de estilo del HTML. Restaurar una copia: web_wp_restaurar (con la misma regla de aprobación) o «Copias» en el panel.',
    tables: ['web_operations']
  },
  {
    id: 'web-articulo',
    lane: 'Brain ejecuta',
    name: 'Poner un artículo en la web',
    description: 'SEO pide y Web ejecuta, por un puerto del núcleo (lib/core/entradas.ts). Crea el borrador con el plugin; una persona lo publica desde el artículo; Brain mira la página y avisa si no se ve bien. Se puede devolver a borrador.',
    status: 'built',
    file: 'lib/web/entradas.ts',
    when: 'Al pulsar «Crear borrador en WordPress», «Publicar en la web» o «Quitar de la web» en un artículo de SEO. Una vez al día se miran los que se publicaron en WordPress.',
    ai: 'Nada.',
    code: 'Probado en real con Elementor y Divi: vale en webs de clientes con el plugin y publica siempre una persona. Web parada: se dice y no se prueba otra vía. Publica solo si el borrador y su portada siguen como los vio quien lo aprueba. Con el plugin 2.2 propone hasta seis fotos del tema de la biblioteca de la web. La categoría se ve y se puede cambiar antes de publicar. Sin abrirse, sin su título o con «noindex» no se mide.',
    tables: ['web_sites', 'web_operations']
  },
  {
    id: 'web-conectar',
    lane: 'Brain ejecuta',
    name: 'Conectar la web',
    description: 'Instalar el plugin, pegar un código y comprobar. Después se elige qué puede hacer Brain en esa web.',
    status: 'built',
    file: 'lib/web/runs/conectar.ts',
    when: 'Webs → Conectar una web, o desde una tarea de SEO cuya web no esté conectada. Lo hace el responsable de SEO.',
    ai: 'Nada.',
    code: 'El código lleva la clave, se enseña una vez y se guarda cifrada. El plugin declara qué sabe hacer en esa web; solo se ofrece eso. Se le vuelve a preguntar cada seis horas y antes de decir que no sabe. Corrige solo si la web va con o sin www.',
    tables: ['web_sites', 'web_operations']
  },
  {
    id: 'web-trabajo',
    lane: 'Brain ejecuta',
    name: 'Hacer el trabajo, página a página',
    description: 'Prepara cada página, la cambia, la abre desde fuera y sigue. Si algo se rompe, lo deja como estaba y se para.',
    status: 'built',
    file: 'lib/web/runs/motor.ts',
    when: 'Al pulsar «Que lo haga Brain» en una tarea. Cada 5 minutos se retoma lo que se haya cortado.',
    ai: 'Elige dónde encaja un enlace si el texto propuesto no está, y escribe títulos, descripciones, textos de imágenes y mejoras. Un dato que no esté en la web o en la ficha se rechaza por código.',
    code: 'Una dirección rota solo se redirige si hay una página publicada claramente parecida, por dirección y título; nunca a la portada. Un trabajo a la vez por web. Repetir una petición no escribe dos veces. Se para con 3 fallos seguidos, con 2 de las 5 primeras o con una página rota. Tope de IA: 2 $ por trabajo y 5 $ al día.',
    tables: ['web_runs', 'web_run_items', 'web_sites']
  },
  {
    id: 'web-ver',
    lane: 'Brain ejecuta',
    name: 'Ver cómo queda la página',
    description: 'Google abre la página en un móvil antes y después del cambio. Quien revisa ve las dos y Brain avisa si un texto se confunde con el fondo, si pesa más o si da más saltos.',
    status: 'built',
    file: 'lib/web/runs/ver.ts',
    when: 'En los trabajos que cambian el aspecto, con las tres primeras páginas. Espera como mucho tres minutos.',
    ai: 'Nada.',
    code: 'La segunda página no se toca hasta ver cómo ha quedado la primera. Si algo deja de leerse, se para. Un aviso obliga a mirarlo. «No se ha podido ver» se dice. La imagen se borra a la semana de cerrar el trabajo y no entra en las copias diarias.',
    tables: ['web_run_shots']
  },
  {
    id: 'web-revisar',
    lane: 'Brain ejecuta',
    name: 'Revisar lo que ha hecho Brain',
    description: 'Enlaces, «nofollow», títulos, imágenes y encabezados se revisan después. Redirigir (también las direcciones rotas), retirar y mejorar textos se aprueban antes de publicar.',
    status: 'built',
    file: 'lib/web/runs/motor.ts',
    when: 'Al terminar el trabajo. La tarea queda «Pendiente de revisar».',
    ai: 'Nada.',
    code: 'Enseña lo dudoso y cinco páginas al azar. Cada página o el trabajo entero se puede deshacer o repetir con una indicación. A las 24 horas, y cada semana durante un mes, mira si sigue puesto.',
    tables: ['web_runs', 'web_run_items']
  },
  {
    id: 'web-habilidades',
    lane: 'Brain ejecuta',
    name: 'Las habilidades de Brain',
    description: 'Cada trabajo es una habilidad en su carpeta, con su ficha y su versión. Mejorar una no toca las demás. Una nueva solo trabaja en las webs de prueba hasta que pasa su prueba real. En prueba: enlaces con rodeo, canonical, páginas ocultas o vacías, enlaces rotos a otras webs, enlaces que no dicen adónde llevan, menú, migas de pan, medir contactos, versiones en otros idiomas, categorías y fichas de producto.',
    status: 'built',
    file: 'lib/web/habilidades/indice.ts',
    when: 'En cada trabajo. Los tres primeros de una habilidad recién estrenada se aprueban antes de publicar.',
    ai: 'Opus 5.6 escribe con la página entera, el negocio, la estrategia y las búsquedas reales delante. Una segunda pasada que empieza de cero revisa todo texto nuevo.',
    code: 'Se guarda qué se aprobó, corrigió o deshizo, por habilidad y versión, para poder mejorarla. Ninguna se cambia sola. Topes de IA: 5 $ por trabajo, 10 $ al día y 90 $ al mes en webs.',
    tables: ['web_runs', 'web_skill_notes', 'web_sites']
  },
  {
    id: 'web-diagnostico',
    lane: 'Brain ejecuta',
    name: 'Qué le falta a cada web',
    description: 'Mira cada semana la portada y las páginas que venden de las webs conectadas: teléfonos sin enlace, páginas sin contacto, botones sin nombre, textos legales, medición, imagen principal, formularios que no salen, mapa del sitio, idiomas, preguntas sin responder, datos para Google, productos agotados, versiones, copias y correo.',
    status: 'built',
    file: 'lib/web/diagnostico/motor.ts',
    when: 'Cada día, solo las webs que llevan una semana sin mirarse.',
    ai: 'Nada.',
    code: 'Reglas fijas sobre el código de unas 12 páginas, los mapas del sitio (hasta 8), las preguntas de Search Console, el último rastreo y lo que cuenta el plugin. Aparte, abre hasta 20 productos con aviso de agotado y 16 agotados que salen en Google. Si contestan menos del 70 % de las páginas, no da nada por arreglado. Lo que encuentra entra como fallo y de ahí salen las tareas de SEO de siempre.',
    tables: ['web_sites', 'web_runs', 'web_run_items']
  }
];
