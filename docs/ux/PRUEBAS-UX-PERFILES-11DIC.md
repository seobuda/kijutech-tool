# Pruebas de usabilidad con 12 perfiles simulados — bloque C (noche del 10 al 11 dic 2026)

> **Informe SIMULADO.** Lo hace un agente de IA (Opus 5.5, `claude-opus-5-5`) que navega la app de verdad; no hay
> personas reales. Sigue el protocolo de `docs/ux/INVESTIGACION-UX-PERFILES-SIMULADOS.md` (§1.4, §5). Lo **medido** con
> instrumento manda; lo **observado** en el recorrido es indicio; lo **declarado** por el perfil es siempre hipótesis.

## 1. Entorno

- App aislada `kijutech_ux` en `http://127.0.0.1:3100`, copia de la base (`kijutech_ux`), sin Telegram, ClickUp ni
  integraciones. Código de la rama `feature/agencia-autonoma` (commit `f412e923`).
- Usuario: el de pruebas de desarrollo (credenciales en `.env`, no se repiten aquí). **Rol: `editor`** del tenant
  Kijutech. No está enlazado a ninguna ficha del equipo. No se cambiaron roles.
- Navegador: Chrome con la extensión Claude in Chrome. La ventana principal está maximizada (3414 × 1271 px CSS, DPR 1,5)
  y `resize_window` no la cambia. Para medir anchos (1280, 640 = zoom 200 % de 1280, 390, 320) se abrió una **ventana
  emergente de la misma app** (con un clic real) y se redimensionó con `window.resizeTo`; las mediciones se hacen sobre su
  DOM. La app prohíbe iframes (`X-Frame-Options: DENY`), por eso no se usó un iframe. Las capturas solo pueden ser de la
  pestaña principal (ancho grande), no de la emergente.
- Instrumento propio (JavaScript en la página, mismo código para todas las pantallas):
  - **Contraste** WCAG 1.4.3: color de texto y fondo calculados (los `oklch` de Tailwind se convierten a sRGB con un
    canvas), fondos semitransparentes compuestos hacia arriba; umbral 4,5:1 (3:1 para texto grande). No detecta texto
    sobre imágenes o degradados (se marca `bgImg`).
  - **Tamaño de objetivo** WCAG 2.5.8: `getBoundingClientRect` de todo control visible < 24 px en alto o ancho, salvo
    enlaces dentro de una frase. No aplica la excepción por espaciado (puede sobrecontar: se indica).
  - **Nombre accesible** (4.1.2 / 1.1.1), **campos sin etiqueta** (3.3.2, 1.3.1), **botones solo con icono**.
  - **Reflow** 1.4.10: `scrollWidth` del documento frente al ancho de la ventana a 320 px.
  - **Tamaño de letra**: elementos de texto por debajo de 12, 14 y 16 px (16 px ≈ 12 pt, umbral de P3).
- Límite de método (declarado): el protocolo pide **3 pasadas por perfil y tarea** (§1.4.5). Por tiempo y contexto se hizo
  **1 pasada por perfil y tarea**; por eso un hallazgo **observado** solo pasa a APLICAR si aparece en **2 o más perfiles**
  (§5.4 b) o es medido (§5.4 a). Tampoco hay juez independiente todavía (§1.4.8): queda pendiente pasar este documento a
  un modelo distinto (Fable o Sonnet) para buscar falsos positivos.

## 2. Inventario (menú visible para el rol editor)

Barra lateral: Inicio · Mis tareas · Clientes (Fichas, Encargos, Rendimiento web, Estrategia, Proyectos SEO, Google Ads,
Banco de preguntas, Webs gestionadas) · Equipo (Organigrama, Tareas y jornada) · Conocimiento · Mi cuenta. Buscador
`Ctrl K` y botón «Nuevo».

**No accesibles con este rol** (redirigen a Inicio sin mensaje): Para ti (`/dashboard/para-ti`), Agentes de IA y todo
`/dashboard/agentes/*` (Aprobaciones, Calidad, Aprendizaje, Objetivos). Son `adminOnly` en `components/app-shell/nav.ts`.

**Datos de la copia que limitan las tareas** (no son fallos de la app, pero cambian lo que se pudo probar):
- ClickUp no está conectado en la copia: **Bloc de notas, Nuevo encargo y Equipo → Tareas y jornada** solo muestran
  «Todavía no has conectado ClickUp». No se pudo probar el autoguardado del Bloc ni crear un encargo.
- El usuario no está enlazado a una ficha del equipo: **Inicio y Mis tareas** salen casi vacíos.
- La base de **Conocimiento** no tiene entradas publicadas; los **proyectos SEO** no tienen Search Console ni datos.
- Google Ads está en **modo simulado** (5 cuentas «SIM · …»): sí hay datos para probar Hoy, Cartera y ficha de cuenta.

## 3. Medidas con instrumento (capa «medida»)

Pantallas medidas (15): Inicio, Mis tareas, Bloc, Equipo hoy, Encargos, Nuevo encargo, Clientes, ficha de cliente,
Conocimiento, Ads Hoy, Ads Cartera, ficha de cuenta Ads, Proyectos SEO, Webs gestionadas, Ayuda. Anchos: 1280, 398
(móvil) y 328 px (el mínimo que Chrome deja a una ventana; equivale a un zoom de ~390 % sobre 1280).

### 3.1 Contraste (WCAG 1.4.3, AA, 4,5:1)

| Elemento | Dónde | Medida | Elementos |
|---|---|---|---|
| Botón principal naranja, texto blanco 14 px / 500 (`Nuevo`, `Nuevo cliente`, `Siguiente` de la guía, `Nuevo encargo`) | barra lateral y cabeceras de **todas** las pantallas | **3,10:1** (blanco sobre `rgb(243,103,23)`) | 1-3 por pantalla |
| Enlace o texto naranja sobre blanco/gris claro (`Abrir tarea`, `Ver la Cartera`, `Ver «Por hacer»`, `Nuevo con IA`, `Preguntar`, `No comparar`) | Encargos (42 × `Abrir tarea`), Ads Hoy, Cartera, ficha de cuenta, Clientes | **2,97-3,10:1**; `Pregunta a la IA` 2,82:1; `Rendimiento`/`Preguntar` en Cartera 2,77:1 (12 px) | 42 en Encargos; 10-14 en Ads |
| Texto gris atenuado 12-14 px (`Sin cliente`, `—`) | Encargos | **2,97:1** | 51 |
| Insignia verde `Activo` / `Activa` 12 px | Clientes (53), ficha de cuenta | **3,33:1** | 53 |
| Rótulos de sección de la barra (`ESPACIOS`, `CUENTA`) 11 px, gris al 80 % | todas | **3,43:1** | 2 |
| Texto ámbar 12 px (`gravedad`, avisos) | Ads Hoy | 3,83:1 | 8 |

Totales de elementos de texto por debajo del umbral: Encargos 185 de 532, Clientes 60 de 592, ficha de cuenta Ads 45
de 460, Cartera 23, Ads Hoy 21; en el resto, 4-10 (los comunes de la barra). Falso positivo descartado: la «K» del logo
(texto sobre degradado, 1,04:1 calculado sin el degradado).

### 3.2 Tamaño de objetivo (WCAG 2.5.8, AA, 24 × 24 px, con la excepción de espaciado aplicada)

