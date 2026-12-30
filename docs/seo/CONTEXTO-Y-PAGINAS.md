# SEO · Contexto del proyecto y qué hacer con cada página

Encargo de Enric, 30 dic 2026. Estado: diseño, pendiente de auditoría independiente.

## 1. El problema, con los datos de producción

- **RFserveis.** Brain pide enlazar desde «Puertas Pivotantes: Qué son y Por Qué Usarlas» (5 clics en 90 días) hacia escaleras de
  exterior. Enric cree que ese artículo no aporta. Causa: el servicio se escribió «Escaleras a medida (voladas, de caracol/espiral,
  de chapa plegada, zanca, exteriores)» y se guardó cortado por las comas de dentro del paréntesis. Quedaron «servicios» como
  «exteriores)», «zanca» o «vidrio curvado)», y cualquier artículo que diga «exterior» cuelga de ellos. Además, ninguna regla
  pregunta si la página tiene que ver con lo que se vende.
- **CM Ibérica.** Más de 80 enlaces hacia «Reformas de oficinas en Castelldefels» (0 clics), una de muchas páginas por población.
  Causa: `servicePageOf` escoge la página de servicio que mejor nombra el servicio, sin ver que es una de una serie; la portada
  («Reformas de oficinas en Barcelona», 67 clics) ni se considera. Y no hay tope de enlaces hacia un destino. El pilar elegido
  para oficinas es una guía de naves industriales, porque basta con compartir «reformas».
- **Contexto.** Enric sabe qué se ha hecho y qué ya no interesa; Brain no se lo pregunta en ningún sitio.
- **No hay veredicto por página.** Solo «se pisan» (unir) y «ha perdido visitas» (actualizar).

Aviso de prudencia, de Enric: hay artículos poco relacionados que traen público. En RFserveis, «Escalera helicoidal del Vaticano»
da 251 clics, el que más. No se tiran.

## 2. Tres puntos de vista

- **SEO:** podar solo lo que ni vende ni trae público. Redirigir solo a una página que responda a lo mismo; si no la hay, Google
  lo trata como página inexistente y lo honesto es retirarla (410). Antes de retirar, mirar enlaces de otras webs. Pocas a la vez.
- **Producto (Enric y Jesús):** el contexto se escribe una vez, en lenguaje normal, y Brain enseña lo que ha entendido. Dirección
  decide; Jesús recibe una tarea con una página por punto. Nada nuevo que aprender: usa Arreglos, Propuestas y «Se pisan».
- **Coste y seguridad:** las reglas hacen todo lo calculable; la IA solo juzga significado, con modelo pequeño, por lotes y con
  memoria (una página no se vuelve a juzgar si no cambia). Los títulos de la web son dato, nunca instrucción.

## 3. Alternativas

| Opción | Por qué no (o sí) |
|---|---|
| No hacer nada; corregir a mano en «Páginas» | Sigue recomendando mal y pide corregir 333 páginas |
| Solo arreglar las reglas (servicios, series, topes) | Quita los dos ejemplos, pero no distingue «ajeno» de «trae público» |
| Parecido por embeddings con los servicios | Barato, pero «puertas pivotantes» y «escaleras de cristal» se parecen (los dos son elementos de casa) y no lee «ya no vendemos X». Además Gemini limita por minuto |
| Que un modelo grande escriba la estrategia entera | Caro, no repetible y pierde las comprobaciones de las reglas |
| **Elegida: reglas corregidas + modelo pequeño que juzga cada artículo con el contexto + decisión humana** | Explica cada veredicto, cuesta céntimos y no ejecuta nada |

## 4. La decisión

### 4.1 Contexto del proyecto
Caja opcional en Estrategia: «Cuéntale a Brain este proyecto» (hasta 12.000 letras). Lo escribe quien edita. Al guardar, un modelo lo convierte en:
`resumen`, `vende[]`, `noVende[]`, `publico`, `hecho[]`, `prioridades[]`, `respetar[]`, `poblaciones` (`antigua` | `activa` | `sin_decir`) y `dudas[]`.
Cada elemento de las listas lleva una cita literal del texto; si la cita no está en el texto, el código lo descarta. Se enseña
«Esto ha entendido Brain»; se corrige cambiando el texto. No toca los servicios confirmados.

Efectos: entra en el juicio de las páginas; `noVende` quita temas de la propuesta (solo si el tema contiene **todas** las palabras);
`prioridades` pone antes esos temas dentro de su apuesta; `poblaciones = antigua` quita «páginas por zona»; y la propuesta enseña
en qué contexto se basó. Si se propone sin contexto, funciona igual que ahora.

### 4.2 Juicio de cada artículo
Trabajo de cola `seo.paginas` (Haiku, 40 por lote): `directo` (trata de lo que se vende), `publico` (no lo vende, pero lo lee quien podría
comprar o da nombre), `ajeno` (ni una cosa ni otra) o `duda`. Entrada: título, búsquedas principales, servicios, contexto. El código
rebaja `ajeno` a `duda` si el título nombra entero un servicio. Se guarda con la huella de título, búsquedas y contexto. Una persona
puede decir «Nos interesa» y manda siempre.

### 4.3 Veredicto (reglas, solo artículos indexables)
| Juicio | Condición | Veredicto |
|---|---|---|
| ajeno | trae público (≥ 30 clics en 90 días o ≥ 3 % de los de la web) | **Decidir**: se deja, no se le dedica trabajo |
| ajeno | publicado hace menos de 180 días, o sin 90 días de Search Console | Esperar |
| ajeno | hay página directa que trata lo mismo (parecido de título ≥ 0,5) | **Redirigir** a ella |
| ajeno | resto | **Retirar** |
| publico | trae clics | **Mantener**: trae público |
| directo | ≥ 200 impresiones, puesto 8-40 y sin decidir ya otra cosa | **Reescribir** → propuesta «actualizar» |
| — | se pisa con otra | «Unir» (ya existe) |

### 4.4 Quién decide y qué pasa
Vista nueva «Qué hacer» en el mapa de contenidos. Cada página: motivo, cifras y dos botones: aceptar o «Nos interesa». Aceptar la suma a
una propuesta pendiente en Arreglos (una por técnica: `retirar_pagina`, `redirigir_pagina`, hasta 10 páginas). **Dirección aprueba allí, como
siempre**, y sale una tarea con una página por punto. Al marcarla hecha, Brain abre cada página: 301 a su destino, o 404/410/noindex.
Brain nunca toca la web del cliente.

### 4.5 Enlaces y series por población
- Servicios: se cortan respetando paréntesis, y lo ya guardado mal se recompone al leer. «X (a, b)» → «X» y una variante por detalle con su nombre delante («escaleras exteriores»), que exige ese nombre.
- Serie: tres o más páginas de servicio con el mismo título salvo la población. Nunca representan al servicio. Orden: página sin población, portada si nombra el servicio y, si no, ninguna.
- Pilar de un servicio: su título lleva más de la mitad de las palabras del servicio.
- Tope de 15 enlaces propuestos por destino, primero desde lo que más visitas tiene.
- Ni desde ni hacia una página ajena.

### 4.6 Dónde se guarda, sin migración
`seo_dossier_facts`: `contexto` (origen `persona` = texto; `ia` = interpretación) y `paginas_negocio` (`ia` = juicios; `persona` = correcciones). Propuestas en `seo_plan_items` (origen `persona`).
Es una tabla de datos del proyecto por campo y origen, con historial de quién y cuándo. **Provisional para los juicios**: si crecen, tabla propia.
