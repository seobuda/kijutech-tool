<?php
/**
 * «comentarios.titulo»: el rótulo de los comentarios, que muchos temas escriben como H1, sale como H2. No se toca el tema: se
 * cambia la etiqueta al pintar su plantilla de comentarios.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Comentarios {
	const OPCION = 'kiju_connector_comentarios';
	/** La plantilla de comentarios que iba a usar la web. */
	public static $original = '';

	public static function activo() {
		$todas = wp_load_alloptions(); // Preguntar por una opción que no existe costaría una consulta en cada visita.
		return isset( $todas[ self::OPCION ] ) && '1' === $todas[ self::OPCION ];
	}

	private static function fresco() {
		foreach ( array( self::OPCION, 'alloptions', 'notoptions' ) as $k ) {
			wp_cache_delete( $k, 'options' );
		}
		return self::activo();
	}

	private static function hash( $si ) {
		return Kiju2_Html::hash( 'comentarios:' . ( $si ? '1' : '0' ) );
	}

	public static function leer() {
		$si = self::activo();
		return array( 'activo' => $si, 'hash' => self::hash( $si ) );
	}

	public static function planificar( $obj, $op ) {
		if ( 'web' !== $obj['tipo'] || ! isset( $op['activo'] ) || ! is_bool( $op['activo'] ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'El rótulo de los comentarios es de toda la web (sin objeto) y «activo» es verdadero o falso.' );
		}
		$si = self::fresco();
		Kiju2_Textos::pedir_hash( $op, self::hash( $si ) );
		if ( $si === $op['activo'] ) {
			throw new Kiju2_Error( 'kiju_valor', 'El rótulo de los comentarios ya está así.' );
		}
		return array( 'antes' => $si, 'despues' => $op['activo'], 'mas' => array( 'clase' => __CLASS__, 'antes' => $si, 'despues' => $op['activo'] ) );
	}

	public static function poner( $obj, $d, $sentido ) {
		$si = 'ida' === $sentido ? $d['despues'] : $d['antes'];
		if ( $si ) {
			update_option( self::OPCION, '1', true );
		} else {
			delete_option( self::OPCION );
		}
		if ( self::fresco() !== $si ) {
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'La web no ha guardado el ajuste de los comentarios.', array(), self::OPCION );
		}
	}

	public static function estado( $obj, $d ) {
		return self::fresco() === $d['despues'] ? 'vigente' : 'original';
	}

	// --- En la página ----------------------------------------------------------------------------------------------------------

	/** El último en mirar: la plantilla ya es la que de verdad se iba a pintar. */
	public static function plantilla( $ruta ) {
		if ( ! self::activo() || ! is_string( $ruta ) || ! is_file( $ruta ) ) {
			return $ruta;
		}
		self::$original = $ruta;
		return KIJU_CONNECTOR_DIR . 'includes/plantilla-comentarios.php';
	}

	/** Solo los H1 que abre la plantilla antes de la lista: lo que alguien haya escrito en un comentario se queda. */
	public static function bajar( $html ) {
		$corte = preg_match( '~<(ol|ul|li|article)\b~i', $html, $m, PREG_OFFSET_CAPTURE ) ? $m[0][1] : strlen( $html );
		$cab   = preg_replace( '~<(/?)h1(?=[\s>])~i', '<$1h2', substr( $html, 0, $corte ) );
		return null === $cab ? $html : $cab . substr( $html, $corte );
	}
}
