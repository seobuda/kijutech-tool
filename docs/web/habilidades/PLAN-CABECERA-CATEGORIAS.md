# Plan · título y texto en las categorías que no los enseñan

2 ene 2027. Encargo BRAIN-MARCA. **Sin construir: falta la auditoría independiente (Fable) antes de empezar.**

## Qué pasa
En muynoni.com (Divi) las cuatro categorías abiertas (`/artes-marciales/`, `/fiestas/`, `/limpieza/`, `/salud/`) no tienen H1 ni enseñan su descripción: empiezan directamente por la lista de artículos. El listado de serie de Divi no los pinta, así que le pasará a cualquier cliente con Divi sin plantilla propia de categoría. Hoy Brain:
- en «Ordenar el H1» contesta «la página no tiene H1 y Brain no puede decidir dónde va»;
- en «Escribir la descripción de la categoría» contesta «el tema no enseña la descripción» y la quita.

Son dos tareas que vuelven a una persona, y arreglarlas a mano pide tocar el tema.

## Tres puntos de vista
- **SEO:** una categoría sin título ni texto es una lista suelta. Con ellos puede competir por su tema y sirve de página principal del grupo de artículos.
- **Diseño:** el título nuevo tiene que parecer de la web. Sin estilos propios, el H1 coge los del tema. Hay que mirarlo en captura, móvil y ordenador, antes de darlo por bueno.
- **Desarrollo de WordPress:** no se toca el tema. Hay un punto común a casi todos, `loop_start`, justo antes de la lista principal. Falla donde la lista no es la de serie: constructor de temas de Divi, plantillas de archivo de Elementor Pro o plantillas de bloques.

## Alternativas
| Opción | A favor | En contra |
|---|---|---|
| A. Nada | Coste cero | Dos habilidades inútiles en Divi |
| B. Instrucciones para hacerlo a mano en el constructor de temas | Sin plugin | Contra el protocolo de Brain. Una plantilla nueva cambia todo el listado |
| C. Crear con Brain una plantilla de categoría en el constructor | Bonito y editable después | Distinta en cada constructor y versión. Mucho riesgo para dos piezas |
| **D. El plugin pinta el título y la descripción antes de la lista** | Una pieza, una opción, se deshace entera | Hay que demostrar que se ve bien y que no sale dos veces |

**Decisión propuesta: D.**

## Cómo sería
1. Operación de toda la web `listado.cabecera` `{activo}`, como `comentarios.titulo`: una opción de carga automática, huella y vuelta exacta. Mismo permiso que los comentarios.
2. Solo en categorías, etiquetas y categorías de producto, en la lista principal, una vez, y nunca en el panel, en los canales RSS ni en la API. En la página 2 y siguientes sale el título, sin la descripción.
3. Antes de ofrecerla, Brain mira en varias categorías que **ninguna** tiene H1. Si alguna lo tiene, el tema ya lo pinta y sobraría.
4. Después comprueba que sale un solo H1, con el nombre de la categoría, y que la lista sigue igual. Si no se ve, la quita sola.
5. Con ella puesta, «Escribir la descripción de la categoría» funciona también en Divi sin cambiar nada más.
6. En Arreglos es **un** trabajo («Poner título a las categorías»), no uno por página.

## La decisión, puesta a prueba
- **¿Sirve al objetivo final?** Sí: dos tareas que volvían a la persona pasan a Brain.
- **¿Qué coste oculto tiene?** Si alguien cambia de tema y el nuevo sí pinta el título, saldrían dos H1. La auditoría mensual ya avisa de «varios H1»: ese arreglo tiene que saber apagar la opción.
- **¿Hay algo que ya tenemos?** La forma de `comentarios.titulo` sirve casi entera.

## Cuándo se da por bueno
- En muynoni.com las cuatro categorías enseñan un solo H1 y se ven bien en móvil y ordenador.
- Deshacer deja la página idéntica.
- En decoranwo.com (Elementor) funciona o dice con claridad por qué no; nunca sale a medias.
- En el WordPress de pruebas: tema clásico que ya pinta el título (no se ofrece), tema de bloques y tienda.

## Sin verificar
- Qué hace Divi en la rejilla de «blog a lo ancho», que recoloca las tarjetas con JavaScript.
- En qué plantillas de Elementor Pro llega a pasar `loop_start` de la lista principal.
