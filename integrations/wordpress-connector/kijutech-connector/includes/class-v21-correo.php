<?php
/**
 * ¿Salen los avisos de los formularios? Cuenta por día los correos de un formulario que salen y los que fallan, y manda una prueba
 * a un buzón de Kijutech cuando Brain la pide. Nunca guarda direcciones, asuntos, textos ni el mensaje del error.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Correo {
	const OPCION = 'kiju_connector_correo';
	/** Fija: nadie puede pedir que la web escriba a otra dirección. */
	const BUZON = 'prueba-web@equipo.kijutech.com';
	const DIAS  = 60;

	private static $probando = false;
	private static $clase    = null;
	/** WordPress espera cinco minutos a un servidor de correo que no contesta; Brain no espera tanto. */
	const ESPERA = 20;

	/** ¿Esta petición es alguien enviando un formulario? Se mira lo que manda cada plugin, no lo que ha escrito. */
	private static function de_formulario() {
		// phpcs:disable WordPress.Security.NonceVerification
		if ( wp_doing_cron() || empty( $_POST ) ) {
			return false;
		}
		$accion = isset( $_POST['action'] ) && is_string( $_POST['action'] ) ? $_POST['action'] : '';
		if ( isset( $_POST['_wpcf7'] ) || isset( $_POST['gform_submit'] ) || isset( $_POST['wpforms']['id'] ) || in_array( $accion, array( 'elementor_pro_forms_send_form', 'fluentform_submit' ), true ) ) {
			return true;
		}
		foreach ( array_keys( $_POST ) as $k ) {
			if ( 0 === strpos( (string) $k, 'et_pb_contactform_submit' ) ) {
				return true;
			}
		}
		// phpcs:enable
		return false;
	}

	/** Otro plugin puede cambiar la función de correo entera y no avisar de nada: entonces no se sabe. */
	private static function sustituido() {
		$f = new ReflectionFunction( 'wp_mail' );
		return false === strpos( wp_normalize_path( (string) $f->getFileName() ), '/' . WPINC . '/pluggable.php' );
	}

	private static function clase( $texto ) {
		foreach ( array( 'clave' => '~authenticat|autentic|password|contraseñ~iu', 'conexion' => '~connect|conect|timed? ?out|network~iu', 'direccion' => '~recipient|destinatari|address|direcci~iu' ) as $c => $re ) {
			if ( preg_match( $re, $texto ) ) {
				return $c;
			}
		}
		return 'otro';
	}

	private static function guardado() {
		$d = get_option( self::OPCION );
		return ( is_array( $d ) ? $d : array() ) + array( 'dias' => array(), 'bien' => 0, 'mal' => 0, 'clase' => null );
	}

	private static function apuntar( $bien, $clase = null ) {
		try {
			if ( self::$probando || ! self::de_formulario() || ! Kiju2_Alta::encendida( 'correo.probar' ) ) {
				return;
			}
			$d   = self::guardado();
			$hoy = gmdate( 'Y-m-d' );
			$x   = isset( $d['dias'][ $hoy ] ) ? $d['dias'][ $hoy ] : array( 0, 0 );
			++$x[ $bien ? 0 : 1 ];
			$d['dias'][ $hoy ]           = $x;
			$d['dias']                   = array_slice( $d['dias'], -self::DIAS, null, true );
			$d[ $bien ? 'bien' : 'mal' ] = time();
			$d['clase']                  = $bien ? $d['clase'] : $clase;
			update_option( self::OPCION, $d, false );
		} catch ( \Throwable $e ) {
			unset( $e ); // Contar nunca puede estropear el envío de un contacto.
		}
	}

	public static function bien() {
		self::apuntar( true );
	}

	public static function mal( $error ) {
		self::$clase = self::clase( is_wp_error( $error ) ? $error->get_error_message() : '' );
		self::apuntar( false, self::$clase );
	}

	/** Para /salud. «envios» es null si no se cuenta: está apagado o no se puede saber. */
	public static function leer() {
		$fuera = self::sustituido();
		if ( $fuera || ! Kiju2_Alta::encendida( 'correo.probar' ) ) {
			return array( 'sustituido' => $fuera, 'envios' => null );
		}
		$d     = self::guardado();
		$desde = gmdate( 'Y-m-d', time() - 30 * DAY_IN_SECONDS );
		$n     = array( 0, 0 );
		foreach ( $d['dias'] as $dia => $x ) {
			if ( $dia >= $desde ) {
				$n = array( $n[0] + $x[0], $n[1] + $x[1] );
			}
		}
		$f = function ( $t ) {
			return $t ? gmdate( 'Y-m-d\TH:i:s\Z', $t ) : null;
		};
		return array( 'sustituido' => false, 'envios' => array( 'bien_30' => $n[0], 'mal_30' => $n[1], 'ultimo_bien' => $f( $d['bien'] ), 'ultimo_mal' => $f( $d['mal'] ), 'clase' => $d['clase'] ) );
	}

	public static function con_prisa( $correo ) {
		$correo->Timeout = min( self::ESPERA, intval( $correo->Timeout ) ? intval( $correo->Timeout ) : self::ESPERA ); // phpcs:ignore WordPress.NamingConventions.ValidVariableName
	}

	/** Manda la prueba. Solo cambia el código, que pone Brain y vale una vez. */
	public static function probar( $c ) {
		if ( ! Kiju2_Alta::encendida( 'correo.probar' ) || get_option( 'kiju_connector_read_only', false ) ) {
			throw new Kiju2_Error( 'kiju_sin_capacidad', 'La prueba de correo está apagada en esta web.' );
		}
		if ( ! isset( $c['codigo'] ) || ! is_string( $c['codigo'] ) || ! preg_match( '~^[a-f0-9]{32}$~D', $c['codigo'] ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Falta el código de la prueba.' );
		}
		if ( get_transient( 'kiju_correo_prueba' ) ) {
			throw new Kiju2_Error( 'kiju_ocupada', 'Se ha mandado una prueba hace menos de diez minutos.' );
		}
		set_transient( 'kiju_correo_prueba', 1, 10 * MINUTE_IN_SECONDS );
		self::$probando = true;
		self::$clase    = null;
		add_action( 'phpmailer_init', array( __CLASS__, 'con_prisa' ), PHP_INT_MAX );
		try {
			$sale = (bool) wp_mail( self::BUZON, 'Kijutech: prueba de correo ' . $c['codigo'], 'Prueba automática para saber si los avisos de esta web salen. No hace falta contestar.', array( 'Auto-Submitted: auto-generated' ) );
		} catch ( \Throwable $e ) {
			$sale        = false;
			self::$clase = self::clase( $e->getMessage() );
		} finally {
			self::$probando = false;
			remove_action( 'phpmailer_init', array( __CLASS__, 'con_prisa' ), PHP_INT_MAX );
		}
		Kiju2_Operar::apuntar( 'correo', null, $sale ? 'ok' : 'error', array( 'clase' => self::$clase ) );
		return array( 'sale' => $sale, 'clase' => $sale ? null : ( self::$clase ? self::$clase : 'otro' ) );
	}
}
