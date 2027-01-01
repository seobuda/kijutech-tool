<?php
/**
 * Estilo propio (de un contenido o de toda la web), migas de pan y botón de contacto fijo. Se guardan como datos del conector y
 * se pintan aquí: no tocan ni el tema ni el contenido, y al deshacer desaparecen del todo.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Estilos {
	const CSS     = '_kiju_css';
	const MAX_CSS = 8000;

	// --- Lectura -----------------------------------------------------------------------------------------------------------------

	private static function hash( $v ) {
		return Kiju2_Html::hash( is_string( $v ) ? $v : wp_json_encode( $v ) );
	}

	/** Valor guardado (null = no hay). $x: entrada o término; null para lo que es de toda la web. */
	private static function valor( $que, $x = null ) {
		if ( $x ) {
			$v = get_metadata( $x instanceof WP_Term ? 'term' : 'post', $x instanceof WP_Term ? $x->term_id : $x->ID, self::CSS, true );
		} else {
			$v = get_option( 'kiju_connector_' . $que, null );
		}
		if ( 'migas' === $que ) {
			return '1' === $v ? '1' : null;
		}
		if ( 'boton' === $que ) {
			return is_array( $v ) && isset( $v['texto'], $v['url'], $v['ambito'] ) ? $v : null;
		}
		return is_string( $v ) && '' !== $v ? $v : null;
	}

	public static function leer( $x ) {
		if ( ! Kiju2_Estructura::es_pagina( $x ) ) {
			return array( 'css' => null, 'hash' => null );
		}
		$v = self::valor( 'css', $x );
		return array( 'css' => $v, 'hash' => self::hash( $v ) );
	}

	public static function ajustes() {
		$css   = self::valor( 'css' );
		$migas = self::valor( 'migas' );
		$boton = self::valor( 'boton' );
		return array(
			'estilo'     => array( 'css' => $css, 'hash' => self::hash( $css ) ),
			'migas'      => array( 'activo' => null !== $migas, 'hash' => self::hash( $migas ) ),
			'boton_fijo' => ( $boton ? array( 'activo' => true ) + $boton : array( 'activo' => false, 'texto' => null, 'url' => null, 'ambito' => null ) ) + array( 'hash' => self::hash( $boton ) ),
		);
	}

	// --- Operaciones -----------------------------------------------------------------------------------------------------------

	public static function planificar( $obj, $op ) {
		$que = array( 'estilo' => 'css', 'migas.poner' => 'migas', 'boton_fijo' => 'boton' );
		$que = $que[ $op['op'] ];
		$x   = self::x( $obj );
		if ( $x && ( 'medio' === $obj['tipo'] || ! Kiju2_Estructura::es_pagina( $x ) ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'El estilo propio es de una página, de una categoría o de toda la web.' );
		}
		$antes = self::valor( $que, $x );
		Kiju2_Textos::pedir_hash( $op, self::hash( $antes ) );
		if ( 'css' === $que ) {
			if ( ! array_key_exists( 'css', $op ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Falta «css» (o nulo para quitarlo).' );
			}
			$nuevo = null === $op['css'] ? null : self::css_limpio( $op['css'] );
		} else {
			if ( ! isset( $op['activo'] ) || ! is_bool( $op['activo'] ) ) {
				throw new Kiju2_Error( 'kiju_valor', '«activo» es verdadero o falso.' );
			}
			if ( 'migas' === $que ) {
				$nuevo = $op['activo'] ? '1' : null;
				if ( $nuevo && self::otras_migas( true ) ) {
					throw new Kiju2_Error( 'kiju_no_editable', 'Esta web ya tiene migas de pan: las pone el tema o el plugin SEO.' );
				}
			} else {
				$nuevo = $op['activo'] ? self::boton_valido( $op ) : null;
			}
		}
		if ( $nuevo === $antes ) {
			throw Kiju2_Textos::sin_cambios();
		}
		$ver = function ( $v ) use ( $que ) {
			return 'css' === $que ? $v : ( 'migas' === $que ? null !== $v : $v );
		};
		return array( 'antes' => $ver( $antes ), 'despues' => $ver( $nuevo ), 'mas' => array( 'clase' => __CLASS__, 'que' => $que, 'antes' => $antes, 'despues' => $nuevo ) );
	}

	private static function x( $obj ) {
		return isset( $obj['termino'] ) ? $obj['termino'] : $obj['post'];
	}

	public static function estado( $obj, $d ) {
		$v = self::valor( $d['que'], self::x( $obj ) );
		return $v === $d['despues'] ? 'vigente' : ( $v === $d['antes'] ? 'original' : 'otro' );
	}

	public static function poner( $obj, $d, $sentido ) {
		$x = self::x( $obj );
		$v = 'ida' === $sentido ? $d['despues'] : $d['antes'];
		try {
			if ( $x ) {
				$t  = $x instanceof WP_Term ? 'term' : 'post';
				$id = 'term' === $t ? $x->term_id : $x->ID;
				null === $v ? delete_metadata( $t, $id, self::CSS ) : update_metadata( $t, $id, self::CSS, wp_slash( $v ) );
			} else {
				$o = 'kiju_connector_' . $d['que'];
				null === $v ? delete_option( $o ) : update_option( $o, $v, true );
			}
		} catch ( \Throwable $e ) {
			if ( 'reponer' !== $sentido ) {
				throw $e;
			}
			unset( $e ); // Otro plugin falla al enterarse, ya guardado: abajo se comprueba el valor.
		}
		if ( self::valor( $d['que'], $x ) !== $v ) {
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'No se ha guardado bien: se ha dejado como estaba.', array(), $d['que'] );
		}
	}

	private static function boton_valido( $op ) {
		$texto = Kiju2_Objeto::linea( isset( $op['texto'] ) ? $op['texto'] : null, 40, 'Texto del botón' );
		$url   = Kiju2_Objeto::url_nueva( isset( $op['url'] ) ? $op['url'] : null );
		if ( '' === $texto ) {
			throw new Kiju2_Error( 'kiju_valor', 'El botón necesita un texto.' );
		}
		if ( ! preg_match( '~^(tel:[+0-9]|mailto:[^/]|https://wa\.me/)~i', $url ) && null === Kiju2_Objeto::camino( $url ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'El botón fijo solo lleva a un teléfono, un correo, WhatsApp o una página de esta web.' );
		}
		if ( ! isset( $op['ambito'] ) || ! in_array( $op['ambito'], array( 'movil', 'todo' ), true ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'El ámbito es «movil» o «todo».' );
		}
		return array( 'texto' => $texto, 'url' => $url, 'ambito' => $op['ambito'] );
	}

	/**
	 * CSS que no puede cargar nada de fuera ni salirse de su etiqueta. No se recorta: si lleva algo prohibido, se rechaza entero.
	 * Se mira también con los escapes de CSS resueltos («\75rl(» es «url(»).
	 */
	public static function css_limpio( $css ) {
		$css = is_string( $css ) ? trim( str_replace( "\r\n", "\n", $css ) ) : '';
		if ( '' === $css || strlen( $css ) > self::MAX_CSS || ! kiju2_utf8( $css ) || preg_match( '~[\x00-\x08\x0B-\x1F\x7F]~', $css ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'El CSS está vacío, no es válido o pasa de ' . self::MAX_CSS . ' caracteres.' );
		}
		$claro = preg_replace_callback(
			'~\\\\(?:([0-9a-fA-F]{1,6})\s?|(\n)|(.))~us',
			function ( $m ) {
				if ( isset( $m[3] ) ) {
					return $m[3];
				}
				$n = '' !== $m[1] ? hexdec( $m[1] ) : 0;
				return $n >= 32 && $n < 127 ? chr( $n ) : '';
			},
			$css
		);
		foreach ( array( $css, $claro ) as $s ) {
			$s = preg_replace_callback(
				'~\burl\(\s*(["\']?)([^"\'()\\\\]*)\1\s*\)~i',
				function ( $m ) {
					$u = trim( $m[2] );
					return '' !== $u && ( '#' === $u[0] || null !== Kiju2_Objeto::camino( $u ) ) && ! preg_match( '~^\s*//~', $u ) ? 'propia' : $m[0];
				},
				$s
			);
			if ( preg_match( '~<|@import|@charset|@namespace|\burl\s*\(|\bsrc\s*\(|//|https?:|data:|javascript:|vbscript:|expression\s*\(|behaviou?r\s*:|-moz-binding~i', (string) $s, $m ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'El CSS lleva algo que no se permite: ' . ( '<' === $m[0] ? '«<»' : '«' . trim( $m[0] ) . '»' ) . '. Solo puede usar archivos de la propia web.' );
			}
		}
		// Una llave o un comentario sin cerrar se comería las reglas siguientes.
		$sin = preg_replace( '~/\*.*?\*/|"(?:[^"\\\\\n]|\\\\.)*"|\'(?:[^\'\\\\\n]|\\\\.)*\'~s', '', $css );
		$n   = 0;
		foreach ( str_split( (string) $sin ) as $c ) {
			$n += '{' === $c ? 1 : ( '}' === $c ? -1 : 0 );
			if ( $n < 0 ) {
				break;
			}
		}
		if ( 0 !== $n || false !== strpos( (string) $sin, '/*' ) || preg_match( '~["\']~', (string) $sin ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'El CSS tiene una llave, unas comillas o un comentario sin cerrar.' );
		}
		return $css;
	}

	// --- Color de la web ---------------------------------------------------------------------------------------------------------

	/** Color principal de la web: array( hex, color de texto legible encima, 'elementor' | 'wp' | null, su nombre allí ). */
	public static function marca() {
		static $r = null;
		if ( null !== $r ) {
			return $r;
		}
		foreach ( self::candidatos() as $c ) {
			$hex = self::hex( $c[0] );
			// Un blanco roto o un negro no son el color de nadie: suelen ser el fondo o la letra.
			if ( $hex && self::vivo( $hex ) ) {
				$r = array( $hex, self::encima( $hex ), $c[1], $c[2] );
				return $r;
			}
		}
		$r = array( '#1f2937', '#ffffff', null, null );
		return $r;
	}

	private static function candidatos() {
		$out = array();
		$kit = self::kit();
		foreach ( array( 'primary', 'accent', 'secondary' ) as $k ) {
			if ( isset( $kit[ $k ] ) ) {
				$out[] = array( $kit[ $k ], 'elementor', $k );
			}
		}
		if ( function_exists( 'et_get_option' ) ) {
			// El azul que Divi trae de fábrica no lo ha elegido nadie.
			$divi  = et_get_option( 'accent_color', '' );
			$out[] = array( is_string( $divi ) && '#2ea3f2' !== strtolower( $divi ) ? $divi : null, null, null );
		}
		$paletas = function_exists( 'wp_get_global_settings' ) ? wp_get_global_settings( array( 'color', 'palette' ) ) : array();
		$colores = array();
		foreach ( array( 'custom', 'theme' ) as $o ) {
			foreach ( isset( $paletas[ $o ] ) && is_array( $paletas[ $o ] ) ? $paletas[ $o ] : array() as $c ) {
				if ( isset( $c['slug'], $c['color'] ) && ! isset( $colores[ $c['slug'] ] ) ) {
					$colores[ $c['slug'] ] = $c['color'];
				}
			}
		}
		foreach ( array( 'primary', 'primary-color', 'marca', 'brand', 'accent', 'accent-color', 'secondary', 'accent-1', 'accent-3' ) as $s ) {
			if ( isset( $colores[ $s ] ) ) {
				$out[] = array( $colores[ $s ], 'wp', $s );
			}
		}
		foreach ( array( 'primary_color', 'accent_color', 'theme_color', 'link_color' ) as $m ) {
			$out[] = array( get_theme_mod( $m ), null, null );
		}
		return $out;
	}

	/** Colores globales de Elementor: nombre → color. */
	public static function kit() {
		$kit = defined( 'ELEMENTOR_VERSION' ) ? get_post_meta( intval( get_option( 'elementor_active_kit' ) ), '_elementor_page_settings', true ) : null;
		$out = array();
		foreach ( array( 'custom_colors', 'system_colors' ) as $g ) {
			foreach ( is_array( $kit ) && ! empty( $kit[ $g ] ) ? (array) $kit[ $g ] : array() as $c ) {
				if ( isset( $c['_id'], $c['color'] ) && self::hex( $c['color'] ) ) {
					$out[ $c['_id'] ] = self::hex( $c['color'] );
				}
			}
		}
		return $out;
	}

	/** ¿Tiene color? Un amarillo es muy claro y es de marca; un blanco roto, no. */
	private static function vivo( $hex ) {
		$c = array( hexdec( substr( $hex, 1, 2 ) ), hexdec( substr( $hex, 3, 2 ) ), hexdec( substr( $hex, 5, 2 ) ) );
		$l = self::luz( $hex );
		return $l > 0.012 && ( $l < 0.8 || max( $c ) - min( $c ) > 60 );
	}

	/** ¿Es un color claro, de los que no se leen sobre blanco? */
	public static function claro( $hex ) {
		return 1.05 / ( self::luz( $hex ) + 0.05 ) < 3;
	}

	public static function hex( $c ) {
		$c = is_string( $c ) ? strtolower( trim( $c ) ) : '';
		if ( preg_match( '~^#([0-9a-f])([0-9a-f])([0-9a-f])$~', $c, $m ) ) {
			return "#{$m[1]}{$m[1]}{$m[2]}{$m[2]}{$m[3]}{$m[3]}";
		}
		if ( preg_match( '~^#[0-9a-f]{6}~', $c, $m ) ) {
			return $m[0];
		}
		return preg_match( '~^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})~', $c, $m ) ? sprintf( '#%02x%02x%02x', min( 255, $m[1] ), min( 255, $m[2] ), min( 255, $m[3] ) ) : null;
	}

	/** Luminancia de WCAG: 0 es negro y 1, blanco. */
	private static function luz( $hex ) {
		$l = 0;
		foreach ( array( 1 => 0.2126, 3 => 0.7152, 5 => 0.0722 ) as $i => $peso ) {
			$v  = hexdec( substr( $hex, $i, 2 ) ) / 255;
			$l += $peso * ( $v <= 0.03928 ? $v / 12.92 : pow( ( $v + 0.055 ) / 1.055, 2.4 ) );
		}
		return $l;
	}

	/** Blanco o casi negro, el que se lea sobre ese color (contraste de WCAG). */
	private static function encima( $hex ) {
		return 1.05 / ( self::luz( $hex ) + 0.05 ) >= 4.5 ? '#ffffff' : '#111111';
	}

	// --- Migas de otros ----------------------------------------------------------------------------------------------------------

	/** Quién pinta ya migas de pan («rank_math», «yoast», «tema») o null. Se mira en la propia web; si no se puede, por sus ajustes. */
	public static function otras_migas( $ahora = false ) {
		$v = $ahora ? false : get_transient( 'kiju_migas' );
		if ( false === $v ) {
			$v = self::mirar_migas();
			set_transient( 'kiju_migas', $v ? $v : 'no', HOUR_IN_SECONDS );
		}
		return $v && 'no' !== $v ? $v : null;
	}

	private static function mirar_migas() {
		$mirado = false;
		foreach ( array( 'post', 'page' ) as $tipo ) {
			$p = get_posts( array( 'post_type' => $tipo, 'post_status' => 'publish', 'has_password' => false, 'numberposts' => 1, 'post__not_in' => array( intval( get_option( 'page_on_front' ) ), intval( get_option( 'page_for_posts' ) ) ), 'suppress_filters' => true ) );
			$r = $p ? wp_remote_get( get_permalink( $p[0] ), array( 'timeout' => 4, 'redirection' => 2, 'sslverify' => false ) ) : null;
			if ( ! $r || is_wp_error( $r ) || 200 !== wp_remote_retrieve_response_code( $r ) ) {
				continue;
			}
			$mirado = true;
			$html   = preg_replace( '~<(script|style)\b.*?</\1>~is', '', wp_remote_retrieve_body( $r ) );
			if ( preg_match_all( '~<[a-z][^>]*\s(?:class|id|aria-label)=["\'][^"\']*(?:breadcrumb|migas)[^>]*>~i', $html, $m ) ) {
				foreach ( $m[0] as $e ) {
					if ( false === strpos( $e, 'kiju-migas' ) && 0 !== stripos( $e, '<body' ) ) {
						return false !== stripos( $e, 'rank-math' ) ? 'rank_math' : ( false !== stripos( $e, 'yoast' ) ? 'yoast' : 'tema' );
					}
				}
			}
		}
		return ! $mirado && self::migas_rankmath() ? 'rank_math' : null;
	}

	private static function migas_rankmath() {
		try {
			return Kiju2_Seo::rankmath() && (bool) \RankMath\Helper::get_settings( 'general.breadcrumbs' );
		} catch ( \Throwable $e ) {
			return false;
		}
	}

	// --- En la página --------------------------------------------------------------------------------------------------------------

	public static function enganchar() {
		add_action( 'wp_head', array( __CLASS__, 'pintar_css' ), 200 );
		if ( self::valor( 'migas' ) && is_singular() && ! is_front_page() && ! is_singular( array( 'product', 'attachment' ) ) ) {
			add_filter( 'the_content', array( __CLASS__, 'pintar_migas' ), 99 );
			add_action( 'wp_head', array( __CLASS__, 'pintar_migas_datos' ), 21 );
		}
		if ( self::valor( 'boton' ) && ! isset( $_GET['elementor-preview'] ) && ! isset( $_GET['et_fb'] ) && ! is_customize_preview() ) { // phpcs:ignore WordPress.Security.NonceVerification
			add_action( 'wp_footer', array( __CLASS__, 'pintar_boton' ), 50 );
		}
	}

	public static function pintar_css() {
		$x = is_singular() || is_tax() || is_category() || is_tag() || is_home() ? get_queried_object() : null;
		foreach ( array( 'web' => self::valor( 'css' ), 'pagina' => $x instanceof WP_Post || $x instanceof WP_Term ? self::valor( 'css', $x ) : null ) as $k => $css ) {
			if ( $css && false === strpos( $css, '<' ) ) {
				echo "<style id=\"kijutech-estilo-{$k}\">\n" . $css . "\n</style>\n"; // phpcs:ignore WordPress.Security.EscapeOutput -- Saneado al guardar.
			}
		}
	}

	/** array( array( texto, url ), … ); la última es la página actual. */
	private static function camino( $p ) {
		$out   = array( array( 'Inicio', home_url( '/' ) ) );
		$medio = array();
		if ( 'post' === $p->post_type ) {
			$blog = intval( get_option( 'page_for_posts' ) );
			if ( $blog ) {
				$medio[] = array( get_the_title( $blog ), get_permalink( $blog ) );
			}
			$cat = 0;
			foreach ( array( '_yoast_wpseo_primary_category', 'rank_math_primary_category' ) as $k ) {
				$cat = $cat ? $cat : intval( get_post_meta( $p->ID, $k, true ) );
			}
			$t = $cat ? get_term( $cat, 'category' ) : null;
			if ( ! $t instanceof WP_Term ) {
				$ts = get_the_category( $p->ID );
				$t  = $ts ? $ts[0] : null;
			}
			if ( $t && intval( get_option( 'default_category' ) ) !== $t->term_id ) {
				foreach ( array_merge( array_reverse( get_ancestors( $t->term_id, 'category' ) ), array( $t->term_id ) ) as $id ) {
					$c = get_term( $id, 'category' );
					if ( $c instanceof WP_Term ) {
						$medio[] = array( $c->name, get_term_link( $c ) );
					}
				}
			}
		} else {
			$archivo = 'page' === $p->post_type ? false : get_post_type_archive_link( $p->post_type );
			if ( $archivo ) {
				$medio[] = array( get_post_type_object( $p->post_type )->labels->name, $archivo );
			}
			foreach ( array_reverse( get_post_ancestors( $p ) ) as $id ) {
				if ( 'publish' === get_post_status( $id ) ) {
					$medio[] = array( get_the_title( $id ), get_permalink( $id ) );
				}
			}
		}
		$out   = array_merge( $out, $medio );
		$out[] = array( get_the_title( $p ), get_permalink( $p ) );
		foreach ( $out as $i => $m ) {
			$out[ $i ][0] = Kiju2_Html::plano( $m[0] );
		}
		return $out;
	}

	public static function pintar_migas( $html ) {
		static $ya = false;
		$p         = get_queried_object();
		// Los plugins SEO y los extractos también pasan por este filtro: ahí no van.
		if ( $ya || ! $p instanceof WP_Post || get_the_ID() !== $p->ID || doing_action( 'wp_head' ) || doing_filter( 'get_the_excerpt' ) ) {
			return $html;
		}
		$ya    = true;
		$todo  = self::camino( $p );
		$fin   = array_pop( $todo );
		$x     = array();
		foreach ( $todo as $m ) {
			$x[] = '<a href="' . esc_url( $m[1] ) . '">' . esc_html( $m[0] ) . '</a>';
		}
		$x[]   = '<span aria-current="page">' . esc_html( $fin[0] ) . '</span>';
		$ancho = in_array( Kiju2_Objeto::editor( $p ), array( 'elementor', 'divi4', 'divi5' ), true ) ? 'max-width:1140px;margin:0 auto;padding:12px 20px' : 'margin:0 0 1em';
		return '<nav class="kiju-migas" aria-label="Migas de pan" style="font-size:.875em;' . $ancho . '">' . implode( ' <span aria-hidden="true">›</span> ', $x ) . '</nav>' . $html;
	}

	public static function pintar_migas_datos() {
		$p   = get_queried_object();
		$seo = Kiju2_Seo::activos();
		// Yoast y AIOSEO ya ponen siempre estos datos; Rank Math, si tiene sus migas encendidas.
		if ( ! $p instanceof WP_Post || array_intersect( array( 'yoast', 'aioseo' ), $seo ) || self::migas_rankmath() ) {
			return;
		}
		$lista = array();
		foreach ( self::camino( $p ) as $i => $m ) {
			$lista[] = array( '@type' => 'ListItem', 'position' => $i + 1, 'name' => $m[0], 'item' => $m[1] );
		}
		echo '<script type="application/ld+json" class="kijutech-migas">' . wp_json_encode( array( '@context' => 'https://schema.org', '@type' => 'BreadcrumbList', 'itemListElement' => $lista ), JSON_HEX_TAG | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES ) . "</script>\n"; // phpcs:ignore WordPress.Security.EscapeOutput
	}

	/** Abajo a la derecha. Si la web lleva ahí el sello de reCAPTCHA, que Google obliga a enseñar, el botón sube. */
	public static function pintar_boton() {
		$b = self::valor( 'boton' );
		if ( ! $b ) {
			return;
		}
		list( $fondo, $letra ) = self::marca();
		$fuera                 = 0 === stripos( $b['url'], 'https://wa.me/' ) ? ' target="_blank" rel="noopener"' : '';
		echo '<style>.kiju-boton-fijo{position:fixed;right:16px;bottom:16px;z-index:99990;display:inline-flex;align-items:center;min-height:48px;padding:0 22px;border-radius:999px;font:inherit;font-weight:600;line-height:1.2;text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.25)}.kiju-boton-fijo,.kiju-boton-fijo:hover,.kiju-boton-fijo:visited{background:' . esc_attr( $fondo ) . ';color:' . esc_attr( $letra ) . '}.kiju-boton-fijo:focus-visible{outline:3px solid ' . esc_attr( $letra ) . ';outline-offset:-6px}body:has(.grecaptcha-badge[data-style="bottomright"]) .kiju-boton-fijo{bottom:88px}@media print{.kiju-boton-fijo{display:none}}' . ( 'movil' === $b['ambito'] ? '@media (min-width:768px){.kiju-boton-fijo{display:none}}' : '' ) . '</style>';
		echo '<a class="kiju-boton-fijo" href="' . esc_url( $b['url'] ) . '"' . $fuera . '>' . esc_html( $b['texto'] ) . "</a>\n"; // phpcs:ignore WordPress.Security.EscapeOutput
	}
}
