# Embeddings de Gemini a ritmo (y despliegue de la tanda 2 de Ads)
**Fecha:** 2026-12-13  
**Rama:** fix/embeddings-gemini-ritmo  
**Commit:** eae0912

## Qué se construyó
- `lib/ai/clustering/layers/1-embeddings.ts`: `embedTextsGemini` pide los textos de uno en uno, con 4 peticiones
  a la vez como mucho y una salida cada 700 ms. El ritmo se comparte en todo el proceso.
  - `classifyGemini429` lee qué límite saltó (por minuto o diario) y cuánto pide esperar Gemini.
  - Ante un 429 por minuto, espera y reintenta ese texto sin perder los ya calculados.
  - Ante el límite diario, falla en seguida con `GeminiRateLimitError`, y el mensaje dice cuál saltó al principio.
- `tests/embeddings-gemini.test.ts`: 6 pruebas sin red: clasificación, concurrencia, reintento, límite diario,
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
- **Esperas acotadas:** cada espera dura entre 5 y 65 s, con 4 reintentos y 4 minutos en total por llamada. Así un
  trabajo de la cola no queda colgado.

## Qué verificar manualmente
- La próxima sintonía de Ads (semanal) y el lote de términos de una cuenta real deberían terminar sin 429. Se puede
  comprobar en la actividad del equipo o en IA → trabajos, en las filas `ads_sintonia_embeddings` y
  `ads_terminos_embeddings`.
- Si vuelve a fallar, el mensaje dirá «límite diario» o «límite por minuto». Con «límite diario», la salida es pagar
  Gemini u otro proveedor de embeddings.

## Pendientes detectados
- El mensaje exacto del 429 de producción no se ha visto: no llega al registro de errores, solo a `ai_jobs.error`.
- La cifra de 100 por minuto y 1.000 al día de la capa gratuita sigue sin verificar.
