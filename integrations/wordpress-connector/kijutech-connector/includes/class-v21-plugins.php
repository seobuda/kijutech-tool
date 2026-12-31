<?php
/**
 * «plugin.actualizar»: un plugin cada vez, con el actualizador de WordPress y desde el canal que ese plugin ya tenga puesto.
 * Antes se guarda su carpeta y se comprueba que la web responde; después se vuelve a mirar y, si algo falla, se repone.
 * Deshacer devuelve los archivos. Lo que el plugin haya cambiado en la base de datos al actualizarse no lo sabe nadie más que él.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Plugins {
	const TIPO   = 'plugin';
	const MAX_MB = 400;

	private static function cargar() {
		require_once ABSPATH . 'wp-admin/includes/file.php';
		require_once ABSPATH . 'wp-admin/includes/misc.php';
		require_once ABSPATH . 'wp-admin/includes/plugin.php';
		require_once ABSPATH . 'wp-admin/includes/update.php';
	}

	public static function posible() {
		if ( is_multisite() || ( defined( 'DISALLOW_FILE_MODS' ) && DISALLOW_FILE_MODS ) || ! wp_is_file_mod_allowed( 'capability_update_core' ) || ! Kiju2_Caja::posible() || ! wp_is_writable( WP_PLUGIN_DIR ) ) {
			return false;
		}
		self::cargar();
		return 'direct' === get_filesystem_method( array(), WP_PLUGIN_DIR );
	}

	private static function dir( $archivo ) {
		return WP_PLUGIN_DIR . '/' . dirname( $archivo );
	}

	private static function version( $archivo ) {
		$r = WP_PLUGIN_DIR . '/' . $archivo;
		clearstatcache();
		return is_file( $r ) ? (string) get_plugin_data( $r, false, false )['Version'] : '';
	}

	/** Archivos y carpetas del plugin: array( ruta relativa => ruta real, o null si es carpeta ). */
	private static function arbol( $dir ) {
		$out = array();
		$it  = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $dir, FilesystemIterator::SKIP_DOTS ), RecursiveIteratorIterator::SELF_FIRST );
		foreach ( $it as $f ) {
			if ( $f->isLink() ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'La carpeta de ese plugin tiene enlaces a otros sitios del servidor.' );
			}
			$out[ str_replace( '\\', '/', substr( $f->getPathname(), strlen( $dir ) + 1 ) ) ] = $f->isDir() ? null : $f->getPathname();
		}
		ksort( $out );
		return $out;
	}

	/** Un solo resumen de todos los archivos y su contenido. */
	private static function huella( $dir ) {
		$h = hash_init( 'sha256' );
		foreach ( is_dir( $dir ) ? self::arbol( $dir ) : array() as $r => $f ) {
			hash_update( $h, $r . "\0" . ( null === $f ? '-' : hash_file( 'sha256', $f ) ) . "\n" );
		}
		return hash_final( $h );
	}

	private static function oferta( $archivo ) {
		$t = get_site_transient( 'update_plugins' );
		return isset( $t->response[ $archivo ] ) ? (object) $t->response[ $archivo ] : null;
	}

	public static function planificar( $objeto, $op, $simular ) {
		self::cargar();
		$a = isset( $op['archivo'] ) && is_string( $op['archivo'] ) ? $op['archivo'] : '';
		if ( null !== $objeto || 0 !== validate_file( $a ) || ! isset( $op['version_actual'] ) || ! is_string( $op['version_actual'] ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Hacen falta el archivo del plugin y su versión actual, sin objeto.' );
		}
		if ( dirname( plugin_basename( KIJU_CONNECTOR_DIR . 'kijutech-connector.php' ) ) === dirname( $a ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'El propio conector no se actualiza así.' );
		}
		wp_cache_delete( 'plugins', 'plugins' );
		$todos = get_plugins();
		if ( ! isset( $todos[ $a ] ) ) {
			throw new Kiju2_Error( 'kiju_no_objeto', 'Ese plugin no está instalado.' );
		}
		$v = self::version( $a );
		if ( $v !== $op['version_actual'] ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'La versión instalada ya no es la que se leyó.' );
		}
		$dir = self::dir( $a );
		if ( '.' === dirname( $a ) || is_link( $dir ) || is_dir( "{$dir}/.git" ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Ese plugin no está en una carpeta normal: se actualiza a mano.' );
		}
		if ( ! $simular ) {
			wp_clean_plugins_cache( true );
			wp_update_plugins();
		}
		$o = self::oferta( $a );
		if ( ! $o || empty( $o->package ) || empty( $o->new_version ) || version_compare( $o->new_version, $v, '<=' ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', $o && empty( $o->package ) ? 'Hay versión nueva, pero su canal no deja descargarla (suele ser la licencia).' : 'Ese plugin no tiene ninguna versión nueva.' );
		}
		if ( ( ! empty( $o->requires_php ) && ! is_php_version_compatible( $o->requires_php ) ) || ( ! empty( $o->requires ) && ! is_wp_version_compatible( $o->requires ) ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'La versión nueva pide un PHP o un WordPress más moderno que el de esta web.' );
		}
		$bytes = 0;
		foreach ( self::arbol( $dir ) as $f ) {
			$bytes += null === $f ? 0 : filesize( $f );
		}
		$libre = function_exists( 'disk_free_space' ) ? @disk_free_space( WP_PLUGIN_DIR ) : false; // phpcs:ignore WordPress.PHP.NoSilencedErrors
		if ( $bytes > self::MAX_MB * MB_IN_BYTES || ( false !== $libre && $libre < 3 * $bytes + 50 * MB_IN_BYTES ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'No hay sitio en el disco para actualizar ese plugin con copia.' );
		}
		return array(
			'tipo'    => self::TIPO,
			'id'      => 0,
			'ref'     => $a,
			'antes'   => array( 'version' => $v ),
			'despues' => array( 'version' => (string) $o->new_version ),
			'datos'   => array( 'archivo' => $a, 'caja' => null, 'antes' => null, 'despues' => null, 'versiones' => array( $v, (string) $o->new_version ), 'activos' => null ),
		);
	}

	// --- ¿Responde la web? -------------------------------------------------------------------------------------------------------

	/**
	 * Abre desde el propio servidor la portada, la entrada, el panel y la API. WordPress sabe decir si una página terminó sin
	 * error fatal (lo usa al editar un plugin desde el panel): se le pide con una clave de un solo uso.
	 */
	private static function mirar_web() {
		$k = md5( bin2hex( random_bytes( 16 ) ) );
		$n = strval( random_int( 1, PHP_INT_MAX ) );
		set_transient( "scrape_key_{$k}", $n, 300 );
		$out = array();
		foreach ( array( 'portada' => home_url( '/' ), 'entrada' => wp_login_url(), 'panel' => admin_url( 'admin-ajax.php?action=heartbeat' ), 'api' => home_url( '/?rest_route=/' ) ) as $que => $url ) {
			$r = wp_remote_get(
				add_query_arg( array( 'wp_scrape_key' => $k, 'wp_scrape_nonce' => $n ), $url ),
				array( 'timeout' => 30, 'redirection' => 3, 'sslverify' => apply_filters( 'https_local_ssl_verify', false ), 'headers' => array( 'Cache-Control' => 'no-cache' ) ) // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals
			);
			Kiju2_Almacen::latir();
			$t = is_wp_error( $r ) ? '' : wp_remote_retrieve_body( $r );
			$m = preg_match( "~###### wp_scraping_result_start:{$k} ######(.*?)###### wp_scraping_result_end:{$k} ######~s", $t, $x ) ? trim( $x[1] ) : null;
			$t = preg_replace( "~###### wp_scraping_result_start:{$k} ######.*~s", '', $t );
			$out[ $que ] = array(
				'codigo' => is_wp_error( $r ) ? 0 : intval( wp_remote_retrieve_response_code( $r ) ),
				'fin'    => null === $m ? null : 'true' === $m,
				'largo'  => strlen( trim( $t ) ),
				'cierra' => false !== stripos( $t, '</html>' ),
			);
		}
		delete_transient( "scrape_key_{$k}" );
		return $out;
	}

	/** Qué se ha roto respecto a cómo respondía antes, o null. */
	private static function roto( $antes, $ahora ) {
		foreach ( $ahora as $que => $a ) {
			$b = $antes[ $que ];
			if ( 0 === $a['codigo'] || $a['codigo'] >= 500 || false === $a['fin'] || ( $a['codigo'] >= 400 && $b['codigo'] < 400 ) || ( null !== $b['fin'] && null === $a['fin'] ) || ( $b['cierra'] && ! $a['cierra'] ) || ( $b['largo'] > 0 && $a['largo'] < $b['largo'] / 20 ) ) {
				return $que;
			}
		}
		return null;
	}

	private static function sana( $m ) {
		foreach ( $m as $a ) {
			if ( 0 === $a['codigo'] || $a['codigo'] >= 500 || false === $a['fin'] ) {
				return false;
			}
		}
		return 200 === $m['portada']['codigo'] && $m['portada']['largo'] > 0;
	}

	private static function comprobable() {
		$m = self::mirar_web();
		if ( ! self::sana( $m ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'La web no puede abrirse a sí misma o ya da errores: no se puede comprobar el resultado, así que no se toca.' );
		}
		return $m;
	}

	// --- Actualizar --------------------------------------------------------------------------------------------------------------

	private static function activos() {
		wp_cache_delete( 'alloptions', 'options' );
		wp_cache_delete( 'active_plugins', 'options' );
		return array_values( (array) get_option( 'active_plugins', array() ) );
	}

	public static function aplicar( $p, $cambio, $guardar ) {
		require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';
		$d   = $p['datos'];
		$a   = $d['archivo'];
		$dir = self::dir( $a );
		if ( ! WP_Upgrader::create_lock( 'auto_updater', 600 ) ) {
			throw new Kiju2_Error( 'kiju_ocupada', 'WordPress está haciendo otra actualización ahora mismo.' );
		}
		$acabado = false;
		try {
			$base         = self::comprobable();
			$d['antes']   = self::huella( $dir );
			$d['activos'] = self::activos();
			$d['caja']    = Kiju2_Caja::guardar( "antes-{$cambio}", self::arbol( $dir ) );
			$guardar( $d );
			// Si PHP se queda sin tiempo o sin memoria a mitad, se repone al salir.
			register_shutdown_function(
				function () use ( &$acabado, &$d, $guardar ) {
					if ( ! $acabado ) {
						self::recuperar( $d, '', $guardar );
						WP_Upgrader::release_lock( 'auto_updater' );
						Kiju2_Almacen::rendirse();
					}
				}
			);
			try {
				$dicho = self::subir_version( $d, $guardar );
				$v     = self::version( $a );
				if ( $v !== $d['versiones'][1] ) {
					throw new Kiju2_Error( 'kiju_guardado_distinto', 'WordPress no ha podido instalar la versión nueva' . ( $dicho ? " ({$dicho})" : '' ) . ': se ha dejado la anterior.' );
				}
				$roto = self::roto( $base, self::mirar_web() );
				if ( $roto ) {
					throw new Kiju2_Error( 'kiju_guardado_distinto', "Con la versión nueva falla la web ({$roto}): se ha vuelto a la anterior." );
				}
				if ( self::activos() !== $d['activos'] ) {
					throw new Kiju2_Error( 'kiju_guardado_distinto', 'Al actualizar se ha apagado algún plugin: se ha vuelto a la versión anterior.' );
				}
				$d['despues'] = self::huella( $dir );
			} catch ( \Throwable $e ) {
				$acabado = true;
				self::recuperar( $d, '', $guardar );
				$despues = self::roto( $base, self::mirar_web() );
				if ( $despues ) {
					throw new Kiju2_Error( 'kiju_a_medias', "Se ha repuesto la versión anterior, pero la web sigue fallando ({$despues}): hay que mirarla ya." );
				}
				throw $e;
			}
			$acabado = true;
		} finally {
			WP_Upgrader::release_lock( 'auto_updater' );
		}
		// Dos copias por plugin: con más, un plugin grande llenaría el disco.
		global $wpdb;
		foreach ( $wpdb->get_col( $wpdb->prepare( 'SELECT id FROM ' . Kiju2_Almacen::t( 'cambios' ) . " WHERE op = 'plugin.actualizar' AND ref = %s AND estado = 'vigente' ORDER BY id DESC LIMIT 100 OFFSET 1", $a ) ) as $id ) {
			Kiju2_Caja::borrar( Kiju2_Almacen::cambio( intval( $id ) )->datos['suelta']['caja'] );
		}
		return array( 'datos' => $d );
	}

	/** Cambia en cuanto alguien vuelve a poner el archivo principal, aunque sea el mismo. */
	private static function sello( $archivo ) {
		clearstatcache();
		return is_file( WP_PLUGIN_DIR . '/' . $archivo ) ? filectime( WP_PLUGIN_DIR . '/' . $archivo ) : 0;
	}

	/**
	 * Devuelve el motivo si WordPress dice que no ha podido. Apunta por dónde va («nueva»: lo que se va a copiar; «puesta»: ya
	 * copiado), para saber después de un corte si lo que hay lo dejó esto o lo ha puesto una persona.
	 */
	private static function subir_version( &$d, $guardar ) {
		$a     = $d['archivo'];
		$yo    = get_current_user_id();
		$antes = function ( $origen ) use ( &$d, $guardar ) {
			if ( is_string( $origen ) ) {
				$d['nueva'] = self::huella( untrailingslashit( $origen ) );
				$guardar( $d );
			}
			return $origen;
		};
		$luego = function ( $x ) use ( &$d, $guardar ) {
			$d['puesta'] = self::sello( $d['archivo'] );
			$guardar( $d );
			return $x;
		};
		$dar   = function ( $todas, $pide, $args, $user ) use ( $yo ) {
			return intval( $user->ID ) === $yo ? array_merge( $todas, array( 'update_plugins' => true ) ) : $todas;
		};
		$corto = function ( $args ) {
			$args['timeout'] = min( 90, isset( $args['timeout'] ) ? $args['timeout'] : 90 );
			return $args;
		};
		$late  = function ( $x ) {
			Kiju2_Almacen::latir();
			return $x;
		};
		add_filter( 'user_has_cap', $dar, 1000, 4 );
		add_filter( 'http_request_args', $corto, 1000 );
		add_filter( 'upgrader_source_selection', $late, 1000 );
		add_filter( 'upgrader_post_install', $late, 1000 );
		add_filter( 'upgrader_pre_install', $late, 1000 );
		add_filter( 'pre_unzip_file', $late, 1000 );
		add_filter( 'upgrader_source_selection', $antes, PHP_INT_MAX );
		add_filter( 'upgrader_post_install', $luego, PHP_INT_MIN );
		// Las traducciones son otra actualización, y nadie la ha pedido.
		$idiomas = remove_action( 'upgrader_process_complete', array( 'Language_Pack_Upgrader', 'async_upgrade' ), 20 );
		$piel    = new Automatic_Upgrader_Skin();
		ob_start();
		try {
			$r = ( new Plugin_Upgrader( $piel ) )->bulk_upgrade( array( $a ) );
		} finally {
			ob_end_clean();
			remove_filter( 'user_has_cap', $dar, 1000 );
			remove_filter( 'http_request_args', $corto, 1000 );
			remove_filter( 'upgrader_source_selection', $late, 1000 );
			remove_filter( 'upgrader_post_install', $late, 1000 );
			remove_filter( 'upgrader_pre_install', $late, 1000 );
			remove_filter( 'pre_unzip_file', $late, 1000 );
			remove_filter( 'upgrader_source_selection', $antes, PHP_INT_MAX );
			remove_filter( 'upgrader_post_install', $luego, PHP_INT_MIN );
			if ( $idiomas ) {
				add_action( 'upgrader_process_complete', array( 'Language_Pack_Upgrader', 'async_upgrade' ), 20 );
			}
		}
		$e = is_array( $r ) && isset( $r[ $a ] ) ? $r[ $a ] : null;
		return is_wp_error( $e ) ? substr( wp_strip_all_tags( $e->get_error_message() ), 0, 150 ) : '';
	}

	// --- Volver atrás --------------------------------------------------------------------------------------------------------------

	private static function vaciar( $dir ) {
		if ( ! is_dir( $dir ) ) {
			return;
		}
		$it = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $dir, FilesystemIterator::SKIP_DOTS ), RecursiveIteratorIterator::CHILD_FIRST );
		foreach ( $it as $f ) {
			$f->isDir() && ! $f->isLink() ? rmdir( $f->getPathname() ) : unlink( $f->getPathname() );
		}
		rmdir( $dir );
	}

	/** Sin poder renombrar (otro disco, o la carpeta de plugins protegida): se copia encima, archivo a archivo. */
	private static function copiar_encima( $de, $a ) {
		$quiero = self::arbol( $de );
		wp_mkdir_p( $a );
		$sobra = array_diff_key( self::arbol( $a ), $quiero );
		krsort( $sobra ); // Lo de dentro antes que su carpeta.
		foreach ( $quiero as $r => $f ) {
			if ( null === $f ) {
				$bien = wp_mkdir_p( "{$a}/{$r}" );
			} else {
				$bien = true;
				Kiju2_Caja::poner_archivo( "{$a}/{$r}", file_get_contents( $f ) );
				chmod( "{$a}/{$r}", fileperms( $f ) & 0777 );
			}
			if ( ! $bien ) {
				throw new Kiju2_Error( 'kiju_a_medias', 'No se ha podido copiar la versión anterior del plugin.' );
			}
			Kiju2_Almacen::latir();
		}
		foreach ( $sobra as $r => $f ) {
			null === $f ? rmdir( "{$a}/{$r}" ) : unlink( "{$a}/{$r}" );
		}
	}

	/** Prepara la carpeta guardada al lado y la cambia por la que hay con dos renombrados. */
	private static function reponer_carpeta( $d ) {
		$dir  = self::dir( $d['archivo'] );
		$lado = WP_CONTENT_DIR . '/upgrade';
		wp_mkdir_p( $lado );
		$nueva = $lado . '/kiju-' . bin2hex( random_bytes( 8 ) );
		$vieja = $nueva . '-fuera';
		$bien  = wp_mkdir_p( $nueva );
		Kiju2_Caja::leer(
			$d['caja'],
			function ( $f, $bytes, $modo ) use ( $nueva, &$bien ) {
				$r = "{$nueva}/{$f}";
				if ( null === $bytes ) {
					$bien = wp_mkdir_p( $r ) && $bien;
				} else {
					$bien = wp_mkdir_p( dirname( $r ) ) && strlen( $bytes ) === file_put_contents( $r, $bytes ) && chmod( $r, $modo ) && $bien;
				}
				Kiju2_Almacen::latir();
			}
		);
		if ( ! $bien || self::huella( $nueva ) !== $d['antes'] ) {
			self::vaciar( $nueva );
			throw new Kiju2_Error( 'kiju_a_medias', 'No se ha podido preparar la versión anterior del plugin (¿disco lleno?).' );
		}
		// phpcs:disable WordPress.PHP.NoSilencedErrors -- Si no se puede renombrar, hay otro camino.
		$fuera = ! is_dir( $dir ) || @rename( $dir, $vieja );
		if ( ! $fuera || ! @rename( $nueva, $dir ) ) {
			if ( ! is_dir( $dir ) && is_dir( $vieja ) ) {
				@rename( $vieja, $dir );
			}
			// phpcs:enable
			try {
				self::copiar_encima( $nueva, $dir );
			} finally {
				self::vaciar( $nueva );
			}
		}
		self::vaciar( $vieja );
		clearstatcache();
		foreach ( self::arbol( $dir ) as $r => $f ) {
			if ( $f && '.php' === substr( $r, -4 ) ) {
				wp_opcache_invalidate( $f, true );
			}
		}
		wp_clean_plugins_cache( false );
		if ( self::huella( $dir ) !== $d['antes'] ) {
			throw new Kiju2_Error( 'kiju_a_medias', 'La versión anterior del plugin no ha quedado igual que estaba: hay que mirarla.' );
		}
	}

	/** ¿Lo instalado es la versión de antes, la que se estaba poniendo o una carpeta a medio poner? */
	private static function nuestra( $d ) {
		return in_array( self::version( $d['archivo'] ), array_merge( $d['versiones'], array( '' ) ), true );
	}

	/**
	 * Tras un corte: ¿lo que hay ahora lo ha dejado una persona? Otra versión, el plugin borrado, o la ofrecida puesta a mano.
	 * Si se cortó a mitad de copiar, una carpeta entera ya no es la nuestra; si se cortó después, el archivo principal es otro.
	 */
	private static function de_persona( $d ) {
		$v = self::version( $d['archivo'] );
		if ( ! empty( $d['borrado'] ) || ! self::nuestra( $d ) ) {
			return true;
		}
		if ( ! empty( $d['puesta'] ) ) {
			return $v === $d['versiones'][1] ? self::sello( $d['archivo'] ) !== $d['puesta'] : empty( $d['reponiendo'] );
		}
		return $v === $d['versiones'][1] && isset( $d['nueva'] ) && self::huella( self::dir( $d['archivo'] ) ) === $d['nueva'];
	}

	/** Alguien ha borrado un plugin desde WordPress: si tenía una actualización cortada, ya no hay nada que reponer. */
	public static function borrado( $archivo, $hecho ) {
		global $wpdb;
		$t = Kiju2_Almacen::t( 'cambios' );
		foreach ( $hecho ? $wpdb->get_col( $wpdb->prepare( "SELECT id FROM {$t} WHERE op = 'plugin.actualizar' AND ref = %s AND estado = 'preparado'", $archivo ) ) : array() as $id ) {
			$d                      = Kiju2_Almacen::cambio( intval( $id ) )->datos;
			$d['suelta']['borrado'] = true;
			Kiju2_Almacen::actualizar( intval( $id ), array( 'datos' => $d ) );
		}
	}

	/**
	 * Con $clave vacía, en la misma petición que ha fallado: se deja todo como estaba. Con clave es otra petición, más tarde: si
	 * alguien ha tocado entretanto el plugin, manda lo suyo, y de los activos solo se repone este plugin.
	 * La caja se borra al reponer: si no está, ya se repuso. Si manda lo de una persona se queda, por si hace falta, y la retira la purga.
	 */
	public static function recuperar( $d, $clave, $guardar ) {
		self::cargar();
		if ( ! $d['caja'] || ! Kiju2_Caja::existe( $d['caja'] ) ) {
			return;
		}
		$tarde = '' !== $clave;
		if ( $tarde ) {
			require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';
			if ( ! WP_Upgrader::create_lock( 'auto_updater', 600 ) ) {
				throw new Kiju2_Error( 'kiju_ocupada', 'WordPress está haciendo una actualización, quizá esta misma: inténtalo en unos minutos.' );
			}
		}
		try {
			if ( ! $tarde || ! self::de_persona( $d ) ) {
				if ( is_file( ABSPATH . '.maintenance' ) ) {
					unlink( ABSPATH . '.maintenance' );
				}
				if ( self::huella( self::dir( $d['archivo'] ) ) !== $d['antes'] ) {
					$guardar( array( 'reponiendo' => true ) + $d );
					self::reponer_carpeta( $d );
				}
				$hay    = self::activos();
				$quiero = $tarde ? array_merge( $hay, array_diff( array_intersect( $d['activos'], array( $d['archivo'] ) ), $hay ) ) : $d['activos'];
				if ( $hay !== $quiero ) {
					update_option( 'active_plugins', $quiero );
				}
				Kiju2_Caja::borrar( $d['caja'] );
			}
		} finally {
			if ( $tarde ) {
				WP_Upgrader::release_lock( 'auto_updater' );
			}
		}
	}

	public static function estado( $d ) {
		self::cargar();
		if ( ! $d['despues'] ) {
			return 'divergido';
		}
		$h = self::huella( self::dir( $d['archivo'] ) );
		if ( $h === $d['despues'] || $h === $d['antes'] ) {
			return $h === $d['despues'] ? 'vigente' : 'antes';
		}
		return ! empty( $d['deshaciendo'] ) && self::nuestra( $d ) ? 'a_medias' : 'divergido';
	}

	public static function revertir( $d, $guardar ) {
		require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';
		if ( ! self::posible() ) {
			throw new Kiju2_Error( 'kiju_sin_capacidad', 'Esta web ya no deja cambiar archivos.' );
		}
		if ( ! Kiju2_Caja::existe( $d['caja'] ) ) {
			return 'copia_retirada';
		}
		if ( ! WP_Upgrader::create_lock( 'auto_updater', 600 ) ) {
			throw new Kiju2_Error( 'kiju_ocupada', 'WordPress está haciendo otra actualización ahora mismo.' );
		}
		try {
			$dir    = self::dir( $d['archivo'] );
			$base   = self::mirar_web();
			$actual = array( 'archivo' => $d['archivo'], 'antes' => self::huella( $dir ), 'caja' => Kiju2_Caja::guardar( 'antes-0', is_dir( $dir ) ? self::arbol( $dir ) : array() ) );
			$roto   = null;
			try {
				// Si se corta desde aquí, la marca dice que esa carpeta a medias es nuestra y se puede terminar.
				$guardar( array( 'deshaciendo' => true ) + $d );
				self::reponer_carpeta( $d );
				$ahora = self::mirar_web();
				$roto  = self::sana( $base ) ? self::roto( $base, $ahora ) : null;
				if ( $roto ) {
					throw new Kiju2_Error( 'kiju_guardado_distinto', "Con la versión anterior falla la web ({$roto}): se ha dejado la que había." );
				}
			} catch ( \Throwable $e ) {
				try {
					if ( self::huella( $dir ) !== $actual['antes'] ) {
						self::reponer_carpeta( $actual );
					}
				} catch ( \Throwable $e2 ) {
					throw new Kiju2_Error( 'kiju_a_medias', 'La vuelta atrás del plugin se ha quedado a medias: hay que repetirla.' );
				}
				$guardar( $d );
				throw $roto ? $e : new Kiju2_Error( 'kiju_guardado_distinto', 'No se ha podido poner la versión anterior del plugin: se ha dejado la que había.' );
			} finally {
				Kiju2_Caja::borrar( $actual['caja'] );
			}
		} finally {
			WP_Upgrader::release_lock( 'auto_updater' );
		}
		Kiju2_Caja::borrar( $d['caja'] );
		if ( ! self::sana( $base ) && ! self::sana( $ahora ) ) {
			// Ya fallaba antes de volver atrás: no hay otra versión mejor que dejar.
			throw new Kiju2_Error( 'kiju_a_medias', 'Se ha repuesto la versión anterior del plugin, pero la web sigue fallando o no se puede abrir a sí misma: hay que mirarla.' );
		}
		return null;
	}
}
