<?php
/**
 * Seguimiento de cada cambio de texto para poder comprobarlo y deshacerlo POR SEPARADO.
 *
 * Se guarda la región (el párrafo completo, con su etiqueta), qué trozos se cambiaron dentro y el entorno. Para deshacer se
 * busca esa región exacta en la página de hoy: si alguien editó otro párrafo, sigue estando y se deshace; si editó el mismo,
 * ya no está y se responde «divergido» sin tocar nada. Los cambios propios posteriores actualizan la región guardada.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Rastro {
	const ENTORNO = 160;

	public static function orden( $a, $b ) {
		return $a[1] !== $b[1] ? $a[1] - $b[1] : $a[2] - $b[2];
	}

	/** Aplica sustituciones de un campo sobre su texto. Dos que se pisan son un error de la petición. */
	public static function aplicar( $texto, $reps ) {
		usort( $reps, array( __CLASS__, 'orden' ) );
		$out = '';
		$pos = 0;
		$ant = null;
		foreach ( $reps as $r ) {
			if ( $r[1] < $pos || ( $ant && $ant[1] === $r[1] && $ant[2] === $r[2] ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Dos operaciones de la misma petición cambian el mismo trozo.' );
			}
			$out .= substr( $texto, $pos, $r[1] - $pos ) . $r[3];
			$pos  = $r[2];
			$ant  = $r;
		}
		return $out . substr( $texto, $pos );
	}

	/**
	 * Dónde queda un rango tras aplicar sustituciones: array( ini, fin ) o null si alguna lo tapa. Con $borde, una inserción
	 * hecha «dentro» de un segmento justo en el borde del rango cuenta como interior.
	 */
	public static function mapear( $ini, $fin, $reps, $borde ) {
		$a = $ini;
		$b = $fin;
		foreach ( $reps as $r ) {
			$d     = strlen( $r[3] ) - ( $r[2] - $r[1] );
			$filo  = $borde && $r[4] && $r[1] === $r[2] && ( $r[1] === $ini || $r[1] === $fin );
			if ( $filo ) {
				$b += $d;
			} elseif ( $r[2] <= $ini ) {
				$a += $d;
				$b += $d;
			} elseif ( $r[1] >= $fin ) {
				continue;
			} elseif ( $r[1] >= $ini && $r[2] <= $fin ) {
				$b += $d;
			} else {
				return null;
			}
		}
		return array( $a, $b );
	}

	/** Datos de seguimiento de un cambio recién aplicado. $h: lector del texto ya cambiado. $todas: sustituciones del campo. */
	public static function crear( $h, $region, $propias, $todas, $viejo ) {
		list( $campo, $ini, $fin, $tipo ) = $region;
		$frags = array();
		$pos   = array();
		foreach ( $propias as $r ) {
			$antes = 0;
			foreach ( $todas as $t ) {
				if ( $t !== $r && self::orden( $t, $r ) < 0 ) {
					$antes += strlen( $t[3] ) - ( $t[2] - $t[1] );
				}
			}
			$p       = $r[1] + $antes;
			$pos[]   = $p;
			$frags[] = array( 'antes' => substr( $viejo, $r[1], $r[2] - $r[1] ), 'orig' => $r[3], 'ahora' => $r[3] );
		}
		if ( 'nuevo' === $tipo || 'borrado' === $tipo ) {
			$rango = array( $pos[0], $pos[0] + strlen( $propias[0][3] ) );
		} else {
			$rango = self::mapear( $ini, $fin, $todas, true );
		}
		foreach ( $frags as $i => $f ) {
			$frags[ $i ]['off'] = $pos[ $i ] - $rango[0];
		}
		return self::entorno( $h, array( 'campo' => $campo, 'tipo' => $tipo, 'frags' => $frags ), $rango );
	}

	private static function entorno( $h, $d, $rango ) {
		$d['pos']    = $rango[0];
		$d['region'] = substr( $h->h, $rango[0], $rango[1] - $rango[0] );
		$d['delante'] = self::entero( substr( $h->h, max( 0, $rango[0] - self::ENTORNO ), min( self::ENTORNO, $rango[0] ) ) );
		$d['detras']  = self::entero( substr( $h->h, $rango[1], self::ENTORNO ) );
		if ( 'borrado' === $d['tipo'] ) {
			// Un hueco se localiza por sus vecinos: el texto de antes, el de después y lo que hay entre ellos y el hueco.
			$d['vecinos'] = array( null, null );
			foreach ( $h->segmentos as $s ) {
				$t = substr( $h->h, $s['region'][0], $s['region'][1] - $s['region'][0] );
				if ( $s['region'][1] <= $rango[0] ) {
					$d['vecinos'][0] = array( $t, substr( $h->h, $s['region'][1], $rango[0] - $s['region'][1] ) );
				} elseif ( $s['region'][0] >= $rango[0] ) {
					$d['vecinos'][1] = array( $t, substr( $h->h, $rango[0], $s['region'][0] - $rango[0] ) );
					break;
				}
			}
			$d['todo'] = Kiju2_Html::hash( $h->h );
		}
		return $d;
	}

	/** Recorta letras partidas por los extremos (UTF-8). */
	private static function entero( $s ) {
		$s = preg_replace( '~^[\x80-\xBF]+~', '', $s );
		return preg_replace( '~(?:[\xC0-\xFF]|[\xE0-\xFF][\x80-\xBF]|[\xF0-\xFF][\x80-\xBF]{2})$~', '', $s );
	}

	/** array( campo, ini, fin ) donde está hoy el cambio, o null. */
	public static function localizar( $doc, $d ) {
		$campos = array( $d['campo'] );
		if ( 0 === strpos( $d['campo'], 'el:' ) ) {
			// Si alguien reordenó las filas de un acordeón, el texto está en otra fila del mismo elemento.
			$id  = explode( ':', $d['campo'] )[1];
			$fin = strrchr( '.' . substr( $d['campo'], strlen( "el:{$id}:" ) ), '.' );
			foreach ( array_keys( $doc->campos ) as $c ) {
				if ( $c !== $d['campo'] && 0 === strpos( $c, "el:{$id}:" ) && substr( '.' . substr( $c, strlen( "el:{$id}:" ) ), -strlen( $fin ) ) === $fin ) {
					$campos[] = $c;
				}
			}
		}
		foreach ( $campos as $c ) {
			if ( isset( $doc->campos[ $c ] ) ) {
				$h = $doc->html( $c );
				$r = 'borrado' === $d['tipo'] ? self::hueco( $h, $d ) : self::region( $h, $d );
				if ( $r ) {
					return array( $c, $r[0], $r[1] );
				}
			}
		}
		return null;
	}

	private static function region( $h, $d ) {
		$mejor  = null;
		$puntos = -1;
		foreach ( self::apariciones( $h, $d['region'], 'etiqueta' !== $d['tipo'] ) as $p ) {
			$q = $p + strlen( $d['region'] );
			$x = self::comun( strrev( $d['delante'] ), strrev( substr( $h->h, max( 0, $p - self::ENTORNO ), min( self::ENTORNO, $p ) ) ) ) + self::comun( $d['detras'], substr( $h->h, $q, self::ENTORNO ) );
			if ( $x > $puntos || ( $x === $puntos && abs( $p - $d['pos'] ) < abs( $mejor - $d['pos'] ) ) ) {
				$mejor  = $p;
				$puntos = $x;
			}
		}
		return null === $mejor ? null : array( $mejor, $mejor + strlen( $d['region'] ) );
	}

	/** Posiciones de un trozo; si es un texto completo, solo donde empieza y acaba un texto completo. */
	private static function apariciones( $h, $t, $completo ) {
		$out = array();
		if ( '' === trim( $t ) ) {
			return $out;
		}
		$a = strlen( $t ) - strlen( ltrim( $t ) );
		$b = strlen( rtrim( $t ) );
		$p = 0;
		while ( false !== ( $p = strpos( $h->h, $t, $p ) ) ) {
			if ( ! $completo || ( isset( $h->inicios[ $p + $a ] ) && isset( $h->fines[ $p + $b ] ) ) ) {
				$out[] = $p;
			}
			$p++;
		}
		return $out;
	}

	private static function hueco( $h, $d ) {
		if ( Kiju2_Html::hash( $h->h ) === $d['todo'] ) {
			return array( $d['pos'], $d['pos'] );
		}
		$sitios = array( array(), array() );
		foreach ( $d['vecinos'] as $i => $v ) {
			if ( ! $v ) {
				continue;
			}
			foreach ( self::apariciones( $h, $v[0], true ) as $p ) {
				$q = $p + strlen( $v[0] );
				if ( 0 === $i && substr( $h->h, $q, strlen( $v[1] ) ) === $v[1] ) {
					$sitios[0][] = $q + strlen( $v[1] );
				} elseif ( 1 === $i && $p >= strlen( $v[1] ) && substr( $h->h, $p - strlen( $v[1] ), strlen( $v[1] ) ) === $v[1] ) {
					$sitios[1][] = $p - strlen( $v[1] );
				}
			}
		}
		$los_dos = array_values( array_intersect( $sitios[0], $sitios[1] ) );
		foreach ( array( $los_dos, $sitios[0], $sitios[1] ) as $l ) {
			if ( 1 === count( $l ) ) {
				return array( $l[0], $l[0] );
			}
		}
		return null;
	}

	private static function comun( $a, $b ) {
		$n = min( strlen( $a ), strlen( $b ) );
		$i = 0;
		while ( $i < $n && $a[ $i ] === $b[ $i ] ) {
			$i++;
		}
		return $i;
	}

	/** Todos los trozos siguen como los dejó este cambio (nadie, ni otro cambio nuestro, los ha vuelto a tocar). */
	public static function intacto( $d ) {
		foreach ( $d['frags'] as $f ) {
			if ( $f['ahora'] !== $f['orig'] ) {
				return false;
			}
		}
		return true;
	}

	/** Sustituciones que devuelven el cambio a como estaba. $sitio: el de localizar(). */
	public static function inversas( $d, $sitio ) {
		$out = array();
		foreach ( $d['frags'] as $f ) {
			$i     = $sitio[1] + $f['off'];
			$out[] = array( $sitio[0], $i, $i + strlen( $f['ahora'] ), $f['antes'], ! in_array( $d['tipo'], array( 'nuevo', 'borrado' ), true ) );
		}
		return $out;
	}

	/** Actualiza el seguimiento de un cambio anterior tras aplicar otras sustituciones en su campo. Null si lo han tapado. */
	public static function mover( $d, $sitio, $reps, $h_nuevo ) {
		$rango = self::mapear( $sitio[1], $sitio[2], $reps, 'seg' === $d['tipo'] || 'nuevo' === $d['tipo'] );
		if ( ! $rango || ( $rango[0] === $rango[1] && $sitio[1] < $sitio[2] ) ) {
			return null; // Tapado o borrado entero.
		}
		foreach ( $d['frags'] as $i => $f ) {
			$ini = $sitio[1] + $f['off'];
			$r   = self::mapear( $ini, $ini + strlen( $f['ahora'] ), $reps, false );
			if ( ! $r ) {
				return null;
			}
			$d['frags'][ $i ]['off']   = $r[0] - $rango[0];
			$d['frags'][ $i ]['ahora'] = substr( $h_nuevo->h, $r[0], $r[1] - $r[0] );
		}
		$d['campo'] = $sitio[0];
		return self::entorno( $h_nuevo, $d, $rango );
	}
}
