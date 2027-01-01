<?php
/**
 * Biblioteca de imágenes para Brain: peso, medidas y en qué contenidos se usa cada una.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Medios {
	/** Cuántas fotos devuelve como mucho una búsqueda. */
	const MAX_BUSCADAS = 200;

	public static function hash_archivo( $ruta ) {
		return $ruta && is_file( $ruta ) ? substr( hash_file( 'sha256', $ruta ), 0, 16 ) : null;
	}

	/** ¿Cabe abierta en la memoria de PHP? GD usa 4 octetos por píxel (el doble al leer webp), más lo que ocupe reducirla. */
	public static function cabe( $ancho, $alto, $mime ) {
		$tope = wp_convert_hr_to_bytes( (string) ini_get( 'memory_limit' ) );
		return $tope <= 0 || memory_get_usage() + $ancho * $alto * ( 'image/webp' === $mime ? 9 : 5 ) + 24 * MB_IN_BYTES < $tope;
	}

	/** Lo que queda de una palabra sin acentos, género ni número: «Dormitorios» y «dormitorio» son la misma. */
	private static function raices( $texto ) {
		$out = array();
		foreach ( preg_split( '~[^a-z0-9]+~', strtolower( remove_accents( (string) $texto ) ), -1, PREG_SPLIT_NO_EMPTY ) as $p ) {
			$out[ strlen( $p ) > 3 ? preg_replace( '~(es|os|as|s|e|a|o)$~', '', $p ) : $p ] = true;
		}
		return $out;
	}

	/**
	 * Las que llevan alguna de esas palabras en su título, su archivo o su texto alternativo: número → parecido, de 1 (la que
	 * más) a 0. Una palabra que sale en pocas fotos cuenta más: en una web de decoración, «decoración» no distingue nada.
	 * Lee solo esos tres textos, sin pasar por la memoria de WordPress: una biblioteca puede tener decenas de miles.
	 */
	private static function buscar( $ids, $palabras, $ancho, $portada ) {
		global $wpdb;
		if ( ! is_array( $palabras ) || count( $palabras ) > 20 || array_filter( $palabras, 'is_string' ) !== $palabras ) {
			throw new Kiju2_Error( 'kiju_valor', 'Hasta 20 palabras que buscar.' );
		}
		$pide = self::raices( implode( ' ', $palabras ) );
		$van   = array();
		$veces = array();
		foreach ( array_chunk( $ids, 500 ) as $trozo ) {
			$en     = implode( ',', array_map( 'intval', $trozo ) );
			$textos = array();
			foreach ( $wpdb->get_results( "SELECT ID, post_title, post_mime_type FROM {$wpdb->posts} WHERE ID IN ({$en})" ) as $f ) {
				if ( $portada && ! in_array( $f->post_mime_type, Kiju2_Portada::FORMATOS, true ) ) {
					continue;
				}
				$textos[ intval( $f->ID ) ] = $f->post_title;
			}
			foreach ( $wpdb->get_results( "SELECT post_id, meta_key, meta_value FROM {$wpdb->postmeta} WHERE post_id IN ({$en}) AND meta_key IN ('_wp_attached_file', '_wp_attachment_image_alt')" ) as $f ) {
				$id = intval( $f->post_id );
				if ( isset( $textos[ $id ] ) ) {
					$textos[ $id ] .= ' ' . ( '_wp_attached_file' === $f->meta_key ? pathinfo( $f->meta_value, PATHINFO_FILENAME ) : $f->meta_value );
				}
			}
			$wpdb->flush();
			foreach ( $textos as $id => $texto ) {
				$n = array_keys( array_intersect_key( $pide, self::raices( $texto ) ) );
				foreach ( $n as $r ) {
					$veces[ $r ] = isset( $veces[ $r ] ) ? $veces[ $r ] + 1 : 1;
				}
				if ( $n ) {
					$van[ $id ] = $n;
				}
			}
		}
		foreach ( $van as $id => $n ) {
			$van[ $id ] = 0;
			foreach ( $n as $r ) {
				$van[ $id ] += log( ( count( $ids ) + 1 ) / $veces[ $r ] );
			}
		}
		$orden = array_keys( $van );
		usort(
			$orden,
			function ( $a, $b ) use ( $van ) {
				return $van[ $b ] === $van[ $a ] ? $b - $a : ( $van[ $b ] > $van[ $a ] ? 1 : -1 );
			}
		);
		// Las medidas pesan más que los textos: solo de las que mejor encajan, y hasta tener bastantes.
		$out = array();
		$max = 0;
		foreach ( array_slice( $orden, 0, 5 * self::MAX_BUSCADAS ) as $id ) {
			if ( $ancho || $portada ) {
				$m = wp_get_attachment_metadata( $id );
				if ( ! isset( $m['width'], $m['height'] ) || intval( $m['width'] ) < $ancho || ( $portada && intval( $m['width'] ) < 1.2 * intval( $m['height'] ) ) ) {
					continue;
				}
			}
			$max        = $max > 0 ? $max : $van[ $id ];
			$out[ $id ] = $max > 0 ? round( $van[ $id ] / $max, 2 ) : 1;
			if ( count( $out ) >= self::MAX_BUSCADAS ) {
				break;
			}
		}
		return $out;
	}

	/** Datos del archivo que se sirve (el «-scaled» si WordPress lo redujo). */
	public static function ficha( $id ) {
		$ruta = get_attached_file( $id );
		$hay  = $ruta && is_file( $ruta );
		$m    = wp_get_attachment_metadata( $id );
		return array(
			'mime'  => (string) get_post_mime_type( $id ),
			'ancho' => isset( $m['width'] ) ? intval( $m['width'] ) : null,
			'alto'  => isset( $m['height'] ) ? intval( $m['height'] ) : null,
			'kb'    => $hay ? round( filesize( $ruta ) / 1024, 1 ) : null,
			'hash'  => $hay ? self::hash_archivo( $ruta ) : null,
		);
	}

	public static function listar( $c ) {
		global $wpdb;
		$por = max( 1, min( 100, isset( $c['por_pagina'] ) ? intval( $c['por_pagina'] ) : 50 ) );
		$pag = max( 1, isset( $c['pagina'] ) ? intval( $c['pagina'] ) : 1 );
		$min = isset( $c['minimo_kb'] ) ? max( 0, floatval( $c['minimo_kb'] ) ) * 1024 : 0;
		$ids = array_map( 'intval', $wpdb->get_col( "SELECT ID FROM {$wpdb->posts} WHERE post_type = 'attachment' AND post_status <> 'trash' AND post_mime_type LIKE 'image/%' ORDER BY ID" ) );
		if ( $min ) {
			foreach ( array_chunk( $ids, 500 ) as $trozo ) {
				update_meta_cache( 'post', $trozo );
			}
			$ids = array_values(
				array_filter(
					$ids,
					function ( $id ) use ( $min ) {
						$r = get_attached_file( $id );
						return $r && is_file( $r ) && filesize( $r ) >= $min;
					}
				)
			);
		}
		if ( ! empty( $c['buscar'] ) ) {
			$van = self::buscar( $ids, $c['buscar'], isset( $c['minimo_ancho'] ) ? intval( $c['minimo_ancho'] ) : 0, isset( $c['para'] ) && 'portada' === $c['para'] );
			$ids = array_keys( $van );
		}
		$total = count( $ids );
		$ids   = array_slice( $ids, ( $pag - 1 ) * $por, $por );
		$usos  = $ids ? self::usos() : array();
		$out   = array();
		foreach ( $ids as $id ) {
			$p     = get_post( $id );
			$f     = self::ficha( $id );
			$out[] = array( 'objeto' => Kiju2_Objeto::referencia( $p ), 'url' => (string) wp_get_attachment_url( $id ), 'miniatura' => (string) wp_get_attachment_image_url( $id, 'medium' ), 'titulo' => Kiju2_Html::plano( $p->post_title ), 'mime' => $f['mime'], 'ancho' => $f['ancho'], 'alto' => $f['alto'], 'kb' => $f['kb'], 'alt' => (string) get_post_meta( $id, '_wp_attachment_image_alt', true ), 'hash' => $f['hash'], 'usado_en' => self::usado_en( $id, $usos ) ) + ( isset( $van[ $id ] ) ? array( 'parecido' => $van[ $id ] ) : array() );
		}
		return array( 'total' => $total, 'medios' => $out );
	}

	/** Hasta 20 contenidos que usan la imagen (en el texto, destacada o en la galería de un producto). */
	public static function usado_en( $id, $usos = null ) {
		$usos = null === $usos ? self::usos( true ) : $usos; // Para decidir si se quita, sin memoria: se mira ahora.
		$k    = self::tallo( (string) get_post_meta( $id, '_wp_attached_file', true ) );
		$de   = array_merge( isset( $usos[ "#{$id}" ] ) ? $usos[ "#{$id}" ] : array(), isset( $usos[ $k ] ) ? $usos[ $k ] : array() );
		$out  = array();
		foreach ( array_slice( array_unique( $de ), 0, 20 ) as $p ) {
			$p = get_post( $p );
			if ( $p ) {
				$out[] = array( 'objeto' => Kiju2_Objeto::referencia( $p ), 'url' => Kiju2_Objeto::url( $p ), 'titulo' => Kiju2_Html::plano( $p->post_title ) );
			}
		}
		return $out;
	}

	private static function tallo( $ruta ) {
		return preg_replace( '~(-scaled)?(-\d+x\d+)?(\.[a-z0-9]+)$~i', '$3', $ruta );
	}

	/** Una sola pasada por los contenidos: archivo o número de imagen → contenidos que lo usan. */
	private static function usos( $de_nuevo = false ) {
		global $wpdb;
		$tipos = array_merge( Kiju2_Objeto::tipos(), array( 'elementor_library', 'et_pb_layout', 'et_header_layout', 'et_body_layout', 'et_footer_layout', 'wp_template', 'wp_template_part', 'wp_block' ) );
		$en    = "'" . implode( "','", array_map( 'esc_sql', $tipos ) ) . "'";
		$donde = "p.post_type IN ({$en}) AND p.post_status IN ('publish','draft','pending','private','future')";
		$marca = implode( '|', (array) $wpdb->get_row( "SELECT COUNT(*), MAX(post_modified_gmt), MAX(ID) FROM {$wpdb->posts} p WHERE {$donde}", ARRAY_N ) );
		$ya    = get_transient( 'kiju_usos_medios' );
		if ( ! $de_nuevo && is_array( $ya ) && $ya['marca'] === $marca ) {
			return $ya['usos'];
		}
		$u    = wp_upload_dir( null, false );
		$base = preg_quote( trim( (string) wp_parse_url( $u['baseurl'], PHP_URL_PATH ), '/' ), '~' );
		$usos = array();
		$mira = function ( $id, $texto ) use ( &$usos, $base ) {
			$texto = str_replace( '\/', '/', $texto );
			if ( preg_match_all( "~{$base}/([^\"'\s<>()?#|&\\\\]+\.(?:jpe?g|png|webp|avif|gif|svg))~i", $texto, $m ) ) {
				foreach ( array_unique( $m[1] ) as $r ) {
					$usos[ self::tallo( rawurldecode( $r ) ) ][ $id ] = $id;
				}
			}
			if ( preg_match_all( '~wp-image-(\d+)~', $texto, $m ) ) {
				foreach ( array_unique( $m[1] ) as $n ) {
					$usos[ "#{$n}" ][ $id ] = $id;
				}
			}
		};
		foreach ( array(
			"SELECT p.ID AS id, p.post_content AS t FROM {$wpdb->posts} p WHERE {$donde} AND p.ID > %d ORDER BY p.ID LIMIT 100" => 'id',
			"SELECT m.meta_id AS n, p.ID AS id, m.meta_value AS t FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key = '_elementor_data' AND {$donde} AND m.meta_id > %d ORDER BY m.meta_id LIMIT 20" => 'n',
		) as $sql => $col ) {
			$ult = 0;
			while ( $filas = $wpdb->get_results( $wpdb->prepare( $sql, $ult ) ) ) { // phpcs:ignore
				foreach ( $filas as $f ) {
					$ult = $f->$col;
					$mira( intval( $f->id ), $f->t );
				}
			}
		}
		foreach ( $wpdb->get_results( "SELECT p.ID AS id, m.meta_value AS v FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key IN ('_thumbnail_id','_product_image_gallery') AND {$donde}" ) as $f ) {
			foreach ( array_filter( array_map( 'intval', explode( ',', $f->v ) ) ) as $n ) {
				$usos[ "#{$n}" ][ intval( $f->id ) ] = intval( $f->id );
			}
		}
		set_transient( 'kiju_usos_medios', array( 'marca' => $marca, 'usos' => $usos ), HOUR_IN_SECONDS );
		return $usos;
	}
}
