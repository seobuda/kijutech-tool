# Segundo recorrido de la herramienta de referencia (4 dic 2026) y plan del panel de la cuenta

Enric pidió (3 dic, noche) volver a mirar la herramienta de referencia (Optmyzr, solo mirando, sin tocar nada) y acercar
nuestro Resumen de la cuenta a su panel: tarjetas, orden y estructura. Este documento es lo observado y lo que se construye.
No se copian textos ni marcas: se toma la estructura y se hace con nuestros datos y nuestro sistema visual.

## 1. Lo observado

### Tablero de todas las cuentas
Tabla densa, una fila por cuenta: salud (punto de color), sugerencias, puntuación de auditoría, alertas, tareas, presupuesto
objetivo, coste, impresiones, clics, CPC, nivel de calidad, conversiones, coste por conversión y ROAS. Fila de totales,
rango de fechas, comparar con y vistas guardadas. **Nuestra Cartera ya cubre esto** (salud, hallazgos, auditoría, ritmo,
CPL); nos faltan como columnas el nivel de calidad medio y las impresiones y clics.

### Panel de una cuenta (su pantalla principal)
Dos columnas: izquierda ancha (dos tercios) y derecha estrecha (un tercio). Arriba, un filtro «campañas incluidas:
habilitadas y pausadas» y el rango de fechas.

**Columna izquierda, de arriba abajo:**
1. **Tira de cifras:** 11 tarjetas en una fila con desplazamiento (impresiones, clics, coste, CPC, CTR, conversiones, tasa
   de conversión, coste por conversión, valor, ROAS…), cada una con su cambio frente al periodo anterior y un mini gráfico.
2. **Comparación de métricas:** gráfico de dos líneas con dos cifras elegibles (dos ejes).
3. **Bloque «perspectivas»**, cuatro tarjetas en rejilla de dos columnas:
   - elementos principales (campañas, grupos o palabras por una cifra, con barra y «ver tabla completa»);
   - nivel de calidad de la cuenta (número grande y sus tres componentes: CTR esperado, relevancia del anuncio y experiencia
     de la página de destino, con color por tramo);
   - reparto de canales de PMax;
   - gasto proyectado frente al presupuesto objetivo del mes.
4. **Bloque «rendimiento»**, cuatro tarjetas:
   - cambio de rendimiento (cada campaña con su cifra y su % de cambio);
   - «investigador»: la cifra elegida arriba y, debajo, los factores que la explican con su cambio (un árbol pequeño);
   - informes;
   - historial de cambios (número grande de cambios en 30 días y las tres categorías principales).
5. **Bloque «competidores»** (subastas y referencias del sector).
6. **Bloque «segmentos»:** redes y dispositivos, cada uno con dos barras apiladas (coste e impresiones) y su leyenda.

**Columna derecha, de arriba abajo:**
1. Asistente de IA: tres frases de resumen y tres preguntas rápidas.
2. Alertas.
3. Puntuación de auditoría (nota sobre 100 y la nota de cada categoría).
4. Optimizaciones exprés (lista de acciones con su recuento).
5. Recomendaciones de Google (porcentaje de optimización).
6. Salud de las páginas de destino (cuántas URL tienen problemas de cuántas comprobadas).
7. Ideas rápidas (un dato cada vez, con un gráfico pequeño: «solo 1 de 8 palabras activas ha convertido»).

### Pestaña de presupuesto
Tira de resumen (objetivo, gastado, restante, proyección, ritmo), proyección del gasto, reparto por tipo de campaña, día de
la semana y gasto objetivo frente a real por meses. Nuestro «Mes e informe» cubre el cierre; no se toca en esta tanda.

## 2. Lo que ya teníamos y lo que falta en nuestro Resumen

