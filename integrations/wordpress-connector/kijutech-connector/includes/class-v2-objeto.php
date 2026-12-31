<?php
/**
 * Objetos del protocolo 2: entradas (cualquier tipo público), términos y medios. Traduce la referencia de Brain, resuelve
 * direcciones y dice qué editor usa cada contenido y si se puede tocar.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function kiju2_utf8( $s ) {
	return 1 === preg_match( '~~u', (string) $s );
}

class Kiju2_Objeto {
	/** Tipos públicos que no son páginas del cliente (plantillas de los maquetadores). */
	const TIPOS_FUERA = array( 'attachment', 'elementor_library', 'e-floating-buttons', 'et_pb_layout', 'et_header_layout', 'et_body_layout', 'et_footer_layout' );
	const EDITORES    = array( 'clasico', 'gutenberg', 'divi4', 'elementor' );

	public static function tipos() {
		return array_values( array_diff( array_filter( get_post_types( array( 'public' => true ) ), 'is_post_type_viewable' ), self::TIPOS_FUERA ) );
	}

	/** Referencia de Brain → array( 'tipo', 'id', 'post' | 'termino' ). Lanza kiju_no_objeto. */
	public static function abrir( $o ) {
		$otro = Kiju2_Estructura::abrir( $o );
		if ( $otro ) {
			return $otro;
		}
		$tipo = is_array( $o ) && isset( $o['tipo'] ) && is_string( $o['tipo'] ) ? $o['tipo'] : '';
		$id   = is_array( $o ) && isset( $o['id'] ) && is_scalar( $o['id'] ) ? intval( $o['id'] ) : 0;
		if ( $id > 0 && 'termino' === $tipo ) {
			$t = get_term( $id );
			if ( $t instanceof WP_Term && is_taxonomy_viewable( $t->taxonomy ) ) {
				return array( 'tipo' => 'termino', 'id' => $id, 'termino' => $t );
			}
		} elseif ( $id > 0 && in_array( $tipo, array( 'entrada', 'medio' ), true ) ) {
			clean_post_cache( $id );
			wp_cache_delete( $id, 'post_meta' );
			$p    = get_post( $id );
			$vale = 'medio' === $tipo ? array( 'attachment' ) : array_merge( self::tipos(), array( 'wp_navigation' ) );
			if ( $p && in_array( $p->post_type, $vale, true ) && ! in_array( $p->post_status, array( 'trash', 'auto-draft' ), true ) ) {
				return array( 'tipo' => $tipo, 'id' => $id, 'post' => $p );
			}
		}
		throw new Kiju2_Error( 'kiju_no_objeto', 'No existe ese contenido o no es público.' );
	}

	public static function referencia( $x ) {
		$otra = Kiju2_Estructura::referencia( $x );
		if ( false !== $otra ) {
			return $otra;
		}
		if ( $x instanceof WP_Term ) {
			return array( 'tipo' => 'termino', 'id' => $x->term_id, 'subtipo' => $x->taxonomy, 'idioma' => self::idioma( $x ) );
		}
		return array( 'tipo' => 'attachment' === $x->post_type ? 'medio' : 'entrada', 'id' => $x->ID, 'subtipo' => $x->post_type, 'idioma' => self::idioma( $x ) );
	}

	public static function idioma( $x ) {
		$l = '';
		if ( $x instanceof WP_Post && function_exists( 'pll_get_post_language' ) ) {
			$l = pll_get_post_language( $x->ID );
		} elseif ( $x instanceof WP_Term && function_exists( 'pll_get_term_language' ) ) {
			$l = pll_get_term_language( $x->term_id );
		} elseif ( $x instanceof WP_Post && defined( 'ICL_SITEPRESS_VERSION' ) ) {
			$d = apply_filters( 'wpml_post_language_details', null, $x->ID );
			$l = is_array( $d ) && isset( $d['language_code'] ) ? $d['language_code'] : '';
		}
		return $l ? (string) $l : substr( get_locale(), 0, 2 );
	}

	public static function idiomas() {
		if ( function_exists( 'pll_languages_list' ) ) {
			return array_values( (array) pll_languages_list() );
		}
		if ( defined( 'ICL_SITEPRESS_VERSION' ) ) {
			return array_keys( (array) apply_filters( 'wpml_active_languages', array() ) );
		}
		return array( substr( get_locale(), 0, 2 ) );
	}

	/** Editor de una entrada: los cuatro que se saben editar, «divi5» u otro maquetador (que se lee, pero no se toca). */
	public static function editor( $post ) {
		$c    = (string) $post->post_content;
		$data = get_post_meta( $post->ID, '_elementor_data', true );
		if ( 'builder' === get_post_meta( $post->ID, '_elementor_edit_mode', true ) && is_string( $data ) && 0 === strpos( ltrim( $data ), '[' ) ) {
			return 'elementor';
		}
		foreach ( array( '_fl_builder_enabled' => 'beaver', '_bricks_page_content_2' => 'bricks', 'ct_builder_shortcodes' => 'oxygen', '_breakdance_data' => 'breakdance' ) as $meta => $otro ) {
			if ( get_post_meta( $post->ID, $meta, true ) ) {
				return $otro;
			}
		}
		// «wp:divi/placeholder» es Divi 4 abierto con el editor de bloques: dentro siguen sus shortcodes.
		if ( preg_match( '~<!--\s+wp:divi/(?!placeholder[\s/])~', $c ) ) {
			return 'divi5';
		}
		if ( false !== strpos( $c, '[et_pb_section' ) ) {
			return 'divi4';
		}
		if ( false !== strpos( $c, '[vc_row' ) ) {
			return 'wpbakery';
		}
		return false !== strpos( $c, '<!-- wp:' ) ? 'gutenberg' : 'clasico';
	}

	/** Motivo por el que no se pueden tocar los textos, o null si se puede. */
	public static function impedimento( $post, $editor ) {
		if ( ! in_array( $editor, self::EDITORES, true ) ) {
			return 'editor_sin_soporte';
		}
		if ( 'elementor' === $editor && ! class_exists( '\Elementor\Plugin' ) ) {
			return 'elementor_inactivo';
		}
		if ( $post->ID && intval( get_option( 'page_for_posts' ) ) === $post->ID ) {
			return 'pagina_de_entradas';
		}
		return kiju2_utf8( $post->post_content ) ? null : 'codificacion';
	}

	public static function ficha( $post ) {
		$ed = self::editor( $post );
		return array( 'editor' => $ed, 'motivo' => self::impedimento( $post, $ed ) );
	}

	// --- Direcciones ---------------------------------------------------------------------------------------------------

	/** Camino de una URL de esta web, sin barra final. Null si es de otra web o no es una dirección. */
	public static function camino( $url ) {
		$url = trim( (string) $url );
		$p   = wp_parse_url( $url );
		if ( ! is_array( $p ) ) {
			return null;
		}
		$casa = wp_parse_url( home_url( '/' ) );
		if ( isset( $p['host'] ) ) {
			$h = array( preg_replace( '~^www\.~', '', strtolower( $p['host'] ) ), isset( $p['port'] ) ? $p['port'] : null );
			$c = array( preg_replace( '~^www\.~', '', strtolower( $casa['host'] ) ), isset( $casa['port'] ) ? $casa['port'] : null );
			if ( $h !== $c ) {
				return null;
			}
		} elseif ( '' === $url || '/' !== $url[0] ) {
			return null;
		}
		$camino = '/' . trim( rawurldecode( isset( $p['path'] ) ? $p['path'] : '/' ), '/' );
		return $camino . ( isset( $p['query'] ) && '' !== $p['query'] ? '?' . $p['query'] : '' );
	}

	/** Dirección completa de una ruta que empieza por «/». La ruta ya lleva la subcarpeta si WordPress vive en una: home_url() la repetiría. */
	public static function absoluta( $ruta ) {
		$casa = wp_parse_url( home_url( '/' ) );
		return $casa['scheme'] . '://' . $casa['host'] . ( isset( $casa['port'] ) ? ':' . $casa['port'] : '' ) . $ruta;
	}

	public static function resolver( $url ) {
		$out    = array( 'url' => is_scalar( $url ) ? (string) $url : '', 'objeto' => null, 'estado' => null, 'titulo' => null, 'editor' => null, 'editable' => false, 'motivo' => null );
		$camino = is_string( $url ) ? self::camino( $url ) : null;
		if ( null === $camino ) {
			$out['motivo'] = 'otra_web';
			return $out;
		}
		$x = self::buscar( $camino );
		if ( ! $x ) {
			$out['motivo'] = 'no_encontrada';
			return $out;
		}
		$ref = self::referencia( $x );
		if ( $x instanceof WP_Term ) {
			return array_merge( $out, array( 'objeto' => $ref, 'estado' => 'publish', 'titulo' => $x->name, 'motivo' => 'termino_solo_meta' ) );
		}
		$out['estado'] = $x->post_status;
		$out['titulo'] = Kiju2_Html::plano( $x->post_title );
		if ( 'attachment' === $x->post_type ) {
			return array_merge( $out, array( 'objeto' => $ref, 'motivo' => 'medio' ) );
		}
		if ( ! in_array( $x->post_type, self::tipos(), true ) ) {
			$out['motivo'] = 'tipo_no_publico';
			return $out;
		}
		$f = self::ficha( $x );
		return array_merge( $out, array( 'objeto' => $ref, 'editor' => $f['editor'], 'motivo' => $f['motivo'], 'editable' => null === $f['motivo'] ) );
	}

	private static function buscar( $camino ) {
		$raiz = rtrim( (string) wp_parse_url( home_url( '/' ), PHP_URL_PATH ), '/' );
		$rel  = '' !== $raiz && 0 === strpos( $camino, $raiz ) ? substr( $camino, strlen( $raiz ) ) : $camino;
		if ( '' === $rel || '/' === $rel ) {
			$id = 'page' === get_option( 'show_on_front' ) ? intval( get_option( 'page_on_front' ) ) : 0;
			return $id ? get_post( $id ) : null;
		}
		$partes = explode( '?', $rel, 2 );
		$q      = isset( $partes[1] ) ? '?' . $partes[1] : '';
		$id     = url_to_postid( home_url( trailingslashit( $partes[0] ) . $q ) );
		if ( ! $id ) {
			$id = url_to_postid( home_url( $partes[0] . $q ) );
		}
		if ( ! $id && preg_match( '~\.[a-z0-9]{2,5}$~i', $partes[0] ) ) {
			$id = attachment_url_to_postid( home_url( $partes[0] ) );
		}
		if ( $id ) {
			$p = get_post( $id );
			// url_to_postid() acepta variantes: la dirección buena tiene que ser esta misma (o una consulta tipo ?p=).
			return $p && ( '' !== $q || 'publish' !== $p->post_status || 'attachment' === $p->post_type || self::camino( get_permalink( $p ) ) === $camino ) ? $p : null;
		}
		return self::termino( ltrim( $partes[0], '/' ), isset( $partes[1] ) ? $partes[1] : '' );
	}

	/** Término por sus reglas de enlaces permanentes. */
	private static function termino( $rel, $consulta ) {
		global $wp_rewrite;
		$vars = array();
		if ( '' !== $rel ) {
			foreach ( (array) $wp_rewrite->wp_rewrite_rules() as $re => $q ) {
				if ( preg_match( "#^{$re}#", $rel, $m ) || preg_match( "#^{$re}#", $rel . '/', $m ) ) {
					parse_str( WP_MatchesMapRegex::apply( preg_replace( '~^index\.php\?~', '', $q ), $m ), $vars );
					break;
				}
			}
		} else {
			parse_str( $consulta, $vars );
		}
		if ( ! empty( $vars['paged'] ) || ! empty( $vars['feed'] ) ) {
			return null;
		}
		if ( ! empty( $vars['cat'] ) ) {
			$t = get_term( intval( $vars['cat'] ), 'category' );
			return $t instanceof WP_Term ? $t : null;
		}
		foreach ( get_taxonomies( array( 'public' => true ), 'objects' ) as $tax ) {
			if ( $tax->query_var && ! empty( $vars[ $tax->query_var ] ) && is_string( $vars[ $tax->query_var ] ) ) {
				$t = get_term_by( 'slug', basename( $vars[ $tax->query_var ] ), $tax->name );
				return $t instanceof WP_Term ? $t : null;
			}
		}
		return null;
	}

	public static function url( $x ) {
		if ( false !== Kiju2_Estructura::referencia( $x ) ) {
			return home_url( '/' ); // Un menú o una plantilla no tienen página propia: se ven en toda la web.
		}
		$u = $x instanceof WP_Term ? get_term_link( $x ) : ( 'attachment' === $x->post_type ? wp_get_attachment_url( $x->ID ) : get_permalink( $x ) );
		return is_string( $u ) ? $u : '';
	}

	// --- Valores que llegan de fuera ------------------------------------------------------------------------------------

	/** URL nueva permitida: https, de la propia web, mailto o tel. Devuelve la URL limpia o lanza kiju_valor. */
	public static function url_nueva( $u ) {
		$s    = is_string( $u ) ? trim( $u ) : '';
		$bien = '' !== $s && strlen( $s ) <= 2000 && ! preg_match( '~[\s"\'<>\\\\`\x00-\x20\x7F]~', $s );
		if ( $bien && ! preg_match( '~^(/(?!/)|#|mailto:[^/]|tel:[+0-9])~i', $s ) ) {
			$p    = wp_parse_url( $s );
			$bien = is_array( $p ) && ! empty( $p['host'] ) && isset( $p['scheme'] ) && ! isset( $p['user'] );
			if ( $bien && 'https' !== strtolower( $p['scheme'] ) ) {
				// Una web que todavía va por http solo puede enlazarse a sí misma.
				$casa = wp_parse_url( home_url( '/' ) );
				$bien = 'http' === strtolower( $p['scheme'] ) && 'http' === $casa['scheme'] && strtolower( $p['host'] ) === strtolower( $casa['host'] ) && ( isset( $p['port'] ) ? $p['port'] : null ) === ( isset( $casa['port'] ) ? $casa['port'] : null );
			}
		}
		if ( ! $bien ) {
			throw new Kiju2_Error( 'kiju_valor', 'Dirección no permitida: solo https, de la propia web, mailto o tel.' );
		}
		return str_replace( array( '[', ']' ), array( '%5B', '%5D' ), $s );
	}

	public static function atributo( $s ) {
		return str_replace( array( '"', "'", '<', '>' ), array( '&quot;', '&#039;', '&lt;', '&gt;' ), str_replace( '&', '&amp;', (string) $s ) );
	}

	/** Texto de una línea sin etiquetas (títulos, descripciones, alt). */
	public static function linea( $v, $max, $que ) {
		if ( ! is_string( $v ) ) {
			throw new Kiju2_Error( 'kiju_valor', "{$que}: tiene que ser texto." );
		}
		$s = preg_replace( '~<(script|style)\b.*?</\1\s*>~is', '', $v );
		$s = preg_replace( '~</?[a-zA-Z!][^>]*>~', '', (string) $s );
		$s = trim( (string) preg_replace( '~[\s\x00-\x1F\x7F]+~u', ' ', (string) $s ) );
		$n = function_exists( 'mb_strlen' ) ? mb_strlen( $s, 'UTF-8' ) : strlen( $s );
		if ( $n > $max ) {
			throw new Kiju2_Error( 'kiju_valor', "{$que}: demasiado largo (máximo {$max})." );
		}
		return $s;
	}
}
