<?php
/**
 * Secciones con diseño: una misma petición (título, texto, tarjetas, preguntas…) escrita con las piezas propias de cada editor,
 * para que una persona las siga editando después. La letra es la de la web y el color que se fija es el de su marca. En Elementor,
 * además, se copian la letra y el color de los títulos y textos que ya hay en la página: sus valores de fábrica pueden no verse.
 *
 * Todas llevan la clase «kiju-seccion»: es lo que permite quitar después solo las que puso Brain.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Secciones {
	const MARCA = 'kiju-seccion';
	/** Tipo → campos obligatorios de sus elementos (vacío = no lleva elementos). */
	const TIPOS = array(
		'llamada'      => array(),
		'tarjetas'     => array( 'titulo', 'texto' ),
		'preguntas'    => array( 'titulo', 'texto' ),
		'resenas'      => array( 'texto', 'autor' ),
		'pasos'        => array( 'titulo', 'texto' ),
		'datos'        => array( 'titulo', 'texto' ),
		'texto_imagen' => array(),
	);
	const CLARO = '#7f7f7f14'; // Gris casi transparente: aclara u oscurece un poco lo que haya debajo.
	const RAYA  = '#7f7f7f40';

	// --- Validar -----------------------------------------------------------------------------------------------------------------

	private static function mal( $m ) {
		return new Kiju2_Error( 'kiju_valor', $m );
	}

	/** Texto llano como HTML. Los corchetes se escriben como entidad: un título no puede acabar ejecutando un shortcode. */
	private static function t( $v, $max, $que ) {
		$s = Kiju2_Objeto::linea( $v, $max, $que );
		if ( '' === $s ) {
			throw self::mal( "{$que}: está vacío." );
		}
		if ( preg_match( '~%(22|9[123])~', $s ) ) {
			throw self::mal( "{$que}: lleva una secuencia que Divi no admite." );
		}
		return self::corchetes( str_replace( array( '&', '<', '>' ), array( '&amp;', '&lt;', '&gt;' ), Kiju2_Html::decodificar( $s ) ) );
	}

	private static function corchetes( $s ) {
		return str_replace( array( '[', ']' ), array( '&#91;', '&#93;' ), $s );
	}

	private static function url( $v ) {
		return Kiju2_Objeto::atributo( Kiju2_Objeto::url_nueva( $v ) );
	}

	/** Imagen de la biblioteca de esta web, lista para escribir. */
	public static function imagen( $v ) {
		$id = is_array( $v ) && isset( $v['medio_id'] ) && is_scalar( $v['medio_id'] ) ? intval( $v['medio_id'] ) : 0;
		if ( ! $id || ! wp_attachment_is_image( $id ) ) {
			throw self::mal( 'Esa imagen no está en la biblioteca de esta web.' );
		}
		$s = wp_get_attachment_image_src( $id, 'large' );
		return array( 'id' => $id, 'src' => Kiju2_Objeto::atributo( $s[0] ), 'w' => intval( $s[1] ), 'h' => intval( $s[2] ), 'alt' => self::corchetes( Kiju2_Objeto::atributo( Kiju2_Objeto::linea( isset( $v['alt'] ) ? $v['alt'] : '', 500, 'Texto alternativo' ) ) ) );
	}

	/** Etiqueta <img> con sus medidas, para que la página no salte al cargar. */
	public static function img( $im ) {
		return '<img class="alignnone size-large wp-image-' . $im['id'] . '" src="' . $im['src'] . '" alt="' . $im['alt'] . '"' . ( $im['w'] && $im['h'] ? ' width="' . $im['w'] . '" height="' . $im['h'] . '"' : '' ) . ' />';
	}

	private static function valida( $s ) {
		$tipo = is_array( $s ) && isset( $s['tipo'] ) && is_string( $s['tipo'] ) ? $s['tipo'] : '';
		if ( ! isset( self::TIPOS[ $tipo ] ) ) {
			throw self::mal( 'Tipo de sección no válido: ' . implode( ', ', array_keys( self::TIPOS ) ) . '.' );
		}
		$o = array( 'tipo' => $tipo, 'titulo' => null, 'texto' => null, 'boton' => null, 'imagen' => null, 'elementos' => array(), 'fondo' => isset( $s['fondo'] ) ? $s['fondo'] : 'ninguno' );
		if ( ! in_array( $o['fondo'], array( 'claro', 'marca', 'ninguno' ), true ) ) {
			throw self::mal( 'El fondo es «claro», «marca» o «ninguno».' );
		}
		if ( isset( $s['titulo'] ) ) {
			$o['titulo'] = self::t( $s['titulo'], 200, 'Título de la sección' );
		}
		if ( isset( $s['texto'] ) ) {
			$o['texto'] = Kiju2_Textos::linea_html( $s['texto'] );
		}
		if ( isset( $s['boton'] ) ) {
			$o['boton'] = array( 'texto' => self::t( isset( $s['boton']['texto'] ) ? $s['boton']['texto'] : null, 80, 'Texto del botón' ), 'url' => self::url( isset( $s['boton']['url'] ) ? $s['boton']['url'] : null ) );
		}
		$pide = self::TIPOS[ $tipo ];
		if ( $pide ) {
			$el = isset( $s['elementos'] ) && is_array( $s['elementos'] ) ? array_values( $s['elementos'] ) : array();
			if ( ! $el || count( $el ) > 24 ) {
				throw self::mal( 'Esa sección lleva entre 1 y 24 elementos.' );
			}
			foreach ( $el as $e ) {
				$x = array( 'titulo' => null, 'texto' => null, 'autor' => null, 'origen' => null, 'enlace' => null );
				foreach ( $pide as $k ) {
					$v       = is_array( $e ) && isset( $e[ $k ] ) ? $e[ $k ] : null;
					$x[ $k ] = 'texto' === $k ? Kiju2_Textos::linea_html( $v ) : self::t( $v, 200, ucfirst( $k ) );
				}
				if ( 'resenas' === $tipo && ! empty( $e['origen'] ) ) {
					$x['origen'] = self::t( $e['origen'], 100, 'Origen' );
				}
				if ( 'tarjetas' === $tipo && ! empty( $e['enlace'] ) ) {
					$x['enlace'] = self::url( $e['enlace'] );
				}
				$o['elementos'][] = $x;
			}
		}
		if ( 'llamada' === $tipo && ( ! $o['titulo'] || ! $o['boton'] ) ) {
			throw self::mal( 'Una llamada lleva título y botón.' );
		}
		if ( 'texto_imagen' === $tipo ) {
			if ( ! $o['texto'] ) {
				throw self::mal( 'Esa sección lleva texto e imagen.' );
			}
			$o['imagen'] = self::imagen( isset( $s['imagen'] ) ? $s['imagen'] : null );
		}
		$n = isset( $s['columnas'] ) ? $s['columnas'] : max( 1, min( 'datos' === $tipo ? 4 : 3, count( $o['elementos'] ) ) );
		if ( ! is_int( $n ) || $n < 1 || $n > 4 ) {
			throw self::mal( 'Las columnas van de 1 a 4.' );
		}
		$o['columnas'] = 'preguntas' === $tipo ? 1 : $n;
		$o['a_medida'] = isset( $s['columnas'] ) || 'datos' === $tipo;
		if ( 'pasos' === $tipo ) {
			foreach ( $o['elementos'] as $i => $e ) {
				$o['elementos'][ $i ]['titulo'] = ( $i + 1 ) . '. ' . $e['titulo'];
			}
		}
		return $o;
	}

	/** Columnas sin que se quede un elemento solo en la última fila. Cuatro, solo donde el editor las pasa a dos en tableta. */
	private static function columnas( $s, $caben_cuatro ) {
		$n = count( $s['elementos'] );
		if ( $s['a_medida'] || $n < 4 || 1 !== $n % 3 ) {
			return $s['columnas'];
		}
		if ( $caben_cuatro ) {
			return 1 === $n % 4 ? 3 : 4;
		}
		return 4 === $n ? 2 : 3;
	}

	private static function clases( $s ) {
		return self::MARCA . ' ' . self::MARCA . '-' . str_replace( '_', '-', $s['tipo'] );
	}

	// --- Gutenberg ----------------------------------------------------------------------------------------------------------------

	private static function b( $nombre, $a, $html ) {
		return "<!-- wp:{$nombre}" . ( $a ? ' ' . serialize_block_attributes( $a ) : '' ) . " -->\n{$html}\n<!-- /wp:{$nombre} -->";
	}

	private static function gb_titulo( $n, $html, $color ) {
		$a = 2 === $n ? array() : array( 'level' => $n );
		if ( $color ) {
			$a['style'] = array( 'color' => array( 'text' => $color ) );
		}
		return self::b( 'heading', $a, "<h{$n} class=\"wp-block-heading" . ( $color ? ' has-text-color" style="color:' . $color : '' ) . "\">{$html}</h{$n}>" );
	}

	private static function gb_p( $html ) {
		return self::b( 'paragraph', array(), "<p>{$html}</p>" );
	}

	public static function gb_boton( $b, $colores = null ) {
		$a = $colores ? array( 'style' => array( 'color' => array( 'background' => $colores[0], 'text' => $colores[1] ) ) ) : array();
		$x = '<div class="wp-block-button"><a class="wp-block-button__link ' . ( $colores ? 'has-text-color has-background ' : '' ) . 'wp-element-button" href="' . $b['url'] . '"' . ( $colores ? " style=\"color:{$colores[1]};background-color:{$colores[0]}\"" : '' ) . '>' . $b['texto'] . '</a></div>';
		return self::b( 'buttons', array(), '<div class="wp-block-buttons">' . self::b( 'button', $a, $x ) . '</div>' );
	}

	public static function gb_imagen( $im ) {
		return self::b( 'image', array( 'id' => $im['id'], 'sizeSlug' => 'large', 'linkDestination' => 'none' ), '<figure class="wp-block-image size-large"><img src="' . $im['src'] . '" alt="' . $im['alt'] . '" class="wp-image-' . $im['id'] . '"/></figure>' );
	}

	private static function gb_columnas( $celdas, $n, $caja ) {
		$out   = array();
		$ancho = round( 100 / $n, 2 ) . '%'; // Con ancho fijo y el mismo relleno en las vacías, la tarjeta que se queda sola en su fila mide lo que las demás.
		foreach ( array_chunk( $celdas, $n ) as $fila ) {
			$x = array();
			foreach ( array_pad( $fila, $n, null ) as $c ) {
				if ( null === $c && $caja ) {
					$x[] = self::b( 'column', array( 'width' => $ancho, 'style' => array( 'spacing' => array( 'padding' => array( 'right' => '1.25rem', 'left' => '1.25rem' ) ) ) ), '<div class="wp-block-column" style="padding-right:1.25rem;padding-left:1.25rem;flex-basis:' . $ancho . '"></div>' );
				} elseif ( ! $caja ) {
					$x[] = self::b( 'column', array(), '<div class="wp-block-column">' . $c . '</div>' );
				} else {
					$a   = array( 'width' => $ancho, 'style' => array( 'border' => array( 'color' => self::RAYA, 'width' => '1px', 'radius' => '8px' ), 'spacing' => array( 'padding' => array( 'top' => '1.25rem', 'right' => '1.25rem', 'bottom' => '1.25rem', 'left' => '1.25rem' ) ) ) );
					$x[] = self::b( 'column', $a, '<div class="wp-block-column has-border-color" style="border-color:' . self::RAYA . ';border-width:1px;border-radius:8px;padding-top:1.25rem;padding-right:1.25rem;padding-bottom:1.25rem;padding-left:1.25rem;flex-basis:' . $ancho . '">' . $c . '</div>' );
				}
			}
			$out[] = self::b( 'columns', array(), '<div class="wp-block-columns">' . implode( "\n\n", $x ) . '</div>' );
		}
		return implode( "\n\n", $out );
	}

	private static function gutenberg( $s ) {
		$marca                        = 'marca' === $s['fondo'];
		list( $hex, $letra, $de, $cual ) = Kiju2_Estilos::marca();
		$color                        = $marca ? $letra : null;
		$x                            = array();
		if ( $s['titulo'] ) {
			$x[] = self::gb_titulo( 2, $s['titulo'], $color );
		}
		if ( $s['texto'] ) {
			$x[] = self::gb_p( $s['texto'] );
		}
		$celdas = array();
		foreach ( $s['elementos'] as $e ) {
			if ( 'preguntas' === $s['tipo'] ) {
				$x[] = self::b( 'details', array(), '<details class="wp-block-details"><summary>' . $e['titulo'] . '</summary>' . self::gb_p( $e['texto'] ) . '</details>' );
			} elseif ( 'resenas' === $s['tipo'] ) {
				$celdas[] = self::b( 'quote', array(), '<blockquote class="wp-block-quote">' . self::gb_p( $e['texto'] ) . '<cite>' . $e['autor'] . ( $e['origen'] ? ', ' . $e['origen'] : '' ) . '</cite></blockquote>' );
			} elseif ( 'datos' === $s['tipo'] ) {
				$celdas[] = self::b( 'paragraph', array( 'style' => array( 'typography' => array( 'fontSize' => '2.5rem', 'fontWeight' => '700', 'lineHeight' => '1.1' ) ) ), '<p style="font-size:2.5rem;font-weight:700;line-height:1.1">' . $e['titulo'] . '</p>' ) . "\n\n" . self::gb_p( $e['texto'] );
			} else {
				$celdas[] = self::gb_titulo( 3, $e['enlace'] ? '<a href="' . $e['enlace'] . '">' . $e['titulo'] . '</a>' : $e['titulo'], $color ) . "\n\n" . self::gb_p( $e['texto'] );
			}
		}
		if ( $celdas ) {
			$x[] = self::gb_columnas( $celdas, self::columnas( $s, false ), 'tarjetas' === $s['tipo'] );
		}
		if ( $s['boton'] ) {
			$x[] = self::gb_boton( $s['boton'], $marca ? array( $letra, $hex ) : null );
		}
		if ( $s['imagen'] ) {
			$x = array( self::gb_columnas( array( implode( "\n\n", $x ), self::gb_imagen( $s['imagen'] ) ), 2, false ) );
		}
		$lado = 'ninguno' === $s['fondo'] ? null : '1.5rem';
		$pad  = $lado ? array( 'top' => '2rem', 'right' => $lado, 'bottom' => '2rem', 'left' => $lado ) : array( 'top' => '2rem', 'bottom' => '2rem' );
		$a    = array( 'className' => self::clases( $s ), 'style' => array( 'spacing' => array( 'padding' => $pad ) ), 'layout' => array( 'type' => 'constrained' ) );
		$cl   = array( 'wp-block-group', self::clases( $s ) );
		$st   = array();
		if ( $marca ) {
			$a['style']['color']['text'] = $letra;
			$a['style']['elements']      = array( 'link' => array( 'color' => array( 'text' => $letra ) ) );
			$st[]                        = "color:{$letra}";
			if ( 'wp' === $de ) {
				$a['backgroundColor'] = $cual;
				$cl[]                 = 'has-' . _wp_to_kebab_case( $cual ) . '-background-color';
			} else {
				$a['style']['color']['background'] = $hex;
				$st[]                              = "background-color:{$hex}";
			}
			array_push( $cl, 'has-text-color', 'has-background', 'has-link-color' );
		} elseif ( $lado ) {
			$a['style']['color'] = array( 'background' => self::CLARO );
			$cl[]                = 'has-background';
			$st[]                = 'background-color:' . self::CLARO;
		}
		foreach ( $pad as $k => $v ) {
			$st[] = "padding-{$k}:{$v}";
		}
		return self::b( 'group', $a, '<div class="' . implode( ' ', $cl ) . '" style="' . implode( ';', $st ) . '">' . implode( "\n\n", $x ) . '</div>' );
	}

	// --- Clásico --------------------------------------------------------------------------------------------------------------------

	private static function clasico( $s ) {
		$marca               = 'marca' === $s['fondo'];
		list( $hex, $letra ) = Kiju2_Estilos::marca();
		$h                   = $marca ? ' style="color:inherit"' : '';
		$x                   = $s['titulo'] ? "<h2{$h}>{$s['titulo']}</h2>" : '';
		$x                  .= $s['texto'] ? "<p>{$s['texto']}</p>" : '';
		$celdas              = '';
		foreach ( $s['elementos'] as $e ) {
			if ( 'preguntas' === $s['tipo'] ) {
				$x .= "<details><summary>{$e['titulo']}</summary><p>{$e['texto']}</p></details>";
			} elseif ( 'resenas' === $s['tipo'] ) {
				$celdas .= "<blockquote style=\"margin:0\"><p>{$e['texto']}</p><p><cite>{$e['autor']}" . ( $e['origen'] ? ", {$e['origen']}" : '' ) . '</cite></p></blockquote>';
			} elseif ( 'datos' === $s['tipo'] ) {
				$celdas .= "<div><p style=\"font-size:2.5em;font-weight:700;line-height:1.1;margin:0\">{$e['titulo']}</p><p>{$e['texto']}</p></div>";
			} else {
				$t       = $e['enlace'] ? "<a href=\"{$e['enlace']}\"" . ( $marca ? ' style="color:inherit"' : '' ) . ">{$e['titulo']}</a>" : $e['titulo'];
				$celdas .= '<div' . ( 'tarjetas' === $s['tipo'] ? ' style="border:1px solid ' . self::RAYA . ';border-radius:8px;padding:1.25em"' : '' ) . "><h3{$h}>{$t}</h3><p>{$e['texto']}</p></div>";
			}
		}
		$rejilla = function ( $n, $dentro ) {
			return "<div style=\"display:grid;gap:24px;grid-template-columns:repeat(auto-fit,minmax(max(200px,calc(100%/{$n} - 24px)),1fr))\">{$dentro}</div>";
		};
		$x      .= $celdas ? $rejilla( self::columnas( $s, false ), $celdas ) : '';
		$x      .= $s['boton'] ? '<p><a class="button wp-element-button" href="' . $s['boton']['url'] . '"' . ( $marca ? " style=\"color:{$hex};background-color:{$letra}\"" : '' ) . ">{$s['boton']['texto']}</a></p>" : '';
		if ( $s['imagen'] ) {
			$x = $rejilla( 2, "<div>{$x}</div><div>" . self::img( $s['imagen'] ) . '</div>' );
		}
		$st = 'ninguno' === $s['fondo'] ? 'padding:2em 0' : 'box-sizing:border-box;padding:2em 1.5em;' . ( $marca ? "background-color:{$hex};color:{$letra}" : 'background-color:' . self::CLARO );
		return '<div class="' . self::clases( $s ) . "\" style=\"{$st}\">{$x}</div>";
	}

	// --- Divi 4 ----------------------------------------------------------------------------------------------------------------------

	private static function d( $modulo, $a, $dentro = '' ) {
		$x = '';
		foreach ( $a + array( '_builder_version' => defined( 'ET_BUILDER_PRODUCT_VERSION' ) ? ET_BUILDER_PRODUCT_VERSION : '4.27.4' ) as $k => $v ) {
			if ( null !== $v ) {
				$x .= " {$k}=\"" . Kiju2_Html::divi_codificar( $v ) . '"';
			}
		}
		return "[et_pb_{$modulo}{$x}]{$dentro}[/et_pb_{$modulo}]";
	}

	private static function d_fila( $celdas, $n ) {
		$tipo = 1 === $n ? '4_4' : "1_{$n}";
		$x    = '';
		foreach ( array_pad( $celdas, $n, '' ) as $c ) {
			$x .= self::d( 'column', array( 'type' => $tipo ), $c );
		}
		return self::d( 'row', array( 'column_structure' => 1 === $n ? null : implode( ',', array_fill( 0, $n, $tipo ) ) ), $x );
	}

	private static function divi4( $s ) {
		$marca               = 'marca' === $s['fondo'];
		list( $hex, $letra ) = Kiju2_Estilos::marca();
		$tono                = array( 'background_layout' => $marca && '#ffffff' === $letra ? 'dark' : null );
		$intro               = ( $s['titulo'] ? "<h2>{$s['titulo']}</h2>" : '' ) . ( $s['texto'] ? "<p>{$s['texto']}</p>" : '' );
		$intro               = $intro ? self::d( 'text', $tono, $intro ) : '';
		$boton               = $s['boton'] ? self::d( 'button', array( 'button_url' => $s['boton']['url'], 'button_text' => $s['boton']['texto'] ) + ( $marca ? array( 'custom_button' => 'on', 'button_text_color' => $hex, 'button_bg_color' => $letra ) : array() ) ) : '';
		$celdas              = array();
		foreach ( $s['elementos'] as $e ) {
			$p = "<p>{$e['texto']}</p>";
			if ( 'preguntas' === $s['tipo'] ) {
				$intro .= self::d( 'toggle', array( 'title' => $e['titulo'], 'open' => 'off' ), $p );
			} elseif ( 'resenas' === $s['tipo'] ) {
				$celdas[] = self::d( 'testimonial', array( 'author' => $e['autor'], 'company_name' => $e['origen'], 'use_background_color' => 'off' ) + $tono, $p );
			} elseif ( 'datos' === $s['tipo'] ) {
				$celdas[] = self::d( 'text', $tono, "<p style=\"font-size:2.5em;font-weight:700;line-height:1.1\">{$e['titulo']}</p>{$p}" );
			} else {
				$caja     = 'tarjetas' === $s['tipo'] ? array( 'border_radii' => 'on|8px|8px|8px|8px', 'border_width_all' => '1px', 'border_color_all' => 'rgba(127,127,127,0.25)', 'custom_padding' => '20px|20px|20px|20px|true|true' ) : array();
				$celdas[] = self::d( 'blurb', array( 'title' => $e['titulo'], 'url' => $e['enlace'], 'header_level' => 'h3' ) + $caja + $tono, $p );
			}
		}
		if ( $s['imagen'] ) {
			$x = self::d_fila( array( $intro . $boton, self::d( 'image', array( 'src' => $s['imagen']['src'], 'alt' => $s['imagen']['alt'] ) ) ), 2 );
		} else {
			$x = ! $celdas ? self::d_fila( array( $intro . $boton ), 1 ) : ( $intro ? self::d_fila( array( $intro ), 1 ) : '' );
			$n = self::columnas( $s, true );
			foreach ( array_chunk( $celdas, $n ) as $f ) {
				$x .= self::d_fila( $f, $n );
			}
			$x .= $celdas && $boton ? self::d_fila( array( $boton ), 1 ) : '';
		}
		$fondo = $marca ? $hex : ( 'claro' === $s['fondo'] ? 'rgba(127,127,127,0.08)' : null );
		return self::d( 'section', array( 'fb_built' => '1', 'module_class' => self::clases( $s ), 'background_color' => $fondo ), $x );
	}

	// --- Elementor -------------------------------------------------------------------------------------------------------------------

	private static function el( $tipo, $ajustes, $hijos = array(), $widget = null ) {
		$e = array( 'id' => substr( md5( uniqid( '', true ) . wp_rand() ), 0, 7 ), 'elType' => $tipo, 'settings' => $ajustes, 'elements' => $hijos );
		return $widget ? $e + array( 'widgetType' => $widget ) : $e + array( 'isInner' => false );
	}

	private static function px( $v, $r = null ) {
		return array( 'unit' => 'px', 'top' => (string) $v, 'right' => (string) ( null === $r ? $v : $r ), 'bottom' => (string) $v, 'left' => (string) ( null === $r ? $v : $r ), 'isLinked' => null === $r );
	}

	private static function con_cajas() {
		return \Elementor\Plugin::$instance->experiments->is_feature_active( 'container' );
	}

	private static function el_rejilla( $celdas, $n ) {
		if ( self::con_cajas() ) {
			$fr  = function ( $v ) {
				return array( 'unit' => 'fr', 'size' => $v, 'sizes' => array() );
			};
			$g   = self::el( 'container', array( 'container_type' => 'grid', 'content_width' => 'full', 'grid_columns_grid' => $fr( $n ), 'grid_columns_grid_tablet' => $fr( min( 2, $n ) ), 'grid_columns_grid_mobile' => $fr( 1 ), 'grid_rows_grid' => $fr( (int) ceil( count( $celdas ) / $n ) ), 'grid_rows_grid_tablet' => array( 'unit' => 'custom', 'size' => 'auto', 'sizes' => array() ), 'grid_rows_grid_mobile' => array( 'unit' => 'custom', 'size' => 'auto', 'sizes' => array() ), 'padding' => self::px( 0 ) ), array_map( function ( $c ) {
				return 1 === count( $c ) ? $c[0] : array( 'isInner' => true ) + self::el( 'container', array( 'flex_direction' => 'column', 'content_width' => 'full', 'padding' => self::px( 0 ) ), $c );
			}, $celdas ) );
			return array( array( 'isInner' => true ) + $g );
		}
		$out = array();
		foreach ( array_chunk( $celdas, $n ) as $fila ) {
			$cols = array();
			foreach ( array_pad( $fila, $n, array() ) as $c ) {
				$cols[] = array( 'isInner' => true ) + self::el( 'column', array( '_column_size' => intval( 100 / $n ), '_inline_size' => null ), $c );
			}
			$out[] = array( 'isInner' => true ) + self::el( 'section', array( 'structure' => $n . '0' ), $cols );
		}
		return $out;
	}

	/** Títulos y textos que están sobre el fondo de la página: los de una caja con fondo propio no sirven de modelo. */
	private static function muestras( $els, &$out ) {
		foreach ( (array) $els as $e ) {
			$a = isset( $e['settings'] ) ? (array) $e['settings'] : array();
			if ( ! empty( $a['background_background'] ) || ! empty( $a['_background_background'] ) || false !== strpos( isset( $a['css_classes'] ) && is_string( $a['css_classes'] ) ? $a['css_classes'] : '', self::MARCA ) ) {
				continue;
			}
			$w = isset( $e['widgetType'] ) ? $e['widgetType'] : '';
			if ( 'heading' === $w || 'text-editor' === $w ) {
				$out[ $w ][] = $a;
			}
			self::muestras( isset( $e['elements'] ) ? $e['elements'] : array(), $out );
		}
	}

	/** El más repetido de la lista; null si no hay ninguno. */
	private static function comun( $l ) {
		$n = array_count_values( $l );
		return $n ? (string) array_search( max( $n ), $n, true ) : null;
	}

	/**
	 * Letra y color de los títulos y de los textos: array( 'titulo' | 'texto' => array( color | null, letra | null ) ). El color es null
	 * si basta con el de fábrica. Si uno de los dos no se leería junto al otro, manda el que sí: el fondo de la página no se conoce.
	 */
	private static function modelo( $arbol ) {
		$m = array();
		self::muestras( $arbol, $m );
		$kit = Kiju2_Estilos::kit();
		$out     = array();
		$vis     = array();
		$fabrica = array();
		foreach ( array( 'titulo' => array( 'heading', 'title_color', 'primary' ), 'texto' => array( 'text-editor', 'text_color', 'text' ) ) as $q => $d ) {
			$colores = array();
			$letras  = array();
			foreach ( isset( $m[ $d[0] ] ) ? $m[ $d[0] ] : array() as $a ) {
				$c = ! empty( $a[ $d[1] ] ) ? Kiju2_Estilos::hex( $a[ $d[1] ] ) : null;
				$g = isset( $a['__globals__'][ $d[1] ] ) && is_string( $a['__globals__'][ $d[1] ] ) && preg_match( '~colors\?id=(\w+)~', $a['__globals__'][ $d[1] ], $x ) ? $x[1] : null;
				$c = $g && isset( $kit[ $g ] ) ? $kit[ $g ] : ( $c ? $c : ( isset( $kit[ $d[2] ] ) ? $kit[ $d[2] ] : null ) );
				if ( $c ) {
					$colores[] = $c;
				}
				$letras[] = isset( $a['typography_typography'], $a['typography_font_family'] ) && 'custom' === $a['typography_typography'] && is_string( $a['typography_font_family'] ) ? $a['typography_font_family'] : '';
			}
			$fab         = isset( $kit[ $d[2] ] ) ? $kit[ $d[2] ] : null;
			$c           = self::comun( $colores );
			$vis[ $q ]   = (bool) $c;
			$letra       = self::comun( $letras );
			$out[ $q ]   = array( $c ? $c : $fab, $letra ? $letra : null );
			$fabrica[ $q ] = $fab;
		}
		list( $t, $x ) = array( $out['titulo'][0], $out['texto'][0] );
		if ( $t && $x && Kiju2_Estilos::claro( $t ) !== Kiju2_Estilos::claro( $x ) ) {
			// Un texto corrido claro dice que la página es oscura. Un título claro, no: puede estar en una cabecera pintada por el tema.
			$bueno             = $vis['texto'] && ! $vis['titulo'] ? $x : ( Kiju2_Estilos::claro( $t ) ? $x : $t );
			$out['titulo'][0] = $bueno;
			$out['texto'][0]  = $bueno;
		}
		foreach ( $out as $q => $v ) {
			$out[ $q ][0] = $v[0] === $fabrica[ $q ] ? null : $v[0];
		}
		return $out;
	}

	private static function elementor( $s, $arbol = array() ) {
		$marca                          = 'marca' === $s['fondo'];
		list( $hex, $letra, $de, $cual ) = Kiju2_Estilos::marca();
		$modelo                         = self::modelo( $arbol );
		// Ajuste de color => array( de qué es, prefijo de los ajustes de su letra ).
		$color                          = function ( $claves ) use ( $marca, $letra, $modelo ) {
			$a = array();
			foreach ( $claves as $k => $d ) {
				$c = $marca ? $letra : $modelo[ $d[0] ][0];
				if ( $c ) {
					$a[ $k ] = $c;
				}
				if ( $modelo[ $d[0] ][1] ) {
					$a[ $d[1] . 'typography_typography' ]  = 'custom';
					$a[ $d[1] . 'typography_font_family' ] = $modelo[ $d[0] ][1];
				}
			}
			return $a;
		};
		$x                       = array();
		if ( $s['titulo'] ) {
			$x[] = self::el( 'widget', array( 'title' => $s['titulo'], 'header_size' => 'h2' ) + $color( array( 'title_color' => array( 'titulo', '' ) ) ), array(), 'heading' );
		}
		if ( $s['texto'] ) {
			$x[] = self::el( 'widget', array( 'editor' => "<p>{$s['texto']}</p>" ) + $color( array( 'text_color' => array( 'texto', '' ) ) ), array(), 'text-editor' );
		}
		$celdas = array();
		$tabs   = array();
		foreach ( $s['elementos'] as $e ) {
			if ( 'preguntas' === $s['tipo'] ) {
				$tabs[] = array( '_id' => substr( md5( uniqid( '', true ) . wp_rand() ), 0, 7 ), 'tab_title' => $e['titulo'], 'tab_content' => "<p>{$e['texto']}</p>" );
			} elseif ( 'resenas' === $s['tipo'] ) {
				$celdas[] = array( self::el( 'widget', array( 'testimonial_content' => $e['texto'], 'testimonial_image' => array( 'url' => '', 'id' => '', 'size' => '' ), 'testimonial_name' => $e['autor'], 'testimonial_job' => (string) $e['origen'], 'testimonial_alignment' => 'left' ) + $color( array( 'content_content_color' => array( 'texto', 'content_' ), 'name_text_color' => array( 'titulo', 'name_' ), 'job_text_color' => array( 'texto', 'job_' ) ) ), array(), 'testimonial' ) );
			} else {
				$a = array( 'selected_icon' => array( 'value' => '', 'library' => '' ), 'title_text' => $e['titulo'], 'description_text' => $e['texto'], 'title_size' => 'datos' === $s['tipo'] ? 'div' : 'h3', 'text_align' => 'left' ) + $color( array( 'title_color' => array( 'titulo', 'title_' ), 'description_color' => array( 'texto', 'description_' ) ) );
				if ( 'datos' === $s['tipo'] ) {
					$a += array( 'title_typography_typography' => 'custom', 'title_typography_font_size' => array( 'unit' => 'px', 'size' => 40, 'sizes' => array() ), 'title_typography_font_weight' => '700' );
				} elseif ( 'tarjetas' === $s['tipo'] ) {
					$a += array( '_padding' => self::px( 20 ), '_border_border' => 'solid', '_border_width' => self::px( 1 ), '_border_color' => self::RAYA, '_border_radius' => self::px( 8 ) );
				}
				if ( $e['enlace'] ) {
					$a['link'] = self::el_enlace( $e['enlace'] );
				}
				$celdas[] = array( self::el( 'widget', $a, array(), 'icon-box' ) );
			}
		}
		if ( $tabs ) {
			$x[] = self::el( 'widget', array( 'tabs' => $tabs, 'title_html_tag' => 'h3' ) + $color( array( 'title_color' => array( 'titulo', 'title_' ), 'content_color' => array( 'texto', 'content_' ) ) ), array(), 'accordion' );
		}
		if ( $celdas ) {
			$x = array_merge( $x, self::el_rejilla( $celdas, self::columnas( $s, self::con_cajas() ) ) );
		}
		if ( $s['boton'] ) {
			$x[] = self::el( 'widget', array( 'text' => $s['boton']['texto'], 'link' => self::el_enlace( $s['boton']['url'] ) ) + ( $marca ? array( 'background_background' => 'classic', 'background_color' => $letra, 'button_text_color' => $hex ) : array() ), array(), 'button' );
		}
		if ( $s['imagen'] ) {
			$im = $s['imagen'];
			$x  = self::el_rejilla( array( $x, array( self::el( 'widget', array( 'image' => array( 'url' => Kiju2_Html::decodificar( $im['src'] ), 'id' => $im['id'], 'size' => '', 'alt' => Kiju2_Html::decodificar( $im['alt'] ), 'source' => 'library' ), 'image_size' => 'large' ), array(), 'image' ) ) ), 2 );
		}
		$a = array( 'css_classes' => self::clases( $s ), 'padding' => 'ninguno' === $s['fondo'] ? self::px( 40, 10 ) : self::px( 40, 24 ) );
		if ( $marca ) {
			$a += array( 'background_background' => 'classic', 'background_color' => $hex );
			if ( 'elementor' === $de ) {
				$a['__globals__'] = array( 'background_color' => 'globals/colors?id=' . $cual );
			}
		} elseif ( 'claro' === $s['fondo'] ) {
			$a += array( 'background_background' => 'classic', 'background_color' => self::CLARO );
		}
		return self::el_raiz( $a, $x );
	}

	private static function el_raiz( $a, $hijos ) {
		if ( self::con_cajas() ) {
			return self::el( 'container', $a + array( 'flex_direction' => 'column', 'content_width' => 'boxed' ), $hijos );
		}
		return self::el( 'section', $a, array( self::el( 'column', array( '_column_size' => 100, '_inline_size' => null ), $hijos ) ) );
	}

	private static function el_enlace( $url ) {
		return array( 'url' => Kiju2_Html::decodificar( $url ), 'is_external' => '', 'nofollow' => '', 'custom_attributes' => '' );
	}

	// --- Dónde va ----------------------------------------------------------------------------------------------------------------------

	/** De la raíz al elemento: array( array( elemento, índice ), … ). */
	private static function camino( $els, $id ) {
		foreach ( array_values( (array) $els ) as $i => $e ) {
			if ( isset( $e['id'] ) && (string) $e['id'] === (string) $id ) {
				return array( array( $e, $i ) );
			}
			$r = ! empty( $e['elements'] ) ? self::camino( $e['elements'], $id ) : null;
			if ( $r ) {
				return array_merge( array( array( $e, $i ) ), $r );
			}
		}
		return null;
	}

	/**
	 * Al lado de la sección principal que contiene el texto. Si toda la página es una sola caja en columna, se entra en ella:
	 * si no, «después de este párrafo» acabaría siempre al final de la página.
	 */
	private static function junto_elementor( $arbol, $id ) {
		$c = self::camino( $arbol, $id );
		if ( ! $c ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'Ese elemento ya no está en la página.' );
		}
		$i = 0;
		while ( 1 === count( $arbol ) && isset( $c[ $i + 1 ] ) && 'container' === $c[ $i ][0]['elType'] ) {
			$a = isset( $c[ $i ][0]['settings'] ) ? (array) $c[ $i ][0]['settings'] : array();
			if ( ( isset( $a['container_type'] ) && 'grid' === $a['container_type'] ) || ( ! empty( $a['flex_direction'] ) && 'column' !== $a['flex_direction'] ) || false !== strpos( isset( $a['css_classes'] ) ? $a['css_classes'] : '', self::MARCA ) ) {
				break;
			}
			$i++;
		}
		return array( $c[ $i ][0]['id'], $i > 0 );
	}

	private static function rango_gutenberg( $h, $s ) {
		$cadena = array();
		for ( $b = $s['bloque']; null !== $b; $b = $h->bloques[ $b ]['padre'] ) {
			array_unshift( $cadena, $h->bloques[ $b ] );
		}
		if ( ! $cadena ) {
			return Kiju2_Textos::sitio( $h, $s );
		}
		$raices = 0;
		foreach ( $h->bloques as $b ) {
			$raices += null === $b['padre'] ? 1 : 0;
		}
		$i = 0;
		while ( 1 === $raices && isset( $cadena[ $i + 1 ] ) && 'core/group' === $cadena[ $i ]['n'] ) {
			$a = json_decode( $cadena[ $i ]['json'], true );
			if ( ( isset( $a['layout']['type'] ) && in_array( $a['layout']['type'], array( 'flex', 'grid' ), true ) ) || ( isset( $a['className'] ) && false !== strpos( $a['className'], self::MARCA ) ) ) {
				break;
			}
			$i++;
		}
		if ( null === $cadena[ $i ]['cierre_fin'] ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'El bloque no está bien cerrado.' );
		}
		return array( $cadena[ $i ]['ini'], $cadena[ $i ]['cierre_fin'] );
	}

	/** Sección de Divi que contiene esa posición: array( ini, fin, atributos ). En Divi 4 no van unas dentro de otras. */
	private static function rango_divi( $h, $s ) {
		$ini = strrpos( substr( $h->h, 0, $s['ini'] ), '[et_pb_section' );
		$fin = strpos( $h->h, '[/et_pb_section]', $s['fin'] );
		if ( false === $ini || false === $fin || ! preg_match( Kiju2_Html::RE, $h->h, $m, 0, $ini ) || 0 !== strpos( $m[0], '[et_pb_section' ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'La sección de Divi no está bien cerrada.' );
		}
		return array( $ini, $fin + 16, Kiju2_Html::atributos( $m[0] ) );
	}

	// --- Operaciones ----------------------------------------------------------------------------------------------------------------------

	public static function compilar( $doc, $op ) {
		list( $campo, $h, $s ) = Kiju2_Textos::segmento( $doc, $op );
		return 'seccion.insertar' === $op['op'] ? self::insertar( $doc, $op, $campo, $h, $s ) : self::borrar( $doc, $campo, $h, $s );
	}

	private static function resumen( $s ) {
		return array( 'tipo' => $s['tipo'], 'titulo' => null === $s['titulo'] ? null : Kiju2_Html::plano( $s['titulo'] ), 'elementos' => count( $s['elementos'] ) );
	}

	private static function insertar( $doc, $op, $campo, $h, $s ) {
		$donde = isset( $op['posicion'] ) ? $op['posicion'] : 'despues';
		if ( ! in_array( $donde, array( 'antes', 'despues' ), true ) ) {
			throw self::mal( 'La posición es «antes» o «despues».' );
		}
		$antes = 'antes' === $donde;
		$sec   = self::valida( isset( $op['seccion'] ) ? $op['seccion'] : null );
		$out   = array( 'antes' => '', 'despues' => self::resumen( $sec ) );
		if ( 'elementor' === $doc->editor ) {
			list( $junto, $dentro ) = self::junto_elementor( $doc->arbol, $doc->info[ $campo ]['id'] );
			$el                     = self::elementor( $sec, $doc->arbol );
			$el['isInner']          = $dentro;
			$out['widget']          = array( 'junto' => $junto, 'antes' => $antes, 'elemento' => $el );
			// Elementor pinta siempre el texto alternativo de la biblioteca: si está vacío, se rellena.
			$alt = $sec['imagen'] ? Kiju2_Html::decodificar( $sec['imagen']['alt'] ) : '';
			if ( '' !== $alt && '' === (string) get_post_meta( $sec['imagen']['id'], '_wp_attachment_image_alt', true ) ) {
				$out['alt'] = array( $sec['imagen']['id'], '', $alt );
			}
			return $out;
		}
		if ( $s['en_a'] ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Ese texto está dentro de un enlace.' );
		}
		$sep = "\n\n";
		if ( 'divi4' === $doc->editor ) {
			$r   = self::rango_divi( $h, $s );
			$sep = '';
		} else {
			$r = 'gutenberg' === $doc->editor ? self::rango_gutenberg( $h, $s ) : Kiju2_Textos::sitio( $h, $s );
		}
		$html = self::{$doc->editor}( $sec );
		$pos  = $antes ? $r[0] : $r[1];
		return $out + array( 'reps' => array( array( $campo, $pos, $pos, $antes ? $html . $sep : $sep . $html, false ) ), 'region' => array( $campo, $pos, $pos, 'nuevo' ) );
	}

	private static function es_mia( $clases ) {
		return in_array( self::MARCA, preg_split( '~\s+~', (string) $clases ), true );
	}

	private static function borrar( $doc, $campo, $h, $s ) {
		$no = new Kiju2_Error( 'kiju_no_editable', 'Ese texto no está en una sección puesta por Brain: no se quita.' );
		if ( 'elementor' === $doc->editor ) {
			$c = self::camino( $doc->arbol, $doc->info[ $campo ]['id'] );
			foreach ( $c as $i => $p ) {
				$a = isset( $p[0]['settings'] ) ? (array) $p[0]['settings'] : array();
				if ( 'widget' !== $p[0]['elType'] && self::es_mia( isset( $a['css_classes'] ) ? $a['css_classes'] : '' ) ) {
					$hermanos = array_values( $i ? $c[ $i - 1 ][0]['elements'] : $doc->arbol );
					$n        = $p[1];
					$fuera    = array( 'elemento' => $p[0], 'padre' => $i ? $c[ $i - 1 ][0]['id'] : null, 'indice' => $n, 'delante' => $n ? $hermanos[ $n - 1 ]['id'] : null, 'detras' => isset( $hermanos[ $n + 1 ] ) ? $hermanos[ $n + 1 ]['id'] : null );
					return array( 'fuera' => $fuera, 'antes' => $s['texto'], 'despues' => null );
				}
			}
			throw $no;
		}
		$r = null;
		if ( 'divi4' === $doc->editor ) {
			$x = self::rango_divi( $h, $s );
			$r = isset( $x[2]['module_class'] ) && self::es_mia( $x[2]['module_class']['valor'] ) ? array( $x[0], $x[1] ) : null;
		} else {
			for ( $b = $s['bloque']; null !== $b && ! $r; $b = $h->bloques[ $b ]['padre'] ) {
				$a = json_decode( $h->bloques[ $b ]['json'], true );
				if ( isset( $a['className'] ) && self::es_mia( $a['className'] ) && null !== $h->bloques[ $b ]['cierre_fin'] ) {
					$r = array( $h->bloques[ $b ]['ini'], $h->bloques[ $b ]['cierre_fin'] );
				}
			}
			foreach ( null === $s['bloque'] ? $s['anc'] : array() as $i ) {
				$e  = $h->elemento( $i );
				$at = Kiju2_Html::atributos( substr( $h->h, $e['ini'], $e['fin'] - $e['ini'] ) );
				if ( ! $r && isset( $at['class'] ) && self::es_mia( $at['class']['valor'] ) && null !== $e['cierre_fin'] ) {
					$r = array( $e['ini'], $e['cierre_fin'] );
				}
			}
		}
		if ( ! $r ) {
			throw $no;
		}
		$fuera = substr( $h->h, $r[0], $r[1] - $r[0] );
		$r[1] += strspn( $h->h, " \t\r\n", $r[1] );
		if ( $r[1] >= strlen( $h->h ) ) {
			$r[0] = strlen( rtrim( substr( $h->h, 0, $r[0] ), " \t\r\n" ) );
		}
		return array( 'reps' => array( array( $campo, $r[0], $r[1], '', false ) ), 'region' => array( $campo, $r[0], $r[1], 'borrado' ), 'antes' => $fuera, 'despues' => '' );
	}

	/** Deshacer un borrado en Elementor: la sección vuelve junto a sus vecinas de entonces. */
	public static function reponer_en( &$arbol, $f ) {
		foreach ( array( 'delante' => false, 'detras' => true ) as $k => $antes ) {
			if ( null !== $f[ $k ] && Kiju2_Documento::insertar_junto( $arbol, $f[ $k ], $f['elemento'], $antes ) ) {
				return true;
			}
		}
		if ( null === $f['padre'] ) {
			array_splice( $arbol, min( $f['indice'], count( $arbol ) ), 0, array( $f['elemento'] ) );
			return true;
		}
		return Kiju2_Documento::con_elemento(
			$arbol,
			$f['padre'],
			function ( &$el ) use ( $f ) {
				$el['elements'] = isset( $el['elements'] ) ? $el['elements'] : array();
				array_splice( $el['elements'], min( $f['indice'], count( $el['elements'] ) ), 0, array( $f['elemento'] ) );
			}
		);
	}

	// --- Página nueva -----------------------------------------------------------------------------------------------------------------------

	/** Contenido de «contenido.crear»: array( post_content, árbol de Elementor | null, metadatos ). */
	public static function pagina( $op, $tipo ) {
		$gb = function_exists( 'use_block_editor_for_post_type' ) && use_block_editor_for_post_type( $tipo );
		$ed = isset( $op['editor'] ) ? $op['editor'] : ( $gb ? 'gutenberg' : 'clasico' );
		if ( ! in_array( $ed, Kiju2_Alta::editores(), true ) ) {
			throw self::mal( 'Ese editor no está en esta web.' );
		}
		$secs = array();
		if ( isset( $op['secciones'] ) ) {
			if ( ! is_array( $op['secciones'] ) || ! $op['secciones'] || count( $op['secciones'] ) > 30 ) {
				throw self::mal( 'Entre 1 y 30 secciones.' );
			}
			if ( ! Kiju2_Alta::encendida( 'seccion.insertar' ) ) {
				throw new Kiju2_Error( 'kiju_sin_capacidad', 'Las secciones están apagadas en los ajustes de esta web.' );
			}
			foreach ( $op['secciones'] as $s ) {
				$secs[] = self::{$ed}( self::valida( $s ) );
			}
		}
		$texto = isset( $op['bloques'] ) || ! $secs ? Kiju2_Textos::bloques( isset( $op['bloques'] ) ? $op['bloques'] : null, 'divi4' === $ed ? 'clasico' : $ed, false ) : null;
		if ( 'elementor' === $ed ) {
			if ( null !== $texto ) {
				array_unshift( $secs, self::el_raiz( array(), array( self::el( 'widget', array( 'editor' => $texto ), array(), 'text-editor' ) ) ) );
			}
			return array( '', $secs, array( '_elementor_edit_mode' => 'builder', '_elementor_template_type' => 'page' === $tipo ? 'wp-page' : 'wp-post', '_elementor_version' => ELEMENTOR_VERSION ) );
		}
		if ( 'divi4' === $ed ) {
			if ( null !== $texto ) {
				array_unshift( $secs, self::d( 'section', array( 'fb_built' => '1' ), self::d_fila( array( self::d( 'text', array(), $texto ) ), 1 ) ) );
			}
			return array( implode( '', $secs ), null, array( '_et_pb_use_builder' => 'on' ) );
		}
		if ( null !== $texto ) {
			array_unshift( $secs, $texto );
		}
		return array( implode( "\n\n", $secs ), null, array() );
	}
}
