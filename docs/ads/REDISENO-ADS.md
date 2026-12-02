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

## 9. Cambios tras la auditoría de Fable 5.2 (2 dic 2026) — mandan sobre lo anterior

Veredicto de Fable: con la guía tal cual saldría un 6-7, no un 8-9. Se adopta todo lo siguiente.

**Presentación de cifras (hecho en E2 v2):**
- Solo se colorean los **resultados** (conversiones, CPL, tasa de conversión) y frente a objetivo o ritmo. El **diagnóstico**
  (impresiones, clics, CTR, CPC, cuotas, parte superior, QS) va neutro y se explica con una **lectura** en frase (se reutiliza
  `shareReading` de `lib/ads/share.ts`; las del QS y la tasa, en reglas puras sin IA).
- Ratios y cuotas se comparan en **puntos**; cada métrica tiene **base mínima** y **umbral de ruido** («dentro de lo normal»);
  sin comparación si el periodo tiene días sin datos o en curso (`withheld`). Periodos cerrados y maduros por defecto; el
  tramo inmaduro del mini gráfico, punteado.
- Se reutiliza lo que el módulo ya tenía bien: CSV seguro (`datos-csv.ts`, neutraliza fórmulas), cuotas con los centinelas
  de Google (`formatShare`), estados del CPL (`cpl-display.ts`: «sin leads · X € gastados» es lo peor, no un «—»).
- El color nunca es la única señal (flecha, signo o texto). Enlaces con `text-brand` (en oscuro `text-primary` es casi blanco).
- `PerfTable` con columnas **declarativas** (se usa desde páginas de servidor), primera celda enlazable (teclado), tope de 200
  filas + «ver todas», totales de ratios recalculados (nunca sumados). Se quita el `DualLineChart`: se reutiliza `DailyChart`.

**Estructura (sustituye a §5):**
- Pestañas de la cuenta: **Resumen** (Estado · Revisión) · **Rendimiento** (absorbe Datos como «por días/horas» y Términos
  como nivel) · Planificación · Mes · Acuerdo. Menos pestañas, no más.
- «¿Por qué?» **no es pestaña**: es un enlace junto a cada variación y cada fila, con la pregunta ya rellena (una pestaña en
  blanco es un lienzo de experto; Eury necesita la pregunta hecha).
- **«Qué hacer» arriba** (no en una columna derecha que cae al final en un portátil); contenedor ancho propio de Ads sin tocar
  `PageContainer`; consultas de contenedor en vez de puntos de corte de ventana.
- **Ritmo del mes** (gasto frente a presupuesto y proyección) en la tira de cifras: es la comprobación diaria número uno.
- Fuera: carrusel de «ideas rápidas» (vanidad sin acción) y rachas o «revisadas hoy» (incentivan descartar) → «quedan N · al día».
- **Cerrar el ciclo**: «Lo arreglo yo» se comprueba después contra el historial de cambios («visto en el historial» / «no
  vemos el cambio»); cambios marcados sobre el gráfico diario; enlaces profundos al elemento en Google Ads.
- Estado en la URL (periodo, comparación, nivel, orden, fila abierta `?fila=`), también al cambiar de pestaña.
- Textos propios, no calcados de Optmyzr (nada de «Lo que encontramos», «qué lo empujó / qué lo tiró», «Ideas rápidas»,
  rótulos PERSPECTIVAS/SEGMENTOS): «Qué pasa · Por qué importa · Qué hacer · Dónde»; «Lo que más ayudó / Lo que más restó».

**Estados (nuevo, obligatorio en cada panel):** esqueleto con su forma (`Suspense` por panel), error por panel sin tumbar la
página, y cinco vacíos distintos: sin dato · no comprobado · no aplica (PMax) · aún no descargado · cuenta nueva.
Panel lateral sobre `Dialog` de radix (ya instalado), a pantalla completa en móvil (los avisos llegan por Telegram).

