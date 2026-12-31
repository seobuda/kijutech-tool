#!/usr/bin/env bash
# Monta (o rehace con --limpio) el WordPress de pruebas, aislado del resto: contenedores kiju_wp_db y kiju_wp_test, red
# kiju_wp_net y http://127.0.0.1:8099. El plugin se monta desde el repositorio. Solo datos de prueba locales.
set -euo pipefail
export MSYS_NO_PATHCONV=1
AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
case "$(uname -s)" in MINGW*|MSYS*) AQUI="$(cygpath -m "$AQUI")"; RAIZ="$(cygpath -m "$RAIZ")";; esac
IMG_WP="${IMG_WP:-wordpress:php8.3-apache}"
if [ "${1:-}" = "--limpio" ]; then
  docker rm -f kiju_wp_test kiju_wp_db >/dev/null 2>&1 || true
  docker volume rm kiju_wp_datos kiju_wp_html >/dev/null 2>&1 || true
fi
docker network inspect kiju_wp_net >/dev/null 2>&1 || docker network create kiju_wp_net >/dev/null
docker inspect kiju_wp_db >/dev/null 2>&1 || docker run -d --name kiju_wp_db --network kiju_wp_net -v kiju_wp_datos:/var/lib/mysql \
  -e MARIADB_DATABASE=wp -e MARIADB_USER=wp -e MARIADB_PASSWORD=wp_local -e MARIADB_ROOT_PASSWORD=raiz_local mariadb:11.4 >/dev/null
docker inspect kiju_wp_test >/dev/null 2>&1 || docker run -d --name kiju_wp_test --network kiju_wp_net -p 127.0.0.1:8099:80 -v kiju_wp_html:/var/www/html \
  -v "$RAIZ/kijutech-connector:/var/www/html/wp-content/plugins/kijutech-connector:ro" \
  -v "$AQUI/mu-plugins:/var/www/html/wp-content/mu-plugins:ro" \
  -e WORDPRESS_DB_HOST=kiju_wp_db -e WORDPRESS_DB_USER=wp -e WORDPRESS_DB_PASSWORD=wp_local -e WORDPRESS_DB_NAME=wp \
  -e WORDPRESS_CONFIG_EXTRA="define('WP_DEBUG_LOG', true); define('WP_DEBUG_DISPLAY', false); define('DISABLE_WP_CRON', true); define('FS_METHOD','direct');" -e WORDPRESS_DEBUG=1 "$IMG_WP" >/dev/null
docker start kiju_wp_db kiju_wp_test >/dev/null
wp() { docker run --rm -i --user 33:33 --network kiju_wp_net --volumes-from kiju_wp_test -e WORDPRESS_DB_HOST=kiju_wp_db -e WORDPRESS_DB_USER=wp \
  -e WORDPRESS_DB_PASSWORD=wp_local -e WORDPRESS_DB_NAME=wp -e HOME=/tmp wordpress:cli-php8.3 wp --path=/var/www/html "$@"; }
for _ in $(seq 1 60); do docker exec kiju_wp_test test -f /var/www/html/wp-config.php && docker exec kiju_wp_db mariadb -uwp -pwp_local wp -e 'select 1' >/dev/null 2>&1 && break; sleep 2; done
if ! wp core is-installed 2>/dev/null; then
  wp core install --url=http://127.0.0.1:8099 --title='Reformas Kiju (pruebas)' --admin_user=admin --admin_password=admin_local --admin_email=admin@example.test --skip-email
  wp rewrite structure '/%postname%/' --hard
  wp option update blogdescription 'Web de pruebas local'
fi
wp plugin install elementor wordpress-seo seo-by-rank-math wp-seopress all-in-one-seo-pack redirection classic-editor woocommerce
wp plugin activate elementor kijutech-connector
wp plugin deactivate wordpress-seo seo-by-rank-math wp-seopress all-in-one-seo-pack redirection classic-editor woocommerce --quiet || true
wp plugin list --fields=name,status,version
