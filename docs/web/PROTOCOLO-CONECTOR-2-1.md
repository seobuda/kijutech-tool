# Kijutech Connector · protocolo 2, ampliación 2.1

**Fecha:** 31 dic 2026. Amplía [PROTOCOLO-CONECTOR-2.md](PROTOCOLO-CONECTOR-2.md), que sigue valiendo entero: mismos principios
(solo cambia lo pedido, `hash`, clave que no repite, simular, `cambios[]` con identificador, deshacer, comprobar), misma firma,
mismos códigos de error y capacidades declaradas. Nada de lo existente cambia de forma. Plugin 2.1.0.

Una operación solo se declara en `/sitio` si esa web la admite de verdad. `simular:true` nunca escribe.

## A. Estructura, plantillas y diseño

### Objetos nuevos
- `{"tipo":"menu","id":<term_id>}`: menú clásico. `{"tipo":"entrada","subtipo":"wp_navigation"}`: menú de bloques.
- `{"tipo":"plantilla","id":<post_id>|"<clave>","subtipo":"elementor_library|et_header_layout|et_body_layout|et_footer_layout|wp_template_part|widget"}`.
  Una plantilla de un maquetador se lee y se cambia igual que una entrada (`segmentos`, `enlaces`, `imagenes`, `texto.*`, `enlace.editar`).
  `widget`: cada widget de texto, HTML personalizado o bloque, con `id` = su identificador (`block-3`).

### Rutas
| Ruta | Cuerpo | Respuesta |
|---|---|---|
| `/estructura` | `{}` | `{menus:[{objeto, nombre, ubicaciones[], hash, elementos:[{id, texto, url, padre, orden, objeto\|null}]}], plantillas:[{objeto, nombre, zona:"cabecera"\|"cuerpo"\|"pie"\|"lateral"\|"otra", editable, motivo}], portada:{tipo:"pagina"\|"entradas", objeto\|null}, migas:{pone:"rank_math"\|"yoast"\|"tema"\|null}}` |

`/leer` admite los objetos nuevos. Al guardar una plantilla se vacían las cachés de toda la web.

### Operaciones
| op | Campos | Notas |
|---|---|---|
| `menu.anadir` | `hash, texto, url, padre?, despues_de?` | `objeto` = el menú. Si la URL es una página de la web, se enlaza como página, no como enlace suelto |
| `menu.editar` | `hash, elemento, texto?, url?` | |
| `menu.quitar` | `hash, elemento` | Sus hijos suben un nivel. Deshacer lo repone en su sitio |
| `menu.mover` | `hash, elemento, padre?, despues_de?` | |
| `seccion.insertar` | `ref, hash, posicion, seccion` | Sección con diseño, en el formato nativo del editor (bloques, Elementor, Divi). `ref` de un segmento |
| `seccion.borrar` | `ref, hash` | Quita la sección que contiene ese segmento **solo si la puso Brain** |
| `estilo` | `hash, css\|null` | CSS propio de ese objeto, o de toda la web si no hay `objeto`. Saneado: sin `@import`, `url()` externas, `expression`, `</style`. ≤ 8.000 caracteres |
| `enlace.editar` | añade `aria?`, `texto?` | `aria`: nombre accesible para botones o iconos sin texto |
| `migas.poner` | `hash, activo` | Migas de pan arriba del contenido con sus datos estructurados, solo si nadie las pone ya |
| `boton_fijo` | `hash, activo, texto, url, ambito:"movil"\|"todo"` | Botón de contacto fijo. `url`: `tel:`, `mailto:`, `https://wa.me/…` o de la propia web |

