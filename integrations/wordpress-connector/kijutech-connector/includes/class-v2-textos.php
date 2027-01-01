<?php
/**
 * Operaciones de texto, enlace e imagen. Cada una se traduce a sustituciones por posición sobre el documento ORIGINAL
 * (todas las referencias y hash de una petición se resuelven contra lo leído, nunca contra lo ya modificado) y a cambios de
 * ajustes de Elementor. Aquí no se guarda nada.
 *
 * Resultado de compilar(): array(
 *   'reps'   => array( campo, ini, fin, nuevo, dentro ),  «dentro»: edita un segmento que ya existe
 *   'region' => array( campo, ini, fin, 'seg' | 'etiqueta' | 'nuevo' | 'borrado' ),
 *   'arbol'  => array( id, ruta, antes, despues ) | null, 'widget' => … | null, 'alt' => array( medio, antes, despues ) | null,
 *   'antes', 'despues' )
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Textos {
	const EN_LINEA = array( 'a', 'strong', 'b', 'em', 'i', 'br', 'span' );

	public static function compilar( $doc, $op ) {
		$base = array( 'reps' => array(), 'region' => null, 'arbol' => null, 'widget' => null, 'alt' => null, 'antes' => null, 'despues' => null );
		if ( 0 === strpos( $op['op'], 'seccion.' ) ) {
			return Kiju2_Secciones::compilar( $doc, $op ) + $base;
		}
		if ( 0 === strpos( $op['op'], 'menu.' ) ) {
			return Kiju2_Menus::compilar( $doc, $op ) + $base;
		}
		switch ( $op['op'] ) {
			case 'texto.enlace':
				$r = self::enlazar( $doc, $op );
				break;
			case 'texto.sustituir':
				$r = self::sustituir( $doc, $op );
				break;
			case 'texto.insertar':
				$r = self::insertar( $doc, $op );
				break;
			case 'texto.borrar':
				$r = self::borrar( $doc, $op );
				break;
			case 'texto.nivel':
				$r = self::nivel( $doc, $op );
				break;
			case 'enlace.editar':
				$r = self::editar_enlace( $doc, $op );
				break;
			default:
				$r = self::alt( $doc, $op );
		}
		return $r + $base;
	}

	public static function pedir_hash( $op, $real ) {
		if ( ! isset( $op['hash'] ) || ! is_string( $op['hash'] ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Falta el hash de lo que se quiere cambiar.' );
		}
		if ( ! hash_equals( $real, $op['hash'] ) ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'Ese texto ha cambiado desde que se leyó.' );
		}
	}

	public static function sin_cambios() {
		return new Kiju2_Error( 'kiju_valor', 'El valor nuevo es igual que el actual.' );
	}

	/** array( campo, lector, segmento ) ya comprobados. */
	public static function segmento( $doc, $op ) {
		list( $campo, $clase, $n ) = Kiju2_Documento::partir( isset( $op['ref'] ) ? $op['ref'] : null );
		if ( '' !== $clase ) {
			throw new Kiju2_Error( 'kiju_valor', 'Esa referencia no es de un texto.' );
		}
		$h = isset( $doc->campos[ $campo ] ) ? $doc->html( $campo ) : null;
		if ( ! $h || ! isset( $h->segmentos[ $n ] ) ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'Ese texto ya no está en la página.' );
		}
		$s = $h->segmentos[ $n ];
		self::pedir_hash( $op, $s['hash'] );
		if ( ! $s['editable'] ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Ese texto no se puede cambiar desde aquí.' );
		}
		return array( $campo, $h, $s );
	}

	private static function region( $campo, $s ) {
		return array( $campo, $s['region'][0], $s['region'][1], 'seg' );
	}

	// --- Operaciones -----------------------------------------------------------------------------------------------------

	private static function enlazar( $doc, $op ) {
		list( $campo, $h, $s ) = self::segmento( $doc, $op );
		if ( ! $s['enlazable'] ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'En ese texto no se puede poner un enlace.' );
		}
		$ancla = isset( $op['ancla'] ) && is_string( $op['ancla'] ) ? $op['ancla'] : '';
		$n     = isset( $op['n'] ) ? $op['n'] : 1;
		if ( '' === trim( $ancla ) || trim( $ancla ) !== $ancla || strlen( $ancla ) > 400 || ! is_int( $n ) || $n < 1 ) {
			throw new Kiju2_Error( 'kiju_valor', 'Hace falta un ancla sin espacios sobrantes y «n» desde 1.' );
		}
		$url = Kiju2_Objeto::url_nueva( isset( $op['url'] ) ? $op['url'] : null );
		$p   = $h->aparicion( $s, $ancla, $n );
		if ( ! $p ) {
			throw new Kiju2_Error( 'kiju_no_encontrado', 'Esa aparición del ancla no está en el texto, está partida o cae a media palabra.' );
		}
		$a       = '<a href="' . Kiju2_Objeto::atributo( $url ) . '"' . ( empty( $op['nueva_pestana'] ) ? '' : ' target="_blank" rel="noopener"' ) . '>';
		$i       = $p[0] - $s['ini'];
		$f       = $p[1] - $s['ini'];
		$despues = substr( $s['html'], 0, $i ) . $a . substr( $s['html'], $i, $f - $i ) . '</a>' . substr( $s['html'], $f );
		return array(
			'reps'    => array( array( $campo, $p[0], $p[0], $a, true ), array( $campo, $p[1], $p[1], '</a>', true ) ),
			'region'  => self::region( $campo, $s ),
			'antes'   => $s['html'],
			'despues' => $despues,
		);
	}

	private static function sustituir( $doc, $op ) {
		list( $campo, , $s ) = self::segmento( $doc, $op );
		$i                   = $doc->info[ $campo ];
		$con_a               = ! ( $i['llano'] && ! $i['admite_a'] );
		$nuevo               = self::linea_html( isset( $op['html'] ) ? $op['html'] : null, $s['html'], $con_a );
		if ( $nuevo === $s['html'] ) {
			throw self::sin_cambios();
		}
		return array(
			'reps'    => array( array( $campo, $s['ini'], $s['fin'], $nuevo, true ) ),
			'region'  => self::region( $campo, $s ),
			'antes'   => $s['html'],
			'despues' => $nuevo,
		);
	}

	private static function insertar( $doc, $op ) {
		list( $campo, $h, $s ) = self::segmento( $doc, $op );
		$antes                 = isset( $op['posicion'] ) ? $op['posicion'] : 'despues';
		if ( ! in_array( $antes, array( 'antes', 'despues' ), true ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'La posición es «antes» o «despues».' );
		}
		$antes = 'antes' === $antes;
		$info  = $doc->info[ $campo ];
		if ( $info['llano'] ) {
			// Un título o un botón de Elementor no admite párrafos: va un widget de texto al lado.
			if ( false !== strpos( $info['ruta'], '.' ) ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'Dentro de ese elemento no caben párrafos.' );
			}
			$html = self::bloques( isset( $op['bloques'] ) ? $op['bloques'] : null, 'elementor', false );
			$w    = array( 'id' => substr( md5( uniqid( '', true ) . wp_rand() ), 0, 7 ), 'elType' => 'widget', 'settings' => array( 'editor' => $html ), 'elements' => array(), 'widgetType' => 'text-editor' );
			return array( 'widget' => array( 'junto' => $info['id'], 'antes' => $antes, 'elemento' => $w ), 'antes' => '', 'despues' => $html );
		}
		if ( $s['en_a'] ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Ese texto está dentro de un enlace.' );
		}
		$html = self::bloques( isset( $op['bloques'] ) ? $op['bloques'] : null, $doc->editor, $s['autop'] && ! $s['ext'] );
		$r    = self::sitio( $h, $s );
		$sep  = 'elementor' === $doc->editor ? "\n" : "\n\n";
		$pos  = $antes ? $r[0] : $r[1];
		$txt  = $antes ? $html . $sep : $sep . $html;
		return array(
			'reps'    => array( array( $campo, $pos, $pos, $txt, false ) ),
			'region'  => array( $campo, $pos, $pos, 'nuevo' ),
			'antes'   => '',
			'despues' => $html,
		);
	}

	/** Trozo completo al lado del que cabe un párrafo: fuera de listas, tablas, citas y botones. */
	public static function sitio( $h, $s ) {
		$b = $s['bloque'];
		if ( null !== $b ) {
			$hijos  = array( 'core/list-item', 'core/button' );
			$padres = array( 'core/quote', 'core/pullquote', 'core/list', 'core/list-item', 'core/buttons', 'core/gallery' );
			while ( null !== $h->bloques[ $b ]['padre'] && ( in_array( $h->bloques[ $b ]['n'], $hijos, true ) || in_array( $h->bloques[ $h->bloques[ $b ]['padre'] ]['n'], $padres, true ) ) ) {
				$b = $h->bloques[ $b ]['padre'];
			}
			if ( null === $h->bloques[ $b ]['cierre_fin'] ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'El bloque no está bien cerrado.' );
			}
			return array( $h->bloques[ $b ]['ini'], $h->bloques[ $b ]['cierre_fin'] );
		}
		foreach ( $s['anc'] as $i ) {
			$e = $h->elemento( $i );
			if ( in_array( $e['n'], array( 'ul', 'ol', 'dl', 'table', 'blockquote', 'figure' ), true ) ) {
				if ( null === $e['cierre_fin'] ) {
					throw new Kiju2_Error( 'kiju_no_editable', 'La lista o la tabla no está bien cerrada.' );
				}
				return array( $e['ini'], $e['cierre_fin'] );
			}
		}
		if ( ! $s['ext'] && ! $s['autop'] && $s['el'] && ! in_array( $s['el'], Kiju2_Html::CAJAS, true ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Al lado de ese texto no cabe un párrafo.' );
		}
		return $s['ext'] ? $s['ext'] : array( $s['ini'], $s['fin'] );
	}

	private static function borrar( $doc, $op ) {
		list( $campo, $h, $s ) = self::segmento( $doc, $op );
		$no                    = new Kiju2_Error( 'kiju_no_editable', 'Ese texto no se puede quitar sin romper la página.' );
		if ( $doc->info[ $campo ]['llano'] || 'td' === $s['tipo'] || $s['en_a'] ) {
			throw $no;
		}
		if ( $s['bloque_propio'] ) {
			$b = $s['bloque'];
			while ( null !== $h->bloques[ $b ]['padre'] && in_array( $h->bloques[ $h->bloques[ $b ]['padre'] ]['n'], array( 'core/list', 'core/quote', 'core/buttons', 'core/list-item' ), true ) ) {
				$p = $h->bloques[ $h->bloques[ $b ]['padre'] ];
				// Solo se sube si el padre se quedaría vacío.
				$resto = substr( $h->h, $p['fin'], $h->bloques[ $b ]['ini'] - $p['fin'] ) . substr( $h->h, $h->bloques[ $b ]['cierre_fin'], $p['cierre_ini'] - $h->bloques[ $b ]['cierre_fin'] );
				if ( null === $p['cierre_ini'] || '' !== trim( preg_replace( '~<[^>]*>~', '', $resto ) ) || false !== strpos( $resto, '<!--' ) || false !== stripos( $resto, '<img' ) ) {
					break;
				}
				$b = $h->bloques[ $b ]['padre'];
			}
			$r = array( $h->bloques[ $b ]['ini'], $h->bloques[ $b ]['cierre_fin'] );
		} elseif ( $s['ext'] ) {
			if ( ! preg_match( '~^(p|h[1-6]|li|blockquote|figcaption|div)$~', $s['el'] ) || ( 'div' === $s['el'] && null !== $s['bloque'] ) ) {
				throw $no;
			}
			$r   = $s['ext'];
			$anc = $s['anc'];
			array_pop( $anc );
			while ( $anc ) {
				$e = $h->elemento( array_pop( $anc ) );
				if ( ! in_array( $e['n'], array( 'ul', 'ol', 'blockquote', 'li' ), true ) || null === $e['cierre_fin'] || '' !== trim( substr( $h->h, $e['fin'], $r[0] - $e['fin'] ) . substr( $h->h, $r[1], $e['cierre_ini'] - $r[1] ) ) ) {
					break;
				}
				if ( null !== $s['bloque'] ) {
					throw $no;
				}
				$r = array( $e['ini'], $e['cierre_fin'] );
			}
		} elseif ( $s['autop'] ) {
			$r = array( $s['ini'], $s['fin'] );
		} else {
			throw $no;
		}
		$fuera = substr( $h->h, $r[0], $r[1] - $r[0] );
		// Con su separación: los espacios de detrás o, si es lo último, los de delante.
		$r[1] += strspn( $h->h, " \t\r\n", $r[1] );
		if ( $r[1] >= strlen( $h->h ) ) {
			$r[0] = strlen( rtrim( substr( $h->h, 0, $r[0] ), " \t\r\n" ) );
		}
		return array(
			'reps'    => array( array( $campo, $r[0], $r[1], '', false ) ),
			'region'  => array( $campo, $r[0], $r[1], 'borrado' ),
			'antes'   => $fuera,
			'despues' => '',
		);
	}

	private static function nivel( $doc, $op ) {
		list( $campo, $h, $s ) = self::segmento( $doc, $op );
		$nuevo                 = isset( $op['nivel'] ) ? $op['nivel'] : null;
		if ( ! is_int( $nuevo ) || $nuevo < 1 || $nuevo > 6 ) {
			throw new Kiju2_Error( 'kiju_valor', 'El nivel va de 1 a 6.' );
		}
		if ( ! preg_match( '~^h[1-6]$~', $s['tipo'] ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Ese texto no es un encabezado.' );
		}
		if ( $s['tipo'] === "h{$nuevo}" ) {
			throw self::sin_cambios();
		}
		$out = array( 'antes' => $s['tipo'], 'despues' => "h{$nuevo}" );
		if ( null === $s['el'] ) {
			$i      = $doc->info[ $campo ];
			$ajuste = Kiju2_Documento::TITULARES[ $i['widget'] ][1];
			return $out + array( 'arbol' => array( $i['id'], $ajuste, Kiju2_Documento::valor( $doc->arbol, $i['id'], $ajuste ), "h{$nuevo}" ) );
		}
		$e = $h->elemento( $s['el_i'] );
		if ( null === $e['cierre_ini'] ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'El encabezado no está bien cerrado.' );
		}
		$reps = array( array( $campo, $e['ini'] + 1, $e['ini'] + 3, "h{$nuevo}", true ), array( $campo, $e['cierre_ini'] + 2, $e['cierre_ini'] + 4, "h{$nuevo}", true ) );
		if ( null !== $s['bloque'] ) {
			$b = $h->bloques[ $s['bloque'] ];
			if ( 'core/heading' === $b['n'] ) {
				$reps[] = self::nivel_bloque( $campo, $h, $b, $nuevo );
			} elseif ( preg_match( '~"(level|\w*tag\w*)"~i', $b['json'] ) ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'Ese bloque guarda el nivel a su manera.' );
			}
		}
		return $out + array( 'reps' => $reps, 'region' => self::region( $campo, $s ) );
	}

	/** El nivel también va en el comentario del bloque: se cambia solo ese número. */
	private static function nivel_bloque( $campo, $h, $b, $nuevo ) {
		$com = substr( $h->h, $b['ini'], $b['fin'] - $b['ini'] );
		if ( '' === $b['json'] ) {
			$p = $b['ini'] + strpos( $com, 'heading' ) + 7;
			return array( $campo, $p, $p, ' {"level":' . $nuevo . '}', true );
		}
		$json  = $b['ini'] + strpos( $com, '{' );
		$datos = json_decode( $b['json'], true );
		if ( is_array( $datos ) && ! array_key_exists( 'level', $datos ) ) {
			return array( $campo, $json + 1, $json + 1, '"level":' . $nuevo . ( $datos ? ',' : '' ), true );
		}
		if ( is_array( $datos ) && preg_match( '~"level"\s*:\s*(\d)~', $b['json'], $m, PREG_OFFSET_CAPTURE ) ) {
			$prueba         = json_decode( substr_replace( $b['json'], (string) $nuevo, $m[1][1], 1 ), true );
			$datos['level'] = $nuevo;
			if ( $prueba === $datos ) {
				return array( $campo, $json + $m[1][1], $json + $m[1][1] + 1, (string) $nuevo, true );
			}
		}
		throw new Kiju2_Error( 'kiju_no_editable', 'No se entiende el bloque del encabezado.' );
	}

	/** El JSON del bloque repite ese valor: cambiar solo el HTML lo daría por dañado. */
	private static function en_json( $h, $bloque, $valor ) {
		if ( null === $bloque || '' === $valor || '' === $h->bloques[ $bloque ]['json'] ) {
			return false;
		}
		$si = false;
		$d  = json_decode( $h->bloques[ $bloque ]['json'], true );
		if ( is_array( $d ) ) {
			array_walk_recursive(
				$d,
				function ( $v ) use ( &$si, $valor ) {
					$si = $si || $v === $valor;
				}
			);
		}
		return $si;
	}

	private static function region_de( $campo, $h, $ini, $fin ) {
		$i = $h->segmento_en( $ini, $fin );
		return null === $i ? array( $campo, $ini, $fin, 'etiqueta' ) : self::region( $campo, $h->segmentos[ $i ] );
	}

	private static function editar_enlace( $doc, $op ) {
		list( $campo, $clase, $n ) = Kiju2_Documento::partir( isset( $op['ref'] ) ? $op['ref'] : null );
		$quitar                    = ! empty( $op['quitar'] );
		$url                       = isset( $op['url'] ) && ! $quitar ? Kiju2_Objeto::url_nueva( $op['url'] ) : null;
		$rel                       = null;
		if ( array_key_exists( 'rel', $op ) && ! $quitar ) {
			$rel = trim( (string) ( is_scalar( $op['rel'] ) ? $op['rel'] : '' ) );
			if ( ! preg_match( '~^[a-z -]{0,100}$~', $rel ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'El rel solo lleva palabras en minúscula.' );
			}
		}
		$aria  = isset( $op['aria'] ) && ! $quitar ? Kiju2_Objeto::linea( $op['aria'], 200, 'Nombre accesible' ) : null;
		$texto = isset( $op['texto'] ) && ! $quitar ? Kiju2_Objeto::linea( $op['texto'], 200, 'Texto del enlace' ) : null;
		if ( 'a' !== $clase || '' === $texto || ( ! $quitar && null === $url && null === $rel && null === $aria && null === $texto ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Falta qué cambiar del enlace.' );
		}
		if ( isset( $doc->controles[ $op['ref'] ] ) ) {
			if ( null !== $texto || null !== $aria ) {
				return self::enlace_control_mas( $doc, $doc->controles[ $op['ref'] ], $op, $texto, $aria, null !== $url || null !== $rel );
			}
			return self::enlace_control( $doc->controles[ $op['ref'] ], $op, $url, $rel, $quitar );
		}
		$h = isset( $doc->campos[ $campo ] ) ? $doc->html( $campo ) : null;
		if ( ! $h || ! isset( $h->enlaces[ $n ] ) ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'Ese enlace ya no está en la página.' );
		}
		$e = $h->enlaces[ $n ];
		$v = $doc->enlace( $h, $e );
		self::pedir_hash( $op, $v['hash'] );
		if ( ! empty( $e['global'] ) || self::en_json( $h, $e['bloque'], $v['url'] ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Ese enlace pertenece a un elemento que se edita aparte.' );
		}
		if ( 'atributo' === $e['clase'] ) {
			if ( null !== $rel ) {
				throw new Kiju2_Error( 'kiju_sin_capacidad', 'Ese módulo de Divi no guarda el rel.' );
			}
			if ( null !== $aria ) {
				throw new Kiju2_Error( 'kiju_sin_capacidad', 'Ese módulo de Divi no guarda un nombre accesible: cambia su texto.' );
			}
			if ( null !== $texto ) {
				return self::texto_divi( $campo, $h, $e, $v, $url, $texto );
			}
			if ( null !== $url && preg_match( '~%(22|9[123])~', $url ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Divi no admite esos caracteres en la dirección.' );
			}
			$viejo = substr( $h->h, $e['v_ini'], $e['v_fin'] - $e['v_ini'] );
			$nuevo = $quitar ? '' : Kiju2_Html::divi_codificar( Kiju2_Objeto::atributo( $url ) );
			if ( $viejo === $nuevo ) {
				throw self::sin_cambios();
			}
			return array( 'reps' => array( array( $campo, $e['v_ini'], $e['v_fin'], $nuevo, true ) ), 'region' => array( $campo, $e['ini'], $e['fin'], 'etiqueta' ), 'antes' => $v['url'], 'despues' => $quitar ? '' : $url );
		}
		$reps = array();
		$tag  = substr( $h->h, $e['ini'], $e['fin'] - $e['ini'] );
		if ( $quitar ) {
			if ( null !== $e['bloque'] && in_array( $h->bloques[ $e['bloque'] ]['n'], array( 'core/button', 'core/file', 'core/read-more' ), true ) ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'Un botón sin enlace dejaría de funcionar: bórralo o cambia su destino.' );
			}
			$reps = array( array( $campo, $e['ini'], $e['fin'], '', true ), array( $campo, $e['cierre_ini'], $e['cierre_fin'], '', true ) );
		} else {
			$at = Kiju2_Html::atributos( $tag );
			foreach ( array( 'href' => $url, 'rel' => $rel, 'aria-label' => $aria ) as $k => $nuevo ) {
				$actual = isset( $at[ $k ] ) ? Kiju2_Html::decodificar( $at[ $k ]['valor'] ) : null;
				if ( null === $nuevo || $actual === $nuevo || ( '' === $nuevo && null === $actual ) ) {
					continue;
				}
				$codigo = $k . '="' . Kiju2_Objeto::atributo( $nuevo ) . '"';
				if ( null === $actual ) {
					$reps[] = array( $campo, $e['ini'] + 2, $e['ini'] + 2, ' ' . $codigo, true );
				} elseif ( '' === $nuevo ) {
					$i      = $e['ini'] + $at[ $k ]['nombre_ini'];
					$i     -= strlen( substr( $tag, 0, $at[ $k ]['nombre_ini'] ) ) - strlen( rtrim( substr( $tag, 0, $at[ $k ]['nombre_ini'] ) ) );
					$reps[] = array( $campo, $i, $e['ini'] + $at[ $k ]['total_fin'], '', true );
				} elseif ( '' === $at[ $k ]['comilla'] ) {
					$reps[] = array( $campo, $e['ini'] + $at[ $k ]['nombre_ini'], $e['ini'] + $at[ $k ]['total_fin'], $codigo, true );
				} else {
					$reps[] = array( $campo, $e['ini'] + $at[ $k ]['ini'], $e['ini'] + $at[ $k ]['fin'], Kiju2_Objeto::atributo( $nuevo ), true );
				}
			}
			$nuevos = array(); // Los atributos que no estaban van todos en el mismo sitio: una sola inserción.
			foreach ( $reps as $i => $r ) {
				if ( $r[1] === $r[2] ) {
					$nuevos[] = $r[3];
					unset( $reps[ $i ] );
				}
			}
			$reps = array_values( $reps );
			if ( $nuevos ) {
				$reps[] = array( $campo, $e['ini'] + 2, $e['ini'] + 2, implode( '', $nuevos ), true );
			}
			if ( null !== $texto && $texto !== $v['texto'] ) {
				$reps[] = self::texto_enlace( $campo, $h, $e, $texto );
			}
		}
		if ( ! $reps ) {
			throw self::sin_cambios();
		}
		$dentro = substr( $h->h, $e['fin'], $e['cierre_ini'] - $e['fin'] );
		$otro   = $quitar ? $dentro : self::sobre( $tag . $dentro . '</a>', $reps, $e['ini'] );
		return array( 'reps' => $reps, 'region' => self::region_de( $campo, $h, $e['ini'], $e['cierre_fin'] ), 'antes' => $tag . $dentro . '</a>', 'despues' => $otro );
	}

	/** Cambia el único tramo de texto de un enlace; sus etiquetas (negrita, icono) se quedan. */
	private static function texto_enlace( $campo, $h, $e, $texto ) {
		$dentro = substr( $h->h, $e['fin'], $e['cierre_ini'] - $e['fin'] );
		$nuevo  = self::linea_html( $texto, '', false );
		$tramos = array();
		foreach ( preg_split( '~(<!--.*?-->|<(?:svg|style|script)\b.*?</(?:svg|style|script)>|</?[a-zA-Z](?:[^>"\']++|"[^"]*+"|\'[^\']*+\')*+>)~s', $dentro, -1, PREG_SPLIT_DELIM_CAPTURE | PREG_SPLIT_OFFSET_CAPTURE ) as $i => $t ) {
			if ( 0 === $i % 2 && '' !== trim( $t[0] ) ) {
				$tramos[] = $t;
			}
		}
		if ( 1 !== count( $tramos ) || self::en_json( $h, $e['bloque'], Kiju2_Html::plano( $dentro ) ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', $tramos ? 'El texto de ese enlace está partido en trozos: cambia el párrafo entero.' : 'Ese enlace no tiene texto: ponle un nombre accesible con «aria».' );
		}
		$ini = $e['fin'] + $tramos[0][1] + strlen( $tramos[0][0] ) - strlen( ltrim( $tramos[0][0] ) );
		return array( $campo, $ini, $ini + strlen( trim( $tramos[0][0] ) ), $nuevo, true );
	}

	/** El texto de un botón de Divi es otro atributo del mismo módulo. */
	private static function texto_divi( $campo, $h, $e, $v, $url, $texto ) {
		$tok   = substr( $h->h, $e['ini'], $e['fin'] - $e['ini'] );
		$at    = Kiju2_Html::atributos( $tok );
		$clave = null;
		foreach ( Kiju2_Html::DIVI_ENLACES as $k => $t ) {
			if ( isset( $at[ $k ] ) && $e['ini'] + (int) $at[ $k ]['ini'] === $e['v_ini'] ) {
				$clave = $t;
			}
		}
		if ( ! $clave || ! isset( $at[ $clave ]['ini'] ) || preg_match( '~%(22|9[123])~', $texto . $url ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'El texto de ese módulo de Divi no se puede cambiar así.' );
		}
		$reps = array();
		if ( $texto !== $v['texto'] ) {
			$reps[] = array( $campo, $e['ini'] + $at[ $clave ]['ini'], $e['ini'] + $at[ $clave ]['fin'], Kiju2_Html::divi_codificar( Kiju2_Objeto::atributo( $texto ) ), true );
		}
		if ( null !== $url && $url !== $v['url'] ) {
			$reps[] = array( $campo, $e['v_ini'], $e['v_fin'], Kiju2_Html::divi_codificar( Kiju2_Objeto::atributo( $url ) ), true );
		}
		if ( ! $reps ) {
			throw self::sin_cambios();
		}
		return array( 'reps' => $reps, 'region' => array( $campo, $e['ini'], $e['fin'], 'etiqueta' ), 'antes' => array( 'texto' => $v['texto'], 'url' => $v['url'] ), 'despues' => array( 'texto' => $texto, 'url' => null === $url ? $v['url'] : $url ) );
	}

	/** Botones de Elementor: el texto vive en otro ajuste del mismo elemento y el nombre accesible en los atributos del enlace. */
	private static function enlace_control_mas( $doc, $c, $op, $texto, $aria, $otros ) {
		$v = Kiju2_Documento::enlace_control( $c );
		self::pedir_hash( $op, $v['hash'] );
		if ( $otros || ( null !== $texto && null !== $aria ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'En Elementor, el texto, el nombre accesible y la dirección van en operaciones separadas.' );
		}
		if ( null !== $aria ) {
			if ( '' === $aria || preg_match( '~[,|]~', $aria ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Elementor no admite comas ni «|» en el nombre accesible, y no puede ir vacío.' );
			}
			$nuevo  = $c['valor'];
			$atrs   = isset( $nuevo['custom_attributes'] ) ? (string) $nuevo['custom_attributes'] : '';
			$atrs   = array_filter( explode( ',', $atrs ), function ( $x ) {
				return '' !== trim( $x ) && ! preg_match( '~^\s*aria-label\s*(\||$)~i', $x );
			} );
			$atrs[] = 'aria-label|' . $aria;

			$nuevo['custom_attributes'] = implode( ',', $atrs );
			if ( $nuevo == $c['valor'] ) { // phpcs:ignore -- Mismo contenido, sin mirar el orden.
				throw self::sin_cambios();
			}
			return array( 'arbol' => array( $c['id'], $c['ruta'], $c['valor'], $nuevo ), 'antes' => null, 'despues' => $aria );
		}
		$base = false === strrpos( $c['ruta'], '.' ) ? '' : substr( $c['ruta'], 0, strrpos( $c['ruta'], '.' ) + 1 );
		foreach ( array( 'text', 'title', 'title_text', 'button_text', 'item_title', 'link_text' ) as $k ) {
			$campo = "el:{$c['id']}:{$base}{$k}";
			$h     = isset( $doc->campos[ $campo ] ) ? $doc->html( $campo ) : null;
			if ( $h && 1 === count( $h->segmentos ) && $h->segmentos[0]['editable'] ) {
				$s     = $h->segmentos[0];
				$nuevo = self::linea_html( $texto, '', false );
				if ( $nuevo === $s['html'] ) {
					throw self::sin_cambios();
				}
				return array( 'reps' => array( array( $campo, $s['ini'], $s['fin'], $nuevo, true ) ), 'region' => self::region( $campo, $s ), 'antes' => $s['texto'], 'despues' => $texto );
			}
		}
		throw new Kiju2_Error( 'kiju_no_editable', 'Ese elemento no tiene un texto propio que cambiar.' );
	}

	private static function sobre( $texto, $reps, $base ) {
		usort( $reps, array( 'Kiju2_Rastro', 'orden' ) );
		foreach ( array_reverse( $reps ) as $r ) {
			$texto = substr( $texto, 0, $r[1] - $base ) . $r[3] . substr( $texto, $r[2] - $base );
		}
		return $texto;
	}

	private static function enlace_control( $c, $op, $url, $rel, $quitar ) {
		$v = Kiju2_Documento::enlace_control( $c );
		self::pedir_hash( $op, $v['hash'] );
		$nuevo = $c['valor'];
		if ( $quitar ) {
			$nuevo['url'] = '';
		}
		if ( null !== $url ) {
			$nuevo['url'] = $url;
		}
		if ( null !== $rel ) {
			if ( ! in_array( $rel, array( '', 'nofollow' ), true ) ) {
				throw new Kiju2_Error( 'kiju_sin_capacidad', 'En ese enlace de Elementor solo se puede poner o quitar «nofollow».' );
			}
			$nuevo['nofollow'] = '' === $rel ? '' : 'on';
		}
		if ( $nuevo == $c['valor'] ) { // phpcs:ignore -- Mismo contenido, sin mirar el orden.
			throw self::sin_cambios();
		}
		return array( 'arbol' => array( $c['id'], $c['ruta'], $c['valor'], $nuevo ), 'antes' => $v['url'], 'despues' => $nuevo['url'] );
	}

	private static function alt( $doc, $op ) {
		if ( ! isset( $op['alt'] ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Falta el texto alternativo.' );
		}
		$alt  = Kiju2_Objeto::linea( $op['alt'], 500, 'Texto alternativo' );
		$bib  = ! empty( $op['biblioteca'] );
		$out  = array();
		if ( ! $doc instanceof Kiju2_Documento ) {
			// Objeto «medio»: la propia biblioteca.
			$im = self::imagen_medio( $doc );
			self::pedir_hash( $op, $im['hash'] );
			return self::alt_biblioteca( $doc->ID, $alt );
		}
		list( $campo, $clase, $n ) = Kiju2_Documento::partir( isset( $op['ref'] ) ? $op['ref'] : null );
		if ( 'img' !== $clase ) {
			throw new Kiju2_Error( 'kiju_valor', 'Esa referencia no es de una imagen.' );
		}
		if ( isset( $doc->controles[ $op['ref'] ] ) ) {
			$c = $doc->controles[ $op['ref'] ];
			$v = Kiju2_Documento::imagen_control( $c );
			self::pedir_hash( $op, $v['hash'] );
			if ( ! $v['medio_id'] ) {
				$nuevo        = $c['valor'];
				$nuevo['alt'] = $alt;
				if ( $v['alt'] === $alt ) {
					throw self::sin_cambios();
				}
				return array( 'arbol' => array( $c['id'], $c['ruta'], $c['valor'], $nuevo ), 'antes' => $v['alt'], 'despues' => $alt );
			}
			// Elementor pinta siempre el alt de la biblioteca. Rellenar uno vacío no pisa nada; cambiar otro hay que pedirlo.
			if ( '' !== $v['alt'] && ! $bib ) {
				throw new Kiju2_Error( 'kiju_valor', 'En Elementor el texto de esta imagen está en la biblioteca y ya tiene uno: hay que pedir «biblioteca».' );
			}
			return self::alt_biblioteca( $v['medio_id'], $alt );
		}
		$h = isset( $doc->campos[ $campo ] ) ? $doc->html( $campo ) : null;
		if ( ! $h || ! isset( $h->imagenes[ $n ] ) ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'Esa imagen ya no está en la página.' );
		}
		$im = $h->imagenes[ $n ];
		$v  = $doc->imagen( $h, $im );
		self::pedir_hash( $op, $v['hash'] );
		if ( ! empty( $im['global'] ) || self::en_json( $h, $im['bloque'], $v['alt'] ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'El texto de esa imagen se guarda en otro sitio.' );
		}
		if ( $bib ) {
			if ( ! $v['medio_id'] ) {
				throw new Kiju2_Error( 'kiju_valor', 'Esa imagen no está en la biblioteca de esta web.' );
			}
			if ( (string) get_post_meta( $v['medio_id'], '_wp_attachment_image_alt', true ) !== $alt ) {
				$out = self::alt_biblioteca( $v['medio_id'], $alt );
			}
		}
		$tag = substr( $h->h, $im['ini'], $im['fin'] - $im['ini'] );
		$at  = Kiju2_Html::atributos( $tag );
		if ( 'atributo' === $im['clase'] ) {
			if ( preg_match( '~%(22|9[123])~', $alt ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Divi no admite esos caracteres en el texto de la imagen.' );
			}
			$cod  = Kiju2_Html::divi_codificar( Kiju2_Objeto::atributo( $alt ) );
			$reps = null === $im['v_ini'] ? array( $campo, $im['inserta'], $im['inserta'], " {$im['atributo']}=\"{$cod}\"", true ) : array( $campo, $im['v_ini'], $im['v_fin'], $cod, true );
		} else {
			$cod = Kiju2_Objeto::atributo( $alt );
			if ( ! isset( $at['alt'] ) ) {
				$reps = array( $campo, $im['ini'] + 4, $im['ini'] + 4, ' alt="' . $cod . '"', true );
			} elseif ( '' === $at['alt']['comilla'] ) {
				$reps = array( $campo, $im['ini'] + $at['alt']['nombre_ini'], $im['ini'] + $at['alt']['total_fin'], 'alt="' . $cod . '"', true );
			} else {
				$reps = array( $campo, $im['ini'] + $at['alt']['ini'], $im['ini'] + $at['alt']['fin'], $cod, true );
			}
		}
		$ya = $v['alt'] === $alt && ( 'atributo' === $im['clase'] || isset( $at['alt'] ) );
		if ( $ya && ! $out ) {
			throw self::sin_cambios();
		}
		if ( ! $ya ) {
			$out['reps']   = array( $reps );
			$out['region'] = self::region_de( $campo, $h, $im['ini'], $im['fin'] );
		}
		return array( 'antes' => $v['alt'], 'despues' => $alt ) + $out;
	}

	public static function imagen_medio( $post ) {
		$alt = (string) get_post_meta( $post->ID, '_wp_attachment_image_alt', true );
		$src = (string) wp_get_attachment_url( $post->ID );
		return array( 'ref' => 'c:img0', 'src' => $src, 'alt' => $alt, 'medio_id' => $post->ID, 'hash' => Kiju2_Html::hash( wp_json_encode( array( $src, $post->ID, $alt ) ) ), 'alt_en' => 'biblioteca' );
	}

	private static function alt_biblioteca( $id, $alt ) {
		$antes = (string) get_post_meta( $id, '_wp_attachment_image_alt', true );
		if ( $antes === $alt ) {
			throw self::sin_cambios();
		}
		return array( 'alt' => array( $id, $antes, $alt ), 'antes' => $antes, 'despues' => $alt );
	}

	// --- HTML nuevo --------------------------------------------------------------------------------------------------------

	/**
	 * Sanea HTML en línea: a (solo href), strong, b, em, i, br y span sin atributos. Lo que ya estaba en el texto original
	 * (etiquetas con sus atributos, imágenes, shortcodes, código) se conserva letra por letra, y no se puede perder.
	 */
	public static function linea_html( $html, $viejo = '', $con_a = true ) {
		if ( ! is_string( $html ) || '' === trim( $html ) || strlen( $html ) > 50000 || preg_match( '~[\x00-\x08\x0B\x0C\x0E-\x1F]~', $html ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'El texto nuevo está vacío o no es válido.' );
		}
		$fijos    = array();
		$etiq     = array();
		$por_href = array();
		if ( '' !== $viejo ) {
			$h = new Kiju2_Html( $viejo, 'gutenberg' );
			foreach ( $h->segmentos ? $h->segmentos[0]['trozos'] : array() as $t ) {
				$b = substr( $viejo, $t['ini'], $t['fin'] - $t['ini'] );
				if ( 'o' === $t['c'] || ( 'g' === $t['c'] && ! in_array( $t['n'], array( 'br', 'wbr' ), true ) && in_array( $t['n'], Kiju2_Html::VACIAS, true ) ) ) {
					$fijos[] = $b;
				} elseif ( 'g' === $t['c'] ) {
					$etiq[ $b ] = true;
					$at         = 'a' === $t['n'] && ! $t['cierre'] ? Kiju2_Html::atributos( $b ) : array();
					if ( isset( $at['href'] ) ) {
						$por_href[ Kiju2_Html::decodificar( $at['href']['valor'] ) ] = $b;
					}
				}
			}
		}
		$html = trim( preg_replace( '~\s*\r?\n\s*~', ' ', $html ) );
		foreach ( $fijos as $i => $f ) {
			$f1 = trim( preg_replace( '~\s*\r?\n\s*~', ' ', $f ) );
			$p  = strpos( $html, $f1 );
			if ( false === $p ) {
				throw new Kiju2_Error( 'kiju_valor', 'El texto nuevo perdería una imagen, un código o un shortcode que ya estaba.' );
			}
			$html = substr_replace( $html, "\x01{$i}\x01", $p, strlen( $f1 ) );
		}
		$out  = '';
		$pila = array();
		$pos  = 0;
		$len  = strlen( $html );
		while ( $pos < $len ) {
			if ( ! preg_match( Kiju2_Html::RE, $html, $m, PREG_OFFSET_CAPTURE, $pos ) ) {
				$out .= self::texto_nuevo( substr( $html, $pos ) );
				break;
			}
			list( $tok, $ini ) = $m[0];
			$out              .= self::texto_nuevo( substr( $html, $pos, $ini - $pos ) );
			$pos               = $ini + strlen( $tok );
			if ( '[' === $tok[0] ) {
				if ( Kiju2_Html::es_shortcode( $tok ) ) {
					throw new Kiju2_Error( 'kiju_valor', 'El texto nuevo no puede llevar shortcodes.' );
				}
				$out .= self::texto_nuevo( $tok[0] );
				$pos  = $ini + 1;
				continue;
			}
			$n      = Kiju2_Html::nombre( $tok );
			$cierre = '/' === $tok[1];
			if ( '<!' === substr( $tok, 0, 2 ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'El texto nuevo no puede llevar comentarios.' );
			}
			if ( ! $cierre && in_array( $n, array_merge( Kiju2_Html::CRUDAS, array( 'object', 'embed', 'form', 'svg', 'math' ) ), true ) ) {
				throw new Kiju2_Error( 'kiju_valor', "Etiqueta no permitida: {$n}." );
			}
			$vieja = isset( $etiq[ $tok ] );
			if ( ! $vieja && ! in_array( $n, self::EN_LINEA, true ) ) {
				continue; // Se quita la etiqueta y se queda su texto.
			}
			if ( 'br' === $n ) {
				$out .= $vieja ? $tok : '<br>';
				continue;
			}
			if ( $cierre ) {
				if ( array_pop( $pila ) !== $n ) {
					throw new Kiju2_Error( 'kiju_valor', 'Las etiquetas del texto nuevo no cierran bien.' );
				}
				$out .= $vieja ? $tok : "</{$n}>";
				continue;
			}
			if ( 'a' === $n ) {
				if ( ! $con_a || in_array( 'a', $pila, true ) ) {
					throw new Kiju2_Error( 'kiju_valor', 'Ahí no cabe un enlace.' );
				}
				if ( ! $vieja ) {
					$at   = Kiju2_Html::atributos( $tok );
					$href = isset( $at['href'] ) ? Kiju2_Html::decodificar( $at['href']['valor'] ) : '';
					$tok  = isset( $por_href[ $href ] ) ? $por_href[ $href ] : '<a href="' . Kiju2_Objeto::atributo( Kiju2_Objeto::url_nueva( $href ) ) . '">';
				}
			} elseif ( ! $vieja ) {
				$tok = "<{$n}>";
			}
			$pila[] = $n;
			$out   .= $tok;
		}
		if ( $pila ) {
			throw new Kiju2_Error( 'kiju_valor', 'Las etiquetas del texto nuevo no cierran bien.' );
		}
		foreach ( $fijos as $i => $f ) {
			$out = str_replace( "\x01{$i}\x01", $f, $out );
		}
		$out = trim( $out );
		if ( '' === Kiju2_Html::plano( $out ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'El texto nuevo se queda vacío.' );
		}
		return $out;
	}

	private static function texto_nuevo( $s ) {
		return str_replace( '<', '&lt;', preg_replace( '~&(?!(?:#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);)~', '&amp;', $s ) );
	}

	/** Una tabla sencilla: «cabecera» (opcional) y «filas», todas con las mismas celdas. En el móvil se desliza dentro de su caja. */
	private static function tabla( $b, $gb ) {
		$cab   = isset( $b['cabecera'] ) ? $b['cabecera'] : array();
		$filas = isset( $b['filas'] ) ? $b['filas'] : null;
		if ( ! is_array( $cab ) || ! is_array( $filas ) || ! $filas || count( $filas ) > 100 ) {
			throw new Kiju2_Error( 'kiju_valor', 'La tabla no tiene filas o tiene más de 100.' );
		}
		$n    = count( $cab ? $cab : (array) reset( $filas ) );
		$fila = function ( $celdas, $et ) use ( $n ) {
			if ( ! is_array( $celdas ) || count( $celdas ) !== $n || $n < 1 || $n > 10 ) {
				throw new Kiju2_Error( 'kiju_valor', 'Todas las filas de la tabla llevan las mismas celdas, entre 1 y 10.' );
			}
			$out = '';
			foreach ( $celdas as $c ) {
				$out .= "<{$et}>" . ( '' === $c ? '' : self::linea_html( $c ) ) . "</{$et}>";
			}
			return "<tr>{$out}</tr>";
		};
		$t = '<table>' . ( $cab ? '<thead>' . $fila( $cab, 'th' ) . '</thead>' : '' ) . '<tbody>';
		foreach ( $filas as $f ) {
			$t .= $fila( $f, 'td' );
		}
		$t .= '</tbody></table>';
		return $gb ? "<!-- wp:table {\"hasFixedLayout\":false} -->\n<figure class=\"wp-block-table\">{$t}</figure>\n<!-- /wp:table -->" : "<figure class=\"wp-block-table\" style=\"overflow:auto\">{$t}</figure>";
	}

	/** Bloques nuevos con la forma del editor. $suelto: el editor clásico separa párrafos con líneas en blanco, sin <p>. */
	public static function bloques( $bloques, $editor, $suelto ) {
		if ( ! is_array( $bloques ) || ! $bloques || count( $bloques ) > 200 ) {
			throw new Kiju2_Error( 'kiju_valor', 'Faltan los bloques que hay que añadir.' );
		}
		$gb  = 'gutenberg' === $editor;
		$cl  = version_compare( get_bloginfo( 'version' ), '6.6', '>=' ) ? ' class="wp-block-list"' : '';
		$out = array();
		foreach ( $bloques as $b ) {
			$t = is_array( $b ) && isset( $b['tipo'] ) ? $b['tipo'] : null;
			if ( 'boton' === $t ) {
				$x = array( 'texto' => self::linea_html( isset( $b['texto'] ) ? Kiju2_Objeto::linea( $b['texto'], 80, 'Texto del botón' ) : null, '', false ), 'url' => Kiju2_Objeto::atributo( Kiju2_Objeto::url_nueva( isset( $b['url'] ) ? $b['url'] : null ) ) );
				// La clase con la que cada editor da a un enlace el aspecto de los botones de la web.
				$cl2   = 'elementor' === $editor ? 'elementor-button elementor-size-sm' : ( 'divi4' === $editor ? 'et_pb_button' : 'button wp-element-button' );
				$out[] = $gb ? Kiju2_Secciones::gb_boton( $x ) : "<p><a class=\"{$cl2}\" href=\"{$x['url']}\">{$x['texto']}</a></p>";
				continue;
			}
			if ( 'imagen' === $t ) {
				$x     = Kiju2_Secciones::imagen( $b );
				$out[] = $gb ? Kiju2_Secciones::gb_imagen( $x ) : ( $suelto ? Kiju2_Secciones::img( $x ) : '<p>' . Kiju2_Secciones::img( $x ) . '</p>' );
				continue;
			}
			if ( 'p' === $t ) {
				$h     = self::linea_html( isset( $b['html'] ) ? $b['html'] : null );
				$out[] = $gb ? "<!-- wp:paragraph -->\n<p>{$h}</p>\n<!-- /wp:paragraph -->" : ( $suelto ? $h : "<p>{$h}</p>" );
			} elseif ( in_array( $t, array( 'h2', 'h3', 'h4' ), true ) ) {
				$h     = self::linea_html( isset( $b['html'] ) ? $b['html'] : null, '', false );
				$out[] = $gb ? '<!-- wp:heading' . ( 'h2' === $t ? '' : ' {"level":' . $t[1] . '}' ) . " -->\n<{$t} class=\"wp-block-heading\">{$h}</{$t}>\n<!-- /wp:heading -->" : "<{$t}>{$h}</{$t}>";
			} elseif ( ( 'ul' === $t || 'ol' === $t ) && ! empty( $b['items'] ) && is_array( $b['items'] ) ) {
				$li = array();
				foreach ( $b['items'] as $x ) {
					$x    = self::linea_html( $x );
					$li[] = $gb ? "<!-- wp:list-item -->\n<li>{$x}</li>\n<!-- /wp:list-item -->" : "<li>{$x}</li>";
				}
				$out[] = $gb ? '<!-- wp:list' . ( 'ol' === $t ? ' {"ordered":true}' : '' ) . " -->\n<{$t}{$cl}>" . implode( "\n\n", $li ) . "</{$t}>\n<!-- /wp:list -->" : "<{$t}>\n" . implode( "\n", $li ) . "\n</{$t}>";
			} elseif ( 'tabla' === $t ) {
				$out[] = self::tabla( $b, $gb );
			} else {
				throw new Kiju2_Error( 'kiju_valor', 'Bloque no válido: p, h2, h3, h4, ul, ol, tabla, boton o imagen.' );
			}
		}
		return implode( 'elementor' === $editor ? "\n" : "\n\n", $out );
	}
}
