# Despliegue en producción (DigitalOcean)

**Servidor:** droplet `kijutech-brain` (Frankfurt, Ubuntu 24.04, 2 GB + 2 GB de swap, Docker). **Dirección:** `https://brain.kijutech.com`
(registro `A` en Cloudflare, sin proxy de momento). **Acceso:** solo SSH con clave (`~/.ssh/kijutech_brain`). Firewall: solo 22, 80 y 443.
Backups de DigitalOcean activados (semanales). Sin secretos en este documento.

## Archivos
- `docker-compose.prod.yml`: Postgres (pgvector) + app + Caddy. Solo Caddy publica puertos.
- `Caddyfile`: HTTPS automático hacia la app.
- En el servidor, `/opt/kijutech/`: el código, el `.env` (permisos 600, secretos NUEVOS, distintos a los de desarrollo) y `backups/`.
- Variables opcionales del `.env` (`PAGESPEED_API_KEY`, `RESEND_API_KEY`, `DO_API_TOKEN`, `OPS_APP_DROPLET`, `AGT_TTS_MODEL`, `AGT_STT_MODELS`): `docker-compose.prod.yml` las pasa una a una (D7, 18 nov). Una variable nueva que lea el código se añade allí; `tests/servidor.test.ts` lo comprueba. Tras cambiar el `.env`: `docker compose -f docker-compose.prod.yml up -d` (recrea la app).

## Subir una versión
**Atajo (11 nov):** `bash scripts/deploy.sh` hace los pasos 1-3 y verifica (migraciones, web, Telegram y errores en logs);
`bash scripts/deploy.sh --migrate` además hace el backup con `pg_dump` antes y aplica las migraciones con la imagen nueva en un
contenedor de un solo uso ANTES de sustituir la app (desde el 17 nov: si la migración falla, la app anterior sigue en marcha). Exige que
`main` local coincida con `origin/main`.

**Protocolo de publicación por riesgo, fase 0.** Antes de publicar comprueba [Dirección](DIRECCION.md) y el estado del encargo. Los permisos locales del ejecutable no sustituyen esa decisión.

- El control local necesita Git y Python 3.10+ del equipo de desarrollo. No instala dependencias en la aplicación. La primera columna del marcador DEPLOYED del servidor identifica la versión de origen. Los marcadores nuevos guardan el SHA completo. Un prefijo anterior solo se acepta si identifica un único objeto Git y es un commit. Una rama o etiqueta homónima no sustituye al objeto. La versión de destino es el SHA completo de main tras la fusión. No uses como origen un commit intermedio elegido para reducir el alcance.
- Consulta previa sin conexión al servidor desde PowerShell. Sustituye la base por la realmente observada y añade `--migracion` en todos los pasos si corresponde. Si el nivel por efecto supera el mínimo de la herramienta, declara el más alto con `--riesgo alto` o `--riesgo medio`.

```powershell
$base = 'SHA_VERIFICADO_DEL_SERVIDOR'
$candidato = git rev-parse main
python -I -X utf8 scripts/brain.py control $base $candidato
```

La salida 2 indica control pendiente o un error de lectura. El comando de control no registra nada. Usa los siguientes pasos solo con evidencia real.

