<?php
/**
 * «copia.crear»: copia comprimida (SQL en gzip) de las tablas de contenido y ajustes. Va por trozos: nunca tiene en memoria
 * más que un puñado de filas.
 *
 * Lista cerrada de tablas: usuarios, sesiones, comentarios, pedidos y respuestas de formularios no salen nunca, tampoco los
 * que viven dentro de posts: solo salen los tipos públicos y los de estructura. De los ajustes se quitan la conexión del propio
 * conector, las sesiones, las claves de WordPress y los que por su nombre guardan contraseñas o claves de otros servicios. Una
 * clave metida entre las opciones de un tema no se puede distinguir: por eso la caja tampoco se lee desde fuera.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Copias {
	const TIPO    = 'copia';
	const GUARDAR = 5;
	/** Tope del archivo comprimido y de los datos sin comprimir, en MB. */
	const TOPE_MB    = 200;
	const TOPE_BRUTO = 2048;
	const SEGUNDOS   = 240;
	const TROZO      = 2097152;
	const TABLAS     = array(
		'posts', 'postmeta', 'terms', 'term_taxonomy', 'term_relationships', 'termmeta', 'options', 'links',
		'kiju_redirecciones', 'redirection_items', 'redirection_groups', 'rank_math_redirections', 'aioseo_posts', 'aioseo_terms', 'aioseo_redirects', 'seopress_significant_keywords',
		'icl_translations', 'icl_strings', 'icl_string_translations', 'icl_languages', 'woocommerce_attribute_taxonomies', 'woocommerce_termmeta', 'fluentform_forms', 'gf_form', 'gf_form_meta', 'nf3_forms', 'nf3_form_meta', 'nf3_fields', 'nf3_field_meta',
	);
	/** Tipos sin página propia que son parte de cómo está hecha la web. Cualquier otro tipo no público se queda fuera. */
	const ESTRUCTURA = array(
		'nav_menu_item', 'custom_css', 'wp_block', 'wp_template', 'wp_template_part', 'wp_global_styles', 'wp_navigation', 'wp_font_family', 'wp_font_face', 'product_variation',
		'elementor_library', 'elementor_font', 'elementor_icons', 'elementor_snippet', 'elementor_component', 'et_pb_layout', 'et_template', 'et_theme_builder', 'et_header_layout', 'et_body_layout', 'et_footer_layout', 'et_theme_options', 'et_code_snippet',
		'fl-builder-template', 'fl-theme-layout', 'bricks_template', 'ct_template', 'oxy_user_library', 'gp_elements', 'astra-advanced-hook', 'oceanwp_library', 'kadence_element', 'jet-theme-core', 'jet-engine',
		'acf-field-group', 'acf-field', 'acf-post-type', 'acf-taxonomy', 'acf-ui-options-page', 'wpcf7_contact_form', 'wpforms', 'forminator_forms', 'mc4wp-form', 'tablepress_table', 'popup', 'popup_theme', 'rank_math_schema', 'polylang_mo',
	);
	/** Aunque alguien los haya hecho públicos: son datos de personas. */
	const POSTS_FUERA    = '~^(revision|shop_order.*|shop_subscription|wc_order.*|flamingo_.*|feedback|nf_sub|wpforms_entries|elementor_lead|edd_payment|give_payment|user_request|customize_changeset|oembed_cache|booking|wc_booking|bookings?_.*|jp_pay_order|sfwd-.*attempts|.*_(entry|entries|submission|submissions))$~';
	const OPCIONES_FUERA = '~^(kiju_.*|_transient_.*|_site_transient_.*|_wp_session_.*|_wc_session_.*|(auth|secure_auth|logged_in|nonce)_(key|salt)|secret_key|recovery_keys|recovery_mode_.*|auto_updater\.lock|core_updater\.lock|cron|mailserver_.*|.*(smtp|mailer|secret|passw|passwd|token|credential|api_?key|private_?key|licen[cs]e).*|woocommerce_.*_settings|woocommerce_bacs_accounts|.*(stripe|paypal|ppcp|redsys|bizum|mollie|klarna).*|jetpack_.*options|updraft_.*|googlesitekit_.*|rank_math_connect_data)$~i';

	public static function posible() {
		return function_exists( 'deflate_init' ) && Kiju2_Caja::posible();
	}

	/** Para /salud. */
	public static function resumen() {
		$l = Kiju2_Caja::lista( 'copia' );
		return array( 'cuantas' => count( $l ), 'ultima' => $l ? gmdate( 'Y-m-d\TH:i:s\Z', (int) filemtime( Kiju2_Caja::ruta( $l[0] ) ) ) : null, 'tope_mb' => self::TOPE_MB );
	}

	private static function tablas() {
		global $wpdb;
		$out   = array();
		$bytes = 0;
		foreach ( self::TABLAS as $t ) {
			$e = $wpdb->get_row( $wpdb->prepare( 'SHOW TABLE STATUS LIKE %s', $wpdb->esc_like( $wpdb->prefix . $t ) ), ARRAY_A );
			if ( $e && ! empty( $e['Engine'] ) ) {
				$out[]  = $wpdb->prefix . $t;
				$bytes += intval( $e['Data_length'] );
			}
		}
		return array( $out, $bytes );
	}

	public static function planificar( $objeto, $op, $simular ) {
		if ( null !== $objeto ) {
			throw new Kiju2_Error( 'kiju_valor', 'La copia es de toda la web: no lleva objeto.' );
		}
		$motivo = Kiju2_Objeto::linea( isset( $op['motivo'] ) ? $op['motivo'] : null, 200, 'Motivo' );
		if ( '' === $motivo ) {
			throw new Kiju2_Error( 'kiju_valor', 'Falta el motivo de la copia.' );
		}
		list( $tablas, $bytes ) = self::tablas();
		$libre                  = function_exists( 'disk_free_space' ) ? @disk_free_space( WP_CONTENT_DIR ) : false; // phpcs:ignore WordPress.PHP.NoSilencedErrors
		if ( $bytes > self::TOPE_BRUTO * MB_IN_BYTES || ( false !== $libre && $libre < $bytes / 2 + 50 * MB_IN_BYTES ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'La base de datos es demasiado grande o no queda sitio en el disco: esa copia hay que hacerla desde el alojamiento.' );
		}
		return array( 'tipo' => self::TIPO, 'id' => 0, 'ref' => substr( $motivo, 0, 100 ), 'antes' => null, 'despues' => array( 'nombre' => null, 'kb' => null, 'tablas' => count( $tablas ) ), 'datos' => array( 'caja' => null, 'sha' => null ), 'tablas' => $tablas, 'motivo' => $motivo );
	}

	public static function aplicar( $p, $cambio, $guardar ) {
		global $wpdb;
		$d                     = $p['datos'];
		list( $d['caja'], $f ) = Kiju2_Caja::nueva( 'copia-' . gmdate( 'Ymd-His' ) );
		$guardar( $d );
		$z     = deflate_init( ZLIB_ENCODING_GZIP, array( 'level' => 6 ) );
		$total = 0;
		$fin   = time() + self::SEGUNDOS;
		$sale  = function ( $texto, $modo = ZLIB_NO_FLUSH ) use ( $f, $z, &$total, $fin ) {
			$b      = deflate_add( $z, $texto, $modo );
			$total += strlen( $b );
			if ( $total > self::TOPE_MB * MB_IN_BYTES || time() > $fin ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'La copia pasa del tamaño o del tiempo máximo: hay que hacerla desde el alojamiento.' );
			}
			Kiju2_Caja::anadir( $f, $b );
		};
		$previo = $wpdb->suppress_errors( true );
		try {
			$sale( "-- Copia de Kijutech Connector\n-- Web: " . home_url( '/' ) . "\n-- Fecha: " . gmdate( 'c' ) . "\n-- Motivo: {$p['motivo']}\n-- Sin usuarios, comentarios, pedidos ni respuestas de formularios. REPLACE no borra filas posteriores.\nSET NAMES " . ( $wpdb->charset ? $wpdb->charset : 'utf8mb4' ) . ";\nSET FOREIGN_KEY_CHECKS=0;\n" );
			foreach ( $p['tablas'] as $t ) {
				self::tabla( $t, $sale );
			}
			$sale( "-- Fin\n", ZLIB_FINISH );
			if ( ! fclose( $f ) ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'No queda sitio en el disco de la web para guardar la copia.' );
			}
			clearstatcache();
			$r = Kiju2_Caja::ruta( $d['caja'] );
			if ( filesize( $r ) !== $total + strlen( Kiju2_Caja::CABECERA ) ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'La copia no se ha guardado entera: se ha borrado.' );
			}
			$d['sha'] = hash_file( 'sha256', $r );
		} catch ( \Throwable $e ) {
			if ( is_resource( $f ) ) {
				fclose( $f );
			}
			Kiju2_Caja::borrar( $d['caja'] );
			throw $e;
		} finally {
			$wpdb->suppress_errors( $previo );
		}
		foreach ( array_slice( array_diff( Kiju2_Caja::lista( 'copia' ), array( $d['caja'] ) ), self::GUARDAR - 1 ) as $vieja ) {
			Kiju2_Caja::borrar( $vieja );
		}
		return array( 'datos' => $d, 'despues' => array( 'nombre' => $d['caja'], 'kb' => round( $total / 1024, 1 ), 'tablas' => count( $p['tablas'] ) ) );
	}

	private static function filas( $sql ) {
		global $wpdb;
		$r = $wpdb->get_results( $sql, ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL
		if ( $wpdb->last_error || ! is_array( $r ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'La base de datos no ha dejado leer una tabla: la copia se ha borrado.' );
		}
		$wpdb->flush();
		return $r;
	}

	private static function tabla( $t, $sale ) {
		global $wpdb;
		$crear = self::filas( "SHOW CREATE TABLE `{$t}`" )[0]['Create Table'];
		$sale( "\n" . preg_replace( '~^CREATE TABLE ~', 'CREATE TABLE IF NOT EXISTS ', $crear ) . ";\n" );
		$clave = array();
		$ancho = array();
		$nums  = array();
		foreach ( self::filas( "SHOW COLUMNS FROM `{$t}`" ) as $c ) {
			if ( 'PRI' === $c['Key'] ) {
				$clave[] = $c['Field'];
			}
			if ( preg_match( '~text|blob|json~i', $c['Type'] ) ) {
				$ancho[] = "COALESCE(LENGTH(`{$c['Field']}`),0)";
			}
			$nums[ $c['Field'] ] = (bool) preg_match( '~int\(|int |int$~i', $c['Type'] );
		}
		$sola   = 1 === count( $clave ) && $nums[ $clave[0] ];
		$dentro = array( "''" );
		if ( $wpdb->posts === $t || $wpdb->postmeta === $t || $wpdb->term_relationships === $t ) {
			foreach ( $wpdb->get_col( "SELECT DISTINCT post_type FROM {$wpdb->posts}" ) as $pt ) {
				if ( ( is_post_type_viewable( $pt ) || in_array( $pt, self::ESTRUCTURA, true ) ) && ! preg_match( self::POSTS_FUERA, $pt ) ) {
					$dentro[] = "'" . esc_sql( $pt ) . "'";
				}
			}
		}
		$donde = '1=1';
		$en    = implode( ',', $dentro );
		if ( $wpdb->posts === $t ) {
			$donde = "post_type IN ({$en})";
		} elseif ( $wpdb->postmeta === $t || $wpdb->term_relationships === $t ) {
			$donde = ( $wpdb->postmeta === $t ? 'post_id' : 'object_id' ) . " IN (SELECT ID FROM {$wpdb->posts} WHERE post_type IN ({$en}))";
		}
		if ( ! $sola ) {
			$orden = $clave ? ' ORDER BY `' . implode( '`,`', $clave ) . '`' : '';
			for ( $i = 0; $filas = self::filas( "SELECT * FROM `{$t}` WHERE {$donde}{$orden} LIMIT {$i}, 500" ); $i += 500 ) { // phpcs:ignore
				self::escribir( $t, $filas, $nums, $sale );
			}
			return;
		}
		// Primero cuánto ocupa cada fila: una página de Elementor puede pesar varios megas ella sola.
		$k    = $clave[0];
		$peso = $ancho ? implode( '+', $ancho ) : '0';
		$ult  = -1;
		while ( $l = self::filas( "SELECT `{$k}` AS k, {$peso} AS p FROM `{$t}` WHERE `{$k}` > {$ult} AND {$donde} ORDER BY `{$k}` LIMIT 1000" ) ) { // phpcs:ignore
			$desde = $ult;
			$suma  = 0;
			$n     = 0;
			foreach ( $l as $i => $x ) {
				$suma += intval( $x['p'] ) + 200;
				$n++;
				$sig = isset( $l[ $i + 1 ] ) ? intval( $l[ $i + 1 ]['p'] ) : 0;
				if ( $suma + $sig > self::TROZO || $n >= 500 || ! isset( $l[ $i + 1 ] ) ) {
					$ult = intval( $x['k'] );
					self::escribir( $t, self::filas( "SELECT * FROM `{$t}` WHERE `{$k}` > {$desde} AND `{$k}` <= {$ult} AND {$donde} ORDER BY `{$k}`" ), $nums, $sale );
					$desde = $ult;
					$suma  = 0;
					$n     = 0;
				}
			}
		}
	}

	private static function escribir( $t, $filas, $nums, $sale ) {
		global $wpdb;
		$linea = '';
		foreach ( $filas as $f ) {
			if ( $wpdb->options === $t && preg_match( self::OPCIONES_FUERA, $f['option_name'] ) ) {
				continue;
			}
			$v = array();
			foreach ( $f as $c => $x ) {
				$v[] = null === $x ? 'NULL' : ( $nums[ $c ] ? $x : "'" . $wpdb->remove_placeholder_escape( $wpdb->_real_escape( $x ) ) . "'" );
			}
			$linea .= "REPLACE INTO `{$t}` (`" . implode( '`,`', array_keys( $f ) ) . '`) VALUES (' . implode( ',', $v ) . ");\n";
			if ( strlen( $linea ) > 262144 ) {
				$sale( $linea );
				$linea = '';
			}
		}
		if ( '' !== $linea ) {
			$sale( $linea );
		}
		Kiju2_Almacen::latir();
	}

	public static function estado( $d ) {
		if ( ! $d['sha'] ) {
			return 'divergido';
		}
		if ( ! Kiju2_Caja::existe( $d['caja'] ) ) {
			return 'antes';
		}
		return hash_file( 'sha256', Kiju2_Caja::ruta( $d['caja'] ) ) === $d['sha'] ? 'vigente' : 'divergido';
	}

	public static function revertir( $d ) {
		if ( ! Kiju2_Caja::borrar( $d['caja'] ) ) {
			throw new Kiju2_Error( 'kiju_a_medias', 'La copia no se ha podido borrar.' );
		}
		return null;
	}

	public static function recuperar( $d, $clave ) {
		if ( $d['caja'] ) {
			Kiju2_Caja::borrar( $d['caja'] );
		}
	}
}
