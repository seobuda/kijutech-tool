#!/usr/bin/env bash
# Estado del servidor de producción, SOLO LECTURA (19 nov 2026, protocolo de autonomía de despliegue).
# Claude lo puede lanzar sin pedir permiso: los comandos remotos son fijos y no cambian nada. No hay SSH libre.
#
#   bash scripts/server-status.sh          resumen: versión, contenedores, web, Telegram, copias, cron, disco, errores
#   bash scripts/server-status.sh --logs   además, las últimas 60 líneas del log de la app
#   bash scripts/server-status.sh --ads-cobertura  solo recuentos de cuentas y cobertura de Ads
#   bash scripts/server-status.sh --ads-resumen nombre_normalizado  agregados de una sola cuenta
#   bash scripts/server-status.sh --ads-segmentos nombre_normalizado  informe sin identificadores para análisis aislado
#   bash scripts/server-status.sh --tablas además, la lista de tablas de la base (solo lectura)
#   bash scripts/server-status.sh --errores [palabra]  además, los últimos 25 fallos del registro de errores (cuenta real),
#                                                    con su mensaje; con palabra (letras, números, guion bajo), solo las zonas que la contienen
set -uo pipefail

HOST="root@207.154.216.13"
KEY="$HOME/.ssh/kijutech_brain"
LOGS=0
ERRS=0
[[ "${1:-}" == "--logs" ]] && LOGS=1
# 3 dic 2026: lista de tablas de la base (solo lectura), para comparar con las que crean las migraciones.
ADS=0
[[ "${1:-}" == "--ads-cobertura" ]] && ADS=1
TABLAS=0
[[ "${1:-}" == "--tablas" ]] && TABLAS=1
FILTER=""
if [[ "${1:-}" == "--ads-segmentos" ]]; then
  FILTER="${2:-}"
  [[ "$FILTER" =~ ^[a-z0-9]{5,60}$ ]] || exit 2
  ADS=3
fi
if [[ "${1:-}" == "--ads-resumen" ]]; then
  FILTER="${2:-}"
  [[ "$FILTER" =~ ^[a-z0-9]{5,60}$ ]] || exit 2
  ADS=2
fi
if [[ "${1:-}" == "--errores" ]]; then
  ERRS=1
  FILTER="${2:-}"
  [[ -z "$FILTER" || "$FILTER" =~ ^[A-Za-z0-9_]+$ ]] || { echo "✗ Filtro no válido: solo letras, números y guion bajo" >&2; exit 2; }
fi

ssh -i "$KEY" -o BatchMode=yes "$HOST" "LOGS=$LOGS ERRS=$ERRS FILTER=$FILTER TABLAS=$TABLAS ADS=$ADS bash -s" <<'REMOTE'
cd /opt/kijutech
q() { docker exec kijutech_db psql -U kijutech -d kijutech_db -tAc "$1" 2>/dev/null; }
if [ "$ADS" = 3 ]; then
  docker exec -i kijutech_db psql -XqAt -v ON_ERROR_STOP=1 -v needle="$FILTER" -U kijutech -d kijutech_db <<'SQL'
BEGIN READ ONLY;
SET LOCAL statement_timeout = '8s';
WITH account_scope AS (
  SELECT a.id,a.tenant_id,a.time_zone,count(*) OVER () AS choices
  FROM ads_accounts a JOIN tenants t ON t.id=a.tenant_id
  WHERE t.slug='kijutech' AND a.tracked AND a.platform='google' AND a.status='ENABLED'
    AND NOT a.is_test AND NOT a.simulated AND a.currency='EUR'
    AND regexp_replace(lower(a.name),'[^a-z0-9]','','g')=:'needle'
), active AS (
  SELECT a.*,c.native_id,count(*) OVER () AS campaigns FROM account_scope a
  JOIN ads_campaigns c ON c.account_id=a.id AND c.tenant_id=a.tenant_id
  WHERE a.choices=1 AND c.platform='google' AND c.status='ENABLED'
)
SELECT jsonb_build_object('from',p.data_from,'to',p.data_to,'rows',
  jsonb_agg(jsonb_build_object('campaignNativeId','1','hour',(r->>'hour')::int,
    'dayOfWeek',CASE WHEN r->>'dayOfWeek' IN ('MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY') THEN r->>'dayOfWeek' END,
    'device',CASE WHEN r->>'device' IN ('MOBILE','DESKTOP','TABLET','OTHER','CONNECTED_TV','UNKNOWN','UNSPECIFIED') THEN r->>'device' END,
    'clicks',(r->>'clicks')::bigint,'cost',(r->>'cost')::numeric,'conversions',(r->>'conversions')::numeric)))
