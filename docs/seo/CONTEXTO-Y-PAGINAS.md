# SEO · Contexto del proyecto y qué hacer con cada página

Encargo de Enric, 30 dic 2026. Estado: construido, pendiente de publicar.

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
  decide; Jesús recibe una tarea con una página por punto. Se apoya en lo que ya conoce: Contenidos, Propuestas y Tareas.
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

## 4. La decisión, como está construida

Código: `lib/seo/paginas/` (`rules.ts` reglas y prompts, `datos.ts` guardado, `paginas.ts` IA y encargo) y `lib/seo/paginas-actions.ts`.
El veredicto se calcula al rehacer el mapa, en `lib/seo/inventario/inventario.ts`.

### 4.1 Contexto del proyecto
Caja opcional en Estrategia: «Cuéntale el proyecto a Brain» (de 20 a 12.000 letras). La escribe quien tiene permiso de edición. Al guardar,
Sonnet lo ordena en `resumen`, `vende`, `noVende`, `publico`, `hecho`, `prioridades`, `respetar`, `subir`, `evitar` y `dudas` (hasta 5).

- **Cita obligatoria.** Cada punto de las listas lleva una cita literal del texto. Si la cita no está, el código lo descarta y la pantalla dice cuántos. `resumen`, `publico` y `dudas` no llevan cita.
- **`subir` y `evitar`** solo admiten nueve apuestas conocidas (`APUESTAS`). Si una sale en las dos, manda `evitar`. Unas páginas por población antiguas van en `evitar` con `paginas_servicio_zona`.
- **Se enseña lo entendido** y se corrige cambiando el texto. No toca los servicios confirmados.
- **Si la IA falla,** el texto queda guardado y sin leer. Se vuelve a intentar al juzgar artículos, al proponer la estrategia o con «Leerlo ahora».

Efectos:
- `noVende` quita temas de la propuesta y servicios de la lista, solo si se nombran **enteros**.
- `prioridades` pone antes esos temas dentro de su apuesta.
- `evitar` quita la apuesta y la propuesta dice por qué, con la cita. Si es la de zonas, Arreglos tampoco propone páginas por población.
- `subir` adelanta la apuesta, detrás de los cimientos y del rumbo del año, y solo si encaja con el caso del cliente.
- `respetar` impide retirar o redirigir esas páginas.
- Los cimientos no se tocan. Sin contexto, la propuesta funciona igual que antes.

### 4.2 Juicio de cada artículo
Trabajo de cola `seo.paginas`: Haiku, 40 artículos por lote y 12 lotes por pasada. Lo que falte queda para la siguiente. Se pide después de cada mapa y al guardar el contexto.

- **Respuestas:** `directo` (trata de lo que se vende), `publico` (no lo vende, pero lo lee quien podría comprar o da nombre), `ajeno` (ni una cosa ni otra) o `duda`.
- **Entrada:** título, búsqueda principal, servicios, negocio y contexto. Solo artículos activos e indexables.
- **Freno del código:** `ajeno` pasa a `duda` si el título nombra entero un servicio, salvo que el contexto diga que ya no se vende.
- **Huella:** título, servicios y contexto. No entran las búsquedas, que cambian cada día. Si la huella no cambia, no se vuelve a pagar.
- **Persona:** «Dejarla» o «No interesa» mandan sobre el juicio y se pueden deshacer.

Sin servicios ni contexto no se juzga nada: la vista pide contarlo.

### 4.3 Veredicto (reglas, solo artículos indexables)
«Traer visitas» es tener 30 clics en 90 días, o 10 si son al menos el 3 % de los de la web. Las reglas se miran en este orden:

