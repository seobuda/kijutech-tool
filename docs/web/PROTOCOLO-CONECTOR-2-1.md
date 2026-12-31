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
| `imagen.optimizar` | `hash, max_ancho≤2560, calidad 60…90` | `objeto` = medio. Recomprime en la misma dirección y formato, con sus tamaños. Guarda el original para deshacer. No hace nada si ahorra menos del 10 % |
| `imagen.subir` | `nombre, mime, datos(base64 ≤ 6 MB), alt` | Sin `objeto`. Solo jpg, png o webp reales, comprobados por contenido. Deshacer: a la papelera |
| `imagen.carga` | `ref, hash, carga:"diferida"\|"normal", prioridad?:"alta"\|null` | Atributos `loading` y `fetchpriority` de esa imagen al pintarla |
| `precarga` | `hash, url\|null` | Precarga la imagen principal de ese objeto. Solo de la propia web |
| `hreflang` | `hash, idiomas:[{codigo, url}]\|null` | Solo si ningún plugin de idiomas lo pone. Incluye siempre la propia página |
| `termino.campos` | `hash, nombre?, descripcion?` | Texto de una categoría o etiqueta. Añade a `/leer` de término: `descripcion`, `hash_campos` |
| `contenido.terminos` | `hash, taxonomia, terminos[]` | Asigna categorías existentes a una entrada |
| `medicion.contactos` | `hash, activo` | Apunta en `dataLayer` los toques en teléfono, correo y WhatsApp y los envíos de formulario: `{event:"kiju_contacto", tipo}`. Sin datos personales |
| `producto.campos` | `hash, descripcion?, descripcion_corta?` | Solo textos: nunca precio, impuestos ni existencias |
| `copia.crear` | `motivo` | Copia comprimida de las tablas de contenido y ajustes (no usuarios) en una carpeta no accesible desde fuera. Conserva las 5 últimas. Devuelve `{nombre, kb, tablas}` |
| `plugin.actualizar` | `archivo, version_actual` | Uno cada vez, desde wordpress.org o su propio canal oficial ya configurado. Copia la carpeta antes; tras actualizar abre la portada y el panel, y si algo falla repone la anterior y devuelve error. Deshacer repone la versión anterior |

Lecturas de estado de web entera (`estilo`, `migas`, `boton_fijo`, `medicion`): `/ajustes` `{}` → `{estilo:{css, hash}, migas:{activo, hash}, boton_fijo:{…, hash}, medicion:{activo, hash}}`.
En `/leer`, los valores propios de una entrada salen en `extras:{estilo:{css,hash}, precarga:{url,hash}, hreflang:{idiomas,hash}}`.

## Seguridad que se añade
- Los permisos nuevos (`edit_theme_options`, `upload_files`, `update_plugins`) se conceden al usuario del conector solo durante esa operación.
- Grupos que se pueden apagar en Ajustes → Kijutech: «Menús y plantillas», «Secciones y estilos», «Imágenes», «Medición», «Actualizaciones» (nace apagado).
- El plugin nunca descarga de una dirección que mande Brain, ni ejecuta código recibido.
- Las copias se guardan con nombre aleatorio, cabecera que impide abrirlas y sin listado de carpeta.
