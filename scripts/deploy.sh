#!/usr/bin/env bash
# Despliegue a producción (brain.kijutech.com). Procedimiento de docs/DESPLIEGUE.md en un solo comando.
#
#   bash scripts/deploy.sh             sube `main`, reconstruye y verifica
#   bash scripts/deploy.sh --migrate   además: backup con pg_dump ANTES y migraciones de Drizzle después
#   bash scripts/deploy.sh --repetir-pruebas   pasa la batería aunque el commit ya tenga marca de scripts/test-commit.sh
#   (sin ese flag, si el MISMO commit pasó la batería en las últimas 24 h con test-commit.sh o un despliegue, no se repite)
#
# La política por riesgo de docs/DIRECCION.md y la evidencia del rango exacto se comprueban
# antes de las pruebas y de nuevo antes de subir. Sin cambios en los límites de rollback.
#   1. se niega si no estás en main, hay cambios sin commit o main no está subida;
#   2. pasa las pruebas y la comprobación del Mapa Visual sobre el commit EXACTO que se sube (copia en el contenedor local);
#   3. se niega si hay migraciones pendientes y no se pidió --migrate;
#   4. guarda la imagen en marcha como kijutech-app:previous antes de compilar;
#   5. si la verificación falla (web distinta de 200 o errores de JavaScript nuevos), vuelve sola a la imagen anterior
#      (scripts/rollback.sh). Con --migrate no vuelve sola: la base ya cambió y lo decide Enric.
#   6. pasa las pruebas simuladas EN PRODUCCIÓN (cuenta de pruebas aislada: nada sale a Telegram, ClickUp ni a la IA) y,
#      si alguna falla, vuelve sola a la anterior igual que en el punto 5 (fase 2 de las pruebas, 19 nov 2026).
#
# Sin secretos: usa la clave SSH local (~/.ssh/kijutech_brain); el .env del servidor no se toca.
set -euo pipefail

HOST="root@207.154.216.13"
KEY="$HOME/.ssh/kijutech_brain"
REMOTE_DIR="/opt/kijutech"
SSH=(ssh -i "$KEY" -o BatchMode=yes "$HOST")
# Organigrama (20 nov 2026): cómo fue el despliegue, al chat de Sistema (cola de avisos de la app). Texto sin comillas simples.
notify_sistema() { "${SSH[@]}" "bash $REMOTE_DIR/scripts/notify-sistema.sh $1 '$2'" >/dev/null 2>&1 || true; }

MIGRATE=0
RETEST=0
# 3 dic 2026: --repetir-pruebas obliga a pasar la batería aunque el commit ya tenga marca (scripts/test-commit.sh).
for arg in "$@"; do
  case "$arg" in
    --migrate) MIGRATE=1 ;;
    --repetir-pruebas) RETEST=1 ;;
    *) echo "✗ Opción desconocida: $arg (vale --migrate y --repetir-pruebas)" >&2; exit 2 ;;
  esac
done

cd "$(dirname "$0")/.."

if [[ "$(git rev-parse HEAD)" != "$(git rev-parse refs/heads/main)" ]]; then
  echo "✗ No estás en main (o main no apunta a tu commit): git checkout main antes de desplegar." >&2
  exit 1
fi
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "✗ Hay cambios sin commit: o se commitean o se descartan antes de desplegar." >&2
  exit 1
fi
git fetch -q origin main
if [[ "$(git rev-parse refs/heads/main)" != "$(git rev-parse refs/remotes/origin/main)" ]]; then
  echo "✗ main local y origin/main no coinciden: haz push (o pull) antes de desplegar." >&2
  exit 1
fi
MAIN_SHA="$(git rev-parse --verify refs/heads/main)"
SHORT_SHA="$(git rev-parse --short "$MAIN_SHA")"
if [[ "$(git branch --show-current)" != main ]]; then
  echo "✗ El despliegue requiere la rama main." >&2
  exit 1
fi

# Herramienta local de coordinación. El proceso de la aplicación sigue dentro de Docker.
if python3 -c 'import sys; sys.exit(sys.version_info < (3,10))' 2>/dev/null; then
  BRAIN_PY=python3
elif python -c 'import sys; sys.exit(sys.version_info < (3,10))' 2>/dev/null; then
  BRAIN_PY=python
