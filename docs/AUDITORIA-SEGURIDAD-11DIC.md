> Auditoría de seguridad (bloque E), solo lectura, Fable 5.2 con esfuerzo alto, 11 dic 2026, sobre feature/agencia-autonoma. Copia íntegra. [LOGIN] y [ENRIC] los decide Enric.

# Auditoría de seguridad de `feature/agencia-autonoma` (solo lectura)

**Conclusión:** no hay ningún hallazgo crítico ni fuga entre cuentas explotable hoy. Hay 3 hallazgos altos, 12 medios y una lista de bajos; casi todos son escaladas dentro de la misma cuenta (admin → dueño, editor → más de lo previsto) y huecos en las barreras nuevas de esta noche. Lo nuevo (aprobaciones, confianza, calidad, aprendizaje) está bien guardado en lo esencial: todas las acciones tienen guard y filtran por cuenta, y nada se activa sin persona.

**Método:** leí yo mismo Telegram, sesión, OAuth de Agentes, motor de agentes y todo lo nuevo; tres subauditores (Fable) barrieron las 73 acciones `'use server'`, las rutas de API y la infraestructura. Comprobé leyendo el código cada hallazgo de ellos que cito. Nada se ejecutó contra la app ni en navegador; «verificado» significa leído hasta la consulta o el `fetch`.

Marcas: **[FUERA]** se arregla sin tocar login; **[LOGIN]** toca `app/(login)/` o `lib/auth/`; **[ENRIC]** toca arnés, compose o Dockerfile.

## ALTO

### A1. XSS almacenado en la vista previa de Automatizaciones (admin → super_admin o dueño) [FUERA]
- **Evidencia:**
  - `lib/operaciones/automations.ts:490` solo valida atributos si la etiqueta se cierra con `>` dentro de la plantilla.
  - `automations.ts:503` deja pasar un `<b` o `<a` sin cerrar.
  - `automations.ts:516` rellena los huecos después de validar, con muestras que llevan HTML (`:114`, `:281`, `:298`, `:353`, `:364`).
  - `app/(dashboard)/dashboard/operaciones/automatizaciones/page.tsx:51` renderiza la plantilla guardada y `automatizaciones-view.tsx:278` la pinta con `dangerouslySetInnerHTML`.
- **Comprobación:** copié la lógica de validación a un script aislado. La plantilla `Hola <b onmouseover=alert(document.domain) style=position:fixed;inset:0 {detalle}` pasa la validación y el `>` de la muestra cierra la etiqueta con su manejador. No lo probé en navegador.
- **Explotación:** un admin guarda esa plantilla (`saveAutomationAction`, permiso `admin`). Quien abra Sistema → Automatizaciones ejecuta el script en su sesión; la CSP no tiene `script-src`. Con la sesión de un super_admin se crea otro super_admin; con la del dueño se aprueban correos a clientes.
- **Arreglo:** en la vista previa, escapar todo y reponer solo las etiquetas exactas, como `tgHtml()` en `pruebas-view.tsx:38-44`. En `validateTemplate`, quitar las etiquetas válidas y fallar si queda algún `<` o `>`.

### A2. Cualquier admin puede convertirse en «quien lleva las operaciones» [FUERA]
Las barreras «solo el dueño» de esta rama (subir a autónomo, confianza, presupuesto, «se hace» al vencer) valen lo que vale el rol admin. Cuatro vías, todas con guard `admin` y sin registro:
1. `lib/operaciones/profile-actions.ts:216-241` (`setProfileWebUser`): enlaza su usuario a la ficha del dueño; `lib/operaciones/inbox-owner.ts:28` decide con `profile.userId === user.id`.
2. `profile-actions.ts:111-114`: mover el miembro de ClickUp del dueño a su ficha.
3. `lib/operaciones/actions.ts:19` (`saveClickUpToken`): el dueño pasa a ser el usuario del token nuevo.
4. `lib/operaciones/telegram-actions.ts:165` (`regenerateLinkCode`) sobre el miembro del dueño: el enlace se pinta a cualquier admin (`operaciones/telegram/page.tsx:56`) y `/start <código>` sobrescribe el chat aunque ya estuviera vinculado (`telegram-handler.ts:140-149`).

