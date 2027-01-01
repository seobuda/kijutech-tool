# Kijutech Connector · protocolo 2

**Fecha:** 30 dic 2026. **Diseño general:** [DISENO-EJECUCIONES.md](DISENO-EJECUCIONES.md).
El protocolo 1 (`pagina/<id>/parche`…) se conserva para las herramientas antiguas. Todo lo nuevo usa el 2.

## Principios
1. **El plugin manda sobre la web.** Brain pide operaciones con nombre; nunca envía el documento entero, PHP ni SQL.
2. **Solo cambia lo pedido.** El texto se edita por sustitución exacta en el original. Tras guardar, el plugin relee y
   compara con lo esperado; si algo más cambió, repone lo anterior y devuelve `kiju_guardado_distinto`.
3. **El valor nuevo se sanea; el resto no se toca.** `kses` se aparta solo durante ese guardado, nunca como permiso del usuario.
4. **Cada cambio tiene identificador y se deshace por separado**, con el «antes» que guarda el propio plugin.
5. **Repetir es seguro.** Una petición con la misma `clave` devuelve el resultado ya guardado sin volver a escribir.
6. **Lo que una web no sabe hacer, se declara.** Brain solo ofrece recetas cuyas capacidades estén en `/sitio`.

Firma, ventana de 5 minutos y nonce: iguales que en el protocolo 1 (`lib/web/hmac.ts`). La firma cubre el cuerpo, no la
cadena de consulta: **todas las rutas nuevas son POST con cuerpo JSON**, salvo `GET /sitio`.

## Objeto
`{"tipo":"entrada","id":123,"subtipo":"post","idioma":"es"}`. `tipo`: `entrada` (cualquier tipo de contenido público: post, page,
product…), `termino`, `medio`, `redireccion`. Reservados: `menu`, `plantilla`. Brain lo guarda como referencia opaca junto a la URL.