else
  echo "✗ El control local requiere Python 3.10+." >&2
  exit 1
fi
BRAIN_OPTS=()
if [[ "$MIGRATE" == 1 ]]; then BRAIN_OPTS+=(--migracion); fi
current_base() {
  "${SSH[@]}" "cd $REMOTE_DIR && cut -d ' ' -f 1 DEPLOYED"
}
BASE_SHA="$(current_base)"
check_review() {
  if [[ "$(git rev-parse HEAD)" != "$MAIN_SHA" || "$(git rev-parse refs/heads/main)" != "$MAIN_SHA" ||
        "$(git rev-parse refs/remotes/origin/main)" != "$MAIN_SHA" || "$(git branch --show-current)" != main ]] ||
     ! git diff --quiet || ! git diff --cached --quiet; then
    echo "✗ La versión local cambió. Repite la comprobación." >&2
    exit 1
  fi
  "$BRAIN_PY" -I -X utf8 scripts/brain.py control "$BASE_SHA" "$MAIN_SHA" "${BRAIN_OPTS[@]}"
}
# El control que decide si hubo revisión se prueba antes de fiarse de él (22 dic 2026).
if ! BRAIN_TESTS="$("$BRAIN_PY" -I -B -X utf8 scripts/test_brain.py 2>&1)"; then
  tail -15 <<< "$BRAIN_TESTS" >&2
  echo "✗ Fallan las pruebas del control de revisión: NO se despliega." >&2
  exit 1
fi
check_review
echo "→ Desplegando main $SHORT_SHA"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

MARK="$HOME/.kiju-tested/$MAIN_SHA"
# La marca vale 24 h (revisor): una marca vieja no cubre una imagen local reconstruida ni un reloj distinto.
if [[ $RETEST -eq 0 && -n "$(find "$MARK" -mmin -1440 2>/dev/null)" ]]; then
  # 3 dic 2026: el mismo commit exacto ya pasó la batería completa y el Mapa Visual (scripts/test-commit.sh o un despliegue
  # anterior): no se repiten (~4 min). Cualquier cambio es otro commit, sin marca.
  echo "→ Pruebas y Mapa Visual: ya pasadas sobre este mismo commit ($(cat "$MARK")); no se repiten (--repetir-pruebas para forzarlas)"
else
rm -f "$MARK" # revisor: si esta pasada falla, no queda una marca anterior que la tape
echo "→ Pruebas y Mapa Visual sobre el commit que se sube (contenedor local)"
# Copia exacta de main en una carpeta temporal del contenedor, con los node_modules de la imagen (vitest directo: pnpm
# intentaría reinstalar). Así se prueba lo que se sube, no lo que haya en el contenedor.
if ! git archive "$MAIN_SHA" | docker exec -i kijutech_app sh -c 'D=$(mktemp -d /tmp/kiju-ci.XXXXXX) && tar -x -C "$D" && ln -s /app/node_modules "$D/node_modules" && cd "$D" && node scripts/check-architecture-map.js && NODE_OPTIONS=--max-old-space-size=4096 ./node_modules/.bin/tsc --noEmit --incremental false && ./node_modules/.bin/vitest run' > "$TMP/tests.log" 2>&1; then
  grep -E 'FAIL|✗|×|Error:|error TS|heap' "$TMP/tests.log" | head -20 >&2
  echo "✗ Las pruebas o el Mapa Visual fallan (o el contenedor local kijutech_app no está en marcha): NO se despliega." >&2
  exit 1
fi
grep -E 'Mapa Visual OK|Tests ' "$TMP/tests.log" | sed 's/^/  /'
mkdir -p "$HOME/.kiju-tested" && date -Is > "$MARK"
fi

EXPECTED="$(git show "$MAIN_SHA:lib/db/migrations/meta/_journal.json" | grep -c '"tag"')"
APPLIED="$("${SSH[@]}" "docker exec kijutech_db psql -U kijutech -d kijutech_db -tAc 'select count(*) from drizzle.__drizzle_migrations'" | tr -d '[:space:]')"
if [[ $MIGRATE -eq 0 && "$APPLIED" -lt "$EXPECTED" ]]; then
  echo "✗ Hay $((EXPECTED - APPLIED)) migración(es) pendiente(s) en producción: hace falta --migrate (requiere revisión y autorización de Enric para este rango). NO se despliega." >&2
  exit 1