`seccion` = `{tipo, titulo?, texto?, elementos?[], boton?, fondo?:"claro"\|"marca"\|"ninguno", columnas?:1…4}` con
`tipo`: `llamada` (título, texto y botón), `tarjetas` (elementos `{titulo, texto, enlace?}`), `preguntas` (elementos `{titulo, texto}`),
`resenas` (elementos `{texto, autor, origen?}`), `pasos` (elementos `{titulo, texto}`), `datos` (elementos `{titulo, texto}`), `texto_imagen`
(`imagen:{medio_id, alt}`). `boton` = `{texto, url}`. Usa los colores y la letra de la web; no trae los suyos.
`texto.insertar` admite además los bloques `{tipo:"boton", texto, url}`, `{tipo:"h4"}` e `{tipo:"imagen", medio_id, alt}`.
`contenido.crear` admite además `secciones:[…]` y `editor?` para crear la página con el maquetador que usa la web.

### Aclaraciones de la parte A (31 dic, tras construirla)
- **Hash**: `menu.*` usa el `hash` del menú (`/estructura` o `/leer`); `estilo`, `migas.poner` y `boton_fijo`, el de `/ajustes` o `extras`.
- **Menú clásico**: una petición admite varias `menu.editar` de elementos distintos, pero solo una operación que cambie el orden.
  **Menú de bloques**: los `id` (`n0`, `n1`…) son posiciones y solo valen con el `hash` con el que se leyeron.
- **Parte del tema** (`wp_template_part`): `id` = `tema//nombre`. Al cambiarla nace una copia en la web, como hace WordPress; al deshacer se quita.
- **Dónde cae una sección**: junto a la sección principal que contiene el `ref`, nunca en medio de una fila. En Divi, siempre junto a la sección
  entera. Con Divi 5 no hay secciones.
- **`enlace.editar`**: `aria` no existe en los módulos de Divi (`kiju_sin_capacidad`). En botones de Elementor, `url`, `texto` y `aria` van en
  operaciones separadas. Un texto partido entre etiquetas no se cambia (`kiju_no_editable`).
- **`estilo`** no se admite en plantillas ni menús. Si lleva algo prohibido se rechaza entero (`kiju_valor`), no se recorta; tampoco admite `<`.
- **`boton_fijo`** con `activo:false` borra el texto y la dirección guardados.
- `/estructura` añade `editor` a cada plantilla y el motivo `apagado` si el grupo «Menús y plantillas» está apagado.

## B. Imágenes, velocidad, idiomas, medición y mantenimiento

### Rutas
| Ruta | Cuerpo | Respuesta |
|---|---|---|
| `/medios` | `{pagina, por_pagina≤100, minimo_kb?}` | `{total, medios:[{objeto, url, mime, ancho, alto, kb, alt, hash, usado_en[]}]}` |
| `/salud` | `{}` | `{wp:{version, disponible\|null}, php, plugins:[{archivo, nombre, version, disponible\|null, activo, wp_requerido, php_requerido}], temas:[…], copias:{plugin\|null, ultima\|null}, correo:{plugin_smtp\|null}, formularios:[{plugin, id, nombre, campos, destino_oculto, paginas[]}], cookies:{plugin\|null}, cache[], disco_mb\|null, depuracion_visible, usuarios_admin, indexable, tareas_atrasadas}` |

`/salud` nunca devuelve claves, correos completos ni nombres de usuario. `destino_oculto` = `i…@dominio.com`.

