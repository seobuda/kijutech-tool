<?php
/**
 * «portada.poner»: la imagen destacada de una entrada o una página, elegida de la biblioteca. Nunca la de un producto: ahí es
 * la foto principal de la ficha. Se pone, se quita y se deshace sin tocar nada más.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Portada {
	const META     = '_thumbnail_id';
	const TIPOS    = array( 'post', 'page' );
	const FORMATOS = array( 'image/jpeg', 'image/png', 'image/webp', 'image/avif' );

	/** Lo guardado, tal cual; null si no hay nada apuntado. */
	private static function valor( $id ) {
		wp_cache_delete( $id, 'post_meta' );
		return metadata_exists( 'post', $id, self::META ) ? (string) get_post_meta( $id, self::META, true ) : null;
	}

	public static function admite( $x ) {
		return $x instanceof WP_Post && in_array( $x->post_type, self::TIPOS, true ) && post_type_supports( $x->post_type, 'thumbnail' ) && current_theme_supports( 'post-thumbnails', $x->post_type );
	}

	private static function ficha( $id ) {
		$p = $id > 0 ? get_post( $id ) : null;
		if ( ! $p || 'attachment' !== $p->post_type || 'trash' === $p->post_status ) {
			return null;
		}
		$f = Kiju2_Medios::ficha( $id );
		return array( 'id' => $id, 'url' => (string) wp_get_attachment_url( $id ), 'ancho' => $f['ancho'], 'alto' => $f['alto'], 'alt' => (string) get_post_meta( $id, '_wp_attachment_image_alt', true ) );
	}

	/** Para «extras» de /leer. «imagen» null: no tiene, o la que tenía ya no existe. */
	public static function leer( $x ) {
		$v = self::valor( $x->ID );
		return array( 'imagen' => self::ficha( intval( $v ) ), 'hash' => Kiju2_Valores::hash( intval( $v ) ) );
	}

	public static function planificar( $obj, $op ) {
		$x = 'entrada' === $obj['tipo'] ? $obj['post'] : null;
		if ( ! self::admite( $x ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'La portada solo se puede poner en entradas y páginas, y si el tema la usa.' );
		}
		$antes = self::valor( $x->ID );
		Kiju2_Textos::pedir_hash( $op, Kiju2_Valores::hash( intval( $antes ) ) );
		$id = null;
		if ( ! array_key_exists( 'medio_id', $op ) || ( null !== $op['medio_id'] && ( ! is_int( $op['medio_id'] ) || $op['medio_id'] < 1 ) ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Falta el número de la imagen, o null para quitarla.' );
		}
		if ( null !== $op['medio_id'] ) {
			$id   = $op['medio_id'];
			$ruta = self::ficha( $id ) ? get_attached_file( $id ) : '';
			if ( ! $ruta || ! is_file( $ruta ) || ! in_array( get_post_mime_type( $id ), self::FORMATOS, true ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Esa imagen no está en la biblioteca o no vale como portada.' );
			}
		}
		if ( intval( $antes ) === intval( $id ) ) {
			throw new Kiju2_Error( 'kiju_valor', $id ? 'Ya es su portada.' : 'No tiene portada.' );
		}
		return array(
			'antes'   => self::ficha( intval( $antes ) ),
			'despues' => self::ficha( intval( $id ) ),
			'mas'     => array( 'clase' => __CLASS__, 'antes' => $antes, 'despues' => $id ? (string) $id : null ),
		);
	}

	public static function poner( $obj, $d, $sentido ) {
		$id = $obj['post']->ID;
		$v  = 'ida' === $sentido ? $d['despues'] : $d['antes'];
		if ( null === $v ) {
			delete_post_meta( $id, self::META );
		} else {
			update_post_meta( $id, self::META, $v );
		}
		clean_post_cache( $id );
		delete_transient( 'kiju_usos_medios' ); // Si no, la misma foto parecería libre durante una hora.
		if ( self::valor( $id ) !== $v ) {
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'Otro plugin no ha dejado cambiar la portada.', array(), self::META );
		}
	}

	public static function estado( $obj, $d ) {
		$v = self::valor( $obj['post']->ID );
		return $v === $d['despues'] ? 'vigente' : ( $v === $d['antes'] ? 'original' : 'otro' );
	}
}