FROM active a JOIN ads_plan_data p ON p.tenant_id=a.tenant_id AND p.account_id=a.id
CROSS JOIN LATERAL jsonb_array_elements(p.data) r
WHERE a.campaigns=1 AND p.kind='segmentos' AND p.ok AND p.data_to-p.data_from=89
  AND p.data_to BETWEEN (now() AT TIME ZONE a.time_zone)::date-7 AND (now() AT TIME ZONE a.time_zone)::date-1
  AND p.synced_at BETWEEN now()-interval '7 days' AND now() AND r->>'campaignNativeId'=a.native_id
GROUP BY p.data_from,p.data_to HAVING count(*) BETWEEN 1 AND 2000;
ROLLBACK;
SQL
  exit $?
fi
if [ "$ADS" = 2 ]; then
  docker exec -i kijutech_db psql -X -v ON_ERROR_STOP=1 -v needle="$FILTER" -U kijutech -d kijutech_db <<'SQL'
BEGIN READ ONLY;
SET LOCAL statement_timeout = '8s';
SELECT d.name,d.status,d.manager,d.is_test,d.seen_at,
 (SELECT max(seen_at) FROM ads_oauth_discovery WHERE tenant_id=t.id AND NOT simulated) AS ultimo_listado,
 EXISTS(SELECT 1 FROM client_assets WHERE tenant_id=t.id AND kind='google_ads'
 AND regexp_replace(value,'[^0-9]','','g')=:'needle') AS en_ficha
FROM tenants t LEFT JOIN ads_oauth_discovery d ON d.tenant_id=t.id AND NOT d.simulated AND d.customer_id=:'needle'
WHERE t.slug='kijutech' AND :'needle' ~ '^[0-9]{10}$';
SELECT s.history_months, j.cursor->>'done' AS terminado,j.consecutive_failures AS fallos,
 min(v.day) FILTER (WHERE v.complete) AS desde,
 max(v.day) FILTER (WHERE v.complete) AS hasta,
 count(*) FILTER (WHERE v.complete AND v.day >= (now() AT TIME ZONE a.time_zone)::date-90) AS completos_90
FROM tenants t JOIN ads_accounts a ON a.tenant_id=t.id
JOIN ads_settings s ON s.tenant_id=t.id
LEFT JOIN ads_sync_state j ON j.tenant_id=t.id AND j.account_id=a.id AND j.source='historico'
LEFT JOIN ads_daily_coverage v ON v.tenant_id=t.id AND v.account_id=a.id AND v.day < (now() AT TIME ZONE a.time_zone)::date
WHERE t.slug='kijutech' AND a.customer_id=:'needle' AND a.platform='google' AND NOT a.simulated AND NOT a.is_test
GROUP BY s.history_months,j.cursor->>'done',j.consecutive_failures;
WITH target AS (
 SELECT a.id,a.tenant_id,a.time_zone FROM ads_accounts a JOIN tenants t ON t.id=a.tenant_id
 WHERE t.slug='kijutech' AND a.tracked AND NOT a.is_test AND NOT a.simulated AND a.platform='google'
 AND regexp_replace(lower(a.name),'[^a-z0-9]','','g')=:'needle'
), data AS (
 SELECT d.day,d.cost,d.conversions,d.clicks FROM target a JOIN ads_daily_campaign d
 ON d.tenant_id=a.tenant_id AND d.account_id=a.id JOIN ads_campaigns c
 ON c.tenant_id=a.tenant_id AND c.account_id=a.id AND c.id=d.campaign_id AND c.status='ENABLED'
 WHERE (SELECT count(*) FROM target)=1 AND d.day BETWEEN (now() AT TIME ZONE a.time_zone)::date-90
 AND (now() AT TIME ZONE a.time_zone)::date-7
)
SELECT extract(isodow FROM day) AS dia,count(distinct day) AS dias,sum(clicks) AS clics,
 sum(cost) AS coste,sum(conversions) AS conv FROM data GROUP BY 1 ORDER BY 1;
