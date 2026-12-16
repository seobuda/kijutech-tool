# F3 · Promoción de un solo club, en simulación
**Fecha:** 2026-12-16
**Rama:** codex/f3-promocion-club
**Base:** 8626bff
**Commit:** pendiente (Codex lo guarda; Claude no ejecuta git)

Intento 1. Enric autorizó acabar el piloto local de una promoción de un solo club. En real el riesgo es **alto**, así que solo se trabaja con simulación ficticia. Claude implementó y documentó con herramientas de archivo, sin shell. Codex ejecuta Docker, revisa y guarda los commits. No se publica, no se activa nada y no se usan servicios externos ni datos de clientes.

## Qué se construyó

- `lib/operaciones/sim/promo-club-core.ts` (nuevo, puro y sin red). Contiene el esquema estricto de la entrada (zod, ya en el proyecto) y `verifyPromo(entrada, ahora)`, con ocho puntos y un arreglo accionable por cada fallo. También incluye el formulario simulado (`simulateSubmit`), los datos ficticios de la prueba positiva y del control negativo, y los ejemplos válido y con errores.
- `lib/operaciones/sim/promo-club.ts` (nuevo, `server-only`). `runPromoPilot` verifica la entrada y, solo si pasa, escribe en la cuenta de pruebas. También están `listPromoInbox`, `markPromoReviewed` y `discardPromoRehearsal`.
- `lib/operaciones/sim/actions.ts` añade cuatro acciones con `requirePermission('admin')`: `runPromoPilotAction`, `getPromoInboxAction`, `markPromoReviewedAction` y `discardPromoRehearsalAction`.
- `app/(dashboard)/dashboard/operaciones/pruebas/promo-club.tsx` (nuevo) es la sección «Promoción de un club (simulación)». Contiene la oferta esperada, la landing ficticia, el formulario con «existe/obligatorio», los ejemplos válido y con errores, «Comprobar y pasar a revisión» o «Reintentar», la lista de puntos con «Cómo corregirlo» y la bandeja simulada de Ads con el aviso, «Marcar revisada» y «Descartar ensayo» con confirmación. El borrador se guarda en el navegador.
- `page.tsx` y `pruebas-view.tsx` de Pruebas cargan la bandeja en el servidor y pintan la sección.
- `lib/operaciones/process-map.ts` incluye el paso nuevo `ops-sim-promo` en «Pruebas simuladas».
- `tests/promo-club.test.ts` (nuevo) y `tests/seguridad.test.ts` (cuatro acciones en `ACCIONES_ADMIN`).
- Documentación: `docs/ESTADO.md` (cabecera, §6.27 y cronología) y `docs/SEGUIMIENTO.md` (fila F3).

## Criterios y cómo se cumplen

| Criterio | Cumplimiento |
|---|---|
| Recorrido en Operaciones → Pruebas, admin, sin tocar Ads | La sección está en la página de Pruebas, que ya exige `admin`. Las acciones usan el mismo guard. No se modifica ningún archivo de `app/(dashboard)/dashboard/ads/**` ni de `lib/ads/**`. |
| Landing contra la oferta, club, fechas y vigencia con zona | URL https de dominio reservado (`.example`, `.invalid`, `.test`, `example.com/org/net`) sin credenciales ni puerto. El club se compara sin tildes, mayúsculas ni espacios extra. La oferta debe ser idéntica tras normalizar (tildes, mayúsculas, espacios); contenerla no basta. Las fechas deben ser reales e iguales y el inicio no puede ser posterior al fin. La zona IANA debe ser válida e igual. La vigencia se calcula con la **fecha local del club**: caducada bloquea, pero «aún no empieza» se permite porque se revisa antes del arranque. |
| Formulario simulado, positiva y control negativo, sin red | Sin red, `simulateSubmit` solo acepta el destino `simulado`. Un contacto ficticio completo debe aceptarse. Sin consentimiento, con un correo no válido o vacío, debe rechazarse. Si falta un campo, la prueba positiva falla. Si el consentimiento no es obligatorio, falla el control negativo. |
| Bloqueo accionable, corregir y reintentar | Cada punto que falla lleva `fix`. Un bloqueo no escribe nada y el botón pasa a «Reintentar». |
| Una única revisión pendiente y un aviso simulado, persistente | Se usa `ops_settings` de la **cuenta de pruebas** del tenant con las claves `promo_ads_review:<id>` y `promo_ads_notice:<id>`. La página los carga en el servidor, así que se conservan entre recargas. El aviso lleva `sent: false` y el canal «aviso interno simulado». No pasa por `ops_notifications`, así que nadie lo envía. |
| Idempotencia atómica: repetición, fallo parcial y concurrencia | La revisión se inserta con `ON CONFLICT DO NOTHING` sobre la clave única `(tenant_id, key)`. El aviso va en la **misma transacción**. Una repetición devuelve «ya en bandeja», aunque cambie la versión de la landing. Un corte a mitad revierte las dos filas. Si hay pulsaciones simultáneas, Postgres espera a la primera y las demás no insertan. |
| Aislado por tenant, sin migración ni permisos nuevos | Cada tenant escribe solo en su cuenta de pruebas (`getSimEnvironment` y `isSimTenant` como defensa). No hay tabla, columna ni permiso nuevos. |

