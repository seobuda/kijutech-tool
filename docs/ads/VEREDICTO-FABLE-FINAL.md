# Revisión Fable · tanda 6 y veredicto final del módulo Google Ads

**Fecha:** 2026-11-29 · **Rama:** `feature/ads-fable-tanda6` · **Commit revisado:** `0800bcfd` (diff `fbeb28e0...HEAD`, 82 archivos)

Solo lectura: no se ha editado nada del repositorio.

**Cómo se ha revisado.** Leyendo los tres documentos de sesión, el plan, mis revisiones de las tandas 3 y 5 y el código.
Enteros: `dia-cero-rules.ts`, `dia-cero.ts`, `previa-rules.ts`, `previa.ts`, `previa-actions.ts`, las dos pantallas nuevas,
`share.ts` (líneas 95-682) y `quota-view.ts`. Por su diff: `replay.ts`, `audit*.ts`, `finding-rules.ts`, `findings-store.ts`,
`plan-rules.ts`, `register.ts`, `store.ts`, `avisos-store.ts`, `compat.ts`. A trozos: `usefulness.ts` (25-330).
**No leídos:** las pantallas de Términos y Leads (6A), `sim.ts`, `share-views.ts` y las pruebas. **No se han ejecutado las
pruebas ni la aplicación.** Los números de línea son los de `0800bcfd`.

**Convención:** [verificado] = leído en el código; [sin verificar] = depende de Google o de una medida que no existe.

---

## 0. Veredicto en ocho líneas

1. **Tanda 6: aprobada. No hay ningún fallo de código que bloquee el despliegue.**
2. Hay **dos condiciones de proceso** antes de fusionar: el OK de Enric a las dos purgas (borran filas: línea roja) y
   `docs/ESTADO.md`, que esta rama no toca.
3. R1-R5 están bien hechos, los cinco. No queda nada de la tanda 5 abierto que afecte a un consejo.
4. La vista previa es una puerta útil pero incompleta: da un visto verde cuando no sabe si lo perdido era real, y no
   cubre los avisos que se encienden primero (los hechos no se pueden repetir).
5. La pantalla del día 0 sirve para el día 0. Cubre la mitad de mi lista §4 (hasta el día 3) y dos de sus pasos de cupo
   darán una lectura falsa ese mismo día.
6. **Veredicto final, sombra: sí.** La herramienta está lista para conectar 2 cuentas reales en sombra. Antes de ese día
   conviene un lote corto (§5, a1-a4).
7. **Veredicto final, avisos a Eury: todavía no.** Siguen sin hacer cinco cambios de mi revisión de la tanda 3 (E1-E5),
   que eran condición del día 5. Lo comprobé en el código. Son pequeños y caben en las dos semanas de sombra.
8. Nada de lo que depende de Google está probado contra una respuesta real. Ni una consulta.

---

## 1. Revisión de la tanda 6

### 1.1 R1-R5 (6.0): bien

| Punto | Estado | Dónde [verificado] |
|---|---|---|
| R1 cota X ÷ (1 − X) | **Bien.** Lo esperable recortado al techo X ÷ S; el techo solo en «Todas las cifras» y en la frase de coste | `share.ts:331-339`, `:573`, `:622`; `plan-rules.ts:390-391`, `:532` |
| R2 «menos del 10 %» con acción | **Bien.** Acción sin cifra, confianza baja y prioridad 1 (ya no va la última) | `share.ts:567-572`, `:611`, `:553` |
| R3 propuesta por regla | **Bien.** `ruleOf`, `KNOBS` por regla, 80 % del ruido, 2 cuentas, 40 % en los cinco críticos, α ÷ 3 dicho en días | `usefulness.ts:86-98`, `:153-224` |
| R3b «Ya lo sabía» neutral | **Bien** | `usefulness.ts:48-57` |
| R4 calidad antes que competencia | **Bien.** `!qDrop` en la condición de competencia | `share.ts:650-660` |
| R5 cobertura en elegibles | **Bien**, en los dos sitios. La cuota cruda solo la usa `budgetLostShare7` (comprobado: no hay otro consumidor) | `share.ts:123-178`; `finding-rules.ts:1862-1863`; `findings-store.ts:98` |
| B1 (simulado no mueve umbrales) | **Bien** | `usefulness.ts:587` |

Marca, cambios propios y «objetivo demasiado exigente» (6.2) siguen el árbol que pedí. Tres notas menores, ninguna urgente:

- **Marca por nombre** (`share.ts:344-360`): una campaña cuyo nombre contiene la marca del cliente pero no es de marca
  («Clínica López · Implantes») se trata como marca y hereda umbrales del 5 % y el 10 %. Es un falso positivo previsible en
  cuentas reales. Lo dirá la auditoría del día 1-3; si pasa, exigir que el nombre **empiece** por la marca o lleve
  «marca/brand».
- **Umbrales del árbol** (`share.ts:474-496`): los doce son criterio mío, sin calibrar. Está dicho en el código.
- La cobertura con muchos días «menos del 10 %» es una cota alta (lo anotó el revisor): la cifra puede salir algo
  optimista. Aceptable.

### 1.2 Vista previa (6.1): puerta útil, con tres huecos

**Lo que está bien** [verificado]: casa episodios en vez de restar totales (`previa-rules.ts:150-172`); «más tarde» no es
«perdido»; dice que las cifras son un techo; no afirma nada sin cuentas repetidas (`previa.ts:190-191`); una a la vez; no
cambia umbrales; solo admin.

**Hueco 1 · Visto verde sin saber (el que más importa).** `previa-rules.ts:226-243`.

- `lostReal` solo cuenta las marcas de Calibración, y Calibración solo guarda 3 ejemplos por regla y cuenta
  (`replay.ts:241-242`, `EXAMPLES_PER_RULE`). Casi todos los avisos perdidos estarán sin marcar.
- La frase dice «habrías perdido 8 (0 marcados «era real» y 0 «falsa»)» y `danger` queda en falso: la pantalla pinta el
  visto verde (`previa-view.tsx:203-204`). Quien lo lee entiende «ninguno era real».
- Además no usa lo mejor que habrá tras la sombra: las respuestas reales de Hoy (útil o falsa alarma).

Cambio exacto:

1. `previa-rules.ts:214`: `WhatIfSummary` gana `lostUnknown: number` y `tone: 'peligro' | 'no_se_sabe' | 'bien'` (en vez de
   `danger`).
2. `previa-rules.ts:226-227`: `const lostUnknown = c.lost.length - lostReal - lostFalse`.
3. `previa-rules.ts:235`: `(${lostReal} «era real», ${lostFalse} «falsa» y ${lostUnknown} sin marcar)`.
4. `previa-rules.ts:243`: `tone = lostReal > 0 || goldLost > 0 ? 'peligro' : lostUnknown > 0 ? 'no_se_sabe' : 'bien'`. Con
   `no_se_sabe`, añadir: «No se sabe si los sin marcar eran reales: no apruebes el cambio solo con esto.»
5. `previa-view.tsx:203-204`: icono de aviso (ámbar) para `no_se_sabe`; el visto verde solo con `bien`.
6. `previa.ts:192` (tras `loadMarks`): sumar las respuestas reales. Exportar de `usefulness.ts:465` (`loadFacts`) una
   variante que devuelva también `causeKey`; un episodio perdido es «real» si hay un hallazgo de la misma cuenta y causa,
   clase `util`, empezado entre un día antes y tres después; «falsa» si su clase es `ruido`. La marca de Calibración
   manda si existe.

**Hueco 2 · No cubre lo que se enciende primero.** La descripción lo dice (`previa-view.tsx:46`): página caída, cuenta que
no sirve y rechazos no se pueden repetir. Son justo los tres hechos del día 5. Para ellos la puerta real son los
hallazgos de sombra, que hoy están repartidos en Aprendizaje y en «Avisos y tareas». No falta dato, falta juntarlo.

Cambio (S-M, antes del día 5): en `previa.ts` `previewView`, añadir `gate: { kind, replay: 'dentro' | 'fuera' | 'sin_datos'
| 'no_repetible', shadow: { decided, useful, rate, low, high }, recipientsOk: boolean, verdict: 'listo' | 'no_listo' |
'sin_datos' }[]` y pintarlo arriba como tabla «¿Se puede encender?», con las condiciones de la tabla «Cuándo se enciende
cada cosa» del plan §4 (cero falsos en los hechos; 60 % útiles y ninguno por debajo del 40 % en el parte). `usefulByKind`
ya da la tasa (`previa.ts:88`) y `delivery.kinds` el reparto.

**Hueco 3 · El interruptor no pasa por la puerta.** `alertas-view.tsx:105` enciende con un clic;
`settings.ts:202-205` solo cambia el valor. La vista previa es un enlace en un texto gris (`alertas-view.tsx:110-121`). Y al
encender, **todo tipo sin fila de reparto va al dueño por Telegram** (`avisos-rules.ts:128`), no solo los hechos.

