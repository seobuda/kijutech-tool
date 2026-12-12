# Ejemplos reales de Google Ads: antes y después

Casos sacados del código del 12 dic 2026. Sirven de calibre para `recortar`: el «después» es una propuesta, no está
construido. Las líneas pueden haberse movido; busca por el texto.

## 1. Ayuda que se disculpa por el diseño

**Antes** (`cuentas/[accountId]/resumen-panel.tsx`, ayuda de «Campañas: cambio frente al periodo anterior», 86 palabras):
«Cada campaña con gasto en alguno de los dos periodos: su gasto y sus conversiones, y cuánto han cambiado. El periodo acaba
2 días antes que el de la tira de cifras (…), así que sus cifras no coinciden con las de arriba (…)».

**Diagnóstico:** nivel 4 que pasa del presupuesto (40) y explica una incoherencia (dos ventanas distintas en la misma
pantalla).
**Después:** quitar la incoherencia (la tarjeta enseña su ventana en la cabecera: «12 nov – 9 dic») y dejar la ayuda en
≤ 25 palabras: «Gasto y conversiones de cada campaña frente a los 30 días anteriores. Con menos de 10 conversiones, el
cambio va en unidades.»

## 2. Nota de procedencia repetida en cada tarjeta

**Antes** (`resumen-panel.tsx`, al pie de 5-6 tarjetas): «La última descarga buena de este detalle llega hasta el 10 dic.»
**Diagnóstico:** se dice lo mismo varias veces en una pantalla (regla 2).
**Después:** una vez en la cabecera de la cuenta («Datos hasta el 10 dic»), que ya existe. En la tarjeta solo si su dato
va por detrás del resto, y como insignia: «hasta el 8 dic».

## 3. Honestidad escrita en frases, cinco veces

**Antes:** «…eso no es «todo bien».» en `estado-view.tsx`, `hoy-views.tsx`, `hoy-franja.tsx` (dos veces) y en la ayuda de
`watch-panel.tsx`.
**Después:** el estado «sin comprobar» se pinta en gris con su icono y su recuento («6 sin comprobar») en todas partes; la
explicación, una sola vez en el «(?)» de la leyenda de Vigilancia. Ver `honestidad-sin-prosa.md`.

## 4. Frase en cada celda de una tabla

**Antes** (`cartera/cartera-table.tsx`): «sin presupuesto en 18 de cada 100» bajo la cifra de cada fila.
**Después:** columna con cabecera «Perdido por presupuesto» y celda «18 %» en `text-warning-strong` cuando pasa del umbral.
El significado va una vez, en la cabecera y su «(?)».

## 5. Lo didáctico desplegado en la bandeja

**Antes** (`lib/ads/finding-guide.ts` pintado por `finding-card.tsx`; la tarjeta ya tiene un modo plegado, pero en Hoy las
bandas «Urgente» y «Vencido» la pintan desplegada): «Por qué importa: Si la
cuenta no puede mostrar anuncios, no entra ningún lead…» y tres pasos («Abre la cuenta en Google Ads y mira el aviso rojo
de arriba…»).
**Diagnóstico:** nivel 4 (receta genérica del tipo de hallazgo) mostrado como nivel 3, en cada tarjeta, a una experta.
**Después:** en la lista, fila de una línea: gravedad · título con la cifra · cuenta · dinero en riesgo · acción principal.
«Por qué importa» y «Qué hacer» plegados en «Cómo se resuelve» (o solo en el detalle del hallazgo). La evidencia propia
del caso (URL, 404, 5,74 € en 7 días) sí visible.

## 6. Paréntesis explicativos junto a botones

**Antes** (`finding-card.tsx`): «(al aprobarla se crea en ClickUp; no hace falta «Crear tarea…» otra vez)»; «comprueba
arriba que estás en».
**Después:** el botón dice lo que hace («Aprobar y crear en ClickUp») y el mensaje de resultado (`role="status"`) lo
confirma. Sin paréntesis.

## 7. Ayuda de cifras con cinco salvedades

**Antes** (`hoy-franja.tsx`, «Últimos 7 días»): «Gasto, conversiones y CPL de toda la cartera en los 7 días cerrados (hasta
ayer) frente a los 7 anteriores. El CPL se calcula de las sumas, no es una media. Las monedas no se suman. Si alguna cuenta
tiene días sin datos, no se compara. Los 2 últimos días aún pueden recibir conversiones.»
**Después** (≤ 30 palabras): «7 días cerrados frente a los 7 anteriores. CPL = gasto ÷ conversiones de la cartera. Sin
comparación si alguna cuenta tiene días sin datos.» Lo de las monedas, solo si hay más de una.

## 8. Código de la API en pantalla

**Antes** (tarjeta «Recomendaciones de Google» del Resumen): `FORECASTING_SET_TARGET_CPA`,
`SHOPPING_FIX_DISAPPROVED_PRODUCTS` cuando el tipo no tiene traducción.
**Después:** «Otros tipos (2)» con la lista en el plegado, o traducción en `REC_LABEL`. Nunca la constante.