**Datos nuevos (sustituye a §6):** hechos diarios tipados (`ads_daily_ad_group`, `ads_daily_keyword`, `ads_daily_ad`, solo
filas con impresiones, descarga incremental de pocos días, 1 consulta por nivel), tabla de dimensión (texto, concordancia,
estado; el id de criterio solo es único dentro del grupo), ventana solo para lo no sumable (cuotas, parte superior, como
`ads_campaign_share`), nada de jsonb para métricas que se ordenan. Clase de cupo propia con tope; 90 días a demanda como
«fondo». A la sonda, al simulado y al repaso de conversiones tardías. Límites de la API a verificar con la sonda: perdida por
presupuesto solo existe por campaña; métricas por recurso no sumables; QS nulo con pocas impresiones; cuota por palabra nula en
cuentas pequeñas (diseñar ese «—» con su explicación). PMax: nivel «grupos de recursos» y estado «no aplica».

**IA:** el resumen de 3 frases se calcula por reglas (`brief-rules.ts`, hecho); la IA queda para el chat, solo cita cifras ya
calculadas, y si algún día resume, una vez al día tras la descarga, modelo pequeño y caché (presupuesto de IA 80 $/mes).

**Pruebas:** las pruebas de pantallas del despliegue no cubren rutas dinámicas: se añade humo de la ficha (cuenta simulada ×
3 roles × con datos / sin datos nuevos / PMax). Cada pestaña nueva actualiza `ads-ux-navegacion`, `ads-ficha`, `ads-ux-vistas`
y las migas.

**Nuevo orden de etapas** (sustituye a §7):

| Etapa | Contenido | Despliegue |
|---|---|---|
| E0-E2 | Guía, Fase 0 (68/70), sistema visual v2 | hecho |
| E3 | Resumen nuevo: «Qué hacer» arriba (`Finding` + `ExplainSheet` con «Qué pasa · Por qué importa · Qué hacer · Dónde»), tira con ritmo, resumen del periodo por reglas, gráfico diario con cambios marcados, campañas con lectura | Tanda 1 (antes, cuadrar 3-4 cifras con Google Ads) |
| E4 | «¿Por qué?» a nivel de campaña con los datos que ya tenemos (sin cupo nuevo) | — |
| E5 | Hoy como bandeja, conservando sus vistas y su lógica | Tanda 2 |
| E6 | Datos nuevos por grupo, palabra, anuncio (migración aditiva) | — |
| E7 | Rendimiento (con Datos y Términos dentro) y «¿Por qué?» por palabra, dispositivo y red | Tanda 3 |
| E8 | Cartera densa | Tanda 4 |
| E9 | Chat experto | Tanda 5 |

## 10. E9 · Chat experto: propuesta (protocolo de decisión, 2 dic 2026)

**Objetivo final:** que Eury (y Enric) pregunten a la cuenta en lenguaje natural («¿por qué ha subido el CPL esta semana?»,
«¿qué palabra pauso?») y reciban la respuesta de un experto que **solo cita cifras ya calculadas por el código**, con el
formato conclusión → cifras → lo que ayuda → lo que resta → advertencia. Nunca escribe en Google Ads.

**Tres puntos de vista:**
- *Arquitecto:* reutilizar la capacidad `agentChat` del núcleo (la usa el Jefe SEO, `lib/seo/jefe-actions.ts`): hilo por
  cuenta `ads:<accountId>` fijado por el servidor, historial, cola y tope ya hechos. El módulo Ads solo publica herramientas
  de lectura en el registro del núcleo (como `ads_preguntar_cuenta`, `lib/ads/plan-tool.ts`) y el módulo Agentes declara el
  agente por nombre (como `jefe_seo`); ningún módulo importa a otro.
- *Especialista de Google Ads:* las preguntas de Eury son de diagnóstico; las respuestas buenas ya existen en el código
  (`whyExplain`, `periodBrief`, `FINDING_GUIDE`, `perfView`). El modelo debe usar esas piezas, no recalcular ni inventar
  causas, y decir «no se puede saber con estos datos» cuando toque (umbral de ruido, días sin datos, consultas sin verificar).
- *Seguridad y costes:* solo herramientas de lectura acotadas a la cuenta del hilo (el modelo no puede pedir otra cuenta);
  tope mensual compartido con el de IA de Google Ads (`aiMonthlyCapUsd`, 25 $), comprobado antes de enviar; permiso `edit`
  (Eury es editora; un lector no gasta IA); cifras de cuentas simuladas marcadas como tales.

**Alternativas:**