SELECT p.kind,p.data_from,p.data_to,p.ok,jsonb_array_length(p.data) AS filas
 FROM ads_plan_data p JOIN ads_accounts a ON a.id=p.account_id AND p.tenant_id=a.tenant_id
 JOIN tenants t ON t.id=a.tenant_id WHERE t.slug='kijutech' AND a.tracked AND a.platform='google'
 AND NOT a.is_test AND NOT a.simulated AND regexp_replace(lower(a.name),'[^a-z0-9]','','g')=:'needle'
 AND jsonb_typeof(p.data)='array' ORDER BY p.kind;
SELECT p.data_from,p.data_to,CASE WHEN (r->>'hour')::int<7 THEN '00-07' ELSE '07-24' END AS franja,
 sum((r->>'clicks')::int) AS clics,round(sum((r->>'cost')::numeric),2) AS coste,
 round(sum((r->>'conversions')::numeric),2) AS conv
 FROM ads_plan_data p JOIN ads_accounts a ON a.id=p.account_id AND p.tenant_id=a.tenant_id
 JOIN tenants t ON t.id=a.tenant_id CROSS JOIN LATERAL jsonb_array_elements(p.data) r
 JOIN ads_campaigns c ON c.native_id=r->>'campaignNativeId' AND c.account_id=p.account_id AND c.tenant_id=p.tenant_id
 WHERE t.slug='kijutech' AND a.tracked AND a.platform='google' AND c.status='ENABLED'
 AND NOT a.is_test AND NOT a.simulated AND regexp_replace(lower(a.name),'[^a-z0-9]','','g')=:'needle'
 AND p.kind='segmentos' AND p.ok AND (r->>'hour')::int BETWEEN 0 AND 23 GROUP BY 1,2,3;
WITH matches AS (
 SELECT a.*, count(*) OVER () AS n FROM ads_accounts a JOIN tenants t ON t.id=a.tenant_id
 WHERE t.slug='kijutech' AND NOT a.simulated AND NOT a.is_test AND a.platform='google'
 AND CASE WHEN :'needle' ~ '^[0-9]{10}$' THEN a.customer_id=:'needle' ELSE
 strpos(regexp_replace(lower(a.name),'[^a-z0-9]','','g'), :'needle')>0
 OR EXISTS (SELECT 1 FROM clients x WHERE x.tenant_id=a.tenant_id AND x.id=a.client_id
 AND strpos(regexp_replace(lower(x.name),'[^a-z0-9]','','g'), :'needle')>0) END
), scope AS (SELECT * FROM matches WHERE n=1)
SELECT a.name,a.tracked,a.currency,a.status,a.time_zone,c.*,d.*,h.*
FROM scope a
CROSS JOIN LATERAL (
 SELECT count(*) AS total,count(*) FILTER(WHERE status='ENABLED') AS activas,
 count(*) FILTER(WHERE status='PAUSED') AS pausadas,max(last_seen_at) AS vista
 FROM ads_campaigns WHERE tenant_id=a.tenant_id AND account_id=a.id
) c
CROSS JOIN LATERAL (
 SELECT min(day) AS inicio,max(day) AS fin,count(distinct day) AS dias,sum(clicks) AS clics,
 sum(cost) AS coste,sum(conversions) AS conv
 FROM ads_daily_campaign WHERE tenant_id=a.tenant_id AND account_id=a.id
 AND day>=current_date-90 AND day<current_date
) d
LEFT JOIN LATERAL (
 SELECT (r.hour/4)*4 AS desde,count(distinct r.day) AS dias_h,sum(r.clicks) AS clicks_h,
 sum(r.cost) AS coste_h,sum(r.conversions) AS conv_h
 FROM ads_hourly_campaign r JOIN ads_campaigns k ON k.id=r.campaign_id AND k.tenant_id=r.tenant_id AND k.account_id=r.account_id
 WHERE r.tenant_id=a.tenant_id AND r.account_id=a.id AND k.status='ENABLED'
 AND r.day>=current_date-90 AND r.day<current_date GROUP BY 1
) h ON true ORDER BY h.desde;
ROLLBACK;
SQL
  exit $?