- **Qué consigue:** aprobar respuestas de correo a clientes con texto corregido, decidir propuestas de agentes, subir herramientas a autónomo y cambiar confianza y presupuesto.
- **Alcance:** si hoy el único admin es Enric, no es explotable.
- **Arreglo:** que esas cuatro operaciones, cuando tocan la ficha, el miembro o el token del dueño, exijan ser ya el dueño o `super_admin`, dejen `logEvent` y avisen al dueño por Telegram.

### A3. El arnés permite ejecutar cualquier cosa sin preguntar [ENRIC]
- **Evidencia (regla verificada, explotación sospecha: necesita una inyección de prompt en la sesión de desarrollo):**
  - `.claude/settings.json:34`: `Bash(docker compose run --rm --no-deps -T *)`. El `*` admite `-v` y cualquier comando, así que esquiva el `deny` de `~/.ssh` y de `ssh`.
  - `:35` permite `bash scripts/deploy.sh*` y no hay `ask` para `Edit(scripts/**)`: editar el script y lanzarlo ejecuta como root en producción.
  - No hay `deny` ni `ask` de `Read(.env)`.
  - El archivo versionado no tiene las entradas que CLAUDE.md describe (preguntar al editar `lib/db/schema.ts` y migraciones, prohibir `curl|wget … | sh`). No miré otras capas de ajustes.
- **Vector:** `scripts/server-status.sh:77` imprime en la terminal de Claude mensajes de error que puede escribir cualquier usuario con sesión (ver M7).
- **Arreglo:** acotar la línea 34 al comando exacto, añadir `ask` para `Edit(scripts/**)` y para `Read(.env)`, y alinear CLAUDE.md con el archivo.

## MEDIO

### M1. `activateWebhook` acepta cualquier host y le entrega un secreto que no se puede rotar [FUERA]
- **Evidencia:** `lib/operaciones/telegram-actions.ts:239-254` solo valida `^https://`; `lib/operaciones/telegram-config.ts:122-127` deriva el secreto de `AUTH_SECRET` y la cuenta, fijo para siempre.
- **Explotación:** un admin apunta el webhook a su servidor, recibe los mensajes del equipo con la cabecera del secreto y restaura la URL. Con ese secreto puede enviar a `/api/telegram/webhook` pulsaciones falsas «desde» el chat del dueño, incluso tras perder el rol.
- **Arreglo:** ignorar el parámetro y usar `BASE_URL` (como `email-agent-actions.ts:43`); secreto aleatorio guardado y regenerado en cada activación.

### M2. Asignación masiva en clusters: escritura en proyectos de otra cuenta [FUERA]
- **Evidencia:** `lib/seo/kw-actions.ts:357` (`.values({ projectId, ...data })`), `:368` (`.set(data)`), `:491` (`.set({ ...data, … })`). `data` llega del navegador sin validar.
- **Explotación:** un editor de otra cuenta llama `createKwCluster(<proyecto propio>, { …, projectId: <proyecto ajeno> })`: el guard valida el primer argumento y la fila cae en el proyecto ajeno, visible en su tablero y en su `/share`. Solo escritura y exige conocer el UUID. Latente con una sola cuenta real.
- **Arreglo:** construir el objeto campo a campo o validar con zod; prueba que mande `projectId` ajeno dentro de `data`.

### M3. Aprobar y reescribir un correo a un cliente solo pide `admin` [FUERA, decisión de Enric]
- **Evidencia:** `lib/core/comms-actions.ts:17` (`requirePermission('admin')`, con `subject` y `body` libres) frente a `lib/core/comms.ts:199-202` («siempre los decide el dueño»). `approveEmailReplyAction` sí exige al dueño.
- **Arreglo:** exigir al dueño por una capacidad registrada en el núcleo, o corregir el comentario si la intención es admin.

