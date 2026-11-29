# Google Ads · tanda 3B «Avisos que llegan bien»
**Fecha:** 2026-11-29  
**Rama:** feature/ads-t3-avisos (desde a26820b1, la integración de la tanda 2)  
**Commit:** 3bd77cdb

## Qué se construyó
Lote 3B de `docs/ads/PLAN-HASTA-CUENTA-REAL.md`: A1, A2, A3, A6 con G8, A7, A9 y R6 (a-d). A4 y A5 quedan fuera (los decide Enric).

- `lib/ads/avisos-rules.ts`: reglas puras nuevas.
  - A2: `isFactFinding` e `isUrgentFinding`. Del tipo 4, solo cuenta como hecho el cero de verdad de ayer.
  - `taskDecision` y `autoBlockedReason` reciben canal, confianza, causa y evidencia (petición del coordinador). Lo que no es interrupción de confianza alta pasa por aprobación con «no es un aviso urgente».
  - Planes por persona: el tope de Telegram (`interruptionPlan`) y el correo (`mailPlan`).
  - Causa común: `commonCauseGroups` y su umbral.
  - Para el dueño: `statusLine`, `updateBlindSince` / `blindSummary` e `isCredentialError`.
  - Botones de respuesta, `taskDescription` y `resolvedTaskComment`.
- `lib/ads/alerts.ts`: reescrito.
  - Lo urgente sale solo y no cuenta para el tope. Lo que pasa del tope se agrupa como mucho cada 2 h.
  - El correo se agrupa cada 15 min (cada 2 h pasados 6 correos en el día). Si un correo agrupado falla, se reintenta junto.
  - Cada aviso lleva el número de cuenta, el enlace al hallazgo y los botones.
  - Los avisos que pueden ser de causa común esperan 10 min antes de salir.
  - En modo sombra, «nuestra fuente sin datos» va al dueño por el bot de Sistema.
  - El parte del dueño sale siempre, con la línea de estado y, los lunes, las reglas ciegas. Las personas pueden pedir el parte también sin nada que decidir.
- `lib/ads/findings.ts`: `evaluateCommonCause` (G8). Abre un hallazgo de agencia `comun:<tipo>`. Los individuales esperan con `notify_state = 'comun'` y vuelven a la cola si el común se cierra.
- `lib/ads/avisos-store.ts`: consultas nuevas de entregas, del último agrupado, de los correos de hoy, de lo ya entregado, de las claves de Telegram de un hallazgo, de las tareas por comentar y de la causa común (retener y soltar).
- `lib/ads/avisos-tasks.ts`:
  - Botones `x:ads:r:<h|y|m>:<hallazgo>` («Ya está», «Lo hago yo», «Mañana»). Responden con el usuario de quien pulsa, que necesita permiso `edit`.
  - `noteResolvedTasks` (A7): comenta en la tarea una vez y no la cierra.
- `lib/ads/decisions.ts`:
  - La tarea se crea con contexto: cuenta y número, campaña, enlace, evidencia y «Qué hacer».
  - Al responder por cualquier vía, los avisos de Telegram pierden los botones.
- `lib/ads/health.ts`:
  - Salud da «crítico» con media cartera sin comprobar (con 4 cuentas o más) o con un error de credencial.
  - Ante un error de credencial se encola «descubrir», como mucho una vez por hora.
  - Se guarda el registro de reglas ciegas y la línea de estado del parte.
- `lib/ads/avisos-views.ts`, `avisos-actions.ts` y `ADS/ajustes/avisos/avisos-tareas-view.tsx`: lista «Cuentas sin gestor de Google Ads» con enlace a la ficha (A9) y casilla «También sin nada que decidir» en el parte de cada persona.
- Núcleo, con cambios aditivos:
  - `lib/core/capabilities.ts`: `ModuleCallbackInput.clickupUserId` y `WorkSource.commentTask`.
  - `lib/operaciones/telegram-handler.ts`: pasa quién pulsó.
  - `lib/operaciones/work-source.ts`: `commentTask` por la bandeja de salida.