1. La sesión que construye pone la rama al día con main y lanza `revisor-codigo` y, si cambia interfaz de cualquier área, `auditor-ux`, con el rango exacto (`git diff $base $candidato`) y sin indicar modelo. `auditor-ux` no ejecuta comandos: guarda el diff en un archivo temporal, fuera del repositorio, y pásale la ruta. Cuenta como interfaz todo `app/` (salvo `app/api/`), `components/`, `lib/` (salvo `lib/db/`), estilos y manifiestos: los textos visibles están repartidos y no se adivina cuáles pintan. Si alguno bloquea o falta algo, registra `python -I -X utf8 scripts/brain.py registrar $base $candidato corregir --evidencia "ID y referencia del fallo"`. Existe además el evento `revisado` para una inspección sin aceptación. Ambos anulan la aceptación anterior del mismo alcance. Un bloqueo de calidad del mismo rango impide publicar.
2. Solo con el dictamen del agente delante, registra `python -I -X utf8 scripts/brain.py registrar $base $candidato validado --veredicto aprobar --evidencia "ID y referencia a pruebas y dictamen"` (o `aprobar-con-cambios`, con los cambios ya hechos o apuntados). Para el diseño, lo mismo con `auditado-ux`. El control anota el modelo que fija el archivo del agente en ese commit y rechaza Opus. La revisión se conserva al fusionar solo si el producto es idéntico, salvo `docs/sessions/` y `docs/ESTADO.md`. Cualquier otro cambio obliga a revisar de nuevo. Es una declaración local: evita olvidos, pero no demuestra por sí sola que el agente se ejecutó.
3. En alto riesgo, solo Enric, tras ver versión, motivos y efectos, puede registrar `python -I -X utf8 scripts/brain.py registrar $base $candidato autorizado --confirmo $candidato --evidencia "ID y decisión concreta"`. Es una declaración local, no una firma criptográfica ni un permiso permanente. Ningún agente debe autorizarse. Si cambia un límite o el riesgo, vuelve a evaluar el alcance.
4. Antes de publicar se comprueba la misma pareja de versiones y el modo de migración. La existencia de una marca de pruebas de Docker no elude el control. El paquete se crea con el hash fijado. Si hay migración, se comprueban de nuevo el marcador del servidor y el dictamen local al terminar la copia, antes de subir. Evita publicar en paralelo, ya que el control no bloquea el servidor. El procedimiento conserva el mecanismo de reversión. No uses el método manual para saltarte el control.
5. El script registra `desplegado` tras comprobar el marcador. Si falta el registro o hay una reversión, reconciliar con la versión real y aportar evidencia antes de actualizarlo manualmente. Ante un uso real observado, añade `en-uso`. Solo estos hitos permiten afirmar los resultados respectivos. Una reversión requiere reconfirmar la versión activa.

El historial de revisión es una ayuda operativa local en el directorio Git común (`brain-fase0`), compartida por worktrees de esa copia. No se envía al servidor. Quien tenga escritura local puede modificarlo. No sustituye una protección independiente en el remoto. No copies credenciales, correos ni comentarios privados en evidencias. La publicación exige también:

- **`deploy.sh` se niega si:**
  - no estás en `main` o hay cambios sin commit;
  - los tipos del proyecto entero, las pruebas (Vitest) o la comprobación del Mapa Visual fallan sobre el commit exacto que se sube. Se pasan en una copia temporal dentro del contenedor local `kijutech_app`, que tiene que estar en marcha;
  - hay migraciones pendientes en producción y no se pidió `--migrate`.
- **Antes de compilar:** guarda la imagen en marcha como `kijutech-app:previous`, y la versión desplegada en `/opt/kijutech/DEPLOYED.previous`.
- **Verificación con vuelta atrás:** espera hasta 60 s un 200 de la web y cuenta los errores de JavaScript del contenedor nuevo. Si algo falla y no hubo migración, ejecuta solo `scripts/rollback.sh`. Con migración no vuelve solo, porque la base ya cambió: lo decide Enric.
- **Si todo va bien:** anota la versión en `/opt/kijutech/DEPLOYED` y borra las imágenes sin etiqueta (`docker image prune -f`).
- **Pruebas simuladas en producción (19 nov, fase 2):** tras la verificación, `deploy.sh` lanza `scripts/run-scenarios.sh --despliegue <commit>`: los escenarios internos de Sistema → Pruebas, en la cuenta de pruebas aislada (nada sale a Telegram, ClickUp ni a la IA). Si alguno falla y no hubo migración, vuelve sola a la versión anterior; con migración, avisa y lo decide Enric. El de ClickUp real no se pasa al desplegar.
- **Aviso al chat de Sistema (20 nov, organigrama):** `deploy.sh` deja el resultado en la cola de avisos de la app con `scripts/notify-sistema.sh` (en el servidor, por SSH): «Desplegado» sin sonido o «Despliegue fallido» con sonido. Sale por el bot de Sistema si está listo; si no, por el principal. Al terminar, regenera `/opt/kijutech/watchdog.env` con `scripts/watchdog-env.mjs` para que el vigilante externo avise por el bot de Sistema en cuanto esté listo (si falla, se queda el que había).
- **`bash scripts/rollback.sh`:** vuelve a mano a `kijutech-app:previous`. La que falló queda como `kijutech-app:failed`. Solo cambia el código, no la base.
- **`bash scripts/server-status.sh [--logs | --errores [palabra]]`:** estado de producción en solo lectura (versión, contenedores, web, Telegram, latido, errores, avisos, pruebas simuladas y pruebas pedidas pendientes, copias, cron, disco, memoria y log). Con `--errores`, los últimos 25 fallos del registro de errores de la cuenta real con su mensaje (opcionalmente, solo las zonas que contienen la palabra, p. ej. `crear_encargo`). Claude no tiene SSH libre.
- **Permisos de Claude Code:**
  - `.claude/settings.local.json` (no versionado) permite sin preguntar `git checkout main`, `git merge --no-ff …`, `git push origin main`, `bash scripts/deploy.sh`, `rollback.sh` y `server-status.sh`.
  - `bash scripts/deploy.sh --migrate` está en «ask»: siempre pregunta.
  - En la configuración global de Enric (`~/.claude/settings.json`, `autoMode`) se quitaron los bloqueos del push a main y del `psql` local, y se describió este protocolo.

