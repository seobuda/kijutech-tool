<?php
/**
 * Al desinstalar se borran los ajustes, los nonces y el rol. Se conservan a propósito las tablas de cambios, redirecciones y
 * registro, las copias de las páginas y el usuario (sin rol ni contraseña conocida): borrarlo se llevaría las revisiones de
 * las páginas que guardó, y borrar datos de una web de cliente no lo decide un plugin.
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

foreach ( array( 'key_id', 'secret', 'secret_prev', 'user', 'read_only', 'origen', 'visto', 'apagados', 'autoactualizar', 'esquema', 'css', 'migas', 'boton', 'medicion', 'encendidos' ) as $kiju_o ) {
	delete_option( 'kiju_connector_' . $kiju_o );
}
global $wpdb;
$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s", $wpdb->esc_like( 'kiju_n_' ) . '%', $wpdb->esc_like( 'kiju_l_' ) . '%' ) );
remove_role( 'kiju_connector' );
