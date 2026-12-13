# M1 · La cabina del piloto (diseño técnico, 13 dic 2026)

Parte del modelo operativo aprobado por Enric (`docs/MODELO-OPERATIVO-IA.md`, §6 y §13). Rama `feature/ejecucion-agentes`.
M0 demostró que la IA ya propone (~20 propuestas sin aprobar por proyecto SEO) pero nadie pilota: la prioridad es la
cabina, no otro cerebro. El carril A (conector en rfserveis) espera a que Enric instale el plugin.

## Qué se construye (tanda 1)

Todo sobre lo que ya existe: `ApprovalSource` y `ActionCard` (`lib/core/capabilities.ts`), la bandeja «Para ti»
(`lib/operaciones/cards.ts`, `app/(dashboard)/dashboard/para-ti/*`) y `ops_card_events`.

1. **Tarjeta de cinco partes.** `ActionCard` gana campos opcionales `expected` (resultado esperado) y `measure` (cómo
   lo mediremos) y `risk` ('bajo' | 'medio' | 'alto'). Qué = `problem` + `solution`; Por qué = `explain.why`; Cómo =
   `explain.steps`. Las fuentes SEO (hipótesis del plan) y Ads los rellenan. La pantalla enseña siempre Qué, Resultado y
   Medición; Por qué y Cómo plegados (desplegados para quien aún no está calibrado).
2. **Segunda verificación** (§6.4). Función pura `checkQuestion(card, pool)` que construye una pregunta de 3 opciones
   (resultado esperado, o porqué si no hay resultado) con distractores sacados de otras tarjetas abiertas de otro tipo o
   de un repertorio fijo. El servidor firma la respuesta correcta (HMAC con `AUTH_SECRET`, caduca en 30 min) y el
   navegador nunca la ve; al decidir, `decideCard` comprueba la firma. Se pide si el tipo lo exige (`risk` medio/alto,
   clase no interna o muchas filas) y no en urgencias. Resultado a `ops_pilot_calibration`.
3. **Pendiente de verificar** (§6.8). `TaskTypeDef.verify?: { family, checklist, dueHours }`. Al aplicar con éxito una
   tarjeta de un tipo con `verify`, se crea una fila en `ops_card_verifications` (estado `pendiente`). Sección nueva en
   «Para ti» con los cuatro botones, categorías fijas, texto, minutos y «que lo corrija la IA» / «lo arreglé yo».
   Hooks opcionales nuevos en `ApprovalSource`: `undo(tenantId, itemId, why)` y `requestFix(tenantId, itemId, feedback)`.
   Si la fuente no los tiene, el botón lo dice y lo sube al dueño (aviso por `ops_notifications`). Lo negativo emite una
   decisión `corregido`/`revertido` a los oyentes (aprendizaje existente). Vencido el plazo: recordatorio y, después,
   aviso al dueño (suplente: Gabinete, más adelante).
4. **Tarjetas trampa** (§6.5). Fuente nueva `ops.trampa` (Operaciones) que, con una frecuencia (por defecto 1 de cada
   40 tarjetas decididas por persona, ajuste en `ops_settings`), muestra una copia de una tarjeta real abierta con un
   error sembrado por plantilla (resultado esperado cambiado, URL de otro cliente, métrica contraria). Lleva segunda
   verificación. `decide` **nunca ejecuta nada**: si se aprueba, alerta en pantalla con dónde estaba el error, fila en
   `ops_pilot_calibration` y aviso al dueño; si se descarta, enhorabuena. Nunca en tarjetas críticas.
5. **Las dos escaleras** (§6.9), solo lectura en M1: calidad de la IA por tipo (de `ops_card_verifications`) y
   calibración del piloto por familia (de `ops_pilot_calibration`), en una pantalla de Operaciones. En M1 todo queda en
   nivel 1 (se verifica todo); el cálculo se enseña para ver cuándo se sube.
6. **Feedback de la semana** para Eury (I+D IA): lista agrupada por tipo y categoría de lo marcado «algo está mal» y
   «deshacer», con el texto. El bucle automático y el permiso de aplicar mejoras van en M2.

