<?php
/**
 * «imagen.optimizar»: recomprime una imagen de la biblioteca y sus tamaños en la misma dirección y formato. Los originales se
 * guardan antes, byte a byte, y deshacer los vuelve a poner. El original previo a «-scaled», que no se sirve, no se toca.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Optimizar {
	const TIPO  = 'medio';
	const MIMES = array( 'image/jpeg', 'image/png', 'image/webp' );

	public static function posible() {
		return Kiju2_Caja::posible() && wp_image_editor_supports( array( 'mime_type' => 'image/jpeg', 'methods' => array( 'resize', 'save' ) ) );
	}

	/** Metadatos tal cual están en la base de datos. */
	private static function meta_cruda( $id ) {
		global $wpdb;
		return $wpdb->get_var( $wpdb->prepare( "SELECT meta_value FROM {$wpdb->postmeta} WHERE post_id = %d AND meta_key = '_wp_attachment_metadata' ORDER BY meta_id LIMIT 1", $id ) );
	}

	private static function poner_meta( $id, $crudo ) {
		global $wpdb;
		$wpdb->update( $wpdb->postmeta, array( 'meta_value' => $crudo ), array( 'post_id' => $id, 'meta_key' => '_wp_attachment_metadata' ) ); // phpcs:ignore WordPress.DB.SlowDBQuery
		clean_post_cache( $id );
		wp_cache_delete( $id, 'post_meta' );
		if ( self::meta_cruda( $id ) !== $crudo ) {
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'Los datos de la imagen no se han guardado bien.', array(), '_wp_attachment_metadata' );
		}
	}

	/** Motivo por el que recomprimir cambiaría cómo se ve la imagen, o null. */
	private static function delicada( $ruta, $mime ) {
		$c = (string) file_get_contents( $ruta, false, null, 0, 262144 );
		if ( 'image/webp' === $mime && false !== strpos( substr( $c, 0, 200 ), 'ANIM' ) || 'image/png' === $mime && false !== strpos( $c, 'acTL' ) ) {
			return 'Es una imagen animada: no se recomprime.';
		}
		if ( 'image/jpeg' === $mime ) {
			$e = function_exists( 'exif_read_data' ) ? @exif_read_data( $ruta ) : array(); // phpcs:ignore WordPress.PHP.NoSilencedErrors
			if ( ! empty( $e['Orientation'] ) && intval( $e['Orientation'] ) > 1 ) {
				return 'La foto lleva el giro en sus datos y al recomprimirla se vería tumbada.';
			}
		}
		$perfil = 'image/jpeg' === $mime ? strpos( $c, 'ICC_PROFILE' ) : strpos( $c, 'image/png' === $mime ? 'iCCP' : 'ICCP' );
		if ( false !== $perfil && 'WP_Image_Editor_Imagick' !== _wp_image_editor_choose( array( 'mime_type' => $mime ) ) && false === stripos( str_replace( "\0", '', $c ), 'sRGB' ) ) {
			return 'La imagen lleva un perfil de color propio que se perdería.';
		}
		return null;
	}

	/** Recomprime un archivo en memoria. Devuelve array( datos, ancho, alto ). */
	private static function comprimir( $ruta, $mime, $max, $calidad ) {
		$t = getimagesize( $ruta );
		if ( 'WP_Image_Editor_Imagick' !== _wp_image_editor_choose( array( 'mime_type' => $mime ) ) && ! Kiju2_Medios::cabe( $t[0], $t[1], $mime ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Esa imagen es demasiado grande para la memoria de este servidor.' );
		}
		$ed = wp_get_image_editor( $ruta, array( 'mime_type' => $mime ) );
		if ( is_wp_error( $ed ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'El servidor no puede abrir esa imagen.' );
		}
		$t = $ed->get_size();
		if ( $max && $t['width'] > $max && is_wp_error( $ed->resize( $max, null ) ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'El servidor no puede reducir esa imagen.' );
		}
		$ed->set_quality( $calidad );
		$tmp = get_temp_dir() . 'kiju-' . bin2hex( random_bytes( 8 ) ) . '.' . pathinfo( $ruta, PATHINFO_EXTENSION );
		$r   = $ed->save( $tmp, $mime );
		$sal = is_wp_error( $r ) || empty( $r['path'] ) ? $tmp : $r['path'];
		$d   = is_file( $sal ) ? file_get_contents( $sal ) : false;
		foreach ( array_unique( array( $tmp, $sal ) ) as $x ) {
			if ( is_file( $x ) ) {
				unlink( $x );
			}
		}
		$v = $d && ! is_wp_error( $r ) ? @getimagesizefromstring( $d ) : false; // phpcs:ignore WordPress.PHP.NoSilencedErrors
		if ( ! $v || $v['mime'] !== $mime ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'El servidor no ha podido recomprimir esa imagen.' );
		}
		return array( $d, $v[0], $v[1] );
	}

	public static function planificar( $objeto, $op, $simular ) {
		$obj = Kiju2_Objeto::abrir( $objeto );
		if ( 'medio' !== $obj['tipo'] ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Eso solo se puede hacer con una imagen de la biblioteca.' );
		}
		$id   = $obj['id'];
		$max  = isset( $op['max_ancho'] ) && is_int( $op['max_ancho'] ) ? $op['max_ancho'] : 0;
		$cal  = isset( $op['calidad'] ) && is_int( $op['calidad'] ) ? $op['calidad'] : 0;
		$ruta = (string) get_attached_file( $id );
		$mime = $ruta && is_file( $ruta ) ? wp_get_image_mime( $ruta ) : '';
		if ( $max < 320 || $max > 2560 || $cal < 60 || $cal > 90 || ! isset( $op['hash'] ) || ! is_string( $op['hash'] ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Hacen falta el hash, un ancho máximo de 320 a 2560 y una calidad de 60 a 90.' );
		}
		if ( ! in_array( $mime, self::MIMES, true ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', '' === $mime ? 'El archivo de esa imagen no está en este servidor.' : 'Solo se recomprimen jpg, png y webp.' );
		}
		if ( ! hash_equals( (string) Kiju2_Medios::hash_archivo( $ruta ), $op['hash'] ) ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'La imagen ha cambiado desde que se leyó.' );
		}
		if ( 0 !== strpos( $ruta, trailingslashit( wp_upload_dir( null, false )['basedir'] ) ) || 0 !== validate_file( _wp_relative_upload_path( $ruta ) ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'El archivo de esa imagen está fuera de la carpeta de la biblioteca.' );
		}
		$crudo = self::meta_cruda( $id );
		$meta  = is_string( $crudo ) ? maybe_unserialize( $crudo ) : null;
		if ( ! is_array( $meta ) || empty( $meta['width'] ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'WordPress no tiene las medidas de esa imagen.' );
		}
		if ( ! wp_image_editor_supports( array( 'mime_type' => $mime ) ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'El servidor no sabe trabajar con ese formato.' );
		}
		$no = self::delicada( $ruta, $mime );
		if ( $no ) {
			throw new Kiju2_Error( 'kiju_no_editable', $no );
		}
		Kiju2_Sueltas::sin_prisa();
		add_filter( 'image_editor_output_format', '__return_empty_array', PHP_INT_MAX ); // Otros plugins pasan todo a webp: aquí no.
		$carpeta  = dirname( $ruta ) . '/';
		$nuevos   = array();
		$suma     = array( 0, 0 );
		$archivos = array( basename( $ruta ) => null );
		foreach ( isset( $meta['sizes'] ) ? (array) $meta['sizes'] : array() as $n => $s ) {
			if ( ! empty( $s['file'] ) && ! isset( $archivos[ $s['file'] ] ) && basename( $s['file'] ) === $s['file'] && is_file( $carpeta . $s['file'] ) && wp_get_image_mime( $carpeta . $s['file'] ) === $mime ) {
				$archivos[ $s['file'] ] = $n;
			}
		}
		try {
			foreach ( $archivos as $f => $n ) {
				$peso     = filesize( $carpeta . $f );
				$suma[0] += $peso;
				list( $d, $w, $h ) = self::comprimir( $carpeta . $f, $mime, null === $n ? $max : 0, $cal );
				if ( strlen( $d ) >= $peso ) {
					$suma[1] += $peso;
					continue;
				}
				$suma[1]     += strlen( $d );
				$nuevos[ $f ] = $simular ? true : $d;
				if ( null === $n ) {
					$meta['width']  = $w;
					$meta['height'] = $h;
					if ( isset( $meta['filesize'] ) ) {
						$meta['filesize'] = strlen( $d );
					}
				} else {
					foreach ( $meta['sizes'] as $k => $s ) {
						if ( isset( $s['file'], $s['filesize'] ) && $s['file'] === $f ) {
							$meta['sizes'][ $k ]['filesize'] = strlen( $d );
						}
					}
				}
				unset( $d );
				Kiju2_Almacen::latir();
			}
		} finally {
			remove_filter( 'image_editor_output_format', '__return_empty_array', PHP_INT_MAX );
		}
		if ( $suma[1] > $suma[0] * 0.9 ) {
			throw new Kiju2_Error( 'kiju_valor', 'La imagen ya está bien: recomprimirla ahorraría menos del 10 %.' );
		}
		$ficha = Kiju2_Medios::ficha( $id );
		$datos = array( 'id' => $id, 'carpeta' => _wp_relative_upload_path( $carpeta ), 'caja' => null, 'archivos' => array(), 'meta' => array( $crudo, serialize( $meta ) ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
		foreach ( $simular ? array() : $nuevos as $f => $d ) {
			$datos['archivos'][ $f ] = array( hash_file( 'sha256', $carpeta . $f ), hash( 'sha256', $d ) );
		}
		return array(
			'tipo'    => self::TIPO,
			'id'      => $id,
			'ref'     => '',
			'antes'   => array( 'kb' => round( $suma[0] / 1024, 1 ), 'ancho' => $ficha['ancho'], 'alto' => $ficha['alto'], 'archivos' => count( $archivos ) ),
			'despues' => array( 'kb' => round( $suma[1] / 1024, 1 ), 'ancho' => $meta['width'], 'alto' => $meta['height'], 'archivos' => count( $nuevos ) ),
			'datos'   => $datos,
			'nuevos'  => $nuevos,
		);
	}

	private static function carpeta( $d ) {
		$u = wp_upload_dir( null, false );
		return trailingslashit( trailingslashit( $u['basedir'] ) . $d['carpeta'] );
	}

	public static function aplicar( $p, $cambio, $guardar ) {
		$d   = $p['datos'];
		$dir = self::carpeta( $d );
		$l   = array();
		foreach ( $d['archivos'] as $f => $s ) {
			$l[ $f ] = $dir . $f;
		}
		$d['caja'] = Kiju2_Caja::guardar( "antes-{$cambio}", $l );
		$guardar( $d );
		try {
			foreach ( $p['nuevos'] as $f => $bytes ) {
				Kiju2_Caja::poner_archivo( $dir . $f, $bytes );
				Kiju2_Almacen::latir();
			}
			self::poner_meta( $d['id'], $d['meta'][1] );
			if ( 'vigente' !== self::estado( $d ) ) {
				throw new Kiju2_Error( 'kiju_guardado_distinto', 'La imagen no se ha guardado como se esperaba: se ha dejado como estaba.' );
			}
		} catch ( \Throwable $e ) {
			self::recuperar( $d, '' );
			throw $e;
		}
		return array( 'datos' => $d, 'purgado' => self::purgar( $d['id'] ) );
	}

	private static function purgar( $id ) {
		ob_start();
		try {
			return Kiju_Connector_Cache::purge( $id );
		} catch ( \Throwable $e ) {
			return array( 'fallo' );
		} finally {
			ob_end_clean();
		}
	}

	/** 0 = todo como antes, 1 = todo como después; null = hay algo que no es ni una cosa ni la otra. */
	private static function mirar( $d ) {
		$dir  = self::carpeta( $d );
		$meta = self::meta_cruda( $d['id'] );
		$veo  = $d['meta'][0] === $d['meta'][1] && $meta === $d['meta'][0] ? array() : array( array_search( $meta, $d['meta'], true ) );
		foreach ( $d['archivos'] as $f => $s ) {
			$veo[] = is_file( $dir . $f ) ? array_search( hash_file( 'sha256', $dir . $f ), $s, true ) : false;
		}
		return $veo;
	}

	public static function estado( $d ) {
		$veo = self::mirar( $d );
		if ( in_array( false, $veo, true ) ) {
			return 'divergido';
		}
		if ( in_array( 0, $veo, true ) && in_array( 1, $veo, true ) ) {
			return 'a_medias';
		}
		return in_array( 1, $veo, true ) ? 'vigente' : 'antes';
	}

	/** Con $respetar, lo que no es ni lo de antes ni lo nuestro (alguien puso otra imagen) se deja. */
	private static function reponer( $d, $respetar = false ) {
		$dir = self::carpeta( $d );
		Kiju2_Caja::leer(
			$d['caja'],
			function ( $f, $bytes ) use ( $dir, $d, $respetar ) {
				if ( ! $respetar || ( is_file( $dir . $f ) && hash_file( 'sha256', $dir . $f ) === $d['archivos'][ $f ][1] ) ) {
					Kiju2_Caja::poner_archivo( $dir . $f, $bytes );
				}
			}
		);
		if ( ! $respetar || self::meta_cruda( $d['id'] ) === $d['meta'][1] ) {
			self::poner_meta( $d['id'], $d['meta'][0] );
		}
		if ( $respetar ? in_array( 1, self::mirar( $d ), true ) : 'antes' !== self::estado( $d ) ) {
			throw new Kiju2_Error( 'kiju_a_medias', 'La imagen original no se ha podido reponer entera.' );
		}
		self::purgar( $d['id'] );
	}

	public static function revertir( $d ) {
		if ( ! Kiju2_Caja::existe( $d['caja'] ) ) {
			return 'copia_retirada';
		}
		self::reponer( $d );
		Kiju2_Caja::borrar( $d['caja'] );
		return null;
	}

	/** Se cortó a medias: se repone lo que llegó a ponerse. Sin caja no hay nada que hacer: ya se repuso. */
	public static function recuperar( $d, $clave ) {
		if ( ! $d['caja'] || ! Kiju2_Caja::existe( $d['caja'] ) ) {
			return;
		}
		if ( 'antes' !== self::estado( $d ) ) {
			self::reponer( $d, '' !== $clave );
		}
		Kiju2_Caja::borrar( $d['caja'] );
	}
}
