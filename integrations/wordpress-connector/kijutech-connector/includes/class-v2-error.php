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

	public function __construct( $codigo, $mensaje, $errores = array() ) {
		parent::__construct( $mensaje );
		$this->codigo  = $codigo;
		$this->errores = $errores;
	}

	public function estado() {
		return isset( self::ESTADOS[ $this->codigo ] ) ? self::ESTADOS[ $this->codigo ] : 500;
	}
}
