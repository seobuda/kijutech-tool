# FICHAS-A: buscador de Clientes y lote «Completar fichas desde internet»
**Fecha:** 2026-12-16
**Rama:** codex/fichas-multifuente
**Commit:** pendiente (este encargo no usa Git; Codex valida, hace el commit y rellena el hash)

Encargo FICHAS-A, intento 1, riesgo alto. Base: `03bab4b9`. Sin migraciones, sin dependencias, sin llamadas reales ni
credenciales ni datos de clientes. No se ha ejecutado nada (ni pruebas ni comprobación del mapa): solo edición de archivos.

## Qué se construyó
- `lib/core/client-search.ts` (nuevo): reglas puras del buscador (sin tildes, mayúsculas ni espacios repetidos; todas las
  palabras en nombre o alias; `?q=` cambia sin tocar los demás parámetros; tope de 100 caracteres).
- `app/(dashboard)/dashboard/clientes/clientes-view.tsx`: la búsqueda vive en `?q=` (filtra al entrar, se escribe con
  `history.replaceState` tras 250 ms sin pedir la página, sigue a atrás/adelante sin pisar lo que se teclea), botón y
  Escape para limpiar, estado sin resultados con «Ver en todos los estados y niveles (n)» y «Limpiar la búsqueda».
- `lib/agentes/ficha-research.ts`: el código anota lo que devolvió cada consulta de la ficha de Google (`googleEvidence`:
  título, dominio, cid…); la IA entrega además `identidad` y `procedencia` (`EVIDENCE_RULES`, en código); `sanitizeResearch`
  las limpia (solo `confirmada: true` literal, URLs web por clave de la ficha). Separa «lo que vende» de lo contratado.
- `lib/operaciones/client-research.ts`: `onlyEmpty` con modo `strict` (ni añade a notas ni alias) y filtro SSRF de URLs
  (`isPublicUrl`, sin credenciales) también para la investigación manual; `enqueueResearch` acepta el id del lote.
- `lib/operaciones/client-batch-rules.ts` (nuevo): identidad fiable, procedencia por dato, plan de cada vuelta del lote,
  gasto y fichas reintentables (puras).
- `lib/operaciones/client-batch.ts` (nuevo): trabajo `ops.fichas_lote` (cadena), pasar cada investigación a la ficha,
  lanzar (candado de PostgreSQL, un lote por cuenta), cancelar, reintentar, vista del lote y fichas candidatas.
- `lib/operaciones/client-batch-actions.ts` (nuevo): cuatro acciones, todas `requirePermission('admin')`.
- `lib/operaciones/agent-capabilities.ts`: registra el trabajo del lote.
- `app/(dashboard)/dashboard/clientes/fichas-batch.tsx` (nuevo) y `page.tsx`: panel para administración (elegir, tope,
  confirmar, seguimiento cada 10 s solo de la base, cancelar, reintentar, procedencia y dudas).
- `lib/core/clients-process-map.ts`: paso nuevo `cli-completar-lote` y `cli-investigar` al día (Mapa Visual).
- Pruebas: `tests/clientes-buscador.test.ts`, `tests/fichas-lote.test.ts` (nuevas) y las cuatro acciones en
  `tests/seguridad.test.ts`.
- Documentos: `docs/DISENO-INVESTIGAR-FICHA.md` §Lote, `docs/ESTADO.md` (cabecera, §6.128 y cronología) y este documento.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Sin tabla de lotes:** el lote es una cadena de trabajos en `jobs` (clave por vuelta) y cada investigación lleva
  `lote` en su carga; el resultado se marca con `lote_estado`/`lote_detalle`. La cancelación, en `ops_settings`
  (`fichas_lote_cancelado`). Motivo: el encargo pide evitar migraciones.
- **Identidad por fuentes que no son la IA:** la confirmación de la IA no basta; hace falta la web que ya tenía la ficha
  o una ficha de Google (anotada por el código desde DataForSEO) que enlace a esa web y se llame como el cliente. Un
  homónimo con otra web o dudas sobre la identidad → «Revisar en la ficha» (vista previa de siempre, sin marcar vista).
