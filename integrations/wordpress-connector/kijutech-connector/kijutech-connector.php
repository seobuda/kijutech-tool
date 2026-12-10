<?php
/**
 * Plugin Name:       Kijutech Connector
 * Description:       Conector mínimo y firmado para que la herramienta de Kijutech lea el esquema editable de una página (Elementor, Divi, Gutenberg) y aplique parches de texto con copia previa. Sin ejecutar PHP ni SQL arbitrarios.
 * Version:           1.0.0
 * Requires at least: 6.4
 * Requires PHP:      7.4
 * Author:            Kijutech
 * License:           Propietaria (uso interno de Kijutech y sus clientes)
 * Text Domain:       kijutech-connector
 *
 * Diseño: docs/web/DISENO-AGENTE-WEB.md en el repositorio de la herramienta. La implementación de referencia de las reglas
 * (identificadores de nodo, hash, saneado) está en lib/web/page-schema.ts y lib/web/hmac.ts: si cambias una regla aquí,
 * cámbiala también allí.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'KIJU_CONNECTOR_VERSION', '1.0.0' );
define( 'KIJU_CONNECTOR_DIR', plugin_dir_path( __FILE__ ) );
define( 'KIJU_CONNECTOR_ROLE', 'kiju_connector' );
define( 'KIJU_CONNECTOR_NS', 'kijutech/v1' );
define( 'KIJU_CONNECTOR_MAX_BACKUPS', 10 );

require_once KIJU_CONNECTOR_DIR . 'includes/class-auth.php';
require_once KIJU_CONNECTOR_DIR . 'includes/class-schema.php';
require_once KIJU_CONNECTOR_DIR . 'includes/class-pages.php';
require_once KIJU_CONNECTOR_DIR . 'includes/class-cache.php';
require_once KIJU_CONNECTOR_DIR . 'includes/class-log.php';
require_once KIJU_CONNECTOR_DIR . 'includes/class-rest.php';
require_once KIJU_CONNECTOR_DIR . 'includes/class-admin.php';

/**
 * Rol a medida: editar páginas y entradas (también las publicadas y las de otros), y nada más. Sin publicar contenido
 * nuevo, sin subir archivos, sin unfiltered_html (el HTML pasa por wp_kses), sin menús, ajustes, plugins ni usuarios.
 */
function kiju_connector_activate() {
	remove_role( KIJU_CONNECTOR_ROLE );
	add_role(
		KIJU_CONNECTOR_ROLE,
		'Kijutech Connector',
		array(
			'read'                 => true,
			'edit_posts'           => true,
			'edit_others_posts'    => true,
			'edit_published_posts' => true,
			'edit_pages'           => true,
			'edit_others_pages'    => true,
			'edit_published_pages' => true,
		)
	);
	Kiju_Connector_Log::install();
	if ( ! wp_next_scheduled( 'kiju_connector_cleanup' ) ) {
		wp_schedule_event( time() + 300, 'hourly', 'kiju_connector_cleanup' );
	}
}
register_activation_hook( __FILE__, 'kiju_connector_activate' );

function kiju_connector_deactivate() {
	wp_clear_scheduled_hook( 'kiju_connector_cleanup' );
}
register_deactivation_hook( __FILE__, 'kiju_connector_deactivate' );

add_action( 'kiju_connector_cleanup', array( 'Kiju_Connector_Auth', 'cleanup_nonces' ) );
add_action( 'rest_api_init', array( 'Kiju_Connector_Rest', 'register_routes' ) );
add_action( 'admin_menu', array( 'Kiju_Connector_Admin', 'menu' ) );
add_action( 'admin_init', array( 'Kiju_Connector_Admin', 'register_settings' ) );