Cambio (S): en `alertas-view.tsx:105`, al pasar a encendido, diálogo de confirmación con tres líneas de `previewView`
(interrupciones al mes por persona, avisos sin destinatario, tipos «no listo») y este texto: «Se encienden todos los tipos
que no estén en "Nada" en Avisos y tareas». Va junto con E3 (§5, b3).

**Menor.** `previa.ts:173` repite todas las reglas del tipo y `compareEpisodes` cuenta en la base los episodios de las
reglas hermanas: «De 40 avisos perderías 6» diluye la proporción. Filtrar `a.episodes` y `b.episodes` por
`ruleOf(kind, e.causeKey) === rule` (salvo `parada_horas` y `parada_dia`, que comparten clave).

**Sin medir:** cuánto tarda con 25 cuentas reales. Corre en el proceso web; si pasa de unos 30 s, a la cola.

### 1.3 Día de la cuenta real (6.3): sirve para ese día, cubre media lista

**Lo que está bien** [verificado]: estados honrados («simulado» no cuenta como hecho); una marca no tapa un paso automático
(`dia-cero-rules.ts:398-405`); para en la sonda si falla una crítica; marcas del simulado aparte; lo de Enric arriba; sin
secretos (solo el servidor de `BASE_URL`).

**Cobertura de mi lista §4:**

| Bloque del plan §4 | En pantalla |
|---|---|
| Antes (1-7) | Sí, más código postal y `BASE_URL` |
| Día 0 (1-7) | Sí |
| Días 1 a 3 (8-17) | Sí, más los valores de la cuota |
| Días 3 a 7 (18-21): de 2 a 25 cuentas | **No** |
| Dos semanas en sombra (4 comprobaciones) | **No** |
| Cuándo se enciende cada cosa (11 filas) | **No** |

Faltan además cuatro cosas de las revisiones 3 y 4: conectar entre las 09:30 y las 10:30; cotejar los festivos; verificar
el enlace a Google Ads (`links.ts:34`, `DEEP_LINK_VERIFIED = false`); y la prueba de aviso a Eury.

**D1 · Los dos pasos del cupo leen mal ese mismo día.** [verificado]

- `dia-cero-rules.ts:304`: `per <= 60 || f.historyPending > 0 ? 'ok'`. El histórico antiguo tarda días en bajar, así que
  el día 0 este paso sale siempre «Comprobado». No comprueba nada.
- `dia-cero-rules.ts:330-331`: `yesterdayOps` incluye la clase «fondo» (histórico, hasta 300 al día, y la sonda, 65). Con
  2 cuentas son unas 180 operaciones de más por cuenta: saldrá «Revisar» y «proyección a 25 cuentas: 5.000-6.000», que
  es falso y es la cifra con la que se decide ampliar.

Cambio exacto (el dato ya existe en `quota-view.ts:40-42`):

- `dia-cero-rules.ts:55`: `usage: { todayOps; todayRegimeOps: number; todayTop; yesterdayOps; yesterdayRegimeOps: number | null }`.
- `dia-cero.ts:118-126`, añadir:
  `todayRegimeOps: (quota?.classes ?? []).filter((c) => c.cls !== 'fondo').reduce((s, c) => s + c.used, 0)` y
  `yesterdayRegimeOps: (() => { const d = quota?.days.find((x) => x.day === yesterday); return d ? d.vigilancia + d.diaria : null; })()`.
- `dia-cero-rules.ts:302-304`: `per = f.usage.todayRegimeOps / f.accounts.tracked`; estado
  `per <= FIRST_PASS_MAX_PER_ACCOUNT ? 'ok' : 'revisar'` (sin `historyPending`); el detalle dice «sin histórico ni sonda».
- `dia-cero-rules.ts:329-331`: usar `yesterdayRegimeOps`; enseñar el total aparte («más N de histórico y sonda»).

**D2 · El paso 1 contradice a la investigación.** `dia-cero-rules.ts:63`, `:83`, `:88` hablan del «token de desarrollador».
La investigación (`INVESTIGACION-GOOGLE-ADS.md:1885-1894`) dice que el token se retiró el 9 sep 2026 y que el nivel es del
proyecto de Google Cloud. Mi plan (E1) arrastraba el nombre viejo: el error es mío. Cambio de texto: título «Nivel de
acceso Basic del proyecto de Google Cloud pedido (verificación de marca)»; detalle «El nivel no se puede leer desde aquí».
Ver §6, fila 1: no puedo confirmar cuál de las dos versiones es la cierta.

