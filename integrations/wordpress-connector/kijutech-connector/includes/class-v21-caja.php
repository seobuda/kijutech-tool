<?php
/**
 * Carpeta privada del conector y sus archivos «caja». La carpeta tiene un nombre al azar y cada archivo es un .php que sale
 * con un 404 antes de llegar a los datos: así no se lee desde fuera tampoco en nginx, donde .htaccess no cuenta. Los datos
 * van detrás de __halt_compiler(): PHP ni siquiera los analiza.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Caja {
	const CABECERA = "<?php http_response_code( 404 ); exit; __halt_compiler();";
	/** Días que se guarda una caja cuyo cambio ya no está en el registro. */
	const HUERFANA = 30;

	private static function base() {
		if ( wp_is_writable( WP_CONTENT_DIR ) ) {
			return WP_CONTENT_DIR;
		}
		$u = wp_upload_dir( null, false );
		return empty( $u['error'] ) && wp_is_writable( $u['basedir'] ) ? $u['basedir'] : null;
	}

	/** Carpeta ya creada, o null. */
	private static function existente() {
		$n = (string) get_option( 'kiju_connector_carpeta', '' );
		if ( ! preg_match( '~^kijutech-[0-9a-f]{32}$~', $n ) ) {
			return null;
		}
		$u = wp_upload_dir( null, false );
		foreach ( array( WP_CONTENT_DIR, $u['basedir'] ) as $b ) {
			if ( is_dir( "{$b}/{$n}" ) ) {
				return "{$b}/{$n}/";
			}
		}
		return null;
	}

	public static function posible() {
		$c = self::existente();
		return $c ? wp_is_writable( $c ) : null !== self::base();
	}

	public static function carpeta() {
		$c = self::existente();
		if ( ! $c ) {
			$b = self::base();
			$n = 'kijutech-' . bin2hex( random_bytes( 16 ) );
			if ( ! $b || ! mkdir( "{$b}/{$n}", 0755 ) ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'No se puede crear la carpeta de copias en esta web.' );
			}
			$c = "{$b}/{$n}/";
			update_option( 'kiju_connector_carpeta', $n, false );
		}
		foreach ( array(
			'index.php' => "<?php\nhttp_response_code( 404 );\n",
			'.htaccess' => "Options -Indexes\n<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n",
		) as $f => $t ) {
			if ( ! is_file( $c . $f ) && false === file_put_contents( $c . $f, $t ) ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'No se puede proteger la carpeta de copias.' );
			}
		}
		return $c;
	}

	/** Ruta de una caja por su nombre (nunca con carpetas dentro). */
	public static function ruta( $nombre ) {
		$c = self::existente();
		return $c && is_string( $nombre ) && preg_match( '~^[a-z0-9-]{8,120}\.php$~', $nombre ) ? $c . $nombre : null;
	}

	/** Nombres de las cajas que empiezan así, de la más nueva a la más vieja (el nombre lleva la fecha). */
	public static function lista( $prefijo ) {
		$c = self::existente();
		$l = array_map( 'basename', $c ? (array) glob( "{$c}{$prefijo}-*.php" ) : array() );
		rsort( $l );
		return $l;
	}

	public static function existe( $nombre ) {
		$r = self::ruta( $nombre );
		return $r && is_file( $r );
	}

	/** Abre una caja nueva para escribir. Devuelve array( nombre, recurso ). */
	public static function nueva( $prefijo ) {
		$n = $prefijo . '-' . bin2hex( random_bytes( 12 ) ) . '.php';
		$f = fopen( self::carpeta() . $n, 'xb' );
		if ( ! $f ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'No se puede escribir en la carpeta de copias.' );
		}
		chmod( self::ruta( $n ), 0600 );
		self::anadir( $f, self::CABECERA );
		return array( $n, $f );
	}

	public static function anadir( $f, $datos ) {
		if ( strlen( $datos ) !== fwrite( $f, $datos ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'No queda sitio en el disco de la web para guardar la copia.' );
		}
	}

	public static function borrar( $nombre ) {
		$r = self::ruta( $nombre );
		return ! $r || ! is_file( $r ) || unlink( $r );
	}

	// --- Archivos dentro de una caja -----------------------------------------------------------------------------------------

	/** Guarda archivos: array( nombre dentro => ruta real ); una ruta null es una carpeta. Relee la caja antes de darla por buena. */
	public static function guardar( $prefijo, $archivos ) {
		list( $n, $f ) = self::nueva( $prefijo );
		try {
			foreach ( $archivos as $dentro => $ruta ) {
				$d = null === $ruta ? '' : file_get_contents( $ruta );
				if ( false === $d ) {
					throw new Kiju2_Error( 'kiju_no_editable', 'Hay un archivo que no se puede leer: no se ha cambiado nada.' );
				}
				$z   = function_exists( 'gzencode' ) ? gzencode( $d, 6 ) : false;
				$cab = wp_json_encode( array( 'n' => base64_encode( $dentro ), 'd' => null === $ruta, 'm' => null === $ruta ? 0 : fileperms( $ruta ) & 0777, 's' => hash( 'sha256', $d ), 'z' => false !== $z, 't' => strlen( false !== $z ? $z : $d ) ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
				self::anadir( $f, pack( 'N', strlen( $cab ) ) . $cab );
				self::anadir( $f, false !== $z ? $z : $d );
				Kiju2_Almacen::latir();
			}
			if ( ! fclose( $f ) ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'No queda sitio en el disco de la web para guardar la copia.' );
			}
			$n_ok = 0;
			self::leer(
				$n,
				function () use ( &$n_ok ) {
					$n_ok++;
				}
			);
			if ( count( $archivos ) !== $n_ok ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'La copia no se ha guardado entera: no se ha cambiado nada.' );
			}
		} catch ( \Throwable $e ) {
			if ( is_resource( $f ) ) {
				fclose( $f );
			}
			self::borrar( $n );
			throw $e;
		}
		return $n;
	}

	/** Recorre una caja: $fn( nombre dentro, contenido o null si es carpeta, permisos ). Cada archivo se comprueba con su sha256. */
	public static function leer( $nombre, $fn ) {
		$r = self::ruta( $nombre );
		$f = $r && is_file( $r ) ? fopen( $r, 'rb' ) : false;
		if ( ! $f ) {
			throw new Kiju2_Error( 'kiju_a_medias', 'Falta la copia de los archivos originales.' );
		}
		$mal = new Kiju2_Error( 'kiju_a_medias', 'La copia de los archivos originales está dañada.' );
		try {
			if ( self::CABECERA !== fread( $f, strlen( self::CABECERA ) ) ) {
				throw $mal;
			}
			while ( true ) {
				$l = (string) fread( $f, 4 );
				if ( '' === $l ) {
					return;
				}
				$l = 4 === strlen( $l ) ? unpack( 'N', $l )[1] : 0;
				$c = $l > 0 && $l < 65536 ? json_decode( (string) stream_get_contents( $f, $l ), true ) : null;
				if ( ! is_array( $c ) ) {
					throw $mal;
				}
				$d = $c['t'] > 0 ? stream_get_contents( $f, $c['t'] ) : '';
				$d = $c['z'] && is_string( $d ) && strlen( $d ) === $c['t'] ? gzdecode( $d ) : $d;
				if ( ! is_string( $d ) || hash( 'sha256', $d ) !== $c['s'] ) {
					throw $mal;
				}
				$fn( base64_decode( $c['n'] ), $c['d'] ? null : $d, $c['m'] ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
			}
		} finally {
			fclose( $f );
		}
	}

	/** Cambia un archivo de golpe: se escribe al lado y se le pone el nombre. Conserva los permisos. */
	public static function poner_archivo( $ruta, $datos ) {
		$tmp  = dirname( $ruta ) . '/.kiju-' . bin2hex( random_bytes( 8 ) ) . '.tmp';
		$modo = is_file( $ruta ) ? fileperms( $ruta ) & 0777 : 0644;
		$bien = strlen( $datos ) === @file_put_contents( $tmp, $datos ) && chmod( $tmp, $modo ) && rename( $tmp, $ruta ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		if ( ! $bien ) {
			if ( is_file( $tmp ) ) {
				unlink( $tmp );
			}
			throw new Kiju2_Error( 'kiju_no_editable', 'No se puede escribir ese archivo en el servidor.' );
		}
		clearstatcache( true, $ruta );
	}

	/** Cajas de cambios ya deshechos o borrados del registro (tarea horaria). Las copias de la base de datos tienen su propio límite. */
	public static function purgar() {
		$c = self::existente();
		foreach ( $c ? (array) glob( $c . 'antes-*.php' ) : array() as $r ) {
			if ( ! preg_match( '~/antes-(\d+)-[0-9a-f]+\.php$~', str_replace( '\\', '/', $r ), $m ) ) {
				continue;
			}
			$f = Kiju2_Almacen::cambio( intval( $m[1] ) );
			if ( filemtime( $r ) < time() - ( $f && 'deshecho' === $f->estado ? 1 : self::HUERFANA ) * DAY_IN_SECONDS && ( ! $f || 'deshecho' === $f->estado ) ) {
				unlink( $r );
			}
		}
	}
}