### Operaciones
| op | Campos | Notas |
|---|---|---|
| `imagen.optimizar` | `hash, max_ancho≤2560, calidad 60…90` | `objeto` = medio. Recomprime en la misma dirección y formato, con sus tamaños. Guarda el original para deshacer. Si ahorra menos del 10 % no hace nada y responde `kiju_valor`. `max_ancho` desde 320. No toca imágenes animadas ni las que perderían el giro o el perfil de color |
| `imagen.subir` | `nombre, mime, datos(base64 ≤ 6 MB), alt` | Sin `objeto`. Solo jpg, png o webp reales, comprobados por contenido, hasta 25 millones de píxeles y si caben en la memoria del servidor (si no, `kiju_valor`). Deshacer: a la papelera |
| `imagen.carga` | `ref, hash, carga:"diferida"\|"normal", prioridad?:"alta"\|null` | Atributos `loading` y `fetchpriority` de esa imagen al pintarla |
| `precarga` | `hash, url\|null` | Precarga la imagen principal de ese objeto. Solo de la propia web |
| `hreflang` | `hash, idiomas:[{codigo, url}]\|null` | Solo si ningún plugin de idiomas lo pone. Incluye siempre la propia página |
| `termino.campos` | `hash, nombre?, descripcion?` | Texto de una categoría o etiqueta. Añade a `/leer` de término: `descripcion`, `hash_campos` |
| `contenido.terminos` | `hash, taxonomia, terminos[]` | Asigna categorías existentes a una entrada |
| `portada.poner` (2.2) | `hash, medio_id` (número o `null`) | Imagen destacada de una entrada o una página, de la biblioteca: jpg, png, webp o avif que exista. Nunca en un producto. Puede ir con `contenido.estado` en la misma petición. Grupo «Imágenes». `hash` sale de `extras.portada.hash`. Su valor no entra en la huella del contenido |
| `medicion.contactos` | `hash, activo` | Apunta en `dataLayer` los toques en teléfono, correo y WhatsApp y los envíos de formulario: `{event:"kiju_contacto", tipo}`. Sin datos personales. Con Gravity Forms usa la cookie `kiju_contacto=1` (dos minutos, sin identificar a nadie) |
| `producto.campos` | `hash, descripcion?, descripcion_corta?` | Solo textos: nunca precio, impuestos ni existencias |
| `copia.crear` | `motivo` | Copia comprimida de las tablas de contenido y ajustes (sin usuarios, comentarios, pedidos, envíos de formularios, revisiones, sesiones ni claves del conector; hasta 200 MB). De los contenidos solo salen los tipos públicos y los de estructura (menús, plantillas, bloques, campos, formularios); un tipo de un plugin apagado o desconocido se queda fuera. No salen los ajustes que por su nombre guardan contraseñas o claves (correo, pasarelas, licencias). **Límite:** una clave metida entre las opciones de un tema o de un plugin con otro nombre sí sale. Se guarda en una carpeta no accesible desde fuera. Conserva las 5 últimas. Devuelve `{nombre, kb, tablas}` |
| `plugin.actualizar` | `archivo, version_actual` | Uno cada vez, desde wordpress.org o su propio canal oficial ya configurado. Copia la carpeta antes; tras actualizar abre la portada y el panel, y si algo falla repone la anterior y devuelve error. Deshacer repone los archivos de la versión anterior, no lo que el plugin haya cambiado en la base de datos; también mira la web después y, si con la anterior deja de funcionar, deja la que había (`kiju_guardado_distinto`). Si la web ya fallaba antes de deshacer y sigue fallando, la anterior se queda puesta, el cambio cuenta como deshecho y responde `kiju_a_medias`. Si la web no puede abrirse a sí misma o ya da errores, no se toca (`kiju_no_editable`) |

`imagen.optimizar`, `imagen.subir`, `copia.crear` y `plugin.actualizar` van solas en su petición. Si una falla y no se puede reponer del todo, responde
`kiju_a_medias`: la copia de los originales se conserva y se reintenta sola cada hora (o al repetir la clave). En un plugin,
si entretanto alguien lo ha borrado o ha instalado otra versión (o la misma, a mano), no se repone nada: manda lo suyo (y la copia se guarda 30 días). `hash` sale de: `/medios` o
`extras.archivo.hash` (`imagen.optimizar`), `imagenes[]` (`imagen.carga`), `hash_campos` (`termino.campos`),
`extras.terminos[<taxonomia>].hash` (`contenido.terminos`), `extras.producto.hash` (`producto.campos`), `extras.precarga`,
`extras.hreflang` y `/ajustes` los suyos. Lo puesto con `imagen.carga` se lee en `extras.carga`.

