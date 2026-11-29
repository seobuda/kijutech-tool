# Google Ads · Revisión de la tanda 4 «Hoy en treinta segundos» (4A y 4B) · 29 nov 2026

Rama `feature/ads-fable-tanda4`, diff `42a62cf2...HEAD` (11 commits, 41 archivos). Revisión de lectura: no se ha
ejecutado la aplicación ni las pruebas; lo que afirmo sale del código. `ADS` = `app/(dashboard)/dashboard/ads`.

Leído: los dos documentos de sesión, los dos apartados nuevos de `DISENO-TECNICO-ADS.md`, `ADS/page.tsx`,
`finding-card.tsx`, `task-proposals.tsx`, `cartera/*`, `layout.tsx`, `ads-tabs.tsx`, `error.tsx`,
`cuentas/[accountId]/page.tsx`, su `layout.tsx` y `account-actions.tsx`, `lib/ads/hoy-cartera.ts`, `links.ts`, y los
diffs de `views.ts`, `revision.ts`, `revision-actions.ts`, `revision-rules.ts`, `revision-ui.tsx`, `diagnosis-views.ts`,
`term-views.ts` y `pantallas-rules.ts`. Contrastado con `finding-rules.ts:2349-2392` (qué hace cada respuesta) y
`decisions.ts:55-130` («Encargar»).

---

## 0. Veredicto

**Se puede desplegar con tres arreglos pequeños antes (B1-B3, una hora en total, todo en `hoy-cartera.ts`, `ADS/page.tsx`
y textos).** Ninguno toca reglas, avisos ni esquema.

- **Hoy sí se entiende en treinta segundos.** La cabecera (tono, frase, fichas con número que llevan a cada banda, fecha
  de los datos, cobertura plegada) es lo que pedía U6, y lo técnico ya no estorba. La tarjeta con tres botones y «Más» con
  la explicación escrita es mucho mejor que los nueve botones.
- **Los tres bloqueantes son del mismo tipo: la pantalla dice algo que no es verdad en un caso concreto.** Verde «sin
  hallazgos» con el filtro «Solo lo mío»; «lo demás puede esperar» cuando hay vencidos; y dos explicaciones de botones que
  no cuentan lo que pasa de verdad (el plazo de 2 días y a quién va el «encargo»).
- **Cartera y ficha cumplen.** Buscar, filtrar, columna fija, ficha con los hallazgos arriba, un solo «5», índice fijo y
  pestañas. Lo que un gestor experto echará de menos el primer día (apartado 2.3) no bloquea: va a 5C y a la 6.
- **No hay contradicción de fondo con la tanda 3**, salvo vocabulario (encargo / tarea / propuesta; dos «sombras») y el
  caso B1/B2 de «cero frente a sin dato».

---

## 1. Bloqueantes para desplegar (B1-B3)

### B1 · Con «Solo lo mío», la cabecera puede salir en verde y decir «todas las cuentas comprobadas y sin hallazgos»

`ADS/page.tsx:38` filtra la vista con `filterTodayView` y `:44-45` calcula `counts` y `headline` sobre la vista filtrada.
Si a Eury no le toca ningún aviso (o su usuario no tiene ficha de equipo enlazada: `mine.ids` vacío), `todayHeadline`
llega a `hoy-cartera.ts:104`: tono `success` y «Nada pendiente hoy: todas las cuentas comprobadas y sin hallazgos»,
aunque haya urgentes de otros. Es justo el error «cero frente a sin dato» que la tanda 3 cerró. Además las tareas por
aprobar no se filtran (lo apuntó el revisor), así que las fichas mezclan «lo mío» con lo de todos.

**Cambio exacto:**

1. `lib/ads/hoy-cartera.ts:90-93`: añadir a `cov` el campo opcional `mine?: boolean`.
2. `hoy-cartera.ts:98`: `const tone = c.urgente > 0 ? 'danger' : pending || blind || cov.mine ? 'warning' : 'success';`
   (con el filtro puesto nunca verde).
3. `hoy-cartera.ts:100-104`, con `cov.mine`:
   - urgentes: `«${n} urgente(s) tuyo(s): empieza por ahí.»`
   - con bandas: `«Nada urgente tuyo.»` (y la frase de B2);
   - sin bandas: `«Nada tuyo pendiente hoy. Estás viendo solo lo tuyo: puede haber hallazgos de otras personas.»`