**D3 · Fases que faltan** (S-M, antes del día 3). En `dia-cero-rules.ts`: `StepPhase` gana `'dias3a7' | 'sombra' |
'encendido'`, y `PHASES` en `dia-cero-view.tsx:19`. Pasos nuevos:

| id | Fase | Automático | Criterio |
|---|---|---|---|
| `ampliar_5` | dias3a7 | Sí | `yesterdayRegimeOps ÷ cuentas × 25` por debajo del 70 % del cupo |
| `ampliar_resto` | dias3a7 | No | En dos días, después de las 09:15 |
| `carga_25` | dias3a7 | No | Hoy, Cartera y ficha en menos de 1 s; cola sin esperas de más de 10 min |
| `auditoria_manual` | dias3a7 | No | 3 cuentas a mano: la herramienta vio el 80 % |
| `sombra_marcas` | sombra | Sí | Respuestas de Hoy: `decided` por tipo (de `usefulByKind`) |
| `sombra_terminos` | sombra | No | 70 % de lo que negativizaría Eury y ninguna frase que bloquee algo bueno |
| `sombra_ia` | sombra | No | Coste de IA proyectado por debajo de 15 $ al mes |
| `enlace_google` | dias1a3 | No | `DEEP_LINK_VERIFIED` probado |
| `aviso_prueba_eury` | encendido | No | Eury recibió su prueba por Telegram y correo |
| `encender_*` (una por fila de la tabla del plan) | encendido | Sí, con el `gate` de 1.2 | La condición de cada fila |

**D4 · Menores.**

- El último paso lleva el número «18» (`dia-cero-rules.ts:387`), que en el plan es «añadir 5 cuentas». Renumerar a «17b».
- `dos_cuentas` (`:188-203`) e `interruptores` (`:164-183`) pasan a «Revisar» en rojo cuando se amplía a 25 cuentas o se
  encienden avisos según el plan. Con la repetición real hecha (`f.calibration?.mode === 'real'`), deben quedar en
  «Comprobado» con el detalle «ampliado» o «avisos encendidos».
- `probar` (`:218-232`): `lastTest` no guarda el modo (`access.ts:104`). Tras cambiar de «SIM» a la clave real, la prueba
  vieja del simulado sale «Comprobado» hasta que se vuelva a probar. Guardar `mode` en `lastTest` y exigir que coincida.

### 1.4 6C · Auditoría: dos falsos previsibles en cuentas reales

**N1 · Negativa exacta frente a palabra clave de frase o amplia = «mal».** `audit-rules.ts:967-974`. Poner en negativa
exacta una búsqueda que cubre una palabra clave de frase o amplia es práctica habitual y deliberada (se manda esa búsqueda
a otra campaña). La palabra clave sigue sirviendo para todo lo demás. Hoy sale «bloqueada» en rojo. El paso 15 del día 0
pide «ningún control en mal que sea falso»: este lo será en casi cualquier cuenta trabajada. El revisor lo dejó como menor;
para mí es lo primero que verá Enric mal.

Cambio exacto en `audit-rules.ts`:

- `:974`: `for (const k of data.keywords) if (k.campaignNativeId === c) check('palabra_clave', k.text, null, k.match);`
- `:967`: `check` recibe `kwMatch?: string`; para una palabra clave que no sea `EXACT`, buscar con un índice sin las
  negativas exactas (`negIndex([...own, ...lists].filter((n) => n.match !== 'EXACT'))`).
- Los términos que convirtieron se quedan como están: ahí una exacta sí bloquea de verdad.

**N2 · Lista enlazada que llega vacía = «bien».** `audit.ts:67-76`. Si una lista de negativas es de la MCC, la cuenta
cliente ve el enlace pero puede no devolver sus negativas [sin verificar]. Hoy una lista con cero filas no deja rastro y
el control dice «bien». En una agencia las listas de MCC son lo normal.

Cambio exacto:

- `audit-queries.ts:353`: `NegativesData` gana `emptyLists: string[]`.
- `audit.ts:74-76`: tras el bucle, `emptyLists = ids.filter((id) => !listItems.some((n) => n.listId === id)).map((id) => names.get(id) ?? id)`.
- `audit-rules.ts:991`: si no hay conflictos y `d.rows.emptyLists.length`, devolver `unchecked('negativas_bloquean',
  'N listas enlazadas llegaron sin negativas (pueden ser de la MCC): míralas a mano', notes)`.

**Menores:** no mira las negativas de cuenta (`customer_negative_criterion`) ni los enlaces de sitio de grupo de anuncios;
el control debería decirlo junto a «las de grupo no se miran» (`audit-rules.ts:989`).