## Rutas (`kijutech/v2`)
| Ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /sitio` | — | `{protocolo:2, version, wp, php, nombre, url, hora, capacidades:[…], solo_lectura, entorno:{tema, editores[], seo, seo_varios[], redirecciones, idiomas, woocommerce, acf, cache[], multisitio}}` |
| `/resolver` | `{urls:[…≤200]}` | `{resultados:[{url, objeto\|null, estado, titulo, editor, editable, motivo}]}` |
| `/contenidos` | `{pagina, por_pagina≤100, subtipo?}` | `{total, contenidos:[{objeto,url,titulo,estado,editor,modificado}]}` |
| `/leer` | `{objeto}` | ver abajo |
| `/operar` | `{clave, simular, objeto?, ops:[…≤50]}` | `{ok, simulado, repetido, cambios:[{id, op, ref, antes, despues}], errores[], url, purgado[]}` |
| `/deshacer` | `{clave, cambio}` | `{ok, estado:"deshecho"\|"ya_deshecho"\|"divergido"}` |
| `/comprobar` | `{cambios:[id…≤200]}` | `{resultados:[{id, estado:"vigente"\|"divergido"\|"deshecho"\|"no_existe"}]}` |
| `/registro` | `{desde_id, limite≤200}` | `{filas:[{id, fecha, operacion, objeto, estado}]}` |
| `/rotar` | `{secreto_nuevo}` (64 hex) | `{ok, repetido}`. Solo https. El secreto anterior vale 10 min, pero no para volver a rotar. Brain aún no la usa |

`/leer` → `{objeto, url, titulo, slug, estado, editor, modificado, huella, segmentos:[…], imagenes:[{ref, src, alt, medio_id, hash}],
enlaces:[{ref, url, texto, rel, hash}], meta:{titulo, descripcion, canonical, noindex, fuente, hash}, extracto, h1}`.

**Segmento**: el trozo de texto más pequeño que se edita (párrafo, elemento de lista, encabezado, celda, cita; en el editor
clásico, cada bloque separado por línea en blanco). `{ref, tipo:"p|li|h1…h6|td|cita|texto", html, texto, hash, enlazable, editable}`.
- `ref` identifica el lugar y es estable mientras no cambie el documento: `c:<n>` (contenido) o `el:<id>:<campo>:<n>` (Elementor).
- `hash`: 16 primeros caracteres del sha256 del `html` original.
- `enlazable` es falso en encabezados, botones, dentro de un enlace, código, formularios y shortcodes ajenos.
- Elementor incluye textos de repetidores (acordeón, pestañas, listas): `el:<id>:tabs.0.tab_content:<n>`.

## Operaciones de `/operar` (una petición = un objeto = todo o nada)
| op | Campos | Notas |
|---|---|---|
| `texto.enlace` | `ref, hash, ancla, n, url, nueva_pestana?` | Envuelve la aparición `n` de `ancla` (texto literal del segmento, en un solo tramo sin etiquetas) en `<a>` |
| `texto.sustituir` | `ref, hash, html` | `html` en línea saneado (a, strong, em, b, i, br, span sin atributos) |
| `texto.insertar` | `ref, hash, posicion:"despues"\|"antes", bloques:[{tipo:"p\|h2\|h3\|ul\|ol", html\|items}]` | El plugin da a cada bloque la forma del editor |
| `texto.borrar` | `ref, hash` | |
| `texto.nivel` | `ref, hash, nivel:1…6` | Cambia el nivel de un encabezado |
| `enlace.editar` | `ref, hash, url?, rel?, quitar?` | `ref` de `enlaces[]`; conserva los demás atributos |
| `imagen.alt` | `ref, hash, alt, biblioteca?` | En la página y, si se pide, en la biblioteca |
| `meta` | `hash, titulo?, descripcion?, canonical?, noindex?` | En el plugin SEO activo; sin ninguno, lo pinta el conector |
| `datos_estructurados` | `jsonld` (objeto) `\| null` | Bloque propio del conector, aparte del de otros plugins |
| `redireccion.crear` | `desde, hasta, codigo:301\|302\|410` | Sin `objeto`. En Redirection o Rank Math; si no, tabla propia. Rechaza bucles, cadenas y el propio destino |
| `contenido.crear` | `subtipo, titulo, slug?, bloques[]\|desde_objeto, extracto?, padre?, categorias?[]` | Siempre en borrador. Devuelve `objeto` |
| `contenido.estado` | `hash_estado, estado:"publish"\|"draft"` | `hash_estado` = `estado` leído. Nunca borra |
| `contenido.campos` | `hash, titulo?, slug?, extracto?` | |
| `contenido.mudar` | `hash` (`campos_hash`), `slug` | Desde 2.4. Cambia la dirección y pone la redirección, las dos o ninguna. Solo si las redirecciones están encendidas. No en portada, páginas fijas, con páginas dentro ni con otros idiomas. Al deshacer no deja ninguna redirección |

Detalles que fijan las dos partes:
- `texto.enlace`: `ancla` es texto **ya decodificado** («Más & más», no `&amp;`), distingue mayúsculas y tildes. `n` empieza en **1** y cuenta
  apariciones literales, sin solaparse, en los tramos de texto **que no están dentro de un `<a>`**, en orden de lectura del segmento.
- Los `cambios[]` de `/operar` llevan un `id` por operación. `/deshacer` recibe ese `id`. Si la petición tuvo varias, se deshacen en orden inverso.
- Una petición que falla no gasta su `clave`: se puede repetir. Una que salió bien, repetida, devuelve lo mismo con `repetido:true`.
- `contenido.estado` a `draft` no redirige: la redirección es otra petición, y Brain la pide antes.

Los `hash` protegen de pisar cambios ajenos: si no coinciden, `kiju_cambiada` (409) y no se escribe nada.

## Capacidades declaradas
Una por operación, y por editor cuando depende de él: `texto.enlace@clasico`, `texto.enlace@gutenberg`, `texto.enlace@divi4`,
`texto.enlace@elementor`… Las demás, sin sufijo. Un administrador puede apagar grupos en Ajustes → Kijutech; lo apagado no se declara.

## Seguridad
- Usuario propio creado al activar: sin contraseña usable, sin acceso al panel ni contraseñas de aplicación.
- Permisos por operación dentro de la petición, comprobados por el plugin. El usuario no los tiene fuera de ella.
- URLs nuevas solo `https`, relativas a la propia web, `mailto` o `tel`. Nunca `javascript:` ni `data:`.
- Conexión con un único código (`kiju2_…`) que se pega una vez. Se puede rotar desde Brain sin tocar la web.
- Copias, cambios y registro en tablas propias con purga: 180 días o 5.000 filas.

## Códigos de error
`kiju_no_objeto` 404 · `kiju_no_editable` 409 · `kiju_cambiada` 409 · `kiju_ocupada` 409 · `kiju_solo_lectura` 423 ·
`kiju_sin_capacidad` 501 · `kiju_valor` 422 · `kiju_no_encontrado` 422 (el ancla no está) · `kiju_bucle` 422 ·
`kiju_guardado_distinto` 500 (ya repuesto) · `kiju_a_medias` 500 (no se pudo reponer: hay que mirarlo a mano).