Pasos a mano:
0. En el PC: `bash scripts/test-commit.sh` (tipos del proyecto entero, pruebas y Mapa Visual). Con 6 procesadores o más en Docker va en 4 partes a la vez, cada una con su copia temporal de la base local (`kiju_ci_…`, se borran al acabar); `PARTES=1` la pasa como antes. La imagen solo comprueba los tipos de la aplicación.
1. En el PC: `git archive --format=tar.gz -o <ruta>/kijutech.tgz HEAD` (solo lo versionado, sin `.env`).
2. `scp` al servidor y descomprimir en `/opt/kijutech/` (sin tocar `.env` ni `backups/`).
3. En el servidor: `bash scripts/build-image.sh` (hace `docker compose -f docker-compose.prod.yml build app` con prioridad baja de CPU y disco para que la app en marcha siga respondiendo; al terminar devuelve la prioridad normal, y la verificación final comprueba que la app tenga prioridad 0).
4. Si hay migraciones (antes, backup con `pg_dump`): `docker compose -f docker-compose.prod.yml run --rm --no-deps app pnpm db:migrate`.
5. `docker compose -f docker-compose.prod.yml up -d`.

## Base de datos de una instalación nueva
Migraciones (crean el tenant Kijutech y los 4 roles) + copia de los prompts de IA (`ai_prompts`, sin datos de clientes) + usuario
administrador `super_admin` creado con contraseña generada en el servidor (se cambia al entrar). Sin usuario de pruebas ni datos de prueba.
Los tokens de ClickUp, Telegram y claves de IA se introducen de nuevo en el panel (se guardan cifrados con la clave nueva).

## Backups
- Producción ejecuta [la copia diaria](../scripts/backup.sh) a las 03:00 UTC desde `/opt/kijutech/scripts/backup.sh`. Guarda `backup_daily_*.sql.gz` en `/opt/kijutech/backups/`, comprueba gzip y la tabla tenants y aplica rotación con `-mtime +7`. Conserva también las últimas 15 copias previas a despliegues con migración.
- `deploy.sh --migrate` exige una copia comprobada antes de migrar. Un despliegue ordinario no activa esa copia. En desarrollo, [CLAUDE.md](../CLAUDE.md) exige volcado antes de migrar las tablas de un módulo nuevo. Una función sin migración puede no tener copia propia.
- El día 1 a las 04:00 UTC, [la prueba mensual](../scripts/restore-test.sh) restaura el último volcado diario en PostgreSQL desechable y anota el resultado. Para consultar las últimas evidencias basta `bash scripts/server-status.sh`. Lanzar la prueba manual modifica el registro de salud.
- DigitalOcean figura con copias semanales en la documentación. Comprobarlas por separado en el proveedor. La copia externa es opcional en el script. [Última comprobación de F0](sessions/2026-12-15-00-fase0-coordinacion-brain.md#comprobación-de-copias).
- Antes de recuperar datos, verificar el entorno, el volcado y la compatibilidad con el código. Los archivos diarios están comprimidos y se deben descomprimir para pasarlos a psql. Ensayar primero en una base limpia y aislada. Restaurar producción exige autorización expresa de Enric.

## Telegram
Mientras la app local escuche con el mismo token, Telegram da 409: parar la local (`docker compose stop app`) antes de poner el token en el servidor.