### 1.5 6A y 6B

No he leído las pantallas (no las he abierto ni ejecutado). De los documentos de sesión: las decisiones son razonables.
Dos que comparto y una que no:

- «Pegadas a mano» con `applied_event = a_mano:<usuario>`: bien, cierra el lote sin migración.
- Enlaces de sitio fuera de `ads_landing_urls`: bien. Un enlace roto nunca debe poder disparar la pausa de emergencia.
- **A10 a medias:** el aviso al dueño de propuestas con más de 24 h sin decidir no sale; solo se cuenta en pantalla
  (`previa.ts:95-96`). Antes del día 17 (tareas con aprobación) hace falta en el parte: si no, las propuestas se pudren.

---

## 2. Condiciones antes de desplegar la tanda 6

No son fallos. Son reglas del proyecto.

1. **OK de Enric a las dos purgas.** `register.ts:250-251` registra en la limpieza semanal dos `DELETE`: políticas por
   grupo y día a 180 días (`store.ts:629-633`) y entregas de avisos a 400 días (`avisos-store.ts:302-306`). Las pedí yo en
   el plan (R11) y están bien hechas (no borran entregas pendientes ni de hallazgos abiertos). Pero borrar filas es línea
   roja 1 y 4 de `CLAUDE.md` y el documento de sesión no recoge que se preguntara. En la práctica no borrarán nada real
   hasta dentro de 180 días. Si Enric no contesta a tiempo: desplegar con esas dos líneas comentadas.
2. **`docs/ESTADO.md` no tiene la tanda 6** (`git diff --stat` sobre el archivo sale vacío). Es parte de «terminado».
3. Pruebas, mapa y revisor sobre el diff integrado: los documentos dicen que pasaron por lote. Yo no los he ejecutado.

---

## 3. Veredicto final

**Para conectar 2 cuentas reales en sombra: sí.** Lo que protege a un cliente está en su sitio: avisos, escrituras, pausa
y tareas automáticas apagados por defecto; las cuentas reales entran sin seguir (`store.ts:172`); el cupo tiene clases; la
sonda para antes de descargar; el modo sombra tiene su propio aviso técnico. En sombra lo peor que puede pasar es una
cifra mal leída que nadie usa todavía.

**Para encender avisos a Eury tras la sombra: no hoy; sí con el lote (b) de §5 hecho.** No es un problema de diseño. Son
cinco arreglos cortos que ya estaban pedidos y un aviso que saldría como hecho urgente siendo una deducción estadística.

**Sobre «la mejor herramienta».** Lo que tiene y no he visto junto en ninguna otra para una agencia pequeña: dice «no lo
sé» en vez de inventar un cero; explica la subasta con acción, coste y confianza; mide su propio ruido y enseña qué se
perdería antes de callarse. Lo que le falta para merecerlo no es código nuevo: es que una cuenta real le dé la razón.
Hoy todo lo que sabe de Google lo sabe de un simulador escrito por nosotros.

---

## 4. Lo que sigue abierto de revisiones anteriores

Comprobado en el código de esta rama. El documento del lote 3.5 ya decía «siguen sin hacer, a propósito: E1-E5, E8, E9»
(`docs/sessions/2026-11-29-16-ads-lote35-bloqueantes.md:81`) y las tandas 4-6 no los tocaron.

| # (revisión tanda 3) | Estado | Prueba [verificado] |
|---|---|---|
| E1 cero de verdad con campaña reactivada | **Abierto** | `finding-rules.ts:280-285` sigue mirando `c.status` de hoy; `recentOwnChange` (`:419-420`) mira 2 días |
| E2 «sin impresiones desde las HH:00» como hecho | **Abierto** | `avisos-rules.ts:76-80` no excluye `:sin_impresiones` |
| E3 al encender sale todo lo acumulado | **Abierto** | `settings.ts:202-205` solo cambia el interruptor; `findings-store.ts:208-216` devuelve todo lo abierto sin `notify_state` |
| E4 causa común (texto, ventana sin final) | **Abierto** | `findings.ts:363-366` sigue diciendo «Posible incidencia de Google» |
| E5 etiquetas movidas al gestor de etiquetas | **Abierto** | `tag-check.ts:103` sin la excepción de `GTM-` |
| E8 «Descargar ahora» gasta de vigilancia | **Abierto** | `actions.ts:122-131` no pasa clase de cupo |
| E9 no se mide el retraso del dato horario | **Abierto** | `sync.ts:645-651` no guarda la última hora con datos; `findings.ts:30` sigue en 2 fijo |
| Enlace a Google Ads (G4, tanda 4) | Abierto por diseño | `links.ts:34` |
| R4 y R9 (cola del núcleo y despliegue) | Esperan a Enric (E2) | — |
| A4 y A5 (guardia y escalado) | Esperan a Enric (E3) | — |