fi
if [[ "$APPLIED" -gt "$EXPECTED" ]]; then
  echo "✗ Producción tiene más migraciones ($APPLIED) que main ($EXPECTED): ¿main va por detrás? NO se despliega." >&2
  exit 1
fi

git archive --format=tar.gz -o "$TMP/kijutech.tgz" "$MAIN_SHA"
check_upload() {
  local observed
  observed="$(current_base)"
  if [[ "$observed" != "$BASE_SHA" ]]; then
    echo "✗ La versión del servidor ha cambiado desde la revisión." >&2
    exit 1
  fi
  check_review
}
check_upload

if [[ $MIGRATE -eq 1 ]]; then
  STAMP="$(date +%Y%m%d_%H%M)"
  echo "→ Backup de la base de datos (backups/backup_pre_deploy_${STAMP}.sql.gz)"
  # pipefail: si pg_dump falla, gzip dejaba un .gz vacío y el despliegue seguía migrando sin copia real (17 nov 2026).
  "${SSH[@]}" "set -o pipefail; cd $REMOTE_DIR && F=backups/backup_pre_deploy_${STAMP}.sql.gz     && docker exec kijutech_db pg_dump -U kijutech -d kijutech_db --exclude-table-data=web_run_shots | gzip > \$F && gzip -t \$F     && N=\$(zcat \$F | grep -c 'CREATE TABLE') && echo \"  tablas: \$N\" && [ \"\$N\" -gt 0 ]" || {
    echo "✗ La copia de seguridad falló o salió vacía: NO se despliega ni se migra." >&2
    exit 1
  }
  # Durante la copia pueden cambiar tanto la versión de origen como el dictamen local.
  check_upload
fi

echo "→ Subiendo código"
# Los scripts de cron (copia diaria, vigilante, prueba de restauración) los llama cron directamente: sin permiso de
# ejecución fallan sin que nadie lo vea. Se lo damos siempre tras descomprimir (18 nov 2026).
scp -i "$KEY" -o BatchMode=yes -q "$TMP/kijutech.tgz" "$HOST:/tmp/kijutech.tgz"
# Descomprimir encima NO borra los archivos que se quitaron de git: en las carpetas de código (solo código versionado)
# se borran los que ya no están en `main`, si no la compilación los encuentra y puede fallar (pasó el 14 nov).
"${SSH[@]}" "cd $REMOTE_DIR && tar -tzf /tmp/kijutech.tgz | grep -v '/\$' | sort > /tmp/kiju-new.list \
  && find app lib components tests scripts modules public -type f 2>/dev/null | sort > /tmp/kiju-old.list \
  && comm -23 /tmp/kiju-old.list /tmp/kiju-new.list > /tmp/kiju-stale.list \
  && N=\$(wc -l < /tmp/kiju-stale.list) && if [ \"\$N\" -gt 0 ]; then echo \"  archivos que ya no están en main: \$N (se borran)\"; sed 's/^/    - /' /tmp/kiju-stale.list | head -20; xargs -r -d '\n' rm -f -- < /tmp/kiju-stale.list; fi \
  && tar -xzf /tmp/kijutech.tgz -C $REMOTE_DIR && chmod +x $REMOTE_DIR/scripts/*.sh && rm /tmp/kijutech.tgz /tmp/kiju-new.list /tmp/kiju-old.list /tmp/kiju-stale.list"

echo "→ Guardando la versión en marcha para poder volver atrás"
"${SSH[@]}" "cd $REMOTE_DIR && if docker image inspect kijutech-app:latest >/dev/null 2>&1; then docker image tag kijutech-app:latest kijutech-app:previous; fi; if [ -f DEPLOYED ]; then cp DEPLOYED DEPLOYED.previous; fi"

echo "→ Reconstruyendo la imagen (unos minutos)"
# Si la compilación falla, aquí se para: producción sigue con la versión anterior, sin migrar.
# Con prioridad baja (scripts/build-image.sh): la app en marcha sigue respondiendo mientras se compila.
"${SSH[@]}" "bash $REMOTE_DIR/scripts/build-image.sh $SHORT_SHA" || {
  echo "✗ La reconstrucción falló: producción sigue con la versión anterior y NO se ha migrado. Log en el servidor: /tmp/kiju-build.log" >&2
  exit 1
}