| Situación | Condición | Veredicto |
|---|---|---|
| Cualquiera | ya tiene trabajo en marcha: brief, artículo aprobado, unión decidida, hueco de la estrategia o encargo propio | ninguno |
| Ajeno, o «No interesa» | el contexto pide respetarlo | `mantener` |
| Ajeno, o «No interesa» | sin datos de Search Console | `esperar` |
| Ajeno, o «No interesa» | trae visitas ahora | `visitas`: se deja |
| Ajeno, o «No interesa» | no hay un año de datos | `esperar` |
| Ajeno, o «No interesa» | trajo visitas en las mismas fechas del año pasado | `visitas`: se deja |
| Ajeno, o «No interesa» | menos de 180 días, o no se sabe desde cuándo está | `esperar` |
| Ajeno, o «No interesa» | otra página comparte una búsqueda y se parece en el título (≥ 0,3) | `redirigir` a ella |
| Ajeno, o «No interesa» | resto | `retirar` |
| «Dejarla» | — | `mantener` |
| Directo | ≥ 200 impresiones y puesto de más de 15 a 40 | `reescribir` |
| Público o duda | — | `mantener` |

`reescribir` sale en Propuestas como «actualizar», hasta 10 por pasada. Un artículo directo que no cumple lo anterior no lleva veredicto.

### 4.4 Quién decide y qué pasa
- **Vista «Revisar artículos»** en Contenidos (`?vista=revisar`). Cada página enseña su motivo y sus cifras. Quien edita puede dejarla.
- **Encarga dirección, en un paso y desde esa vista,** con la lista delante. Hasta 10 páginas por encargo. No queda ninguna propuesta pendiente en Arreglos: si el encargo falla, caduca.
- **Se comprueba otra vez al encargar:** cada página tiene que conservar su veredicto, seguir activa y no estar ya encargada.
- **Sale una tarea** (`retirar_pagina` o `redirigir_pagina`) con una página por punto. Se registra como los demás encargos, para que cerrarlo en ClickUp llegue a Brain, pero estas dos técnicas no se miden en clics (`NOT_MEASURABLE`).
- **Al marcarla hecha, Brain abre cada página.** Retirada: vale 404, 410, noindex o que lleve a otra página. Redirigida: tiene que acabar en su destino. Si la web no responde, no la suspende.
- Brain nunca toca la web del cliente.

### 4.5 Servicios, series y enlaces
- **Servicios:** se cortan respetando los paréntesis y lo guardado mal se recompone al leer. «Escaleras a medida (voladas, exteriores)» es un servicio. Sus detalles («Escaleras exteriores») solo sirven para reconocer de qué trata una página.
- **Serie:** páginas del mismo servicio con tres o más poblaciones distintas.
- **Página que representa a un servicio,** por orden: la general que lo nombra entero, la portada si lo nombra entero, otra general y la de la zona principal. Si no hay ninguna, no se propone enlace.
- **Portada:** solo hace de página de servicio cuando hay serie y falta la general.
- **Pilar de un servicio:** su título nombra más de la mitad del servicio.
- **Tope de 15** artículos que enlacen a una página de servicio, contando los que ya lo hacen (`MAX_TO_SERVICE`).
- **Lo que sobra** (`retirar`, `redirigir` o ya encargado) no es pilar ni satélite y no da ni recibe enlaces. Tampoco entra en propuestas, Arreglos ni estrategia.

### 4.6 Dónde se guarda, sin migración
En `seo_dossier_facts`, en tres campos internos que la pantalla del Expediente no enseña ni deja decidir:

| Campo | Origen `persona` | Origen `ia` |
|---|---|---|
| `contexto_proyecto` | el texto y sus 5 versiones anteriores | lo entendido, con la huella del texto leído |
| `paginas_juicio` | «Dejarla» y «No interesa», con quién y cuándo | el juicio de cada artículo |
| `paginas_veredicto` | — | qué hacer con cada artículo; se rehace con el mapa |

La tabla guarda **una fila por proyecto, campo y origen**, y cada guardado pisa el anterior: no tiene historial. Solo el texto del contexto
conserva sus 5 versiones anteriores, con quién las escribió y hasta cuándo valieron. Los encargos van en `seo_plan_items` (origen `persona`).