## Corrección de revisión (F3-001)

1. **Oferta por igualdad completa.** `promo-club-core.ts` comparaba con `includes`, así que «15% de descuento» pasaba por «5% de descuento». Ahora exige `normalize(landing) === normalize(esperada)`. El ejemplo válido usa la misma oferta en las dos partes, la UI lo indica bajo el campo y el mapa de procesos y §6.27 lo dicen. Regresión: 15% frente a 5%, texto añadido, y que mayúsculas, tildes y espacios sí se ignoran. La prueba de «otra versión» cambia ahora la dirección ficticia en vez de la oferta.
2. **Entorno en frío, una vez por tenant.** Dos primeros ensayos simultáneos sin entorno llamaban los dos a `ensureSimEnvironment` y el segundo chocaba con el slug único `<slug>-pruebas`. `promo-club.ts` (`ensureSimOnce`) comparte una sola promesa de creación por tenant en el proceso (las que esperan no ocupan conexiones). Si el choque viene de otro proceso, solo acepta el entorno ya registrado en `ops_sim_environments` para ese tenant, con 5 reintentos breves; si no aparece, falla sin escribir. Nunca adopta una cuenta por su slug. `env.ts` no se toca. Regresión: cuenta nueva sin entorno, seis ensayos a la vez → un entorno, una cuenta de pruebas, una revisión y un aviso; y cuenta cuyo slug de pruebas ya ocupa un señuelo → falla sin asociarlo ni escribir. Límite: entre procesos distintos el perdedor recibe error si el ganador tarda más de los reintentos; el reintento manual funciona.
3. **UX final (solo interfaz de Pruebas).**
   - **Resultado obsoleto.** Cualquier edición borra el resultado anterior y el error, y muestra «Cambios sin comprobar». Mientras se comprueba, todo el formulario queda desactivado con un `fieldset disabled`. Además, un contador de versión descarta la respuesta si el borrador cambió entretanto.
   - **Ejemplos.** Si el borrador tiene cambios, se pide confirmación antes de sustituirlo por un ejemplo.
   - **Borrador aislado.** La clave es `f3-promo-club-borrador:t<tenant>-u<usuario>` y la página la pasa desde la sesión. La sección se remonta (`key`) si cambia el ámbito. La clave antigua, común a todo el navegador, se borra sin leerla. Si `localStorage` no está disponible, se avisa de que no se guarda y la página no falla. Si el borrador está mal formado (se comprueba la forma: textos y campos conocidos), se borra y se carga el ejemplo con un aviso.
   - **Lectura.** «Cómo corregirlo» pasa a 14 px y los títulos de bloque ya no van en mayúsculas.
   - **Ancho de 390 px.** Se añade `min-w-0` a los fieldsets, campos y textos, para que las fechas no se salgan. Las fechas se apilan por debajo de `sm`. Los botones de ejemplo y de la bandeja usan `flex-wrap`, y la URL y la versión se cortan con `break-all`.
   - Verificado por Codex en Chrome: la vista estática aislada no se desborda a 390, 1024 ni 1440 px. La página viva no se ha comprobado. No hay lint: `package.json` no tiene script `lint`.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode

1. **Almacén.** Se reutiliza `ops_settings`, el mismo patrón que `sim_test_requests` y el parte F1, en la cuenta de pruebas y no en la real. Alternativas descartadas: (a) `ops_notifications`, porque es el camino real de envío y podría disparar el simulador o un envío; (b) tablas `ads_*`, porque son del módulo Ads, que Operaciones no puede importar, y para leerlas haría falta tocar pantallas de Ads; (c) una tabla nueva, porque requeriría una migración y no está autorizada.
2. **Dos filas en una transacción en lugar de una sola.** Con una fila el fallo parcial no podría ocurrir. Con dos, la prueba de corte demuestra que la revisión y el aviso van juntos.
3. **No se reutiliza `lib/ads/form-check.ts` ni `lib/ads/landing.ts`.** Son del módulo Ads, y la barrera de arquitectura prohíbe importarlos desde Operaciones. Además, `landing.ts` descarga la web, y aquí nunca hay red. El formulario ficticio es una descripción estructurada, no HTML.
4. **«Aún no empieza» no bloquea.** La revisión de anuncios se hace antes del arranque. Solo bloquean una promoción caducada y unas fechas incoherentes.
5. **La repetición con otra versión no crea otra revisión.** El criterio es «exactamente una vez por promoción». La interfaz explica que hay que descartar el ensayo para repetirlo. Ese descarte solo borra las dos claves ficticias.
6. **No se registra como escenario de «Ejecutar todas» ni del despliegue.** Escribiría en la cuenta de pruebas de producción en cada despliegue. Queda como posible ampliación.
7. Protocolo de decisión: los tres puntos de vista fueron el arquitecto (barrera de módulos, almacén existente), la persona de Ads/landing (vigencia local y control negativo) y seguridad (sin red, cuenta de pruebas, admin). Claude no lanzó la auditoría con otro modelo ni el revisor de código, porque esta sesión no tiene herramienta de subagentes. Codex hizo después la revisión de código y la auditoría UX, y se aplicaron sus correcciones.

## Qué verificar manualmente

1. En `http://127.0.0.1:3000/dashboard/operaciones/pruebas`, con admin, debe aparecer la sección «Promoción de un club (simulación)» bajo Escenarios.
2. «Ejemplo con errores» → «Comprobar»: debe dar el estado bloqueado con cuatro puntos (club, zona, vigencia y control negativo), cada uno con «Cómo corregirlo», y la bandeja no debe cambiar.
3. Corregir a mano, o pulsar «Ejemplo válido», y luego «Reintentar». Debe aparecer «Revisión creada…», una tarjeta pendiente y el aviso simulado.
4. Volver a pulsar debe dar «Ya estaba en la bandeja». Al recargar la página, la tarjeta debe seguir ahí.
5. «Marcar revisada» y después «Descartar ensayo», con confirmación.
6. Editor y lector no ven Pruebas, y en `docker logs kijutech_app` no debe aparecer `ReferenceError`.

## Pruebas (ejecutadas por Codex)

`docker exec kijutech_app pnpm vitest run tests/promo-club.test.ts tests/seguridad.test.ts tests/auditoria.test.ts tests/arquitectura-guardrails.test.ts` y `node scripts/check-architecture-map.js`. Resultado: 20 F3, 49 de seguridad y 70 de arquitectura y auditoría pasan, y el mapa da OK. `tsc` sin errores. La suite completa y el SHA constan en el registro de Brain posterior.

`tests/promo-club.test.ts` usa dos cuentas propias que se borran al final. `fetch` falla ante cualquier llamada a la red, y se comprueba que no hubo ninguna. Cubre:
- **Verificación pura:** el ejemplo válido; el ejemplo con errores, con un arreglo por punto; club normalizado; oferta y fechas, incluida una fecha inexistente o invertida; vigencia alrededor de medianoche en Santo Domingo y en Madrid; zona inválida o distinta; formulario positivo y negativo y destino no simulado; URL ficticia frente a real, con credenciales o con puerto; entrada mal formada o con claves extra.
- **Desde las acciones con sesión real:** un bloqueo que no escribe; la corrección, que crea una revisión y un aviso persistentes, sin nada en la cuenta real; la repetición con la misma versión o con otra; seis llamadas simultáneas, que dejan una sola revisión y un aviso; el corte dentro de la transacción, que no deja nada, y el reintento, que deja uno; marcar revisada, que tampoco reabre; descartar y repetir; aislamiento entre las dos cuentas; los permisos de editor, lector y sin sesión, que son rechazados sin escribir.

## Pendientes detectados

- **F3, intento 1, base `8626bff`.** Observado por Codex: `tsc` sin errores; en Docker pasan 20 pruebas F3, 49 de seguridad y 70 de arquitectura y auditoría, y la comprobación del mapa da OK. El revisor de código y la auditoría UX están hechos y sus correcciones aplicadas. En Chrome, la vista inicial estática aislada no se desborda a 390, 1024 ni 1440 px. **No se ha comprobado la página viva.**
- No hay lint: `package.json` no tiene script `lint`.
- Suite completa y SHA: ver el registro de Brain posterior; aquí no constan.
- La activación real (landing real, campañas, avisos a Eury) no está autorizada y necesitaría una decisión aparte de Enric.

## Reversión

Revertir el commit de esta entrega. No hay migraciones ni ajustes. Si se probó en local, los registros del ensayo son claves `promo_ads_review:*` y `promo_ads_notice:*` de la **cuenta de pruebas**. Se quitan con «Descartar ensayo» y el código anterior los ignora.