---

## 5. Qué falta, separado

### (a) Código, por orden de importancia

**Antes del día 0** (un lote corto, medio día):

| # | Qué | Dónde | Esf. |
|---|---|---|---|
| a1 | D1: los dos pasos del cupo sin «fondo» | `dia-cero-rules.ts:55`, `:302-304`, `:329-331`; `dia-cero.ts:118-126` | S |
| a2 | N1: negativa exacta frente a clave de frase o amplia no es «mal» | `audit-rules.ts:967-974` | S |
| a3 | N2: lista enlazada vacía = «no comprobado» | `audit.ts:74-76`; `audit-queries.ts:353`; `audit-rules.ts:991` | S |
| a4 | D2: texto del paso 1 (nivel del proyecto, no token) y `lastTest` con modo | `dia-cero-rules.ts:63`, `:83`, `:88`; `access.ts:104` | S |

**Antes del día 5 (hechos al dueño)**, durante la sombra:

| # | Qué | Dónde | Esf. |
|---|---|---|---|
| b1 | E2: «sin impresiones» por horas no es hecho. `if (f.kind === 'cuenta_no_sirve' && f.causeKey.endsWith(':sin_impresiones')) return false;` | `avisos-rules.ts:77` (antes de la línea 78) | S |
| b2 | E1: con cualquier cambio de estado de la campaña en los 6 días anteriores, «no se afirma» | `finding-rules.ts:280-285` y la rama diaria de la parada | S |
| b3 | E3 + hueco 3: al encender, marcar `notify_state = 'sombra'` en las interrupciones abiertas de más de 24 h, un único mensaje al dueño, y confirmación con la vista previa | `settings.ts:202-205`; `alertas-view.tsx:105` | S |
| b4 | E4: texto de la causa común (facturación primero) y tope de 24 h / cierre a las 48 h | `findings.ts:363-366`; `avisos-rules.ts` (ventana del común) | S |
| b5 | Hueco 1: frase y tono de «qué habrías perdido», con las respuestas de Hoy | `previa-rules.ts:214-243`; `previa.ts:192`; `previa-view.tsx:203-204`; `usefulness.ts:465` | S-M |
| b6 | Hueco 2: tabla «¿Se puede encender?» por tipo | `previa.ts` `previewView`; `previa-view.tsx` | S-M |
| b7 | D3: fases «días 3 a 7», «sombra» y «encendido» en la pantalla del día 0 | `dia-cero-rules.ts`; `dia-cero-view.tsx:19` | S-M |

**Antes del día 17 (parte a Eury y tareas con aprobación):**

| # | Qué | Dónde | Esf. |
|---|---|---|---|
| c1 | E5: `if (present.has(prefixOf(id)) \|\| (!id.startsWith('GTM-') && present.has('GTM-'))) continue;` y la rama «etiqueta» no apaga el juez | `tag-check.ts:103`; `terms.ts:207-210` | S |
| c2 | A10: propuestas con más de 24 h, al parte del dueño | `alerts.ts` | S |
| c3 | Reinicio del recuento por regla, no por tipo, tras una decisión de umbral (anotado por el revisor) | `usefulness.ts` (`since`) | S |

**Antes de pasar de 7 cuentas:** E8 (`actions.ts:122-131`, clase «diaria»; vigilancia aplazada = crítico en Salud) y la
calibración a tabla propia (lo dice `docs/ESTADO.md`).

**Antes de la semana 4 (parada por horas):** E9 (`sync.ts:645-651`). Sin la medida, `HOURLY_LAG_HOURS = 2` es un número
puesto a ojo y de él depende la alarma más ruidosa.

**Puede esperar:** marca por prefijo, base por regla en la vista previa, negativas de cuenta, ordenar Cartera por «Sale
en», presupuestos compartidos (quedó fuera de 6.2).

### (b) Solo de Enric