fi
if [ "$ADS" = 1 ]; then
  docker exec -i kijutech_db psql -X -v ON_ERROR_STOP=1 -U kijutech -d kijutech_db <<'SQL'
BEGIN READ ONLY;
SET LOCAL statement_timeout = '8s';
SELECT is_test AS prueba, count(*) AS cuentas, count(*) FILTER (WHERE tracked) AS seguidas,
       count(*) FILTER (WHERE client_id IS NOT NULL) AS vinculadas
FROM ads_accounts WHERE NOT simulated AND platform='google' GROUP BY is_test;
SELECT count(DISTINCT h.account_id) AS con_horas, count(*) AS filas, max(h.day) AS ultima_fecha
FROM ads_hourly_campaign h JOIN ads_accounts a ON a.id=h.account_id AND a.tenant_id=h.tenant_id
WHERE NOT a.simulated AND NOT a.is_test AND a.tracked AND h.day >= current_date-100;
ROLLBACK;
SQL
  exit $?
fi
echo "== Versión"
echo "  desplegada: $(cat DEPLOYED 2>/dev/null || echo '¿?')   anterior: $(cat DEPLOYED.previous 2>/dev/null || echo '—')"
if docker image inspect kijutech-app:previous >/dev/null 2>&1; then
  echo "  imagen de vuelta atrás: creada $(docker image inspect -f '{{.Created}}' kijutech-app:previous | cut -c1-16)"
else
  echo "  imagen de vuelta atrás: no hay (se guarda en el próximo despliegue)"
