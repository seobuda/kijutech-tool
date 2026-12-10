# Bloque G: vídeos de ClickUp → borradores de conocimiento (construido, probado y SIN lanzar)
**Fecha:** 2026-12-10  
**Rama:** feature/videos-conocimiento  
**Commit:** 20d937fe

## Qué se construyó
- `lib/operaciones/kb-videos.ts`: el proceso completo. Pide los adjuntos de la tarea por el cliente con contador, descarga el vídeo con tope de tamaño y de tiempo, lo transcribe, lo ordena con IA y guarda el borrador por el núcleo. Lleva una fila por entrada (idempotencia), hasta 3 intentos, el tope de gasto por tanda, los trabajos de la cola del núcleo (`ops.kbvideo`, `ops.kbvideo.tanda`), la tarea del planificador `runKbVideoQueue` y las lecturas de la pantalla.
- `lib/operaciones/kb-videos-rules.ts` (puro): tipos de vídeo que acepta Gemini, elección del vídeo, estimación de coste con los precios marcados como NO verificados, coste real según lo que cobra Gemini, duración del MP4 sin ffmpeg (átomo mvhd), detector de contraseñas dichas en voz alta, conversión del JSON del prompt en borrador y limpieza de URLs y claves en los errores.
- `lib/operaciones/kb-video-transcribe.ts`: transcripción con Gemini. Hasta 14 MB el vídeo va en la propia petición; si pesa más, sube por la Files API y se borra al terminar. La clave va en la cabecera `x-goog-api-key`, la resolución es baja, el modelo no «piensa», escribe «[credencial omitida]» en lugar de claves y avisa si la respuesta se corta por `MAX_TOKENS`.
- `lib/operaciones/kb-videos-actions.ts`: `convertVideoAction` y `tryVideoBatchAction`, las dos con permiso admin. Solo encolan.
- `lib/operaciones/kb-video-evals.ts`: examen del prompt con 3 transcripciones inventadas, registrado en `registerOperacionesPromptEvals`.
- `lib/core/knowledge.ts`: `applySourceDraft`, una función genérica del núcleo para un borrador hecho desde un material de origen. Es atómica: solo actúa en los estados permitidos, guarda lo anterior y el texto original previo en `edit_notes`, conserva los enlaces, pone el estado «Pendiente de revisar» y nunca publica.
- `lib/operaciones/clickup.ts`: `getTaskFiles` (1 petición por vídeo, con el contador; devuelve tipo y tamaño).
- `lib/operaciones/transcribe.ts`: exporta `resolveGeminiKey` para reutilizar la clave.
- `lib/operaciones/automations.ts`: automatización `kb_videos`, **apagada por defecto**. Valores: 5 vídeos por tanda, tope de 100 céntimos por tanda y 100 MB por vídeo (máximo 200).
- `lib/operaciones/telegram-worker.ts`: paso «vídeos de conocimiento». Solo encola, como mucho una vez por hora y solo con el interruptor encendido.
- `lib/operaciones/agent-capabilities.ts`: registra los dos tipos de trabajo.
- Pantallas:
  - `app/(dashboard)/dashboard/conocimiento/videos-panel.tsx`: resumen, coste estimado y «Probar con 5». Sale en «Para más tarde» y en «Pendientes de revisar».
  - `[id]/video-box.tsx`: «Convertir vídeo en borrador» con el coste estimado y el último error.
- Mapa Visual:
  - nuevo paso `ops-au-kbvideos` en `lib/operaciones/process-map.ts`;
  - el prompt añadido en `map-live.ts`;
  - paso `kb-videos` en `lib/core/knowledge-process-map.ts`.
  - `node scripts/check-architecture-map.js` pasa: 23 automatizaciones, 21 tareas, 8 prompts y 44 tablas.
- `docs/ESTADO.md` §6.106.
- Pruebas:
  - `tests/kb-videos.test.ts`: 17 pruebas con ClickUp, descarga, transcripción e IA simulados.
  - `tests/seguridad.test.ts`: las 2 acciones nuevas se niegan a quien no es admin.

## Migraciones aplicadas
`lib/db/migrations/0108_kb_videos.sql` (`when` = 1799990000000), aditiva. Se aplicó en local con `drizzle-kit migrate` después del backup `backups/backup_pre_videos_20261211.sql`. En la BD local es la fila 109, porque otra rama ya había aplicado su 0108 con 1799980000000; al fusionar hay que **revisar la numeración del journal**. Contenido:

```sql
CREATE TABLE IF NOT EXISTS "ops_kb_video_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"article_id" uuid NOT NULL,
	"status" varchar(12) DEFAULT 'pendiente' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"video_url" varchar(500),
	"video_name" varchar(255),
	"video_bytes" integer,
	"mime_type" varchar(80),
	"duration_sec" integer,
	"transcript" text,
	"cost_usd" numeric(10, 6),
	"error" text,
	"requested_by" integer,
	"started_at" timestamp,
	"finished_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "ops_kb_video_jobs_status_check" CHECK ("ops_kb_video_jobs"."status" IN ('pendiente', 'procesando', 'hecho', 'error', 'omitido'))
);
-- FK a tenants (cascade), kb_articles (cascade) y users (set null)
CREATE UNIQUE INDEX IF NOT EXISTS "ops_kb_video_jobs_article_unique" ON "ops_kb_video_jobs" USING btree ("article_id");
CREATE INDEX IF NOT EXISTS "ops_kb_video_jobs_status_idx" ON "ops_kb_video_jobs" USING btree ("tenant_id", "status");
INSERT INTO "ai_prompts" (...) VALUES ('ops_kb_video_entrada', ...) ON CONFLICT ("key") DO NOTHING;
```
(El texto completo del prompt está en el archivo .sql.)

## Decisiones técnicas tomadas en auto mode
Se siguió el protocolo de decisión. Los tres puntos de vista fueron arquitecto, operaciones de agencia y seguridad/costes. Después hubo una auditoría con Fable, y el revisor de código pasó con Sonnet.
1. **Transcripción con Gemini, no con OpenAI.** El encargo daba por hecho que `transcribe.ts` era OpenAI, pero es Gemini. La transcripción de OpenAI está en `lib/agentes/voice.ts`, que es otro módulo y que Operaciones no puede importar por las barreras; además no acepta .mov y su tope es de 25 MB. Gemini acepta el vídeo tal cual (mp4, webm, mov) sin ffmpeg, cosa necesaria porque la imagen no lo tiene y el Dockerfile no se toca. Usa la misma clave y el mismo ajuste que la voz del Bloc, llega a 2 GB con la Files API y **ve la pantalla**, que en un tutorial es la mitad de la información. Descartadas: OpenAI (por la barrera y los formatos) y añadir ffmpeg (es una línea roja).
2. **Ordenar con Haiku** (`claude-haiku-5-5`, como las demás extracciones del proyecto). Es extraer y ordenar, no razonar (directiva de IA, punto 4). Coste de ~0,002 $ por vídeo. Si el proveedor activo no es Anthropic, el gateway usa el modelo configurado. No se usan embeddings porque hay que redactar pasos, no clasificar.
3. **Cola del núcleo (`lib/core/jobs.ts`)** en lugar de procesar en el planificador. Fue un hallazgo grave de la auditoría: un vídeo habría parado los avisos y metido 100 MB en la web. Los botones y el planificador solo encolan; el trabajador procesa un vídeo cada vez, con latido cada 30 s.
4. **Tabla propia `ops_kb_video_jobs`**, una fila por entrada, para la idempotencia, los intentos, el motivo y el coste. La transcripción se borra de ahí al terminar y queda en un solo sitio: el texto original de la entrada. Así funciona «Volver a redactar desde el original».
5. **Sin aviso por Telegram**: serían 59 avisos. Los borradores se revisan en la pestaña.
6. **Tope por tanda.** Antes de descargar cada vídeo se estima su coste por el tamaño, suponiendo poco peso por minuto para no quedarse corto. Un vídeo que no cabe en lo que queda vuelve a la cola sin gastar. Uno que no cabría nunca queda como «no se puede», para no bloquear la cola (hallazgo del revisor).
7. **Contraseñas.** Se pide a Gemini que no las escriba. Hay un detector de la forma hablada y de claves con forma conocida; si salta, el vídeo queda como «no se puede», no se guarda la transcripción y no se llama a la IA de texto.

**Auditoría (Fable).**
- Graves, arreglados: el planificador frenado (cola del núcleo), el reclamo de trabajos atascados sin límite de intentos (ahora con límite) y las contraseñas en voz (detector y «[credencial omitida]»).
- Medios, arreglados: el núcleo pisaba el trabajo de Enric (UPDATE atómico, lo anterior en `edit_notes`, la tanda solo toca «Para más tarde») y el tope quedaba ciego sin precio (ahora usa la estimación).
- Leves, arreglados: la clave en la cabecera y el aviso de transcripción cortada.
- Sin hacer: la fase de inventario previa (ver pendientes).

