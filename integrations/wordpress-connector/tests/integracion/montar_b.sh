#!/usr/bin/env bash
# WordPress de pruebas de la parte B de la 2.1, aparte del de montar.sh: contenedores kiju_wp_db_b y kiju_wp_test_b, red
# kiju_wp_net_b y http://127.0.0.1:8098. Dentro también escucha en el 8098: así la web puede abrirse a sí misma, como una de verdad.
#   bash montar_b.sh [--limpio] [--minimo]    (--minimo: PHP 7.4 y WordPress 6.4, lo más antiguo que admite el plugin)
#   bash montar_b.sh --quitar                 (borra sus contenedores, volúmenes y red)
set -euo pipefail
export MSYS_NO_PATHCONV=1
AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
case "$(uname -s)" in MINGW*|MSYS*) AQUI="$(cygpath -m "$AQUI")"; RAIZ="$(cygpath -m "$RAIZ")";; esac
IMG_WP=${IMG_WP:-wordpress:php8.3-apache} # Otra versión de PHP: IMG_WP=wordpress:php8.1-apache bash montar_b.sh
quitar() {
  docker rm -f kiju_wp_test_b kiju_wp_db_b >/dev/null 2>&1 || true
  docker volume rm kiju_wp_datos_b kiju_wp_html_b >/dev/null 2>&1 || true
}
MINIMO=
for a in "$@"; do case "$a" in
  --quitar) quitar; docker network rm kiju_wp_net_b >/dev/null 2>&1 || true; exit 0;;
  --limpio) quitar;;
  --minimo) MINIMO=1; IMG_WP=wordpress:php7.4-apache;;
esac; done
docker network inspect kiju_wp_net_b >/dev/null 2>&1 || docker network create kiju_wp_net_b >/dev/null
docker inspect kiju_wp_db_b >/dev/null 2>&1 || docker run -d --name kiju_wp_db_b --network kiju_wp_net_b -v kiju_wp_datos_b:/var/lib/mysql \
  -e MARIADB_DATABASE=wp -e MARIADB_USER=wp -e MARIADB_PASSWORD=wp_local -e MARIADB_ROOT_PASSWORD=raiz_local mariadb:11.4 >/dev/null
docker inspect kiju_wp_test_b >/dev/null 2>&1 || docker run -d --name kiju_wp_test_b --network kiju_wp_net_b -p 127.0.0.1:8098:8098 -v kiju_wp_html_b:/var/www/html \
  -v "$RAIZ/kijutech-connector:/var/www/html/wp-content/plugins/kijutech-connector:ro" \
  -v "$AQUI/mu-plugins-b:/var/www/html/wp-content/mu-plugins:ro" \
  -e WORDPRESS_DB_HOST=kiju_wp_db_b -e WORDPRESS_DB_USER=wp -e WORDPRESS_DB_PASSWORD=wp_local -e WORDPRESS_DB_NAME=wp \
  -e WORDPRESS_CONFIG_EXTRA="define('WP_DEBUG_LOG', true); define('WP_DEBUG_DISPLAY', false); define('DISABLE_WP_CRON', true); define('FS_METHOD','direct');" -e WORDPRESS_DEBUG=1 \
  --entrypoint bash "$IMG_WP" -c "sed -i 's/^Listen 80$/Listen 8098/' /etc/apache2/ports.conf; sed -i 's/:80>/:8098>/' /etc/apache2/sites-enabled/*.conf; exec docker-entrypoint.sh apache2-foreground" >/dev/null
docker start kiju_wp_db_b kiju_wp_test_b >/dev/null
wp() { docker run --rm -i --user 33:33 --network kiju_wp_net_b --volumes-from kiju_wp_test_b -e WORDPRESS_DB_HOST=kiju_wp_db_b -e WORDPRESS_DB_USER=wp \
  -e WORDPRESS_DB_PASSWORD=wp_local -e WORDPRESS_DB_NAME=wp -e HOME=/tmp wordpress:cli-php8.3 php -d memory_limit=512M /usr/local/bin/wp --path=/var/www/html "$@"; }
for _ in $(seq 1 60); do docker exec kiju_wp_test_b test -f /var/www/html/wp-config.php && docker exec kiju_wp_db_b mariadb -uwp -pwp_local wp -e 'select 1' >/dev/null 2>&1 && break; sleep 2; done
if ! wp core is-installed 2>/dev/null; then
  wp core install --url=http://127.0.0.1:8098 --title='Reformas Kiju (pruebas B)' --admin_user=admin --admin_password=admin_local --admin_email=admin@example.test --skip-email
  wp rewrite structure '/%postname%/' --hard
  if [ -n "$MINIMO" ]; then wp core update --version=6.4.5 --force; wp core update-db; fi
fi
if [ -n "$MINIMO" ]; then WOO='woocommerce --version=8.5.2'; CF7='contact-form-7 --version=5.8.7'; ELE='elementor --version=3.18.3'; else WOO=woocommerce; CF7=contact-form-7; ELE=elementor; fi
wp plugin is-installed woocommerce || wp plugin install $WOO
wp plugin is-installed contact-form-7 || wp plugin install $CF7
wp plugin is-installed elementor || wp plugin install $ELE
wp plugin activate woocommerce contact-form-7 elementor kijutech-connector
wp plugin list --fields=name,status,version
