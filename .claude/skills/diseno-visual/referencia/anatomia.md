# Anatomía de las piezas

Antes de crear nada: `components/ui/page.tsx` (`PageHeader`, `Section`, `Badge`, `StatCard`, `EmptyState`, `Skeleton`),
`components/ui/kpi.tsx`, y en Ads `_ui/` (`metric-card`, `panel`, `figure-row`, `health-split`, `perf-table`,
`period-picker`, `sparkline`), `explain.tsx`, `info-tip`, `view-tabs.tsx`.

## Tarjeta de cifra

```
Gasto (?)                 ← etiqueta ≤ 3 palabras, text-xs font-medium muted, sin mayúsculas
3.498 €                   ← text-2xl font-semibold tabular-nums
▼ 7,4 % · normal          ← delta con signo y flecha, color según si subir es bueno; ≤ 6 palabras
╱╲╱╲╱                     ← sparkline opcional, sin ejes, solo si la pregunta es de forma
```
- Sin nota explicativa debajo. «Sin comparación» = guion en el delta y una nota única en la cabecera de la tira.
- Objetivo o referencia en la misma línea del delta («obj. 45 €»), no en una línea aparte.
- Una tira de cifras: como mucho 4 destacadas; más, en una tira secundaria más pequeña o en Datos.

## Fila de lista o de hallazgo (bandeja)

```
● Página de destino caída · Flippo · 404 en /blog/recetas…     0,82 €/día   [Ya está arreglado] ⋯
```
- **Una línea** cerrada: gravedad (icono distinto por gravedad + palabra visible, «urgente», no solo un punto de color),
  título con la cifra, cuenta, dinero en riesgo, acción principal; el resto de acciones en un menú.
- Si el título se trunca, el texto entero se lee **abriendo la fila** (no con `title`, que vigila AP-09).
- Al abrir: evidencia del caso (cifras, URL, fechas) y acciones. «Por qué importa» y «Qué hacer» genéricos, plegados en
  «Cómo se resuelve».
- Maestro-detalle: la lista a la izquierda y el detalle a la derecha sin perder la lista; el detalle no repite lo que la
  fila ya dice. Solo si el detalle no cabe en la fila: con filas de una línea que se despliegan en su sitio, una sola
  lista (Hoy, decisión de Enric del 12 dic 2026).

## Panel con título y pie

```
Ritmo del mes (?)                         [acción opcional]
<contenido: cifra, barra o lista corta, sin párrafo>
Ver el mes →
```
- Título ≤ 5 palabras, sin rótulo de grupo en mayúsculas encima. Si hacen falta grupos, el grupo es un título de bloque
  normal (`text-sm font-semibold`) o simplemente el orden.
- Sin nota de procedencia al pie (va una vez en la cabecera de la cuenta).
- Altura: el contenido decide; no estirar paneles para igualar columnas si queda hueco blanco grande (usar `items-start`).

## Tabla de trabajo

- `.data-table` o `perf-table`. Cabecera `text-xs font-medium text-muted-foreground`, sin mayúsculas, alineada con su dato.
- Texto a la izquierda, cifras a la derecha con `tabular-nums`, nada centrado. Unidades en la cabecera.
- Celdas con valor, no con frases; la excepción visual (fuera de rango) con color de texto + icono, no con una línea extra.
- Primera columna y cabecera fijas si desborda; fila de totales cuando sume.

## Insignia de estado

- ≤ 2 palabras, con punto o icono: «● sin comprobar», «▲ vigilar». No insignias-frase.
- Una insignia por concepto y fila; si hay más de dos, sobra alguna.

## Cabecera de entidad (cuenta)

- Nombre (título de página), número con copiar, enlace a Google Ads, cliente y **una** línea de estado: «Datos hasta el
  10 dic · revisión pendiente». Todo lo demás, fuera de la cabecera.

## Avisos de página

- Una línea, con icono y enlace; nunca dos líneas de prosa. Si el aviso es permanente (modo sombra), insignia en la
  cabecera del módulo, no banda en cada visita.
