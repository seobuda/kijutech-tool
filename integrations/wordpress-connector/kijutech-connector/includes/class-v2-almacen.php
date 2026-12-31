<?php
/**
 * Tablas propias: peticiones (una fila por «clave»: repetir es seguro), cambios (con lo necesario para deshacer cada uno),
 * redirecciones y registro. Instalación y actualización con dbDelta según la versión de esquema; purga diaria.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Almacen {
	const ESQUEMA   = 2;
	const DIAS      = 180;
	const MAX_FILAS = 5000;
	const COLGADA   = 120;

	/** Clave y candado de esta petición, para los trabajos que duran más que COLGADA. */
	private static $clave_viva   = null;
	private static $candado_vivo = null;

	public static function t( $n ) {
		global $wpdb;
		return $wpdb->prefix . 'kiju_' . $n;
	}

	public static function instalar() {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		Kiju_Connector_Log::install();
		$c = $wpdb->get_charset_collate();
		dbDelta(
			'CREATE TABLE ' . self::t( 'peticiones' ) . " (
				id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
				clave varchar(100) NOT NULL,
				huella char(64) NOT NULL,
				estado varchar(12) NOT NULL,
				respuesta longtext NULL,
				creada datetime NOT NULL,
				PRIMARY KEY  (id),
				UNIQUE KEY clave (clave)
			) {$c};"
		);
		dbDelta(
			'CREATE TABLE ' . self::t( 'cambios' ) . " (
				id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
				clave varchar(100) NOT NULL,
				orden smallint(5) unsigned NOT NULL,
				tipo varchar(16) NOT NULL,
				objeto_id bigint(20) unsigned NOT NULL DEFAULT 0,
				op varchar(32) NOT NULL,
				ref varchar(200) NOT NULL DEFAULT '',
				estado varchar(12) NOT NULL,
				datos longtext NOT NULL,
				creado datetime NOT NULL,
				deshecho datetime NULL,
				PRIMARY KEY  (id),
				UNIQUE KEY clave_orden (clave, orden),
				KEY objeto (tipo, objeto_id, estado)
			) {$c};"
		);
		dbDelta(
			'CREATE TABLE ' . self::t( 'redirecciones' ) . " (
				id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
				desde text NOT NULL,
				desde_hash char(64) NOT NULL,
				hasta text NOT NULL,
				hasta_hash char(64) NOT NULL DEFAULT '',
				codigo smallint(5) unsigned NOT NULL,
				creada datetime NOT NULL,
				PRIMARY KEY  (id),
				UNIQUE KEY desde_hash (desde_hash),
				KEY hasta_hash (hasta_hash)
			) {$c};"
		);
		update_option( 'kiju_connector_esquema', self::ESQUEMA );
	}

	public static function purgar() {
		global $wpdb;
		$limite = gmdate( 'Y-m-d H:i:s', time() - self::DIAS * DAY_IN_SECONDS );
		// Lo que quedó a medias con originales guardados no caduca: sin su fila no se podría reponer.
		$sueltas = "'" . implode( "','", array_keys( Kiju2_Sueltas::CLASES ) ) . "'";
		$salvo   = array( 'creada' => ' AND clave NOT IN (SELECT clave FROM ' . self::t( 'cambios' ) . " WHERE estado = 'preparado' AND op IN ({$sueltas}))", 'creado' => " AND NOT (estado = 'preparado' AND op IN ({$sueltas}))", 'created_at' => '' );
		foreach ( array( self::t( 'peticiones' ) => 'creada', self::t( 'cambios' ) => 'creado', Kiju_Connector_Log::table() => 'created_at' ) as $tabla => $col ) {
			$wpdb->query( $wpdb->prepare( "DELETE FROM {$tabla} WHERE {$col} < %s{$salvo[$col]}", $limite ) ); // phpcs:ignore
			$corte = intval( $wpdb->get_var( $wpdb->prepare( "SELECT id FROM {$tabla} ORDER BY id DESC LIMIT 1 OFFSET %d", self::MAX_FILAS ) ) );
			if ( $corte ) {
				$wpdb->query( $wpdb->prepare( "DELETE FROM {$tabla} WHERE id <= %d{$salvo[$col]}", $corte ) ); // phpcs:ignore
			}
		}
	}

	// --- Peticiones --------------------------------------------------------------------------------------------------------

	/**
	 * Reserva la clave. Devuelve null si hay que ejecutar, la respuesta guardada si ya se hizo, o «colgada» si una ejecución
	 * anterior murió a medias (hay que mirar qué llegó a guardar).
	 */
	public static function empezar( $clave, $huella ) {
		global $wpdb;
		self::$clave_viva = $clave;
		$t                = self::t( 'peticiones' );
		if ( 1 === intval( $wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO {$t} (clave, huella, estado, creada) VALUES (%s, %s, 'en_curso', %s)", $clave, $huella, current_time( 'mysql', true ) ) ) ) ) {
			return null;
		}
		$f = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$t} WHERE clave = %s", $clave ) );
		if ( ! $f ) {
			throw new Kiju2_Error( 'kiju_ocupada', 'Esa petición se está atendiendo ahora mismo.' );
		}
		if ( ! hash_equals( $f->huella, $huella ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Esa clave ya se usó con otra petición.' );
		}
		if ( 'hecha' === $f->estado ) {
			$r = json_decode( (string) $f->respuesta, true );
			return is_array( $r ) ? $r : array();
		}
		if ( strtotime( $f->creada . ' UTC' ) > time() - self::COLGADA ) {
			throw new Kiju2_Error( 'kiju_ocupada', 'Esa petición se está atendiendo ahora mismo.' );
		}
		// Se retoma una sola vez: quien consiga cambiar la fecha.
		if ( 1 !== intval( $wpdb->query( $wpdb->prepare( "UPDATE {$t} SET creada = %s WHERE id = %d AND creada = %s", current_time( 'mysql', true ), $f->id, $f->creada ) ) ) ) {
			throw new Kiju2_Error( 'kiju_ocupada', 'Esa petición se está atendiendo ahora mismo.' );
		}
		return 'colgada';
	}

	public static function terminar( $clave, $respuesta ) {
		global $wpdb;
		$wpdb->update( self::t( 'peticiones' ), array( 'estado' => 'hecha', 'respuesta' => wp_json_encode( $respuesta ) ), array( 'clave' => $clave ) );
	}

	/** Una petición que falla no gasta su clave. */
	public static function soltar( $clave ) {
		global $wpdb;
		$wpdb->delete( self::t( 'peticiones' ), array( 'clave' => $clave ) );
		$wpdb->delete( self::t( 'cambios' ), array( 'clave' => $clave, 'estado' => 'preparado' ) );
	}

	// --- Cambios -----------------------------------------------------------------------------------------------------------

	public static function preparar( $clave, $orden, $tipo, $objeto_id, $op, $ref, $datos ) {
		global $wpdb;
		$json = wp_json_encode( $datos );
		$ok   = $json && $wpdb->insert( self::t( 'cambios' ), array( 'clave' => $clave, 'orden' => $orden, 'tipo' => $tipo, 'objeto_id' => $objeto_id, 'op' => $op, 'ref' => substr( $ref, 0, 200 ), 'estado' => 'preparado', 'datos' => $json, 'creado' => current_time( 'mysql', true ) ) );
		if ( ! $ok ) {
			// Sin poder guardar cómo deshacerlo, no se cambia nada.
			throw new Kiju2_Error( 'kiju_no_editable', 'No se puede guardar la copia para deshacer: no se ha cambiado nada.' );
		}
		return intval( $wpdb->insert_id );
	}

	public static function actualizar( $id, $campos ) {
		global $wpdb;
		if ( isset( $campos['datos'] ) ) {
			$campos['datos'] = wp_json_encode( $campos['datos'] );
		}
		$wpdb->update( self::t( 'cambios' ), $campos, array( 'id' => $id ) );
	}

	private static function fila( $f ) {
		if ( $f ) {
			$f->id        = intval( $f->id );
			$f->objeto_id = intval( $f->objeto_id );
			$f->datos     = json_decode( $f->datos, true );
		}
		return $f;
	}

	public static function cambio( $id ) {
		global $wpdb;
		return self::fila( $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . self::t( 'cambios' ) . ' WHERE id = %d', $id ) ) );
	}

	public static function de_clave( $clave ) {
		global $wpdb;
		return array_map( array( __CLASS__, 'fila' ), $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM ' . self::t( 'cambios' ) . ' WHERE clave = %s ORDER BY orden', $clave ) ) );
	}

	public static function vigentes( $tipo, $id ) {
		global $wpdb;
		return array_map( array( __CLASS__, 'fila' ), $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM ' . self::t( 'cambios' ) . " WHERE tipo = %s AND objeto_id = %d AND estado = 'vigente' ORDER BY id", $tipo, $id ) ) );
	}

	// --- Candado -----------------------------------------------------------------------------------------------------------

	/** Un cambio a la vez por contenido; las entradas comparten candado con el protocolo 1. */
	public static function bloquear( $tipo, $id ) {
		global $wpdb;
		if ( isset( Kiju2_Estructura::WIDGETS[ $tipo ] ) ) {
			$id = 0; // Todos los widgets de una clase viven en la misma opción.
		}
		$n = 'kiju_l_' . ( in_array( $tipo, array( 'entrada', 'medio' ), true ) ? '' : $tipo . '_' ) . $id;
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name = %s AND option_value < %s", $n, (string) ( time() - self::COLGADA ) ) );
		if ( 1 !== intval( $wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, %s, 'no')", $n, (string) time() ) ) ) ) {
			throw new Kiju2_Error( 'kiju_ocupada', 'Ya se está cambiando ese contenido: inténtalo en un minuto.' );
		}
		self::$candado_vivo = $n;
		return $n;
	}

	/** Un trabajo largo sigue vivo: que nadie lo dé por colgado ni le quite el candado. */
	public static function latir() {
		static $ultimo = 0;
		if ( time() - $ultimo < 10 ) {
			return;
		}
		global $wpdb;
		$ultimo = time();
		if ( self::$clave_viva ) {
			$wpdb->update( self::t( 'peticiones' ), array( 'creada' => current_time( 'mysql', true ) ), array( 'clave' => self::$clave_viva, 'estado' => 'en_curso' ) );
		}
		if ( self::$candado_vivo ) {
			$wpdb->update( $wpdb->options, array( 'option_value' => (string) time() ), array( 'option_name' => self::$candado_vivo ) );
		}
	}

	/** PHP se ha muerto y ya está todo repuesto: la clave y el candado quedan libres. */
	public static function rendirse() {
		if ( self::$clave_viva ) {
			self::soltar( self::$clave_viva );
		}
		if ( self::$candado_vivo ) {
			self::liberar( self::$candado_vivo );
		}
	}

	public static function liberar( $n ) {
		global $wpdb;
		self::$candado_vivo = null;
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name = %s", $n ) );
	}

	// --- Registro ----------------------------------------------------------------------------------------------------------

	public static function registro( $desde, $limite ) {
		global $wpdb;
		$t   = Kiju_Connector_Log::table();
		$out = array();
		foreach ( $wpdb->get_results( $wpdb->prepare( "SELECT id, created_at, operation, post_id, status, objeto, detail FROM {$t} WHERE id > %d ORDER BY id ASC LIMIT %d", $desde, $limite ) ) as $f ) {
			$o = $f->objeto ? json_decode( $f->objeto, true ) : null;
			if ( ! $o && intval( $f->post_id ) ) {
				$o = array( 'tipo' => 'entrada', 'id' => intval( $f->post_id ) );
			}
			$motivo = Kiju_Connector_Log::motivo( $f->detail );
			$out[]  = array( 'id' => intval( $f->id ), 'fecha' => str_replace( ' ', 'T', $f->created_at ) . 'Z', 'operacion' => $f->operation, 'objeto' => $o, 'estado' => $f->status ) + ( $motivo ? array( 'detalle' => $motivo ) : array() );
		}
		return $out;
	}
}