4. `ADS/page.tsx:45`: pasar `mine: Boolean(mine)`.
5. `ADS/page.tsx:44`: con el filtro puesto, `todayCounts(view, mine ? 0 : proposals.length)` y en `:267` no pintar la
   banda de tareas si `mine` (o dejarla con el título «Tareas por aprobar (de todos)»). Lo primero es más simple.
6. Prueba en `tests/ads-hoy-cartera.test.ts`: `todayHeadline(ceros, { checked: 25, total: 25, evaluated: true, mine: true })`
   no devuelve `success` ni contiene «todas las cuentas».

### B2 · «Lo demás puede esperar a que lo mires con calma» sale también cuando hay vencidos; y el verde afirma «todas comprobadas» con reglas ciegas

`hoy-cartera.ts:102`: sin urgentes y con cualquier banda, la frase es «Nada urgente. Lo demás puede esperar a que lo
mires con calma». Si la banda es **Vencido** (algo que Eury dijo «lo arreglo yo» hace dos días y sigue ahí, o una espera
al cliente que caducó) eso es lo contrario de lo que dice la propia banda (`ADS/page.tsx:231`: «decide de nuevo»).

`hoy-cartera.ts:97` y `:104`: `blind` solo mira cuentas con fuentes caídas (`coverage.checked < total`). Si todas las
fuentes están sanas pero alguna regla salió «no comprobado» (`view.unchecked.accounts > 0`, `views.ts:160-173`), la
cabecera dice en verde «todas las cuentas comprobadas y sin hallazgos».

**Cambio exacto:**

1. `hoy-cartera.ts:102`:
   ```ts
   else if (bands.length) text = `Nada urgente${blind ? ` en las ${cov.checked} cuentas comprobadas` : ''}. ${c.vencido > 0 ? `Empieza por lo vencido (${c.vencido}): ya pasó su fecha.` : 'Lo demás puede esperar a que lo mires con calma.'}`;
   ```
2. `hoy-cartera.ts:92`: añadir `blindRules?: number` a `cov`; `ADS/page.tsx:45`: pasar `blindRules: view.unchecked.accounts`.
3. `hoy-cartera.ts:104`:
   ```ts
   else text = cov.blindRules ? `Nada pendiente hoy. En ${cov.blindRules} cuenta${cov.blindRules > 1 ? 's' : ''} alguna regla quedó sin comprobar (mira «ver cuáles no»).` : 'Nada pendiente hoy: todas las cuentas comprobadas y sin hallazgos.';
   ```
   El tono con `blindRules > 0` lo dejo en `success` **solo si** «El lead no llega al cliente» sale «no comprobado»
   en toda cuenta sin CRM (no lo he verificado: si es así, casi nunca habría verde y el ámbar perpetuo deja de
   significar algo). Si las reglas ciegas son excepcionales, pasarlo a `warning`. Decidirlo mirando una evaluación real.
4. `ADS/page.tsx:127`: el resumen plegado solo se pone en ámbar con `unchecked.length`; añadir `|| view.unchecked.lines.length`.
5. Dos pruebas: vencido sin urgentes no contiene «puede esperar»; `blindRules: 2` no contiene «todas las cuentas comprobadas».

### B3 · Tres explicaciones de la tarjeta no dicen lo que pasa

Contrastado con `finding-rules.ts:2365-2392` y `decisions.ts:55-100`:

| Dónde | Hoy dice | Qué pasa de verdad | Texto nuevo |
|---|---|---|---|
| `hoy-cartera.ts:141` `hecho` | «…la herramienta lo comprueba sola y lo cierra cuando deje de verlo.» | Igual que «Lo arreglo yo»: 2 días en seguimiento; si sigue, vuelve como **vencido** | `'Ya lo has arreglado en Google Ads. La herramienta lo comprueba sola: si deja de verlo, lo cierra; si a los 2 días sigue ahí, vuelve como vencido.'` |
| `hoy-cartera.ts:142` `lo_hago_yo` | «Lo arreglas tú en Google Ads; la herramienta lo comprueba sola.» | Tiene 2 días; no lo dice | `'Te lo quedas tú: tienes 2 días para arreglarlo en Google Ads. Si deja de verlo, lo cierra sola; si no, vuelve como vencido.'` |
| `hoy-cartera.ts:144` `encargar` | «Crea un encargo **para el cliente**…» | Crea una tarea **en ClickUp, en la lista del cliente, para el equipo** (no se le pide nada al cliente). Sin cliente vinculado no crea nada: solo anota y silencia 7 días | etiqueta `'Crear tarea…'`; hint `'Crea una tarea en ClickUp para el equipo (en la lista de ese cliente) con el hallazgo dentro. No vuelve a pedir atención hasta la entrega (7 días si no pones fecha). Si la cuenta no tiene cliente vinculado, solo queda anotado.'` |