### M4. Tres caminos a un cliente sin aprobación forzada [FUERA]
- **Evidencia:** `lib/ads/lead-store.ts:302` y `lib/ads/lead-measure.ts:98` llaman a `createClientMessage` sin `forceApproval`, con asunto y cuerpo libres y permiso `edit`. Igual `prepareQuestionsSendAction` (`lib/core/questions-actions.ts:141`).
- **Explotación:** con la política por defecto («siempre») quedan pendientes. Si un cliente o la cuenta tienen «nunca» (`comms-rules.ts:43-47`), un editor envía texto libre desde el buzón de la agencia sin que el dueño lo vea. ESTADO §13 dice que la lista semanal sale «con aprobación».
- **Arreglo:** `forceApproval: true` en las tres, como ya hacen `lib/ads/revision.ts:652,669`.
- **Lo que sí está bien:** lo que escribe un agente siempre pasa por persona (`comms-rules.ts`, `mustApprove`).

### M5. `createRequest` mete `listId` sin validar en la ruta de la API de ClickUp [FUERA]
- **Evidencia:** `lib/operaciones/request-actions.ts:116` (`z.string().min(1)`), `sync.ts:181`, `clickup.ts:482` (`/list/${listId}/task`). `sendNoteRequests` sí valida contra la caché (`note-actions.ts:269-274`).
- **Explotación:** un editor envía `listId: '../team/<id>/space?'` y hace un `POST` a otra ruta de ClickUp con el token personal del dueño. No comprobado contra la API real.
- **Arreglo:** `^\d{1,20}$` y que la lista exista en `getStructure`.

### M6. Un editor borra contactos de un cliente, contra la política de borrados [FUERA]
- **Evidencia:** `lib/operaciones/client-actions.ts:302-310` (`applyClientProposal`, `edit`) → `client-write.ts:357-361` y `:488` (`deleteContact`). El borrado directo es de admin (`lib/core/client-actions.ts:126`).
- **Arreglo:** descartar `quitar.contactos` si no es admin, igual que `withContract`; añadir el caso a la prueba «política de borrados».

### M7. La marca de «contenido de fuera» solo cubre las lecturas web [FUERA]
- **Evidencia:** `lib/agentes/engine.ts:181` es el único punto que pone `untrustedInput`. No lo activan el canal de correo ni las herramientas que devuelven texto de terceros: `error_detalle`, `seo_serp_google`, `ficha_cliente`, `encargos_recientes`, `buscar_conocimiento`. `lib/agentes/learning/register.ts:27` sí trata el correo como externo; `proposeOrRun` (`agent-capabilities.ts:122`) no.
- **Explotación (sospecha):** con una herramienta en autónomo, un texto plantado en un resultado de Google, un correo reenviado por el dueño o un error del navegador puede disparar un cambio interno sin persona. `/api/errores` acepta 2.000 caracteres de cualquier lector (`route.ts:34`) y los lee el Técnico de mantenimiento, automático por defecto (`lib/core/errors.ts:614,864`); ese mismo texto va al bloque «para pasar a Claude Code» (`error-rules.ts:183-187`).
- **Por defecto no pasa:** todo está en «con aprobación». El riesgo sube ahora que la escalera de confianza ofrece subir a autónomo con un botón.
- **Arreglo:** marcar `untrustedInput` cuando el canal es correo o el turno usa esas herramientas (una propiedad `external: true` en la definición); etiquetar mensaje y traza como datos en `error_detalle` y `fixBrief`.

### M8. El tope por clase no se aplica con «Agencia: confianza» apagada [FUERA]
- **Evidencia:** `lib/operaciones/trust.ts:86-87` devuelve la autonomía base sin `clampAutonomy` cuando el interruptor está apagado (su valor por defecto).
- **Explotación:** si `actualizar_cliente` está en autónomo, una edición que quita contactos o da de baja (clase «borrar» por contenido, `agent-capabilities.ts:811`) se ejecuta sola. Es la única herramienta con clasificador de contenido.
- **Arreglo:** aplicar `clampAutonomy(cls, base)` siempre.

### M9. La rotación de `AI_ENCRYPTION_KEY` deja sin rotar la mayoría de los secretos [FUERA]
- **Evidencia:** `scripts/rotate-encryption-key.js:35-40` cubre 4 columnas. Quedan fuera bots de departamento, conexiones de clientes, todo Google Ads, integraciones de Agentes y las claves guardadas en `ops_settings` (Resend, DigitalOcean, administración de Anthropic).
- **Consecuencia:** tras una fuga, el script dice «Listo», se cambia la clave y lo demás queda indescifrable sin error.
- **Arreglo:** ampliar la lista y añadir una prueba que falle si aparece un `encrypt(` o una columna `*_encrypted` sin entrada.

