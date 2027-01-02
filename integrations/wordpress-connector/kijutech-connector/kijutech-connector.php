<?php
/**
 * Plugin Name:       Kijutech Connector
 * Description:       Conecta esta web con Brain, la herramienta de Kijutech: lee sus páginas y aplica cambios concretos (textos, enlaces, imágenes, datos para Google y redirecciones) con petición firmada, comprobación y vuelta atrás. No ejecuta código ni consultas que lleguen de fuera.
 * Version:           2.6.0
 * Requires at least: 6.4
 * Requires PHP:      7.4
 * Author:            Kijutech
 * License:           Propietaria (uso interno de Kijutech y sus clientes)
 * Text Domain:       kijutech-connector
 * Update URI:        https://brain.kijutech.com/api/conector/wordpress
 *
 * Contrato con Brain: docs/web/PROTOCOLO-CONECTOR-2.md. Las rutas del protocolo 1 (kijutech/v1) se conservan; sus reglas de
 * referencia están en lib/web/page-schema.ts y lib/web/hmac.ts: si cambias una aquí, cámbiala también allí.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'KIJU_CONNECTOR_VERSION', '2.6.0' );
define( 'KIJU_CONNECTOR_DIR', plugin_dir_path( __FILE__ ) );
define( 'KIJU_CONNECTOR_ROLE', 'kiju_connector' );
define( 'KIJU_CONNECTOR_NS', 'kijutech/v1' );
define( 'KIJU_CONNECTOR_MAX_BACKUPS', 10 );
if ( ! defined( 'KIJU_CONNECTOR_CLAVES' ) ) {
	// Claves públicas Ed25519 que pueden firmar una actualización, separadas por comas. Basta con una. Vacío = no se actualiza.
	define( 'KIJU_CONNECTOR_CLAVES', 'h7RmoOJK9HAiCcN5p5bGQZoqOhxtO6sMfYAMzHccyE8=,13FG+ASRoJZVa9NZBU8y+iHlDIegT39lt2K1nYrrl/k=' );
}

/** Las clases se cargan solo cuando hacen falta: una visita normal a la web apenas lee dos archivos. */
spl_autoload_register(
	function ( $clase ) {
		$v1 = array( 'Auth', 'Schema', 'Pages', 'Cache', 'Log', 'Rest', 'Admin' );
		if ( 0 === strpos( $clase, 'Kiju_Connector_' ) && in_array( substr( $clase, 15 ), $v1, true ) ) {
			require_once KIJU_CONNECTOR_DIR . 'includes/class-' . strtolower( substr( $clase, 15 ) ) . '.php';
		} elseif ( preg_match( '/^Kiju2_([A-Z][a-z]+)$/', $clase, $m ) ) {
			foreach ( array( 'v2', 'v21', 'v24', 'v25', 'v26' ) as $v ) {
				$f = KIJU_CONNECTOR_DIR . "includes/class-{$v}-" . strtolower( $m[1] ) . '.php';
				if ( is_file( $f ) ) {
					require_once $f;
					break;
				}
			}
		}
	}
);

register_activation_hook( __FILE__, array( 'Kiju2_Alta', 'instalar' ) );
register_deactivation_hook(
	__FILE__,
	function () {
		wp_clear_scheduled_hook( 'kiju_connector_cleanup' );
	}
);

add_action(
	'kiju_connector_cleanup',
	function () {
		Kiju_Connector_Auth::cleanup_nonces();
		if ( get_option( 'kiju_connector_esquema' ) ) {
			Kiju2_Almacen::purgar();
			Kiju2_Sueltas::recoger();
			Kiju2_Caja::purgar();
		}
	}
);
add_action( 'rest_api_init', array( 'Kiju_Connector_Rest', 'register_routes' ) );
add_action( 'rest_api_init', array( 'Kiju2_Rest', 'registrar' ) );
add_action( 'admin_menu', array( 'Kiju_Connector_Admin', 'menu' ) );
add_action( 'admin_post_kiju_connector', array( 'Kiju_Connector_Admin', 'guardar' ) );
add_action( 'admin_init', array( 'Kiju2_Alta', 'al_dia' ) );
add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), array( 'Kiju_Connector_Admin', 'enlace' ) );
add_action( 'template_redirect', array( 'Kiju2_Redirecciones', 'servir' ), 0 );
add_action( 'wp', array( 'Kiju2_Seo', 'enganchar' ) );
add_action( 'wp', array( 'Kiju2_Estilos', 'enganchar' ) );
add_action( 'wp', array( 'Kiju2_Cabeza', 'enganchar' ) );
add_filter( 'comments_template', array( 'Kiju2_Comentarios', 'plantilla' ), PHP_INT_MAX );
add_action( 'deleted_plugin', array( 'Kiju2_Plugins', 'borrado' ), 10, 2 );
add_action( 'gform_after_submission', array( 'Kiju2_Medicion', 'gravity' ) );
add_action( 'wp_mail_succeeded', array( 'Kiju2_Correo', 'bien' ) );
add_action( 'wp_mail_failed', array( 'Kiju2_Correo', 'mal' ) );
Kiju2_Alta::cerrar_puertas();
Kiju2_Actualizar::enganchar();
