<?php
/**
 * «seo.plantilla»: la fórmula con la que Yoast o Rank Math montan el título de un tipo de contenido. Solo se cambia el nombre de la
 * web por una marca corta: lo demás de la fórmula se queda como está. Es la única operación que escribe en los ajustes de otro plugin,
 * y lo hace en su propio sitio para que se vea y se edite donde siempre.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Plantillas {
	const NOMBRE = array( 'yoast' => '%%sitename%%', 'rankmath' => '%sitename%' );
	const MAX    = 30;

	/** El plugin que pone los títulos, si es uno solo y se sabe cambiar. */
	private static function fuente() {
		$a = Kiju2_Seo::activos();
		return 1 === count( $a ) && isset( self::NOMBRE[ $a[0] ] ) ? $a[0] : null;
	}

	/** Con varios idiomas, cada uno puede tener su nombre de la web: eso lo decide una persona. */
	public static function cabe() {
		return null !== self::fuente() && count( Kiju2_Objeto::idiomas() ) < 2;
	}

	/** «post», «page»… o «tax:category» → su sitio en los ajustes del plugin. */
	private static function tipos( $fuente ) {
		$out = array();
		foreach ( get_post_types( array( 'public' => true, 'publicly_queryable' => true ) ) + array( 'page' => 'page' ) as $t ) {
			if ( 'attachment' !== $t ) {
				$out[ $t ] = 'yoast' === $fuente ? "title-{$t}" : "pt_{$t}_title";
			}
		}
		foreach ( get_taxonomies( array( 'public' => true ) ) as $t ) {
			if ( 'post_format' !== $t ) {
				$out[ "tax:{$t}" ] = 'yoast' === $fuente ? "title-tax-{$t}" : "tax_{$t}_title";
			}
		}
		return $out;
	}

	private static function valor( $fuente, $k ) {
		if ( 'yoast' === $fuente ) {
			WPSEO_Options::clear_cache();
			$v = WPSEO_Options::get( $k, null, array( 'wpseo_titles' ) );
		} else {
			$o = get_option( 'rank-math-options-titles', array() );
			$v = is_array( $o ) && isset( $o[ $k ] ) ? $o[ $k ] : null;
		}
		return is_string( $v ) && '' !== $v ? $v : null;
	}

	public static function leer() {
		$f     = self::cabe() ? self::fuente() : null;
		$lista = array();
		foreach ( $f ? self::tipos( $f ) : array() as $t => $k ) {
			$v = self::valor( $f, $k );
			if ( null !== $v ) {
				$lista[] = array( 'tipo' => $t, 'valor' => $v, 'con_nombre' => 1 === substr_count( $v, self::NOMBRE[ $f ] ), 'hash' => Kiju2_Html::hash( $v ) );
			}
		}
		return array( 'pone' => $f, 'nombre' => Kiju2_Html::plano( get_bloginfo( 'name' ) ), 'tipos' => $lista );
	}

	public static function planificar( $obj, $op ) {
		if ( 'web' !== $obj['tipo'] ) {
			throw new Kiju2_Error( 'kiju_valor', 'La plantilla de título es de toda la web: va sin «objeto».' );
		}
		if ( ! self::cabe() ) {
			throw new Kiju2_Error( 'kiju_sin_capacidad', 'En esta web no se puede cambiar la plantilla de los títulos desde aquí.' );
		}
		$f     = self::fuente();
		$tipos = self::tipos( $f );
		$t     = isset( $op['tipo'] ) && is_string( $op['tipo'] ) ? $op['tipo'] : '';
		if ( ! isset( $tipos[ $t ] ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Ese tipo de contenido no tiene plantilla de título.' );
		}
		$marca = Kiju2_Objeto::linea( isset( $op['marca'] ) ? $op['marca'] : null, self::MAX, 'Marca' );
		// Un «%» abriría una variable del plugin.
		if ( '' === $marca || preg_match( '~[%<>\\\\]~', $marca ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'La marca está vacía o lleva un signo que no se permite.' );
		}
		$antes = self::valor( $f, $tipos[ $t ] );
		Kiju2_Textos::pedir_hash( $op, Kiju2_Html::hash( (string) $antes ) );
		if ( null === $antes || 1 !== substr_count( $antes, self::NOMBRE[ $f ] ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Esa plantilla no lleva el nombre de la web: alguien la ha cambiado a mano.' );
		}
		$nuevo = str_replace( self::NOMBRE[ $f ], $marca, $antes );
		return array( 'antes' => $antes, 'despues' => $nuevo, 'toca' => array( "seo.plantilla:{$t}" ), 'mas' => array( 'clase' => __CLASS__, 'fuente' => $f, 'clave' => $tipos[ $t ], 'antes' => $antes, 'despues' => $nuevo ) );
	}

	/** El plugin de entonces ya no está: su ajuste no se puede leer ni devolver. */
	private static function sigue( $d ) {
		return 'yoast' === $d['fuente'] ? class_exists( 'WPSEO_Options' ) : defined( 'RANK_MATH_VERSION' );
	}

	public static function estado( $obj, $d ) {
		$v = self::sigue( $d ) ? self::valor( $d['fuente'], $d['clave'] ) : null;
		return $v === $d['despues'] ? 'vigente' : ( $v === $d['antes'] ? 'original' : 'otro' );
	}

	public static function poner( $obj, $d, $sentido ) {
		if ( ! self::sigue( $d ) ) {
			throw new Kiju2_Error( 'kiju_sin_capacidad', 'El plugin de SEO que tenía esa plantilla ya no está activo.' );
		}
		$v = 'ida' === $sentido ? $d['despues'] : $d['antes'];
		try {
			if ( 'yoast' === $d['fuente'] ) {
				WPSEO_Options::set( $d['clave'], $v, 'wpseo_titles' );
			} else {
				$o                = (array) get_option( 'rank-math-options-titles', array() );
				$o[ $d['clave'] ] = $v;
				update_option( 'rank-math-options-titles', $o );
			}
		} catch ( \Throwable $e ) {
			if ( 'reponer' !== $sentido ) {
				throw $e;
			}
			unset( $e ); // Falla otro plugin al enterarse, ya guardado: abajo se comprueba el valor.
		}
		if ( self::valor( $d['fuente'], $d['clave'] ) !== $v ) {
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'El plugin de SEO no ha guardado la plantilla.', array(), $d['clave'] );
		}
	}
}
