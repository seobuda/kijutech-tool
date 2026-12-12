# Gráficas

Referencia de la skill `diseno-visual` (antes en `arquitecto-producto`). Para elegir colores, marcas y ejes con detalle,
la skill general `dataviz` también aplica; aquí manda lo del proyecto.

**Situación (1 dic 2026, revisar):** no hay ninguna librería de gráficas en `package.json`; las gráficas de Ads están hechas
a mano (`DailyChart`, `_ui/sparkline.tsx`, barras de reparto). **Añadir una librería es una dependencia nueva**: línea roja 5 de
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

## 4. Añadido el 12 dic 2026 (investigación de práctica profesional)

- **Longitud y posición antes que área y ángulo**: barras ordenadas y líneas; donuts y medidores solo para 2-3 partes muy
  desiguales (el donut de Vigilancia es aceptable por eso; no se añaden más). Para «vamos bien frente al objetivo», barra
  de progreso con marca (tipo bala), no medidor radial.
- **Barras desde cero; las líneas no lo necesitan.**
- **Proporción de tinta de dato**: primero quita lo que no es dato (rejillas fuertes, cajas, leyendas lejanas), luego
  atenúa lo que quede. Etiqueta directa en la serie mejor que leyenda.
- **Una nota bajo la gráfica es una señal de alarma**: «Máximo de la escala: 166 €. Las líneas verticales marcan…» debe
  estar en el propio gráfico (eje, marcas con su etiqueta al pasar el ratón) o en el «(?)», no en una línea de texto.
- **Barras apiladas de reparto** (dispositivos, redes): una barra por medida y la tabla de porcentajes al lado; no repetir
  la misma información en barra, leyenda y tabla a la vez si con dos basta.