if [[ $MIGRATE -eq 1 ]]; then
  echo "→ Migraciones (con la imagen nueva, ANTES de sustituir la app)"
  # D1 (revisión del 17 nov): antes se migraba con la app nueva ya en marcha sobre el esquema viejo. Ahora la migración
  # corre en un contenedor de un solo uso con la imagen nueva; si falla, la app anterior sigue tal cual.
  "${SSH[@]}" "cd $REMOTE_DIR && docker compose -f docker-compose.prod.yml run --rm --no-deps app pnpm db:migrate > /tmp/kiju-migrate.log 2>&1; rc=\$?; grep -E 'applied|ERROR|error:' /tmp/kiju-migrate.log | tail -3; exit \$rc" || {
    echo "✗ La migración FALLÓ: la app sigue con la versión ANTERIOR (no se ha sustituido). Log en el servidor: /tmp/kiju-migrate.log. Revisa y, si hace falta, restaura la copia backups/backup_pre_deploy_${STAMP}.sql.gz." >&2
    exit 1
  }
fi

echo "→ Sustituyendo la app"
"${SSH[@]}" "cd $REMOTE_DIR && docker compose -f docker-compose.prod.yml up -d > /tmp/kiju-up.log 2>&1; rc=\$?; grep -E 'rror|Started|Running' /tmp/kiju-up.log | tail -5; exit \$rc" || {
  echo "✗ No se pudo arrancar la app nueva. Log en el servidor: /tmp/kiju-up.log" >&2
  exit 1
}

