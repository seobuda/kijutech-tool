<?php
/**
 * Operaciones 2.1 que cambian un valor de un contenido (carga de una imagen, precarga, hreflang, textos de una categoría o de
 * un producto, categorías de una entrada). Kiju2_Operar las lleva junto a las demás (ver Kiju2_Operar::MAS).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Valores {
	const METAS = array( 'precarga' => '_kiju_precarga', 'hreflang' => '_kiju_hreflang', 'imagen.carga' => '_kiju_carga' );
	const HTML  = array(
		'p' => array(), 'br' => array(), 'h2' => array(), 'h3' => array(), 'h4' => array(), 'ul' => array(), 'ol' => array(), 'li' => array(),
		'strong' => array(), 'b' => array(), 'em' => array(), 'i' => array(), 'blockquote' => array(), 'span' => array(),
		'table' => array(), 'thead' => array(), 'tbody' => array(), 'tr' => array(), 'th' => array(), 'td' => array(),
		'a' => array( 'href' => true, 'title' => true, 'target' => true, 'rel' => true ),
	);

	public static function hash( $v ) {
		return Kiju2_Html::hash( wp_json_encode( $v ) );
	}

	private static function pedir_hash( $op, $v ) {
		Kiju2_Textos::pedir_hash( $op, self::hash( $v ) );
	}

	private static function x( $obj ) {
		return isset( $obj['termino'] ) ? $obj['termino'] : $obj['post'];
	}

	// --- Lectura ---------------------------------------------------------------------------------------------------------------

	public static function hash_termino( $t ) {
		return self::hash( self::leer( 'termino.campos', array( 'name', 'description' ), $t ) );
	}

	private static function clase( $x ) {
		return $x instanceof WP_Term ? array( 'term', $x->term_id ) : array( 'post', $x->ID );
	}

	private static function meta( $op, $x ) {
		list( $t, $id ) = self::clase( $x );
		$v              = get_metadata( $t, $id, self::METAS[ $op ], true );
		$v              = is_string( $v ) && '' !== $v ? json_decode( $v, true ) : null;
		return is_array( $v ) && $v ? $v : null;
	}

	private static function columnas( $x ) {
		global $wpdb;
		return $x instanceof WP_Term
			? $wpdb->get_row( $wpdb->prepare( "SELECT t.name, t.slug, t.term_group, tt.description, tt.parent, tt.count FROM {$wpdb->terms} t JOIN {$wpdb->term_taxonomy} tt ON tt.term_id = t.term_id WHERE t.term_id = %d AND tt.taxonomy = %s", $x->term_id, $x->taxonomy ), ARRAY_A )
			: Kiju2_Guardar::fila( $x->ID );
	}

	/** Valor guardado ahora. $donde: clave de la imagen, taxonomía o columnas, según la operación. */
	public static function leer( $op, $donde, $x ) {
		if ( 'imagen.carga' === $op ) {
			$m = self::cargas( $x->ID );
			return isset( $m[ $donde ] ) ? $m[ $donde ] : null;
		}
		if ( isset( self::METAS[ $op ] ) ) {
			return self::meta( $op, $x );
		}
		if ( 'contenido.terminos' === $op ) {
			$ids = wp_get_object_terms( $x->ID, $donde, array( 'fields' => 'ids', 'orderby' => 'term_id' ) );
			$ids = is_wp_error( $ids ) ? array() : array_map( 'intval', $ids );
			sort( $ids );
			return $ids;
		}
		return array_map( 'strval', array_intersect_key( (array) self::columnas( $x ), array_flip( $donde ) ) );
	}

	public static function cargas( $id ) {
		return (array) self::meta( 'imagen.carga', get_post( $id ) );
	}

	/** La misma imagen en cualquiera de sus tamaños: dominio (si es de fuera) y ruta, sin medidas. */
	public static function clave_imagen( $src ) {
		$p = 0 === stripos( $src, 'data:' ) ? null : wp_parse_url( trim( $src ) );
		if ( ! is_array( $p ) || empty( $p['path'] ) ) {
			return null;
		}
		$ruta = preg_replace( '~(-scaled)?(-\d+x\d+)?(\.[a-z0-9]+)$~i', '$3', rawurldecode( $p['path'] ) );
		return ( null === Kiju2_Objeto::camino( $src ) && isset( $p['host'] ) ? strtolower( $p['host'] ) : '' ) . $ruta;
	}

	/** ref de cada imagen de la página → clave con la que se reconoce al pintarla. */
	private static function claves( $doc ) {
		$out    = array();
		$vistas = array();
		foreach ( $doc->imagenes() as $im ) {
			$c = self::clave_imagen( $im['src'] );
			if ( null !== $c ) {
				$n                 = isset( $vistas[ $c ] ) ? $vistas[ $c ] + 1 : 0;
				$vistas[ $c ]      = $n;
				$out[ $im['ref'] ] = array( "{$c}|{$n}", $im );
			}
		}
		return $out;
	}

	public static function cargas_por_ref( $post ) {
		$m   = self::cargas( $post->ID );
		$out = array();
		foreach ( $m ? self::claves( new Kiju2_Documento( $post ) ) : array() as $ref => $c ) {
			if ( isset( $m[ $c[0] ] ) ) {
				$out[] = array( 'ref' => $ref ) + $m[ $c[0] ];
			}
		}
		return $out;
	}

	public static function taxonomias( $post ) {
		$out = array();
		foreach ( get_object_taxonomies( $post->post_type, 'objects' ) as $t ) {
			if ( $t->public && $t->show_ui && 'post_format' !== $t->name ) {
				$out[] = $t->name;
			}
		}
		return $out;
	}

	// --- Planificar ------------------------------------------------------------------------------------------------------------

	private static function cambio( $op, $donde, $antes, $despues, $ver_antes, $ver_despues ) {
		if ( $antes === $despues ) {
			throw new Kiju2_Error( 'kiju_valor', 'El valor nuevo es igual que el actual.' );
		}
		return array(
			'antes'   => $ver_antes,
			'despues' => $ver_despues,
			'toca'    => array_map(
				function ( $x ) use ( $op ) {
					return "{$op}:{$x}";
				},
				is_array( $donde ) ? $donde : array( (string) $donde )
			),
			'mas'     => array( 'clase' => __CLASS__, 'op' => $op, 'donde' => $donde, 'antes' => $antes, 'despues' => $despues ),
		);
	}

	public static function planificar( $obj, $op ) {
		$n       = $op['op'];
		$x       = self::x( $obj );
		$entrada = 'entrada' === $obj['tipo'];
		$termino = 'termino' === $obj['tipo'];
		if ( 'termino.campos' === $n ? ! $termino : ! $entrada && ! ( $termino && in_array( $n, array( 'precarga', 'hreflang' ), true ) ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Esa operación no se puede hacer con este tipo de contenido.' );
		}
		switch ( $n ) {
			case 'imagen.carga':
				return self::carga( $op, $x );
			case 'precarga':
				return self::precarga( $op, $x );
			case 'hreflang':
				return self::hreflang( $op, $x );
			case 'termino.campos':
				return self::termino( $op, $x );
			case 'contenido.terminos':
				return self::terminos( $op, $x );
		}
		return self::producto( $op, $x );
	}

	/** Dos operaciones de la misma petición no pueden escribir en la misma columna: la segunda se comería a la primera. */
	public static function compatibles( $cambios ) {
		$cols  = array();
		$texto = false;
		foreach ( $cambios as $c ) {
			if ( isset( $c['mas']['op'] ) && 'producto.campos' === $c['mas']['op'] ) {
				$cols = array_merge( $cols, $c['mas']['donde'] );
			}
			$cols  = array_merge( $cols, isset( $c['columnas'] ) ? array_keys( $c['columnas'][1] ) : array() );
			$texto = $texto || ( isset( $c['region'] ) && 'c' === $c['region'][0] );
		}
		if ( count( array_unique( $cols ) ) < count( $cols ) || ( $texto && in_array( 'post_content', $cols, true ) ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Dos operaciones de la misma petición cambian lo mismo.' );
		}
	}

	private static function carga( $op, $x ) {
		$c = isset( $op['carga'] ) ? $op['carga'] : null;
		$p = isset( $op['prioridad'] ) ? $op['prioridad'] : null;
		if ( ! in_array( $c, array( 'diferida', 'normal' ), true ) || ! in_array( $p, array( 'alta', null ), true ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'La carga es diferida o normal, y la prioridad, alta o nada.' );
		}
		if ( 'diferida' === $c && $p ) {
			throw new Kiju2_Error( 'kiju_valor', 'Una imagen con carga diferida no puede tener prioridad alta.' );
		}
		$ref    = isset( $op['ref'] ) && is_string( $op['ref'] ) ? $op['ref'] : '';
		$claves = self::claves( new Kiju2_Documento( $x ) );
		if ( ! isset( $claves[ $ref ] ) ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'Esa imagen ya no está en la página.' );
		}
		list( $clave, $im ) = $claves[ $ref ];
		Kiju2_Textos::pedir_hash( $op, $im['hash'] );
		$antes = self::leer( 'imagen.carga', $clave, $x );
		$nuevo = array( 'carga' => $c, 'prioridad' => $p );
		return self::cambio( 'imagen.carga', $clave, $antes, $nuevo, $antes, $nuevo );
	}

	private static function precarga( $op, $x ) {
		$antes = self::leer( 'precarga', null, $x );
		self::pedir_hash( $op, $antes );
		if ( ! array_key_exists( 'url', $op ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Falta «url» (o null para quitarla).' );
		}
		$nuevo = null;
		if ( null !== $op['url'] ) {
			$u = Kiju2_Objeto::url_nueva( $op['url'] );
			$c = Kiju2_Objeto::camino( $u );
			if ( null === $c || ! preg_match( '~\.(jpe?g|png|webp|avif|gif|svg)(\?|$)~i', $c ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Solo se precarga una imagen de la propia web.' );
			}
			$u     = '/' === $u[0] ? Kiju2_Objeto::absoluta( $u ) : $u;
			$medio = null;
			// Solo si la página la pinta con <img>: una imagen de fondo no elige tamaño.
			foreach ( $x instanceof WP_Post ? ( new Kiju2_Documento( $x ) )->imagenes() : array() as $im ) {
				if ( $im['medio_id'] && self::clave_imagen( $im['src'] ) === self::clave_imagen( $u ) ) {
					$medio = intval( $im['medio_id'] );
				}
			}
			$nuevo = array( 'url' => $u, 'medio' => $medio );
		}
		return self::cambio( 'precarga', null, $antes, $nuevo, $antes ? $antes['url'] : null, $nuevo ? $nuevo['url'] : null );
	}

	private static function hreflang( $op, $x ) {
		$antes = self::leer( 'hreflang', null, $x );
		self::pedir_hash( $op, $antes );
		$l = array_key_exists( 'idiomas', $op ) ? $op['idiomas'] : false;
		if ( null !== $l && ( ! is_array( $l ) || ! $l || count( $l ) > 60 ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Faltan los idiomas (o null para quitarlos).' );
		}
		$nuevo = array();
		$yo    = Kiju2_Objeto::url( $x );
		$estoy = false;
		foreach ( (array) $l as $i ) {
			$c = is_array( $i ) && isset( $i['codigo'] ) && is_string( $i['codigo'] ) ? $i['codigo'] : '';
			if ( ! preg_match( '~^(x-default|[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?)$~', $c ) || isset( $nuevo[ $c ] ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Código de idioma no válido o repetido: es, es-MX, x-default…' );
			}
			$u = Kiju2_Objeto::url_nueva( isset( $i['url'] ) ? $i['url'] : null );
			if ( ! preg_match( '~^(https?://|/)~i', $u ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Cada idioma lleva la dirección de una página.' );
			}
			$u           = '/' === $u[0] ? Kiju2_Objeto::absoluta( $u ) : $u;
			$estoy       = $estoy || ( 'x-default' !== $c && Kiju2_Objeto::camino( $u ) === Kiju2_Objeto::camino( $yo ) );
			$nuevo[ $c ] = array( 'codigo' => $c, 'url' => $u );
		}
		if ( $nuevo && ! $estoy ) {
			// Google ignora el grupo si la página no se nombra a sí misma.
			$mio = Kiju2_Objeto::idioma( $x );
			if ( isset( $nuevo[ $mio ] ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Falta la propia página entre los idiomas, y su idioma lo usa otra dirección.' );
			}
			$nuevo = array( $mio => array( 'codigo' => $mio, 'url' => $yo ) ) + $nuevo;
		}
		$nuevo = $nuevo ? array_values( $nuevo ) : null;
		return self::cambio( 'hreflang', null, $antes, $nuevo, $antes, $nuevo );
	}

	private static function termino( $op, $x ) {
		self::pedir_hash( $op, self::leer( 'termino.campos', array( 'name', 'description' ), $x ) );
		$c     = self::columnas( $x );
		$nuevo = array();
		if ( isset( $op['nombre'] ) ) {
			$n = Kiju2_Objeto::linea( $op['nombre'], 200, 'Nombre' );
			if ( '' === $n ) {
				throw new Kiju2_Error( 'kiju_valor', 'El nombre no puede quedarse vacío.' );
			}
			$nuevo['name'] = _wp_specialchars( $n ); // Así lo guarda WordPress.
		}
		if ( array_key_exists( 'descripcion', $op ) ) {
			$nuevo['description'] = self::html( $op['descripcion'], $c['description'] );
		}
		return self::cambio_columnas( 'termino.campos', $c, $nuevo, array( 'name' => 'nombre', 'description' => 'descripcion' ) );
	}

	private static function producto( $op, $x ) {
		if ( 'product' !== $x->post_type ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Eso solo se puede hacer con un producto.' );
		}
		self::pedir_hash( $op, self::leer( 'producto.campos', array( 'post_content', 'post_excerpt' ), $x ) );
		$c     = self::columnas( $x );
		$nuevo = array();
		if ( array_key_exists( 'descripcion', $op ) ) {
			if ( ! in_array( Kiju2_Objeto::editor( $x ), array( 'clasico', 'gutenberg' ), true ) ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'La descripción de este producto está hecha con un maquetador: se cambia texto a texto.' );
			}
			$nuevo['post_content'] = self::html( $op['descripcion'], $c['post_content'] );
		}
		if ( array_key_exists( 'descripcion_corta', $op ) ) {
			$nuevo['post_excerpt'] = self::html( $op['descripcion_corta'], $c['post_excerpt'] );
		}
		return self::cambio_columnas( 'producto.campos', $c, $nuevo, array( 'post_content' => 'descripcion', 'post_excerpt' => 'descripcion_corta' ) );
	}

	private static function cambio_columnas( $op, $ahora, $nuevo, $nombres ) {
		$antes = array();
		$ver   = array( array(), array() );
		foreach ( $nombres as $col => $nombre ) {
			if ( isset( $nuevo[ $col ] ) && $nuevo[ $col ] !== (string) $ahora[ $col ] ) {
				$antes[ $col ]     = (string) $ahora[ $col ];
				$ver[0][ $nombre ] = $antes[ $col ];
				$ver[1][ $nombre ] = $nuevo[ $col ];
			}
		}
		return self::cambio( $op, array_keys( $antes ), $antes, array_intersect_key( array_merge( $antes, $nuevo ), $antes ), $ver[0], $ver[1] );
	}

	private static function terminos( $op, $x ) {
		$tax = isset( $op['taxonomia'] ) && is_string( $op['taxonomia'] ) ? $op['taxonomia'] : '';
		if ( ! in_array( $tax, self::taxonomias( $x ), true ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Ese contenido no tiene esa clase de categorías.' );
		}
		$antes = self::leer( 'contenido.terminos', $tax, $x );
		self::pedir_hash( $op, $antes );
		$l = isset( $op['terminos'] ) && is_array( $op['terminos'] ) ? $op['terminos'] : null;
		if ( null === $l || count( $l ) > 100 || ( ! $l && 'category' === $tax ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Faltan las categorías.' );
		}
		$nuevo = array();
		foreach ( $l as $id ) {
			$t = is_scalar( $id ) ? get_term( intval( $id ), $tax ) : null;
			if ( ! $t instanceof WP_Term ) {
				throw new Kiju2_Error( 'kiju_valor', 'Alguna categoría no existe.' );
			}
			$nuevo[ $t->term_id ] = $t->name;
		}
		ksort( $nuevo );
		$nombres = array();
		foreach ( $antes as $id ) {
			$nombres[] = get_term( $id, $tax )->name;
		}
		return self::cambio( 'contenido.terminos', $tax, $antes, array_keys( $nuevo ), $nombres, array_values( $nuevo ) );
	}

	/** HTML con formato sencillo (párrafos, títulos, listas, tablas y enlaces). No deja perder nada que no sepa volver a poner. */
	private static function html( $v, $viejo ) {
		if ( null === $v || '' === $v ) {
			$v = '';
		}
		if ( ! is_string( $v ) || strlen( $v ) > 100000 || ! kiju2_utf8( $v ) || preg_match( '~[\x00-\x08\x0B\x0C\x0E-\x1F]~', $v ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'El texto nuevo no es válido.' );
		}
		if ( preg_match( '~<(img|iframe|video|audio|form|script|style|svg|object|embed|input|button)\b~i', $viejo ) || preg_match( '/' . get_shortcode_regex() . '/', $viejo ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Ese texto lleva imágenes, formularios o códigos que se perderían.' );
		}
		if ( preg_match( '/' . get_shortcode_regex() . '/', $v ) || preg_match( '~<!--~', $v ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'El texto nuevo no puede llevar shortcodes ni comentarios.' );
		}
		$v = preg_replace( '~<(script|style)\b.*?</\1\s*>~is', '', $v );
		$v = trim( force_balance_tags( wp_kses( $v, self::HTML, array( 'http', 'https', 'mailto', 'tel' ) ) ) );
		$t = new WP_HTML_Tag_Processor( $v );
		while ( $t->next_tag( 'a' ) ) {
			$h = (string) $t->get_attribute( 'href' );
			if ( false === strpos( $viejo, Kiju2_Objeto::atributo( $h ) ) ) {
				Kiju2_Objeto::url_nueva( $h );
			}
		}
		return $v;
	}

	// --- Guardar, deshacer y comprobar -------------------------------------------------------------------------------------------

	/** Ver Kiju2_Operar::MAS. Al reponer puede fallar el mismo gancho de antes, que salta después de escribir: cuenta cómo queda. */
	public static function poner( $obj, $d, $sentido ) {
		$x = self::x( $obj );
		try {
			self::escribir( $d['op'], $d['donde'], $x, 'ida' === $sentido ? $d['despues'] : $d['antes'] );
		} catch ( \Throwable $e ) {
			self::soltar_cache( $x );
			if ( 'reponer' !== $sentido || self::leer( $d['op'], $d['donde'], $x ) !== $d['antes'] ) {
				throw $e;
			}
		}
	}

	private static function soltar_cache( $x ) {
		list( $t, $id ) = self::clase( $x );
		wp_cache_delete( $id, "{$t}_meta" );
		if ( 'term' === $t ) {
			clean_term_cache( $id, $x->taxonomy );
		} else {
			clean_post_cache( $id );
		}
	}

	private static function escribir( $op, $donde, $x, $v ) {
		list( $t, $id ) = self::clase( $x );
		if ( isset( self::METAS[ $op ] ) ) {
			if ( 'imagen.carga' === $op ) {
				self::soltar_cache( $x );
				$m = self::cargas( $id );
				unset( $m[ $donde ] );
				$todo = null === $v ? $m : $m + array( $donde => $v );
				ksort( $todo );
			} else {
				$todo = $v;
			}
			if ( $todo ) {
				update_metadata( $t, $id, self::METAS[ $op ], wp_slash( wp_json_encode( $todo, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) ) );
			} else {
				delete_metadata( $t, $id, self::METAS[ $op ] );
			}
		} elseif ( 'contenido.terminos' === $op ) {
			$r = wp_set_object_terms( $id, $v, $donde );
			if ( is_wp_error( $r ) ) {
				throw new Kiju2_Error( 'kiju_guardado_distinto', 'WordPress no ha guardado las categorías.' );
			}
		} elseif ( 'producto.campos' === $op ) {
			Kiju2_Guardar::post( get_post( $id ), $v );
		} else {
			self::escribir_termino( $x, $v );
		}
		self::soltar_cache( $x );
		if ( self::leer( $op, $donde, $x ) !== $v ) {
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'La web guardó un valor distinto del pedido: se ha dejado como estaba.', array(), $op . ( 'contenido.terminos' === $op ? ".{$donde}" : '' ) );
		}
	}

	private static function escribir_termino( $x, $v ) {
		global $wpdb, $wp_filter;
		$antes = self::columnas( $x );
		$foto  = array();
		// Lo nuevo ya viene saneado; los filtros de WordPress cambiarían lo que había (y al deshacer no quedaría igual).
		foreach ( array( 'pre_term_name', 'pre_term_description', "pre_{$x->taxonomy}_name", "pre_{$x->taxonomy}_description" ) as $h ) {
			if ( isset( $wp_filter[ $h ] ) ) {
				$foto[ $h ] = $wp_filter[ $h ];
				unset( $wp_filter[ $h ] );
			}
		}
		$reponer = function () use ( $wpdb, $antes, $x ) {
			$wpdb->update( $wpdb->terms, array( 'name' => $antes['name'], 'slug' => $antes['slug'], 'term_group' => $antes['term_group'] ), array( 'term_id' => $x->term_id ) );
			$wpdb->update( $wpdb->term_taxonomy, array( 'description' => $antes['description'], 'parent' => $antes['parent'] ), array( 'term_id' => $x->term_id, 'taxonomy' => $x->taxonomy ) );
			clean_term_cache( $x->term_id, $x->taxonomy );
		};
		try {
			$r = wp_update_term( $x->term_id, $x->taxonomy, wp_slash( array_merge( array( 'name' => $antes['name'], 'slug' => $antes['slug'] ), $v ) ) );
		} catch ( \Throwable $e ) {
			$reponer();
			throw $e;
		} finally {
			foreach ( $foto as $h => $f ) {
				$wp_filter[ $h ] = $f; // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited
			}
		}
		$quiero = array_merge( $antes, $v );
		$queda  = self::columnas( $x );
		if ( is_wp_error( $r ) || $queda !== $quiero ) {
			$mal = is_wp_error( $r ) ? 'wp_error:' . $r->get_error_code() : 'termino.' . implode( ', termino.', array_keys( array_diff_assoc( $quiero, $queda ) ) );
			$reponer();
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'WordPress guardó algo distinto de lo pedido: se ha dejado como estaba.', array(), $mal );
		}
	}

	/** Cada columna, o cada categoría, es de las de antes o de las nuestras. Los demás valores se escriben de una vez. */
	public static function a_medias( $obj, $d ) {
		$x = self::x( $obj );
		self::soltar_cache( $x );
		$v = self::leer( $d['op'], $d['donde'], $x );
		if ( $v === $d['antes'] || isset( self::METAS[ $d['op'] ] ) || ! is_array( $v ) ) {
			return false;
		}
		if ( 'contenido.terminos' === $d['op'] ) {
			return ! array_diff( $v, $d['antes'], $d['despues'] ) && ! array_diff( array_intersect( $d['antes'], $d['despues'] ), $v );
		}
		foreach ( $v as $k => $y ) {
			if ( $y !== $d['antes'][ $k ] && $y !== $d['despues'][ $k ] ) {
				return false;
			}
		}
		return true;
	}

	public static function estado( $obj, $d ) {
		$x = self::x( $obj );
		self::soltar_cache( $x );
		$v = self::leer( $d['op'], $d['donde'], $x );
		return $v === $d['despues'] ? 'vigente' : ( $v === $d['antes'] ? 'original' : 'otro' );
	}
}
