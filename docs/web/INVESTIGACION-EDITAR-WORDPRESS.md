> Investigación para el bloque D (agente de Desarrollo web), 10-11 dic 2026, hecha por un agente Fable 5.2 con búsqueda web. Copia íntegra del informe.

# Cómo debe editar un agente de IA webs WordPress (Elementor, Divi, Gutenberg)

Fecha de la investigación: 10 dic 2026. Cada dato lleva su URL. Lo marcado **[NV]** no está verificado en una fuente primaria en esta sesión (lista completa al final). Las cifras de tokens son estimaciones mías, no mediciones.

## Conclusión

**Recomiendo (b): un plugin «conector» propio y mínimo en cada web, más la REST API estándar que ya usáis.**

- La REST pura sirve para artículos, medios y Gutenberg, pero no para Elementor de forma segura.
- El MCP Adapter oficial todavía no trae operaciones de escritura de contenido en el núcleo, así que habría que escribir las operaciones propias igualmente.
- El MCP oficial de Elementor solo edita páginas «atómicas» (V4), no las de widgets clásicos (V3).
- El navegador queda solo para la verificación visual, hecha por código y sin gastar tokens.

Si las operaciones del conector se registran además como «abilities», el día que convenga se exponen por el MCP Adapter sin reescribir nada.

## 1. REST API de WordPress

**Qué se puede editar**

- Entradas, páginas, revisiones (solo lectura y borrado), categorías, etiquetas, medios, usuarios, ajustes, temas, plugins y bloques reutilizables: https://developer.wordpress.org/rest-api/reference/
- Páginas: `POST /wp/v2/pages/<id>` acepta `title`, `content`, `status`, `excerpt`, `featured_media`, `meta`, `template`, `slug` y `parent`: https://developer.wordpress.org/rest-api/reference/pages/
- Elementos de menú: `/wp/v2/menu-items` con alta, edición y borrado: https://developer.wordpress.org/rest-api/reference/nav_menu_items/
- Ajustes: `/wp/v2/settings` expone solo unos 20 (título, descripción, zona horaria, página de inicio, logo, icono…). No da acceso a opciones arbitrarias de plugins: https://developer.wordpress.org/rest-api/reference/settings/
- Los campos meta solo aparecen si están registrados con `show_in_rest`; los de tipo objeto o lista exigen esquema: https://developer.wordpress.org/rest-api/extending-the-rest-api/modifying-responses/
- Un meta protegido sin `auth_callback` propio recibe `__return_false` por defecto, es decir, no se puede escribir: https://developer.wordpress.org/reference/functions/register_meta/
- Consecuencia: `_elementor_data` no es accesible por REST estándar, salvo que un plugin lo registre.

**Contraseñas de aplicación**

Fuente principal: https://make.wordpress.org/core/2020/11/05/application-passwords-integration-guide/

- Existen desde WP 5.6 y exigen HTTPS.
- Se pueden desactivar con los filtros `wp_is_application_passwords_available` y `wp_is_application_passwords_available_for_user`.
- No sirven para entrar por `wp-login.php`.
- **No tienen alcance limitado**: la petición actúa como el usuario completo. El alcance por contraseña estaba «previsto» y sigue sin existir **[NV]** en cuanto al estado actual.
- La guía recomienda guardar la credencial cifrada.
- Hay un flujo de autorización sin copiar y pegar: `wp-admin/authorize-application.php` con `app_name`, `app_id` y `success_url`.

**Qué las bloquea**

- Servidores con PHP en CGI/FastCGI que no pasan la cabecera `Authorization`. WordPress añade una regla para Apache, pero un proxy Nginx delante (Plesk) puede quitarla igualmente: https://github.com/georgestephanis/application-passwords/wiki/Basic-Authorization-Header----Missing y https://core.trac.wordpress.org/changeset/49109/trunk/src/wp-includes/load.php
- Wordfence tiene la opción «Disable WordPress application passwords»; su existencia consta en https://wordpress.org/support/?p=14032359. Que venga activada por defecto es **[NV]**.
- Plugins dedicados como https://wordpress.org/plugins/disable-application-passwords/
- Solid Security y otros que restringen la REST API: **[NV]**.

