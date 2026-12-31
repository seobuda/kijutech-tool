<?php
/**
 * Registro de operaciones del conector en una tabla propia: quién, qué, antes y después. Consultas fijas y preparadas.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju_Connector_Log {
	public static function table() {
		global $wpdb;
		return $wpdb->prefix . 'kiju_connector_log';
	}

	public static function install() {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$table   = self::table();
		$charset = $wpdb->get_charset_collate();
		dbDelta(
			"CREATE TABLE {$table} (
				id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
				created_at datetime NOT NULL,
				operation varchar(32) NOT NULL,
				post_id bigint(20) unsigned NOT NULL DEFAULT 0,
				status varchar(16) NOT NULL,
				detail longtext NOT NULL,
				objeto varchar(255) NULL,
				PRIMARY KEY  (id),
				KEY post_id (post_id)
			) {$charset};"
		);
	}

	public static function add( $operation, $post_id, $status, $detail, $objeto = null ) {
		global $wpdb;
		$wpdb->insert(
			self::table(),
			array(
				'created_at' => current_time( 'mysql', true ),
				'operation'  => substr( (string) $operation, 0, 32 ),
				'post_id'    => intval( $post_id ),
				'status'     => substr( (string) $status, 0, 16 ),
				'detail'     => wp_json_encode( $detail ),
				'objeto'     => $objeto ? wp_json_encode( $objeto ) : null,
			),
			array( '%s', '%s', '%d', '%s', '%s', '%s' )
		);
	}

	/** Por qué se rechazó y qué difería, para enseñarlo: códigos y nombres de campos. */
	public static function motivo( $detail ) {
		$d = json_decode( (string) $detail, true );
		return is_array( $d ) && ! empty( $d['detalle'] ) && is_string( $d['detalle'] ) ? $d['detalle'] : null;
	}

	public static function recent( $limit = 50 ) {
		global $wpdb;
		$table = self::table();
		return $wpdb->get_results( $wpdb->prepare( "SELECT id, created_at, operation, post_id, status, detail FROM {$table} ORDER BY id DESC LIMIT %d", intval( $limit ) ), ARRAY_A );
	}
}