- **Datos legales solo de la web oficial;** de la ficha de Google, solo sector, zona, tipo de negocio y locales, y solo
  si el enlace lleva el cid exacto de una ficha comprobada.
- **Modo estricto** en el lote: no se añade a unas notas con texto ni se proponen alias (en la investigación manual se
  sigue haciendo, con revisión humana). La procedencia queda en la memoria del cliente («contexto», aceptada).
- **Cancelar no aplica lo que termine después:** queda para revisar en la ficha.
- **SSRF:** el filtro de URLs públicas se aplica también a la investigación manual (mejora de seguridad compatible).
- **Panel solo para administración** (también la lectura), porque enseña costes y lanza gasto.
- **Prioridad 6** para las investigaciones del lote: las que pide una persona desde la ficha van antes.

## Qué verificar manualmente
- Clientes con `?q=café` (y `?q=cafe`): filtra al entrar; escribir cambia la dirección sin recargar; abrir una ficha y
  volver atrás conserva la búsqueda; `?nuevo=1&q=x` conserva los dos; limpiar con la X y con Escape; sin resultados por
  filtro de estado ofrece «Ver en todos los estados y niveles».
- Como administrador: «Preparar lote» lista candidatas con «Contratado con la agencia» y lo que falta; lanzar 1-2 fichas
  de la cuenta de pruebas con tope de 1 $ (gasta IA real: solo con autorización); seguimiento, procedencia y dudas;
  cancelar y reintentar. Como editor: el panel no aparece y las acciones se deniegan.
- Que abrir Clientes no crea trabajos (`jobs` sin filas nuevas de `ops.fichas_lote` ni `agt.ficha_investigar`).

## Pendientes detectados
- **FICHAS-A, intento 1.** Base `03bab4b9`. Criterios: los dos apartados del encargo. Estado: implementado, **sin
  ejecutar** pruebas (`pnpm test` en Docker), `node scripts/check-architecture-map.js`, compilación de tipos, revisión
  visual, revisor de código ni auditoría independiente con otro modelo (este encargo prohíbe shell, Git y subagentes).
  Próxima acción: Codex valida, revisa y publica; riesgo alto → autorización expresa de Enric antes de `main`.
- Sin verificar: coste real por ficha (estimado 0,20-0,60 $; el lote cuenta 0,60 $ prudentes) y que la IA entregue
  `identidad`/`procedencia` en la práctica (si no, todo va a «Revisar en la ficha», que es el lado seguro).
- ~~Ventana mínima entre releer la ficha y guardarla~~: resuelta en el intento 2 (`fillClientGaps`, escritura condicional
  bajo candado).
- `docs/SEGUIMIENTO.md` no tiene fila para FICHAS-A: la añade Codex con el SHA final. (Intento 2: fila añadida.)

## Intento 2: correcciones de la revisión

Base: `97c5b5f3` (intento 1: 143 ensayos OK; revisión de Codex BLOQUEA). Sin Git, shell, datos reales ni despliegue;
sin dependencias nuevas ni migraciones. **No se ha ejecutado nada**: ni la suite, ni tipos, ni el mapa.

### 1. Escritura atómica solo de huecos (`settleChild`)
- Núcleo nuevo `fillClientGaps(tx, …)` en `lib/core/clients.ts`: bloquea la fila del cliente (`FOR UPDATE`) y sus
  locales y webs, **relee cada hueco bajo el candado** y escribe solo lo que sigue vacío. Nunca cambia la principal (un
  local o web nuevo solo es principal si es el primero de su tipo), nunca reconoce correos, no toca contactos, contrato,
  nombre ni estado. Cualquier error lanza y la transacción se deshace entera. `saveLocation` y `saveAsset` toman el
  mismo candado de fila (las rutas manuales no cambian de comportamiento; solo se serializan).