| # | Qué | Para cuándo |
|---|---|---|
| 1 | Proyecto de Google Cloud con la API habilitada, cuenta de servicio de **lectura** y su clave JSON; añadirla a la MCC con solo lectura | Día 0 |
| 2 | Nivel de acceso: comprobar qué nivel da Google al proyecto y pedir Basic (verificación de marca) | Antes de pasar de 5-7 cuentas |
| 3 | `BASE_URL` https en el `.env` del servidor (sin ella los avisos salen sin enlace) | Antes del día 5 |
| 4 | Fichas: cliente vinculado, gestor del servicio de Google Ads, CPL máximo y código postal del local en las 2 primeras cuentas; dominios y correos de la agencia en Ajustes | Día 0 |
| 5 | Ficha de Eury: usuario, correo, Telegram vinculado, zona y horario reales; y hablarlo con ella | Antes del día 10 |
| 6 | **E2 · R4:** cola del núcleo y despliegue a mitad de trabajo. Mientras no se decida: no desplegar de 06:15 a 07:00 ni de 09:15 a 12:15 | Antes de 25 cuentas |
| 7 | **E3 · A4 y A5:** guardia fuera de horario, escalado y a quién | Antes de la semana 4 |
| 8 | OK a las dos purgas (§2.1) | Antes de desplegar la tanda 6 |
| 9 | Copia de seguridad del día comprobada, y la externa (E6) antes de tener datos reales de clientes | Día 0 |
| 10 | Elegir las dos cuentas: una de Búsqueda con 30-60 leads al mes y una con PMax; una con número de desvío | Día 0 |
| 11 | Conectar entre las 09:30 y las 10:30 (cupo recién reiniciado) y cotejar los festivos de su comunidad | Día 0 |
| 12 | En «Avisos y tareas», dejar en «Nada» todo lo que no sean los tres hechos antes de encender (si no, todo va a su Telegram) | Día 5 |
| 13 | Decisiones que siguen suyas: lead de prueba de extremo a extremo (E5), pausa de emergencia, negativas con un clic, huecos del trabajador (E7) | Sin fecha |

### (c) Solo lo confirma la cuenta real

| # | Qué | Paso de la pantalla |
|---|---|---|
| 1 | Que la clave y el nivel de acceso funcionen, y qué error exacto da Google si no | Día 0, 1 |
| 2 | Que las consultas críticas pasen y cuáles de las aisladas fallan (incluidas las 5 nuevas de 6C) | Día 0, 3 |
| 3 | Variante de las fechas de campaña | Día 0, 3 |
| 4 | Coste, clics y conversiones ±1-2 % frente a Google Ads | Día 0, 5 |
| 5 | Operaciones reales por cuenta y día, y la proyección a 25 | Día 0, 6 y día 1, 8 |
| 6 | Cobertura: control de cuenta frente a suma de campañas | 9 |
| 7 | Retraso del dato horario (necesita E9 para medirse) | 10 |
| 8 | Qué devuelven `user_email` y `client_type` en el historial | 12 |
| 9 | Llamadas con y sin número de desvío; conversiones heredadas de la MCC | 13, 14 |
| 10 | Falsos «mal» de la auditoría de entrada (N1, N2 y la marca por nombre saldrán aquí) | 15 |
| 11 | Cuántos avisos saltan de verdad: interrupciones por cuenta y mes | 16 |
| 12 | Valores especiales de la cuota (0,0999 y 0,9001) y los tres campos de la cuota extra | 18 |
| 13 | Si las negativas de una lista de la MCC se leen desde la cuenta cliente | Nuevo (N2) |
| 14 | Si el cortafuegos de las webs de los clientes deja pasar la comprobación de enlaces de sitio | Nuevo |
| 15 | El formato del enlace directo a una cuenta y una campaña en Google Ads | `links.ts` |
| 16 | Cuánto tarda «qué habrías perdido» con datos reales | Nuevo |

---

## 6. Honestidad: lo que sigue sin verificar

Mi conocimiento llega a junio de 2026. Lo fechado después no lo puedo confirmar por mí mismo: sale de los informes de la
investigación, que citan documentación que yo no he leído en esta revisión.