### M10. Volcado completo de la base sin ignorar en Git [FUERA]
- **Evidencia:** `backups/kijutech_dump_20260822.sql` sale como no versionado y `git check-ignore` no lo cubre; `.gitignore:47` solo ignora `backup_*.sql`. Contiene la tabla `users`.
- **Arreglo:** añadir `backups/` y `*.sql.gz` a `.gitignore`. Borrar el archivo lo decide Enric.

### M11. `watchdog.env` (token del bot en claro) entra en la imagen de producción [ENRIC]
- **Evidencia:** `scripts/deploy.sh:187` lo escribe en `/opt/kijutech`, `Dockerfile.dev:15` hace `COPY . .` y `.dockerignore:4-5` solo excluye `.env` y `.env.*`. No comprobado en la imagen real.
- **Arreglo:** añadir `*.env`, `.watchdog_state*` y `DEPLOYED*` a `.dockerignore`.

### M12. Sesión sin caducidad absoluta ni cierre en el servidor [LOGIN]
- **Evidencia:** `proxy.ts:19-33` vuelve a firmar la cookie con 24 h nuevas en cada GET; `signOut` (`app/(login)/actions.ts:107-112`) solo borra la cookie.
- **Consecuencia:** una cookie robada se mantiene viva indefinidamente hasta que cambie la contraseña.
- **Arreglo:** fecha de inicio de sesión en el token con máximo absoluto (p. ej. 30 días) y un contador de sesión por usuario que el cierre incremente.

## BAJO

**Lo nuevo de esta noche**
- **Fallo funcional, no de seguridad:** el motivo de un rechazo delegado se pierde en silencio. `lib/operaciones/telegram-handler.ts:403` corta con `if (!isOwner) return` antes de llegar a `dl_note` (`:421`), así que «📝 Con motivo» solo funciona para el dueño. Sin prueba que lo cubra. Arreglo: subir el bloque `dl_note` por encima de la línea 403.
- `lib/operaciones/approval-actions.ts:37-43`: al editar una regla no se mira la fuente anterior. Teórico: hoy ninguna fuente delegable es de clase humana.
- `lib/ai/budget.ts:132-141`: el tope «duro» se lee con caché de 60 s y falla en abierto si no puede leer el gasto.
- Aplicar un arreglo del mecánico cambia `ai_prompts`, que es global (mismo problema que S3).

**Rutas y acciones**
- `app/api/telegram/webhook/route.ts:24-28`: la cuenta no se valida como UUID; un valor cualquiera da 500 y ruido en el registro de errores.
- `app/api/pruebas/run/route.ts:19`: una cabecera con un carácter no ASCII da 500 en vez de 404.
- `app/api/errores/route.ts:28-29` y las dos rutas de audio leen el cuerpo entero antes del límite; Caddy no limita.
- `lib/core/knowledge-actions.ts:108`: un lector lanza redacciones con IA y avisos al dueño sin tope.
- `lib/seo/content-plan-actions.ts:41-52`: un editor mete texto libre sin límite en un prompt (misma clase que S6).
- `lib/seo/cierre-actions.ts:102-106`: «Consultar ahora» de Autoridad se salta el interruptor de admin.
- `lib/seo/vigilancia/rules.ts:29`: `k in SEO_PROCESSES` acepta `constructor` y encola trabajos basura.
- `lib/ai/actions.ts:98-116`: un admin pisa la clave de plataforma por la vía de clave propia (solo si la cuenta lo permite).
- `lib/ai/actions.ts:227-245` y `lib/seo/competitor-actions.ts:113-134`: consulta antes del guard.
- `lib/seo/competitor-scraper.ts:447`: lee la respuesta entera antes de recortar (bomba de compresión).
- `/share` sigue vivo con el proyecto archivado y sin `noindex`.

