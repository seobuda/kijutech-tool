<?php
/**
 * Error del protocolo 2: código corto del contrato, estado HTTP y mensaje en castellano. Dentro del plugin se lanza; la capa
 * REST lo convierte en respuesta. Nunca lleva rutas del servidor ni consultas.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Error extends Exception {
	const ESTADOS = array(
		'kiju_no_objeto'         => 404,
		'kiju_no_editable'       => 409,
		'kiju_cambiada'          => 409,
		'kiju_ocupada'           => 409,
		'kiju_solo_lectura'      => 423,
		'kiju_sin_capacidad'     => 501,
		'kiju_valor'             => 422,
		'kiju_no_encontrado'     => 422,
		'kiju_bucle'             => 422,
		'kiju_guardado_distinto' => 500,
		'kiju_a_medias'          => 500,
	);

	public $codigo;
	public $errores = array();
	/** Qué difiere en un guardado rechazado: nombres de campos o rutas, nunca su contenido. */
	public $detalle;

	public function __construct( $codigo, $mensaje, $errores = array(), $detalle = null ) {
		parent::__construct( $mensaje );
		$this->codigo  = $codigo;
		$this->errores = $errores;
		$this->detalle = null === $detalle ? null : substr( preg_replace( '~[^\w.,:@ \-/\\\\]~', '?', $detalle ), 0, 300 );
	}

	/** El mismo detalle para un fallo ajeno: su clase y dónde saltó, sin la ruta del servidor ni el mensaje, que puede llevar datos. */
	public static function donde( $e ) {
		$f = str_replace( '\\', '/', $e->getFile() );
		foreach ( array( WP_CONTENT_DIR, ABSPATH ) as $raiz ) {
			$raiz = trailingslashit( str_replace( '\\', '/', $raiz ) );
			if ( 0 === strpos( $f, $raiz ) ) {
				return strtok( get_class( $e ), "\0" ) . ': ' . substr( $f, strlen( $raiz ) ) . ':' . $e->getLine();
			}
		}
		return strtok( get_class( $e ), "\0" ) . ': ' . basename( $f ) . ':' . $e->getLine();
	}

	public function estado() {
		return isset( self::ESTADOS[ $this->codigo ] ) ? self::ESTADOS[ $this->codigo ] : 500;
	}
}