- `settleChild` ya no usa `onlyEmpty` + `applyClientPlan` por separado: una única transacción con el candado del lote,
  la investigación bloqueada y releída (de la cuenta, de la ficha y de ese lote), `fillClientGaps` y el estado
  (`lote_estado`) anotado una sola vez (`markChild` condicional: idempotente ante vueltas o reintentos simultáneos).
  Un error a medias queda «fallida — no se cambió nada»; nunca figura como aplicada.
- Campos que se rellenan solos: sector, resumen, negocio, qué vende, público, zona, tipo de negocio (lista fija), locales,
  webs y redes. **Nunca** notas, objetivos, CIF, razón social, dirección fiscal, tono, propuesta de valor ni alias: se
  listan como «Para revisar en la ficha» y la investigación sigue visible en la ficha (no se marca vista) mientras quede
  algún hueco pendiente.

### 2. Cancelación serializada
- Candado de cuenta `pg_advisory_xact_lock(fichas_lote:…)` compartido por lanzar, cancelar, pasar a la ficha y encolar.
- `cancelBatch` marca la cancelación y cancela lo pendiente en la misma transacción con el candado.
- `settleChild` comprueba la cancelación **dentro** del candado antes de escribir; `launchChild` comprueba la
  cancelación y encola **dentro** de la misma transacción (`enqueueJob`/`enqueueResearch` aceptan ahora una transacción
  opcional; por defecto, igual que antes). Si se cancela justo al lanzar, no se encola nada y la vuelta siguiente termina.

### 3. Fuentes y nombres
- Google: `mapsCid` solo acepta `https`, hosts exactos (`www.google.com`, `google.com`, `maps.google.com` y sus `.es`),
  ruta de Maps, sin usuario ni puerto y **un único** `cid` numérico; `google.abc.es`, `google.com.evil.es`, `http`, dos
  `cid` o `/search` se rechazan.
- Web: el motor de agentes anota las URLs que `web_fetch` leyó **con éxito** (`successfulFetchUrls`, `AgentRun.fetchedUrls`)
  y la investigación las guarda en `leidas`. Una procedencia web solo vale si su página está ahí; la URL declarada por la
  IA no basta.
- Sin web: la ficha de Google vale si casa con un dato **previo** de la ficha (el mismo `cid` de Maps, o su teléfono y su
  nombre). Entonces solo entra lo que el código vio en esa ficha (categoría, dirección, teléfono, enlace), nunca el texto
  de la IA. Varias fichas que casan, un homónimo o una web distinta → revisar.
- `nameMatches` compara por palabras enteras (o palabras seguidas juntas, para dominios): «Solmar» ≠ «Solmarina».
- Con web, de Google solo sale el sector (la categoría observada) y los locales observados.

### 4. ClickUp dentro del lote
- `lib/operaciones/client-batch-services.ts`: reutiliza las propuestas existentes del historial de ClickUp (misma caché).
  Se piden al pulsar «Preparar lote», aparte y de forma opcional: si ClickUp falla, el lote de web y Google sigue igual.
- Cada ficha enseña sus servicios internos con evidencia (tareas, última actividad). Fiable = 3 o más tareas y servicio
  ausente; responsable solo si lleva al menos el 60 % de las tareas (si no, «responsable dudoso: sin responsable»).
- «Añadir servicios marcados (n)» con confirmación explícita (`confirm: true`); el servidor relee las propuestas y solo
  añade lo fiable, activo, ausente y de una ficha de la cuenta enlazada por su opción de ClickUp (nunca por la web ni
  por el nombre). No toca contrato ni lanza automatizaciones.

### 5. Pantalla
- Nada preseleccionado; botón «Elegir las N recomendadas» y estado por ficha (Recomendada, En curso, última investigación).
- «Presupuesto estimado» (no «tope» ni «hasta»): la última investigación puede superarlo. La confirmación avisa de que
  lo encontrado con fuente se guarda solo en los huecos.