| # | Afirmación | De dónde sale | Qué sé |
|---|---|---|---|
| 1 | **El token de desarrollador se retiró el 9 sep 2026** y el nivel es del proyecto de Cloud | `INVESTIGACION-GOOGLE-ADS.md:1885` (informe 04) | **No lo puedo confirmar**: es posterior a mi fecha. El código lo trata como opcional (bien). Mi plan y la pantalla del día 0 siguen hablando del token: una de las dos versiones está mal. Se sabe en el paso 1 del día 0 |
| 2 | **Cupo de 2.880 operaciones al día en Explorer y 15.000 en Basic** | Investigación `:1893-1894`; `dia-cero-rules.ts:64`; `settings.ts:24` | Coincide con lo que conocía antes de mi fecha, pero no lo he vuelto a comprobar y Google pudo cambiarlo con el nivel por proyecto. Tampoco está comprobado qué cuenta como «operación» (una petición de `searchStream` = 1 es el supuesto del contador) |
| 3 | **La v26 es la vigente** (14 oct 2026) y se retira en nov 2027 | Investigación `:1908` | **No lo puedo confirmar**: posterior a mi fecha |
| 4 | **Todos los nombres de campo de la v26.** Ninguna de las consultas del módulo se ha ejecutado contra Google | `queries.ts`, `audit-queries.ts`, `term-queries.ts` | Las 5 nuevas de 6C usan recursos y campos que existían en versiones anteriores (`campaign_criterion`, `campaign_shared_set`, `shared_criterion`, `campaign_asset`, `customer_asset`): es probable que pasen, no seguro. Las dudosas de antes siguen igual: `ai_max_setting`, fechas de migración, `asset_automation_settings`, `recommendation_subscription`, `call_view`, `campaign_search_term_view`, `segments.search_term_match_source` |
| 5 | **Que `search_term_view` y `user_location_view` respondan en Explorer** | Diseño técnico §13.9 | Sin verificar |
| 6 | **Retraso del dato horario de 2 horas** | `findings.ts:30` | Supuesto mío. Y hoy no hay cómo medirlo (E9) |
| 7 | **Retraso de las conversiones y de las subidas** (2 días; 10 de tope) | Tanda 3, N2 y E6 | Supuesto |
| 8 | **Valores especiales de la cuota** (0,0999 suelo de cuotas; 0,9001 techo de pérdidas) | `share.ts:24-30` | Así era en versiones anteriores; sin una respuesta real |
| 9 | **X ÷ (1 − X) como «lo esperable»** | Mío (R1) | Es un modelo, no una fórmula de Google. Cómo reparte Google las búsquedas donde faltan presupuesto y ranking a la vez: sin verificar |
| 10 | **Todos los umbrales**: los de las reglas (`thresholds.ts`), los 12 del árbol de subasta (`share.ts:474-496`), marca 5 % y 10 %, 300 impresiones | Criterio propuesto | Ninguno calibrado con una cuenta real. Con 2 cuentas y 90 días ninguna regla puede salir «lista» (hacen falta unos 265 días-cuenta) |
| 11 | **Cortes de G7** (5 respuestas, 60 % y 40 %, Wilson, 80 %, 2 cuentas, α ÷ 3) | Míos | Razonables, sin datos. «Unos N días más de silencio» es Poisson puro: las cuentas reales tienen más dispersión |
| 12 | **Ventanas de la vista previa** (14 días para «más tarde»; 3 antes y 7 después para un caso de oro) | Desarrolladores | Sin medir, y lo dicen |
| 13 | **Cifras de «aceptable» del día 0** (60 y 75-90 operaciones por cuenta, ±1 %, ±2 %, 1 día de 14, menos de 1 interrupción al mes) | Mías (plan §4) | Todas supuestas. Las 75-85 operaciones salen de contar llamadas en el código con frecuencias estimadas |
| 14 | **Primer día con 25 cuentas ≈ 3.500 operaciones** | Mía (plan R2) | Estimación sin medir |
| 15 | **Prueba de carga** (25 cuentas, 39,5 s de descarga, 56 ms por cuenta) | Sesión 6C | Medida, pero contra el simulador y con dos pasadas que difieren al doble. Dice que el código no es lento; no dice nada de Google |
| 16 | **Autores del historial** (`user_email`, `client_type`) y la clasificación agencia/cliente/Google | `share.ts:369-394`; tanda 5, D11 | Sin una respuesta real. «Cambios propios» depende de esto |
| 17 | **Listas de negativas: 5.000 por lista, 20 por cuenta** | `audit-queries.ts` (comentario); diseño `:1152` | Sin verificar |
| 18 | **Listas de la MCC vistas desde la cuenta cliente** | Mío (N2) | Sospecha por experiencia, sin verificar |
| 19 | **Facturación compartida como primera causa de varias cuentas paradas** | Mío (E4) | Experiencia, no dato |
| 20 | **Festivos de 2027** | `festivos-es.ts` (BOE 13 oct 2026) | Posterior a mi fecha: que los coteje Enric |
| 21 | **Lo que no he leído en esta revisión**: pantallas de 6A, `sim.ts`, `share-views.ts`, las pruebas | — | Lo que digo de ellas sale de los documentos de sesión |

**Lo que sí está verificado:** que el código hace lo que dicen las tablas de §1 y §4 de este documento, en las líneas
citadas, en el commit `0800bcfd`.
