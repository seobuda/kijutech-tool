# Cabina del piloto (M1 del modelo operativo), tanda 1
**Fecha:** 2026-12-13  
**Rama:** feature/ejecucion-agentes  
**Commit:** 7e2230b

## Qué se construyó
Modelo operativo aprobado por Enric el 13 dic (`docs/MODELO-OPERATIVO-IA.md`): lo que pueda ejecutar la IA no lo hace una
persona; la persona pilota. Diseño técnico de M1 en `docs/M1-CABINA-PILOTO.md` (auditado por Fable 5.2).

- `lib/core/capabilities.ts`: la tarjeta gana `expected`, `measure` y `risk`. Se añaden las familias de piloto (`PILOT_FAMILIES`, `TaskTypeDef.family`, `taskFamily`), `ApprovalDecision.checked` y `recordExecution` / `setExecutionRecorder`.
- `lib/db/schema.ts` + `lib/db/migrations/0113_cabina_piloto.sql`: cuatro tablas nuevas `ops_*` (abajo).
- `lib/operaciones/cabina.ts`, que reúne:
  - pilotos por familia;
  - tarjetas por persona, con la trampa inyectada;
  - retos de un solo uso;
  - verificaciones y su barrido;
  - calibración y feedback;
  - `decideAsPilot`.
- `lib/operaciones/cabina-check.ts` (renombrado desde `pilot-check.ts`): cuándo se pide la pregunta, la pregunta misma y la huella de la tarjeta.
- `lib/operaciones/cabina-trap.ts`: siembra de la trampa, cuándo toca y texto de la alerta (puro).
- `lib/operaciones/cabina-actions.ts`: verificar (editor de la familia), pilotos y frecuencia de trampas (administración).
- `lib/operaciones/card-actions.ts`: `decideCardAction` pasa a permiso de editor, con la familia comprobada en el servidor. Se añaden `startChallengeAction` y `answerChallengeAction`.
- `lib/operaciones/cards.ts`: rechaza «aplicar» sin la pregunta cuando hace falta y pasa `checked` a la fuente.
- `lib/ads/action-card.ts`, `lib/seo/plan/action-card.ts` y sus `approval-source.ts`: resultado esperado, medida, riesgo y familia.
- `app/(dashboard)/dashboard/cabina/` (Mi cabina, Pilotos, Feedback) y `para-ti/verification-card.tsx`. `para-ti/page.tsx` añade la sección «Pendiente de verificar» y la trampa. `para-ti/action-card.tsx` añade «Esperamos», la pregunta y la alerta de la trampa.
- `components/app-shell/nav.ts`: «Mi cabina» en el menú para editores.
- `lib/app-wiring.ts`: `wireExecutionRecorder()`.
- `lib/operaciones/process-map.ts`: carril «Cabina del piloto» (3 pasos). `node scripts/check-architecture-map.js` pasa.
- Pruebas:
  - `tests/cabina.test.ts` (15, con base de datos) y `tests/cabina-check.test.ts`;
  - `tests/seguridad.test.ts` (acciones nuevas; `decideCardAction` pasa a la lista de editor);
  - `tests/nav-roles.test.ts` (espacio nuevo).
  - La batería completa da 2.463 bien.
- `docs/ESTADO.md` §6.126, cabecera y cronología.

## Migraciones aplicadas
`0113_cabina_piloto.sql` (aditiva; aplicada en local tras `backups/backup_pre_cabina_20261213.sql`): crea
`ops_card_challenges`, `ops_card_traps` (índice único parcial: una trampa activa por persona), `ops_card_verifications` y
`ops_pilot_calibration`, con sus índices y restricciones. No toca tablas existentes. El SQL completo está en el archivo.

## Decisiones técnicas tomadas en auto mode
- **Trampas, de dónde sale el error:** se siembran con cualquier tarjeta pendiente de la cuenta, no solo con las de la familia del piloto. Con solo las suyas casi nunca había otro tipo ni otro cliente; lo detectó la prueba.
- **«Mi cabina» como espacio del menú** (entre Mis tareas y Para ti): es la pantalla principal de los pilotos, que son editores y no ven Para ti.
- **Barrido de verificaciones al abrir la pantalla** (Mi cabina o Para ti), en vez de un proceso periódico nuevo. Es suficiente mientras no haya ejecutores; se revisará con el primero.
- **Comprobación de permisos dentro de cada acción**, no en una función auxiliar: la auditoría estática lo exige.
- **La pregunta solo existe en riesgo medio o alto.** Hoy todas las tarjetas son de riesgo bajo, así que no aparece hasta el primer ejecutor real. Una trampa no puede forzar el riesgo, porque se delataría.

## Revisión de código (Fable 5.2): aprobar con cambios, los 7 arreglados en 7e2230b
- MEDIA: decidir podía crear la trampa sobre la misma tarjeta → las acciones leen sin crear ni caducar trampas, y la decisión lleva la huella de la tarjeta vista.
- MEDIA: tarjeta bloqueada si el resultado esperado era corto → un solo criterio para exigir y preparar la pregunta.
- MEDIA: tras fallar se acertaba sin leer → el reintento pregunta por el otro tema (o no se enseña la correcta); la calibración cuenta solo el primer intento.
- MEDIA: «Pendiente de verificar» quedaba oculto tras los vacíos de Para ti → fuera de filtros y estados vacíos, y cuenta en el total.
- MENOR: doble clic tras resolver una trampa → lo cierra la huella.
- MENOR: la trampa se saltaba barreras → ahora aplica las mismas que la tarjeta real.
- MENOR: avisos de Telegram sin escapar del todo → `escapeHtml`.
- Pruebas nuevas en `tests/cabina.test.ts` para cada arreglo; la batería completa da 2.466 bien.

## Qué verificar manualmente
- Mi cabina con un usuario editor:
  - sin familia asignada, sale «Aún no pilotas ninguna familia de trabajo»;
  - con familia, salen sus tarjetas.
- Mi cabina → Pilotos (administración): guardar titular y suplente y la frecuencia de trampas.
- Para ti sigue igual para administración, con «Esperamos: …» en las tarjetas del plan SEO y de Ads.
- Mi cabina → Feedback: vacío con su mensaje.

## Pendientes detectados
- Tanda 2: el primer ejecutor real que llame a `recordExecution` (negativas de Ads con G2). Hasta entonces «Pendiente de verificar» estará vacío.
- «Deshacer» y «que lo corrija la IA» solo anotan y avisan. Ejecutarlos espera al primer ejecutor (punto 4 de la auditoría).
- La pregunta solo se exige en Para ti y en la cabina. Telegram, el plazo vencido y las pantallas de cada módulo no la piden: son vías internas y por eso es aceptable. Los ejecutores deben comprobar `checked`.