Lecturas de estado de web entera (`estilo`, `migas`, `boton_fijo`, `medicion`): `/ajustes` `{}` → `{estilo:{css, hash}, migas:{activo, hash}, boton_fijo:{…, hash}, medicion:{activo, hash}}`.
Desde la 2.2, `/medios` acepta `buscar` (hasta 20 palabras, sin acentos ni plurales; una palabra que sale en pocas fotos cuenta más) y `minimo_ancho`, y devuelve además `parecido`, de 0 a 1, de las 200 que mejor encajan como mucho. Con `para:"portada"` solo cuentan las apaisadas de un formato que `portada.poner` admite. Cada foto lleva `titulo` y `miniatura`.
El bloque `{tipo:"tabla", cabecera?:[…], filas:[[…]]}` (hasta 10 columnas y 100 filas, todas iguales) vale donde valen los demás; la web lo anuncia con la capacidad `bloque.tabla`, que no es una operación.
En `/leer`, `extras.portada` es `{imagen:{id,url,ancho,alto,alt}|null, hash}`.

En `/leer`, los valores propios de una entrada salen en `extras:{estilo:{css,hash}, precarga:{url,hash}, hreflang:{idiomas,hash}}`.

## Qué difería: `detalle` (2.1.1)
Un guardado rechazado puede llevar en la respuesta el campo opcional `detalle` (texto de hasta 300 caracteres), y `/registro` lo repite en
su fila; también sale en Ajustes → Kijutech → Últimas operaciones. Lleva solo nombres de campos, rutas o códigos, separados por comas; nunca contenido ni datos personales:
- Columnas y metadatos: `wp_posts.post_name`, `_elementor_page_settings`, `yoast.titulo`.
- Ruta dentro de Elementor, contando desde 0: `_elementor_data: elements.3.settings.title`. Con `kiju_no_editable`, lo que Elementor cambiaría al guardar.
- `Document::save` (Elementor no ha querido guardar) o `wp_error:<código>`.
- Si ha fallado otro plugin, la clase del error y dónde saltó: `TypeError: plugins/x/y.php:120`.

Al guardar, WordPress reescribe la fila entera de la entrada. Desde la 2.1.1 las columnas que nadie ha pedido cambiar (dirección, título,
comentarios, estado…) se escriben como estaban, en vez de rechazar el guardado porque WordPress las corrija. No vale para publicar o pasar a borrador
(`contenido.estado`): ahí WordPress sí puede corregirlas y el rechazo sale con su `detalle`.

Desde la 2.1.3, una sección nueva en Elementor toma la letra y el color de los títulos y textos que ya están sobre el fondo de la página.
Si la página no tiene, usa los globales de la web, y si uno de los dos no se leería, el del otro. Con unos globales normales no fija
ninguno. El color de marca nunca es un blanco roto ni un negro: pasa al siguiente (principal, acento, secundario).
Desde la 2.1.4, un amarillo sí vale como marca, un título claro sin textos a su lado no vuelve claro el resto, y si no se piden columnas, ninguna fila se
queda con un solo elemento: cuatro van en una fila en Elementor con contenedores y en Divi, y de dos en dos en los demás.

Desde la 2.1.2, un icono propio de Elementor cuenta como igual aunque cambie el orden de sus datos o el número pase de texto a entero:
Elementor lo rehace en cada guardado. Si cambia la dirección del icono, o lo vacía porque el archivo ya no existe, se rechaza.

## Seguridad que se añade
- Los permisos nuevos (`edit_theme_options`, `upload_files`, `update_plugins`) se conceden al usuario del conector solo durante esa operación.
- Grupos que se pueden apagar en Ajustes → Kijutech: «Categorías y productos» (`contenido.terminos`, `termino.campos`, `producto.campos`), «Idiomas» (`hreflang`), «Menús y plantillas», «Secciones y estilos», «Imágenes» (recomprimir, subir y carga; el texto alternativo sigue en su grupo), «Medición», «Copias», «Actualizaciones».
  En una instalación nueva nacen encendidos menos «Actualizaciones»; en una web que ya tenía el plugin, **todos apagados** hasta que un administrador los marque.
- El plugin nunca descarga de una dirección que mande Brain, ni ejecuta código recibido.
- Las copias se guardan con nombre aleatorio, cabecera que impide abrirlas y sin listado de carpeta. Al desinstalar el plugin se borran.