«Encargar» leído por Eury junto a «Esperando al cliente…» se entiende como «se lo encargo al cliente». Y la tanda 3
llama a lo mismo «Tareas por aprobar» / «Crear tarea» (`task-proposals.tsx:22-23`, `:117`): con la etiqueta «Crear
tarea…» quedan en una sola palabra. `RESPONSE_LABEL.encargar` (`finding-rules.ts:2343`, historial de la tarjeta) puede
seguir en «Encargar» hasta 5C; si se cambia, a «Tarea creada».

Las pruebas de `tests/ads-hoy-cartera.test.ts` que comparen etiquetas habrá que actualizarlas.

---

## 2. Con los ojos de Eury

### 2.1 Hoy (pregunta 1)

**Lo que funciona:** una frase con tono, fichas con número que saltan a la banda, fecha de los datos, cobertura en una
línea, orden Urgente → Vencido → Por decidir → Tareas → Lotes → Esperando → Seguimiento, lo técnico al final y solo
admin. «Abrir Google Ads (busca la campaña «X») · comprueba arriba que estás en 123-456-7890 [copiar]» es la degradación
correcta de G4.

**Los tres botones.** «Ya está arreglado», «Lo arreglo yo» y «Esperando al cliente…» son los correctos para los
hallazgos con decisión. Cambios de texto, además de B3:

| # | Dónde | Cambio | Cuándo |
|---|---|---|---|
| T1 | `finding-card.tsx:178` «Más» | «Otra respuesta» (al lado de «Abrir el hallazgo», «Más» se lee como «más información») | antes de desplegar (1 palabra) |
| T2 | `finding-card.tsx:172` | En tarjetas «Para que lo sepas» (`f.fyi`) los tres botones no encajan: no hay nada que arreglar. Primario único «Visto» (clave `ya_lo_sabia`) y el resto en «Otra respuesta». `const primary = f.fyi ? ['ya_lo_sabia'] : OPTIONS.filter(o => o.primary).map(o => o.key)` | 5C |
| T3 | `hoy-cartera.ts:146` | «Ya lo sabía»: hint `'No hace falta hacer nada ahora. Se guarda y no vuelve a salir en 7 días.'` | 5C |
| T4 | `hoy-cartera.ts:148` | «No es un problema» → «Falsa alarma» (es como lo dice un gestor); hint igual | 5C |
| T5 | `finding-card.tsx:211` | Fecha de «Esperando al cliente…»: `min={hoy}` y tres atajos («3 días», «1 semana», «2 semanas») | 6 |
| T6 | `ADS/page.tsx:116` | «N fuentes de datos propias sin datos: esas cuentas no se vigilan» → `'{N} cuenta(s) sin vigilar porque falló nuestra descarga de datos. Avisa a administración.'` («fuente propia» es jerga nuestra) | antes de desplegar |
| T7 | `ADS/page.tsx:243` | El título dice «Por decidir (12)» y la descripción «como mucho 5 y 3». Título: `Por decidir (${visibles} de ${total})` cuando hay `below` | 5C |

**Restos de la integración 4A + 4B (antes de desplegar, 15 minutos):**

- `ADS/page.tsx:56-73`: los botones «Cartera», «Leads y medición» y «Ajustes» de la cabecera duplican las pestañas
  nuevas (y dos llevan el mismo icono). Quitarlos; queda solo «Solo lo mío».
- `ADS/cartera/page.tsx:30-36`: «Volver a Hoy» duplica la pestaña. Quitar `actions`.
- `task-proposals.tsx:21`: `<div id="tareas">` duplica el `id` del `Band` de `ADS/page.tsx:268`. Quitar el de dentro.
- `ADS/cuentas/[accountId]/page.tsx:45-57`: `freshnessLine` reimplementa `whenEs` / `dayEs` de `hoy-cartera.ts` con otro
  formato («hoy a las 06:30» frente a «hoy 06:30») y otra fuente (cualquier fuente con `lastOkAt`; Hoy y Cartera usan
  solo `metricas`, `views.ts:135`). La ficha puede decir «última descarga hoy» por el historial de cambios con las
  métricas caídas. Usar `whenEs` y la fuente `metricas`, con el mismo texto de vacío («sin ninguna descarga correcta»).

