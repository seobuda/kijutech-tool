<?php
/**
 * /operar, /deshacer y /comprobar. Una petición = un contenido = todo o nada.
 *
 * Orden: reservar la clave → candado del contenido → releer → validar TODAS las operaciones contra ese original → apuntar cómo
 * se deshace cada una → guardar → releer y comparar → dar por buenos los cambios. Si algo falla, se repone y la clave se suelta.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Operar {
	const MAX_OPS = 50;
	const TEXTO   = array( 'texto.enlace', 'texto.sustituir', 'texto.insertar', 'texto.borrar', 'texto.nivel', 'enlace.editar', 'imagen.alt' );
	/**
	 * Operaciones de la ampliación 2.1 con su propio almacén: operación → clase. Cada clase tiene
	 *   planificar( $obj, $op ) → array( 'antes', 'despues', 'mas' => $d ), con $d['clase'] y lo necesario para rehacer y deshacer;
	 *   poner( $obj, $d, 'ida' | 'vuelta' | 'reponer' ), que escribe y relee («reponer»: falló a medias, todo como estaba);
	 *   estado( $obj, $d ) → 'vigente' | 'original' | 'otro';
	 *   a_medias( $obj, $d ), solo si escribe en varios pasos → ¿lo que hay puede ser un guardado nuestro cortado?
	 */
	const MAS = array(
		'menu.anadir' => 'Kiju2_Menus',
		'menu.editar' => 'Kiju2_Menus',
		'menu.quitar' => 'Kiju2_Menus',
		'menu.mover'  => 'Kiju2_Menus',
		'estilo'      => 'Kiju2_Estilos',
		'migas.poner' => 'Kiju2_Estilos',
		'boton_fijo'  => 'Kiju2_Estilos',
		'imagen.carga'       => 'Kiju2_Valores',
		'precarga'           => 'Kiju2_Valores',
		'hreflang'           => 'Kiju2_Valores',
		'termino.campos'     => 'Kiju2_Valores',
		'contenido.terminos' => 'Kiju2_Valores',
		'producto.campos'    => 'Kiju2_Valores',
		'medicion.contactos' => 'Kiju2_Medicion',
		'portada.poner'      => 'Kiju2_Portada',
		'contenido.mudar'    => 'Kiju2_Mudanza',
		'seo.plantilla'      => 'Kiju2_Plantillas',
		'comentarios.titulo' => 'Kiju2_Comentarios',
	);
	/** De esas, las que valen sin «objeto»: son de toda la web. */
	const DE_LA_WEB = array( 'estilo', 'migas.poner', 'boton_fijo', 'medicion.contactos', 'seo.plantilla', 'comentarios.titulo' );
	/** Segundos sin latido tras los que se considera que nadie tiene la página abierta en el editor. */
	const ABIERTA = 150;

	private static function solo_lectura() {
		if ( get_option( 'kiju_connector_read_only', false ) ) {
			throw new Kiju2_Error( 'kiju_solo_lectura', 'El conector está en solo lectura en esta web.' );
		}
	}

	private static function clave( $c ) {
		if ( ! isset( $c['clave'] ) || ! is_string( $c['clave'] ) || ! preg_match( '~^[A-Za-z0-9._:-]{6,100}$~', $c['clave'] ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Falta la clave de la petición.' );
		}
		return $c['clave'];
	}

	// --- /operar -------------------------------------------------------------------------------------------------------------

	public static function operar( $c ) {
		$ops = isset( $c['ops'] ) && is_array( $c['ops'] ) ? array_values( $c['ops'] ) : array();
		if ( ! $ops || count( $ops ) > self::MAX_OPS ) {
			throw new Kiju2_Error( 'kiju_valor', 'Hacen falta entre 1 y ' . self::MAX_OPS . ' operaciones.' );
		}
		foreach ( $ops as $op ) {
			if ( ! is_array( $op ) || ! isset( $op['op'] ) || ! is_string( $op['op'] ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Hay una operación mal escrita.' );
			}
		}
		$objeto = isset( $c['objeto'] ) ? $c['objeto'] : null;
		if ( ! empty( $c['simular'] ) ) {
			return self::ejecutar( null, $objeto, $ops );
		}
		$clave = self::clave( $c );
		self::solo_lectura();
		$huella = hash( 'sha256', wp_json_encode( array( $objeto, $ops ) ) );
		$ya     = Kiju2_Almacen::empezar( $clave, $huella );
		if ( is_array( $ya ) ) {
			return array_merge( $ya, array( 'repetido' => true ) );
		}
		if ( 'colgada' === $ya ) {
			// Fuera del try: si no se puede retomar ahora, la clave y sus cambios se conservan para el siguiente intento.
			$r = self::retomar( $clave );
			if ( $r ) {
				return $r;
			}
		}
		try {
			$r = self::ejecutar( $clave, $objeto, $ops );
			Kiju2_Almacen::terminar( $clave, $r );
			return $r;
		} catch ( \Throwable $e ) {
			// Si no se ha podido reponer, la fila es lo único que sabe dónde están los originales: se conserva para reintentarlo.
			if ( ! Kiju2_Sueltas::pendiente( $clave ) ) {
				Kiju2_Almacen::soltar( $clave );
			}
			throw $e;
		}
	}

	/**
	 * Una ejecución murió a medias. Si todos sus cambios están puestos, se da por hecha y se devuelven los mismos; si no hay
	 * ninguno, se ejecuta de nuevo; si hay solo una parte, se quita esa parte y se ejecuta de nuevo.
	 */
	private static function retomar( $clave ) {
		global $wpdb;
		$filas   = Kiju2_Almacen::de_clave( $clave );
		$puestos = array();
		if ( $filas && isset( $filas[0]->datos['suelta'] ) ) {
			return Kiju2_Sueltas::retomar( $clave, $filas[0] );
		}
		foreach ( $filas as $f ) {
			$d = $f->datos;
			if ( 'vigente' !== $f->estado && array_key_exists( 'crear', $d ) ) {
				// Lo creado a medias va a la papelera; se vuelve a crear entero.
				if ( ! self::retirar_a_medias( $clave ) ) {
					throw new Kiju2_Error( 'kiju_a_medias', 'Un intento anterior dejó un borrador que no se puede retirar: bórralo a mano.' );
				}
				continue;
			}
			if ( isset( $d['redireccion'] ) && ! $d['redireccion']['id'] ) {
				$d['redireccion']['id'] = Kiju2_Redirecciones::buscar( $d['redireccion'] );
				$f->datos               = $d;
				$f->objeto_id           = $d['redireccion']['id'];
				Kiju2_Almacen::actualizar( $f->id, array( 'datos' => $d, 'objeto_id' => $f->objeto_id ) );
			}
			if ( 'vigente' === $f->estado || 'vigente' === self::estado( $f ) ) {
				$puestos[] = $f;
			}
		}
		if ( ! $filas || count( $puestos ) < count( $filas ) ) {
			foreach ( array_reverse( $filas ) as $f ) {
				if ( in_array( $f, $puestos, true ) ) {
					$r = self::revertir( $f );
				} elseif ( isset( $f->datos['mas'] ) ) {
					$r = array( 'ok' => self::reponer_mas( $f ) );
				} else {
					continue;
				}
				if ( ! $r['ok'] ) {
					throw new Kiju2_Error( 'kiju_cambiada', 'Un intento anterior se cortó a medias y la página ha cambiado después: hay que revisarla.' );
				}
			}
			$wpdb->delete( Kiju2_Almacen::t( 'cambios' ), array( 'clave' => $clave ) );
			return null;
		}
		$cambios = array();
		foreach ( $filas as $f ) {
			Kiju2_Almacen::actualizar( $f->id, array( 'estado' => 'vigente' ) );
			$cambios[] = array( 'id' => $f->id, 'op' => $f->op, 'ref' => '' === $f->ref ? null : $f->ref, 'antes' => $f->datos['ver'][0], 'despues' => $f->datos['ver'][1] );
		}
		$r = array( 'ok' => true, 'simulado' => false, 'repetido' => false, 'cambios' => $cambios, 'errores' => array(), 'url' => '', 'purgado' => array() );
		if ( 'redireccion' === $filas[0]->tipo ) {
			$r['url'] = Kiju2_Objeto::absoluta( $filas[0]->datos['redireccion']['desde'] );
		} else {
			$obj          = Kiju2_Objeto::abrir( array( 'tipo' => $filas[0]->tipo, 'id' => $filas[0]->objeto_id ) );
			$r['objeto']  = Kiju2_Objeto::referencia( self::x( $obj ) );
			$r['url']     = Kiju2_Objeto::url( self::x( $obj ) );
			$r['purgado'] = self::purgar( $obj );
			if ( array_key_exists( 'crear', $filas[0]->datos ) ) {
				$r['cambios'][0]['objeto'] = $r['objeto'];
			}
		}
		Kiju2_Almacen::terminar( $clave, $r );
		return array_merge( $r, array( 'repetido' => true ) );
	}

	/** Una operación de MAS que se cortó mientras escribía. Lo que haya puesto otra persona después no se pisa. */
	private static function reponer_mas( $f ) {
		$d       = $f->datos['mas'];
		$candado = Kiju2_Almacen::bloquear( $f->tipo, $f->objeto_id );
		try {
			$obj = Kiju2_Objeto::abrir( array( 'tipo' => $f->tipo, 'id' => $f->objeto_id ) );
			if ( method_exists( $d['clase'], 'a_medias' ) && self::mas( $d, 'a_medias', array( $obj, $d ) ) ) {
				self::mas( $d, 'poner', array( $obj, $d, 'reponer' ) );
				self::purgar( $obj );
			}
			return true;
		} catch ( \Throwable $e ) {
			self::apuntar( 'recuperar', array( 'tipo' => $f->tipo, 'id' => $f->objeto_id ), 'error', array( 'fallo' => substr( $e->getMessage(), 0, 300 ) ) );
			return false;
		} finally {
			Kiju2_Almacen::liberar( $candado );
		}
	}

	private static function ejecutar( $clave, $objeto, $ops ) {
		$nombres = array_unique( array_column( $ops, 'op' ) );
		foreach ( $nombres as $n ) {
			if ( ! Kiju2_Alta::encendida( $n ) ) {
				throw new Kiju2_Error( 'kiju_sin_capacidad', 'Esta web no hace esa operación (o está apagada en sus ajustes).' );
			}
		}
		if ( Kiju2_Sueltas::hay( $nombres ) ) {
			return Kiju2_Sueltas::ejecutar( $clave, $objeto, $ops );
		}
		if ( array( 'redireccion.crear' ) === array_values( $nombres ) ) {
			return self::redirigir( $clave, $ops );
		}
		if ( in_array( 'contenido.crear', $nombres, true ) && 1 === count( $ops ) ) {
			return self::crear( $clave, $ops[0] );
		}
		if ( array_intersect( array( 'redireccion.crear', 'contenido.crear' ), $nombres ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Crear contenido o redirecciones va en una petición aparte.' );
		}
		if ( null === $objeto && ! array_diff( $nombres, self::DE_LA_WEB ) ) {
			$objeto = array( 'tipo' => 'web', 'id' => 0 );
		}
		$obj     = Kiju2_Objeto::abrir( $objeto );
		$candado = $clave ? Kiju2_Almacen::bloquear( $obj['tipo'], $obj['id'] ) : null;
		$copia   = null;
		try {
			$obj  = Kiju2_Objeto::abrir( $objeto );
			$plan = self::planificar( $obj, $ops );
			if ( ! $clave ) {
				return self::respuesta( $obj, $plan, true, array() );
			}
			if ( ! empty( $obj['del_tema'] ) ) {
				// La plantilla vive en un archivo del tema: WordPress la edita sobre una copia guardada en la web.
				$copia = Kiju2_Estructura::copiar_del_tema( $obj );
				$obj   = Kiju2_Objeto::abrir( array( 'tipo' => 'plantilla', 'id' => $copia ) );
				$plan  = self::planificar( $obj, $ops );
			}
			$r     = self::aplicar( $clave, $obj, $plan );
			$copia = null;
			return $r;
		} finally {
			if ( $copia ) {
				Kiju2_Estructura::soltar_copia( $copia );
			}
			if ( $candado ) {
				Kiju2_Almacen::liberar( $candado );
			}
		}
	}

	private static function x( $obj ) {
		return isset( $obj['termino'] ) ? $obj['termino'] : $obj['post'];
	}

	/** Valida todas las operaciones contra el contenido original y calcula el resultado, sin guardar nada. */
	private static function planificar( $obj, $ops ) {
		$x       = self::x( $obj );
		$post    = $x instanceof WP_Post && 'medio' !== $obj['tipo'] ? $x : null;
		$doc     = $post ? new Kiju2_Documento( $post ) : null;
		$motivo  = $post ? Kiju2_Objeto::impedimento( $post, $doc->editor ) : null;
		$cambios = array();
		$errores = array();
		$usados  = array();
		foreach ( $ops as $i => $op ) {
			$n = $op['op'];
			try {
				$c = array( 'op' => $n, 'ref' => isset( $op['ref'] ) && is_string( $op['ref'] ) ? $op['ref'] : '' );
				Kiju2_Estructura::admite( $obj, $n );
				if ( in_array( $n, self::TEXTO, true ) || 0 === strpos( $n, 'seccion.' ) || ( $post && 0 === strpos( $n, 'menu.' ) ) ) {
					if ( 'medio' === $obj['tipo'] && 'imagen.alt' === $n ) {
						$c += Kiju2_Textos::compilar( $x, $op );
					} elseif ( ! $post ) {
						throw new Kiju2_Error( 'kiju_no_editable', 'Ese contenido no tiene textos que se puedan cambiar.' );
					} elseif ( 'editor_sin_soporte' === $motivo ) {
						throw new Kiju2_Error( 'kiju_sin_capacidad', 'El editor de esta página todavía no se sabe cambiar.' );
					} elseif ( $motivo ) {
						throw new Kiju2_Error( 'kiju_no_editable', 'Esta página no se puede cambiar desde aquí.' );
					} else {
						$c += Kiju2_Textos::compilar( $doc, $op );
					}
					if ( $c['arbol'] ) {
						$k = 'el:' . $c['arbol'][0] . ':' . $c['arbol'][1];
					} else {
						$k = null;
					}
				} elseif ( isset( self::MAS[ $n ] ) ) {
					$c += call_user_func( array( self::MAS[ $n ], 'planificar' ), $obj, $op );
					$k  = $n;
					foreach ( isset( $c['toca'] ) ? $c['toca'] : array() as $t ) {
						if ( isset( $usados[ $t ] ) ) {
							throw new Kiju2_Error( 'kiju_valor', 'Dos operaciones de la misma petición cambian lo mismo.' );
						}
						$usados[ $t ] = true;
						$k            = null;
					}
				} else {
					$k  = $n;
					$c += self::planificar_otra( $n, $op, $obj, $x );
				}
				if ( null !== $k ) {
					if ( isset( $usados[ $k ] ) ) {
						throw new Kiju2_Error( 'kiju_valor', 'Dos operaciones de la misma petición cambian lo mismo.' );
					}
					$usados[ $k ] = true;
				}
				if ( ! empty( $c['alt'] ) ) {
					$m = $c['alt'][0];
					if ( isset( $usados[ "alt{$m}" ] ) && $usados[ "alt{$m}" ] !== $c['alt'][2] ) {
						throw new Kiju2_Error( 'kiju_valor', 'La misma imagen de la biblioteca recibe dos textos distintos.' );
					}
					$usados[ "alt{$m}" ] = $c['alt'][2];
				}
				$cambios[] = $c;
			} catch ( Kiju2_Error $e ) {
				$errores[] = array( 'indice' => $i, 'op' => $n, 'ref' => isset( $op['ref'] ) ? $op['ref'] : null, 'codigo' => $e->codigo, 'mensaje' => $e->getMessage() );
			}
		}
		if ( $errores ) {
			throw new Kiju2_Error( $errores[0]['codigo'], $errores[0]['mensaje'], $errores );
		}
		Kiju2_Valores::compatibles( $cambios );
		$plan = self::montar( $doc, $cambios );
		if ( $plan['arbol'] ) {
			Kiju2_Guardar::con_permisos(
				$post->post_type,
				function () use ( $post, $plan ) {
					Kiju2_Guardar::ensayar_elementor( $post, $plan['arbol'] );
				}
			);
		}
		return $plan;
	}

	private static function planificar_otra( $n, $op, $obj, $x ) {
		if ( 'meta' === $n || 'datos_estructurados' === $n ) {
			if ( 'medio' === $obj['tipo'] ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'Un archivo no lleva estos datos.' );
			}
			if ( 'meta' === $n ) {
				list( $fuente, $antes, $despues ) = Kiju2_Seo::planificar( $x, $op );
				return array( 'seo' => array( $fuente, $antes, $despues ), 'antes' => $antes, 'despues' => $despues );
			}
			if ( ! array_key_exists( 'jsonld', $op ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Falta «jsonld».' );
			}
			$nuevo = Kiju2_Seo::jsonld_valido( $op['jsonld'] );
			$viejo = Kiju2_Seo::jsonld( $x );
			if ( $nuevo === $viejo ) {
				throw new Kiju2_Error( 'kiju_valor', 'Los datos estructurados son iguales que los actuales.' );
			}
			return array( 'jsonld' => array( $viejo, $nuevo ), 'antes' => $viejo ? json_decode( $viejo, true ) : null, 'despues' => $op['jsonld'] );
		}
		if ( 'entrada' !== $obj['tipo'] ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Eso solo se puede hacer con páginas y entradas.' );
		}
		if ( 'contenido.estado' === $n ) {
			$nuevo = isset( $op['estado'] ) ? $op['estado'] : null;
			if ( ! in_array( $nuevo, array( 'publish', 'draft' ), true ) || ! isset( $op['hash_estado'] ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'El estado es publish o draft, con el estado leído en «hash_estado».' );
			}
			if ( $x->post_status !== $op['hash_estado'] ) {
				throw new Kiju2_Error( 'kiju_cambiada', 'El estado ha cambiado desde que se leyó.' );
			}
			if ( $x->post_status === $nuevo ) {
				throw new Kiju2_Error( 'kiju_valor', 'Ya está en ese estado.' );
			}
			if ( ! in_array( $x->post_status, array( 'publish', 'draft', 'pending', 'private' ), true ) ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'Ese contenido está programado: se publica solo.' );
			}
			if ( 'draft' === $nuevo && in_array( $x->ID, array( intval( get_option( 'page_on_front' ) ), intval( get_option( 'page_for_posts' ) ) ), true ) ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'Es la portada o la página del blog: no se retira desde aquí.' );
			}
			return array( 'estado' => array( $x->post_status, $nuevo ), 'antes' => $x->post_status, 'despues' => $nuevo );
		}
		// contenido.campos
		$actual = self::campos( $x );
		if ( ! isset( $op['hash'] ) || ! is_string( $op['hash'] ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Falta el hash.' );
		}
		if ( self::hash_campos( $x ) !== $op['hash'] && ( new Kiju2_Documento( $x ) )->huella() !== $op['hash'] ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'El título, la dirección o el extracto han cambiado.' );
		}
		$nuevo = array();
		if ( isset( $op['titulo'] ) ) {
			$nuevo['post_title'] = str_replace( '<', '&lt;', Kiju2_Objeto::linea( $op['titulo'], 300, 'Título' ) );
			if ( '' === $nuevo['post_title'] ) {
				throw new Kiju2_Error( 'kiju_valor', 'El título no puede quedarse vacío.' );
			}
		}
		if ( array_key_exists( 'extracto', $op ) ) {
			$nuevo['post_excerpt'] = null === $op['extracto'] ? '' : str_replace( '<', '&lt;', Kiju2_Objeto::linea( $op['extracto'], 2000, 'Extracto' ) );
		}
		if ( isset( $op['slug'] ) ) {
			$nuevo['post_name'] = self::slug( $op['slug'], $x );
		}
		$antes = array();
		foreach ( $nuevo as $k => $v ) {
			if ( $actual[ $k ] === $v ) {
				unset( $nuevo[ $k ] );
			} else {
				$antes[ $k ] = $actual[ $k ];
			}
		}
		if ( ! $nuevo ) {
			throw new Kiju2_Error( 'kiju_valor', 'Los valores nuevos son iguales que los actuales.' );
		}
		return array( 'columnas' => array( $antes, $nuevo ), 'antes' => self::con_nombres( $antes ), 'despues' => self::con_nombres( $nuevo ) );
	}

	private static function con_nombres( $cols ) {
		$n   = array( 'post_title' => 'titulo', 'post_name' => 'slug', 'post_excerpt' => 'extracto' );
		$out = array();
		foreach ( $cols as $k => $v ) {
			$out[ $n[ $k ] ] = $v;
		}
		return $out;
	}

	private static function campos( $post ) {
		return array( 'post_title' => $post->post_title, 'post_name' => $post->post_name, 'post_excerpt' => $post->post_excerpt );
	}

	public static function hash_campos( $post ) {
		return Kiju2_Html::hash( wp_json_encode( array_values( self::campos( $post ) ) ) );
	}

	public static function slug( $slug, $post ) {
		$s = is_string( $slug ) ? sanitize_title( $slug ) : '';
		if ( '' === $s || $s !== $slug || strlen( $s ) > 200 ) {
			throw new Kiju2_Error( 'kiju_valor', 'La dirección solo lleva minúsculas, números y guiones.' );
		}
		if ( wp_unique_post_slug( $s, $post->ID, 'publish', $post->post_type, $post->post_parent ) !== $s ) {
			throw new Kiju2_Error( 'kiju_valor', 'Esa dirección ya la usa otro contenido.' );
		}
		return $s;
	}

	/** Junta los cambios de texto: contenido nuevo por campo, árbol de Elementor nuevo y lectores del resultado. */
	private static function montar( $doc, $cambios ) {
		$plan  = array( 'cambios' => $cambios, 'doc' => $doc, 'reps' => array(), 'nuevos' => array(), 'lectores' => array(), 'arbol' => null );
		$arbol = $doc ? $doc->arbol : null;
		$toca  = false;
		foreach ( $cambios as $c ) {
			foreach ( isset( $c['reps'] ) ? $c['reps'] : array() as $r ) {
				$plan['reps'][ $r[0] ][] = $r;
			}
		}
		foreach ( $plan['reps'] as $campo => $reps ) {
			usort( $reps, array( 'Kiju2_Rastro', 'orden' ) );
			$plan['reps'][ $campo ]     = $reps;
			$plan['nuevos'][ $campo ]   = Kiju2_Rastro::aplicar( $doc->campos[ $campo ], $reps );
			$plan['lectores'][ $campo ] = $doc->leer_html( $campo, $plan['nuevos'][ $campo ] );
			if ( 'c' !== $campo ) {
				Kiju2_Documento::poner( $arbol, $doc->info[ $campo ]['id'], $doc->info[ $campo ]['ruta'], $plan['nuevos'][ $campo ] );
				$toca = true;
			}
		}
		foreach ( $cambios as $c ) {
			if ( ! empty( $c['arbol'] ) ) {
				Kiju2_Documento::poner( $arbol, $c['arbol'][0], $c['arbol'][1], $c['arbol'][3] );
				$toca = true;
			}
			if ( ! empty( $c['widget'] ) ) {
				if ( ! Kiju2_Documento::insertar_junto( $arbol, $c['widget']['junto'], $c['widget']['elemento'], $c['widget']['antes'] ) ) {
					throw new Kiju2_Error( 'kiju_cambiada', 'Ese elemento ya no está en la página.' );
				}
				$toca = true;
			}
			if ( ! empty( $c['fuera'] ) ) {
				Kiju2_Documento::quitar( $arbol, $c['fuera']['elemento']['id'] );
				$toca = true;
			}
		}
		$plan['arbol'] = $toca ? $arbol : null;
		return $plan;
	}

	private static function respuesta( $obj, $plan, $simulado, $ids ) {
		$out = array();
		foreach ( $plan['cambios'] as $i => $c ) {
			$out[] = array( 'id' => isset( $ids[ $i ] ) ? $ids[ $i ] : null, 'op' => $c['op'], 'ref' => '' === $c['ref'] ? null : $c['ref'], 'antes' => $c['antes'], 'despues' => $c['despues'] );
		}
		$x = self::x( $obj );
		return array( 'ok' => true, 'simulado' => $simulado, 'repetido' => false, 'cambios' => $out, 'errores' => array(), 'objeto' => Kiju2_Objeto::referencia( $x ), 'url' => Kiju2_Objeto::url( $x ), 'purgado' => array() );
	}

	/** Si una persona tiene la página abierta, al guardar pisaría este cambio (y al revés). */
	private static function nadie_editando( $post ) {
		$l = explode( ':', (string) get_post_meta( $post->ID, '_edit_lock', true ) );
		if ( isset( $l[1] ) && intval( $l[0] ) > time() - self::ABIERTA && intval( $l[1] ) !== get_current_user_id() ) {
			throw new Kiju2_Error( 'kiju_ocupada', 'Alguien tiene esa página abierta en el editor ahora mismo.' );
		}
	}

	private static function aplicar( $clave, $obj, $plan ) {
		$x = self::x( $obj );
		if ( $x instanceof WP_Post ) {
			self::nadie_editando( $x );
		}
		// 1. Cómo se deshace cada cambio, antes de tocar nada.
		$otros = self::mover_otros( $obj, $plan );
		$ids   = array();
		foreach ( $plan['cambios'] as $i => $c ) {
			$ids[ $i ] = Kiju2_Almacen::preparar( $clave, $i, $obj['tipo'], $obj['id'], $c['op'], $c['ref'], self::datos( $c, $plan ) );
		}
		// 2. Guardar.
		self::escribir( $obj, $plan );
		// 3. Dar por buenos los cambios y poner al día el seguimiento de los anteriores.
		foreach ( $ids as $id ) {
			Kiju2_Almacen::actualizar( $id, array( 'estado' => 'vigente' ) );
		}
		foreach ( $otros as $id => $datos ) {
			if ( isset( $datos['tapado_por'] ) ) {
				$datos['tapado_por'] = $ids[ $datos['tapado_por'] ];
			}
			Kiju2_Almacen::actualizar( $id, array( 'datos' => $datos ) );
		}
		$r            = self::respuesta( $obj, $plan, false, $ids );
		$r['purgado'] = self::purgar( $obj );
		$r['url']     = Kiju2_Objeto::url( $x instanceof WP_Post ? get_post( $x->ID ) : $x );
		self::apuntar( 'operar', $obj, 'ok', array( 'clave' => $clave, 'ops' => array_column( $plan['cambios'], 'op' ), 'cambios' => $ids ) );
		return $r;
	}

	private static function datos( $c, $plan ) {
		$d = array( 'ver' => array( $c['antes'], $c['despues'] ) );
		if ( ! empty( $c['reps'] ) ) {
			$campo      = $c['region'][0];
			$d['texto'] = Kiju2_Rastro::crear( $plan['lectores'][ $campo ], $c['region'], $c['reps'], $plan['reps'][ $campo ], $plan['doc']->campos[ $campo ] );
		}
		foreach ( array( 'arbol', 'widget', 'fuera', 'alt', 'seo', 'jsonld', 'estado', 'columnas', 'mas' ) as $k ) {
			if ( ! empty( $c[ $k ] ) ) {
				$d[ $k ] = $c[ $k ];
			}
		}
		return $d;
	}

	/** Seguimiento nuevo de los cambios anteriores que están en los mismos campos. */
	private static function mover_otros( $obj, $plan, $salvo = 0 ) {
		$out = array();
		foreach ( $plan['reps'] ? Kiju2_Almacen::vigentes( $obj['tipo'], $obj['id'] ) : array() as $f ) {
			if ( $f->id === $salvo || empty( $f->datos['texto'] ) || isset( $f->datos['tapado_por'] ) ) {
				continue;
			}
			$sitio = Kiju2_Rastro::localizar( $plan['doc'], $f->datos['texto'] );
			if ( ! $sitio || ! isset( $plan['reps'][ $sitio[0] ] ) ) {
				continue;
			}
			$datos = $f->datos;
			$nuevo = Kiju2_Rastro::mover( $datos['texto'], $sitio, $plan['reps'][ $sitio[0] ], $plan['lectores'][ $sitio[0] ] );
			if ( $nuevo ) {
				$datos['texto'] = $nuevo;
			} else {
				// Lo tapa otro cambio nuestro: vuelve a contar cuando ese se deshaga.
				$datos['tapado_por'] = self::quien_tapa( $plan, $sitio );
			}
			$out[ $f->id ] = $datos;
		}
		return $out;
	}

	private static function quien_tapa( $plan, $sitio ) {
		foreach ( $plan['cambios'] as $i => $c ) {
			foreach ( isset( $c['reps'] ) ? $c['reps'] : array() as $r ) {
				if ( $r[0] === $sitio[0] && $r[2] > $sitio[1] && $r[1] < $sitio[2] ) {
					return $i;
				}
			}
		}
		return 0;
	}

	/** Guarda el plan. Si una parte falla, repone las anteriores. */
	private static function escribir( $obj, $plan ) {
		$x      = self::x( $obj );
		$vuelta = array();
		$cols   = array();
		$estado = null;
		foreach ( $plan['cambios'] as $c ) {
			if ( ! empty( $c['columnas'] ) ) {
				$cols = array_merge( $cols, $c['columnas'][1] );
			}
			if ( ! empty( $c['estado'] ) ) {
				$estado = $c['estado'][1];
			}
		}
		if ( isset( $plan['nuevos']['c'] ) ) {
			$cols['post_content'] = $plan['nuevos']['c'];
		}
		try {
			if ( $plan['arbol'] ) {
				$vuelta[] = Kiju2_Guardar::elementor( $x, $plan['arbol'] );
			}
			if ( $cols ) {
				$fila     = Kiju2_Guardar::post( $x, $cols );
				$vuelta[] = function () use ( $fila ) {
					Kiju2_Guardar::reponer( $fila );
				};
			}
			foreach ( $plan['cambios'] as $c ) {
				if ( ! empty( $c['alt'] ) ) {
					$vuelta[] = self::poner_alt( $c['alt'][0], $c['alt'][2] );
				}
				if ( ! empty( $c['seo'] ) ) {
					list( $fuente, $antes, $despues ) = $c['seo'];
					$vuelta[]                         = function () use ( $x, $fuente, $antes ) {
						Kiju2_Seo::escribir( $x, $fuente, $antes );
					};
					Kiju2_Seo::escribir( $x, $fuente, $despues );
				}
				if ( ! empty( $c['jsonld'] ) ) {
					list( $antes, $despues ) = $c['jsonld'];
					$vuelta[]                = function () use ( $x, $antes ) {
						Kiju2_Seo::poner_jsonld( $x, $antes );
					};
					Kiju2_Seo::poner_jsonld( $x, $despues );
				}
				if ( ! empty( $c['mas'] ) ) {
					$d        = $c['mas'];
					$sentido  = isset( $c['sentido'] ) ? $c['sentido'] : 'ida';
					$vuelta[] = function () use ( $obj, $d, $sentido ) {
						self::mas( $d, 'poner', array( $obj, $d, 'ida' === $sentido ? 'reponer' : 'ida' ) );
					};
					self::mas( $d, 'poner', array( $obj, $d, $sentido ) );
				}
			}
			if ( null !== $estado ) {
				Kiju2_Guardar::post( get_post( $x->ID ), array( 'post_status' => $estado ) );
			}
		} catch ( \Throwable $e ) {
			$mal = false;
			foreach ( array_reverse( $vuelta ) as $v ) {
				try {
					$v();
				} catch ( \Throwable $e2 ) {
					$mal = true;
					self::apuntar( 'operar', $obj, 'error', array( 'reponer' => get_class( $e2 ) ) );
				}
			}
			self::purgar( $obj );
			if ( $mal ) {
				self::apuntar( 'operar', $obj, 'error', array( 'fallo' => substr( $e->getMessage(), 0, 300 ) ) );
				throw new Kiju2_Error( 'kiju_a_medias', 'Otro plugin ha fallado al guardar y puede haber quedado algo a medias: revisa la página.', array(), $e instanceof Kiju2_Error ? $e->detalle : Kiju2_Error::donde( $e ) );
			}
			if ( $e instanceof Kiju2_Error ) {
				throw $e;
			}
			self::apuntar( 'operar', $obj, 'error', array( 'fallo' => substr( $e->getMessage(), 0, 300 ) ) );
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'Otro plugin ha fallado al guardar: se ha dejado como estaba.', array(), Kiju2_Error::donde( $e ) );
		}
	}

	/** Llama a la clase que guardó ese cambio; solo las de la lista. */
	private static function mas( $d, $metodo, $args ) {
		if ( ! in_array( $d['clase'], self::MAS, true ) ) {
			throw new Kiju2_Error( 'kiju_sin_capacidad', 'Esta versión del conector no conoce ese cambio.' );
		}
		return call_user_func_array( array( $d['clase'], $metodo ), $args );
	}

	private static function poner_alt( $id, $alt ) {
		$antes = (string) get_post_meta( $id, '_wp_attachment_image_alt', true );
		$pon   = function ( $v ) use ( $id ) {
			if ( '' === $v ) {
				delete_post_meta( $id, '_wp_attachment_image_alt' );
			} else {
				update_post_meta( $id, '_wp_attachment_image_alt', wp_slash( $v ) );
			}
		};
		try {
			$pon( $alt );
			if ( (string) get_post_meta( $id, '_wp_attachment_image_alt', true ) !== $alt ) {
				throw new Kiju2_Error( 'kiju_guardado_distinto', 'El texto de la imagen no se ha guardado bien.', array(), '_wp_attachment_image_alt' );
			}
		} catch ( \Throwable $e ) {
			try {
				$pon( $antes );
			} catch ( \Throwable $e2 ) {
				unset( $e2 ); // Falla el mismo gancho, que salta después de escribir: el valor ya está repuesto.
			}
			throw $e;
		}
		return function () use ( $pon, $antes ) {
			$pon( $antes );
		};
	}

	private static function purgar( $obj ) {
		$out = array();
		if ( 'entrada' === $obj['tipo'] || 'medio' === $obj['tipo'] ) {
			ob_start();
			try {
				$out = Kiju_Connector_Cache::purge( $obj['id'] );
			} catch ( \Throwable $e ) {
				$out = array( 'fallo' ); // El cambio ya está guardado: una caché que falla no lo invalida.
			}
			ob_end_clean();
		} elseif ( 'termino' === $obj['tipo'] ) {
			clean_term_cache( $obj['id'] );
			$out[] = 'wordpress';
		} else {
			$out = Kiju_Connector_Cache::purge_all( $obj );
		}
		return $out;
	}

	public static function apuntar( $que, $obj, $estado, $detalle ) {
		$ref = $obj && isset( $obj['tipo'], $obj['id'] ) ? Kiju2_Estructura::hacia_fuera( $obj['tipo'], $obj['id'] ) : null;
		Kiju_Connector_Log::add( $que, $ref && 'entrada' === $ref['tipo'] ? $ref['id'] : 0, $estado, $detalle, $ref );
	}

	// --- Sin objeto: redirecciones y contenido nuevo ---------------------------------------------------------------------------

	private static function redirigir( $clave, $ops ) {
		$candado = $clave ? Kiju2_Almacen::bloquear( 'redireccion', 0 ) : null;
		$hechas  = array();
		$quedan  = array();
		try {
			$planes  = array();
			$nuevas  = array();
			$errores = array();
			foreach ( $ops as $i => $op ) {
				try {
					$p                      = Kiju2_Redirecciones::planificar( $op, $nuevas );
					$nuevas[ $p['camino'] ] = $p['fin'];
					$planes[]               = $p;
				} catch ( Kiju2_Error $e ) {
					$errores[] = array( 'indice' => $i, 'op' => 'redireccion.crear', 'ref' => isset( $op['desde'] ) ? $op['desde'] : null, 'codigo' => $e->codigo, 'mensaje' => $e->getMessage() );
				}
			}
			if ( $errores ) {
				throw new Kiju2_Error( $errores[0]['codigo'], $errores[0]['mensaje'], $errores );
			}
			$cambios = array();
			$purgado = array();
			foreach ( $planes as $i => $p ) {
				$ver = array( null, array( 'desde' => $p['desde'], 'hasta' => $p['hasta'], 'codigo' => $p['codigo'], 'almacen' => $p['almacen'] ) );
				$id  = null;
				if ( $clave ) {
					$d        = array( 'ver' => $ver, 'redireccion' => $p + array( 'id' => 0 ) );
					$id       = Kiju2_Almacen::preparar( $clave, $i, 'redireccion', 0, 'redireccion.crear', $p['desde'], $d );
					try {
						$p['id'] = Kiju2_Redirecciones::crear( $p );
					} catch ( \Throwable $e ) {
						// Otro plugin puede fallar con la redirección ya guardada: hay que quitarla también.
						$p['id'] = 'conector' === $p['almacen'] ? 0 : Kiju2_Redirecciones::buscar( $p );
						if ( $p['id'] ) {
							$hechas[] = $p;
						} elseif ( ! $e instanceof Kiju2_Error && null !== Kiju2_Redirecciones::destino( $p['camino'] ) ) {
							$quedan[] = $p['desde']; // Está puesta, pero guardada de otra forma: no se borra a ciegas.
						}
						throw $e;
					}
					$hechas[] = $p;
					if ( 'vigente' !== Kiju2_Redirecciones::estado( $p ) ) {
						throw new Kiju2_Error( 'kiju_guardado_distinto', 'La redirección se guardó distinta: se ha quitado.', array(), 'redireccion' );
					}
					$d['redireccion'] = $p;
					global $wpdb;
					$wpdb->update( Kiju2_Almacen::t( 'cambios' ), array( 'datos' => wp_json_encode( $d ), 'objeto_id' => $p['id'] ), array( 'id' => $id ) );
				}
				$cambios[] = array( 'id' => $id, 'op' => 'redireccion.crear', 'ref' => $p['desde'], 'antes' => null, 'despues' => $ver[1], 'objeto' => $clave ? array( 'tipo' => 'redireccion', 'id' => $p['id'] ) : null );
			}
			if ( $clave ) {
				foreach ( $cambios as $c ) {
					Kiju2_Almacen::actualizar( $c['id'], array( 'estado' => 'vigente' ) );
				}
				$purgado = Kiju_Connector_Cache::purge_urls( array_column( $planes, 'desde' ) );
				self::apuntar( 'redirigir', null, 'ok', array( 'clave' => $clave, 'cambios' => array_column( $cambios, 'id' ) ) );
			}
			return array( 'ok' => true, 'simulado' => ! $clave, 'repetido' => false, 'cambios' => $cambios, 'errores' => array(), 'url' => Kiju2_Objeto::absoluta( $planes[0]['desde'] ), 'purgado' => $purgado );
		} catch ( \Throwable $e ) {
			foreach ( $hechas as $p ) {
				try {
					$fuera = self::quitar_redireccion( $p );
				} catch ( Kiju2_Error $e2 ) {
					$fuera = false;
				}
				if ( ! $fuera ) {
					$quedan[] = $p['desde'];
				}
			}
			if ( $quedan ) {
				self::apuntar( 'redirigir', null, 'error', array( 'quedan' => $quedan ) );
				throw new Kiju2_Error( 'kiju_a_medias', 'Otro plugin ha fallado y no se ha podido quitar la redirección de ' . implode( ', ', $quedan ) . ': quítala a mano.' );
			}
			if ( $e instanceof Kiju2_Error ) {
				throw $e;
			}
			self::apuntar( 'redirigir', null, 'error', array( 'fallo' => substr( $e->getMessage(), 0, 300 ) ) );
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'Otro plugin ha fallado al crear la redirección: no se ha dejado ninguna.', array(), Kiju2_Error::donde( $e ) );
		} finally {
			if ( $candado ) {
				Kiju2_Almacen::liberar( $candado );
			}
		}
	}

	/** Quita una redirección aunque otro plugin falle al hacerlo. Devuelve si de verdad ya no está. */
	private static function quitar_redireccion( $p ) {
		try {
			Kiju2_Redirecciones::quitar( $p );
		} catch ( Kiju2_Error $e ) {
			throw $e; // El plugin de redirecciones ya no está activo: ese es el motivo que hay que contar.
		} catch ( \Throwable $e ) {
			unset( $e ); // Se mira abajo si de verdad se ha quitado.
		}
		return 'no_existe' === Kiju2_Redirecciones::estado( $p );
	}

	/** A la papelera, de donde se puede recuperar, aunque otro plugin falle al hacerlo. Devuelve si de verdad está. */
	private static function a_la_papelera( $id ) {
		try {
			wp_trash_post( $id );
		} catch ( \Throwable $e ) {
			self::apuntar( 'operar', array( 'tipo' => 'entrada', 'id' => intval( $id ) ), 'error', array( 'papelera' => get_class( $e ) ) );
		}
		clean_post_cache( $id );
		return in_array( get_post_status( $id ), array( 'trash', false ), true );
	}

	/** Autor de lo nuevo: el de la entrada publicada más reciente (nunca el usuario del conector, que saldría en la web). */
	private static function autor( $tipo ) {
		$u = get_posts( array( 'post_type' => $tipo, 'post_status' => 'publish', 'numberposts' => 1, 'suppress_filters' => true ) );
		if ( $u && intval( $u[0]->post_author ) ) {
			return intval( $u[0]->post_author );
		}
		$a = get_users( array( 'role' => 'administrator', 'orderby' => 'ID', 'number' => 1, 'fields' => 'ID' ) );
		return $a ? intval( $a[0] ) : 0;
	}

	/** Borradores de una creación que no llegó a terminar: a la papelera, de donde se pueden recuperar. */
	private static function retirar_a_medias( $clave, $nuevos = array() ) {
		global $wpdb;
		$ids = $wpdb->get_col( $wpdb->prepare( "SELECT post_id FROM {$wpdb->postmeta} WHERE meta_key = '_kiju_clave' AND meta_value = %s", $clave ) );
		$ok  = true;
		foreach ( array_unique( array_map( 'intval', array_merge( $ids, $nuevos ) ) ) as $id ) {
			if ( 'draft' === get_post_status( $id ) ) {
				$ok = self::a_la_papelera( $id ) && $ok;
			}
		}
		return $ok;
	}

	private static function crear( $clave, $op ) {
		$tipo = isset( $op['subtipo'] ) && is_string( $op['subtipo'] ) ? $op['subtipo'] : '';
		if ( ! in_array( $tipo, Kiju2_Objeto::tipos(), true ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Ese tipo de contenido no existe en esta web.' );
		}
		$titulo = Kiju2_Objeto::linea( isset( $op['titulo'] ) ? $op['titulo'] : null, 300, 'Título' );
		if ( '' === $titulo ) {
			throw new Kiju2_Error( 'kiju_valor', 'Falta el título.' );
		}
		$datos = array(
			'post_type'      => $tipo,
			'post_status'    => 'draft',
			'post_title'     => str_replace( '<', '&lt;', $titulo ),
			'post_excerpt'   => isset( $op['extracto'] ) ? str_replace( '<', '&lt;', Kiju2_Objeto::linea( $op['extracto'], 2000, 'Extracto' ) ) : '',
			'post_content'   => '',
			'post_parent'    => 0,
		);
		$origen = null;
		if ( ! empty( $op['desde_objeto'] ) ) {
			$o = Kiju2_Objeto::abrir( $op['desde_objeto'] );
			if ( 'entrada' !== $o['tipo'] || $o['post']->post_type !== $tipo ) {
				throw new Kiju2_Error( 'kiju_valor', 'Solo se puede duplicar un contenido del mismo tipo.' );
			}
			$origen                  = $o['post'];
			$datos['post_content']   = $origen->post_content;
			$datos['post_author']    = $origen->post_author;
			$datos['post_parent']    = $origen->post_parent;
			$datos['menu_order']     = $origen->menu_order;
			$datos['comment_status'] = $origen->comment_status;
			$datos['ping_status']    = $origen->ping_status;
			$datos['post_excerpt']   = isset( $op['extracto'] ) ? $datos['post_excerpt'] : $origen->post_excerpt;
		} else {
			list( $datos['post_content'], $arbol, $metas ) = Kiju2_Secciones::pagina( $op, $tipo );

			$datos['post_author'] = self::autor( $tipo );
		}
		if ( ! empty( $op['padre'] ) ) {
			$p = get_post( intval( $op['padre'] ) );
			if ( ! is_post_type_hierarchical( $tipo ) || ! $p || $p->post_type !== $tipo || 'trash' === $p->post_status ) {
				throw new Kiju2_Error( 'kiju_valor', 'La página superior no vale.' );
			}
			$datos['post_parent'] = $p->ID;
		}
		if ( ! empty( $op['slug'] ) ) {
			$datos['post_name'] = self::slug( $op['slug'], (object) array( 'ID' => 0, 'post_type' => $tipo, 'post_parent' => $datos['post_parent'] ) );
		}
		$tax  = 'product' === $tipo ? 'product_cat' : 'category';
		$cats = array();
		if ( ! empty( $op['categorias'] ) ) {
			foreach ( (array) $op['categorias'] as $id ) {
				$t = is_scalar( $id ) ? get_term( intval( $id ), $tax ) : null;
				if ( ! $t instanceof WP_Term || ! is_object_in_taxonomy( $tipo, $tax ) ) {
					throw new Kiju2_Error( 'kiju_valor', 'Alguna categoría no existe.' );
				}
				$cats[] = $t->term_id;
			}
		}
		$ver = array( null, array( 'subtipo' => $tipo, 'titulo' => $titulo, 'slug' => isset( $datos['post_name'] ) ? $datos['post_name'] : null ) );
		$r   = array( 'ok' => true, 'simulado' => ! $clave, 'repetido' => false, 'cambios' => array( array( 'id' => null, 'op' => 'contenido.crear', 'ref' => null, 'antes' => null, 'despues' => $ver[1] ) ), 'errores' => array(), 'url' => '', 'purgado' => array() );
		if ( ! $clave ) {
			return $r;
		}
		$cambio = Kiju2_Almacen::preparar( $clave, 0, 'entrada', 0, 'contenido.crear', '', array( 'ver' => $ver, 'crear' => null ) );
		global $wpdb;
		$ultimo = intval( $wpdb->get_var( "SELECT MAX(ID) FROM {$wpdb->posts}" ) );
		try {
			$id = Kiju2_Guardar::con_permisos(
				$tipo,
				function () use ( $datos, $clave ) {
					// La marca permite encontrarlo si la petición se corta aquí mismo.
					$datos['meta_input'] = array( '_kiju_clave' => $clave );
					return wp_insert_post( wp_slash( $datos ), true );
				}
			);
		} catch ( \Throwable $e ) {
			// WordPress pone las categorías antes que la marca: si falla justo ahí, se reconoce por ser nuevo e idéntico.
			$nuevos = $wpdb->get_col( $wpdb->prepare( "SELECT ID FROM {$wpdb->posts} WHERE ID > %d AND post_type = %s AND post_status = 'draft' AND post_title = %s AND post_content = %s", $ultimo, $tipo, $datos['post_title'], $datos['post_content'] ) );
			$retirado = self::retirar_a_medias( $clave, $nuevos );
			// Si otro plugin cambió el texto al guardar, no se reconoce: no se borra a ciegas, se avisa.
			$otro = $wpdb->get_var( $wpdb->prepare( "SELECT ID FROM {$wpdb->posts} WHERE ID > %d AND post_type = %s AND post_status = 'draft' LIMIT 1", $ultimo, $tipo ) );
			throw self::no_creado( $retirado && ! $otro, $e );
		}
		if ( is_wp_error( $id ) || ! $id ) {
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'WordPress no ha creado el contenido.' );
		}
		try {
			$fila = Kiju2_Guardar::fila( $id );
			$mal  = array();
			foreach ( array( 'post_status' => 'draft', 'post_content' => $datos['post_content'], 'post_title' => $datos['post_title'] ) as $k => $v ) {
				if ( $fila[ $k ] !== $v ) {
					$mal[] = "wp_posts.{$k}";
				}
			}
			if ( $mal ) {
				throw new Kiju2_Error( 'kiju_guardado_distinto', 'WordPress guardó algo distinto de lo pedido.', array(), implode( ', ', $mal ) );
			}
			if ( $origen ) {
				self::copiar_extra( $origen, $id );
			}
			foreach ( $origen ? array() : $metas as $k => $v ) {
				update_post_meta( $id, $k, $v );
			}
			if ( ! $origen && $arbol ) {
				clean_post_cache( $id );
				Kiju2_Guardar::elementor( get_post( $id ), $arbol );
			}
			if ( $cats ) {
				wp_set_object_terms( $id, $cats, $tax );
			}
			clean_post_cache( $id );
			$post = get_post( $id );
			$hue  = ( new Kiju2_Documento( $post ) )->huella();
		} catch ( \Throwable $e ) {
			throw self::no_creado( self::a_la_papelera( $id ), $e );
		}
		// Primero se apunta y después se quita la marca: un corte entre las dos cosas no puede acabar en dos borradores.
		$wpdb->update( Kiju2_Almacen::t( 'cambios' ), array( 'objeto_id' => $id, 'estado' => 'vigente', 'datos' => wp_json_encode( array( 'ver' => $ver, 'crear' => $hue ) ) ), array( 'id' => $cambio ) );
		try {
			delete_post_meta( $id, '_kiju_clave' );
		} catch ( \Throwable $e ) {
			unset( $e ); // El contenido ya está bien creado: la marca sobrante no molesta.
		}
		$ref                          = Kiju2_Objeto::referencia( $post );
		$r['cambios'][0]['id']        = $cambio;
		$r['cambios'][0]['objeto']    = $ref;
		$r['objeto']                  = $ref;
		$r['url']                     = Kiju2_Objeto::url( $post );
		$r['vista_previa']            = (string) get_preview_post_link( $post );
		self::apuntar( 'crear', array( 'tipo' => 'entrada', 'id' => $id ), 'ok', array( 'clave' => $clave, 'cambios' => array( $cambio ) ) );
		return $r;
	}

	private static function no_creado( $retirado, $e ) {
		self::apuntar( 'operar', null, 'error', array( 'crear' => substr( $e->getMessage(), 0, 300 ) ) );
		if ( ! $retirado ) {
			return new Kiju2_Error( 'kiju_a_medias', 'Otro plugin ha fallado y puede haber quedado un borrador suelto: bórralo a mano.' );
		}
		return $e instanceof Kiju2_Error ? $e : new Kiju2_Error( 'kiju_guardado_distinto', 'Otro plugin ha fallado al crear el contenido: no se ha creado.', array(), Kiju2_Error::donde( $e ) );
	}

	/** Duplicar: metadatos (menos los que son de esa página concreta), términos y, en Elementor, su contenido con save(). */
	private static function copiar_extra( $origen, $id ) {
		$fuera = '~^(_edit_lock|_edit_last|_wp_old_slug|_wp_old_date|_wp_trash_.*|_elementor_data|_elementor_css|_elementor_element_cache|_elementor_page_assets|_kiju_.*|_yoast_wpseo_canonical|rank_math_canonical_url|_seopress_robots_canonical|rank_math_internal_links_processed|_sku|total_sales|_wc_.*)$~';
		foreach ( (array) get_post_meta( $origen->ID ) as $k => $vs ) {
			if ( ! preg_match( $fuera, $k ) ) {
				delete_post_meta( $id, $k );
				foreach ( $vs as $v ) {
					add_post_meta( $id, $k, wp_slash( maybe_unserialize( $v ) ) );
				}
			}
		}
		foreach ( get_object_taxonomies( $origen->post_type ) as $t ) {
			$ids = wp_get_object_terms( $origen->ID, $t, array( 'fields' => 'ids' ) );
			if ( ! is_wp_error( $ids ) ) {
				wp_set_object_terms( $id, array_map( 'intval', $ids ), $t );
			}
		}
		if ( 'elementor' === Kiju2_Objeto::editor( $origen ) ) {
			$arbol = json_decode( (string) get_post_meta( $origen->ID, '_elementor_data', true ), true );
			clean_post_cache( $id );
			Kiju2_Guardar::elementor( get_post( $id ), is_array( $arbol ) ? $arbol : array() );
		}
	}

	// --- /deshacer -----------------------------------------------------------------------------------------------------------

	public static function deshacer( $c ) {
		$clave = self::clave( $c );
		self::solo_lectura();
		$id = isset( $c['cambio'] ) && is_scalar( $c['cambio'] ) ? intval( $c['cambio'] ) : 0;
		$f  = $id > 0 ? Kiju2_Almacen::cambio( $id ) : null;
		if ( ! $f || 'preparado' === $f->estado ) {
			throw new Kiju2_Error( 'kiju_no_objeto', 'Ese cambio no existe.' );
		}
		$ya = Kiju2_Almacen::empezar( $clave, hash( 'sha256', "deshacer:{$id}" ) );
		if ( is_array( $ya ) ) {
			return array_merge( $ya, array( 'repetido' => true ) );
		}
		$candado = null;
		$r       = null;
		try {
			$candado = Kiju2_Almacen::bloquear( $f->tipo, 'redireccion' === $f->tipo ? 0 : $f->objeto_id );
			$f       = Kiju2_Almacen::cambio( $id );
			$r       = 'deshecho' === $f->estado ? array( 'ok' => true, 'estado' => 'ya_deshecho' ) : self::revertir( $f );
			if ( $r['ok'] && 'ya_deshecho' !== $r['estado'] ) {
				self::apuntar( 'deshacer', array( 'tipo' => $f->tipo, 'id' => $f->objeto_id ), 'ok', array( 'cambio' => $id ) );
			}
			return $r;
		} finally {
			if ( $candado ) {
				Kiju2_Almacen::liberar( $candado );
			}
			if ( $r && $r['ok'] ) {
				Kiju2_Almacen::terminar( $clave, $r );
			} else {
				Kiju2_Almacen::soltar( $clave );
			}
		}
	}

	private static function divergido( $motivo, $por = null ) {
		$r = array( 'ok' => false, 'estado' => 'divergido', 'motivo' => $motivo );
		return $por ? $r + array( 'deshacer_antes' => $por ) : $r;
	}

	private static function hecho( $f, $estado = 'deshecho' ) {
		Kiju2_Almacen::actualizar( $f->id, array( 'estado' => 'deshecho', 'deshecho' => current_time( 'mysql', true ) ) );
		return array( 'ok' => true, 'estado' => $estado );
	}

	/** Cambios nuestros, posteriores y vigentes, que están encima de este. */
	private static function encima( $f ) {
		if ( isset( $f->datos['tapado_por'] ) ) {
			return array( $f->datos['tapado_por'] );
		}
		$out = array();
		foreach ( Kiju2_Almacen::vigentes( $f->tipo, $f->objeto_id ) as $o ) {
			if ( $o->id > $f->id && ( isset( $o->datos['texto'] ) && isset( $f->datos['texto'] ) && $o->datos['texto']['campo'] === $f->datos['texto']['campo'] ) ) {
				$out[] = $o->id;
			}
		}
		return array_reverse( $out );
	}

	private static function revertir( $f ) {
		$d = $f->datos;
		if ( isset( $d['suelta'] ) ) {
			list( $e, $motivo ) = Kiju2_Sueltas::revertir( $f );
			return 'divergido' === $e ? self::divergido( $motivo ) : self::hecho( $f, $e );
		}
		if ( isset( $d['redireccion'] ) ) {
			$e = Kiju2_Redirecciones::estado( $d['redireccion'] );
			if ( 'divergido' === $e ) {
				return self::divergido( 'editada' );
			}
			if ( 'vigente' === $e && ! self::quitar_redireccion( $d['redireccion'] ) ) {
				throw new Kiju2_Error( 'kiju_a_medias', 'Otro plugin no ha dejado quitar la redirección: sigue puesta.' );
			}
			Kiju_Connector_Cache::purge_urls( array( $d['redireccion']['desde'] ) );
			return self::hecho( $f, 'vigente' === $e ? 'deshecho' : 'ya_deshecho' );
		}
		try {
			$obj = Kiju2_Objeto::abrir( array( 'tipo' => $f->tipo, 'id' => $f->objeto_id ) );
		} catch ( Kiju2_Error $e ) {
			return self::divergido( 'contenido_borrado' );
		}
		$x = self::x( $obj );
		if ( $x instanceof WP_Post ) {
			self::nadie_editando( $x );
		}
		if ( array_key_exists( 'crear', $d ) ) {
			if ( 'draft' !== $x->post_status || ( new Kiju2_Documento( $x ) )->huella() !== $d['crear'] ) {
				return self::divergido( 'editado_o_publicado' );
			}
			if ( ! self::a_la_papelera( $x->ID ) ) {
				throw new Kiju2_Error( 'kiju_a_medias', 'Otro plugin no ha dejado retirar el borrador: sigue en la web.' );
			}
			return self::hecho( $f );
		}
		$plan   = array( 'cambios' => array(), 'doc' => null, 'reps' => array(), 'nuevos' => array(), 'lectores' => array(), 'arbol' => null );
		$quedan = 0; // Partes de este cambio que siguen puestas.
		$partes = 0;
		$otros  = array();
		if ( isset( $d['mas'] ) ) {
			$partes++;
			$e = self::mas( $d['mas'], 'estado', array( $obj, $d['mas'] ) );
			if ( 'otro' === $e ) {
				return self::divergido( 'valor_editado' );
			}
			if ( 'vigente' === $e ) {
				$plan['cambios'][] = array( 'mas' => $d['mas'], 'sentido' => 'vuelta' );
				$quedan++;
			}
		}
		if ( isset( $d['texto'] ) || isset( $d['arbol'] ) || isset( $d['widget'] ) || isset( $d['fuera'] ) ) {
			$partes++;
			$doc    = new Kiju2_Documento( $x );
			$cambio = array( 'op' => 'deshacer', 'ref' => '', 'antes' => null, 'despues' => null );
			$arbol  = $doc->arbol;
			if ( isset( $d['texto'] ) ) {
				$sitio = isset( $d['tapado_por'] ) ? null : Kiju2_Rastro::localizar( $doc, $d['texto'] );
				if ( ! $sitio || ! Kiju2_Rastro::intacto( $d['texto'] ) ) {
					$por = self::encima( $f );
					return self::divergido( $por ? 'otro_cambio_encima' : 'texto_editado', $por );
				}
				$cambio['reps'] = Kiju2_Rastro::inversas( $d['texto'], $sitio );
				$quedan++;
			} elseif ( isset( $d['arbol'] ) ) {
				$v = Kiju2_Documento::valor( $arbol, $d['arbol'][0], $d['arbol'][1] );
				if ( wp_json_encode( $v ) === wp_json_encode( $d['arbol'][3] ) ) {
					$cambio['arbol'] = array( $d['arbol'][0], $d['arbol'][1], $d['arbol'][3], $d['arbol'][2] );
					$quedan++;
				} elseif ( wp_json_encode( $v ) !== wp_json_encode( $d['arbol'][2] ) ) {
					return self::divergido( 'ajuste_editado' );
				}
			} elseif ( isset( $d['fuera'] ) ) {
				if ( ! Kiju2_Documento::buscar( $arbol, $d['fuera']['elemento']['id'] ) ) {
					if ( ! Kiju2_Secciones::reponer_en( $arbol, $d['fuera'] ) ) {
						return self::divergido( 'sitio_editado' );
					}
					$plan['arbol'] = $arbol;
					$plan['doc']   = $doc;
					$quedan++;
				}
			} else {
				$el = Kiju2_Documento::buscar( $arbol, $d['widget']['elemento']['id'] );
				if ( $el ) {
					if ( ! Kiju2_Documento::mismo( $el, $d['widget']['elemento'] ) ) {
						$por = self::dentro_de( $f, $d['widget']['elemento'] );
						return self::divergido( $por ? 'otro_cambio_encima' : 'texto_editado', $por );
					}
					Kiju2_Documento::quitar( $arbol, $el['id'] );
					$plan['arbol'] = $arbol;
					$plan['doc']   = $doc;
					$quedan++;
				}
			}
			if ( $quedan && ! $plan['arbol'] ) {
				$plan  = self::montar( $doc, array( $cambio ) );
				$otros = self::mover_otros( $obj, $plan, $f->id );
			}
		}
		foreach ( array( 'alt', 'jsonld', 'estado' ) as $k ) {
			if ( isset( $d[ $k ] ) ) {
				$partes++;
				$antes   = 'alt' === $k ? $d['alt'][1] : $d[ $k ][0];
				$despues = 'alt' === $k ? $d['alt'][2] : $d[ $k ][1];
				$ahora   = 'alt' === $k ? (string) get_post_meta( $d['alt'][0], '_wp_attachment_image_alt', true ) : ( 'jsonld' === $k ? Kiju2_Seo::jsonld( $x ) : $x->post_status );
				if ( $ahora === $despues ) {
					$plan['cambios'][] = array( $k => 'alt' === $k ? array( $d['alt'][0], $despues, $antes ) : array( $despues, $antes ) );
					$quedan++;
				} elseif ( $ahora !== $antes ) {
					return self::divergido( 'valor_editado' );
				}
			}
		}
		if ( isset( $d['seo'] ) || isset( $d['columnas'] ) ) {
			$partes++;
			$antes   = isset( $d['seo'] ) ? $d['seo'][1] : $d['columnas'][0];
			$despues = isset( $d['seo'] ) ? $d['seo'][2] : $d['columnas'][1];
			if ( isset( $d['seo'] ) && Kiju2_Seo::fuente() !== $d['seo'][0] ) {
				return self::divergido( 'otro_plugin_seo' );
			}
			$ahora = array_intersect_key( isset( $d['seo'] ) ? Kiju2_Seo::guardado( $x, $d['seo'][0] ) : self::campos( $x ), $despues );
			if ( self::mismos( $ahora, $despues ) ) {
				$plan['cambios'][] = isset( $d['seo'] ) ? array( 'seo' => array( $d['seo'][0], $despues, $antes ) ) : array( 'columnas' => array( $despues, $antes ) );
				$quedan++;
			} elseif ( ! self::mismos( $ahora, $antes ) ) {
				return self::divergido( 'valor_editado' );
			}
		}
		if ( ! $quedan ) {
			return self::hecho( $f, 'ya_deshecho' );
		}
		self::escribir( $obj, $plan );
		foreach ( $otros as $id => $datos ) {
			unset( $datos['tapado_por'] );
			Kiju2_Almacen::actualizar( $id, array( 'datos' => $datos ) );
		}
		foreach ( Kiju2_Almacen::vigentes( $f->tipo, $f->objeto_id ) as $o ) {
			if ( isset( $o->datos['tapado_por'] ) && $o->datos['tapado_por'] === $f->id ) {
				$datos = $o->datos;
				unset( $datos['tapado_por'] );
				Kiju2_Almacen::actualizar( $o->id, array( 'datos' => $datos ) );
			}
		}
		if ( 'plantilla' === $obj['tipo'] ) {
			Kiju2_Estructura::soltar_copia( $obj['id'] );
		}
		self::purgar( $obj );
		return self::hecho( $f );
	}

	/** Cambios nuestros posteriores y vigentes en los elementos de una sección de Elementor. */
	private static function dentro_de( $f, $elemento ) {
		$out = array();
		foreach ( Kiju2_Almacen::vigentes( $f->tipo, $f->objeto_id ) as $o ) {
			$id = isset( $o->datos['arbol'] ) ? $o->datos['arbol'][0] : ( isset( $o->datos['texto'] ) && 0 === strpos( $o->datos['texto']['campo'], 'el:' ) ? explode( ':', $o->datos['texto']['campo'] )[1] : null );
			if ( $o->id > $f->id && $id && Kiju2_Documento::buscar( array( $elemento ), $id ) ) {
				$out[] = $o->id;
			}
		}
		return array_reverse( $out );
	}

	private static function mismos( $a, $b ) {
		foreach ( $b as $k => $v ) {
			$x = array_key_exists( $k, $a ) ? $a[ $k ] : null;
			// SEOPress y el propio conector no distinguen «se indexa» de «por defecto».
			if ( $x !== $v && ! ( 'noindex' === $k && ! $x && ! $v ) ) {
				return false;
			}
		}
		return true;
	}

	// --- /comprobar ------------------------------------------------------------------------------------------------------------

	public static function comprobar( $ids ) {
		$out = array();
		foreach ( $ids as $id ) {
			$f = is_scalar( $id ) ? Kiju2_Almacen::cambio( intval( $id ) ) : null;
			if ( ! $f || 'preparado' === $f->estado ) {
				$e = 'no_existe';
			} else {
				$e = 'deshecho' === $f->estado ? 'deshecho' : self::estado( $f );
			}
			$out[] = array( 'id' => $id, 'estado' => $e );
		}
		return $out;
	}

	/** ¿Sigue puesto el cambio en la web? */
	private static function estado( $f ) {
		static $docs = array();
		$d           = $f->datos;
		if ( isset( $d['suelta'] ) ) {
			return Kiju2_Sueltas::estado( $f );
		}
		if ( isset( $d['redireccion'] ) ) {
			return $d['redireccion']['id'] && 'vigente' === Kiju2_Redirecciones::estado( $d['redireccion'] ) ? 'vigente' : 'divergido';
		}
		$k = "{$f->tipo}:{$f->objeto_id}";
		if ( ! array_key_exists( $k, $docs ) ) {
			try {
				$docs[ $k ] = array( self::x( Kiju2_Objeto::abrir( array( 'tipo' => $f->tipo, 'id' => $f->objeto_id ) ) ), null );
			} catch ( Kiju2_Error $e ) {
				$docs[ $k ] = null;
			}
		}
		if ( ! $docs[ $k ] ) {
			return 'divergido';
		}
		$x    = $docs[ $k ][0];
		$bien = true;
		if ( isset( $d['mas'] ) ) {
			$bien = 'vigente' === self::mas( $d['mas'], 'estado', array( Kiju2_Objeto::abrir( array( 'tipo' => $f->tipo, 'id' => $f->objeto_id ) ), $d['mas'] ) );
		}
		if ( isset( $d['texto'] ) || isset( $d['arbol'] ) || isset( $d['widget'] ) || isset( $d['fuera'] ) ) {
			if ( ! $docs[ $k ][1] ) {
				$docs[ $k ][1] = new Kiju2_Documento( $x );
			}
			$doc = $docs[ $k ][1];
			if ( isset( $d['texto'] ) ) {
				$bien = ! isset( $d['tapado_por'] ) && null !== Kiju2_Rastro::localizar( $doc, $d['texto'] );
			} elseif ( isset( $d['arbol'] ) ) {
				$bien = wp_json_encode( Kiju2_Documento::valor( $doc->arbol, $d['arbol'][0], $d['arbol'][1] ) ) === wp_json_encode( $d['arbol'][3] );
			} elseif ( isset( $d['fuera'] ) ) {
				$bien = is_array( $doc->arbol ) && ! Kiju2_Documento::buscar( $doc->arbol, $d['fuera']['elemento']['id'] );
			} else {
				$el   = Kiju2_Documento::buscar( $doc->arbol, $d['widget']['elemento']['id'] );
				$bien = $el && Kiju2_Documento::mismo( $el, $d['widget']['elemento'] );
			}
		}
		if ( isset( $d['alt'] ) ) {
			$bien = $bien && (string) get_post_meta( $d['alt'][0], '_wp_attachment_image_alt', true ) === $d['alt'][2];
		}
		if ( isset( $d['jsonld'] ) ) {
			$bien = $bien && Kiju2_Seo::jsonld( $x ) === $d['jsonld'][1];
		}
		if ( isset( $d['estado'] ) ) {
			$bien = $bien && $x->post_status === $d['estado'][1];
		}
		if ( isset( $d['columnas'] ) ) {
			$bien = $bien && self::mismos( self::campos( $x ), $d['columnas'][1] );
		}
		if ( isset( $d['seo'] ) ) {
			$bien = $bien && Kiju2_Seo::fuente() === $d['seo'][0] && self::mismos( Kiju2_Seo::guardado( $x, $d['seo'][0] ), $d['seo'][2] );
		}
		return $bien ? 'vigente' : 'divergido';
	}
}
