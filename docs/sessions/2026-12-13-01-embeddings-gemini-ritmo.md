# Embeddings de Gemini a ritmo (y despliegue de la tanda 2 de Ads)
**Fecha:** 2026-12-13  
**Rama:** fix/embeddings-gemini-ritmo  
**Commit:** dbcc373  

## Qué se construyó
- `lib/ai/clustering/layers/1-embeddings.ts`: `embedTextsGemini` pide los textos de uno en uno, con 4 peticiones
  a la vez como mucho y una salida cada 700 ms. El ritmo se comparte en todo el proceso.
  - `classifyGemini429` lee qué límite saltó (por minuto o diario) y cuánto pide esperar Gemini.
  - Ante un 429 por minuto, espera y reintenta ese texto sin perder los ya calculados.
  - Ante el límite diario, falla en seguida con `GeminiRateLimitError`, y el mensaje dice cuál saltó al principio.
- Tras el revisor de código, el cálculo tiene un **plazo por llamada** (240 s por defecto, de reloj de pared) y un
  **modo parcial** (`embedTextsPartial`). El ritmo vive en `globalThis`.
  - `lib/ads/term-ai.ts` y `lib/ads/terms.ts`: los términos son parciales y van primero los de más gasto; el plazo es
    200 s en la cola y 45 s desde el botón.
  - `lib/core/knowledge.ts`: 8 s de plazo para un texto suelto.
  - `lib/seo/mapa/mapa.ts`: plazo igual a su presupuesto, tandas de 60 y su reintento solo para otros proveedores.
- `tests/embeddings-gemini.test.ts`: 8 pruebas sin red, con plazo y ritmo con reloj falso: clasificación, concurrencia, reintento, límite diario,
  rendición y errores que no se reintentan.
- `lib/ads/process-map.ts`: la nota de IA de la sintonía explica el ritmo.
- `docs/ESTADO.md` §6.122.

Antes, en la misma sesión, se arregló la simulación de un mes (rama `fix/simulacion-mes-reloj`) y se desplegó la
tanda 2 de Ads en `e19f70c` (ver `docs/sessions/2026-12-12-23-ads-recorte-tanda2.md`).

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **El arreglo va en la capa común, no en Ads.** Así sirve a todos los que piden embeddings: Ads, conocimiento,
  mecánico de calidad y mapa de SEO.
- **Ritmo de unas 85 peticiones por minuto, fijo.** Queda por debajo de las 100 por minuto supuestas de la capa
  gratuita; esa cifra no está verificada. Con una clave de pago irá algo más lento de lo necesario, pero es un cálculo
  semanal en segundo plano, así que no se ha hecho configurable.
- **El límite diario no se espera.** Esperar no lo arregla, y así el fallo dice la verdad.
- **Esperas acotadas por plazo de reloj** (lo pidió el revisor): cada espera dura entre 5 y 65 s, con 4 reintentos, y
  nada pasa del plazo de la llamada. Un trabajo de la cola de 600 s ya no puede morir por tiempo sin guardar nada.
- **Lote desde el botón con 45 s**: si no da tiempo, esos términos los decide el juez, como antes sin embeddings, y la
  pasada diaria completa la similitud.

## Qué verificar manualmente
- La próxima sintonía de Ads (semanal) y el lote de términos de una cuenta real deberían terminar sin 429. Se puede
  comprobar en la actividad del equipo o en IA → trabajos, en las filas `ads_sintonia_embeddings` y
  `ads_terminos_embeddings`.
- Si vuelve a fallar, el mensaje dirá «límite diario» o «límite por minuto». Con «límite diario», la salida es pagar
  Gemini u otro proveedor de embeddings.

## Pendientes detectados
- `tests/ads-hoy-carga.test.ts` («hoyScreenData pinta lo mismo… con menos consultas») falló una vez en la batería
  completa (13 dic, sobre ba63155) y pasó sola y en la batería de `deploy.sh`. Es intermitente y anterior a este cambio.
- El primer intento de despliegue (6c3be9e) lo paró `next build` por un tipo (`Promise<unknown>`). Vitest no comprueba
  tipos y `tsc` sobre el proyecto entero se queda sin memoria con el límite por defecto: hace falta
  `NODE_OPTIONS=--max-old-space-size=3072`. Producción no se tocó.
- Los vectores de referencia de términos (servicios de la ficha, hasta 60) se vuelven a pedir en cada pasada: no están
  en caché. Desde el botón pueden comerse casi todo el plazo de 45 s. Mejora futura: guardarlos por texto y modelo, como
  en el mapa de SEO.
- `embedTexts` no recibe la señal de cancelación del trabajo (bajo, ya existía).
- El mensaje exacto del 429 de producción no se ha visto: no llega al registro de errores, solo a `ai_jobs.error`.
- La cifra de 100 por minuto y 1.000 al día de la capa gratuita sigue sin verificar.
