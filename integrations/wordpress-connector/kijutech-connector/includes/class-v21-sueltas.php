<?php
/**
 * Operaciones que van solas en su petición porque tocan archivos y tardan: imágenes, copias y plugins. Mismo orden que Kiju2_Operar: reservar la clave → candado → planificar → apuntar cómo se deshace → hacer → releer.
 *
 * Cada clase sabe: planificar( objeto, op, simular ), aplicar( plan, guardar ), estado( datos ),
 * revertir( datos, guardar ) y recuperar( datos, clave, guardar ), que deja la web como estaba si un intento anterior se cortó a medias.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Sueltas {
	const CLASES = array(
		'imagen.optimizar'  => 'Kiju2_Optimizar',
		'imagen.subir'      => 'Kiju2_Subir',
		'copia.crear'       => 'Kiju2_Copias',
		'plugin.actualizar'  => 'Kiju2_Plugins',
	);

	/** ¿Esta web puede hacer de verdad esa operación? Las que no están aquí no dependen de nada. */
	public static function admite( $op ) {
		switch ( $op ) {
			case 'imagen.optimizar':
				return Kiju2_Optimizar::posible();
			case 'copia.crear':
				return Kiju2_Copias::posible();
			case 'plugin.actualizar':
				return Kiju2_Plugins::posible();
			case 'hreflang':
				return ! Kiju2_Cabeza::otro_hreflang();
			case 'producto.campos':
				return defined( 'WC_VERSION' );
		}
		return true;
	}

	public static function hay( $nombres ) {
		return (bool) array_intersect( $nombres, array_keys( self::CLASES ) );
	}

	/** Trabajos largos: que no los corte el tiempo de PHP ni quien llama al colgar. */
	public static function sin_prisa() {
		ignore_user_abort( true );
		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( 600 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
		wp_raise_memory_limit( 'image' );
	}

	private static function respuesta( $op, $p, $id, $simulado ) {
		$c = array( 'id' => $id, 'op' => $op, 'ref' => '' === $p['ref'] ? null : $p['ref'], 'antes' => $p['antes'], 'despues' => $p['despues'] );
		$r = array( 'ok' => true, 'simulado' => $simulado, 'repetido' => false, 'cambios' => array(), 'errores' => array(), 'objeto' => null, 'url' => home_url( '/' ), 'purgado' => array() );
		if ( 'medio' === $p['tipo'] && $p['id'] && get_post( $p['id'] ) ) {
			$x           = get_post( $p['id'] );
			$r['objeto'] = Kiju2_Objeto::referencia( $x );
			$r['url']    = Kiju2_Objeto::url( $x );
			$c['objeto'] = $r['objeto'];
		}
		$r['cambios'][] = $c;
		return $r;
	}

	public static function ejecutar( $clave, $objeto, $ops ) {
		if ( 1 !== count( $ops ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Esa operación va sola en su petición.' );
		}
		$op = $ops[0];
		$h  = self::CLASES[ $op['op'] ];
		if ( ! $clave ) {
			$p = $h::planificar( $objeto, $op, true );
			return self::respuesta( $op['op'], $p, null, true );
		}
		self::sin_prisa();
		$medio   = 'imagen.optimizar' === $op['op'] ? Kiju2_Objeto::abrir( $objeto )['id'] : 0;
		$candado = Kiju2_Almacen::bloquear( $h::TIPO, $medio );
		try {
			$p       = $h::planificar( $objeto, $op, false );
			$ver     = array( $p['antes'], $p['despues'] );
			$id      = Kiju2_Almacen::preparar( $clave, 0, $p['tipo'], $p['id'], $op['op'], $p['ref'], array( 'ver' => $ver, 'suelta' => $p['datos'] ) );
			$guardar = self::guardar( $id, $ver );
			$p       = $h::aplicar( $p, $id, $guardar ) + $p;
			Kiju2_Almacen::actualizar( $id, array( 'estado' => 'vigente', 'objeto_id' => $p['id'], 'datos' => array( 'ver' => array( $p['antes'], $p['despues'] ), 'suelta' => $p['datos'] ) ) );
			Kiju2_Operar::apuntar( 'operar', array( 'tipo' => $p['tipo'], 'id' => $p['id'] ), 'ok', array( 'clave' => $clave, 'ops' => array( $op['op'] ), 'cambios' => array( $id ) ) );
			$r            = self::respuesta( $op['op'], $p, $id, false );
			$r['purgado'] = isset( $p['purgado'] ) ? $p['purgado'] : array();
			return $r;
		} catch ( Kiju2_Error $e ) {
			throw 'kiju_a_medias' !== $e->codigo && self::pendiente( $clave ) ? self::a_medias() : $e;
		} catch ( \Throwable $e ) {
			Kiju2_Operar::apuntar( 'operar', null, 'error', array( 'op' => $op['op'], 'fallo' => substr( $e->getMessage(), 0, 300 ) ) );
			if ( self::pendiente( $clave ) ) {
				throw self::a_medias();
			}
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'Algo ha fallado en la web al hacer el cambio: se ha dejado como estaba.', array(), Kiju2_Error::donde( $e ) );
		} finally {
			Kiju2_Almacen::liberar( $candado );
		}
	}

	private static function a_medias() {
		return new Kiju2_Error( 'kiju_a_medias', 'Algo ha fallado en la web y no se ha podido reponer del todo: se reintentará solo cada hora.' );
	}

	/** Con qué apunta cada clase en su fila por dónde va. */
	private static function guardar( $id, $ver ) {
		return function ( $datos ) use ( $id, $ver ) {
			Kiju2_Almacen::actualizar( $id, array( 'datos' => array( 'ver' => $ver, 'suelta' => $datos ) ) );
		};
	}

	/** ¿Queda algo por reponer de esa petición? Mientras exista la copia de los originales, o lo subido, sí. */
	public static function pendiente( $clave ) {
		foreach ( Kiju2_Almacen::de_clave( $clave ) as $f ) {
			$d = isset( $f->datos['suelta'] ) && 'preparado' === $f->estado ? $f->datos['suelta'] : array();
			if ( ( ! empty( $d['caja'] ) && Kiju2_Caja::existe( $d['caja'] ) ) || ( ! empty( $d['archivo'] ) && 'imagen.subir' === $f->op && Kiju2_Subir::queda( $d ) ) ) {
				return true;
			}
		}
		return false;
	}

	/** Un intento anterior se cortó. Devuelve su respuesta si llegó a hacerse entero, o null si hay que volver a empezar. */
	public static function retomar( $clave, $f ) {
		$h       = self::CLASES[ $f->op ];
		$candado = Kiju2_Almacen::bloquear( $f->tipo, $f->objeto_id );
		try {
			if ( 'vigente' !== $f->estado && 'vigente' !== $h::estado( $f->datos['suelta'] ) ) {
				try {
					$h::recuperar( $f->datos['suelta'], $clave, self::guardar( $f->id, $f->datos['ver'] ) );
				} catch ( Kiju2_Error $e ) {
					throw in_array( $e->codigo, array( 'kiju_a_medias', 'kiju_ocupada' ), true ) ? $e : self::a_medias();
				}
				global $wpdb;
				$wpdb->delete( Kiju2_Almacen::t( 'cambios' ), array( 'id' => $f->id ) );
				return null;
			}
			$d = $f->datos['suelta'];
			Kiju2_Almacen::actualizar( $f->id, array( 'estado' => 'vigente' ) );
			$p = array( 'tipo' => $f->tipo, 'id' => isset( $d['id'] ) ? intval( $d['id'] ) : $f->objeto_id, 'ref' => $f->ref, 'antes' => $f->datos['ver'][0], 'despues' => $f->datos['ver'][1] );
			$r = self::respuesta( $f->op, $p, $f->id, false );
			Kiju2_Almacen::terminar( $clave, $r );
			return array_merge( $r, array( 'repetido' => true ) );
		} finally {
			Kiju2_Almacen::liberar( $candado );
		}
	}

	/** Intentos que murieron y que nadie ha repetido: se dejan como estaban (tarea horaria). */
	public static function recoger() {
		global $wpdb;
		$c = Kiju2_Almacen::t( 'cambios' );
		$p = Kiju2_Almacen::t( 'peticiones' );
		foreach ( $wpdb->get_col( $wpdb->prepare( "SELECT c.clave FROM {$c} c JOIN {$p} p ON p.clave = c.clave WHERE c.estado = 'preparado' AND p.estado = 'en_curso' AND p.creada < %s AND c.op IN ('" . implode( "','", array_keys( self::CLASES ) ) . "')", gmdate( 'Y-m-d H:i:s', time() - 600 ) ) ) as $clave ) {
			try {
				self::sin_prisa();
				if ( ! self::retomar( $clave, Kiju2_Almacen::de_clave( $clave )[0] ) ) {
					Kiju2_Almacen::soltar( $clave );
				}
			} catch ( \Throwable $e ) {
				Kiju2_Operar::apuntar( 'recuperar', null, 'error', array( 'clave' => $clave, 'fallo' => substr( $e->getMessage(), 0, 300 ) ) );
			}
		}
	}

	public static function estado( $f ) {
		$h = self::CLASES[ $f->op ];
		return 'vigente' === $h::estado( $f->datos['suelta'] ) ? 'vigente' : 'divergido';
	}

	/** Devuelve array( estado, motivo ): deshecho, ya_deshecho o divergido. */
	public static function revertir( $f ) {
		self::sin_prisa();
		$h = self::CLASES[ $f->op ];
		$e = $h::estado( $f->datos['suelta'] );
		if ( 'antes' === $e ) {
			return array( 'ya_deshecho', null );
		}
		// «a_medias»: una vuelta atrás anterior se cortó y todo lo que hay es de antes o nuestro. Se termina.
		if ( ! in_array( $e, array( 'vigente', 'a_medias' ), true ) ) {
			return array( 'divergido', 'editado_despues' );
		}
		try {
			$motivo = $h::revertir( $f->datos['suelta'], self::guardar( $f->id, $f->datos['ver'] ) );
		} catch ( Kiju2_Error $e ) {
			if ( 'kiju_a_medias' === $e->codigo && 'antes' === $h::estado( $f->datos['suelta'] ) ) {
				// Ya está como antes: el error solo avisa de que la web sigue mal.
				Kiju2_Almacen::actualizar( $f->id, array( 'estado' => 'deshecho', 'deshecho' => current_time( 'mysql', true ) ) );
			}
			throw $e;
		}
		return $motivo ? array( 'divergido', $motivo ) : array( 'deshecho', null );
	}
}