**Revisor (Sonnet).** Ningún grave. Medios arreglados: la tanda atascada con un vídeo caro y la entrada pisada por el botón o la tanda. Leves arreglados: la cancelación hacia Gemini, el delimitador de la transcripción y `finishJob` solo si sigue en curso. Leves pendientes: ver abajo.

**No verificado:** los precios y límites de Gemini (14 MB en la petición, Files API, `mediaResolution`), que los adjuntos de ClickUp traigan `size` y `mimetype`, y que la clave de Gemini sea de pago (en el nivel gratuito Google puede usar los datos).

## Coste estimado de convertir los ~59 vídeos (precios NO verificados)
- Transcribir: ~0,0078 $ por minuto a resolución normal (258 tokens de vídeo y 32 de audio por segundo, a 0,30 y 1,00 $ por millón, más la salida a 2,50 $ por millón). Con la resolución baja que se pide debería costar menos.
- Ordenar: ~0,002 $ por vídeo.
- **Por vídeo de 8 minutos: ~0,06 $. Los ~59 vídeos: unos 3,7 $.** Con vídeos de 3 minutos serían ~1,5 $; con vídeos de 15 minutos, ~7 $.
- El coste real de cada llamada queda en Gasto de IA (`ai_jobs`, funciones `kb_video_transcripcion` y `ops_kb_video_entrada`) y en `ops_kb_video_jobs.cost_usd`.

## Qué verificar manualmente (pasos para que Enric lo lance)
1. Fusionar y desplegar con `--migrate` (la migración es aditiva). Antes, revisar la numeración de la 0108 frente a las otras ramas.
2. Comprobar en IA y modelos que hay una clave de Gemini (la misma de la voz del Bloc) y que es de pago.
3. Conocimiento → «Para más tarde»: debe salir el recuadro «Vídeos de ClickUp → borradores» con cuántos quedan y el coste estimado.
4. Pulsar **«Probar con 5»**. Gastará como mucho el tope de la tanda (1 $ por defecto). Recargar a los pocos minutos y revisar en «Pendientes de revisar» los borradores con su vídeo. En la ficha, «texto original» lleva la transcripción.
5. Si están bien, se pueden hacer más tandas a mano o encender **Automatizaciones → «Vídeos de ClickUp → borradores de conocimiento»** (5 por hora).
6. En Gasto de IA, comparar el coste real con el estimado y ajustar el tope si hace falta.
7. Para un vídeo concreto: en su ficha, «Convertir vídeo en borrador» (también reintenta los fallidos u omitidos).

## Pendientes detectados
- **Al fusionar con `feature/agencia-autonoma`**: la barrera G4 exigirá `assertBudget` (`lib/ai/budget.ts`) antes de `transcribeVideo` y de `structureTranscript`. En `main` todavía no existe.
- Fase de inventario sin IA (consejo de la auditoría): una pasada de 59 peticiones a ClickUp que anote el tipo y el tamaño de cada adjunto antes de gastar. Ahora se sabe al convertir cada vídeo.
- `article_id` único supone un vídeo por entrada. Si una tarea tiene varios, solo se convierte el primero.
- «Cambiar» y «Volver a redactar» rehacen con `kb_redactar_entrada`, que corta el texto original a 8.000 caracteres. En vídeos largos se pierde el final de la transcripción.
- La descarga va entera a memoria (pico de ~2× el tamaño). Por eso el tope del panel es de 200 MB como mucho.
- Si `transcribeVideo` falla después de que Gemini haya cobrado (por ejemplo, al leer la respuesta), ese coste no se suma al tope de la tanda.
- La estimación de Haiku es fija (0,002 $); con transcripciones muy largas el coste real es algo mayor.
- Provisional: los vídeos siguen alojados en ClickUp, que se sustituye en 2027. Hay que pasarlos a Drive al revisar las entradas (el aviso de la importación sigue en la solución anterior, guardada en `edit_notes`).
- Los precios de `KB_VIDEO_PRICING` están marcados como no verificados (`verified: false`); hay que confirmarlos y añadir el modelo de Gemini a `ai_model_pricing`.
