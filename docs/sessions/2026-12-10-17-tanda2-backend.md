# Tanda 2: tope de gasto en ráfagas, ejecutor humano en webs de cliente y bajos
**Fecha:** 2026-12-10  
**Rama:** feature/tanda2-backend (desde main d721a7e)  
**Commit:** 11b7877

Recomendaciones aprobadas por Enric del informe `docs/INFORME-NOCHE-11DIC.md`: la decisión (b) del tope en ráfagas
(punto 2) y el ejecutor humano robusto en las webs de cliente (punto 9). Además, dos bajos pendientes de
`docs/sessions/2026-12-11-11-revision-global-noche.md` y de `docs/AUDITORIA-SEGURIDAD-11DIC.md` (M1 en los bots de
departamento). Detalle en `docs/ESTADO.md` §6.115.

## Qué se construyó
- `lib/ai/budget.ts`: `getSpend` suma las llamadas en curso de `ai_jobs` (`processing` o `pending`, sin coste ni tokens,
  creadas en los últimos 15 min) con el p90 del `estimated_cost` de la cuenta en 7 días (suelo `UNPRICED_CALL_USD`; sin
  historial `DEFAULT_CALL_USD` = 0,10 $). Devuelve también `inFlightCalls`, `perCallUsd` y `perCallFromHistory`.
  `assertBudget` (vía `checkBudget(…, { admit: true })`) suma en la caché local el coste prudente de cada llamada admitida;
  `needsSpendRead` (pura) obliga a releer la base si lo leído más lo local llega al tope, o tras la primera llamada de una
  cuenta sin historial. Una estimación nunca corta sola: se corta con el dato releído.
- `tests/agencia-presupuesto-rafagas.test.ts` (nuevo): reglas puras, llamadas en curso con p90 y sin historial, filas muertas
  de más de 15 min, ráfaga de 15 × 0,25 $ con tope de 1 $, ráfaga de llamadas que siguen en curso y apagado = 15 de 15.
- `tests/simulacion-mes-agencia.test.ts`: la prueba de ráfaga exige ahora gasto ≤ tope + una llamada (antes era informativa
  y entraban las 15).
- `lib/core/decided-by.ts` (nuevo, núcleo, puro): tipo `DecidedBy` (`persona` con `userId` o `clickupUserId`; `agente`,
  `plazo`, `sistema`) e `isIdentifiedPerson`. `lib/core/capabilities.ts` lo reexporta; `ChangeExecutor` y
  `ApprovalDecision` ganan `decidedBy`; `proposeChange` sin motor pasa `agente`.
- `lib/operaciones/agent-capabilities.ts`: `Executor` con `decidedBy`; autónomo → `agente`; `decideAgentTool` acepta
  `opts.decidedBy` (sin él, `sistema`); la fuente `ops.agent_tool` lo reenvía y fuerza `plazo` si `how` es plazo.
- `lib/operaciones/approvals.ts`: `applyToSource` recibe `decidedBy`; `decideAssignment` pasa la persona (con
  `actor.userId` nuevo y su id de ClickUp); `applyDefault` pasa `plazo`.
- `lib/operaciones/agent-capabilities-actions.ts`, `approval-actions.ts` y `telegram-handler.ts`: el panel pasa el id de
  usuario; el botón `at:ok` de Telegram, el id de ClickUp del miembro que pulsó.
- `lib/web/rules.ts`: `executorAllowed(…, decidedBy)` exige en una web de cliente persona identificada Y nombre humano
  (segunda capa). `lib/web/service.ts` (`applyPatchVerified`, `restoreBackup` con `opts.decidedBy`), `lib/web/register.ts`
  (los tres ejecutores lo reciben; crear una web de cliente lo exige) y `lib/web/actions.ts` (el panel pasa el usuario).
- `tests/web-ejecutor-humano.test.ts` (nuevo): de punta a punta con el motor y el simulador: sin dato, plazo y nombre de
  ejecutor automático no aplican; Telegram (id de ClickUp) y panel (id de usuario) sí. `web-reglas`, `web-revision` y
  `web-agente` ajustadas (con nombre humano y sin dato del núcleo ya no basta).
- `lib/operaciones/kb-videos.ts`: un vídeo ya convertido dice «Ya se convirtió» antes de mirar el tope; a mano, el corte por
  el tope (antes de empezar o a mitad) deja en la fila «No se ha convertido (no gasta ningún intento): …»
  (`manualCutText`, `noteManualCut`) sin gastar intento. `app/(dashboard)/dashboard/conocimiento/[id]/video-box.tsx` no
  pinta «Último intento (0)». Pruebas nuevas en `tests/kb-videos.test.ts`.
- `lib/operaciones/dept-bots.ts`: `saveDeptBot` activa el webhook con `newWebhookSecret()` y guarda la huella;
  `deptWebhookSecretMatches` (huella, o el secreto antiguo si no la hay). `app/api/telegram/webhook/route.ts` la usa.
  `lib/db/schema.ts`: `ops_telegram_bots.webhook_secret_hash`. `tests/organigrama.test.ts`: secreto aleatorio, huella, el
  antiguo ya no vale con huella y sí sin ella.
- Mapa Visual: `lib/operaciones/process-map.ts` (tope duro, vídeos, bots de departamento) y `lib/web/process-map.ts`
  (parche). `node scripts/check-architecture-map.js`: OK.
