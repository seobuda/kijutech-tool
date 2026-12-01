# Gráficas

Referencia de la skill `arquitecto-producto`.

**Situación (HECHO, 1 dic 2026):** no hay ninguna librería de gráficas en `package.json`. El único gráfico de Ads es
`DailyChart` en la pestaña Datos, hecho a mano. **Añadir una librería es una dependencia nueva**: línea roja 5 de
`CLAUDE.md` y decisión aparte con el protocolo de decisión. Esta referencia ayuda a decidir **si** hace falta una gráfica
y **cuál**, no a elegir librería.

## 1. ¿Hace falta?

- Una gráfica responde a una pregunta sobre **forma** (tendencia, estacionalidad, picos). Si la pregunta es «cuánto» o «cuál
  es el peor», una cifra o una tabla ordenada es mejor.
- Con muy pocos datos (pocos leads), una gráfica exagera: mejor el número y la comparación en texto.
- Nada de minigráficas decorativas: si no hay pregunta, no hay gráfica.

## 2. Qué tipo, según la pregunta

| Pregunta | Tipo | Cuidado |
|---|---|---|
| ¿Cómo evoluciona el gasto, los clics o el CPL? | Línea | Pocas series a la vez; eje que empiece donde tenga sentido |
| ¿Qué campaña gasta más? | Barras horizontales ordenadas | Etiqueta directa en la barra |
| ¿Vamos bien frente al presupuesto o al objetivo? | Barra de progreso con marca de objetivo (tipo «bala») | Decir si es proyección |
| ¿Dónde se pierden los contactos? | Embudo o barras escalonadas | Solo con datos completos de cada paso |
| ¿Qué parte es de cada cosa? | Barras apiladas o tabla; tarta solo con muy pocas categorías (hasta unas 5) | La tarta compara mal |
| ¿Qué día u hora es anómalo? | Línea con banda esperada, o mapa de calor por horas | Explicar qué es «esperado» |

## 3. Reglas

- **Alternativa accesible**: la misma información en tabla (o la tabla debajo), porque una gráfica no se lee con lector de
  pantalla.
- Números con formato español (`lib/ads/format.ts`), unidades en el eje o en la etiqueta.
- Rejilla suave; etiquetas directas mejor que leyenda lejana.
- Colores de los tokens `--chart-1` … `--chart-5` de `app/globals.css`, con contraste suficiente sobre el fondo (3:1 para
  marcas gráficas) y nunca el color como única forma de distinguir series.
- Estados: vacío con mensaje, carga con esqueleto de la forma de la gráfica, error con «Reintentar».
- Con muchos puntos (del orden de miles), agregar antes de pintar.
- Marcar lo simulado y lo estimado igual que en el resto de la pantalla.
