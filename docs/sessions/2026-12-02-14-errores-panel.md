# Errores del panel: causas arregladas y registro sin ruido
**Fecha:** 2026-12-02  
**Rama:** fix/errores-panel  
**Commit:** 72fdfc15

Enric pidió revisar los errores del panel de la herramienta (Errores: 34 abiertos, 1 crítico), comprobarlos en
producción, arreglarlos sin tomar el camino corto, cuidando que no choquen con otros módulos, y pasar la propuesta al
supervisor Fable 5.2 antes de construir. Detalle completo en `docs/ESTADO.md` §6.94.

## Cómo se trabajó
1. Lectura del panel de producción (Chrome, solo lectura) y de `scripts/server-status.sh --errores`: los 34 errores
   abiertos son 12 causas.
2. Cuatro investigaciones en paralelo (solo lectura), contrastadas con el código de `main`. Ojo: la copia principal estaba
   en la rama antigua `feature/ads-paso5`; se trabajó en `.claude/worktrees/errores-panel` desde `main`.
3. Plan con alternativas → **revisión de Fable 5.2**, que encontró tres fallos (ver «Decisiones») y fijó el orden en dos
   tandas.
4. Construcción, pruebas en un contenedor temporal (`docker compose run --rm --no-deps app`, sin arrancar la app),
   revisor de código en cada tanda (tanda 1: aprobado; tanda 2: aprobado con 5 cambios menores, aplicados).

## Qué se construyó
- `scripts/restore-test.sh`: la prueba mensual de restauración espera a `SELECT 1` por TCP (el 1 dic falló porque
  `pg_isready` daba listo antes de existir la base); el fallo guarda la primera línea del error.
- `scripts/server-status.sh`: enseña las líneas de error de psql cuando la prueba de restauración falla (sin `grep -q`).
- `lib/ads/plan-queries.ts` (`pickSimulations`, `method`), `lib/ads/plan.ts`, `lib/ads/plan-rules.ts`,
  `lib/ads/sim-plan.ts`: una simulación por campaña y tipo; guardados secundarios con su propio control; simulador con
  TARGET_CPA UNIFORM + SCALING como Google.
- `lib/core/errors.ts`, `lib/core/error-rules.ts`, `instrumentation.ts`: `reportProcessError` (un fallo de proceso, un
  grupo), sondeos de escáneres a un grupo fijo, «Failed to find Server Action» como aviso de desfase, ecos de proveedor en
  pausa no se anotan.
- `components/new-version.tsx` (nuevo), `components/error-reporter.tsx`, `components/ui/auto-refresh.tsx`,
  `app/(dashboard)/dashboard/layout.tsx`, `bloc-notas.tsx`: barra «Hay una versión nueva · Recargar».
- `lib/core/capabilities.ts` (`needsInput`), `lib/agentes/engine.ts`, `lib/agentes/actions.ts`, `lib/agentes/chat.ts`,
  `lib/operaciones/agent-capabilities.ts`: pedir un dato no es un error; la lista habitual del cliente decide.
- `lib/core/provider-errors.ts` (nuevo), `lib/agentes/integrations.ts`, `lib/core/jobs.ts`, `lib/seo/demanda/demanda.ts`,
  `lib/seo/posiciones/posiciones.ts`: DataForSEO en pausa por saldo o credenciales.
- `lib/agentes/keyword-rules.ts` (nuevo): limpieza de palabras clave para el volumen.
- `lib/seo/mapa/mapa.ts`, `lib/core/jobs.ts` (`hasPendingJobWithPrefix`): mapa de palabras con aviso y una sola cadena.
- `lib/agentes/register.ts`: pausa del directorio de Google por tipo.
- Mapa Visual: `lib/ads/process-map.ts`, `lib/core/errors-process-map.ts`, `lib/seo/salud/process-map.ts`,
  `lib/agentes/process-map.ts`, `lib/core/clients-process-map.ts`. `node scripts/check-architecture-map.js`: OK.
