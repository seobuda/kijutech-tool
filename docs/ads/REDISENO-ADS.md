# Rediseño del módulo Google Ads: guía de diseño y plan por etapas

**Fecha:** 2 dic 2026 · **Rama:** `feature/ads-rediseno` · **Encargo de Enric:** Fase 0 + Fase 1 sin pedir OK dentro del
bloque (solo líneas rojas), con Optmyzr como referencia de UX/UI («nosotros 2, ellos 9»).
**Referencias:** recorrido de Optmyzr (documento «Optmyzr por dentro y propuesta para nuestro módulo»; notas y capturas en
`C:\dev\referencias-kijutech\optmyzr\`, fuera de Git porque llevan datos de clientes) y dossier del módulo.
Nos inspiramos en **cómo resuelven** cada cosa; no copiamos su interfaz, sus textos ni su marca.

---

## 1. Diagnóstico: dónde estamos frente a la referencia

Recorrido de nuestro módulo en producción (2 dic, cuenta real seguida: CentrosDym).

| Área | Nosotros hoy | Referencia | Nota (0-10) nosotros → objetivo |
|---|---|---|---|
| **Uso del ancho** | Columna estrecha centrada; media pantalla vacía; tablas con desplazamiento horizontal | Ancho completo, rejilla de tarjetas, columna derecha de IA y acciones | 2 → 8 |
| **Jerarquía visual** | Todo es texto pequeño del mismo peso; las cifras no destacan | Cifra grande, etiqueta pequeña, comparación en color, mini gráfico | 2 → 8 |
| **Cifras con comparación** | Texto debajo («frente a su línea base…») | Δ% con flecha, verde si es bueno y rojo si es malo, en cada tarjeta | 3 → 9 |
| **Gráficos** | Casi ninguno (solo «Datos») | Gráfico principal, mini gráficos, árbol de causas, barras de segmentos | 1 → 7 |
| **Densidad de tablas** | Celdas de 3-4 líneas de texto | Una cifra por celda, alineada a la derecha; el «por qué» en un panel aparte | 2 → 8 |
| **Detalle por nivel** | Solo campaña | Campaña → grupo → palabra → anuncio → título | 1 → 8 |
| **Explicación** | Explicaciones largas y repartidas | Frase de resultado → lo que encontramos → qué hacer → elementos | 4 → 9 |
| **«¿Por qué?»** | Diagnóstico en pruebas, solo ante caídas | A demanda, en cualquier métrica | 2 → 8 |
| **IA** | Nada visible en Ads | Resumen de 3 viñetas al abrir la cuenta + chat | 0 → 8 |
| **Navegación** | 5 pestañas fijas + 6 sub-pestañas + vistas en pastillas | Menú por tareas, panel de cuenta con todo a la vista | 4 → 8 |
| **Lo que hay detrás** (medición, CRM, landing, cambios ajenos) | Por delante de la referencia | No lo tiene | 8 → 9 (mantener) |

Conclusión: el motor es bueno; la presentación es de nivel 2. El rediseño es sobre todo **estructura, jerarquía, densidad y
explicación**, más los datos que faltan por debajo de la campaña.

## 2. Principios

1. **De un vistazo, luego a fondo.** Primero la cifra y su color; el porqué, a un clic (panel lateral), nunca en la celda.
2. **Cada cifra se compara.** Con el periodo anterior y, si existe, con el objetivo (CPL máximo del Acuerdo). El color dice si
   es bueno o malo, no si sube o baja (un CPL que sube es rojo).
3. **Frases, no reglas.** Todo hallazgo se titula con lo que pasa («2 palabras que convierten pierden cuota por ranking»),
   nunca con un código.
4. **Siempre el mismo orden para explicar:** lo que encontramos (y por qué importa) → qué hacer (a mano en Google Ads, con
   enlace) → los elementos afectados (tabla) → preguntar a la IA.
5. **«No comprobado» nunca es «todo bien»** (se mantiene): si falta un dato, la tarjeta lo dice en gris.
6. **La IA solo habla cuando tiene algo concreto que decir**, con cifras; si no, calla.
7. **Ancho completo** en escritorio; en móvil, una columna (Eury trabaja en escritorio).

## 3. Sistema visual (sobre nuestros tokens de Tailwind y shadcn)

- **Rejilla:** contenido a ancho completo del módulo (`max-w-[1600px]`), 12 columnas, separación 16 px. Ficha de cuenta:
  8 columnas de datos + 4 de «Asistente y qué hacer» (en < 1280 px, la columna derecha baja debajo).
- **Superficies:** fondo de página un tono más oscuro (o más claro en tema claro) que las tarjetas; tarjeta con borde suave,
  radio 8, título 14/600, enlace de acción a la derecha o al pie («Ver tabla completa →»).
- **Rótulos de sección:** mayúsculas pequeñas, 11-12 px, color secundario («RENDIMIENTO», «DIAGNÓSTICO», «SEGMENTOS»).
- **Cifras:** valor 28-32 px/600 con `tabular-nums`; etiqueta 12 px secundaria con icono; Δ% 12 px con flecha ▲▼ en color
  semántico; mini gráfico (sparkline SVG) de 24-28 px de alto.
- **Color semántico:** bien = verde, vigilar = ámbar, mal = rojo, sin dato = gris; un acento (el naranja de la marca) solo para
  la acción principal. Nada de colores decorativos.
- **Tablas:** cabecera fija, filas de 36-40 px, una cifra por celda alineada a la derecha, `tabular-nums`, fila de totales,
  orden por columna, primera columna fija al desplazar, celdas de CPL coloreadas frente al objetivo, CSV. El porqué de una
  fila se abre en panel lateral.
- **Paneles laterales (sheet)** para detalle: hallazgo, «¿por qué?», elemento de tabla. No se cambia de página para explicar.
- **Gráficos** en SVG propio (sin dependencias nuevas): línea doble con dos ejes, sparkline, barras horizontales apiladas,
  árbol de causas, mapa de calor. Accesibles (título y descripción) y en los dos temas.

## 4. Componentes nuevos (en `components/ads/` o `app/(dashboard)/dashboard/ads/_ui/`)

| Componente | Qué es |
|---|---|
| `MetricCard` | Etiqueta + icono, valor grande, Δ% coloreado según si sube es bueno, sparkline, estado «sin dato». Variante con objetivo («CPL 9,22 € · objetivo 12 €») |
| `MetricStrip` | Fila desplazable de `MetricCard` con selector de qué cifras ver |
| `SectionLabel` | Rótulo de sección en mayúsculas pequeñas |
| `Panel` | Tarjeta con título, acción y pie «Ver… →» |
| `DualLineChart` | Dos métricas por día, dos ejes, leyenda, tooltip |
| `Sparkline` | Mini serie |
| `AiBrief` | Resumen de 3 viñetas con cifras en negrita (lo bueno, lo que falla, la acción) + 3 preguntas para seguir; estado «pensando» y aviso de que puede equivocarse |
| `QuickIdeas` | Frases con % («83 % de las palabras tienen QS > 7») en carrusel |
| `Finding` | Frase de resultado + chip de impacto + cuenta/campaña + días abierto |
| `ExplainSheet` | Panel lateral: lo que encontramos · qué hacer (con enlace a Google Ads) · tabla de elementos · preguntar a la IA · respuestas actuales (Ya está arreglado, Lo arreglo yo…) |
| `PerfTable` | Tabla de rendimiento genérica (columnas tipadas: dinero, %, número, estado, QS), con totales, orden, CSV, celda de objetivo |
| `WhyQuestion` | La frase con huecos: «¿Por qué [métrica] cambió en [periodo] frente a [comparación] en [ámbito]?» |
| `CauseTree` | Árbol de causas en SVG (caja = métrica, Δ, antes → después, color) |
| `PushPull` | Listas «qué lo empujó / qué lo tiró» con etiqueta de tipo (campaña, palabra, dispositivo, red) |
| `FilterBar` | Barra fija: cuenta, periodo (7/14/30/90, libre), comparar con, campañas, redes, dispositivos |

## 5. Nueva estructura del módulo

**Ficha de la cuenta** (cabecera fija y `FilterBar` comunes):

| Pestaña | Contenido |
|---|---|
| **Resumen** (nuevo panel) | Izquierda: `MetricStrip` (gasto, conversiones, CPL vs objetivo, CTR, CPC, cuota) · `DualLineChart` · RENDIMIENTO: top campañas/grupos/palabras con «ver tabla completa», mini «¿por qué?» de la métrica principal, cambios recientes (n.º y tipos) · DIAGNÓSTICO: nivel de calidad y componentes, medición, después del clic (CRM, llamadas) · SEGMENTOS: redes y dispositivos. Derecha: `AiBrief` · «Qué hacer hoy» (hallazgos como `Finding`) · ideas rápidas · auditoría (nota y peores puntos) · salud de landing |
| **Rendimiento** (nuevo) | `PerfTable` con selector de nivel: Campañas · Grupos · Palabras clave · Anuncios · Títulos y descripciones; columnas fijas de diagnóstico; clic en fila → `ExplainSheet` con «¿por qué?» de esa fila |
| **¿Por qué?** (nuevo) | `WhyQuestion` + `CauseTree` + `PushPull` + resumen de IA |
| Revisión | Se mantiene (guion de 7 puntos), con el nuevo sistema visual |
| Términos · Planificación · Mes e informe · Acuerdo | Se mantienen; adoptan el sistema visual por etapas |

**Hoy**: pasa a ser la bandeja de «qué hacer hoy» de todas las cuentas (como Express): lista a la izquierda, detalle
(`ExplainSheet` en modo página) a la derecha; contador «revisadas hoy». **Cartera**: tabla densa a ancho completo con salud
(punto de color), hallazgos, CPL vs objetivo, ritmo, cuota y revisión; detalle por cuenta al pasar.

## 6. Datos nuevos (Fase 1)

Descarga diaria agregada por ventana (7/14/30/90 días y periodo anterior), barata en cupo:

- **Grupo de anuncios y palabra clave:** impresiones, clics, coste, conversiones, valor, cuota de impresiones, perdida por
  ranking y por presupuesto, % parte superior y superior absoluta, nivel de calidad y componentes (ya diario), CPC máximo.
- **Anuncio:** impresiones, clics, coste, conversiones, fuerza.
- **Recurso (títulos y descripciones):** impresiones, clics, coste, conversiones, etiqueta.
- Todo «por verificar en v26» hasta pasar la sonda de compatibilidad con la cuenta real (Fase 0).

Tablas nuevas con prefijo `ads_` (migración aditiva) — p. ej. `ads_perf_window` (nivel, id, ventana, métricas jsonb).

## 7. Plan por etapas (un commit por etapa; se puede volver a cualquiera)

| Etapa | Contenido | Despliegue |
|---|---|---|
| E0 | Esta guía | — |
| E1 | Fase 0: sonda de compatibilidad con la cuenta real, informe de qué consultas responden y cuadre de cifras con Google Ads | — |
| E2 | Componentes base del sistema visual (`MetricCard`, `Sparkline`, `Panel`, `SectionLabel`, `FilterBar`, `PerfTable`) con pruebas | — |
| E3 | Nuevo **Resumen** de la ficha con los datos que ya tenemos (sin `AiBrief`) | Tanda 1 |
| E4 | Datos nuevos (consultas, migración aditiva, descarga) por grupo, palabra, anuncio y recurso | — |
| E5 | Pestaña **Rendimiento** | Tanda 2 |
| E6 | **¿Por qué?** a demanda (reutiliza la descomposición del diagnóstico) | — |
| E7 | `AiBrief` y chat experto en la cuenta (capacidad agentChat del núcleo; ficha + Acuerdo como contexto; formato conclusión → cifras → positivos → negativos → advertencia) | Tanda 3 |
| E8 | Formato único de explicación (`Finding` + `ExplainSheet`) en Hoy y en la ficha; Hoy como bandeja | Tanda 4 |
| E9 | Cartera densa a ancho completo | Tanda 4 |

Cada etapa: pruebas, Mapa Visual, revisor de código, ESTADO y documento de sesión. Decisiones con el protocolo de decisión
(3 puntos de vista, alternativas, auditoría de Fable). Columnas, ventanas y colores del CPL: los decide Claude con la
investigación y se ajustan cuando hable el consultor o pruebe Eury.

## 8. Resultado de la Fase 0 (E1, 2 dic 2026)

Sonda de compatibilidad en producción sobre la cuenta real CentrosDym (691-696-8080), API v26: **68 de 70 consultas pasan.**
- `campaign_dates` (variante `start_date`): campo retirado en v26; la variante de respaldo `start_date_time` funciona y la
  sonda la deja como preferida (la descarga ya la usa primero). Sin cambio de código.
- `audit_sitelinks_campaign`: Google exige `campaign.status` en el SELECT → **corregido** (se añaden `campaign.status` y
  `campaign_asset.status`).
- 16 consultas pasan pero no devuelven filas en esta cuenta (cuenta pequeña: sin llamadas, PMax sin términos, etc.): la
  lectura de sus datos queda por comprobar con una cuenta que los tenga.
- La cuenta real ya descarga datos (gasto, leads, CPL, cuota) y aparecen en Cartera y en la ficha.
Pendiente de la Fase 0: cuadrar a mano 3-4 cifras de la ficha con la interfaz de Google Ads (lo hace Enric o Eury en 5 min).