**Roles mínimos** (página oficial: https://wordpress.org/documentation/article/roles-and-capabilities/; la descargué pero no releí la tabla, así que el detalle es **[NV]**)

| Rol | Qué permite | Qué no permite |
|---|---|---|
| Colaborador (el actual) | Crear borradores propios | Publicar, subir medios, editar páginas publicadas o ajenas |
| Autor | Además, subir medios y publicar lo suyo | Editar páginas |
| Editor | Editar y publicar cualquier página o entrada, subir medios, `unfiltered_html` en instalación simple | Menús, ajustes, plugins |
| Administrador | Menús (`edit_theme_options`), ajustes (`manage_options`), plugins | — |

- El editor es el mínimo para cambiar textos de páginas existentes.
- En multisitio, `unfiltered_html` es solo del superadministrador.

**Riesgos**

- La credencial alcanza toda la REST API que el usuario pueda tocar, borrado incluido. Lo señala, como fuente secundaria, https://instawp.com/elementor-mcp/
- El contenido que envía un usuario sin `unfiltered_html` pasa por un filtro que puede quitar HTML de los maquetadores **[NV]**.

## 2. Maquetadores

### Elementor

**Cómo guarda**

- Guarda la página como JSON en un campo meta privado: https://developers.elementor.com/docs/data-structure/
- Estructura: `title`, `type`, `version` («0.4»), `page_settings` y `content` (árbol de elementos con `id`, `elType`, `isInner`, `settings`, `elements`): http://developers.elementor.com/docs/data-structure/general-structure
- La clave es `_elementor_data`, confirmado en el código oficial: https://github.com/elementor/elementor/blob/main/core/base/document.php
- Claves compañeras: `_elementor_edit_mode` debe valer `builder`; si falta, la página sale en blanco con HTTP 200 (fuente secundaria: https://instawp.com/elementor-mcp/). También `_elementor_version`.

**Guardado correcto** (verificado en `document.php`): `Plugin::$instance->documents->get($id)->save(['elements' => …, 'settings' => …])`. Hace esto:

- Comprueba `is_editable_by_current_user()`; si falla devuelve `false`.
- Lanza `elementor/document/before_save` y `after_save`.
- Escribe con `wp_slash( wp_json_encode(...) )` y `update_metadata`.
- Regenera el texto plano en `post_content` (`save_plain_text`).
- **Borra el CSS de la página** (`Post_CSS::create($id)->delete()`).
- Borra la caché de elementos (`_elementor_element_cache`) y guarda la versión.
- Ganchos documentados: https://developers.elementor.com/docs/hooks/save-editor-data y https://developers.elementor.com/docs/hooks/php/

**Riesgos de escribir el meta directamente** (por REST o `update_post_meta`)

- No se borra el CSS ni la caché de elementos, así que la página sigue mostrando lo viejo. El CSS por página está en el meta `_elementor_css` **[NV, fuente secundaria]**.
- Si no se aplica `wp_slash`, WordPress quita las barras y el JSON se corrompe. El propio Elementor lo aplica; un caso real de página que pasó a error 500 tras un ida y vuelta sin tocar nada: https://instawp.com/elementor-mcp/
- En Elementor 4.x los ajustes mal formados o iconos desconocidos se descartan sin error (misma fuente secundaria).
- Un widget que la web no tiene (por ejemplo de Pro) no se pinta.

**CLI oficial**

- `wp elementor flush-css [--regenerate] [--network]`: http://developers.elementor.com/docs/cli/flush-css
- También `replace-urls`, `update db`, `library import`, `kit import/export` y experimentos; en Pro, `wp elementor-pro license-activate` y `theme-builder-clear-conditions`: https://developers.elementor.com/docs/cli/
- **No hay comando para editar el contenido de una página.**

**MCP oficial de Elementor** (sept 2026)

- Edita y crea, pero **solo elementos atómicos (V4)**: «soon also support Widget (V3) layouts». Solo edita webs existentes «if they were built with atomic elements and layouts (V4)»: https://elementor.com/mcp/
- Solo administradores. Crea la contraseña de aplicación automáticamente, todo se guarda como borrador y detecta conflicto si alguien edita a la vez: https://elementor.com/blog/elementor-mcp-launch/
- Para lo demás requiere el plugin Angie, que está en beta.
- Las webs de clientes hechas con widgets clásicos quedan fuera hoy.

**Cómo lo hacen otros** (fuentes secundarias)

- «Clonar y mutar»: copiar una página que funciona, regenerar identificadores y sustituir cadenas sin interpretar los widgets. Resultado binario con recuento de sustituciones. Es más seguro que generar el JSON entero, que deja «páginas medio corruptas»: https://dev.to/royal_plugins/four-architectures-for-letting-claude-edit-elementor-and-why-we-shipped-clone-and-mutate-11gi
- Servidores comunitarios como `wp-elementor-mcp` (REST más contraseña de aplicación) o `msrbuilds/elementor-mcp`, y un plugin con punto de vaciado de CSS: https://github.com/NorseGaud/mcp-api-for-elementor

### Divi

- **Divi 4**: shortcodes (`[et_pb_section]…`) en el contenido: https://www.elegantthemes.com/blog/divi-resources/shortcodes-are-gone-in-divi-5. Que sea en `post_content` es **[NV en fuente oficial]**, aunque es lo habitual. Se puede leer y escribir con la REST estándar (`content`, contexto de edición) con rol editor. Los textos van dentro de atributos y cuerpo del shortcode; conviene el analizador de shortcodes de WordPress dentro del plugin, no expresiones regulares.
- **Divi 5** (estable desde el 26 feb 2026): https://www.elegantthemes.com/blog/general-news/divi-5-official-release-date
  - Formato de bloques que «imita los bloques nativos de WordPress». Las webs antiguas siguen en modo de compatibilidad hasta que se migran con el migrador: https://www.elegantthemes.com/blog/divi-resources/shortcodes-are-gone-in-divi-5
  - Detalle del formato (`<!-- wp:divi/section {json} -->`, claves `module`, `content`, `builderVersion`): solo en documentación **no oficial** **[NV]**: https://16wells.github.io/divi-docs/internals/block-format
  - Esa misma fuente avisa: por REST conviene **modificar atributos existentes, no crear bloques**, porque los creados no aparecen en el constructor visual **[NV]**: https://16wells.github.io/divi-docs/playbooks/rest-api-content
- Habrá webs en los dos formatos; el conector debe detectar cuál.
- **CSS estático de Divi**: se vacía en Divi → Opciones del tema → Constructor → Avanzado. Por código, `ET_Core_PageResource::remove_static_resources('all','all')` es interno y no documentado **[NV]**: https://pressable.com/blog/clearing-css-cache-in-divi/
- Si se vacía el CSS pero no la caché de página, el HTML en caché apunta a un archivo que ya no existe: https://www.elegantthemes.com/blog/divi-resources/new-cache-improvements-for-divi-5
- Herramientas existentes (terceros, sin auditar): DiviOps Agent (https://wordpress.org/plugins/diviops-agent/) y Respira (https://www.respira.press/divi-mcp).

### Gutenberg

- Bloques en `post_content` como HTML delimitado por comentarios, con atributos JSON en el comentario. El HTML es la única fuente de verdad: https://developer.wordpress.org/block-editor/explanations/architecture/data-flow/
- Editable con la REST estándar.
- Riesgo: si se cambia el HTML interior de un bloque estático y deja de coincidir con lo que generaría su función de guardado, el editor lo marca como bloque no válido (`isValid`). Cambiar solo el texto entre etiquetas es seguro; cambiar clases o estructura, no. El detalle de la validación es **[NV]**.
- En el servidor, `parse_blocks()` y `serialize_blocks()` permiten editar con garantías **[NV, conocimiento general]**.

## 3. WP-CLI y MCP Adapter / Abilities API

**WP-CLI por SSH**

- Muchos alojamientos lo traen preinstalado; la lista oficial incluye SiteGround, Hostinger, Kinsta, WP Engine, GoDaddy, IONOS, Bluehost, Cloudways y dinahosting: https://make.wordpress.org/cli/handbook/references/hosting-companies/
- Kinsta: WP-CLI v2 y SSH en todos los planes: https://kinsta.com/docs/wordpress-hosting/site-management/wordpress-wp-cli/
- En compartidos el SSH depende del plan **[NV]**.
- Inconveniente: una clave SSH por web y acceso total al sistema de archivos y a la base de datos, mucho más de lo necesario. Además vuestro arnés prohíbe `ssh` directo. Sirve como herramienta de rescate (`wp elementor flush-css`), no como canal del agente.

**Abilities API** (en el núcleo desde WP 6.9)

- Registro central de capacidades con esquema de entrada y salida y `permission_callback` obligatorio: https://make.wordpress.org/ai/handbook/mcp/abilities-api/
- El núcleo trae solo tres de lectura: `core/get-site-info`, `core/get-user-info`, `core/get-environment-info`: https://developer.wordpress.org/news/2026/02/from-abilities-to-ai-agents-introducing-the-wordpress-mcp-adapter/
- WP 7.0 añadió la parte de cliente en JavaScript: https://make.wordpress.org/core/2026/03/24/client-side-abilities-api-in-wordpress-7-0/
- **No hay capacidades de escritura de contenido en el núcleo.** `core/read-content` y compañía se aplazaron a 7.2; `core/manage-content` es «7.2 y más allá» y su diseño está en discusión: https://make.wordpress.org/core/2026/07/02/merge-proposal-expanding-wordpress-core-abilities/

**MCP Adapter** (oficial)

- Versión 0.7.2 (19 nov 2026), más de 90.000 instalaciones, requiere WP 6.9 y PHP 7.4: https://wordpress.org/plugins/mcp-adapter/
- Código: https://github.com/WordPress/mcp-adapter
- Punto de entrada `/wp-json/mcp/mcp-adapter-default-server`, con tres herramientas meta: descubrir, describir y ejecutar capacidades.
- Las capacidades son privadas salvo `meta.mcp.public = true`.
- Transporte HTTP con contraseña de aplicación (o el proxy `@automattic/mcp-wordpress-remote`) y STDIO con `wp mcp-adapter serve`.
- Se pueden crear servidores propios con lista cerrada de capacidades (`mcp_adapter_init`): https://developer.wordpress.org/news/2026/02/from-abilities-to-ai-agents-introducing-the-wordpress-mcp-adapter/
- **Madurez**: sigue en 0.x, con cambios incompatibles en 0.6.0 y 0.7.0 en los últimos meses (historial en la ficha del plugin). Es utilizable, pero su interfaz se mueve.

## 4. Conectores existentes

| Herramienta | Qué hace | Riesgo |
|---|---|---|
| MainWP | Panel propio más plugin hijo; cada petición va firmada con RSA de 2048 bits y SHA-256 (https://docs.mainwp.com/advanced/miscellaneous/mainwp-connection-security). Pensado para actualizaciones y copias, no para editar contenido de maquetadores | Plugin de acceso total en cada web. Su MCP o REST: **[NV]** |
| ManageWP Worker | Igual, en servicio alojado | Fallos graves: salto de autenticación hasta 4.9.2 por claves globales (https://www.wordfence.com/threat-intel/vulnerabilities/wordpress-plugins/worker/manage-wp-worker-492-authentication-bypass), XSS sin autenticar hasta 4.9.31 (https://www.wordfence.com/threat-intel/vulnerabilities/wordpress-plugins/worker/managewp-worker-4931-unauthenticated-stored-cross-site-scripting). Otro salto antes de 4.9.37: **[NV]** |
| AI Engine (MCP) | Más de 140 herramientas (entradas, medios, menús, SEO); la versión Pro añade plugins, temas, base de datos y Elementor (https://wordpress.org/plugins/ai-engine/) | Varias escaladas de privilegios en su MCP: CVE-2025-5071 (https://www.wordfence.com/blog/2025/06/100000-wordpress-sites-affected-by-privilege-escalation-via-mcp-in-ai-engine-wordpress-plugin/), CVE-2025-11749 sin autenticar (https://www.wordfence.com/blog/2025/11/100000-wordpress-sites-affected-by-privilege-escalation-vulnerability-in-ai-engine-wordpress-plugin/), CVE-2026-8719 (https://nvd.nist.gov/vuln/detail/CVE-2026-8719) |
| MCP de Elementor + Angie | Ver sección 2 | Solo V4; exige administrador; Angie en beta |
| Novamira, GripMCP, Royal MCP, Respira, DiviOps | MCP de terceros para maquetadores | Algunos ejecutan PHP como administrador (Novamira, según https://instawp.com/elementor-mcp/). Sin auditar **[NV]** |

Lección común: cuanta más superficie tiene el conector, más fallos de autorización acumula. Una lista corta de operaciones propias es más defendible que 140 herramientas ajenas.

## 5. Diseño de un plugin conector propio mínimo

**Autenticación**

- Opción sencilla: contraseña de aplicación de un usuario dedicado con rol a medida (editar páginas y entradas, subir medios, nada más). Usa lo que ya tenéis y funciona con el MCP Adapter.
- Opción reforzada: firma HMAC-SHA256 por web sobre método, ruta, hash del cuerpo y marca de tiempo, con ventana de unos 5 minutos y un valor de un solo uso contra repeticiones. Evita el problema de la cabecera `Authorization` eliminada y no da acceso al resto de la REST API. El modelo de MainWP, que firma cada petición, es el precedente.
- En ambos casos, `permission_callback` real en cada ruta, que es lo que recomienda la guía oficial: https://developer.wordpress.org/news/2026/02/from-abilities-to-ai-agents-introducing-the-wordpress-mcp-adapter/
- Los nonces de WordPress (`X-WP-Nonce`) son para sesiones de navegador con cookie, no para servidor a servidor: https://developer.wordpress.org/rest-api/using-the-rest-api/authentication/

**Lista blanca de operaciones** (sin ejecución de PHP ni SQL)

1. `GET /sitio`: versión de WP, maquetador y versión, plugins de caché detectados.
2. `GET /pagina/<id>/esquema`: lista plana de nodos editables, `{id, tipo, campo, texto, hash}`. Solo campos de texto, enlace e imagen; sin estilos.
   - Elementor: recorre `_elementor_data` (`settings.title`, `editor`, `text`, `link.url`, `image.id`…).
   - Divi 4: analizador de shortcodes.
   - Divi 5 y Gutenberg: `parse_blocks()`.
3. `POST /pagina/<id>/parche`: lista de `{id, campo, hash_anterior, valor_nuevo}`.
   - Rechaza el cambio si el hash no coincide (alguien editó entretanto) o si el campo no está en la lista permitida.
   - Admite modo de simulación.
   - En Elementor guarda **siempre con `Document::save()`** tras fijar el usuario, nunca con `update_post_meta`.
4. `POST /pagina/duplicar`: clonar y mutar como borrador, para páginas nuevas a partir de una que funciona.
5. `POST /pagina/<id>/restaurar/<copia>` y `GET /pagina/<id>/copias`.
6. `POST /cache/purgar` para una URL o entrada.
7. Artículos y medios: siguen por la REST estándar.

**Copia y vuelta atrás**

- Antes de cada parche, guardar copia de `_elementor_data`, `_elementor_page_settings` y `post_content` con fecha y autor, conservando las N últimas.
- Las revisiones de WordPress no incluyen campos meta salvo que se registren con `revisions_enabled`; desde WP 6.4, al restaurar una revisión se restaura también ese meta: https://make.wordpress.org/core/2023/10/24/framework-for-storing-revisions-of-post-meta-in-6-4/
- Elementor guarda sus propias revisiones del meta **[NV]**; no dependería de ello.
- Para Divi y Gutenberg basta la revisión estándar de `post_content` más la copia propia.

**Limpieza de caché, en orden**

1. Maquetador:
   - Elementor: lo hace `Document::save()`; alternativa global `wp elementor flush-css --regenerate`.
   - Divi: vaciar el CSS estático de esa página (método interno, **[NV]**).
2. Caché de página, comprobando que la función existe:
   - WP Rocket: `rocket_clean_post($id)`: https://docs.wp-rocket.me/article/93-rocketcleanpost
   - LiteSpeed: `do_action('litespeed_purge_post', $id)` **[NV]**
   - W3 Total Cache: `w3tc_flush_post` **[NV]**
   - SiteGround: **[NV]**
3. Cloudflare: purga por URL desde vuestra herramienta, no desde el plugin: https://developers.cloudflare.com/cache/how-to/purge-cache/purge-by-single-file/. Los límites y el permiso exacto del token son **[NV]**.

**Otros puntos**

- Registro de cada operación (quién, qué, antes y después) en una tabla propia.
- Actualizaciones del plugin desde vuestro servidor.
- Publicar las mismas operaciones con `wp_register_ability` para poder exponerlas por el MCP Adapter más adelante.
- Publicar en la web de un cliente es una de vuestras líneas rojas: el conector debería trabajar por defecto en borrador o con aprobación humana del parche; la simulación más la captura antes/después encaja con eso.

## 6. Verificación visual barata

- Playwright sin ventana en vuestro servidor: captura antes y después y comparación con `pixelmatch` (umbral 0,2 por defecto, `maxDiffPixels`), sin IA y sin tokens. Conviene misma máquina y mismo navegador para ambas capturas, y ocultar elementos cambiantes con una hoja de estilo: https://playwright.dev/docs/test-snapshots
- Flujo propuesto:
  1. Captura previa.
  2. Parche.
  3. Purga.
  4. Captura posterior, con parámetro anticaché.
  5. Porcentaje de píxeles cambiados y zona afectada.
  6. Solo si el cambio se sale de la zona esperada o supera un umbral, se envía una captura recortada a un modelo con visión o a una persona.
- Comprobación sin imagen: descargar el HTML y verificar que el texto nuevo aparece, el viejo no, y que la hoja de estilo responde 200. Atención al falso positivo de mirar solo `?ver=`; hay que mirar el contenido del CSS: https://instawp.com/elementor-mcp/
- Servicios externos de capturas: no investigados **[NV]**. Con Playwright propio no hacen falta, salvo que Chromium en el contenedor suponga un problema; añadirlo toca el Dockerfile y dependencias, que es otra línea roja a preguntar.

## 7. Comparativa y recomendación

Supuestos de las estimaciones (mías, no medidas): `_elementor_data` de una página normal pesa entre 50 y 500 KB, es decir, entre 15.000 y 150.000 tokens. Un esquema simplificado ocupa entre 1.000 y 3.000. En navegador, cada paso con captura o árbol de la página cuesta entre 2.000 y 20.000 tokens, y un cambio requiere de 10 a 30 pasos.

| Opción | Tokens por cambio de texto (estimado) | Cobertura | Riesgo | Esfuerzo |
|---|---|---|---|---|
| (a) REST pura | 2.000–10.000 en Gutenberg y Divi 4; no aplicable a Elementor salvo exponer el meta, y entonces 30.000–300.000 por leer y reescribir el JSON entero | Artículos, medios, Gutenberg, Divi con cuidado. Elementor no | Alto en Elementor (corrupción, CSS viejo); medio en Divi. Exige rol editor con credencial de alcance total | Bajo, ya existe |
| **(b) Plugin propio + REST** | **1.500–5.000** (esquema más parche) | Elementor V3 y V4, Divi 4 y 5, Gutenberg | Bajo-medio: lista blanca, copia previa, guardado con la API de Elementor. El riesgo es mantener el plugin en N webs y seguir los cambios de Elementor y Divi | Medio-alto: 1–2 semanas la primera versión con Elementor, más Divi **[estimación]** |
| (c) MCP Adapter oficial | Parecido a (b) si las capacidades son propias, más 1.000–3.000 de descubrimiento por sesión | Lo que se registre; el núcleo no trae escritura de contenido | Medio: versión 0.x con cambios incompatibles recientes; exige WP 6.9 en todas las webs | Igual que (b) más la capa MCP; no ahorra escribir las operaciones |
| (c') MCP de Elementor | Desconocido **[NV]** | Solo Elementor V4 atómico; nada de Divi | Exige administrador; Angie en beta | Bajo donde aplique |
| (d) Navegador | 50.000–300.000 o más | Todo lo que haga una persona | Alto: frágil, lento, clics erróneos, sesión de administrador | Bajo de construir, caro de operar |

**Plan por fases**

1. **Ya**: REST estándar con un usuario de rol a medida para artículos, medios y páginas Gutenberg en borrador. Subir de colaborador a un rol tipo editor recortado solo en las webs donde haga falta.
2. **Conector v1**: esquema, parche, copia y purga para Elementor, que es la mayoría y donde la REST no sirve. Probar en una web de pruebas vuestra.
3. **Conector v2**: Divi 4 y 5 y «duplicar página».
4. **Más adelante**: registrar las operaciones como capacidades y evaluar el MCP Adapter cuando llegue a 1.0 o cuando el núcleo traiga `manage-content`. Reevaluar el MCP de Elementor cuando admita V3.
5. Verificación con Playwright y comparación por píxeles desde el principio; el navegador nunca como canal de edición.

## Lista de «no verificado»

1. Tabla exacta de capacidades por rol y comportamiento de `unfiltered_html` y del filtro de HTML en REST (página oficial descargada pero no releída).
2. Capacidades exigidas por `/wp/v2/settings` (`manage_options`) y por menús (`edit_theme_options`); existencia de `/wp/v2/menus` y `/wp/v2/menu-locations` (no aparecen en el índice consultado).
3. Que Wordfence desactive las contraseñas de aplicación por defecto; comportamiento de Solid Security y de alojamientos concretos.
4. Que las contraseñas de aplicación sigan sin alcance limitado en WP 7.x (la guía de 2020 lo daba como «previsto»).
5. Nombre y comportamiento del meta `_elementor_css` y de las revisiones propias de Elementor; que `is_protected_meta` se base en el guion bajo inicial.
6. Formato exacto de bloques de Divi 5 y la regla «modificar, no crear»: solo en documentación no oficial (16wells).
7. Método interno de Divi para vaciar el CSS estático por página.
8. Funciones de purga de LiteSpeed, W3 Total Cache y SiteGround; límites y permisos del token de Cloudflare.
9. Reglas de validación de bloques de Gutenberg al editar el HTML por fuera.
10. Disponibilidad real de SSH y WP-CLI por plan en cada alojamiento compartido; restricciones de WP Engine.
11. Detalles e identificadores de algunas vulnerabilidades de ManageWP Worker (las fuentes discrepan) y la de versiones anteriores a 4.9.37.
12. MCP o REST de MainWP; calidad y seguridad de los MCP de terceros (Novamira, GripMCP, Royal MCP, Respira, DiviOps).
13. Todas las cifras de tokens y de esfuerzo: estimaciones propias.
14. Servicios externos de capturas: no investigados.
15. Coste en tokens y requisitos de versión del MCP oficial de Elementor; fecha exacta de lanzamiento (23–29 sept 2026 según la fuente).

No se ha creado ni modificado ningún archivo del repositorio.
