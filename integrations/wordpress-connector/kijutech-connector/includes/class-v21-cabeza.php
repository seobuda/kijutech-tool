<?php
/**
 * Lo que el conector pinta en cada página sin cambiar su contenido: precarga de la imagen principal, hreflang, carga de cada
 * imagen y medición. Los valores están en metadatos propios (los pone Kiju2_Valores).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Cabeza {
	public static function enganchar() {
		if ( is_admin() || is_feed() ) {
			return;
		}
		add_action( 'wp_head', array( __CLASS__, 'pintar' ), 2 );
		add_filter( 'the_content', array( __CLASS__, 'cargar_imagenes' ), 100000 );
		add_action( 'wp_footer', array( 'Kiju2_Medicion', 'pintar' ), 100 );
	}

	/** Plugin de idiomas o de hreflang activo: entonces lo pone él. */
	public static function otro_hreflang() {
		foreach ( array( 'POLYLANG_VERSION', 'ICL_SITEPRESS_VERSION', 'TRP_PLUGIN_VERSION', 'WEGLOT_VERSION', 'QTX_VERSION', 'GTRANSLATE_VERSION', 'MSLS_PLUGIN_VERSION', 'HREFLANG_PLUGIN_MAIN_FILE' ) as $c ) {
			if ( defined( $c ) ) {
				return true;
			}
		}
		if ( class_exists( 'Inpsyde\MultilingualPress\MultilingualPress' ) || class_exists( 'GTranslate' ) || class_exists( 'TRP_Translate_Press' ) ) {
			return true;
		}
		foreach ( (array) get_option( 'active_plugins', array() ) as $p ) {
			if ( false !== strpos( (string) $p, 'hreflang' ) ) {
				return true;
			}
		}
		return false;
	}

	private static function actual() {
		$x = is_singular() || is_tax() || is_category() || is_tag() || is_home() ? get_queried_object() : null;
		return $x instanceof WP_Post || $x instanceof WP_Term ? $x : null;
	}

	public static function pintar() {
		$x = self::actual();
		if ( ! $x || is_paged() ) {
			return;
		}
		$p = Kiju2_Valores::leer( 'precarga', null, $x );
		if ( $p ) {
			$im = $p['medio'] ? self::srcset( $p['url'], $p['medio'] ) : '';
			echo '<link rel="preload" as="image" href="' . esc_url( $p['url'] ) . '"' . $im . " fetchpriority=\"high\" />\n"; // phpcs:ignore WordPress.Security.EscapeOutput
		}
		$h = Kiju2_Valores::leer( 'hreflang', null, $x );
		foreach ( $h && ! self::otro_hreflang() ? $h : array() as $i ) {
			echo '<link rel="alternate" hreflang="' . esc_attr( $i['codigo'] ) . '" href="' . esc_url( $i['url'] ) . "\" />\n";
		}
	}

	/** Sin las mismas medidas que la etiqueta <img>, el navegador precargaría una imagen y luego bajaría otra. */
	private static function srcset( $url, $id ) {
		$m = wp_get_attachment_metadata( $id );
		if ( empty( $m['width'] ) ) {
			return '';
		}
		$t   = preg_match( '~-(\d+)x(\d+)\.[a-z0-9]+$~i', $url, $r ) ? array( intval( $r[1] ), intval( $r[2] ) ) : array( intval( $m['width'] ), intval( $m['height'] ) );
		$set = wp_calculate_image_srcset( $t, $url, $m, $id );
		$tam = wp_calculate_image_sizes( $t, $url, $m, $id );
		return $set && $tam ? ' imagesrcset="' . esc_attr( $set ) . '" imagesizes="' . esc_attr( $tam ) . '"' : '';
	}

	public static function cargar_imagenes( $html ) {
		$id = get_the_ID();
		if ( ! $id || get_queried_object_id() !== $id || ! is_singular() ) {
			return $html;
		}
		$mapa = Kiju2_Valores::cargas( $id );
		if ( ! $mapa ) {
			return $html;
		}
		$t      = new WP_HTML_Tag_Processor( $html );
		$vistas = array();
		while ( $t->next_tag( 'img' ) ) {
			$c = Kiju2_Valores::clave_imagen( (string) $t->get_attribute( 'src' ) );
			if ( null === $c ) {
				continue;
			}
			$n            = isset( $vistas[ $c ] ) ? $vistas[ $c ] + 1 : 0;
			$vistas[ $c ] = $n;
			if ( ! isset( $mapa[ "{$c}|{$n}" ] ) ) {
				continue;
			}
			$v = $mapa[ "{$c}|{$n}" ];
			$t->set_attribute( 'loading', 'diferida' === $v['carga'] ? 'lazy' : 'eager' );
			if ( 'alta' === $v['prioridad'] ) {
				$t->set_attribute( 'fetchpriority', 'high' );
			} elseif ( 'diferida' === $v['carga'] ) {
				$t->remove_attribute( 'fetchpriority' );
			}
		}
		return $t->get_updated_html();
	}

	// --- Lectura para Brain ------------------------------------------------------------------------------------------------------

	/** Valores propios de un contenido para «extras» de /leer. */
	public static function extras( $x ) {
		if ( $x instanceof WP_Post && 'attachment' === $x->post_type ) {
			return array( 'archivo' => Kiju2_Medios::ficha( $x->ID ) );
		}
		$out = array();
		foreach ( array( 'precarga', 'hreflang' ) as $n ) {
			$v         = Kiju2_Valores::leer( $n, null, $x );
			$out[ $n ] = array( 'precarga' === $n ? 'url' : 'idiomas' => 'precarga' === $n && $v ? $v['url'] : $v, 'hash' => Kiju2_Valores::hash( $v ) );
		}
		if ( ! $x instanceof WP_Post ) {
			return $out;
		}
		$out['terminos'] = array();
		foreach ( Kiju2_Valores::taxonomias( $x ) as $tax ) {
			$ids                     = Kiju2_Valores::leer( 'contenido.terminos', $tax, $x );
			$out['terminos'][ $tax ] = array( 'terminos' => $ids, 'hash' => Kiju2_Valores::hash( $ids ) );
		}
		$out['carga'] = Kiju2_Valores::cargas_por_ref( $x );
		if ( Kiju2_Portada::admite( $x ) ) {
			$out['portada'] = Kiju2_Portada::leer( $x );
		}
		if ( 'product' === $x->post_type ) {
			$v               = Kiju2_Valores::leer( 'producto.campos', array( 'post_content', 'post_excerpt' ), $x );
			$out['producto'] = array( 'descripcion' => $v['post_content'], 'descripcion_corta' => $v['post_excerpt'], 'hash' => Kiju2_Valores::hash( $v ) );
		}
		return $out;
	}
}