| Alternativa | Coste | Riesgo | Esfuerzo | Qué se pierde |
|---|---|---|---|---|
| A · No hacer chat (las reglas ya explican: «En pocas palabras», «¿por qué?», guía de cada hallazgo) | 0 $ | nulo | 0 | las preguntas libres; el «experto que explica» se queda en lo previsto |
| B · Usar lo que ya hay: el agente principal por Telegram con `ads_preguntar_cuenta` | ~0 | bajo | mínimo | sin contexto de pantalla; la herramienta solo trae la revisión de planificación; Eury trabaja en la web |
| C · **Propuesta:** panel «Pregunta al experto» en el Resumen de la cuenta sobre `agentChat`, agente `experto_ads` con 4 herramientas de lectura nuevas (resumen del periodo, «¿por qué?», rendimiento por nivel, hallazgos abiertos con su guía) + `ads_preguntar_cuenta` + `buscar_conocimiento` | ~0,05-0,15 $ por pregunta (Sonnet 5.5) | medio (alucinación acotada por herramientas y formato) | 1 etapa | — |
| D · Llamada directa a `callAI` por pregunta, sin agente | similar | más alto (sin historial ni herramientas: hay que meter todo en el prompt) | similar | reutilización, historial, cola |

**Hipótesis:** C con Sonnet 5.5 (no Opus: la tarea es explicar cifras ya calculadas, no planificar; menos coste y latencia),
máximo 4.000 tokens de salida, solo lectura, permiso `edit`, tope de IA de Ads y prompt con examen antes de activarse
(regla de CLAUDE.md). Apagado por defecto hasta pasar el examen, como el redactor de anuncios (`drafterGate`).

**Cuestionada tres veces:**
1. *¿Cumple el objetivo final?* Sí si el modelo no puede salirse de las cifras: las herramientas devuelven texto con fecha y
   periodo explícitos, y el examen comprueba que no inventa cifras ni causas.
2. *¿Coste oculto a semanas vista?* El historial del hilo crece y encarece cada turno: limitar el historial que se envía
   (lo hace `agentChat`) y el tope mensual corta. Mantener el examen cuando cambien las herramientas.
3. *¿Hay algo que ya tenemos y no usamos?* Sí: `ads_preguntar_cuenta` y `buscar_conocimiento`; se reutilizan. Y las reglas
   (A) siguen siendo lo primero que se ve: el chat es para lo que no cubren.

### 10.1 Auditoría Opus 5.5 (esfuerzo alto) y decisión revisada

**Veredicto de la auditoría: volver al paso 1.** Fallos graves de C, comprobados en el código:
- **G1 · El tope no ve el gasto del chat.** El agente apunta `agt_<clave>` (`lib/agentes/engine.ts`) y
  `adsAiSpentThisMonth` solo suma lo que empieza por `ads_` (`lib/ads/term-ai.ts`). Si se arregla, unas 100 preguntas al
  mes pueden agotar los 25 $ y apagar el juez de términos, que es el que protege el dinero del cliente.
- **G2 · El modelo sí podría pedir otra cuenta.** `ads_preguntar_cuenta` recibe la cuenta libre y, si no la encuentra,
  lista todas las cuentas.
- **G3 · El examen no encaja con un agente.** Las instrucciones viven en `agt_agents` sin versión, un admin las edita sin
  examen, y examinar el bucle exigiría importar Agentes desde Ads (prohibido) o tocar el núcleo.
- **G4 · D se descartó sin motivo comprobable.** Para una cuenta, «todo» es un paquete acotado que ya calcula el código.

Además (medios): salidas cortadas en silencio (30.000 caracteres; `perfView` sin límite), mezcla de periodos, inyección de
instrucciones por nombres de campaña y palabra, correos en las líneas de hallazgos, el simulado gastando dinero real, el
`maxTokens` de 4.000 que el motor sube a 4.096, y un coste por pregunta de 0,05-0,30 $, no de 0,05-0,15 $.

**Decisión revisada (hipótesis nueva): D′, sin agente.**
- **Llamada directa** con un prompt en `ai_prompts` (`ads_experto`, sembrado por migración aditiva), función
  `ads_experto_chat`: cuenta en el tope de IA de Ads porque empieza por `ads_`.
- **Puerta** con el mismo patrón que `drafterGate`: el prompt activo y su examen aprobado (`registerPromptEvalSuite`) para
  la versión vigente. El chat no puede pasar del **50 % del tope** para no dejar sin margen al juez de términos y al
  redactor, y hay un límite de preguntas por persona y día. En simulado responde una plantilla, sin gasto.