| Pantalla | Fallos reales (tras excepción) | Ejemplos |
|---|---|---|
| Ads Hoy | 8 (1280) · 13 (398) | `Abrir el hallazgo` 89 × 16 junto a `Ver estos datos` 85 × 16; nombres de cuenta en «Salud de la cartera» 131-143 × 15 apilados |
| Ads Cartera | 5 | `Rendimiento` 69 × 15 junto a `Preguntar` |
| Ficha de cuenta Ads | 10 | `Abrir el hallazgo` / `Ver estos datos` 16 px de alto |
| Resto (Clientes, ficha, Encargos, Inicio, Ayuda, Webs, SEO) | 0 | — |

Los botones de ayuda «?» miden 20 × 20 pero cumplen por espaciado. Ningún objetivo de las pantallas de Operaciones,
Clientes o Webs falla.

### 3.3 Reflow (WCAG 1.4.10, AA) a 328 px

| Pantalla | `scrollWidth` / ancho | Causa medida |
|---|---|---|
| **Ads Cartera** | **1845 / 328** | la tabla de 18 columnas (1840 px) desborda la página entera aunque su contenedor tiene `overflow-x:auto`; **también a 1280 px** (`scrollWidth` 2117): a ancho de portátil la página completa se desplaza en horizontal |
| Ads Hoy | 387 / 328 | barra de pestañas `Hoy · Cartera · Leads · Aprendizaje` (llega a 399 px) |
| Ficha de cuenta Ads | 387 / 328 | pestañas `… Aprendizaje · Términos` (432 px) |
| Proyectos SEO | 359 / 328 | subnavegación `Fichas · … · Proyectos SEO` (532 px) |
| Las otras 11 | sin desbordamiento | — |

Las tablas de Encargos (1303 px) y de la ficha de cuenta se desplazan dentro de su contenedor sin desbordar la página
(permitido para tablas de datos).

### 3.4 Otras medidas

- **Foco visible (2.4.7):** con 14 pulsaciones de Tab en Clientes, todos los controles muestran contorno de 2 px o
  anillo (`:focus-visible`). Correcto. Hacen falta **14 tabulaciones** para pasar la barra lateral y llegar al contenido:
  no hay enlace «Saltar al contenido».
- **Nombres accesibles (4.1.2, 1.1.1):** 0 controles sin nombre salvo 1 enlace en Ads Hoy. Los botones solo con icono
  (`?`, 4-23 por pantalla de Ads) tienen `aria-label` («Qué es CPL»…). El «?» abre una ayuda que se cierra con Esc.
- **Etiquetas de campo (3.3.2):** en «Nueva web» los obligatorios tienen etiqueta visible con `*` y aviso «Los campos con
  * son obligatorios»; los cuatro opcionales (`Eslogan`, `Email de contacto`, `Título…`, `Texto…`) solo tienen el texto
  de ejemplo como etiqueta visible (accesibles por `aria-label`). En «Añadir contacto», todos con etiqueta.
- **Espaciado de texto (1.4.12):** con interlineado 1,5 y espaciado 0,12/0,16 en Cartera, pasa de 7 a 8 textos
  recortados (`Tasa de conversión` en una tarjeta). Menor.
- **Mensajes de estado (4.1.3):** «Contacto añadido.» y «Pon un nombre a la web.» salen en una región `role=status/alert`.
- **Tamaño de letra** (medido a 328 px; las clases de tamaño son las mismas en escritorio): en Clientes, 649 de 726 textos visibles son de **12 px** (≈ 9 pt); en Encargos 196 de 502 a 12 px;
  en Cartera 205 a 12 px y 6 a 11 px; en la ficha de cuenta Ads 31 a 11 px y 158 a 12 px. El umbral de NN/g para mayores
  es 12 pt ≈ 16 px por defecto (§2.2, [V]). WCAG no fija un tamaño mínimo.
- **Color como único medio (1.4.1):** en Ads Hoy, Cartera y ficha de cuenta, los 7 puntos de color medidos van siempre
  con texto («3 con problema», «4 bien»…); «Ritmo del mes» añade ✓ ▲ ▼ ?. No se encontró información solo por color.
- **Tiempo de carga:** 300-330 ms por pantalla en la copia local (sin red real): no se pueden evaluar esperas.

## 4. Tareas por perfil y resultados (capa «observada»)

Formato de cada tarea según §5.2 (enunciado en palabras del usuario, sin nombrar menús). 1 pasada por tarea. Éxito:
**S** completo · **P** parcial · **N** fallo · **B** bloqueada por el entorno o el rol (no cuenta en la tasa). «Pasos»
= acciones del agente; «Ópt.» = camino óptimo conocido. Confusión por pantalla: 0 nada, 1 algo, 2 mucho, con la cita.
Recordatorio (§1.2): el agente va por el camino óptimo; estos éxitos son una **cota optimista**.

