# Tandas E y F · Tienda: leer el catálogo, auditarlo y que cada aviso abra su trabajo

Preparado el 1 ene 2027 por una exploración con Fable 5.2, leyendo código. Falta pasar el protocolo de decisión antes de construir.

## Plugin 2.2: leer el catálogo
`POST /kijutech/v2/catalogo`, con la firma de siempre y solo lectura. Tres consultas: resumen, productos y categorías.
- Se pagina por id (`despues_de`), 50 por página. Por número de página, un producto nuevo a media lectura daría repetidos falsos.
- Se lee el dato guardado, sin `wc_get_product`: en productos variables podría escribir en la base.
- Nunca devuelve cantidades, ventas, costes, pedidos ni clientes.
- Permiso propio, apagado en las webs ya conectadas: hay que encenderlo.
- Prueba clave: la base de datos queda idéntica antes y después.

Después, y aparte: completar el `Product` de WooCommerce con su propio filtro (precio con IVA, marca, código). Nunca un segundo `Product`.

## Brain
- Tabla `web_catalog_items` (migración aditiva). Una lectura a medias no borra ni da nada por arreglado.
- Auditor semanal sin IA, con la misma fuente de avisos que el diagnóstico (`web.diagnostico`): una fuente nueva no llegaría a tarea.

| Aviso | Condición | Quién |
|---|---|---|
| Tienda en «Próximamente» | Lo dice el ajuste y se confirma desde fuera. Los demás avisos públicos callan | Persona |
| Dos plugins de SEO | Más de uno activo | Persona |
| Precio sin IVA en el dato | El visible es el del dato más su IVA, en 3 o más fichas | Persona; después, Brain |
| `Product` dos veces en la ficha | Mismo nombre, referencia o dirección | Persona |
| Producto repetido | Misma referencia, o mismo nombre, precio y atributos | Persona |
| Sin foto, precio o texto | Publicado y visible | Brain los textos; persona lo demás |
| Medidas que se contradicen | Una sola medida en el nombre y una en la ficha, distintas. Nunca las del envío | Persona |
| Categoría sin texto | Con productos y menos de 20 palabras | Brain |
| Dos direcciones | Las dos abren lo mismo y no hay canonical | Brain |

## Dos trozos que no se pisan
1. Leer y guardar: plugin, protocolo, tabla y `lib/web/tienda/leer.ts`.
2. Auditar y encadenar: `lib/web/tienda/reglas.ts` y `auditor.ts`, diagnóstico, técnicas y guías.

Antes, un commit común con los tipos y el protocolo.

## Por qué podría fallar
- La tienda de ensayo está en `noindex` y el diagnóstico actual se salta esas páginas.
- El rastreo para en 500 páginas: en una tienda grande hay que decir «no se ha mirado todo».
- Precios por rol o moneda: nunca se afirma un precio a partir del dato guardado.
- 500 fichas son 13 tareas de 40 textos: la carga de revisión es el límite, no el coste.
- Los nombres de los ajustes de «Próximamente» están citados de memoria: comprobarlos en WooCommerce.