- **Paquete de entrada** calculado por el código para la cuenta de la pantalla (nunca la elige el modelo), siempre con
  cabecera «Periodo del X al Y · datos hasta Z»:
  - el resumen del periodo (`periodBrief`);
  - el «¿por qué?» de conversiones y CPL (`whyExplain`);
  - las 10 primeras y las 10 últimas de cada nivel, con «N de M» (`perfView`);
  - los hallazgos abiertos con su guía, sin correos.

  Los nombres van marcados como `<<<DATO NO FIABLE … FIN>>>`.
- **Comprobación de cifras por código después de responder** (como `checkDraft`): cada número de la respuesta tiene que
  estar en el paquete. Si no está, la respuesta se marca «sin verificar» o se rehace una vez.
- **Sin «¿qué pauso?» libre:** el chat explica lo que dicen las reglas y los hallazgos. Las candidatas a pausar salen de
  una regla con umbral de ruido o no se ofrecen.
- **Historial:** las últimas preguntas y respuestas de cada cuenta en una tabla `ads_*` (aditiva). Se envían como mucho las
  3 últimas.
- **Lo que se pierde frente a C:** explorar libremente fuera del paquete (se cubre con un parámetro de nivel y orden) y la
  conversación larga. **Lo que se gana:** un tope real, un examen real, una cuenta fija, cifras comprobadas y ningún módulo
  importando a otro.

**Sin verificar:** si Sonnet 5.5 piensa dentro de `max_tokens`, sus precios reales (solo la tabla de reserva de
`lib/ai/gateway.ts`) y el gasto de IA de Ads de este mes. Antes de dar el coste por pregunta, medirlo con 10 preguntas
reales.

**Siguiente paso del protocolo:** auditar D′ con la misma vara antes de construir (paso 4), porque añade una migración
(prompt y tabla de historial) y un gasto de IA nuevo.

### 10.2 Segunda auditoría Opus (de D′): «construir D′ con cambios»

**Cambios obligatorios si se construye D′:**
1. **Cifras por referencia, no por «bolsa de números».** El paquete numera cada cifra con su etiqueta
   (`[c12] CPL de la cuenta · 30 días cerrados · 23,50 €`) y el modelo escribe `{c12}`; el código pone el valor. Un dígito
   fuera de una referencia marca la respuesta «sin verificar». Los nombres también van por referencia (`{n3}`): eso corta la
   inyección y los enlaces.
2. **Diferencias y porcentajes ya calculados** en el paquete: el modelo no calcula.
3. **`lib/ads/expert-package.ts`** puro y probado, que saque la lógica de `porque/page.tsx` y `resumen-top.tsx` (hueco de
   días, «mixed», `withheld`), para no tener dos verdades. Cada bloque lleva su propio periodo y lo que falta dice por qué.
4. **Planificación en el paquete** (`planView`: candidatas con umbral). Sin regla, «¿qué pauso?» se niega.
5. **Sin esperar dentro de la acción:** guardar la pregunta como pendiente, lanzar la llamada sin esperar (patrón
   `startPromptEval`) y que la pantalla consulte. Tabla `ads_*` de preguntas, necesaria para el límite por persona, el
   «sin verificar» y la recarga, con purga. No se reenvía el historial.
6. **Puerta** con candado por usuario y las preguntas pendientes contadas. El chat usa como mucho el 50 % del tope. El
   examen se ata a la versión del paquete.
7. **Llamada** con `effort: 'low'` y `maxTokens` explícito. Correos fuera antes de montar el paquete, porque
   `ai_jobs.input` guarda la entrada.

**Directiva de IA (CLAUDE.md), a decidir con Enric antes de construir:**
- **Modelo:** explicar cifras ya calculadas es seleccionar y redactar, no planificar. Probablemente basta **Haiku 5.5**
  (unos 0,002 $ por pregunta frente a 0,03-0,06 $ con Sonnet, con precios de reserva sin verificar), y es más rápido.
  Propuesta: examinar con los dos y quedarse con Haiku si pasa las mismas comprobaciones críticas.
- **Alternativa nueva, un enrutador:** Haiku solo clasifica la pregunta («¿por qué cambia el CPL?», «palabras que gastan
  sin convertir»…) y el código abre la vista o la regla que ya existe («¿por qué?», Rendimiento ordenado, planificación).
  No inventa cifras y cuesta casi nada. D′ queda para lo que el enrutador no reconozca. Propuesta: enrutador primero (v1) y
  D′ después, con las preguntas reales de Eury registradas.

