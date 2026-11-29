# Google Ads: despliegue de la integración, tanda 1 de la revisión crítica y «Avisos y tareas»
**Fecha:** 2026-11-29  
**Rama:** feature/ads-fable-tanda1 (desde main 03ce4869)  
**Commit:** 9c7afe1d

## Qué se construyó
Sesión de coordinación. El código de cada parte lo hizo un desarrollador en su rama, con su documento de sesión:
`2026-11-29-11-ads-fable-d1.md`, `-ads-fable-d2.md`, `-ads-fable-ux-p0.md` y `-ads-avisos-tareas.md`.

- **Integración del paso 6 y despliegue:**
  - Fusión de `feature/ads-diagnostico` en `feature/ads-integracion`; ver `2026-11-29-10-ads-integracion-diagnostico.md`.
  - `main` avanzó a `03ce4869` y se desplegó con `--migrate` (0084-0092).
  - Verificación: web 200, 93 migraciones, Telegram por webhook sin error, 16 de 16 pruebas simuladas en producción y 0
    errores en el log. Quedó **1 error nuevo en el registro** sin identificar desde el estado de solo lectura; lo revisa Enric
    en Errores.
- **Revisión crítica** `docs/ads/REVISION-FABLE-29NOV.md`: se versiona por fin y se escribe su §6 (recuento y orden de
  ataque). Su §4 (robustez) nunca se escribió y queda marcada como pendiente.
- **Tanda 1 (los 7 P0):** D1 (alarmas de cero), D2 (consultas aisladas y sonda) y UX P0 (U1-U5), en tres ramas paralelas.
- **«Avisos y tareas»** (petición de Enric en esta sesión), con el protocolo de decisión completo:
  - diseño en `docs/ads/DISENO-AVISOS-TAREAS.md` con 3 puntos de vista y 4 alternativas;
  - auditoría independiente de Opus 5.5 en esfuerzo alto: «adelante con cambios», con 3 hallazgos graves y 12 importantes,
    todos incorporados en la v2;
  - construcción en `feature/ads-avisos-tareas`.
- **Integración `feature/ads-fable-tanda1`:** fusión de las cuatro ramas. Los conflictos (diseño técnico, importaciones de
  `decisions.ts`, Mapa Visual y `tests/seguridad.test.ts`) se resolvieron conservando las dos partes. Arreglos de
  integración:
  - `reopenFinding` exige un usuario con id;
  - `para-ti.test.ts` incluye las tareas de Ads del dueño;
  - `OPS_TEST_EMAIL` pasa a la lista de variables solo de desarrollo de `tests/servidor.test.ts`;
  - `tests/ads-avisos.test.ts` deja el registro de la fuente de trabajo como estaba, porque `seo-hito1` heredaba la falsa.
- **Arreglos del revisor de la integración:**
  - reabrir devuelve a «pendiente» la propuesta de tarea caducada;
  - `createTask` registra en el log los conflictos únicos inesperados.
- `docs/ESTADO.md`: §6.82, §6.83, cabecera, §10 (241 tablas, 70 `ads_*`), §16 y §18.
- **Mapa Visual:** lo actualizó cada rama; `node scripts/check-architecture-map.js` pasa (116 pasos en 16 mapas).

## Migraciones aplicadas
`0093_ads_avisos_tareas.sql` (aditiva, journal idx 93, `when` 1799300000000). Copia previa en
`backups/backup_pre_ads_avisos_20261129.sql`; se aplicó dos veces en local con psql. Crea `ads_alert_routes`,
`ads_alert_people`, `ads_alert_deliveries`, `ads_task_rules` y `ads_task_proposals`, y añade a `ops_requests` la columna
anulable `source_key` con un índice único parcial (`WHERE source_key IS NOT NULL`). El SQL literal está en el archivo y en
`docs/sessions/2026-11-29-11-ads-avisos-tareas.md`.

## Decisiones técnicas tomadas en auto mode
- **Orden de la revisión crítica:** primero los 7 P0, repartidos en tres ramas que no tocan los mismos archivos; G5 ya estaba
  hecha con el diagnóstico.
- **«Avisos y tareas», opción C:** reglas en Ads y contratos genéricos y aditivos en el núcleo. Se descartaron:
  - el mínimo, porque no cumple la petición;
  - un centro de avisos de toda la herramienta, porque es demasiado grande y toca módulos congelados;
  - el motor de propuestas de Operaciones, porque su autonomía es por herramienta y no por tipo de aviso, y no deduplica
    por episodio.
- **Lo que cambió con la auditoría:**
  - la aprobación de una tarea es la misma acción que «Encargar»;
  - la propuesta se reclama de forma atómica y el encargo lleva una clave de idempotencia;
  - por defecto el destino es el dueño, y lo que no se puede entregar vuelve a él;
  - el correo interno va con `sendInternalEmail` y se registra en `ads_alert_deliveries` (no en `ops_notifications`);
  - la persona es la ficha de equipo y el gestor, el responsable del servicio;
  - las tareas se crean sin IA y nunca de forma automática en modo sombra.
- **Pruebas en serie** (`--no-file-parallelism`): en paralelo, las pruebas de varios archivos chocaban en la misma base local.
- **No se pudo comprobar:** el error nuevo del registro de producción (sin acceso de lectura a su detalle) y los límites de
  Resend.

## Qué verificar manualmente
- **Errores (producción):** qué es el error nuevo del despliegue del 29 nov a las 11:03.
- **Google Ads → Ajustes → «Avisos y tareas»:**
  - que se vean Enric, Eury y qué le falta a cada uno;
  - que todo esté en «dueño por Telegram»;
  - «Enviarme una prueba» llega.
- **Fichas de equipo:** la de Eury (usuario, Telegram, correo y zona horaria) y el responsable del servicio `google_ads` en
  cada cliente.
- **Ajustes → Sonda de compatibilidad:** pasarla con la primera cuenta real conectada.
- **Cartera:** una cuenta con gasto y sin leads sale en rojo («sin leads · X € gastados»).
- **Acuerdo:** escribir «1.500» y ver «= 1.500,00 €».
- **Tareas:** probar «Crear tarea» solo con la lista «Pruebas Kiju».

## Pendientes detectados
- `tests/ads-terminos.test.ts` falló una vez en la batería completa en serie y pasa siempre sola. Lo más probable es el
  trabajador de la app local (imagen anterior) tocando la misma base; `tests/ads.test.ts` ya era intermitente en `main`.
  Habría que parar el trabajador local mientras corren las pruebas, o aislarlas por cuenta.
- La revisión crítica sigue con su §4 (robustez) sin escribir y con las tandas 2-4 de su §6.
- Por cada parte, en `docs/ESTADO.md` §16:
  - D1: punto 6, los 90 días de histórico;
  - D2: lo que diga la cuenta real;
  - U3: casos de deshacer;
  - G4: enlace profundo;
  - avisos y tareas: fichas, Resend y festivos.
- De la revisión de la integración, menores aceptados:
  - deshacer «Encargar» y volver a encargar crea otra tarea (el mensaje lo avisa);
  - si la subida a ClickUp falló, un reintento con la misma clave devuelve el encargo sin enlace hasta que lo recoja el
    reintento de Operaciones.
