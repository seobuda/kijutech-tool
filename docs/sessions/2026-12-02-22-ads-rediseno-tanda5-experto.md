# Rediseño de Google Ads, tanda 5: «Pregunta a la IA» en cada sección de la cuenta
**Fecha:** 2026-12-02
**Rama:** feature/ads-rediseno
**Commit:** 166d7429

## Qué se construyó
- `lib/ads/expert-questions.ts`: catálogo de 11 preguntas por sección, contexto validado (sección, días, fila), evento del navegador para abrir el panel desde una fila y sección según la ruta.
- `lib/ads/expert-package.ts`: el paquete del experto. Cifras `{cN}` y nombres `{nN}` por referencia; nombres marcados como dato no fiable y sin correos ni teléfonos; comprobación de la respuesta (dígitos o numerales en palabra fuera de una referencia, referencias inventadas) y respuesta de plantilla sin IA.
- `lib/ads/expert-select.ts`: vistas puras. «¿Por qué?» de conversiones y CPL, campañas, palabras que gastan sin convertir (umbral de Poisson: 3 o más esperadas), CPL alto, grupos peores, calidad baja, anuncios flojos, cuota perdida, negativas pendientes, avisos abiertos y la fila elegida.
- `lib/ads/expert-views.ts`: monta el paquete de una cuenta ya validada con lo mismo que leen las pantallas.
- `lib/ads/why-data.ts`: la lógica del «¿por qué?» sale de `porque/page.tsx` (una sola verdad para la pantalla y el chat).
- `lib/ads/expert-router.ts`: de la pregunta libre a la vista con palabras clave, sin IA.
- `lib/ads/expert.ts`: motor. Puerta de gasto, candado por persona, 40 al día, respuesta sin esperar dentro de la acción, Haiku con reintento y caída a plantilla, historial y purga.
- `lib/ads/expert-actions.ts`: tres acciones con permiso «view».
- `lib/ads/expert-evals.ts`: examen del prompt `ads_experto` (4 casos atados a la versión del paquete).
- `app/(dashboard)/dashboard/ads/cuentas/[accountId]/expert-ask.tsx` + `layout.tsx`: botón y panel lateral en todas las secciones de la cuenta.
- `app/(dashboard)/dashboard/ads/_ui/perf-table.tsx` + `rendimiento/page.tsx`: «preguntar a la IA por esta fila».
- `lib/ads/register.ts` (examen y purga), `lib/ads/process-map.ts` (paso `ads-experto`; la comprobación del mapa pasa), `lib/db/schema.ts`.
- `docs/ads/REDISENO-ADS.md` §10.3, `docs/ESTADO.md` §6.99, `tests/ads-experto.test.ts`.

## Migraciones aplicadas
`0100_ads_experto.sql` (aditiva): tabla `ads_expert_questions` con dos índices y el prompt `ads_experto` sembrado activo con `ON CONFLICT DO NOTHING`. El SQL completo está en `lib/db/migrations/0100_ads_experto.sql`.

## Decisiones técnicas tomadas en auto mode
- **Protocolo de decisión:** dos auditorías Opus (REDISENO-ADS §10.1 y §10.2) y la idea de Enric (§10.3). El código calcula; la IA solo redacta.
- **Enrutador sin IA** (directiva de optimización, pregunta 3): elegir entre una docena de vistas es clasificar y las palabras clave bastan. Lo que no encaja se registra como «sin vista»; si son muchas, se añaden palabras o vistas, o un clasificador con Haiku.
- **Haiku 5.5 y no Sonnet** (directiva, pregunta 4): explicar cifras ya calculadas es redactar, no razonar. Si no pasa el examen, se puede cambiar el modelo en `EXPERT_MODEL`.
- **Sin historial reenviado al modelo:** cada pregunta va sola con su paquete (más barato y sin mezclar periodos). El historial se enseña en pantalla y es de la cuenta, compartido por quienes la llevan.
- **Permiso «view»:** es solo lectura. El gasto lo frenan el límite por persona, el candado y la mitad del tope de IA de Ads.
- **Plantilla siempre disponible:** cuenta simulada, examen sin aprobar, tope, respuesta sin verificar o fallo del proveedor responden con las cifras del código, sin IA.
- **Arreglos del revisor:**
  - etiquetas de cifras por referencia;
  - correos y teléfonos fuera;
  - referencias tolerantes y numerales en palabra;
  - fallo del proveedor → plantilla;
  - crítica de inyección del examen sin los nombres;
  - medición rota en «sin convertir»;
  - calidad baja de 3 o menos;
  - el panel reanuda las consultas pendientes.

## Qué verificar manualmente
- En una cuenta, el botón «Pregunta a la IA» junto a las sub-pestañas: abre el panel y las preguntas cambian según la sección (Resumen, Rendimiento, Términos, Datos, Planificación).
- Pulsar una pregunta preestablecida: hasta que se pase el examen, sale la respuesta sin IA con las cifras del código y el pie «Respuesta sin IA».
- **Para encender la IA:** IA → Prompts → `ads_experto` → «Pasar examen» (menos de un céntimo, 4 llamadas a Haiku). Después repetir la pregunta y comprobar que el pie dice «Redactado por IA».
- En Rendimiento, el icono ✦ de una fila abre el panel con «Sobre: <fila>».
- Escribir algo que no encaja («¿qué tiempo hace?»): responde «Todavía no sé responder eso».

## Pendientes detectados
- El botón en Hoy y en la Cartera (son de varias cuentas).
- Revisar las preguntas «sin vista» de Eury (`unansweredQuestions`) para añadir vistas o palabras clave; todavía no tienen pantalla.
- El precio real por pregunta con Haiku: medirlo con 10 preguntas reales (la tabla de precios de reserva no está verificada).
- Los numerales en palabra se comprueban con una lista cerrada; un «un 10 por ciento» escrito con otras palabras podría escaparse.

## Añadido el 2 dic a las 23:45: Hoy y Cartera, y examen aprobado
- `app/(dashboard)/dashboard/ads/expert-ask.tsx` (antes dentro de la cuenta): componente común con cuenta, nombre y sección fijos. Lo usan `finding-card.tsx` (cada tarjeta de Hoy) y `cartera/cartera-table.tsx` (cada fila); solo el del marco de la cuenta escucha las filas de Rendimiento.
- Sección «cartera» en el catálogo; Hoy gana «¿por qué han cambiado las conversiones?».
- Examen de `ads_experto` aprobado en producción (92 %) tras subir el máximo de salida a 3.000 tokens (`04747c25`).
- Arreglos del revisor: etiqueta accesible con el texto visible, historial recargado en cada apertura, sondeo cortado al desmontar y área táctil mayor.
- **Verificar:** en Hoy, «✦ Preguntar» junto al nombre de la cuenta de una tarjeta; en la Cartera, junto a «Rendimiento». El título del panel dice de qué cuenta se pregunta.
- **3 dic, E9d:** sección «Pregunta a la IA» en Aprendizaje (`expertUsage` en `lib/ads/expert.ts`). Verificar: Ads → Aprendizaje, la sección dice «IA encendida» y cuenta la pregunta de prueba de CentrosDym.
- **«1 error nuevo» tras cada despliegue:** era el fallo de las simulaciones de planificación de las 09:45 del 2 dic, anterior a su arreglo (`b4cf45d9`, desplegado). Comprobar el 3 dic después de las 09:45 que no vuelve.