**Estado:** E9 en espera de esa decisión. Lo demás del rediseño (E0-E8) está construido.

### 10.3 Decisión de Enric (2 dic): vistas prediseñadas + «Pregunta a la IA» en cada sección

**Idea de Enric:** el código calcula vistas prediseñadas (sin IA) y un modelo barato, pero el adecuado, las explica en
lenguaje natural; el chat queda aislado a la cuenta abierta. Y no solo un chat suelto: un botón **«Pregunta a la IA»** en
cada sección, con preguntas preestablecidas de esa sección y texto libre.

**Diseño (un solo motor, muchas entradas):**
- **Catálogo de preguntas** (`lib/ads/expert-questions.ts`, puro): cada pregunta tiene id, texto, secciones donde se ofrece
  y la vista que la responde. Ejemplos: Resumen → «¿por qué cambió el CPL?»; Rendimiento → «¿qué palabras gastan sin
  convertir?», «¿qué grupo va peor?»; Términos → «¿qué negativizo?»; Hoy → «¿qué es lo más urgente?»; Cartera →
  «¿qué cuenta necesita atención?».
- **Contexto de la sección:** el botón manda la sección, el periodo y la fila elegida (una campaña, una palabra). El
  servidor valida cuenta, empresa y permiso; el contexto solo acota, nunca elige datos de otra cuenta.
- **Pregunta preestablecida:** va directa a su vista, sin clasificar (una llamada menos). **Texto libre:** Haiku elige entre
  las vistas de esa sección primero (menos candidatas, más acierto) y, si no encaja, entre todas; si nada encaja, «todavía
  no sé responder eso» y queda registrada.
- **Paquete y redacción:** según §10.2 (cifras por referencia `{cN}`, nombres `{nN}` marcados como dato, diferencias ya
  calculadas, sin correos, cada bloque con su periodo).
- **Una misma conversación por cuenta:** lo preguntado desde cualquier sección queda en el historial de la cuenta (tabla
  `ads_*`), y la caja de chat general de la ficha lo enseña entero.
- **Coste y tope:** el de §10.2 (50 % del tope de IA de Ads, límite por persona y día, examen atado a la versión del
  paquete; Haiku si pasa el examen, Sonnet solo para redactar si no).

**Etapas:** E9a catálogo + paquetes + motor (sin IA, con plantilla en simulado) · E9b llamada, comprobación de cifras,
tabla de preguntas y examen · E9c botón por sección + chat de la ficha · E9d registro de no respondidas para crear vistas.

### 10.4 Lista aprobada por Enric (3 dic): bloques 1-4

Enric aprobó toda la lista de pendientes («dale a todo para avanzar»). Notas de diseño de lo que no es obvio:
- **«Qué hacer» con formato único y panel lateral (E3, segunda parte):** el formato «Qué pasa · Dónde y con qué cifras ·
  Por qué importa · Qué hacer» ya está en la tarjeta de cada hallazgo (E4, `lib/ads/finding-guide.ts`). El panel lateral
  (`ExplainSheet`) lo sustituyeron dos decisiones posteriores: la tarjeta que se despliega en su sitio (piloto PA-PRES-01) y
  Hoy como bandeja con la lista a la izquierda (E5). Preguntar a la IA sobre un aviso: «✦ Preguntar» de cada tarjeta. No se
  construye otro panel.
- **«¿Por qué?» por dispositivo y red y por palabra:** dispositivo y red solo existían como totales de 90 días (auditoría), así
  que no se podían comparar dos periodos. Tabla nueva `ads_daily_segment` (campaña × dispositivo × red por día, migración
  0101), una consulta más en la pasada de mediodía, 92 días la primera vez para poder comparar 30 contra 30 ya. Por palabra
  se usa `ads_daily_keyword` (E6): solo hay datos desde su primera descarga, así que hasta tener los dos periodos enteros la
  página dice desde cuándo hay datos. Misma regla de «qué sumó y qué restó» que por campaña (`whyMovers`).
- **«¿Por qué?» sin los 2 días inmaduros:** los dos periodos acaban 3 días antes de hoy; los enlaces a Datos usan las mismas
  fechas.