- `docs/ESTADO.md`: §6.115, bots de departamento (§6), seguridad (§13), cabecera y cronología.

## Migraciones aplicadas
`0111_seguridad_webhook_bots_departamento.sql` (`when` 1800020000000), aplicada en la base local tras el backup
`backups/backup_pre_tanda2_20261210.sql` (en el repositorio principal):

```sql
ALTER TABLE "ops_telegram_bots" ADD COLUMN IF NOT EXISTS "webhook_secret_hash" varchar(64);
```

## Decisiones técnicas tomadas en auto mode
- **Coste prudente de una llamada en curso: p90 del historial de la cuenta (7 días).** Alternativas: `UNPRICED_CALL_USD`
  (1 céntimo: no frena una ráfaga de llamadas de Opus), el máximo (una llamada enorme infla todo) o la media (las de
  embeddings la hunden). El p90 está anclado en el `estimated_cost` real que ya se anota. Sin historial, 0,10 $ y se relee
  tras la primera llamada para aprender.
- **La estimación local solo provoca una relectura, nunca un corte.** Así una estimación alta no para la IA por error; el
  corte siempre sale de la base (que ya incluye las llamadas en curso). Coste: cerca del tope, una consulta por llamada.
- **Ventana de llamadas en curso: 15 min**, el tiempo máximo de una llamada del gateway; una fila más vieja en `processing`
  es un proceso muerto y no cuenta.
- **Persona identificada = id de usuario o id de ClickUp.** Los miembros de Telegram no tienen usuario de la herramienta;
  su identidad comprobada es el id de ClickUp del miembro vinculado (el servidor lo saca del chat, nunca del botón).
- **El tipo vive en `lib/core/decided-by.ts` (puro)** para que `lib/web/rules.ts` siga sin base de datos; el núcleo no
  importa ningún módulo (`tests/arquitectura-guardrails.test.ts` pasa).
- **Sin dato de quién decidió = `sistema`** (nunca persona): falla cerrado.
- **Crear una web propia** sigue con la comprobación por nombre; el dato del núcleo se exige en las de cliente, como pide
  el informe.
- **Corte a mano de un vídeo:** el motivo va en `ops_kb_video_jobs.error` (lo pinta ya la ficha), en estado «pendiente» y
  sin gastar intento; en la tanda sigue sin error (no es un fallo).

## Qué verificar manualmente
- Con «Agencia: tope duro de gasto de IA» encendido y un tope bajo, lanzar varias conversaciones seguidas: deben pararse
  cerca del tope (como mucho una llamada de más) y el gasto de Sistema → Gasto de IA no pasar de ahí.
- Una propuesta de parche en una web de cliente aprobada en Para ti o con «✅ Hacerlo» por Telegram se aplica; la misma con
  el plazo vencido no.
- Ficha de un vídeo con el tope alcanzado: «Convertir vídeo en borrador» deja el aviso «No se ha convertido…».
- Tras desplegar: volver a guardar el bot de Sistema (Agentes → Departamentos) para rotar su secreto; comprobar que sigue
  recibiendo mensajes.

## Pruebas
tsc limpio; `node scripts/check-architecture-map.js` OK (31 automatizaciones, 23 tareas, 8 prompts, 46 tablas, 129 pasos);
vitest (`--testTimeout=900000`) sobre `agencia-*` (fases 1-4, presupuesto y ráfagas), `agentes`, `arquitectura-guardrails`,
`auditoria`, `kb-videos`, `organigrama`, `para-ti`, `seguridad`, `seguridad-noche-11dic`, `simulacion-mes-agencia` y
`web-*` (6 archivos): 22 archivos, 385 pruebas. Falló una (`auditoria`: buscaba `timingSafeEqual` en la ruta del webhook,
que ahora delega en las dos funciones de comparación); prueba ajustada y en verde. Tras el arreglo del revisor,
`kb-videos` otra vez (22).

## Revisor de código (Sonnet)
Veredicto: aprobar con cambios, nada grave. **Medio, arreglado:** el aviso del corte a mano sobrescribía el motivo real de
un vídeo en error u omitido; ahora lo conserva detrás («Motivo anterior: …»), con prueba. **Bajos, sin arreglar:**
`saveDeptBot` activa el webhook antes de guardar la huella (si la escritura en la base fallase justo después, 403 hasta
volver a guardar; se mantiene el orden porque al revés un fallo de Telegram cortaría el webhook que funciona); un dueño
de Telegram sin id de ClickUp cuenta como persona sin identificar (falla cerrado); la doble admisión en la caché local
(ver pendientes). Confirmó que ni el plazo ni el agente pueden pasar como persona, que el id de ClickUp sale del chat y
que las cuentas de gasto no cuentan dos veces la misma llamada.

## Pendientes detectados
- El bloque Seguridad del Mapa Visual (`lib/auth/security-process-map.ts`) no se ha tocado: vive en `lib/auth/`.
- Algunas comprobaciones previas de `assertBudget` que no llaman a la IA en ese momento (p. ej. `kb-videos.ts` antes de
  transcribir, el clustering antes de `callAI`) también suman su coste en la caché local: solo adelantan una relectura,
  nunca cortan. Si molesta, pasar a `checkBudget` sin `admit`.
- Con el tope activo, un vídeo cortado a mano queda «pendiente»: si la automatización `kb_videos` está encendida, la tanda
  lo cogerá cuando haya margen.
