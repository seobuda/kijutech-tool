# Leer y auditar el catálogo de una tienda

Propuesta del 1 ene 2027 (Opus 5.6). Encargo BRAIN-MARCA, tandas E y F. Sustituye al apartado «leer el catálogo» de [PLAN-TANDA-F-TIENDA.md](PLAN-TANDA-F-TIENDA.md).

## El dato nuevo
WooCommerce publica su catálogo en abierto, sin clave: `/wp-json/wc/store/v1/products` y `/products/categories`. Es lo que usa el carrito de la propia tienda. Leído el 1 ene 2027 desde fuera:

| | decoranwo.com (ensayo) | jlrled.com (cliente, solo mirar) |
|---|---|---|
| Productos | 12 | 483, en 5 peticiones de 2 a 3 s |
| Trae | nombre, dirección, referencia, código, descripción, precio, fotos con su texto, categorías, atributos, existencias sí o no | igual |

Lo que sale en jlrled.com: 271 productos sin descripción larga, 320 con menos de 40 palabras en total, 65 de 65 categorías sin texto, 3 referencias repetidas, 48 sin referencia, 4 sin precio, 1 sin foto, 7 grupos con la misma descripción (18 productos), 65 nombres en mayúsculas.

**Medidas que se contradicen: 25 avisos, casi todos falsos.** «220V» en el nombre y «AC220-240V» en la ficha no se contradicen. Hay que leer los intervalos. Quedarían unos ocho de verdad (G125 de 2200K que dice 2700K, 32W que dice 24W).

## Tres puntos de vista
- **SEO de tienda:** lo que más pesa es el texto de categoría (65 vacías) y el de las fichas con demanda. El orden importa: primero lo que la gente ya ve en Google o lo de categorías con más productos.
- **Arquitectura y seguridad:** leer lo público no pide permisos, ni plugin nuevo, ni actualizar webs. No hay forma de filtrar costes ni borradores: esa vía no los da.
- **Jesús, que revisa:** 320 fichas en una tarea no se aprueban. Tandas de 20 o menos, y una sola abierta a la vez.

## Alternativas
| Opción | Por qué sí o no |
|---|---|
| No hacer nada | El diagnóstico abre 12 páginas por semana: en 483 productos no ve casi nada |
| Ruta propia en el plugin (plan anterior) | Ve también lo oculto. Pide plugin nuevo, permiso y cuidado con datos internos |
| Rastreo de la web | Ya existe, para en 500 páginas y no separa descripción de plantilla |
| **Catálogo público** | Sin plugin, completo y barato. Algunas tiendas lo cierran: entonces, lo de ahora |

## Hipótesis
`lib/web/diagnostico/tienda.ts`, llamado por el diagnóstico semanal:
1. Lee el catálogo por páginas de 100, orden por id, con pausa, hasta 2.000 productos. Solo si la web tiene WooCommerce (lo dice la portada o el plugin).
2. Comprueba que está entero (`X-WP-Total`). Si no, avisa de lo que ve y no da nada por arreglado.
3. No guarda el catálogo: solo los fallos, como el resto del diagnóstico. Sin tabla ni migración.
4. Reglas, sin IA:

| Aviso | Condición | Quién |
|---|---|---|
| Producto casi sin descripción (ya existe) | Menos de 40 palabras entre las dos | Brain |
| Categoría sin presentación (ya existe) | Con productos y menos de 20 palabras | Brain |
| Producto repetido | Mismo nombre, o misma referencia, en dos direcciones | Persona |
| Medidas que se contradicen | Una sola medida en el nombre y una en la ficha, distintas, sin intervalos | Persona |
| Producto sin precio o sin foto | No agrupado, a la venta | Persona |
| Descripción copiada | El mismo texto en varios productos | Persona: suele ser un producto con opciones |
| Sin marca ni código | Un solo aviso para toda la tienda | Persona |

5. Orden de los avisos que hace Brain: impresiones en Search Console si hay; si no, productos de su categoría.
6. Las fichas del catálogo valen también para decidir qué páginas abre la habilidad. La habilidad vuelve a leer la ficha antes de escribir.

## Tres preguntas
1. **¿Cumple el objetivo?** Sí: cada aviso de Brain ya tiene habilidad probada (`ficha_producto`, `categoria`).
2. **¿Coste oculto?** 320 avisos abiertos pueden tapar los demás en las listas y en la nota de salud. ¿Se abren todos o solo los 40 primeros? Propuesta: un aviso por ficha, pero como mucho 40 a la vez de cada clase, y los siguientes cuando se cierren.
3. **¿Algo que ya tenemos?** El rastreo y Search Console dan la demanda.

## Sin verificar
- Cuántas tiendas cierran esta vía (plugins de seguridad).
- Si el precio público lleva IVA: depende de un ajuste de la tienda. No se avisa de precios.
- Que un cortafuegos no corte 5 peticiones seguidas.

## Decisión final tras la auditoría
Auditó Fable 5.2 sobre la propuesta: **seguir con cambios**. Aceptados los ocho:
1. Se abren todos los fallos. El tope lo pone la tarea, no el aviso.
2. Las fichas y categorías salen de 20 en 20.
3. Con catálogo leído, los textos de la tienda los dice solo el catálogo. Si una semana no contesta, ni se abren ni se cierran.
4. Estos avisos no gastan las relecturas de páginas del diagnóstico.
5. Antes de creer que falta el texto, abre tres páginas y mira si se lee en ellas.
6. El texto copiado va a una persona.
7. «No se puede comprar» lo dice la propia tienda. Un escaparate sin precios no avisa.
8. Marca y código: un aviso, no uno por producto.

**Ensayo con el catálogo de jlrled.com (483 productos, solo lectura):** 65 categorías y 352 productos sin texto, 3 repetidos, 3 medidas que no cuadran (las tres ciertas), 4 incompletos, 8 grupos de texto copiado.