## Tablas nuevas (migración aditiva 0113)

- `ops_card_verifications`: tenant, source_key, item_id, task_type, family, title, client_name, executed_by,
  executed_at, due_at, status (`pendiente` | `todo_bien` | `algo_mal` | `deshecha` | `no_puedo` | `caducada`),
  fix_mode (`ia` | `yo` | null), category, note, minutes, checklist (jsonb), verified_by, verified_at, opened_links
  (int, solo agregado), created_at. Varias por elemento. Sin borrado automático.
- `ops_pilot_calibration`: tenant, user_id, family, task_type, kind (`pregunta` | `trampa` | `muestra`), ok (bool),
  source_key, item_id, detail (jsonb), created_at.

## Fuera de esta tanda
Ejecutores reales (Ads §8.1 y conector web: tandas 2 y 3), bucle automático de mejoras, permiso de Eury, Director de
cuenta (M3), automático de lo interno.

## Riesgos
- Hoy ninguna tarjeta ejecuta (las dos fuentes crean encargos o tareas, clase «interno»): la verificación tras
  ejecutar se estrena con el primer ejecutor (tanda 2, negativas de Ads). Se prueba con un tipo de prueba en los tests.
- La pregunta con distractores malos se acierta por descarte: repertorio por familia y distractores de otro tipo.
- La trampa no puede filtrarse: se marca en el servidor y su `decide` no llama a ninguna fuente real.

## Auditoría (Fable 5.2, 13 dic): seguir con cambios. Diseño corregido

1. **La trampa no es una fuente.** Se inyecta en `listCards` por persona (tabla `ops_card_traps`: usuario, fuente e
   id del original, campo alterado, valor sembrado, estado). Viaja con el `sourceKey`/`itemId` del original (no se
   delata), oculta el original a esa persona y `decideCard` la resuelve en una rama temprana: **no llama a la fuente,
   no escribe en `ops_card_events` ni emite decisión**; solo `ops_pilot_calibration` y, si se aprueba, aviso al dueño.
   El error sembrado es genérico y comprobable con la propia tarjeta: el resultado esperado o el contexto (cliente) de
   otra tarjeta. Una fuente puede aportar su variante más adelante.
2. **Reto de un solo uso** en vez de HMAC sin estado: tabla `ops_card_challenges` (usuario, elemento, huella de la
   tarjeta, opciones, respuesta, caducidad, `used_at`). Cuenta el primer intento; tras fallar se enseña la respuesta y,
   para volver a intentar, se genera otra pregunta (otro tema u otras opciones). Si la tarjeta cambia, el reto no vale.
3. **La exigencia viaja en `ApprovalDecision`** (`checked`) para que cada ejecutor la compruebe cuando exista; en M1
   solo la comprueba `decideCard` (todo lo de hoy es «interno»).
4. **`undo` y `requestFix` esperan al primer ejecutor** (barrera I5: Operaciones no llega a `lib/ads/writes.ts`). En M1:
   tabla de verificaciones, botones y «subir al dueño». La fila «pendiente de verificar» la crea **el ejecutor** a través
   de una capacidad del núcleo (`recordExecution`), no `decideCard`.
5. **Aprendizaje:** el feedback negativo no se emite a `agt_corrections` hasta M2 (evita reglas globales con agente nulo).
6. **Pilotos:** asignación por familia en `ops_settings` (`pilot:<familia>` = titular y suplente). Una persona con
   permiso `edit` asignada decide las tarjetas de su familia en **«Mi cabina»**; los administradores siguen en «Para ti».
7. **UX:** Resultado y Medición en una sola línea; Por qué y Cómo plegados (desplegados solo en la primera tarjeta de
   cada tipo para quien empieza). «Pendiente de verificar» con tope y orden por vencimiento.
8. **Escaleras:** esperan a tener datos (tanda posterior).
9. **Tabla de verificaciones con prefijo `ops_`:** Operaciones es la dueña de las aprobaciones y la bandeja (decisión
   anotada; §6.8 decía «núcleo» en sentido funcional).
