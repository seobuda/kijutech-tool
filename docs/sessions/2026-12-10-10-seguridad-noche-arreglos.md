# Arreglos [FUERA] de la auditoría de seguridad de la noche del 11 dic
**Fecha:** 2026-12-10  
**Rama:** fix/seguridad-noche-11dic (desde feature/agencia-autonoma, aacd5272; sin fusionar ni desplegar)  
**Commit:** a1cbdb32

## Qué se construyó
Arreglos de `docs/AUDITORIA-SEGURIDAD-11DIC.md`, en el orden de su lista final. Todos se comprobaron leyendo el código antes de tocarlo y todos se reproducían (A1 también con la plantilla del ataque en una prueba).

- `lib/operaciones/automations.ts`, `automation-actions.ts` y `app/(dashboard)/dashboard/operaciones/automatizaciones/page.tsx`: **A1**. `validateTemplate` quita las etiquetas exactas permitidas y falla si queda algún «<» o «>». La vista previa pasa por `previewHtml` (escapa todo y repone solo b, i, u, code y enlaces http/https), también para las plantillas guardadas antes del arreglo.
- `lib/seo/kw-actions.ts`: **M2**. Los clusters y sus palabras se construyen campo a campo con zod; un `projectId`, `id` o `clusterId` colado en `data` se descarta.
- `lib/operaciones/request-actions.ts`: **M5**. `listId` tiene que ser `^\d{1,20}$` y además estar en la caché de ClickUp de la cuenta.
- `lib/ads/lead-store.ts`, `lib/ads/lead-measure.ts` y `lib/core/questions.ts`: **M4**. Llevan `forceApproval: true`.
- `lib/operaciones/telegram-config.ts`, `telegram-actions.ts`, `app/api/telegram/webhook/route.ts`, `ajustes/telegram-ajustes.tsx`, esquema y migración 0107: **M1**.
  - La dirección del webhook sale de `BASE_URL` (`webhookUrlFor`); el panel ya no pide la dirección.
  - Cada activación usa un secreto aleatorio nuevo; se guarda solo su huella SHA-256.
  - Sin huella, se sigue aceptando el secreto antiguo hasta reactivar.
  - La activación queda en `ops_request_events`.
- `lib/operaciones/owner-guard.ts` (nuevo), `profile-actions.ts`, `actions.ts`, `telegram-actions.ts` y `operaciones/telegram/page.tsx`: **A2**.
  - Estas operaciones exigen ser el dueño o `super_admin` cuando tocan lo del dueño: enlazar un usuario a su ficha, cambiar o quitar su miembro de ClickUp, borrar su ficha, cambiar o quitar el token de ClickUp, y regenerar o desvincular su Telegram.
  - Al denegar, `logEvent` (tipo `seguridad`) y aviso al dueño por `enqueueNotification` (`ops_notifications`, nunca Telegram directo).
  - Su enlace de vinculación ya no se pinta a otros admins.
- `lib/operaciones/trust.ts`: **M8**. `clampAutonomy` también con el interruptor apagado (una línea).
- `lib/core/capabilities.ts`, `lib/agentes/engine.ts`, `lib/agentes/register.ts`, `lib/core/errors.ts`, `lib/core/knowledge.ts`, `lib/operaciones/agent-capabilities.ts` y `lib/core/error-rules.ts`: **M7**.
  - Nueva propiedad `external` en `AgentTool`. La llevan `error_detalle`, `errores_lista`, `seo_serp_google`, `ficha_cliente`, `encargos_recientes` y `buscar_conocimiento`.
  - El canal `email` y el uso de esas herramientas ponen `untrustedInput`.
  - `error_detalle` y `fixBrief` etiquetan el mensaje, la traza y el contexto como datos.
- `lib/operaciones/client-actions.ts`: **M6**. `applyClientProposal` descarta `quitar.contactos` si quien la aplica no es admin. Se añadió el caso a «política de borrados» en `tests/auditoria.test.ts`.
- `.gitignore`: **M10**. Ignora `backups/` y `*.sql.gz`. No se ha borrado ningún archivo.
- `scripts/rotate-encryption-key.js`: **M9**.
  - Ahora cubre 12 columnas (con su clave primaria), `agt_integrations.credentials` y 4 claves de `ops_settings`.
  - Probado en seco contra la base local: 7 valores, todo OK y sin escribir nada.
