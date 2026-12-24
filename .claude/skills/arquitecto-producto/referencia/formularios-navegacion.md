# Formularios y navegación

Referencia de la skill `arquitecto-producto`. Se cruza con la Regla de UX mínima de `CLAUDE.md`, que manda. Las reglas de
accesibilidad remiten a sus fuentes primarias (WCAG 2.2, WAI-ARIA APG, GOV.UK): ver `fuentes.md`.

## 1. Formularios

- **Obligatorio y opcional se ven** antes de enviar (Regla de UX mínima).
- **No validar antes de tiempo**: el error aparece al salir del campo o al enviar, no mientras se escribe.
- **El error va junto al campo**, enlazado con `aria-describedby`, dice qué pasa y cómo arreglarlo, y **no borra lo
  escrito**.
- Con varios errores, un resumen arriba que lleva el foco y enlaza a cada campo.
- El botón de enviar no empieza desactivado: si falta algo, se dice al pulsar.
- **Guardar borrador separado de «marcar como hecho»**; autoguardado o aviso al salir con cambios sin guardar.
- Después de guardar, mensaje junto al botón pulsado (`role="status"`) y un destino claro, nunca una pantalla en blanco.
- Lo que el usuario no puede editar (lector, valor pactado) se distingue de lo editable, no solo se desactiva.
- Fechas con límites coherentes (`min` y `max`): «esperando al cliente hasta…» no admite una fecha pasada (P18).
- `<select>` y entradas nativas están bien; la cadena de clases repetida no: si se repite, pieza propia en la carpeta de Ads.

## 2. Confirmar y deshacer

- **Proporcional a lo que se pierde.** Lo reversible no se confirma: se hace y se ofrece deshacer.
- Lo irreversible (borrar enlaces de leads, congelar un mes, desconectar Google) se confirma diciendo **qué** se pierde y
  **cuánto**, con el botón destructivo distinto del de por defecto. La ventana del navegador (`window.confirm`) no permite
  eso y se acepta con Intro (P16): para lo irreversible, una confirmación propia sobre `components/ui/dialog`.
- Lo que escribe en Google Ads: «Preparar» y «Confirmar», por la misma persona, como en `write-plan.tsx`.

## 3. Navegación del módulo

Estructura vigente (detalle en `docs/ads/ARQUITECTURA-INFORMACION-ADS.md`): columna global de
Brain (Google Ads y sus secciones) → pestañas de la cuenta. No hay menú lateral propio de un módulo (regla en `CLAUDE.md`).

- **Las secciones van en la columna global y los apartados de una entidad, en pestañas.** Los botones de cabecera (`actions` de `PageHeader`) son para acciones de la
  pantalla, no para repetir pestañas ni para «Volver a…» cuando la pestaña ya lo hace (P11).
- **Pestaña activa** con `aria-current="page"`; toda pantalla hija marca la pestaña de la que cuelga.
- **Migas** con nombre en cada tramo: ni «Detalle» ni tramos en minúscula (P2). Las migas solo aportan a partir de tres
  niveles; aquí los hay.
- **El contexto viaja**: dentro de una cuenta, su nombre y número se ven en todas sus sub-pantallas (P1, pendiente del
  piloto).
- **Una sola forma de volver** por tipo de pantalla. Desde un detalle se vuelve al origen real (con el historial o un
  parámetro de origen), no siempre a la misma pestaña (P9).
- **Enlace profundo**: cada estado útil (filtro, periodo, vista, mes) tiene dirección propia.
- Las subpáginas de una sección son sub-pestañas, no botones sueltos en la cabecera (P5).
- No mezclar dos sistemas de orientación en la misma pantalla (índice de anclas y botones que salen de ella).
- Lo destructivo no va junto a la navegación.
- Al cambiar de ruta, el foco va al título de la nueva pantalla.

## 4. Límites orientativos de navegación

Como orientación (no regla del proyecto hasta que se registre en `PATRONES-UI-ADS.md`): entre 3 y 6 pestañas por nivel;
unos 8-10 elementos visibles en un menú; 2-4 grupos. Cada capa de navegación apilada (menú, migas, pestañas, sub-pestañas,
vistas) resta espacio útil: Datos llega a cinco (R4 §1.2). Antes de añadir una capa, preguntarse si basta un filtro.

## 5. Preguntas previas de arquitectura de información

Antes de crear una pantalla o una pestaña:
1. ¿Qué existe ya para esto? (paso 0)
2. ¿Quién la usa y cuántas veces al día?
3. ¿Cuáles son sus 3-5 tareas principales y en qué orden las hace?
4. ¿Cómo lo llama quien la usa? (y qué dice el glosario)
5. ¿Cuánto crecerá con 25 cuentas reales?
6. ¿Es una página, una pestaña, una sección, una columna, un panel plegado o nada?