**Para 5C (no bloquea):**

- Dos «sombras» en la misma pantalla: «Modo sombra» de los avisos (`ADS/page.tsx:170`) y «Diagnóstico de caídas en
  sombra» (`:328`). Para Eury son dos cosas con el mismo nombre. En el glosario: «avisos apagados (modo sombra)» y
  «Diagnóstico de caídas: en pruebas».
- «Te faltan 3 por puntuar» (`:329`) es trabajo de Eury y no cuenta en la cabecera. Cuando el diagnóstico deje de estar
  en pruebas, o entra como ficha o se quita de Hoy.
- Una tarjeta urgente no dice que ya tiene una tarea propuesta esperando aprobación; el mismo asunto se cuenta dos veces
  en la cabecera («2 urgentes · 2 tareas por aprobar»). El motor lo resuelve bien (`decisions.ts:59-64` reclama la
  propuesta), falta decirlo en la tarjeta: «Tarea propuesta, pendiente de aprobar ↓».
- Si Eury no puede aprobar (`canApproveAdsTasks`: admin o dueño), «N tareas por aprobar» cuenta como pendiente suyo y
  mantiene la cabecera en ámbar. Con `!canApprove`: ficha «N tareas esperando aprobación» y fuera de `pending`
  (`hoy-cartera.ts:95`).

### 2.2 Cartera y ficha (pregunta 2)

**Cartera, bien:** buscador sin tildes y por número, fichas con recuento, «Quitar filtros», vacío propio, columna fija,
A-Z en texto, frescura bajo el título, resumen semanal por identificador.

**Ficha, bien:** cifras → hallazgos → acuerdo → guion 1-3 → 4 → un solo 5 → después del clic → 6-7 → plegados; índice
fijo (`sticky top-14` coincide con la cabecera `h-14` de `app-shell.tsx:547`); `OpenFoldOnHash` abre lo plegado; la
casilla de U14 con el mensaje de qué se marcó.

### 2.3 Lo que un gestor experto echará de menos el primer día

| # | Falta | Dónde | Tanda |
|---|---|---|---|
| F1 | **Abrir Google Ads y copiar el número desde la cabecera de la ficha.** Hoy el número va como texto (`cuentas/[accountId]/page.tsx:131`) y el enlace solo existe dentro de una tarjeta. Añadir a `actions` (`:135-152`) `adsDeepLink({ customerId, view: 'resumen' })` + `AccountIdCopy`, salvo en simuladas | ficha | antes de la cuenta real (S) |
| F2 | **Los filtros y el orden de Cartera se pierden al entrar en una cuenta y volver** (`cartera-table.tsx:72-73`, estado local). Con 25 cuentas, «Con urgentes → abrir → volver» se repite todas las mañanas. Guardar en la URL (`?q=&f=urgentes,vencida&n=A`) o en `sessionStorage` | Cartera | 6 (o 5C si cabe) |
| F3 | **Las campañas de la cuenta.** La ficha no tiene una tabla de campañas (estado, presupuesto diario, gasto, conversiones, CPL de 7 y 30 días). Es lo primero que mira un gestor al abrir una cuenta; hoy tiene que ir a Google Ads | ficha | 5A (comparte datos con la cuota) |
| F4 | **Ayer y la tendencia.** Ni Cartera ni la ficha dicen el gasto y los leads de ayer, ni «7 días frente a los 7 anteriores». «Conv. 7 días» sin comparación no dice si va a mejor o a peor | Cartera, ficha | 5C (formato) o 6 |
| F5 | **Filtros que faltan:** «Medición rota», «Gasta sin leads» y «Sin cliente vinculado» (`cartera-table.tsx:115-120`). Los tres salen de campos que la fila ya tiene | Cartera | 6 |
| F6 | **Próxima revisión arriba en la ficha** («toca el 2 dic» o «vencida») y un enlace directo a «Marcar revisada». Hoy está en el punto 7, al final | ficha | 6 |
| F7 | **El enlace abre la vista adecuada según el hallazgo.** Ahora solo «campañas» o «resumen» (`finding-card.tsx:46`). Conversiones, facturación, políticas y la propia página de destino caída piden su vista | `links.ts` | el día de la cuenta real, con G4 |
| F8 | Migas sin traducir («terminos», «planificacion», «mes», «acuerdo») en todas las pantallas de la cuenta | `nav.ts` `SEGMENT_LABELS` | ver decisión D-4B-5 |
| F9 | «Volver a la cuenta» en las cuatro sub-pantallas duplica la sub-pestaña «Resumen» (`acuerdo/page.tsx:41`, `mes/page.tsx:54`, `planificacion/page.tsx:45`, `terminos/page.tsx:36`) | sub-pantallas | 5C |
| F10 | `ADS/loading.tsx` pinta el esqueleto de Hoy también para Cartera, Leads y Ajustes | — | 6 |

