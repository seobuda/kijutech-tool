#!/usr/bin/env bash
# Lanza AHORA en el servidor la prueba mensual de restauración (scripts/restore-test.sh, la misma que corre el cron el día 1
# a las 04:00) y enseña su resultado (3 dic 2026). Sirve para comprobar un arreglo sin esperar al mes siguiente.
# Qué hace en el servidor: restaura la última copia diaria en un PostgreSQL DESECHABLE (contenedor aparte, sin red ni
# volumen), compara tablas y filas con la base real y anota el resultado en ops_settings. No toca nada más de la base real.
#   bash scripts/run-restore-test.sh
set -uo pipefail

HOST="root@207.154.216.13"
KEY="$HOME/.ssh/kijutech_brain"

echo "→ Prueba de restauración en el servidor (unos minutos)"
ssh -i "$KEY" -o BatchMode=yes "$HOST" "/opt/kijutech/scripts/restore-test.sh >> /opt/kijutech/backups/restore-test.log 2>&1; echo \"  código: \$?\"; tail -3 /opt/kijutech/backups/restore-test.log | sed 's/^/  /'"
