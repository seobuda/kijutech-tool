<?php
/**
 * «contenido.mudar»: cambia la dirección de una página o entrada publicada y deja la antigua llevando a la nueva, las dos cosas
 * o ninguna. Si otro plugin ya pone esa redirección al ver el cambio, vale la suya. Al deshacer no queda ninguna de las dos:
 * una redirección sobre la página viva la dejaría inaccesible.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Mudanza {
	const VIEJOS = '_wp_old_slug';

	/** Lo que WordPress recuerda por su cuenta de las direcciones anteriores de una entrada. */
	private static function viejos( $id ) {
		wp_cache_delete( $id, 'post_meta' );
		return array_values( array_map( 'strval', get_post_meta( $id, self::VIEJOS ) ) );
	}

	/** La dirección que tendría con ese nombre, sin guardar nada. */
	private static function con( $x, $slug ) {
		$c            = clone $x;
		$c->post_name = $slug;
		return (string) get_permalink( $c );
	}

	/** ¿Otro contenido responde ya en esa dirección? WordPress deja que una página y una entrada compartan nombre, y la tapa. */
	private static function ocupada( $url, $id ) {
		$otro = Kiju2_Objeto::resolver( $url );
		if ( $otro['objeto'] && ! ( 'entrada' === $otro['objeto']['tipo'] && $otro['objeto']['id'] === $id ) ) {
			return true;
		}
		foreach ( get_posts( array( 'name' => basename( (string) wp_parse_url( $url, PHP_URL_PATH ) ), 'post_type' => get_post_types( array( 'public' => true ) ), 'post_status' => array( 'publish', 'private', 'future' ), 'numberposts' => 20, 'exclude' => array( $id ), 'suppress_filters' => true ) ) as $p ) {
			if ( Kiju2_Objeto::camino( get_permalink( $p ) ) === Kiju2_Objeto::camino( $url ) ) {
				return true;
			}
		}
		return false;
	}

	/** Por qué no se cambia la dirección de esa página, o null. */
	public static function impedimento( $x ) {
		if ( 'publish' !== $x->post_status ) {
			return 'Solo se cambia la dirección de algo publicado.';
		}
		$fijas = array( 'page_on_front', 'page_for_posts', 'wp_page_for_privacy_policy', 'woocommerce_shop_page_id', 'woocommerce_cart_page_id', 'woocommerce_checkout_page_id', 'woocommerce_myaccount_page_id', 'woocommerce_terms_page_id' );
		foreach ( $fijas as $o ) {
			if ( intval( get_option( $o ) ) === $x->ID ) {
				return 'Es una página fija de la web (portada, blog, tienda, carrito, pago, cuenta o legal): su dirección no se cambia desde aquí.';
			}
		}
		if ( is_post_type_hierarchical( $x->post_type ) && get_posts( array( 'post_type' => $x->post_type, 'post_parent' => $x->ID, 'post_status' => 'any', 'numberposts' => 1, 'fields' => 'ids', 'suppress_filters' => true ) ) ) {
			return 'Tiene páginas dentro: cambiarían todas de dirección.';
		}
		$otras = function_exists( 'pll_get_post_translations' ) ? count( (array) pll_get_post_translations( $x->ID ) ) : 0;
		if ( ! $otras && defined( 'ICL_SITEPRESS_VERSION' ) ) {
			$otras = count( (array) apply_filters( 'wpml_get_element_translations', array(), apply_filters( 'wpml_element_trid', null, $x->ID, 'post_' . $x->post_type ), 'post_' . $x->post_type ) );
		}
		if ( $otras > 1 ) {
			return 'Tiene versiones en otros idiomas: hay que decidirlo para todas.';
		}
		// Sus redirecciones no se guardan en un sitio que el conector conozca: al deshacer podrían dejar la página inaccesible.
		if ( defined( 'WPSEO_PREMIUM_VERSION' ) || defined( 'WPSEO_PREMIUM_FILE' ) || defined( 'SEOPRESS_PRO_VERSION' ) || defined( 'AIOSEO_REDIRECTS_VERSION' ) ) {
			return 'Esta web lleva las redirecciones con un plugin de SEO que el conector no sabe comprobar.';
		}
		return null;
	}

	public static function planificar( $obj, $op ) {
		$x = 'entrada' === $obj['tipo'] ? $obj['post'] : null;
		if ( ! $x instanceof WP_Post || ! is_post_type_viewable( $x->post_type ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Solo se cambia la dirección de páginas, entradas y productos.' );
		}
		if ( ! Kiju2_Alta::encendida( 'redireccion.crear' ) ) {
			throw new Kiju2_Error( 'kiju_sin_capacidad', 'Las redirecciones están apagadas en los ajustes de esta web.' );
		}
		$no = self::impedimento( $x );
		if ( $no ) {
			throw new Kiju2_Error( 'kiju_no_editable', $no );
		}
		Kiju2_Textos::pedir_hash( $op, Kiju2_Operar::hash_campos( $x ) );
		if ( isset( $op['slug'] ) && $op['slug'] === $x->post_name ) {
			throw new Kiju2_Error( 'kiju_valor', 'Ya tiene esa dirección.' );
		}
		$slug  = Kiju2_Operar::slug( isset( $op['slug'] ) ? $op['slug'] : null, $x );
		$vieja = (string) get_permalink( $x );
		$nueva = self::con( $x, $slug );
		$desde = wp_parse_url( $vieja, PHP_URL_PATH );
		if ( ! $desde || Kiju2_Objeto::camino( $vieja ) === Kiju2_Objeto::camino( $nueva ) || wp_parse_url( $vieja, PHP_URL_QUERY ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Las direcciones de esta web no llevan el nombre de la página.' );
		}
		if ( self::ocupada( $nueva, $x->ID ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Esa dirección ya la usa otro contenido.' );
		}
		$r = Kiju2_Redirecciones::planificar( array( 'desde' => $desde, 'hasta' => $nueva, 'codigo' => 301 ), array() );
		return array(
			'antes'   => array( 'slug' => $x->post_name, 'url' => $vieja ),
			'despues' => array( 'slug' => $slug, 'url' => $nueva ),
			'mas'     => array( 'clase' => __CLASS__, 'antes' => $x->post_name, 'despues' => $slug, 'vieja' => $vieja, 'nueva' => $nueva, 'viejos' => self::viejos( $x->ID ), 'redireccion' => $r ),
		);
	}

	private static function nombre( $id ) {
		$f = Kiju2_Guardar::fila( $id );
		return $f ? (string) $f['post_name'] : '';
	}

	/** ¿La antigua lleva a la nueva? */
	private static function lleva( $r ) {
		$d = Kiju2_Redirecciones::destino( $r['camino'] );
		return null !== $d && '' !== $d && Kiju2_Redirecciones::norma( $d ) === $r['fin'];
	}

	public static function poner( $obj, $d, $sentido ) {
		$id = $obj['post']->ID;
		$r  = $d['redireccion'];
		if ( 'ida' === $sentido ) {
			if ( self::nombre( $id ) !== $d['despues'] ) {
				Kiju2_Guardar::post( get_post( $id ), array( 'post_name' => $d['despues'] ) );
			}
			if ( null === Kiju2_Redirecciones::destino( $r['camino'] ) ) {
				Kiju2_Redirecciones::crear( $r );
			}
			if ( ! self::lleva( $r ) || null !== Kiju2_Redirecciones::destino( $r['fin'] ) || Kiju2_Objeto::camino( get_permalink( $id ) ) !== $r['fin'] ) {
				throw new Kiju2_Error( 'kiju_guardado_distinto', 'La dirección antigua no ha quedado llevando a la nueva: se ha dejado como estaba.', array(), 'redireccion' );
			}
			Kiju_Connector_Cache::purge_all( $obj );
			return;
		}
		$x = get_post( $id );
		if ( self::nombre( $id ) !== $d['antes'] ) {
			if ( wp_unique_post_slug( $d['antes'], $id, 'publish', $x->post_type, $x->post_parent ) !== $d['antes'] || self::ocupada( $d['vieja'], $id ) ) {
				throw new Kiju2_Error( 'kiju_cambiada', 'La dirección antigua ya la usa otro contenido: no se puede volver a ella.' );
			}
			Kiju2_Guardar::post( $x, array( 'post_name' => $d['antes'] ) );
		}
		// La de ida y, si otro plugin ha apuntado también la vuelta, esa: antes de mudarla no estaba ninguna.
		Kiju2_Redirecciones::quitar_iguales( $r );
		Kiju2_Redirecciones::quitar_iguales( array( 'camino' => $r['fin'], 'fin' => $r['camino'] ) );
		if ( self::viejos( $id ) !== $d['viejos'] ) {
			delete_post_meta( $id, self::VIEJOS );
			foreach ( $d['viejos'] as $v ) {
				add_post_meta( $id, self::VIEJOS, wp_slash( $v ) );
			}
		}
		clean_post_cache( $id );
		if ( null !== Kiju2_Redirecciones::destino( $r['camino'] ) ) {
			throw new Kiju2_Error( 'kiju_a_medias', 'La página ha vuelto a su dirección, pero otro plugin la sigue redirigiendo: quítalo en WordPress.' );
		}
		Kiju_Connector_Cache::purge_all( $obj );
	}

	public static function estado( $obj, $d ) {
		$n = self::nombre( $obj['post']->ID );
		if ( $n === $d['despues'] && self::lleva( $d['redireccion'] ) ) {
			return 'vigente';
		}
		return $n === $d['antes'] && null === Kiju2_Redirecciones::destino( $d['redireccion']['camino'] ) ? 'original' : 'otro';
	}

	/** Cortada entre la dirección y la redirección: solo está una de las dos. */
	public static function a_medias( $obj, $d ) {
		$n = self::nombre( $obj['post']->ID );
		return $n === $d['despues'] || ( $n === $d['antes'] && self::lleva( $d['redireccion'] ) );
	}
}
