# Brief común para construir en paralelo el módulo Google Ads (29 nov 2026)

Varios desarrolladores trabajan a la vez, cada uno en su **worktree** y su **rama**. Léelo entero.

## Contexto y permisos
- Enric (dueño): «Empieza a construir toda la herramienta, tienes permiso para todo lo referente a este módulo» y
  «sigue con todo sin preguntar». **Paquetes C y D aprobados con las recomendaciones** de
  `docs/ads/INVESTIGACION-GOOGLE-ADS.md` §13.1 (límites de cada fila). El paquete D va **apagado por defecto** detrás de dos
  interruptores: «consulta legal hecha» (cuenta, en `ads_settings`) y «cliente autorizado» (por cliente).
- Siguen prohibidos: escrituras en Google Ads **fuera** del paquete C, enviar nada a clientes sin una persona, dependencias
  nuevas (`pnpm add`), tocar `lib/seo` (congelado), `lib/auth/` (salvo permisos nuevos en `permissions.ts`),
  `app/(login)/`, Docker, `.env`.
- Lee: `CLAUDE.md` (reglas obligatorias), `docs/ads/DISENO-TECNICO-ADS.md`, `docs/sessions/2026-11-2*-ads-paso*.md`,
  el código de `lib/ads/` y lo que te toque de `docs/ads/INVESTIGACION-GOOGLE-ADS.md` (busca por código de capacidad).

## Rama y worktree
- Estás en un worktree aislado. Crea tu rama **desde `feature/ads-paso4`** (pasos 1-4 + Dockerfile con 3 GB para el
  build): `git switch -c <tu-rama> feature/ads-paso4`. Comprueba la rama antes de cada commit. No hagas checkout de otras
  ramas, no fusiones, no hagas push, no despliegues.

## Archivos compartidos (para que la fusión sea fácil)
- **Migración:** usa SOLO el número que te asignen (`00NN_ads_<tema>.sql`, a mano, `CREATE TABLE IF NOT EXISTS`, aditiva) y
  su entrada en `lib/db/migrations/meta/_journal.json` con `idx` = NN y `when` = 1797000000000 + NN × 1000000.
  Tablas nuevas en `lib/db/schema.ts` **al final del bloque Ads**, en un bloque comentado con tu tema.
- **No edites `docs/ESTADO.md`** (lo consolida el coordinador). Sí escribe tu documento de sesión
  `docs/sessions/2026-11-29-HH-ads-<tema>.md` (estructura obligatoria de CLAUDE.md).
- `lib/ads/process-map.ts`, `lib/ads/register.ts`, `components/app-shell/nav.ts`, `tests/seguridad.test.ts`,
  `scripts/check-architecture-map.js`: añade lo tuyo en bloques nuevos y bien delimitados; no reordenes ni reformatees lo
  que ya hay.
- Diseño: añade **tu apartado** al final de `docs/ads/DISENO-TECNICO-ADS.md` con un título `## Paso <tema>`.

## Cómo probar sin reconstruir la imagen (la memoria del PC es justa)
- **No ejecutes `docker compose up --build`** ni `pnpm db:migrate`: el contenedor `kijutech_app` lo comparten todos.
- Para tu migración en la base local: `docker exec -i kijutech_db psql -U kijutech -d kijutech_db < lib/db/migrations/00NN_ads_<tema>.sql`
  (idempotente por `IF NOT EXISTS`; antes, si creas tablas, `docker exec kijutech_db pg_dump -U kijutech -d kijutech_db > backups/backup_pre_ads_<tema>_20261129.sql` con la ruta del repo principal `C:\dev\kijutech-tool\backups\`).
- Para ejecutar pruebas con TU código, copia tu worktree a una carpeta temporal del contenedor (patrón de `scripts/deploy.sh`):
  ```
  tar -c --exclude=node_modules --exclude=.git --exclude=.next . | docker exec -i kijutech_app sh -c 'D=$(mktemp -d /tmp/kiju-<tema>.XXXXXX) && tar -x -C "$D" && ln -s /app/node_modules "$D/node_modules" && cd "$D" && ./node_modules/.bin/vitest run tests/ads-<tema>.test.ts; rm -rf "$D"'
  ```
  y la comprobación de tipos de tus archivos con `./node_modules/.bin/tsc --noEmit -p .` en esa carpeta (pesado: una vez al
  final). Ejecuta solo tus archivos de prueba y `tests/ads*.test.ts`; la batería completa la pasa el coordinador al fusionar.
- `node scripts/check-architecture-map.js` desde tu worktree (Node del host, solo lee archivos: permitido).
- Al final, el revisor de código: herramienta Agent con `subagent_type: revisor-codigo` sobre `git diff feature/ads-paso4...HEAD`.
  Arregla lo grave e importante.

## Calidad
- Protocolo de decisión de CLAUDE.md para lo no trivial (auditoría Opus en esfuerzo alto solo si es caro de deshacer).
- Directiva de IA: código primero; embeddings para similitud; modelo pequeño para lo ambiguo; tope mensual de Ads.
- Regla de UX mínima. Seguridad: guard en toda acción, nada sensible al navegador, `publicError`.
- Modo simulado (`lib/ads/sim.ts`): amplíalo con casos de lo tuyo para que pruebas y pantallas tengan datos.
- La lista cerrada de 15 hallazgos visibles no crece (§7.1): lo nuevo va como evidencia, en la revisión de cuenta o en el lote.

## Commits
Pequeños, en tu rama, terminando con:
```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01KtDSQNknEGU8YU8UCZ1oJF
```

## Respuesta final
10-14 líneas: rama y último commit, qué está hecho, pruebas, revisor, pendientes y decisiones para Enric.