| ID | Perfil | Enunciado (lo que se le dice) | Punto de partida | Criterio de éxito | Resultado | Pasos / ópt. | Confusión y cita |
|---|---|---|---|---|---|---|---|
| T-01 | P1 niña 11 | «Apunta una idea para que alguien del equipo la haga» | Inicio | nota guardada | **B** (ClickUp sin conectar en la copia) | 2 / 2 | 2: «Todavía no has conectado ClickUp… Ir a Ajustes ClickUp» → el botón la devuelve a Inicio sin explicar nada |
| T-02 | P1 | «Busca cómo se hace para que una web salga en Google» | Inicio | ve resultados o sabe que no hay | **S** | 3 / 3 | 0: «No hay nada que se parezca a eso · Quitar filtros» (estado vacío con salida) |
| T-03 | P2 adolescente 14 | «¿Qué significa CPL?» | Ads Cartera | lee la definición | **S** (con el «?» junto a CPL) | 2 / 1 | 1: busca primero en «Ayuda y glosario», que **no** tiene CPL, CTR, hallazgo ni «lote de términos» |
| T-04 | P2 | «Encuentra la ficha del cliente Abando» | Clientes | ficha abierta | **S** | 3 / 2 | 0 |
| T-05 | P3 mayor 70 | «Mira qué tienes que hacer hoy» | Inicio | lista de tareas visible | **B** (usuario sin ficha del equipo) | 2 / 1 | 1: «Pide a quien lleva las operaciones que lo enlace en Equipo → Fichas» (no sabe quién es) |
| T-06 | P3 | «Busca el teléfono del cliente CP Abando» | Clientes | ve el teléfono | **P**: llega a la ficha; el cliente no tiene contactos («Sin contactos»). Se cuenta como parcial | 4 / 3 | 1: la ficha abre con 7 pestañas y 11 bloques; el texto de la ficha es de 12 px |
| T-07 | P4 veterano 58 | «Apunta en la ficha de CP Abando a una persona de contacto con su teléfono» | ficha | contacto guardado y visible | **S** | 6 / 5 | 0: hay botón «Guardar» y confirmación «Contacto añadido.»; acepta «93-000-00-00» con guiones |
| T-08 | P4 | «Crea un encargo para el equipo» | Inicio | encargo creado | **B** (ClickUp sin conectar) | 2 / 3 | 2: mismo callejón «Ir a Ajustes ClickUp» → Inicio |
| T-09 | P5 joven 22 | «Da de alta una web nueva, rápido» | Webs gestionadas | web registrada | **P**: pulsa Guardar sin rellenar; ve «Pon un nombre a la web.» abajo, junto a los botones; el foco se pierde (`document.activeElement` = `body`) y el campo no se marca (`aria-invalid` = 0). Solo dice el primer error | 3 / 6 | 1 |
| T-10 | P5 | «Quita el contacto que acabas de poner por error» | ficha | contacto eliminado | **N**: el editor no tiene botón de eliminar (solo admin, `tab-contactos.tsx:166`) y nada se lo dice | 3 / 2 | 2: busca «Eliminar» en la fila y en «Editar»; solo hay «Guardar» y «Cancelar» |
| T-11 | P6 baja visión | «Mira qué cuenta de Ads gasta más este mes» (zoom ≈ 400 % / 328 px) | Cartera | identifica la cuenta | **P**: la página entera se desplaza en horizontal (1845 px); la cabecera de la tabla y la columna «Cuenta» no quedan fijas al desplazar | — | 2 (medido, §3.3) |
| T-12 | P6 | «Abre la ficha de un cliente y lee su estado» (328 px) | Clientes | estado leído | **S** sin desbordamiento; insignia «Activo» a 3,33:1 | — | 1 (medido) |
| T-13 | P7 daltonismo | «Di qué cuentas de Ads van mal» | Ads Hoy / Cartera | nombra las 5 | **S**: el estado va siempre en texto («Mal (simulada)», «5 mal») además del punto rojo | 2 / 1 | 0 |
| T-14 | P7 | «En la lista de clientes, ¿cuál está en alerta?» | Clientes | lo identifica | **S**: «En alerta roja 1» es texto | 2 / 2 | 0 |
| T-15 | P8 dislexia | «Encuentra al cliente Abando» tecleando como le sale («abndo») | Clientes | lo encuentra | **P**: «abndo» → «0 de 53 · Ningún cliente coincide con el filtro.» sin sugerencia; a la segunda («abando») lo encuentra | 5 / 2 | 1 |
| T-16 | P8 | «¿Qué encargos hay del cliente RF Serveis?» | Encargos | lista filtrada | **P**: la tabla (42 filas, 10 columnas) no tiene buscador ni filtro por cliente o persona, solo «Todos / Sin cliente»; hay que leer fila a fila. Fechas en dos formatos en la misma fila: «4 nov, 00:41» y «3/11/2026» | 4 / 2 | 2: dos columnas de estado, «Estado: Creado» y «Flujo: En curso» |
| T-17 | P9 móvil | «Desde el móvil, mira lo urgente de Ads y quédate con uno» (398 px) | Ads Hoy | pulsa «Lo arreglo yo» | **P**: el primer «Urgente» está a 1727 px y el primer botón de respuesta a 2668 px (3,3 pantallas de 806 px; página de 9,7 pantallas). Botones de respuesta 32 px de alto (cumplen 2.5.8) | 4 / 2 | 1 |
| T-18 | P9 | «Llama al contacto de CP Abando desde el móvil» | ficha (398 px) | marca el número | **N**: el teléfono se muestra como texto, no como enlace `tel:`; hay que copiarlo a mano | 3 / 2 | 1 |
| T-19 | P10 novata | «¿Dónde se ven las webs que lleva la agencia y cómo están?» | Inicio | llega a la lista | **S**: estado vacío claro con «Nueva web» | 3 / 2 | 1: «Astro + Keystatic + Cloudflare», «conector propio», «plugin Kijutech Connector» sin explicar |
| T-20 | P10 | «Te han pasado un enlace a las aprobaciones de los agentes: ábrelo» | enlace `/dashboard/agentes/aprobaciones` | ve la pantalla o sabe por qué no | **N**: redirige a Inicio sin ningún mensaje (igual con Para ti, Calidad, Aprendizaje, Objetivos) | 1 / 1 | 2: no sabe si el enlace estaba mal o si no tiene permiso |
| T-21 | P10 | «¿En qué posición sale Abando en Google?» | Proyectos SEO | ve posiciones o sabe por qué no | **P**: la pestaña «Resultados» abre una página titulada «En vivo · Abando» (ruta `/vivo`); las posiciones están en «Búsquedas». Sin Search Console no hay datos (lo dice) | 4 / 3 | 1: nombre de pestaña ≠ título |
| T-22 | P11 experto | «Abre la ficha de CP Abando sin tocar el ratón» | cualquier pantalla | ficha abierta | **N** por ese camino: `Ctrl K` («Buscar en la herramienta») busca pantallas, no clientes: «Nada coincide con «abando».» | 3 / 2 | 1 |
| T-23 | P11 | «En la Cartera, ordena por CPL y compara» | Cartera | ordenada | **S**: 17 botones de ordenar en la cabecera. A 1280 px la página entera se desplaza en horizontal y la cabecera no es fija | 2 / 1 | 1 |
| T-24 | P11 | «¿Qué cambió exactamente el cliente en Abogados Laboral?» | Ads Hoy | ve qué valor pasó a cuál | **P**: el detalle dice «CAMPAIGN_BUDGET (update) en «Búsqueda · Despidos»: amountMicros» seis veces, sin valor anterior ni nuevo | 3 / 2 | 2 |
| T-25 | P12 responsable | «Hay cambios pendientes de tu visto bueno: revísalos y decide» | Inicio | decisión tomada | **B**: el rol editor no ve Aprobaciones ni Para ti (redirige a Inicio sin mensaje) | 1 / — | 2 |
| T-26 | P12 | «Decide qué hacer con el cambio que hizo el cliente en su cuenta de Ads» | Ads Hoy | estado elegido, sabiendo qué pasará | **S**: «Esperando al cliente…» explica qué pasa («Pasa a «Esperando a terceros» hasta la fecha que pongas; si sigue ahí ese día, vuelve como vencido»), pide fecha obligatoria y tiene «Cancelar». Se canceló sin guardar | 4 / 3 | 1: entiende la decisión, no el cambio (ver T-24) |

### 4.1 Tasa de éxito por perfil (solo tareas no bloqueadas; S = 1, P = 0,5)

| Perfil | Tareas | Bloqueadas | Éxito |
|---|---|---|---|
| P1 niña 11 | 2 | 1 | 1 de 1 (100 %) |
| P2 adolescente 14 | 2 | 0 | 2 de 2 (100 %) |
| P3 mayor 70 | 2 | 1 | 0,5 de 1 (50 %) |
| P4 veterano 58 | 2 | 1 | 1 de 1 (100 %) |
| P5 joven 22 | 2 | 0 | 0,5 de 2 (25 %) |
| P6 baja visión | 2 | 0 | 1,5 de 2 (75 %) |
| P7 daltonismo | 2 | 0 | 2 de 2 (100 %) |
| P8 dislexia | 2 | 0 | 1 de 2 (50 %) |
| P9 móvil | 2 | 0 | 0,5 de 2 (25 %) |
| P10 novata | 3 | 0 | 2 de 3 (67 %) |
| P11 experto | 3 | 0 | 1,5 de 3 (50 %) |
| P12 responsable | 2 | 1 | 1 de 1 (100 %) |
| **Total** | **26** | **4** | **14,5 de 22 (66 %)** |

Son cifras de comportamiento simulado: según §5.4 son **HIPÓTESIS**, nunca una tasa real.

### 4.2 Lo declarado por los perfiles (siempre HIPÓTESIS, no se usa para decidir)

- P3 y P6: «la letra de las listas es muy pequeña» (coincide con la medida de 12 px, §3.4).
- P4: «me gusta que haya botón Guardar y que me diga que se ha guardado» (T-07).
- P10: «en Webs hay palabras que no conozco» (Astro, Keystatic, conector).
- P11: «quiero filtrar Encargos por persona y que la cabecera de la Cartera no se me escape».
- P12: «decidir es fácil; lo que no entiendo es qué cambió de verdad» (T-24).
- No se pasó SUS: con una sola pasada y sin línea base no aporta (§3.5).

