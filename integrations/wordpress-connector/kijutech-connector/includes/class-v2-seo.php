<?php
/**
 * Título, descripción, canónica y noindex en el plugin SEO de la web (Yoast, Rank Math, SEOPress o AIOSEO) y, si no hay
 * ninguno, en metadatos propios que pinta el conector. También el bloque propio de datos estructurados.
 *
 * leer() devuelve lo GUARDADO en ese contenido (null = usa el valor por defecto del plugin) y lo RESUELTO, que es lo que ve
 * Google con las variables de plantilla ya sustituidas.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Seo {
	const CAMPOS = array( 'titulo', 'descripcion', 'canonical', 'noindex' );
	const CLAVES = array(
		'yoast'    => array( 'titulo' => '_yoast_wpseo_title', 'descripcion' => '_yoast_wpseo_metadesc', 'canonical' => '_yoast_wpseo_canonical', 'noindex' => '_yoast_wpseo_meta-robots-noindex' ),
		'rankmath' => array( 'titulo' => 'rank_math_title', 'descripcion' => 'rank_math_description', 'canonical' => 'rank_math_canonical_url', 'noindex' => 'rank_math_robots' ),
		'seopress' => array( 'titulo' => '_seopress_titles_title', 'descripcion' => '_seopress_titles_desc', 'canonical' => '_seopress_robots_canonical', 'noindex' => '_seopress_robots_index' ),
		'conector' => array( 'titulo' => '_kiju_titulo', 'descripcion' => '_kiju_descripcion', 'canonical' => '_kiju_canonical', 'noindex' => '_kiju_noindex' ),
	);
	const JSONLD = '_kiju_jsonld';

	public static function activos() {
		$out = array();
		if ( defined( 'WPSEO_VERSION' ) ) {
			$out[] = 'yoast';
		}
		if ( self::rankmath() ) {
			$out[] = 'rankmath';
		}
		if ( defined( 'SEOPRESS_VERSION' ) ) {
			$out[] = 'seopress';
		}
		if ( defined( 'AIOSEO_VERSION' ) ) {
			$out[] = 'aioseo';
		}
		return $out;
	}

	/** Rank Math sin terminar de configurar está activo pero no pinta nada en la web: entonces no cuenta. */
	public static function rankmath() {
		if ( ! defined( 'RANK_MATH_VERSION' ) || ! class_exists( '\RankMath\Helper' ) ) {
			return false;
		}
		try {
			return ! \RankMath\Helper::is_invalid_registration();
		} catch ( \Throwable $e ) {
			return true;
		}
	}

	public static function fuente() {
		$a = self::activos();
		return $a ? $a[0] : 'conector';
	}

	private static function id( $x ) {
		return $x instanceof WP_Term ? $x->term_id : $x->ID;
	}

	private static function clase( $x ) {
		return $x instanceof WP_Term ? 'term' : 'post';
	}

	// --- Guardado ----------------------------------------------------------------------------------------------------------

	public static function guardado( $x, $fuente ) {
		$out = array( 'titulo' => null, 'descripcion' => null, 'canonical' => null, 'noindex' => null );
		if ( 'aioseo' === $fuente ) {
			if ( $x instanceof WP_Term ) {
				throw new Kiju2_Error( 'kiju_sin_capacidad', 'AIOSEO gratuito no guarda metadatos en categorías.' );
			}
			$p                  = \AIOSEO\Plugin\Common\Models\Post::getPost( $x->ID );
			$out['titulo']      = self::nulo( $p->title );
			$out['descripcion'] = self::nulo( $p->description );
			$out['canonical']   = self::nulo( $p->canonical_url );
			$out['noindex']     = $p->exists() && ! $p->robots_default ? (bool) $p->robots_noindex : null;
			return $out;
		}
		if ( 'yoast' === $fuente && $x instanceof WP_Term ) {
			$m                  = (array) WPSEO_Taxonomy_Meta::get_term_meta( $x->term_id, $x->taxonomy );
			$out['titulo']      = self::nulo( isset( $m['wpseo_title'] ) ? $m['wpseo_title'] : null );
			$out['descripcion'] = self::nulo( isset( $m['wpseo_desc'] ) ? $m['wpseo_desc'] : null );
			$out['canonical']   = self::nulo( isset( $m['wpseo_canonical'] ) ? $m['wpseo_canonical'] : null );
			$ni                 = isset( $m['wpseo_noindex'] ) ? $m['wpseo_noindex'] : 'default';
			$out['noindex']     = 'noindex' === $ni ? true : ( 'index' === $ni ? false : null );
			return $out;
		}
		foreach ( self::CLAVES[ $fuente ] as $campo => $clave ) {
			$v = get_metadata( self::clase( $x ), self::id( $x ), $clave, true );
			if ( 'noindex' !== $campo ) {
				$out[ $campo ] = self::nulo( $v );
			} elseif ( 'rankmath' === $fuente ) {
				$v              = is_array( $v ) ? $v : array();
				$out['noindex'] = in_array( 'noindex', $v, true ) ? true : ( in_array( 'index', $v, true ) ? false : null );
			} elseif ( 'yoast' === $fuente ) {
				$out['noindex'] = '1' === (string) $v ? true : ( '2' === (string) $v ? false : null );
			} else {
				$out['noindex'] = in_array( $v, array( 'yes', '1' ), true ) ? true : null;
			}
		}
		return $out;
	}

	private static function nulo( $v ) {
		return is_string( $v ) && '' !== $v ? $v : null;
	}

	/** Escribe solo los campos dados (null = volver al valor por defecto) y comprueba que han quedado así. */
	public static function escribir( $x, $fuente, $valores ) {
		$habia = self::guardado( $x, $fuente );
		if ( 'aioseo' === $fuente ) {
			$p      = \AIOSEO\Plugin\Common\Models\Post::getPost( $x->ID );
			$cambia = array();
			foreach ( array( 'titulo' => 'title', 'descripcion' => 'description', 'canonical' => 'canonical_url' ) as $c => $col ) {
				if ( array_key_exists( $c, $valores ) ) {
					$p->$col        = $valores[ $c ];
					$cambia[ $col ] = $valores[ $c ];
				}
			}
			if ( array_key_exists( 'noindex', $valores ) ) {
				$p->robots_default = null === $valores['noindex'];
				$p->robots_noindex = true === $valores['noindex'];
			}
			$p->save();
			if ( $cambia ) {
				\AIOSEO\Plugin\Common\Models\Post::updatePostMeta( $x->ID, $cambia );
			}
			do_action( 'aioseo_insert_post', $x->ID );
		} elseif ( 'yoast' === $fuente && $x instanceof WP_Term ) {
			// Yoast borra lo que no se le pasa: se parte de todo lo que ya había.
			$m   = (array) WPSEO_Taxonomy_Meta::get_term_meta( $x->term_id, $x->taxonomy );
			$nom = array( 'titulo' => 'wpseo_title', 'descripcion' => 'wpseo_desc', 'canonical' => 'wpseo_canonical' );
			foreach ( $valores as $c => $v ) {
				if ( 'noindex' === $c ) {
					$m['wpseo_noindex'] = null === $v ? 'default' : ( $v ? 'noindex' : 'index' );
				} else {
					$m[ $nom[ $c ] ] = (string) $v;
				}
			}
			WPSEO_Taxonomy_Meta::set_values( $x->term_id, $x->taxonomy, $m );
		} else {
			foreach ( $valores as $c => $v ) {
				self::meta( $x, $fuente, $c, $v );
			}
		}
		if ( 'yoast' === $fuente ) {
			self::indexable( $x );
		}
		$queda = self::guardado( $x, $fuente );
		foreach ( array_merge( $habia, $valores ) as $c => $v ) {
			$no_distingue = 'noindex' === $c && false === $v && null === $queda[ $c ] && in_array( $fuente, array( 'seopress', 'conector' ), true );
			if ( $queda[ $c ] !== $v && ! $no_distingue ) {
				throw new Kiju2_Error( 'kiju_guardado_distinto', 'El plugin SEO guardó otro valor: se ha dejado como estaba.', array(), "{$fuente}.{$c}" );
			}
		}
	}

	private static function meta( $x, $fuente, $campo, $v ) {
		$clave = self::CLAVES[ $fuente ][ $campo ];
		$t     = self::clase( $x );
		$id    = self::id( $x );
		if ( 'noindex' === $campo ) {
			if ( 'rankmath' === $fuente ) {
				$r = get_metadata( $t, $id, $clave, true );
				$r = array_values( array_diff( is_array( $r ) ? $r : array(), array( 'index', 'noindex' ) ) );
				if ( null !== $v ) {
					array_unshift( $r, $v ? 'noindex' : 'index' );
				}
				$v = $r ? $r : null;
			} elseif ( 'yoast' === $fuente ) {
				$v = null === $v ? null : ( $v ? '1' : '2' );
			} else {
				$v = $v ? ( 'seopress' === $fuente ? 'yes' : '1' ) : null;
			}
		}
		if ( null === $v ) {
			delete_metadata( $t, $id, $clave );
		} else {
			update_metadata( $t, $id, $clave, wp_slash( $v ) );
		}
	}

	/** Yoast pinta la página desde su tabla de indexables: se rehace el de este contenido en el momento. */
	private static function indexable( $x ) {
		try {
			$t    = self::clase( $x );
			$id   = self::id( $x );
			$repo = YoastSEO()->classes->get( \Yoast\WP\SEO\Repositories\Indexable_Repository::class );
			$hay  = $repo->find_by_id_and_type( $id, $t, false );
			YoastSEO()->classes->get( \Yoast\WP\SEO\Builders\Indexable_Builder::class )->build_for_id_and_type( $id, $t, $hay );
		} catch ( \Throwable $e ) {
			global $wpdb;
			// Sin su API, se borra la fila: Yoast la vuelve a crear al pintar la página.
			$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->prefix}yoast_indexable WHERE object_id = %d AND object_type = %s", self::id( $x ), self::clase( $x ) ) );
		}
	}

	// --- Resuelto ----------------------------------------------------------------------------------------------------------

	public static function leer( $x ) {
		$fuente = self::fuente();
		$g      = self::guardado( $x, $fuente );
		$r      = array( 'titulo' => $g['titulo'], 'descripcion' => $g['descripcion'], 'canonical' => $g['canonical'], 'noindex' => true === $g['noindex'] );
		$previo = isset( $GLOBALS['post'] ) ? $GLOBALS['post'] : null;
		ob_start();
		try {
			$r = array_merge( $r, self::resuelto( $x, $fuente, $g ) );
		} catch ( \Throwable $e ) {
			unset( $e ); // Si la API del plugin cambia, queda lo guardado.
		}
		ob_end_clean();
		$GLOBALS['post'] = $previo; // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited
		if ( $g['canonical'] ) {
			$r['canonical'] = $g['canonical']; // Con noindex, algunos plugins no la pintan, pero está puesta.
		}
		foreach ( array( 'titulo', 'descripcion' ) as $c ) {
			$r[ $c ] = is_string( $r[ $c ] ) && '' !== trim( $r[ $c ] ) ? Kiju2_Html::plano( $r[ $c ] ) : null;
		}
		if ( ! $r['titulo'] ) {
			$r['titulo'] = self::titulo_wp( $x );
		}
		if ( ! $r['canonical'] ) {
			$r['canonical'] = Kiju2_Objeto::url( $x );
		}
		$r['noindex']  = (bool) $r['noindex'] || ! get_option( 'blog_public' );
		$r['fuente']   = $fuente;
		$r['guardado'] = $g;
		$r['hash']     = self::hash( $fuente, $g );
		return $r;
	}

	public static function hash( $fuente, $g ) {
		return Kiju2_Html::hash( wp_json_encode( array( $fuente, $g ) ) );
	}

	private static function resuelto( $x, $fuente, $g ) {
		$post = $x instanceof WP_Post;
		if ( 'yoast' === $fuente ) {
			$m = $post ? YoastSEO()->meta->for_post( $x->ID ) : YoastSEO()->meta->for_term( $x->term_id );
			return $m ? array( 'titulo' => $m->title, 'descripcion' => $m->description, 'canonical' => $m->canonical, 'noindex' => isset( $m->robots['index'] ) && 'noindex' === $m->robots['index'] ) : array();
		}
		if ( 'rankmath' === $fuente ) {
			if ( $post && class_exists( '\RankMath\Paper\Singular' ) && method_exists( '\RankMath\Paper\Singular', 'get_seo_meta' ) ) {
				$m = ( new \RankMath\Paper\Singular() )->get_seo_meta( $x->ID );
				return array( 'titulo' => $m['title'], 'descripcion' => $m['description'], 'canonical' => $m['canonical'], 'noindex' => in_array( 'noindex', $m['robots'], true ) );
			}
			rank_math()->variables->setup();
			$base = $post ? "titles.pt_{$x->post_type}_" : "titles.tax_{$x->taxonomy}_";
			$tit  = $g['titulo'] ? $g['titulo'] : \RankMath\Helper::get_settings( $base . 'title' );
			$des  = $g['descripcion'] ? $g['descripcion'] : \RankMath\Helper::get_settings( $base . 'description' );
			return array( 'titulo' => \RankMath\Helper::replace_vars( (string) $tit, $x ), 'descripcion' => \RankMath\Helper::replace_vars( (string) $des, $x ) );
		}
		if ( 'seopress' === $fuente ) {
			$s   = seopress_get_service( 'ContextPage' );
			$ctx = $post ? $s->buildContextWithCurrentId( $x->ID )->getContext() : $s->buildContextWithCurrentId( $x->term_id, array( 'type' => 'term', 'taxonomy' => $x->taxonomy ) )->getContext();
			if ( ! $post ) {
				$ctx['post']    = null;
				$ctx['term_id'] = $x->term_id;
			}
			$out = array( 'titulo' => seopress_get_service( 'TitleMeta' )->getValue( $ctx ), 'descripcion' => seopress_get_service( 'DescriptionMeta' )->getValue( $ctx ) );
			return $out;
		}
		if ( 'aioseo' === $fuente && $post ) {
			return array( 'titulo' => aioseo()->meta->title->getPostTitle( $x ), 'descripcion' => aioseo()->meta->description->getPostDescription( $x ) );
		}
		return array();
	}

	private static function titulo_wp( $x ) {
		$sep = apply_filters( 'document_title_separator', '-' );
		if ( $x instanceof WP_Post && 'page' === get_option( 'show_on_front' ) && intval( get_option( 'page_on_front' ) ) === $x->ID ) {
			$p = array( get_bloginfo( 'name', 'display' ), get_bloginfo( 'description', 'display' ) );
		} else {
			$p = array( $x instanceof WP_Term ? $x->name : $x->post_title, get_bloginfo( 'name', 'display' ) );
		}
		return Kiju2_Html::plano( wptexturize( implode( " {$sep} ", array_filter( $p ) ) ) );
	}

	// --- Operaciones -------------------------------------------------------------------------------------------------------

	/** Valida la operación «meta» y devuelve array( fuente, antes, despues ) con solo los campos que cambian. */
	public static function planificar( $x, $op ) {
		if ( count( self::activos() ) > 1 ) {
			throw new Kiju2_Error( 'kiju_sin_capacidad', 'Hay dos plugins SEO activos a la vez: no se sabe cuál manda.' );
		}
		$fuente = self::fuente();
		$g      = self::guardado( $x, $fuente );
		if ( ! isset( $op['hash'] ) || ! is_string( $op['hash'] ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Falta el hash de los metadatos.' );
		}
		if ( ! hash_equals( self::hash( $fuente, $g ), $op['hash'] ) ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'El título o la descripción han cambiado desde que se leyeron.' );
		}
		$n = array();
		foreach ( array( 'titulo' => array( 300, 'Título' ), 'descripcion' => array( 1000, 'Descripción' ) ) as $c => $l ) {
			if ( array_key_exists( $c, $op ) ) {
				$n[ $c ] = null === $op[ $c ] ? null : self::nulo( Kiju2_Objeto::linea( $op[ $c ], $l[0], $l[1] ) );
			}
		}
		if ( array_key_exists( 'canonical', $op ) ) {
			$c = null === $op['canonical'] || '' === $op['canonical'] ? null : Kiju2_Objeto::url_nueva( $op['canonical'] );
			if ( null !== $c && ! preg_match( '~^(https?://|/)~i', $c ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'La canónica tiene que ser una página.' );
			}
			$n['canonical'] = null !== $c && '/' === $c[0] ? Kiju2_Objeto::absoluta( $c ) : $c;
		}
		if ( array_key_exists( 'noindex', $op ) ) {
			if ( null !== $op['noindex'] && ! is_bool( $op['noindex'] ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'noindex es verdadero, falso o nulo.' );
			}
			$n['noindex'] = $op['noindex'];
		}
		$antes = array();
		foreach ( $n as $c => $v ) {
			if ( $g[ $c ] === $v ) {
				unset( $n[ $c ] );
			} else {
				$antes[ $c ] = $g[ $c ];
			}
		}
		if ( ! $n ) {
			throw new Kiju2_Error( 'kiju_valor', 'Los metadatos nuevos son iguales que los actuales.' );
		}
		return array( $fuente, $antes, $n );
	}

	public static function jsonld_valido( $v ) {
		if ( null === $v ) {
			return null;
		}
		$json = is_array( $v ) ? wp_json_encode( $v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG ) : false;
		if ( ! $json || strlen( $json ) > 60000 || empty( $v['@context'] ) || ( empty( $v['@type'] ) && empty( $v['@graph'] ) ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Los datos estructurados tienen que ser un objeto con @context y @type (o @graph).' );
		}
		return $json;
	}

	public static function jsonld( $x ) {
		return self::nulo( get_metadata( self::clase( $x ), self::id( $x ), self::JSONLD, true ) );
	}

	public static function poner_jsonld( $x, $json ) {
		if ( null === $json ) {
			delete_metadata( self::clase( $x ), self::id( $x ), self::JSONLD );
		} else {
			update_metadata( self::clase( $x ), self::id( $x ), self::JSONLD, wp_slash( $json ) );
		}
		if ( self::jsonld( $x ) !== $json ) {
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'Los datos estructurados no se han guardado bien.', array(), self::JSONLD );
		}
	}

	// --- En la página ------------------------------------------------------------------------------------------------------

	private static function actual() {
		$x = is_singular() || is_tax() || is_category() || is_tag() || is_home() ? get_queried_object() : null;
		return $x instanceof WP_Post || $x instanceof WP_Term ? $x : null;
	}

	public static function enganchar() {
		add_action( 'wp_head', array( __CLASS__, 'pintar_jsonld' ), 20 );
		if ( self::activos() ) {
			return;
		}
		add_filter( 'pre_get_document_title', array( __CLASS__, 'filtro_titulo' ), 20 );
		add_filter( 'get_canonical_url', array( __CLASS__, 'filtro_canonical' ), 20, 2 );
		add_filter( 'wp_robots', array( __CLASS__, 'filtro_robots' ), 20 );
		add_action( 'wp_head', array( __CLASS__, 'pintar_meta' ), 1 );
	}

	public static function filtro_titulo( $t ) {
		$x = self::actual();
		$v = $x ? self::guardado( $x, 'conector' )['titulo'] : null;
		return null === $v ? $t : esc_html( $v );
	}

	public static function filtro_canonical( $url, $post ) {
		$v = self::guardado( $post, 'conector' )['canonical'];
		return null === $v ? $url : $v;
	}

	public static function filtro_robots( $r ) {
		$x = self::actual();
		if ( $x && true === self::guardado( $x, 'conector' )['noindex'] ) {
			unset( $r['index'] );
			$r['noindex'] = true;
			$r['follow']  = true;
		}
		return $r;
	}

	public static function pintar_meta() {
		$x = self::actual();
		if ( ! $x ) {
			return;
		}
		$g = self::guardado( $x, 'conector' );
		if ( null !== $g['descripcion'] ) {
			echo '<meta name="description" content="' . esc_attr( $g['descripcion'] ) . "\" />\n";
		}
		if ( null !== $g['canonical'] && $x instanceof WP_Term ) {
			echo '<link rel="canonical" href="' . esc_url( $g['canonical'] ) . "\" />\n";
		}
	}

	public static function pintar_jsonld() {
		$x = self::actual();
		$j = $x ? self::jsonld( $x ) : null;
		if ( $j && is_array( json_decode( $j, true ) ) ) {
			// Guardado con JSON_HEX_TAG: no puede cerrar la etiqueta script.
			echo '<script type="application/ld+json" class="kijutech-datos">' . str_replace( '<', '\u003C', $j ) . "</script>\n"; // phpcs:ignore WordPress.Security.EscapeOutput
		}
	}
}