- Reintentar pide confirmación con el número y la estimación adicional; el servidor exige ese número (`count`).
- Texto inicial más corto (panel del lote y aviso de ClickUp; prueba con tope de 35 palabras entre los dos).
- Buscador: `history.replaceState(null, …)` (el estado de Next lleva `__NA` y pasarlo impedía sincronizar `useSearchParams`).

### Pruebas
- `tests/fichas-lote.test.ts` reescrita: identidad (web, Google por cid y por teléfono+nombre, homónimos), nombres por
  palabra entera, hosts y rutas de Maps, procedencia solo de páginas leídas, campos sensibles a revisar, motor
  (`successfulFetchUrls`), servicios de ClickUp, cancelación al lanzar, arquitectura y textos de la pantalla.
- `tests/fichas-lote-db.test.ts` (nueva, base ficticia de extremo a extremo, sin IA ni red): solo huecos con fuente
  leída e idempotencia; edición concurrente (una persona bloquea la ficha y el lote no la pisa); error parcial que se
  deshace entero; encolar sin duplicar; vuelta real del lote; tras cancelar no se escribe ni se encola; cancelar durante
  el paso a la ficha espera al candado; aislamiento entre cuentas.
- `tests/seguridad.test.ts`: las dos acciones nuevas piden `admin`. `tests/clientes-buscador.test.ts`: `replaceState(null`.

### Pendiente (intento 2)
- **Sin ejecutar**: `pnpm test` en Docker (incluida la prueba de base), `tsc`, `node scripts/check-architecture-map.js` y
  revisión. Puntos a mirar al compilar: tipos de `enqueueJob(…, exec)` con una transacción de Drizzle y
  `fillClientGaps` (`Object.assign` sobre la fila del local).
- Riesgo residual: un formulario manual enviado con datos viejos puede vaciar después un campo que el lote rellenó (es
  el comportamiento de siempre de las rutas manuales, que no se han tocado).
- Riesgo alto → autorización expresa de Enric antes de `main`.

## Intento 3: ajustes finales de la revisión

Base: `854fef0b`. Verificación del intento 2 (hecha por Codex, no en este intento): Chrome aislado con datos ficticios
(selección, filtros y confirmación), 169 pruebas específicas y tipos OK; ver el registro final. Sin Git, shell, datos
reales, dependencias ni migraciones. **En este intento no se ha ejecutado nada.**

- **Sedes con el mismo nombre** (`lib/core/clients.ts`): `matchGapLocation` (pura) sustituye al `find` por nombre O
  dirección, que podía poner el teléfono de una sede en otra con el mismo nombre. Manda la coincidencia única por
  dirección exacta; el nombre solo vale si es una única sede y no contradice la dirección (con dirección distinta, solo
  si la sede no tiene dirección). Varias sedes posibles o contradicción → no se escribe nada de ese local
  (`GapFillResult.held`) y el lote lo deja «Para revisar en la ficha: Locales».
- **Mapa** (`lib/core/clients-process-map.ts`): `jobs` sale de `tables` de `cli-completar-lote` (es transversal y el
  comprobador no la conoce en el esquema de Clientes); sigue citada en la prosa. Comprobador sin tocar.
- **Pantalla** (`fichas-batch.tsx`): la confirmación de lanzar separa «Coste previsto» (fichas que caben × 0,60 $) del
  «Presupuesto indicado»; la de reintentar enseña solo el coste previsto, sin el presupuesto mínimo que parecía un
  límite. Banner de ClickUp (`client-proposals.tsx`) sin «ficha(s)».
- **Pruebas:** `tests/fichas-lote-db.test.ts`, regresión con dos sedes «Sede» en una base ficticia (solo la de la
  dirección exacta recibe su teléfono; sin dirección o con otra dirección no se toca nada y queda para revisar) y casos
  puros de `matchGapLocation`. `tests/fichas-lote.test.ts`: textos de las dos confirmaciones y banner sin «ficha(s)».
- **Pendiente:** `pnpm test` (incluida la prueba de base), `tsc` y `node scripts/check-architecture-map.js`.