---

## 3. ¿Contradice algo a la tanda 3? (pregunta 3)

| Tema | Resultado |
|---|---|
| **«Sin datos» frente a «no comprobado»** | Coherente en Cartera y ficha (`checkedCount`, `cplCell`, gris con «sin comprobar»). En Hoy, coherente salvo **B1** y **B2**. El estado vacío `ADS/page.tsx:208` («eso no es todo bien») está bien |
| **Sombra** | El aviso de modo sombra sigue (`ADS/page.tsx:166-180`) y no se contradice. Solo sale con la descarga encendida: correcto. Pendiente el doble uso de la palabra (5C) |
| **Avisos** | Nada de la tanda 4 toca envío, cupo ni repetición. Responder en la tarjeta sigue quitando los botones de Telegram (`decisions.ts`, A3) |
| **Tareas** | «Encargar» desde la tarjeta crea la tarea directamente sin pasar por la aprobación del dueño; las propuestas del sistema sí la piden. Es coherente (lo decide una persona con permiso de edición) y no duplica (`dedupeKey`, `claimProposal`). Lo incoherente es el **vocabulario** (B3) y que la tarjeta no enseñe la propuesta pendiente (5C) |
| **Técnico** | La tanda 3 hizo que el técnico se entere por su vía; Hoy lo saca de la vista del gestor y deja una línea para todos. Coherente. Texto: T6 |
| **G7 (útil o ruido)** | En la revisión de la tanda 3 pedí adelantarlo a la tanda 4 (antes del día 10). **No está construido** (no hay marca en la tarjeta ni `usefulness.ts`). No bloquea este despliegue; sí debe ir el primero de la tanda 5, porque la sombra produce esas marcas desde el día 3 |

---

## 4. Decisiones que dejaron los desarrolladores (pregunta 4)

### Lote 4A

| Decisión | Veredicto |
|---|---|
| Pantalla Hallazgo sin `__e` ni `campaignId` | **Acepto.** Un parámetro sin probar que abre otra cuenta es peor que no llevarlo. Añadir a la cabecera de `links.ts` (paso 2 de la lista): **probar primero `__e=<número de 10 cifras>`**, que es el único candidato que usa un dato que ya tenemos; `ocid` es un id interno que la API no da [no verificado] |
| Rutas `/aw/overview`, `/aw/campaigns`, `/aw/changehistory` «por verificar» | **Acepto.** Si una no existiera, Google redirige al resumen; el daño es nulo |
| Lo técnico solo para administración, con una línea para todos | **Acepto**, con T6 |
| Frescura = día completo más reciente + «N van más atrasadas» | **Acepto.** El aviso de datos viejos que dejó el revisor sin arreglar no bloquea: una cuenta atrasada ya cuenta como no comprobada y pone la cabecera en ámbar. Tanda 6: en ámbar si la última descarga correcta no es de hoy |
| Niveles de los filtros sacados de los datos | **Acepto** |
| Sin escenarios nuevos en `sim.ts` | **Acepto** |
| Sin arreglar: «Solo lo mío» no filtra las tareas | **Cambio: entra en B1** |
| Sin arreglar: modo sombra solo con descarga encendida; contador que se reanuncia al teclear | **Acepto**; lo segundo a la 6 |

### Lote 4B