**Infraestructura**
- `lib/core/error-rules.ts:41`: la limpieza de secretos no casa el token de Telegram dentro de una URL (`…/bot123:AA…`). Hoy no filtra porque `telegram.ts` lo sustituye antes.
- `scripts/backup.sh:53`: `rclone delete --min-age 30d` sin `--include`; copias sin `umask`.
- `scripts/watchdog.sh:31`: token en la línea de comandos.
- `scripts/rollback.sh:24-26` no restaura los scripts que cron ejecuta como root.
- Docker [ENRIC]: app como root, la app usa el superusuario de Postgres, etiquetas flotantes, instalación sin `--frozen-lockfile`.
- Cifrado (`lib/ai/encryption.ts`): AES-256-GCM con IV aleatorio, correcto; una sola clave y sin datos asociados.

**Login [LOGIN]**
- `lib/auth/rate-limit.ts`: el bloqueo es solo por correo. Permite dejar fuera a Enric con 5 intentos cada 15 min, no hay límite por IP y la comprobación y el registro no son atómicos.
- `app/(login)/actions.ts:166`: `deleteAccount` devuelve la contraseña al navegador en el error.
- JWT HS256 con algoritmo fijado, cookie `httpOnly`, `secure`, `sameSite=lax`: correcto. No existe restablecimiento de contraseña.

## Ya conocido que sigue abierto
- **S2/S3.** Variante a tener presente: `lib/ai/gateway.ts:73-99` no filtra por cuenta las claves de plataforma, así que el super_admin de otra cuenta podría colar la suya y recibir las llamadas de Kijutech.
- **`AUTH_SECRET` con valor de reserva:** `|| 'dev'` en `lib/agentes/integrations.ts:823,831` y `?? ''` en `telegram-config.ts:123`, `dept-bots.ts:35`, `inbound-email-rules.ts:142`. Latente: el compose de producción exige la variable. [FUERA]
- CSP sin `script-src` (es lo que hace explotable A1), secretos de desarrollo en el historial y copias solo en el droplet.

## Dependencias
Ninguna CVE que pueda afirmar para las versiones resueltas (next 16.4.5, react 19.3.1, jose 6.0.11, postgres 3.4.9). [NV] para lo publicado después. `drizzle-orm 0.43.1`: recuerdo un aviso de 2026 sobre escapado de identificadores [NV]; el código tiene 0 usos de `sql.identifier`. No hay librerías de markdown, saneado ni subida de archivos, ni `postinstall`.

## Revisado sin hallazgo
- Botones de Telegram (`ap:`, `at:`, `ag:`, `dl:`, `cl:`, `x:`): todos comprueban en el servidor quién pulsa y reclaman de forma atómica; el código de vinculación es aleatorio y de un solo uso.
- Correo entrante: firma con caducidad y DMARC obligatorio para tratar un correo como del dueño.
- OAuth de Ads y de Agentes; escritura en Google Ads por la puerta única; GAQL; `sql.raw`; `lib/core/net.ts` contra SSRF y DNS rebinding.
- Avatares (lista blanca con comprobación de bytes).
- Aprendizaje y calidad: nada pasa a activo sin persona; consultas filtradas por cuenta.

## Arreglos [FUERA] por orden
1. A1: escapar la vista previa y endurecer `validateTemplate`.
2. M2: lista blanca de campos en `kw-actions.ts`.
3. M5: validar `listId`.
4. M4: `forceApproval: true` en los tres envíos.
5. M1: webhook con `BASE_URL` y secreto rotatorio (necesita una columna nueva, aditiva).
6. A2: exigir dueño o `super_admin` en las cuatro operaciones, con registro y aviso.
7. M8 y M7: tope por clase siempre, y marca de contenido externo en correo y herramientas.
8. M6: borrado de contactos solo admin.
9. M10 y M9: `.gitignore` y lista completa de rotación con su prueba.
10. Bajos rápidos: `dl_note`, UUID en el webhook, `Object.hasOwn`, longitudes de `Buffer` en `/api/pruebas/run`, límite de cuerpo por `content-length`, quitar los valores de reserva de `AUTH_SECRET`.

Para Enric: A3, M3 (decisión), M11, M12 y el resto de login y Docker.

El script de comprobación de A1 está en `C:\Users\seobu\AppData\Local\Temp\claude\s\857052406425\scratchpad\tpl-check.js` (fuera del repo; no toqué ningún archivo del proyecto).
