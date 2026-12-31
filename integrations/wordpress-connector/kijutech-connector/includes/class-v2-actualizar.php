<?php
/**
 * Actualización del plugin con el mecanismo de WordPress (cabecera «Update URI»). Brain publica version.json y el zip; aquí
 * solo se acepta una versión MAYOR que la instalada, firmada con Ed25519 por una de las claves públicas del plugin y con el
 * mismo sha256. La clave privada no está ni en Brain ni aquí: quien controle el servidor no puede colar código.
 *
 * Firma sobre el texto: kijutech-connector|<version>|<sha256 en hexadecimal>
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Actualizar {
	const ZIP      = 'https://brain.kijutech.com/api/conector/wordpress';
	const VERSION  = 'https://brain.kijutech.com/api/conector/wordpress?v=1';
	const MAX_ZIP  = 5242880;

	public static function enganchar() {
		add_filter( 'update_plugins_brain.kijutech.com', array( __CLASS__, 'ofrecer' ), 10, 3 );
		add_filter( 'upgrader_pre_download', array( __CLASS__, 'descargar' ), 10, 4 );
		add_filter( 'auto_update_plugin', array( __CLASS__, 'sola' ), 20, 2 );
	}

	private static function propio() {
		return plugin_basename( KIJU_CONNECTOR_DIR . 'kijutech-connector.php' );
	}

	private static function claves() {
		return array_filter( array_map( 'trim', explode( ',', (string) KIJU_CONNECTOR_CLAVES ) ) );
	}

	/** ¿Firmado por alguna de las claves? Sin claves o sin sodio, nunca. */
	public static function firmado( $version, $sha, $firma ) {
		if ( ! function_exists( 'sodium_crypto_sign_verify_detached' ) || ! is_string( $firma ) ) {
			return false;
		}
		$f = base64_decode( $firma, true ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
		if ( ! $f || 64 !== strlen( $f ) ) {
			return false;
		}
		foreach ( self::claves() as $c ) {
			$k = base64_decode( $c, true ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
			try {
				if ( $k && 32 === strlen( $k ) && sodium_crypto_sign_verify_detached( $f, "kijutech-connector|{$version}|{$sha}", $k ) ) {
					return true;
				}
			} catch ( \Throwable $e ) {
				continue;
			}
		}
		return false;
	}

	/** Manifiesto de Brain, ya comprobado, o null si no hay nada nuevo de fiar. */
	public static function manifiesto() {
		if ( ! self::claves() ) {
			return null;
		}
		$r = wp_safe_remote_get( self::VERSION, array( 'timeout' => 10, 'redirection' => 0, 'limit_response_size' => 20000, 'user-agent' => 'KijutechConnector' ) );
		if ( is_wp_error( $r ) || 200 !== intval( wp_remote_retrieve_response_code( $r ) ) ) {
			return null;
		}
		$m = json_decode( wp_remote_retrieve_body( $r ), true );
		if ( ! is_array( $m ) || ! isset( $m['version'], $m['sha256'], $m['firma'] ) || ! is_string( $m['version'] ) || ! is_string( $m['sha256'] ) ) {
			return null;
		}
		if ( ! preg_match( '/^\d{1,4}\.\d{1,4}\.\d{1,4}$/', $m['version'] ) || ! preg_match( '/^[0-9a-f]{64}$/', $m['sha256'] ) || version_compare( $m['version'], KIJU_CONNECTOR_VERSION, '<=' ) || ! self::firmado( $m['version'], $m['sha256'], $m['firma'] ) ) {
			return null;
		}
		return $m;
	}

	public static function ofrecer( $update, $datos, $archivo ) {
		if ( self::propio() !== $archivo ) {
			return $update;
		}
		$m = self::manifiesto();
		if ( ! $m ) {
			return false;
		}
		return array(
			'id'           => self::ZIP,
			'slug'         => 'kijutech-connector',
			'plugin'       => $archivo,
			'version'      => $m['version'],
			'new_version'  => $m['version'],
			'url'          => 'https://brain.kijutech.com',
			'package'      => self::ZIP,
			'requires'     => isset( $m['requiere_wp'] ) ? (string) $m['requiere_wp'] : '',
			'requires_php' => isset( $m['requiere_php'] ) ? (string) $m['requiere_php'] : '',
		);
	}

	/** Antes de instalar se vuelve a pedir el manifiesto y se comprueba el archivo descargado, byte a byte. */
	public static function descargar( $respuesta, $paquete, $upgrader, $extra = array() ) {
		$es = self::ZIP === $paquete || ( is_array( $extra ) && isset( $extra['plugin'] ) && self::propio() === $extra['plugin'] );
		if ( ! $es ) {
			return $respuesta;
		}
		$no = new WP_Error( 'kiju_firma_actualizacion', 'La actualización de Kijutech Connector no está bien firmada: no se instala.' );
		if ( self::ZIP !== $paquete ) {
			return $no;
		}
		$m = self::manifiesto();
		if ( ! $m ) {
			return $no;
		}
		require_once ABSPATH . 'wp-admin/includes/file.php';
		$tmp = download_url( self::ZIP, 60 );
		if ( is_wp_error( $tmp ) ) {
			return $tmp;
		}
		if ( filesize( $tmp ) > self::MAX_ZIP || ! hash_equals( $m['sha256'], (string) hash_file( 'sha256', $tmp ) ) ) {
			wp_delete_file( $tmp );
			return $no;
		}
		return $tmp;
	}

	/** Se actualiza solo salvo que un administrador lo apague en los ajustes del conector. */
	public static function sola( $si, $item ) {
		if ( isset( $item->plugin ) && self::propio() === $item->plugin ) {
			return (bool) get_option( 'kiju_connector_autoactualizar', true );
		}
		return $si;
	}
}
