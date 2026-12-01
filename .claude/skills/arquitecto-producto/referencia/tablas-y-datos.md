# Tablas y datos

Referencia de la skill `arquitecto-producto`. Ninguna de las skills externas leídas cubría bien las tablas densas; buena
parte de esto es nuestro, sacado de lo que ya funciona en Cartera y Datos. Fuentes en `fuentes.md`.

## 1. Antes de pintar una tabla

- **¿Ya existe?** Una entidad, una tabla. Hoy hay dos tablas de campañas en la misma cuenta (Resumen y Datos, P6): no
  añadir una tercera; enlazar a la que ordena y filtra.
- **¿Qué pregunta responde?** Una tabla de trabajo («¿cuál abro primero?») no es un informe («¿cómo cerró el mes?»).
- **¿Cuántas filas tendrá con 25 cuentas reales?** Diseñar para ese volumen, no para la cuenta de pruebas.

## 2. Estructura y accesibilidad

- Cabeceras con `scope="col"` (y `scope="row"` en la primera celda si identifica la fila). `<caption>` (puede ser
  `sr-only`) cuando la tabla no tiene un título inmediato que la nombre.
- Columnas ordenables con `aria-sort` en la cabecera y el control dentro de la cabecera (botón o enlace).
- La explicación de una cabecera difícil (cuota perdida por ranking, CPL) con `Explain`, no solo con `title`.
- Usar la clase común `.data-table` de `app/globals.css` o, si hace falta una pieza, crearla dentro de la carpeta de Ads;
  no repetir a mano dos estilos de cabecera distintos (V1).

## 3. Cifras

- Alineadas a la derecha, con `tabular-nums`, y formateadas con `lib/ads/format.ts` (moneda de cada cuenta, punto de millar,
  sin sumar monedas).
- **Cero frente a sin dato**: «0» solo si se midió cero; si no hay dato, guion o «sin datos» en gris. Lo no comprobado, en
  gris y nunca en verde.
- La tendencia con texto («▲ 12 frente a 9») cuando los números son pequeños: con pocos leads, el porcentaje engaña.
- Unidades en la cabecera, no repetidas en cada celda.

## 4. Anchura y desplazamiento

- Primera columna fija cuando la tabla es más ancha que la pantalla (ya en Cartera); cuidar que el foco con teclado no
  quede debajo.
- Si una tabla pasa de unas 10 columnas, preguntarse cuáles se miran a diario y cuáles pueden ir al detalle o plegadas.
- Mínimo táctil razonable para los botones de fila.

## 5. Filtros, orden y estado

- **Filtros, orden, periodo y vista en la dirección de la página** (ya en Cartera y Datos): se comparten, sobreviven a
  «atrás» y a recargar.
- Al volver del detalle a la lista, la lista conserva el filtro y la posición.
- Filtros como facetas visibles con su recuento cuando son pocos y conocidos; búsqueda por nombre, número o cliente.
- «Restablecer» visible cuando hay filtros puestos.
- Vistas guardadas con nombre o columnas configurables: solo si se piden; con dos personas, filtros persistentes bastan.

## 6. Acciones

- Acción por fila a la vista si es la habitual; las raras, en un menú de la fila.
- **Acciones en lote solo para lo reversible** (descartar, posponer, silenciar con caducidad). Lo que escribe en Google Ads
  nunca va en lote sin revisión: sigue el flujo «Preparar» y «Confirmar» de `write-plan.tsx`.
- Exportar a CSV cuando la tabla se usa fuera (Editor, cliente).

## 7. Estados

- Vacío con mensaje claro y la acción que lo resuelve (`EmptyState`).
- Carga con esqueleto de filas, no el esqueleto de otra pantalla (P22).
- Error con «Reintentar».
- Simulado: la banda «SIMULADO» encima, nunca mezclar cifras simuladas con reales sin marcarlo.

## 8. Patrones de gestión de datos a considerar caso a caso

Maestro-detalle (lista + detalle sin perder la lista), tabla con acciones en línea, panel de filtros, lote, histórico por
entidad (qué pasó, quién lo cerró, cuándo volvió). Cada uno tiene coste de mantenimiento: proponerlo solo con una pregunta
operativa detrás.