- Bajos rápidos:
  - `telegram-handler.ts`: el bloque `dl_note` va antes del corte del dueño.
  - El webhook responde 404 si la cuenta no es un UUID.
  - `isSeoProcessKey` usa `Object.hasOwn`.
  - `/api/pruebas/run` compara bytes.
  - `/api/errores` y las dos rutas de audio rechazan por `content-length`.
  - `integrations.ts`, `dept-bots.ts`, `inbound-email-rules.ts` y `telegram-config.ts` ya no tienen valor de reserva de `AUTH_SECRET`.
- `tests/seguridad-noche-11dic.test.ts` (nuevo, 34 pruebas): una por hallazgo, con la lista que se pidió.
- `tests/arquitectura-guardrails.test.ts`: excepción con motivo. El script de rotación nombra el refresh token de Ads.
- `docs/ESTADO.md` §13: una línea por arreglo.

## Migraciones aplicadas
`0107_seguridad_webhook_telegram.sql` (`when` 1799980000000; al fusionar pasó a `0110_seguridad_webhook_telegram.sql`, `when` 1800010000000), aplicada en local tras `backups/backup_pre_seguridad_20261211.sql`:

```sql
ALTER TABLE "ops_telegram_config" ADD COLUMN IF NOT EXISTS "webhook_secret_hash" varchar(64);
```

## Decisiones técnicas tomadas en auto mode
- **M1, compatibilidad:** sin huella guardada se acepta el secreto antiguo. Así el webhook de producción no se cae al desplegar. El agujero solo se cierra al pulsar «Activar webhook» después de desplegar. Se guarda la huella y no el secreto cifrado, para no añadir otro valor a la rotación.
- **A2:**
  - Se guardaron también «borrar la ficha del dueño», «quitar el token» y «desvincular su Telegram», porque son rodeos de las mismas cuatro vías.
  - La primera conexión de ClickUp (sin token previo) la sigue haciendo cualquier admin.
  - El aviso usa `kind: 'health'` con `toOwner`, que va al chat de Sistema si está listo.
- **M7:** también se marcó `errores_lista` (sus títulos salen de `/api/errores`).
- **M5:** no se cambió `clickup.ts`, que es compartido.

## Qué verificar manualmente
- Tras desplegar, en Sistema → Telegram: «Volver a consulta periódica» y después «Activar webhook» para rotar el secreto. Comprobar que el bot responde.
- Con un admin que no sea Enric: ver que no puede enlazar la ficha de Enric ni regenerar su enlace, y que a Enric le llega el aviso «Intento bloqueado».
- En Automatizaciones, la vista previa sigue mostrando negritas y enlaces.

## Pendientes detectados
- **Orden de la 0107:** `feature/agencia-autonoma` ya tiene 0108 (`when` 1799990000000) y 0109 (`when` 1800000000000). Si una base aplica esas antes que la 0107, Drizzle se salta la 0107 sin avisar y fallaría todo `select` de `ops_telegram_config`. La SQL es idempotente: al fusionar, conviene darle un `when` mayor que el máximo o desplegarla antes.
- **A2:** si el dueño no es `super_admin` y su ficha aún no tiene usuario enlazado, solo un `super_admin` puede enlazarla. Abrir ese primer enlace a cualquier admin reabriría el agujero.
- **M7:** leer `ficha_cliente` o `encargos_recientes` deja en «aprobación» los cambios del resto del turno, y el correo siempre. Eso recorta la autonomía de `actualizar_cliente` y de los encargos. Lo decide Enric.
- **Telegram:** `saveTelegramToken` (cambiar de bot) desvincula también al dueño. Es una molestia, no una vía para quedarse con el dueño.
- **M1:** `setWebhook` va antes de guardar la huella. Si el `UPDATE` fallara, todos los mensajes darían 403 hasta reactivar. La ventana es mínima.
- **M1:** los bots de departamento siguen con su secreto derivado de `AUTH_SECRET`.
- **Para Enric:** A3, M3 (decisión, sin cambiar), M11, M12, el resto de [LOGIN] y Docker. El bloque Seguridad del Mapa Visual está en `lib/auth/security-process-map.ts`: no se ha tocado.
- El volcado `backups/kijutech_dump_20260822.sql` sigue en disco (ahora ignorado). Borrarlo lo decide Enric.

Mapa Visual: `node scripts/check-architecture-map.js` pasa (no hay procesos ni tablas nuevas que mapear). tsc sin errores.