- `lib/ads/process-map.ts`: Mapa Visual actualizado. `node scripts/check-architecture-map.js` pasa.
- `docs/ads/DISENO-TECNICO-ADS.md`: apartado «Mejora A1 A2 A3 A6 G8 A7 A9 R6».
- Pruebas:
  - `tests/ads-avisos-llegan.test.ts` (nuevo, 15 pruebas).
  - `tests/ads-avisos.test.ts`: ajustado a A2. El lanzamiento ya no admite automática y los hallazgos de prueba llevan confianza.

## Migraciones aplicadas
Ninguna. Se usan columnas existentes y `ads_settings.state` (`avisosParteVacio`, `avisosCiegas`, `avisosCiegasDia`, `avisosRedescubrir`).

## Decisiones técnicas tomadas en auto mode
- **A2.** Solo es hecho el cero de verdad del 4 (`parada:` con rama «dia» y 0 impresiones ayer), con canal «interrupción» y confianza alta.
  - Lo deducido de impresiones por horas, la caída del 70 % y las desbocadas son estadística.
  - La `desbocadadia` urgente sigue saliendo urgente por su canal, pero sin tarea automática.
  - El lanzamiento (14) sigue urgente, pasa a la fila «estadísticos» de la matriz y ya no admite automática.
  - Una regla guardada como «automática» para el 14 deja de crearse sola: pasa por aprobación.
- **Urgencia sin columna nueva.** El contador del tope excluye los urgentes recalculando con la regla al contar.
- **G8.**
  - Umbral: `max(3, 20 % de las cuentas seguidas)`.
  - Tipos: «sin impresiones» del 1, «parada» del 4 y medición rota.
  - Confianza media. Los individuales se retienen con `notify_state = 'comun'`, sin perderse.
  - El aviso común cuenta como urgente para el tope, porque sustituye a varios.
- **Botones de Telegram.** Hace falta saber quién pulsa: se añadió `clickupUserId` (opcional) al contrato del núcleo. Sin usuario enlazado con permiso `edit`, el botón no hace nada y lo dice.
- **A7.** El comentario en la tarea necesita un contrato nuevo y aditivo (`WorkSource.commentTask`). Operaciones lo implementa con `enqueueOutbox`, nunca directo a ClickUp. Si en un día no se puede comentar, se deja para no atascar a las demás.
- **R6.**
  - El parte del dueño en modo sombra solo lleva el estado de la herramienta, sin hallazgos.
  - El aviso técnico en sombra respeta el horario («fuera de horario, a primera hora»).
- **Enlace profundo a Google Ads (G4).** No se hizo: los parámetros de la URL no están verificados. La tarea y el aviso llevan el número de cuenta para buscarla en la MCC.
- **Escenarios en `lib/ads/sim.ts`.** No se ampliaron: el de la Clínica va justo de margen. La causa común se prueba con cuentas de prueba propias.

## Qué verificar manualmente
- Google Ads → Ajustes → Avisos y tareas:
  - la lista «Cuentas sin gestor de Google Ads» y su enlace a la ficha;
  - la casilla «También sin nada que decidir» se guarda;
  - el 14 aparece en «estadísticos» y no ofrece automática.
- Con los avisos encendidos y una cuenta real:
  - el aviso de Telegram trae el número de cuenta, el enlace (con `BASE_URL` en producción) y los tres botones;
  - al pulsar «Ya está» el mensaje pierde los botones y el hallazgo pasa a seguimiento.
- El parte del dueño de mañana: primera línea «Comprobadas X de Y cuentas · …» aunque no haya nada que decidir.
- En modo sombra: forzar una fuente caída y comprobar que llega «nuestra fuente sin datos» por el bot de Sistema.

## Pendientes detectados
- A4 (guardia fuera de horario) y A5 (acuse y escalado) esperan a Enric. Encajan sobre `isFactFinding`, `ads_alert_deliveries` y los botones de respuesta.
- G4: enlace profundo a la campaña en Google Ads.
- La línea de estado del parte hace una consulta de cobertura por cuenta (una vez al día). Con 25 cuentas, bien; si crece, agruparla.
- Pruebas intermitentes por la base compartida: `ads-compat` falló una vez en serie y pasó sola (también en la base `a26820b1`).
- Revisor: aprobado con cambios. Arreglados los cuatro importantes y tres menores. Quedan menores:
  - `applyRuleResults(null, …)` en la causa común resolvería otro hallazgo de agencia del mismo tipo si algún día existiera.