## 5. Hallazgos (plantilla §5.3), ordenados por gravedad

Gravedad 0-4 de Nielsen (§3.2), valorada por un solo evaluador (este agente): **no fiable hasta que la revise el juez
independiente** (§1.4.8 y §3.2). Respaldo citado de `INVESTIGACION-UX-PERFILES-SIMULADOS.md` con su marca de
verificación. Decisión por la regla §5.4. Donde pone «pendiente del juez», el APLICAR por la vía b) queda condicionado a
que el juez no lo marque como falso positivo.

### Tabla resumen

| ID | Pantalla | Hallazgo | Evidencia | Respaldo | Grav. | Decisión |
|---|---|---|---|---|---|---|
| H-01 | Todas | Botón principal naranja con texto blanco a 3,10:1 | MEDIDA | WCAG 1.4.3 AA [V] | 3 | **APLICAR** (a) |
| H-02 | Ads Cartera | La tabla desborda la página entera, también a 1280 px; cabecera y primera columna no fijas | MEDIDA | WCAG 1.4.10 AA [V]; NN/g tablas [V] | 3 | **APLICAR** (a) |
| H-03 | Para ti, Agentes/*, «Ir a Ajustes ClickUp» | Sin permiso, redirige a Inicio sin mensaje: callejón sin salida | OBSERVADA (P10, P12, P1, P4) | H1, H9 [V]; NN/g estados vacíos [V] | 3 | **APLICAR** (b, pendiente del juez) |
| H-04 | Encargos, Ads, Clientes | Enlaces y textos naranjas (2,77-3,10:1), gris atenuado (2,97:1) e insignia verde (3,33:1) | MEDIDA | WCAG 1.4.3 AA [V] | 3 | **APLICAR** (a) |
| H-05 | Ads Hoy, Cartera, ficha de cuenta | Enlaces de 15-16 px de alto pegados a otros objetivos (5-13 por pantalla) | MEDIDA | WCAG 2.5.8 AA [V] | 2 | **APLICAR** (a) |
| H-06 | Ads Hoy, ficha de cuenta, Proyectos SEO | La barra de pestañas desborda la página a 328 px | MEDIDA | WCAG 1.4.10 AA [V] | 2 | **APLICAR** (a) |
| H-07 | Ads Hoy (detalle de «Cambio ajeno») | Muestra «CAMPAIGN_BUDGET (update) … amountMicros» sin valor anterior ni nuevo | OBSERVADA (P11, P12, P10) | H2 [V]; NN/g lenguaje llano [V] | 3 | **HIPÓTESIS** fuerte (dominio Ads: §5.4 lo manda a validar con Eury) |
| H-08 | Encargos | Sin buscador ni filtro por cliente o persona; título del encargo no abre nada; dos formatos de fecha | OBSERVADA (P8, P11) | NN/g tablas: filtros visibles [V]; H4 [V] | 2 | **APLICAR** (b, pendiente del juez) |
| H-09 | Nueva web | Error de validación lejos del campo, solo el primero, sin marcar el campo y con el foco perdido | OBSERVADA (P5) + DOM | NN/g errores [V]; H9 [V] | 2 | **HIPÓTESIS** (un solo perfil; 3.3.1 se cumple porque el texto nombra el dato) |
| H-10 | Sidebar, Ads, Clientes | Rótulos de 11 px a 3,43:1 y texto general de 12 px | MEDIDA (contraste) + MEDIDA (tamaño) | 1.4.3 [V] (contraste); NN/g mayores 12 pt [V] (tamaño) | 2 | Contraste: **APLICAR** (a, incluido en H-04). Tamaño: **APLICAR SI ES BARATO** (perfiles extremos P3/P6) |
| H-11 | Ads Hoy en móvil | Lo urgente empieza a 2,1 pantallas y el primer botón a 3,3 | MEDIDA (posición) + OBSERVADA (P9) | Pauta 8 de aplicaciones complejas [V] | 2 | **HIPÓTESIS** (un perfil; ordenación de pantalla = arquitectura) |
| H-12 | Ficha de cliente | Teléfono como texto, sin enlace `tel:` | OBSERVADA (P9) + DOM | H7 [V] | 2 | **APLICAR SI ES BARATO** (P9 es perfil real; respaldo genérico) |
| H-13 | `Ctrl K` | «Buscar en la herramienta» no encuentra clientes por nombre | OBSERVADA (P11) | H7 [V]; H4 [V] | 2 | **HIPÓTESIS** (una pasada, un perfil) |
| H-14 | Clientes (buscador) | Búsqueda exacta: una errata da 0 resultados sin sugerencia | OBSERVADA (P8) | Perfil P8 (§2.6) | 2 | **HIPÓTESIS** |
| H-15 | Ficha de cliente | El editor puede añadir un contacto pero no quitarlo, y nada le dice quién puede | OBSERVADA (P5) | H3 [V] | 1 | No borrar es **convención del proyecto** (borrar = admin): DESCARTADO como fallo; **HIPÓTESIS** añadir «Solo administración puede eliminarlo» |
| H-16 | Ayuda y glosario | No incluye términos de Ads (CPL, CTR, hallazgo, lote de términos) | OBSERVADA (P2) | H10 [V] | 1 | **HIPÓTESIS** (la ayuda «?» en la pantalla sí los explica) |
| H-17 | Proyecto SEO | Pestaña «Resultados» abre «En vivo · …» | OBSERVADA (P10) | H4 [V]; WCAG 3.2.4 [V] | 1 | **HIPÓTESIS** |
| H-18 | Webs gestionadas | Jerga técnica sin explicar (Astro, Keystatic, Cloudflare, conector) | OBSERVADA (P10) | NN/g lenguaje llano [V] | 1 | **HIPÓTESIS** |
| H-19 | Todas | Sin enlace «Saltar al contenido»: 14 tabulaciones hasta el contenido | MEDIDA | El documento de investigación no cita 2.4.1 | 1 | **HIPÓTESIS** (sin respaldo en el documento) |
| H-20 | Nueva web | Los 4 campos opcionales usan el texto de ejemplo como etiqueta visible | MEDIDA (DOM) | Pauta de Google [F] | 1 | **HIPÓTESIS** (fuente [F]) |
| H-21 | Conocimiento | Errata «propónlo» (debe ser «proponlo») | OBSERVADA | — | 1 | Corrección de texto (fuera de la regla); `conocimiento-view.tsx:190` |
| H-22 | Cartera | Con espaciado de texto 1.4.12, una etiqueta más se recorta | MEDIDA | WCAG 1.4.12 AA [V] | 1 | **APLICAR SI ES BARATO** (el contenido sigue disponible con elipsis; dudoso como fallo) |
| H-23 | Ads (estados) | Información de estado por color | MEDIDA | WCAG 1.4.1 A [V] | 0 | **DESCARTADO**: siempre va con texto o símbolo |
| H-24 | Todas | Foco visible | MEDIDA | WCAG 2.4.7 AA [V] | 0 | **DESCARTADO**: se ve en todos los controles probados |

### Fichas completas de los hallazgos de gravedad 3 y de los APLICAR

**H-01 · Botón principal naranja con texto blanco**
- Pantalla y elemento: todas; `button` «Nuevo» de la barra lateral, «Nuevo cliente», «Nuevo encargo», «Siguiente» de la
  guía de bienvenida (fondo `rgb(243,103,23)`, texto blanco, 14 px, peso 500).
- Qué pasa: el contraste es 3,10:1; para texto de 14 px normal hace falta 4,5:1.
- Evidencia: MEDIDA (colores calculados, conversión a sRGB, fórmula WCAG). Reproducción: idéntica en las 15 pantallas.
- Respaldo: WCAG 2.2, 1.4.3 (AA) [V]. Perfiles afectados: P3, P6 (y todos con pantalla con brillo bajo).
- Gravedad: frecuencia alta / impacto medio / persistente → **3**. Confianza ALTA.
- Posible falso positivo: no (texto real en un botón de acción). Con negrita y 18,66 px bastaría 3:1, pero aquí es 14 px.
- Propuesta: oscurecer el naranja del botón (en torno a `#C2410C`, ~5:1 con blanco) o texto oscuro sobre el naranja
  actual. Coste S (una variable de tema), pero es la marca: avisar a Enric del cambio de tono.
- Decisión: **APLICAR** (§5.4 a).

**H-02 · Cartera de Ads: la tabla desborda la página**
- Pantalla: `/dashboard/ads/cartera`, tabla «Cuenta · Cifras del periodo · Estado de hoy» (18 columnas, 1840 px).
- Qué pasa: el contenedor de la tabla tiene `overflow-x:auto`, pero no la contiene: el documento mide 2117 px a 1280 px
  de ventana y 1845 px a 328 px, así que se desplaza la página entera (cabecera, pestañas y tarjetas incluidas). La
  cabecera y la columna «Cuenta» no son fijas (`position: static`).
- Evidencia: MEDIDA (`scrollWidth` frente a `innerWidth`; elemento que desborda: `table`). OBSERVADA en P6 (T-11) y P11 (T-23).
- Respaldo: WCAG 1.4.10 (AA) [V] (la excepción de tablas permite que la tabla se desplace, no la página); NN/g tablas de
  datos: cabecera y primera columna fijas [V].
- Gravedad: frecuencia alta (pantalla diaria de Eury) / impacto medio / persistente → **3**. Confianza ALTA.
- Propuesta: `min-w-0` (o `max-w-full`) en los contenedores flexibles que envuelven la tabla para que el `overflow-x`
  actúe; cabecera `sticky top-0` y primera columna `sticky left-0`. Coste S-M. Pantalla de Ads: pasa por el auditor de UX.
- Decisión: **APLICAR** (§5.4 a).

**H-03 · Sin permiso, la app redirige a Inicio sin decir nada**
- Pantallas: `/dashboard/para-ti`, `/dashboard/agentes`, `/agentes/aprobaciones`, `/calidad`, `/aprendizaje`,
  `/objetivos`, `/operaciones/ajustes` (destino de «Ir a Ajustes ClickUp» en Bloc, Nuevo encargo y Equipo hoy).
- Qué pasa: con rol editor, abrir cualquiera de esas rutas devuelve Inicio («Buenos días…») sin aviso. En Bloc y Equipo
  hoy, el único botón del estado vacío («Ir a Ajustes ClickUp») lleva a esa redirección: callejón sin salida.
- Evidencia: OBSERVADA en T-01 (P1), T-08 (P4), T-20 (P10), T-25 (P12): 4 perfiles, 2 de ellos reales del panel.
  Comprobado también con `fetch` de las 7 rutas (todas acaban en `/dashboard`).
- Respaldo: H1 visibilidad del estado y H9 ayudar a recuperarse de errores [V]; estados vacíos deben dar un camino [V].
  Los enlaces de Telegram a Aprobaciones los recibirá gente que no siempre será admin.
- Gravedad: frecuencia media / impacto alto (no sabe qué pasa) / persistente → **3**. Confianza MEDIA (una pasada).
- Propuesta: en vez de redirigir en silencio, una página «No tienes permiso para ver esto. Lo ve: administración» con
  «Volver»; y en el estado vacío de ClickUp, si el usuario no es admin, cambiar el botón por «Pide a un administrador que
  conecte ClickUp». Coste S. Toca guards (`lib/auth/`: línea roja 3 si cambia el guard; se puede hacer en la página).
- Decisión: **APLICAR** (§5.4 b), pendiente del juez.

**H-04 · Textos naranjas, grises e insignias verdes por debajo de 4,5:1**
- Pantallas: Encargos (`Abrir tarea` ×42 a 3,10:1; `Sin cliente` y `—` ×51 a 2,97:1), Clientes (`Activo` ×53 a 3,33:1;
  `Nuevo con IA` 2,97:1), Ads Hoy/Cartera/cuenta (`Ver la Cartera`, `Preguntar`, `No comparar` 2,97-3,10:1;
  `Rendimiento`/`Preguntar` 2,77:1; `Pregunta a la IA` 2,82:1; `Activa` 3,33:1), barra (`ESPACIOS`, `CUENTA` 11 px a 3,43:1).
- Evidencia: MEDIDA. Respaldo: WCAG 1.4.3 (AA) [V]. Gravedad **3** (frecuencia alta). Confianza ALTA.
- Propuesta: un tono de texto naranja más oscuro para enlaces (`text-orange-700` o similar), subir el gris atenuado y el
  verde de la insignia, y quitar la opacidad 80 % de los rótulos. Coste S (tokens de tema).
- Decisión: **APLICAR** (§5.4 a).

**H-05 · Objetivos pequeños y pegados en Ads**
- Elementos: `Abrir el hallazgo` (89 × 16) y `Ver estos datos` (85 × 16) uno junto a otro en cada hallazgo; nombres de
  cuenta en «Salud de la cartera» (131-143 × 15) apilados; `Rendimiento` (69 × 15) junto a `Preguntar` en Cartera.
- Evidencia: MEDIDA con la excepción de espaciado de 2.5.8 aplicada (un círculo de 24 px centrado toca otro objetivo).
  Respaldo: WCAG 2.5.8 (AA) [V]; NN/g objetivos táctiles [V]. Perfiles: P9, P3. Gravedad **2**.
- Propuesta: alto mínimo de 24 px (padding vertical) o más separación. Coste S.
- Decisión: **APLICAR** (§5.4 a).

**H-06 · Barras de pestañas que desbordan a 328 px**
- `Hoy · Cartera · Leads · Aprendizaje` (Ads Hoy, 399 px), pestañas de la ficha de cuenta (432 px) y subnavegación de
  Clientes en Proyectos SEO (532 px) hacen que la página se desplace en horizontal.
- Evidencia: MEDIDA. Respaldo: WCAG 1.4.10 (AA) [V]. Gravedad **2** (solo con zoom alto o móvil estrecho).
- Propuesta: `overflow-x-auto` en la propia barra (que se desplace ella, no la página) o que pase a varias líneas. Coste S.
- Decisión: **APLICAR** (§5.4 a).

**H-07 · Cambios ajenos en Ads con nombres de la API y sin valores**
- Elemento: detalle del hallazgo «Cambio ajeno en algo con gasto» en Ads Hoy: seis líneas «2026-12-0X · CAMPAIGN_BUDGET
  (update) en «Búsqueda · Despidos»: amountMicros».
- Evidencia: OBSERVADA en T-24 (P11) y T-26 (P12); P10 tampoco lo entendería. Una pasada.
- Respaldo: H2 correspondencia con el mundo real [V]; NN/g, los expertos también prefieren lenguaje llano [V].
- Gravedad **3** para quien decide (no puede saber qué cambió). Confianza MEDIA.
- Por qué no APLICAR: §5.4 manda a HIPÓTESIS lo que depende de convenciones de dominio de Ads; Eury podría leer
  `CAMPAIGN_BUDGET`. Aun así, «amountMicros» sin cifra no es una convención de interfaz.
- Propuesta: «Presupuesto diario de «Búsqueda · Despidos»: 30 € → 45 €». Coste M (hay que guardar valor anterior y nuevo).
- Decisión: **HIPÓTESIS** fuerte: validar con Eury en una sesión real.

**H-08 · Encargos sin buscador ni filtros**
- Pantalla: `/dashboard/operaciones/encargos` (42 filas, 10 columnas). Solo hay «Todos / Sin cliente»; el título del
  encargo no es enlace (solo «Abrir tarea», que abre ClickUp en otra pestaña); fechas «4 nov, 00:41» (Creado) y
  «3/11/2026» (Entrega) en la misma fila.
- Evidencia: OBSERVADA en T-16 (P8) y T-23/T-24 (P11, pidió filtrar). Dos perfiles.
- Respaldo: NN/g tablas de datos: filtros visibles y encontrar registros [V]; H4 consistencia [V].
- Gravedad **2**. Propuesta: buscador de texto y filtro por cliente y responsable; un único formato de fecha. Coste M.
- Decisión: **APLICAR** (§5.4 b), pendiente del juez. El formato de fecha, **APLICAR SI ES BARATO**.

## 6. Lo que no se pudo probar

- **Agentes → Aprobaciones, Calidad, Aprendizaje, Objetivos** y **Para ti**: el usuario de pruebas es `editor` y esas
  pantallas son de admin. No se cambiaron roles. El perfil P12 (responsable que aprueba) no pudo hacer su tarea principal.
  Para probarlas hace falta un usuario admin de pruebas en la copia `kijutech_ux`.
- **Bloc de notas (autoguardado), Nuevo encargo y Equipo hoy**: la copia no tiene ClickUp conectado.
- **Inicio y Mis tareas con datos**: el usuario no está enlazado a una ficha del equipo.
- **Contenido de Conocimiento** (no hay entradas publicadas) y **SEO con datos** (sin Search Console).
- **Webs gestionadas con una web registrada**: no se registró ninguna (el módulo está apagado; se probó el formulario y su
  validación).
- **Capturas a 390 y 328 px**: la ventana principal está maximizada y `resize_window` no la cambia; las medidas móviles
  se hicieron en una ventana emergente cuyo DOM se puede leer pero no fotografiar. 328 px en vez de 320 (mínimo de Chrome).
- **Zoom real del navegador al 200 % y 400 %**: no disponible (los atajos de zoom están bloqueados); se usó el ancho de
  ventana equivalente.
- **Filtro de simulación de deuteranopía sobre captura** (P7): no disponible; se midió en el DOM que todo estado de color
  lleva texto.
- **axe o Lighthouse**: no hay herramienta en este entorno; se sustituyó por el instrumento propio descrito en §1.
- **Formulario de acceso**: no se auditó a fondo (línea roja `app/(login)/`); solo se vio que sus campos se nombran por
  el texto de ejemplo.
- **3 pasadas por tarea y juez independiente**: no hechos (ver §1).

## 7. Efectos en la copia

- Se añadió un contacto «Contacto Prueba UX» (teléfono ficticio 93-000-00-00) a la ficha de **CP Abando** en la base
  `kijutech_ux`. El rol editor no puede eliminarlo (H-15). No afecta a producción.
- Se abrió y canceló sin guardar «Esperando al cliente…» en un hallazgo simulado de Ads. Se intentó guardar una web vacía
  (rechazado por validación). Nada más se modificó.

## 8. Siguientes pasos recomendados

1. Pasar este documento a un **juez independiente** de otro modelo (Fable o Sonnet) con la instrucción de buscar falsos
   positivos (§1.4.8), sobre todo en H-03, H-07 y H-08.
2. Aplicar H-01, H-02, H-04, H-05 y H-06 (medidos, coste S): son los de respaldo WCAG directo. H-01 cambia el naranja de
   marca: confirmarlo con Enric.
3. Repetir el bloque con un **usuario admin** en la copia para Aprobaciones, Calidad, Aprendizaje, Objetivos y Para ti.
4. Una sesión corta con **Eury** sobre H-07 y H-11, y con alguien del equipo sobre H-08 (§1.4.10: una persona real calibra
   más que cien pasadas).

## Veredicto del juez (Fable)

> Juez independiente (§1.4.8): Fable 5.2 (`claude-fable-5-2`), modelo distinto del que hizo las pruebas (Opus 5.5).
> 10 dic 2026. Instrucción: buscar falsos positivos y errores de clasificación, no confirmar. No se ha cambiado código.

**Cómo se ha comprobado**

- **Código** de la rama `feature/agencia-autonoma` (`app/`, `components/`, `lib/`, `app/globals.css`).
- **Contraste recalculado** a mano con la fórmula de WCAG (luminancia relativa) a partir de los `oklch` de
  `app/globals.css`, convertidos a sRGB. Coincide con lo medido: blanco sobre `--brand` 3,10:1 · `--brand` sobre blanco
  3,10, sobre `--background` 2,97, sobre `--muted` 2,78, sobre `--brand-soft` 2,70 · `muted-foreground/70` sobre blanco
  2,97 · `--success` sobre `--success-soft` 3,34 · `muted-foreground/80` sobre la barra 3,43. Límite: los `oklch` fuera
  de la gama sRGB se han recortado; el navegador puede dar una centésima de diferencia.
- **Medición propia en la app aislada** (`kijutech_ux`, `127.0.0.1:3100`, misma sesión de editor, ventana emergente
  redimensionada): desbordamiento del documento y del elemento que lo causa, y tamaño de objetivo con la excepción de
  espaciado de 2.5.8 aplicada como la define la norma (círculo de 24 px centrado que no toque otro objetivo ni el
  círculo de otro objetivo pequeño) y la de texto en línea.

**Resultado en una frase:** las medidas son correctas (ningún número era falso), pero **tres causas estaban mal
atribuidas** (H-02, H-06 y parte de H-05), con lo que el arreglo propuesto no habría funcionado; **H-03 y H-08 contaban
perfiles que no eran evidencia** (artefactos del entorno y una opinión declarada); y H-07 estaba clasificado por debajo
de lo que el código demuestra.

### Tabla de veredictos

| ID | Veredicto | Motivo | Arreglo mínimo |
|---|---|---|---|
| H-01 | **CONFIRMADO** (APLICAR a) | Recalculado: 3,10:1. Texto de 14 px y peso 500: no es texto grande ni negrita, no es logo ni control desactivado. 76 usos de `bg-brand … text-white`. Añadido del juez: en tema oscuro `text-white` sobre `--brand` da 2,64:1 (calculado, no medido por las pruebas) | `app/globals.css`, `:root`: `--brand: oklch(0.54 0.19 44)` (≈ `#c23800`; blanco encima 5,46:1). Un solo valor arregla también los enlaces naranjas de H-04. Cambia el tono de marca: **avisar a Enric**. Tema oscuro: sustituir `text-white` por `text-brand-foreground` en los botones `bg-brand` (7,13:1), como hipótesis a medir |
| H-02 | **CONFIRMADO, causa corregida** (APLICAR a) | Reproducido: `scrollWidth` 2117 a 1280 px y 1845 a 328 px. Pero el contenedor `overflow-x-auto` **sí** contiene la tabla (mide 959 px con 1840 dentro). Lo que desborda son los `<span class="sr-only">` («: hacer la revisión») de la última columna: son `position:absolute` y su bloque contenedor es `<main>`, así que escapan del contenedor con scroll. La primera columna **ya es** `sticky left-0` en el código (`cartera-table.tsx:167, 275, 430`): no «se queda quieta» solo porque quien se desplaza es la página. El arreglo propuesto (`min-w-0`) **no habría servido**. 1.4.10 sí aplica: la excepción es para la tabla, no para la página | `app/(dashboard)/dashboard/ads/cartera/cartera-table.tsx:211`: `overflow-x-auto` → `relative overflow-x-auto`. Comprobado en la app: el documento vuelve a 1280 px y la columna «Cuenta» queda fija. **La cabecera fija (`sticky top`) sale de APLICAR**: no es WCAG, exige dar altura y scroll vertical propio a la tabla (cambio de diseño) → HIPÓTESIS para el arquitecto de producto. Pantalla de Ads: **auditor de UX** |
| H-03 | **RECLASIFICAR** (se parte en dos) | Los «4 perfiles» no son 4 observaciones: P12 (T-25) quedó bloqueado porque el usuario de pruebas es editor y el perfil real sería administrador (artefacto); P1 y P4 (T-01, T-08) dependen de que la copia no tiene ClickUp conectado. Quedan dos hechos distintos, los dos ciertos en el código. **a) Botón sin salida:** `Ir a Ajustes ClickUp` se pinta a cualquier rol y su destino exige `admin` (`operaciones/ajustes/page.tsx:21`). Es determinista, no depende de la pasada → **APLICAR (b)**, gravedad **2** (solo se ve sin ClickUp conectado; en producción está conectado). **b) Redirección muda:** ocurre en un único punto, `requirePagePermission` (`lib/auth/permissions.ts:89`, `redirect('/dashboard')`), que usan 88 páginas (34 con `admin`). Un solo perfil válido (P10), una pasada; el menú ya oculta esas entradas; que los enlaces de Telegram lleguen a no administradores no está comprobado → **HIPÓTESIS**, gravedad 2 | **a)** En `operaciones/page.tsx:36`, `operaciones/nuevo/page.tsx:46`, `operaciones/equipo-hoy/page.tsx:32` y `operaciones/sync-pending.tsx:47`: con `checkPermission('admin')` (ya exportado; así lo usa `ads/layout.tsx`), enseñar el botón solo a administración y, al resto, el texto «Pide a un administrador que conecte ClickUp». No toca `lib/auth/`. **b)** El único arreglo de un solo punto vive en `lib/auth/` (línea roja 3): no se propone; **decisión de Enric**. Hacerlo página a página son 34 archivos y roza la auditoría estática de guards: no es «barato» |
| H-04 | **CONFIRMADO** (APLICAR a), con dos correcciones | Recalculado: coincide. Correcciones: (1) el «texto ámbar 3,83:1 (`gravedad`)» de §3.1 no es ámbar: es la insignia `danger` (`--destructive` sobre `--destructive-soft` = 3,81:1); lo medido fue el `sr-only` «gravedad…», invisible, pero la etiqueta visible lleva el mismo color, así que el fallo es real. La insignia `warning` sí cumple (5,64:1). (2) Falta en la lista la insignia `info` (3,50:1) y el texto blanco sobre `--destructive` (4,38:1). El «—» de celda vacía es discutible (casi decorativo), pero «Sin cliente» y «Sin asignar» son información | `app/globals.css`, `:root`: `--success: oklch(0.5 0.14 155)` (4,97 sobre su fondo suave), `--destructive: oklch(0.54 0.21 25)` (4,91; blanco encima 5,65), `--info: oklch(0.52 0.15 250)` (4,89); el naranja, con H-01. `operaciones/encargos/page.tsx:231, 240, 251, 282`: `text-muted-foreground/70` → `text-muted-foreground` (5,51:1). `components/app-shell/app-shell.tsx:101`: quitar `/80` (5,28:1). Volver a medir después; hay 18 usos de `text-muted-foreground/NN` en total por revisar. Las pantallas de Ads cambian de color sin tocar sus archivos: conviene pasar el **auditor de UX** igualmente |
| H-05 | **CONFIRMADO en parte** (APLICAR a) | Medido con la excepción de espaciado bien aplicada: Ads Hoy 8 fallos a 1280 y 12 a 328; ficha de cuenta 10; **Cartera 0**. `Abrir el hallazgo` y `Ver estos datos` no están «uno junto a otro» sino **apilados** con 2 px de separación (`finding-card.tsx:180`, `flex-col gap-0.5`): centros a 18 px, los círculos se cortan. No hay control equivalente en la tarjeta (el título no es enlace). **Falso positivo en Cartera:** `Rendimiento` (69 × 15) va dentro de la línea «número de cuenta · Rendimiento · Preguntar», con texto que no es objetivo: excepción de texto en línea de 2.5.8 | `app/(dashboard)/dashboard/ads/finding-card.tsx:186 y 191`: añadir `inline-flex min-h-6 items-center` a los dos enlaces. En móvil, lo mismo (`min-h-6`) en las píldoras de «Por hacer» (82-130 × 21) y en los nombres de cuenta de «Salud de la cartera» de `hoy-franja.tsx`. Pantalla de Ads: **auditor de UX** |
| H-06 | **CONFIRMADO, causa corregida** (APLICAR a) | El desbordamiento existe (387 y 359 px reproducidos), pero **ninguna barra de pestañas es la causa**: las tres ya llevan `overflow-x-auto` (`ads-tabs.tsx:19`, `view-tabs.tsx:62`, `components/clientes-tabs.tsx:20`); el arreglo propuesto ya está hecho y no cambia nada. Causas reales medidas: en Ads Hoy y la ficha de cuenta, la insignia «No comprobado desde …: no se cierra a ciegas» (`whitespace-nowrap`, llega a 386 px); en Proyectos SEO, la rejilla de tarjetas, cuya columna única se ensancha hasta el contenido (343 px) | `app/(dashboard)/dashboard/ads/finding-card.tsx:160`: `<Badge tone="warning" className="whitespace-normal">` (o acortar el texto). `app/(dashboard)/dashboard/projects/page.tsx:92`: `grid gap-4 …` → `grid grid-cols-1 gap-4 …`. El primero es pantalla de Ads: **auditor de UX** |
| H-07 | **RECLASIFICAR → APLICAR (b)** lo mínimo; el resto, HIPÓTESIS | Existe y es determinista: `lib/ads/finding-rules.ts:2177` compone la línea con `resourceType`, `operation` y `changedFields` tal cual llegan de la API. No es una convención de dominio de Ads: la interfaz de Google Ads dice «Presupuesto», nunca `CAMPAIGN_BUDGET` ni `amountMicros`; es un identificador de API que se cuela, no algo que el LLM pueda haber «reconocido mal». Dos perfiles reales (P11, P12) y pauta [V] (lenguaje llano, también para expertos; H2). **Error de coste en la ficha:** no «hay que guardar» nada; `ads_change_events` ya tiene `old_value` y `new_value` (`schema.ts:6212`) y `plan-rules.ts:406` ya lee `amountMicros` con `numericLeaf` | `lib/ads/findings-store.ts:103`: pasar también `oldValue` a la regla. `lib/ads/finding-rules.ts:2177`: traducir tipo de recurso y operación con una tabla de etiquetas y, si el campo es `amountMicros` y hay los dos valores, escribir «Presupuesto diario: 30 € → 45 €»; sin valores, «cambió el presupuesto (Google no da la cifra)». Coste S-M, con sus pruebas de reglas. No toca archivos de `dashboard/ads/**` (basta el revisor de código). La redacción fina de cada tipo de cambio sí se valida con Eury |
| H-08 | **RECLASIFICAR → HIPÓTESIS** (fecha: se mantiene APLICAR SI ES BARATO) | No cumple §5.4 b: la segunda «observación» citada (T-23/T-24, P11) son tareas de **Ads**, no de Encargos; lo de P11 es una frase de §4.2, es decir, evidencia **declarada**, que siempre es hipótesis. Queda un perfil extremo (P8) y una pasada. Además la tarea de T-16 ya tiene camino: la ficha del cliente tiene pestaña «Encargos» (`clientes/[id]/tab-trabajo.tsx`), que el agente no probó. Lo descrito sí existe (solo «Todos / Sin cliente»; el título no enlaza; `fmt` en `page.tsx:50` frente a `toLocaleDateString` en `:243`). Un buscador y filtros nuevos son función nueva: decisión de Enric | Solo la fecha: `operaciones/encargos/page.tsx:243`, usar un formateador `es-ES` con `day: 'numeric', month: 'short'` como el de «Creado» |
| H-09 | **CONFIRMADO** (HIPÓTESIS) | Existe (`webs/webs-view.tsx:62`, mensaje general abajo, sin `aria-invalid`). Un perfil, una pasada; 3.3.1 se cumple | — |
| H-10 | **RECLASIFICAR** el tamaño → HIPÓTESIS | Contraste (3,43:1): confirmado, va en H-04. Tamaño de 12 px: WCAG no fija mínimo y el umbral de NN/g es para mayores en webs; subir la escala tipográfica de tablas densas no es «coste S sin riesgo de regresión», condición de APLICAR SI ES BARATO | Contraste: `app-shell.tsx:101` (en H-04). Tamaño: nada hasta verlo con una persona real |
| H-11 | **CONFIRMADO** (HIPÓTESIS) | Un perfil; ordenación de pantalla de Ads = arquitectura | — |
| H-12 | **CONFIRMADO** (APLICAR SI ES BARATO) | Existe: `clientes/[id]/tab-contactos.tsx:119 y 209` pintan `Tel. {phone}` como texto | En esas dos líneas, envolver el número en un enlace `<a href="tel:…">` (el número sin espacios ni guiones, conservando el `+`) con `underline-offset-2 hover:underline` |
| H-13 | **CONFIRMADO** (HIPÓTESIS) | La paleta es de navegación por diseño (`command-palette.tsx:119`: «Ir a… (encargos, clientes, bloc, ajustes)»); el rótulo «Buscar en la herramienta» promete más | — |
| H-14 | **CONFIRMADO** (HIPÓTESIS) | Un perfil extremo, una pasada | — |
| H-15 | **CONFIRMADO** (descartado como fallo; HIPÓTESIS el aviso) | `tab-contactos.tsx:166`: `isAdmin &&`. Borrar = administración es convención del proyecto | — |
| H-16 | **CONFIRMADO** (HIPÓTESIS) | No se encuentra CPL ni CTR en `dashboard/ayuda`; la ayuda «?» de cada pantalla sí los explica | — |
| H-17 | **CONFIRMADO** (HIPÓTESIS), respaldo corregido | Existe: grupo «Resultados» → sección «Leads y visitas» (`seo-nav.tsx:39`) → título «En vivo · cliente» (`vivo/page.tsx:54`). WCAG 3.2.4 no aplica (trata de componentes con la misma función en varias páginas); vale H4 | — |
| H-18 | **CONFIRMADO** (HIPÓTESIS) | Un perfil | — |
| H-19 | **RECLASIFICAR → APLICAR SI ES BARATO** | No es que falte respaldo: el criterio es WCAG 2.4.1 (A), pero **se cumple** con los puntos de referencia que ya hay (`<main>`, `<nav aria-label>`, encabezados), así que no es APLICAR por a). El enlace de salto ayuda a quien usa teclado y ve la pantalla, y es coste S | `components/app-shell/app-shell.tsx`: primer hijo de `#app-root`, `<a href="#contenido" className="sr-only focus:not-sr-only …">Saltar al contenido</a>`, y `id="contenido" tabIndex={-1}` en `<main>` (línea 570) |
| H-20 | **CONFIRMADO** (HIPÓTESIS) | Existe (`webs-view.tsx:190-193`, `aria-label` + texto de ejemplo). Fuente [F] | — |
| H-21 | **CONFIRMADO** (corrección de texto) | «propón» + «lo» = «proponlo», sin tilde. Está también en una instrucción de agente (`lib/agentes/store.ts:90`): esa no se toca sin su proceso de cambio de prompts | `conocimiento/conocimiento-view.tsx:190`: «propónlo» → «proponlo» |
| H-22 | **CONFIRMADO** (APLICAR SI ES BARATO, dudoso) | Una etiqueta más recortada con el espaciado de 1.4.12; las otras 7 ya se recortan sin él. No verificado por el juez | Solo si sale al tocar esa tarjeta |
| H-23 | **CONFIRMADO** (DESCARTADO) | El código añade texto a la gravedad (`finding-card.tsx:124`, `sr-only`) y el estado va escrito | — |
| H-24 | **CONFIRMADO** (DESCARTADO), con reserva | Solo se probaron 14 tabulaciones en una pantalla: es «sin hallazgo», no prueba de que el foco se vea en todas | — |

Falsos positivos completos: ninguno. Falsos positivos **parciales**: los 5 de Cartera en H-05; la causa de H-02 y de H-06;
el conteo de perfiles de H-03 y H-08; el «ámbar» de §3.1.

### Aplicar ya (por gravedad)

1. **H-02 · gravedad 3.** `cartera-table.tsx:211`: `relative overflow-x-auto`. Una palabra; comprobado en la app. Ads →
   auditor de UX.
2. **H-01 + H-04 · gravedad 3.** Tonos de `app/globals.css` (`--brand`, `--success`, `--destructive`, `--info`) y quitar
   las opacidades `/70` y `/80` del texto gris. Antes, **avisar a Enric del cambio de naranja**; después, volver a medir.
3. **H-07 · gravedad 3 para quien decide.** Etiquetas en castellano y «valor anterior → nuevo» en la línea del cambio
   ajeno (`finding-rules.ts:2177`, `findings-store.ts:103`). Los datos ya están guardados.
4. **H-05 · gravedad 2.** `min-h-6` en `Abrir el hallazgo` / `Ver estos datos` (`finding-card.tsx:186, 191`) y en las
   píldoras y nombres de `hoy-franja.tsx`. Ads → auditor de UX. Cartera no se toca.
5. **H-06 · gravedad 2.** Insignia que no parte línea (`finding-card.tsx:160`) y `grid-cols-1` en
   `projects/page.tsx:92`. Las barras de pestañas no se tocan.
6. **H-03 a) · gravedad 2.** Botón «Ir a Ajustes ClickUp» solo para administración, con texto alternativo para el resto
   (4 archivos de `operaciones/`).
7. **Si es barato (coste S):** H-12 (enlace `tel:`), H-19 (saltar al contenido), H-08 solo la fecha, H-21 (errata).

**No aplicar sin persona real o sin Enric:** H-03 b) (vive en `lib/auth/`, línea roja), H-08 (buscador y filtros), la
cabecera fija de H-02, el tamaño de letra de H-10, y H-09, H-11, H-13 a H-18 y H-20.

**Límites de este veredicto:** una sola valoración de gravedad (no la mediana de tres); los tonos propuestos están
calculados, no medidos en pantalla; no se ha revisado el tema oscuro más allá del naranja; H-16, H-18 y H-22 no se han
reproducido. Para medir se abrió y cerró una ventana emergente de la app aislada; no se guardó ni cambió ningún dato.
