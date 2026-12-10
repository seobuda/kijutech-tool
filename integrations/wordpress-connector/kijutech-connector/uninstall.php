<?php
/**
 * Al desinstalar: se borran los ajustes, los nonces y el rol. Las copias de las páginas (meta _kiju_connector_backups) y
 * el registro se conservan a propósito: borrar datos de una web de cliente no lo decide un plugin.
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

foreach ( array( 'kiju_connector_key_id', 'kiju_connector_secret', 'kiju_connector_user', 'kiju_connector_read_only' ) as $opt ) {
	delete_option( $opt );
}
global $wpdb;
$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like( 'kiju_n_' ) . '%' ) );
remove_role( 'kiju_connector' );