## 5. Auditoría independiente (Fable, 30 dic)

Dictamen: **construir con cambios**. Doce hallazgos, todos recogidos:

1. Encargar es solo de dirección y en un paso, sin propuesta pendiente en Arreglos.
2. Retirar exige antigüedad y un año de datos.
3. Los servicios son las bases. Los detalles del paréntesis solo sirven para casar páginas.
4. La portada puede representar un servicio y una serie por poblaciones no.
5. Tope de 15 enlaces por página de servicio.
6. Quitar páginas no se mide en clics.
7. La comprobación acepta 404, 410, noindex o redirección.
8. Lo que sobra queda fuera de enlaces, pilares, propuestas y estrategia.
9. Lo que decide una persona manda sobre el juicio de la IA.
10. Cada juicio lleva su huella, y el mapa que piden los juicios no vuelve a pedir juicios.
11. En tareas antiguas no se exigen los enlaces que salen de páginas que sobran.
12. Los prompts viven en el código hasta que haya una migración.

## 6. Límites conocidos

- **Guardado provisional.** Juicios y veredictos viven en el expediente. Si crecen, tabla propia.
- **Prompts en el código** (`seo_contexto_proyecto`, `seo_juicio_paginas`). No se editan desde el panel ni tienen examen. Si se crea en IA → Prompts uno activo con esa clave, manda aquel.
- **Tareas ya encargadas** con el mapa anterior: no cambian solas.
- **«No interesa» no fuerza la retirada.** Si la página trae visitas o faltan datos, se deja o se espera.
- **Enlaces de otras webs:** Brain no los mira antes de proponer una retirada. Es el primer paso de la tarea.
- Con el contexto cambiado y sin leer, no se propone quitar nada hasta que Brain lo lea. Mientras tanto vale la última lectura para lo que ya no se vende.

## 7. Lo que enseñó la primera pasada con datos reales (30 dic)

Se publicó `14d0ad2e` y se rehízo el mapa de los dos clientes. No se encargó nada. Castelldefels pasó de más de 80 enlaces a ninguno. Salieron tres fallos del motor, ya corregidos:

| Qué se vio | Causa | Corrección |
|---|---|---|
| CM Ibérica: proponía quitar 6 artículos y redirigir 2, casi todos de locales comerciales, que sí se venden | Solo se miraba la ficha, donde consta un servicio | Cuenta también lo que tiene página de servicio en la web, menos lo que el contexto dice que ya no se vende. Una redirección hacia una página de servicio espera a una persona |
| Casi todos los enlaces iban a una guía estrecha («permisos», «caracol»), y los artículos de naves colgaban de oficinas | «Guía» bastaba para ser pilar | El titular del pilar tiene que ser el servicio entero. Un artículo que no nombra su servicio cuelga de la página de la web que sí nombra |
| RFserveis: «Puertas pivotantes» no salía en ninguna lista | Cualquier tarea en marcha protegía la página, también la de ponerle enlaces | Poner enlaces no protege. Si la protege otra tarea, se dice |

Comprobado antes de volver a publicar con 36 títulos reales y el modelo de verdad (Haiku): los de locales y naves salen como vendidos, «Puertas pivotantes» ajena y «Vaticano» público.

### Tercera corrección (30 dic): obras y poblaciones que recibían enlaces
Con el mapa ya publicado, los artículos de locales de CM Ibérica colgaban de una obra (`/casos-de-exito-reformas-de-locales-comerciales/metropolitan-3/`) y los de naves de otra.
- Una ficha de obra se reconoce también en secciones con apellido («/casos-de-exito-de-oficinas/»).
- La página de la ciudad principal (la del título de la portada o, si no, la primera zona) cuenta como general.
- Una página de población sirve para saber de qué va el artículo, pero el enlace va a la general de ese tema. Si no hay general, el artículo se queda donde estaba.