echo "→ Verificación"
# La app tarda unos segundos en arrancar: hasta 60 s esperando un 200. Después, errores de JavaScript del contenedor nuevo.
VERIFY="$("${SSH[@]}" "for i in 1 2 3 4 5 6 7 8 9 10 11 12; do sleep 5; C=\$(curl -s -o /dev/null -w '%{http_code}' https://brain.kijutech.com/sign-in); [ \"\$C\" = 200 ] && break; done; sleep 10; E=\$(docker logs --since 3m kijutech_app 2>&1 | grep -ciE 'ReferenceError|TypeError' || true); echo \"\$C \${E:-0}\"")"
read -r WEB JSERR <<< "$VERIFY"
if [[ "$WEB" != "200" || "$JSERR" != "0" ]]; then
  echo "  ✗ web: $WEB · errores de JavaScript: $JSERR" >&2
  notify_sistema fallo "🔴 <b>Despliegue fallido</b> ($SHORT_SHA): la verificación falló (web $WEB, errores de JavaScript $JSERR). $([[ $MIGRATE -eq 0 ]] && echo "Se vuelve sola a la versión anterior." || echo "Con migración no se vuelve sola: lo decides tú.")"
  if [[ $MIGRATE -eq 0 ]]; then
    echo "→ La versión nueva no está bien: volviendo sola a la anterior" >&2
    bash scripts/rollback.sh || echo "✗ La vuelta atrás también falló: hay que mirarlo YA (bash scripts/server-status.sh --logs)." >&2
  else
    echo "✗ Con migración NO se vuelve atrás sola (la base ya cambió). Opciones: bash scripts/rollback.sh (solo código) o restaurar backups/backup_pre_deploy_${STAMP}.sql.gz (la base, solo con el OK de Enric)." >&2
  fi
  exit 1
fi
echo "→ Pruebas simuladas en producción (cuenta de pruebas aislada)"
# Las mismas que Sistema → Pruebas, con el código y la base reales del servidor. Si alguna falla, la versión nueva rompe
# un flujo que funcionaba: se vuelve a la anterior (sin migración) y el detalle queda en Sistema → Pruebas.
if bash scripts/run-scenarios.sh --despliegue "$SHORT_SHA" > "$TMP/sim.log" 2>&1; then
  tail -1 "$TMP/sim.log" | sed 's/^/  /'
else
  grep -E '✗' "$TMP/sim.log" | head -12 | sed 's/^/  /' >&2
  notify_sistema fallo "🔴 <b>Despliegue fallido</b> ($SHORT_SHA): una prueba simulada falla con la versión nueva. $([[ $MIGRATE -eq 0 ]] && echo "Se vuelve sola a la versión anterior." || echo "Con migración no se vuelve sola: lo decides tú.") Detalle en Sistema → Pruebas."
  if [[ $MIGRATE -eq 0 ]]; then
    echo "→ Una prueba simulada falla con la versión nueva: volviendo sola a la anterior" >&2
    bash scripts/rollback.sh || echo "✗ La vuelta atrás también falló: hay que mirarlo YA (bash scripts/server-status.sh --logs)." >&2
  else
    echo "✗ Con migración NO se vuelve atrás sola. Mira Sistema → Pruebas; para volver: bash scripts/rollback.sh (solo código). Lo decide Enric." >&2
  fi
  exit 1
fi
"${SSH[@]}" "cd $REMOTE_DIR && echo '$MAIN_SHA $(date -u +%Y-%m-%dT%H:%MZ)' > DEPLOYED && docker image prune -f > /dev/null 2>&1 || true"
APPLIED="$("${SSH[@]}" "docker exec kijutech_db psql -U kijutech -d kijutech_db -tAc 'select count(*) from drizzle.__drizzle_migrations'" | tr -d '[:space:]')"
if [[ "$APPLIED" != "$EXPECTED" ]]; then
  echo "  ⚠ migraciones: $APPLIED aplicadas de $EXPECTED en main (¿falta --migrate o falló?)" >&2
  if [[ $MIGRATE -eq 1 ]]; then echo "✗ Con --migrate deberían estar todas aplicadas: despliegue NO terminado." >&2; exit 1; fi
fi
"${SSH[@]}" "sleep 5; \
  echo \"  migraciones: \$(docker exec kijutech_db psql -U kijutech -d kijutech_db -tAc 'select count(*) from drizzle.__drizzle_migrations')\"; \
  echo \"  web: \$(curl -s -o /dev/null -w '%{http_code}' https://brain.kijutech.com/sign-in)\"; \
  echo \"  telegram: \$(docker exec kijutech_db psql -U kijutech -d kijutech_db -tAc \"select receive_mode || ' / ' || coalesce(last_error,'sin error') from ops_telegram_config where receive_mode <> 'simulado'\")\"; \
  NI=\$(ps -o ni= -p \$(docker inspect -f '{{.State.Pid}}' kijutech_app) | tr -d ' '); echo \"  prioridad de la app: \$NI\$([ \"\$NI\" = 0 ] || echo '  ⚠ debería ser 0')\";   ERR=\$(docker logs --since 5m kijutech_app 2>&1 | grep -ciE 'ReferenceError|TypeError' || true); echo \"  errores en logs: \$ERR\";   echo \"  errores nuevos en el registro de la cuenta real (10 min; sin la cuenta de pruebas): \$(docker exec kijutech_db psql -U kijutech -d kijutech_db -tAc \"select count(distinct e.group_id) from sys_error_events e where e.created_at > now() - interval '10 minutes' and (e.tenant_id is null or e.tenant_id not in (select sim_tenant_id from ops_sim_environments))\" 2>/dev/null || echo '—')\""
# El vigilante externo usa el bot de Sistema en cuanto está listo (watchdog-env.mjs lo elige); si falla, se queda el que había.
"${SSH[@]}" "cd $REMOTE_DIR && docker exec kijutech_app node scripts/watchdog-env.mjs > watchdog.env.new 2>/dev/null && chmod 600 watchdog.env.new && mv watchdog.env.new watchdog.env || rm -f watchdog.env.new" || true
if [[ "$(current_base)" == "$MAIN_SHA" ]]; then
  "$BRAIN_PY" -I -X utf8 scripts/brain.py registrar "$BASE_SHA" "$MAIN_SHA" desplegado "${BRAIN_OPTS[@]}" \
    --evidencia "deploy.sh: verificación, simulaciones y marcador DEPLOYED" ||
    echo "⚠ Despliegue verificado sin anotación local. Reconciliar el registro." >&2
else
  echo "✗ No se ha podido confirmar DEPLOYED. Comprobar el estado antes de continuar." >&2
  exit 1
fi
notify_sistema ok "🚀 <b>Desplegado</b> $SHORT_SHA$([[ $MIGRATE -eq 1 ]] && echo " con migración"): verificación y pruebas simuladas correctas."
echo "✓ Despliegue terminado"