| Decisión | Veredicto |
|---|---|
| U14 en el servidor (`alsoMarkRead`), casilla marcada por defecto, botones sueltos conservados | **Acepto.** Que no se presente como fallo si el marcado falla tras guardar la revisión es lo correcto (reintentar duplicaría nota y minutos) y quedan los botones sueltos para repetirlo |
| Sub-pestañas como layout anidado, sin consultas | **Acepto.** Quitar los cuatro «Volver a la cuenta» en 5C (F9) |
| La cabecera de la ficha no repite navegación | **Acepto**, añadiendo F1 |
| Plegado con `<details>` + `OpenFoldOnHash` | **Acepto** |
| Una línea en `nav.ts`; migas sin traducir como pendiente | **Cambio pequeño: añadir ya las líneas** a `SEGMENT_LABELS` (`terminos: 'Términos'`, `planificacion: 'Planificación'`, `mes: 'Mes e informe'`, `acuerdo: 'Acuerdo'`, `leads: 'Leads'`, `aprendizaje: 'Aprendizaje'`, `hallazgos: 'Hallazgos'`). Son etiquetas, sin riesgo; comprobar antes que ninguna clave choque con otro módulo (p. ej. `mes`, `leads`). Si choca, a 5C con otra solución |
| `loading.tsx` y las pruebas `pantallas-*` | **Resuelto** en `49506f29` (`streamedNavigation`: redirección o 404 dentro del HTML = «sin acceso»; a `/sign-in` = fallo). El documento de sesión 4B y el apartado U17 del diseño siguen diciendo «lo cuentan como ok»: corregir esas dos frases |
| Plazo de los formularios de Google sin cifra | **Acepto** la frase neutra. Mi recuerdo es que Google permite descargar los leads del formulario durante 30 días [no verificado]: comprobarlo en la ayuda de Google y, si es así, volver a poner la cifra, porque es lo que hace la frase útil (lote 6A) |
| `ReviewForm` fuera, la acción se queda | **Acepto** |
| **No se ejecutó `next build`** | **Único riesgo real de despliegue.** `tsc` no detecta un fallo de frontera cliente/servidor. He comprobado la cadena: `finding-card.tsx` y `cartera-table.tsx` (cliente) importan `hoy-cartera.ts` → `revision-rules.ts` → `medicion-rama.ts`, todos sin `server-only` (y `agreement-form.tsx` ya importaba `revision-rules` desde el cliente). No veo motivo de fallo, pero `deploy.sh` será el primer build: sin migración, si falla vuelve solo. Respetar las ventanas de la tanda 3 (no desplegar de 06:15 a 07:00 ni de 09:15 a 12:15) |

Detalle menor: `finding-card.tsx` mete en el paquete del navegador las 689 líneas de `revision-rules.ts` solo por
`weekSummaryRows`. Mover `weekSummaryRows` a `revision-rules.ts` o a un archivo aparte (tanda 6).

---

## 5. Qué bloquea y qué va después (pregunta 5)

**Bloquea desplegar (una hora):** B1, B2, B3.

**Mismo commit, sin bloquear (media hora):** T1, T6, los cuatro restos de integración de 2.1 (botones duplicados en Hoy y
Cartera, `id` duplicado, frescura de la ficha con `whenEs` y `metricas`), las migas si no chocan, y las dos frases
desactualizadas de la documentación.

**Antes de la primera cuenta real:** F1 (abrir Google Ads y copiar el número desde la ficha).

**El día de la cuenta real:** G4 completo (lista de `links.ts`, empezando por `__e`) y F7.

**Tanda 5:**
- **Primero G7** (útil o ruido), adelantado desde la tanda 3 y aún sin hacer.
- **5A:** F3 (tabla de campañas en la ficha).
- **5C (glosario, U10 y textos):** T2, T3, T4, T7, las dos «sombras», encargo / tarea / propuesta en una sola palabra
  (incluido `RESPONSE_LABEL`), tarea propuesta visible en la tarjeta, «tareas esperando aprobación» para quien no
  aprueba, F4 (formato de ayer y tendencia), F9, y lo que ya estaba: «Tanda 0…4» (`audit-section.tsx:357`) y los códigos
  del catálogo.

**Tanda 6:** F2 (filtros en la URL; subirlo a 5C si cabe, es lo que más se va a notar a diario), F5, F6, F10, T5, aviso
de datos viejos, contador que se reanuncia, `weekSummaryRows` fuera del paquete del navegador, plazo de los formularios.

---

## 6. Lo que no está verificado

- No se ha ejecutado nada: ni la aplicación, ni las pruebas, ni `next build`.
- Si «El lead no llega al cliente» sale «no comprobado» en toda cuenta sin CRM (decide el tono de B2.3).
- Parámetros y rutas de la interfaz de Google Ads (`__e`, `ocid`, `/aw/*`): sin sesión real.
- Plazo de 30 días de los formularios de Google.
- Que las claves nuevas de `SEGMENT_LABELS` no choquen con otros módulos.
- El aspecto real (altura de la cabecera en un portátil, columna fija sobre filas grises): revisado solo en el código.
