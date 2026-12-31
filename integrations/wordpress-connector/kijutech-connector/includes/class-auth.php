<?php
/**
 * Firma HMAC-SHA256 de cada petición (igual que lib/web/hmac.ts):
 *   MÉTODO \n ruta REST \n sha256(cuerpo) \n marca de tiempo \n nonce
 * Ventana de 5 minutos y nonce de un solo uso. La firma se comprueba ANTES de gastar el nonce.
 *
 * Por qué no contraseña de aplicación: su credencial alcanza toda la REST API del usuario, algunos hostings quitan la
 * cabecera Authorization y no hay forma de limitar su alcance. Con la firma, solo las rutas de este plugin.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju_Connector_Auth {
	const WINDOW = 300;
	/** La última petición aceptada venía firmada con el secreto anterior a una rotación reciente. */
	public static $con_previo = false;

	public static function canonical( $method, $route, $body, $timestamp, $nonce ) {
		return implode( "\n", array( strtoupper( $method ), $route, hash( 'sha256', (string) $body ), (string) intval( $timestamp ), $nonce ) );
	}

	public static function sign( $secret, $method, $route, $body, $timestamp, $nonce ) {
		return hash_hmac( 'sha256', self::canonical( $method, $route, $body, $timestamp, $nonce ), $secret );
	}

	/**
	 * Comprueba la petición. Devuelve true o WP_Error (siempre 401 con un código corto, sin detalles útiles para un atacante).
	 *
	 * @param WP_REST_Request $request Petición.
	 */
	public static function verify( $request ) {
		$key_id = (string) get_option( 'kiju_connector_key_id', '' );
		$secret = (string) get_option( 'kiju_connector_secret', '' );
		if ( '' === $key_id || strlen( $secret ) < 32 ) {
			return new WP_Error( 'kiju_sin_configurar', 'Conector sin configurar.', array( 'status' => 503 ) );
		}
		$key   = (string) $request->get_header( 'x_kiju_key' );
		$ts    = (string) $request->get_header( 'x_kiju_timestamp' );
		$nonce = (string) $request->get_header( 'x_kiju_nonce' );
		$sig   = (string) $request->get_header( 'x_kiju_signature' );
		if ( '' === $key || ! ctype_digit( $ts ) || ! preg_match( '/^[A-Za-z0-9_-]{16,64}$/', $nonce ) || ! preg_match( '/^[0-9a-f]{64}$/', $sig ) ) {
			return self::deny( 'kiju_cabeceras' );
		}
		$route = (string) $request->get_route();
		if ( ! preg_match( '#^/kijutech/v[12]/[a-z0-9/_-]{1,120}$#', $route ) ) {
			return self::deny( 'kiju_ruta' );
		}
		if ( ! hash_equals( $key_id, $key ) ) {
			return self::deny( 'kiju_clave' );
		}
		if ( abs( time() - intval( $ts ) ) > self::WINDOW ) {
			return self::deny( 'kiju_caducada' );
		}
		$expected = self::sign( $secret, $request->get_method(), $route, $request->get_body(), intval( $ts ), $nonce );
		self::$con_previo = false;
		if ( ! hash_equals( $expected, $sig ) ) {
			// Tras rotar el secreto, el anterior vale unos minutos (solo si la rotación ha ocurrido de verdad).
			$previo = Kiju2_Alta::secreto_previo();
			if ( '' === $previo || ! hash_equals( self::sign( $previo, $request->get_method(), $route, $request->get_body(), intval( $ts ), $nonce ), $sig ) ) {
				return self::deny( 'kiju_firma' );
			}
			self::$con_previo = true;
		}
		// Nonce de un uso: INSERT IGNORE sobre el índice único de option_name es atómico (add_option mira y luego inserta,
		// y dos repeticiones simultáneas podrían pasar). Si no se insertó ninguna fila, el nonce ya se usó.
		global $wpdb;
		$inserted = $wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, %s, 'no')", 'kiju_n_' . sha1( $nonce ), (string) time() ) );
		if ( 1 !== intval( $inserted ) ) {
			return self::deny( 'kiju_nonce_repetido' );
		}
		return true;
	}

	private static function deny( $code ) {
		return new WP_Error( $code, 'Firma no válida.', array( 'status' => 401 ) );
	}

	/** Borra los nonces más viejos que dos ventanas (tarea horaria). Consulta fija y preparada: sin datos de la petición. */
	public static function cleanup_nonces() {
		global $wpdb;
		$limit = (string) ( time() - 2 * self::WINDOW );
		$wpdb->query(
			$wpdb->prepare(
				"DELETE FROM {$wpdb->options} WHERE option_name LIKE %s AND CAST(option_value AS UNSIGNED) < %d",
				$wpdb->esc_like( 'kiju_n_' ) . '%',
				intval( $limit )
			)
		);
	}
}