fi
echo "== Contenedores"
docker ps --format '  {{.Names}}: {{.Status}}'
echo "== Servicio"
echo "  web: $(curl -s -o /dev/null -w '%{http_code}' https://brain.kijutech.com/sign-in)"
echo "  migraciones: $(q 'select count(*) from drizzle.__drizzle_migrations')"
# La cuenta de pruebas (Sistema → Pruebas) va aparte: aquí solo lo real.
REAL="tenant_id NOT IN (SELECT sim_tenant_id FROM ops_sim_environments)"
# Cola de trabajos (cimientos, 23 nov 2026): la corre el contenedor kijutech_worker; si hay pendientes viejos, está parado.
echo "  cola de trabajos: $(q "select count(*) filter (where status = 'pendiente') || ' pendientes (' || count(*) filter (where status = 'pendiente' and run_at < now() - interval '30 minutes') || ' con más de 30 min), ' || count(*) filter (where status = 'fallido' and finished_at > now() - interval '24 hours') || ' fallidos en 24 h' from jobs where $REAL" 2>/dev/null || echo '—')"
# Qué tipo de trabajo falló y si fue por un proveedor en pausa (p. ej. DataForSEO sin saldo), que no es un fallo de la cola.
echo "  fallidos en 24 h, por tipo: $(q "select coalesce(string_agg(kind || ' ' || n || motivo, ', '), 'ninguno') from (select kind, count(*) as n, case when coalesce(last_error, '') like '%Proveedor en pausa%' then ' (proveedor en pausa)' else '' end as motivo from jobs where status = 'fallido' and finished_at > now() - interval '24 hours' and $REAL group by 1, 3) f" 2>/dev/null || echo '—')"
echo "  telegram: $(q "select receive_mode || ' / ' || coalesce(last_error,'sin error') from ops_telegram_config where receive_mode <> 'simulado'")"
HB=$(q "select value from ops_settings where key='worker_heartbeat' limit 1")
if [ -n "$HB" ]; then echo "  latido del planificador: hace $(( ($(date +%s%3N) - HB) / 1000 )) s"; else echo "  latido del planificador: sin registro"; fi
echo "  errores nuevos (24 h): $(q "select count(*) from sys_error_groups where last_seen > now() - interval '24 hours' and status = 'nuevo'")"
echo "  avisos pendientes / fallidos (24 h): $(q "select count(*) filter (where status='pendiente') || ' / ' || count(*) filter (where status='fallido' and created_at > now() - interval '24 hours') from ops_notifications where $REAL")"
echo "  pendientes, detalle: $(q "select coalesce(string_agg(kind || ' (próximo ' || to_char(next_attempt_at, 'DD/MM HH24:MI') || ' UTC, intentos ' || attempts || coalesce(', ' || left(last_error, 80), '') || ')', ', '), 'ninguno') from ops_notifications where status='pendiente' and $REAL")"
echo "  pruebas simuladas: $(q "select coalesce((select status || ' · ' || scenario_key || ' · ' || to_char(started_at, 'DD/MM HH24:MI') from ops_sim_runs order by started_at desc limit 1), 'ninguna') || ' · fallan ahora: ' || (select count(*) from (select distinct on (scenario_key) status from ops_sim_runs order by scenario_key, started_at desc) x where status = 'fallo')")"
# «Pedir una prueba» (Sistema → Pruebas): lo que Enric quiere ver probado y aún no es un escenario.
echo "  pruebas pedidas pendientes: $(q "select coalesce(string_agg('[' || (e->>'id') || '] ' || left(replace(e->>'text', chr(10), ' '), 300), ' | '), 'ninguna') from ops_settings s, json_array_elements(s.value::json) e where s.key = 'sim_test_requests' and e->>'status' = 'pendiente'")"
echo "== Copias"
ls -lt backups/backup_daily_*.sql.gz 2>/dev/null | head -3 | awk '{print "  " $6, $7, $8, $9, "(" $5 " bytes)"}'
echo "  último registro: $(tail -1 backups/backup.log 2>/dev/null)"
echo "  prueba de restauración: $(tail -1 backups/restore-test.log 2>/dev/null)"
# Si la última prueba falló, las últimas líneas de error de psql (2 dic 2026: el log solo decía «psql falló»).
if tail -1 backups/restore-test.log 2>/dev/null | grep ' fallo ' >/dev/null; then
  tail -5 /tmp/restore-test.err 2>/dev/null | cut -c1-200 | sed 's/^/      psql: /'
fi
echo "  vigilante: $(tail -1 backups/watchdog.log 2>/dev/null)"
echo "== Cron"
crontab -l 2>/dev/null | grep -v '^#' | sed 's/^/  /'
echo "== Máquina"
df -h / | awk 'NR==2 {print "  disco: " $3 " de " $2 " (" $5 ")"}'
free -m | awk '/Mem:/ {print "  memoria: " $3 " MB de " $2 " MB"}'
echo "  carga: $(cut -d' ' -f1-3 /proc/loadavg)"
echo "== Log de la app (última hora)"
echo "  líneas con error: $(docker logs --since 1h kijutech_app 2>&1 | grep -ciE 'error' || true)"
docker logs --since 1h kijutech_app 2>&1 | grep -iE 'ReferenceError|TypeError|Unhandled' | tail -5 | sed 's/^/  /'
if [ "$LOGS" = 1 ]; then echo "== Últimas 60 líneas"; docker logs --tail 60 kijutech_app 2>&1; fi
if [ "$TABLAS" = 1 ]; then echo "== Tablas (esquema public)"; q "select table_name from information_schema.tables where table_schema='public' order by 1" | sed 's/^/  /'; fi
if [ "$ERRS" = 1 ]; then
  echo "== Últimos fallos del registro (cuenta real)"
  q "select to_char(e.created_at, 'DD/MM HH24:MI') || ' · ' || g.source || ' · ' || g.area || ' · ' || coalesce(e.channel, '') || E'\n    ' || left(replace(coalesce(e.user_message, e.message), E'\n', ' '), 400) from sys_error_events e join sys_error_groups g on g.id = e.group_id where (e.tenant_id is null or e.tenant_id NOT IN (SELECT sim_tenant_id FROM ops_sim_environments)) and g.area ilike '%$FILTER%' order by e.created_at desc limit 25" | sed 's/^/  /'
fi
REMOTE