| De la referencia | Nuestro Resumen hoy | Qué se hace |
|---|---|---|
| Asistente con tres frases | «En pocas palabras» (por reglas) y «Pregunta a la IA» | Se queda arriba |
| Alertas | «Vigilancia de la cuenta» con donut | Se queda arriba, a la derecha |
| Tira de cifras | 6 tarjetas | Se añaden clics y CPC (8) |
| Gráfico de dos líneas | «Día a día» (una cifra y su periodo anterior) | Se queda |
| Elementos principales | Tabla de campañas (abajo) | Tarjeta nueva: palabras clave que más gastan |
| Nivel de calidad y componentes | No estaba en el Resumen | Tarjeta nueva |
| Gasto proyectado | Solo una nota en la tarjeta de gasto | Tarjeta nueva: ritmo del mes |
| Cambio de rendimiento | Página «¿por qué?» aparte | Tarjeta nueva: campañas con su cambio |
| Investigador | Página «¿por qué?» aparte | Tarjeta nueva: mini «¿por qué?» con enlace |
| Historial de cambios | Solo en Revisión | Tarjeta nueva: número y tipos |
| Redes y dispositivos | Nivel de Rendimiento (desde el 3 dic) | Tarjeta nueva con barras apiladas |
| Puntuación de auditoría | Solo en Revisión | Tarjeta nueva: nota y peores puntos |
| Salud de páginas de destino | Solo como regla | Tarjeta nueva |
| Ideas rápidas | No existía | Tarjeta nueva, por reglas (sin IA) |
| Recomendaciones de Google | Solo como control de la auditoría («Recomendaciones de Google, cribadas») | Tarjeta nueva (segunda tanda, 4 dic): nivel de optimización y pendientes cribadas |
| Canales de PMax | El detalle por red ya se descargaba (Rendimiento → «Dispositivos y redes»), sin filtrar por tipo de campaña | Tarjeta nueva (segunda tanda, 4 dic): reparto por red de las campañas de Máximo rendimiento |
| Competidores | No se descargan | Fuera de esta tanda (necesitan consultas nuevas) |

## 3. Decisiones
- **Sin datos nuevos ni IA:** todo sale de lo que ya se descarga. Lo que la cuenta no tenga se dice en la tarjeta («aún sin
  datos»), nunca se inventa ni se enseña un cero falso.
- **Cada tarjeta carga aislada:** si una falla, las demás se pintan.
- **Rótulos propios** para los bloques (no los de la referencia): «Dónde se va el dinero», «Qué ha cambiado» y «Por
  dispositivo y red».
- **Segunda tanda (4 dic): recomendaciones de Google y canales de Máximo rendimiento**, también sin consultas nuevas, sin
  migración y sin IA. La primera tanda las dio por «no se descargan», y no era así:
  - *Recomendaciones de Google* (columna derecha, después de la auditoría). Sale de la fuente «recomendaciones» que la
    auditoría ya guarda cada 7 días (`ads_audit_data`). Enseña el nivel de optimización en grande y, siempre a la vista, que
    mide cuánto se siguen las recomendaciones de Google y no si la cuenta va bien; por eso no lleva verde ni rojo. Las
    pendientes se criban con la MISMA regla del control de la auditoría (`recGroup`, `REC_USEFUL` y `REC_SPEND` en
    `lib/ads/audit-rules.ts`): higiene útil, sirven sobre todo al gasto y otras, con recuento por tipo y nombre en
    castellano (`REC_LABEL`; un tipo sin traducción se enseña con su código). Es la última foto semanal: no depende del
    periodo, y lo dice. Si la última descarga falló, «no comprobado» (nunca un 0 %); la foto con más de 10 días se avisa.
  - *Canales de Máximo rendimiento* (bloque «Por dispositivo y red», a todo el ancho). Sale del detalle día × campaña ×
    dispositivo × red (`ads_daily_segment`) de las campañas `PERFORMANCE_MAX`, en el periodo del panel: gasto, impresiones
    y conversiones por red. Mismas reglas de honestidad que el control «Redes de Performance Max»: si Google da como
    «mixto» el 90 % o más (`PMAX_MIXED_SHARE`, compartido), se dice que no separa las redes y no se pinta reparto; una red
    que la herramienta no reconoce va en un tramo gris propio y en una lista con su código, sin sumarse a Display ni a
    Búsqueda. Si la cuenta no tiene campañas de Máximo rendimiento, una sola línea en vez de una tarjeta vacía.
- **La regla «una vista, una pregunta»** sigue en Revisión, Términos, Mes y Planificación. El Resumen pasa a ser, por
  petición expresa de Enric, un panel denso como el de la referencia: la pregunta es «¿cómo está esta cuenta?» y las tarjetas
  son piezas de esa respuesta, con enlace a su pantalla de detalle.