- Pruebas nuevas o ampliadas: `tests/ads-planificacion.test.ts`, `tests/errores.test.ts`, `tests/nueva-version.test.ts`,
  `tests/agente-listas.test.ts`, `tests/mapa-cadena.test.ts`, `tests/proveedores-pausa.test.ts`.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Plan revisado por Fable 5.2** (pedido por Enric). Sus correcciones, adoptadas:
  - Mapa de palabras: mi «clave sin número de ronda» cortaba la cadena (la ronda en curso ocupa su clave) → se mantiene la
    clave por ronda y no se abre otra cadena si ya hay una ronda pendiente.
  - Pausas de proveedor: escritura atómica en SQL (web y trabajador son procesos distintos); el error se reconoce por
    código, no por clase; un 403 no pausa; Business Profile con pausa en memoria (más simple que en base).
  - `net.ts`: el «modo tolerante» de zlib se descartó (daría por buenas páginas truncadas a la auditoría SEO y a las
    propuestas de pausa de Ads); el fallo crítico del 27 nov ya estaba arreglado.
  - Tanda 1 (bajo riesgo) separada de la tanda 2 (cambia trabajos de fondo).
- **Sondeos:** un grupo fijo que cuenta, en vez de descartarlos o crear un contador nuevo: un grupo «ignorado» sigue sumando
  sin avisar, sin tabla ni columna nueva.
- **Versión nueva:** barra con botón, sin recargar sola (podría haber algo sin guardar). Además, con el OK de Enric,
  `NEXT_DEPLOYMENT_ID` = commit en `Dockerfile.dev` (deploy.sh → build-image.sh, validado como hexadecimal): al navegar,
  una pestaña antigua recarga entera. Sin migración ni dependencia nueva.
- **Pruebas sin arrancar la app:** el clasificador del modo automático no permitió `docker start kijutech_app`; las pruebas
  se corrieron con `docker compose run --rm --no-deps app` (el método de la memoria del proyecto).
- **Prueba `ads-diagnostico` (sombra) que falla HOY también en `main`:** depende de la fecha (el simulador genera escenarios
  relativos al día). No era de esta rama, pero bloqueaba `deploy.sh`: un agente lo arregló en `fix/ads-diagnostico-fecha`
  (85bfef29, fusionada aquí). Causa: el simulador solo hace avisar a la clínica, y por los pelos (la competencia apenas pasa
  el umbral y «llamadas a cero» de la misma cuenta se abre unos días sí y otros no). La prueba corre ahora con el reloj fijo
  en el 1 dic 2026 13:00 Madrid y exige que la clínica avise. Batería completa: 1.802 bien; solo `http.test` (8) necesita la
  app sirviendo, como siempre.

## Qué verificar manualmente
- Tras desplegar, en Errores: que no aparecen grupos nuevos de los ya arreglados; marcar resueltos E1, E2 (3 grupos),
  E9, E10, los avisos de herramientas del agente y los «no he podido convertirlo» (ese texto ya no existe en el código).
- Ads → una cuenta → Planificación: al día siguiente (09:45 UTC) el grupo «simulaciones» sale bien.
- Abrir una pestaña, desplegar y volver a ella: debe salir la barra «Hay una versión nueva · Recargar».
- Integraciones → DataForSEO: si sigue sin saldo, debe decir «sin saldo» con la hora de reintento; tras recargar, «Probar».
- Cliente → «Buscar en Google»: Business Profile dice por qué no está, sin anotar un error por clic.
- El 1 ene a las 04:00, la prueba de restauración (o `bash scripts/server-status.sh`) debe salir «ok».

## Pendientes detectados
- Recargar DataForSEO (Enric, dinero). Aprobación de Google para Business Profile (aparcado).
- Opcional: filtro de `Next-Action` no hexadecimal en Caddy.
- Otra tanda: caché en base del directorio de Google; `maxBytes` opcional por llamador en `publicFetch` con pruebas de
  servidor local; aviso de saldo bajo de DataForSEO; `uniqueBy` en `lib/operaciones/watch.ts` (mismo riesgo de «ON
  CONFLICT … a second time» si una tarea sale en dos páginas).
- Simulador de Ads: un diagnóstico que avisa solo unos 5 de cada 30 días; rediseñarlo (cuenta dedicada a «llamadas a cero»,
  competidor claramente por encima del umbral) toca unas 10 pruebas.
- `seo.demanda` va cada 30 días: tras una pausa de DataForSEO, la siguiente pasada automática tarda (ya era así).
- No verificado: códigos exactos de saldo de DataForSEO en el JSON; límites de símbolos de Google Ads; orden real de los
  oyentes de `unhandledRejection` de Next.
