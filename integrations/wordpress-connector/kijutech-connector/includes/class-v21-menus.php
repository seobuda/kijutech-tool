<?php
/**
 * Menús. Los clásicos son entradas sueltas («nav_menu_item») con su orden y su padre: cada operación guarda solo lo que mueve.
 * Los de bloques son el contenido de una entrada «wp_navigation»: ahí son sustituciones de texto como las demás.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Menus {
	const PADRE = '_menu_item_menu_item_parent';
	const MARCA = '_kiju_marca';
	/** Destino de un elemento: lo que decide si enlaza a una página o a una dirección suelta. */
	const DESTINO = array( 'tipo' => '_menu_item_type', 'objeto' => '_menu_item_object', 'objeto_id' => '_menu_item_object_id', 'url' => '_menu_item_url' );

	// --- Lectura -----------------------------------------------------------------------------------------------------------------

	/** Elementos de un menú clásico en su orden: id → array( id, orden, padre, titulo, tipo, objeto, objeto_id, url ). */
	private static function filas( $menu ) {
		global $wpdb;
		$out = array();
		foreach ( $wpdb->get_results( $wpdb->prepare( "SELECT p.ID, p.menu_order, p.post_title FROM {$wpdb->posts} p JOIN {$wpdb->term_relationships} r ON r.object_id = p.ID JOIN {$wpdb->term_taxonomy} t ON t.term_taxonomy_id = r.term_taxonomy_id WHERE t.term_id = %d AND t.taxonomy = 'nav_menu' AND p.post_type = 'nav_menu_item' AND p.post_status = 'publish' ORDER BY p.menu_order, p.ID", $menu ) ) as $f ) {
			$id = intval( $f->ID );
			wp_cache_delete( $id, 'post_meta' );
			$out[ $id ] = array( 'id' => $id, 'orden' => intval( $f->menu_order ), 'padre' => intval( get_post_meta( $id, self::PADRE, true ) ), 'titulo' => $f->post_title );
			foreach ( self::DESTINO as $k => $m ) {
				$out[ $id ][ $k ] = (string) get_post_meta( $id, $m, true );
			}
		}
		return $out;
	}

	private static function hash( $filas ) {
		return Kiju2_Html::hash( wp_json_encode( array_values( $filas ) ) );
	}

	public static function ficha( $menu ) {
		$sitios = array_keys( array_filter( (array) get_nav_menu_locations(), function ( $id ) use ( $menu ) {
			return intval( $id ) === $menu->term_id;
		} ) );
		$filas  = self::filas( $menu->term_id );
		$vistos = array();
		foreach ( (array) wp_get_nav_menu_items( $menu->term_id, array( 'update_post_term_cache' => false ) ) as $i ) {
			if ( is_object( $i ) ) {
				$vistos[ $i->ID ] = $i;
			}
		}
		$out = array();
		$n   = 0;
		foreach ( $filas as $id => $f ) {
			$v   = isset( $vistos[ $id ] ) ? $vistos[ $id ] : null;
			$ref = null;
			if ( 'post_type' === $f['tipo'] || 'taxonomy' === $f['tipo'] ) {
				$x   = 'taxonomy' === $f['tipo'] ? get_term( intval( $f['objeto_id'] ), $f['objeto'] ) : get_post( intval( $f['objeto_id'] ) );
				$ref = $x instanceof WP_Post || $x instanceof WP_Term ? Kiju2_Objeto::referencia( $x ) : null;
			}
			$out[] = array( 'id' => $id, 'texto' => Kiju2_Html::plano( $v ? $v->title : $f['titulo'] ), 'url' => $v ? (string) $v->url : $f['url'], 'padre' => isset( $filas[ $f['padre'] ] ) ? $f['padre'] : null, 'orden' => ++$n, 'objeto' => $ref );
		}
		return array( 'objeto' => Kiju2_Objeto::referencia( $menu ), 'nombre' => Kiju2_Html::plano( $menu->name ), 'ubicaciones' => $sitios, 'hash' => self::hash( $filas ), 'elementos' => $out );
	}

	/** /leer de un menú clásico, con la misma forma que lo demás. */
	public static function leer( $menu ) {
		$f = self::ficha( $menu );
		return $f + array( 'url' => home_url( '/' ), 'titulo' => $f['nombre'], 'slug' => $menu->slug, 'estado' => 'publish', 'editor' => null, 'modificado' => null, 'huella' => $f['hash'], 'segmentos' => array(), 'imagenes' => array(), 'enlaces' => array(), 'meta' => null, 'datos_estructurados' => null, 'extracto' => '', 'h1' => null, 'editable' => true, 'motivo' => null );
	}

	// --- Clásico: planificar -------------------------------------------------------------------------------------------------------

	private static function elemento( $filas, $id, $que = 'elemento' ) {
		if ( ! is_scalar( $id ) || ! isset( $filas[ intval( $id ) ] ) ) {
			throw new Kiju2_Error( 'kiju_valor', "El «{$que}» no es de este menú." );
		}
		return $filas[ intval( $id ) ];
	}

	private static function pedir_hash( $op, $real ) {
		if ( ! isset( $op['hash'] ) || ! is_string( $op['hash'] ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Falta el hash del menú.' );
		}
		if ( ! hash_equals( $real, $op['hash'] ) ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'El menú ha cambiado desde que se leyó.' );
		}
	}

	private static function texto( $op ) {
		$t = Kiju2_Objeto::linea( isset( $op['texto'] ) ? $op['texto'] : null, 120, 'Texto del menú' );
		if ( '' === $t ) {
			throw new Kiju2_Error( 'kiju_valor', 'El elemento del menú necesita un texto.' );
		}
		return $t;
	}

	/** Destino para una dirección: como página o categoría si es de esta web; si no, enlace suelto. */
	private static function destino( $url ) {
		$url = Kiju2_Objeto::url_nueva( $url );
		$r   = false === strpos( $url, '#' ) && false === strpos( $url, '?' ) ? Kiju2_Objeto::resolver( $url ) : array( 'objeto' => null );
		if ( $r['objeto'] && 'publish' === $r['estado'] && in_array( $r['objeto']['tipo'], array( 'entrada', 'termino' ), true ) ) {
			return array( 'tipo' => 'termino' === $r['objeto']['tipo'] ? 'taxonomy' : 'post_type', 'objeto' => $r['objeto']['subtipo'], 'objeto_id' => (string) $r['objeto']['id'], 'url' => '' );
		}
		return array( 'tipo' => 'custom', 'objeto' => 'custom', 'objeto_id' => null, 'url' => '/' === $url[0] ? Kiju2_Objeto::absoluta( $url ) : $url );
	}

	/** Un elemento y todo lo que cuelga de él, en orden. */
	private static function rama( $filas, $id ) {
		$out = array( $id );
		do {
			$n = count( $out );
			foreach ( $filas as $f ) {
				if ( in_array( $f['padre'], $out, true ) && ! in_array( $f['id'], $out, true ) ) {
					$out[] = $f['id'];
				}
			}
		} while ( count( $out ) > $n );
		return array_values( array_intersect( array_keys( $filas ), $out ) );
	}

	/** Dónde va: array( padre, id tras el que se pone en la lista seguida | 0 ). */
	private static function lugar( $filas, $op, $quien = 0 ) {
		$tras  = isset( $op['despues_de'] ) ? self::elemento( $filas, $op['despues_de'], 'despues_de' ) : null;
		$padre = ! empty( $op['padre'] ) ? self::elemento( $filas, $op['padre'], 'padre' )['id'] : 0;
		if ( $tras && isset( $op['padre'] ) && $tras['padre'] !== $padre ) {
			throw new Kiju2_Error( 'kiju_valor', '«despues_de» no cuelga de ese «padre».' );
		}
		$padre = $tras ? $tras['padre'] : $padre;
		$rama  = $quien ? self::rama( $filas, $quien ) : array();
		if ( in_array( $padre, $rama, true ) || ( $tras && in_array( $tras['id'], $rama, true ) ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Un elemento no se puede poner dentro ni detrás de sí mismo.' );
		}
		$resto = array_diff_key( $filas, array_flip( $rama ) );
		if ( $tras || $padre ) {
			$r = self::rama( $resto, $tras ? $tras['id'] : $padre );
			return array( $padre, end( $r ) );
		}
		$ids = array_keys( $resto );
		return array( 0, $ids ? end( $ids ) : 0 );
	}

	/** Números de orden para esa lista tocando los menos posibles: array( array( id, antes, despues ), … ). «0» es el nuevo. */
	private static function numerar( $lista, $filas ) {
		$out = array();
		$ult = 0;
		foreach ( $lista as $id ) {
			$hoy = isset( $filas[ $id ] ) ? $filas[ $id ]['orden'] : -1;
			$n   = $hoy > $ult ? $hoy : $ult + 1;
			if ( $n !== $hoy ) {
				$out[] = array( $id, $hoy, $n );
			}
			$ult = $n;
		}
		return $out;
	}

	private static function meter( $lista, $tras, $nuevos ) {
		$i = $tras ? array_search( $tras, $lista, true ) : -1;
		array_splice( $lista, false === $i ? count( $lista ) : $i + 1, 0, $nuevos );
		return $lista;
	}

	private static function anterior( $lista, $id ) {
		$i = array_search( $id, $lista, true );
		return $i ? $lista[ $i - 1 ] : 0;
	}

	/** Hermano de delante (0 si es el primero de los suyos). */
	private static function hermano( $filas, $id ) {
		$ant = 0;
		foreach ( $filas as $f ) {
			if ( $f['id'] === $id ) {
				break;
			}
			$ant = $f['padre'] === $filas[ $id ]['padre'] ? $f['id'] : $ant;
		}
		return $ant;
	}

	private static function ver( $menu, $id ) {
		foreach ( self::ficha( $menu )['elementos'] as $e ) {
			if ( $e['id'] === $id ) {
				unset( $e['orden'] );
				return $e;
			}
		}
		return null;
	}

	public static function planificar( $obj, $op ) {
		$menu  = $obj['termino'];
		$filas = self::filas( $menu->term_id );
		self::pedir_hash( $op, self::hash( $filas ) );
		$ids = array_keys( $filas );
		$d   = array( 'clase' => __CLASS__, 'accion' => substr( $op['op'], 5 ), 'ordenes' => array_column( $filas, 'orden', 'id' ) );
		if ( 'menu.anadir' === $op['op'] ) {
			list( $padre, $tras ) = self::lugar( $filas, $op );
			$texto                = self::texto( $op );
			$destino              = self::destino( isset( $op['url'] ) ? $op['url'] : null );
			$orden                = self::numerar( self::meter( $ids, $tras, array( 0 ) ), $filas );
			$nuevo                = 1;
			foreach ( $orden as $i => $o ) {
				if ( 0 === $o[0] ) {
					$nuevo = $o[2];
					unset( $orden[ $i ] );
				}
			}
			$d += array( 'marca' => wp_generate_password( 20, false ), 'fila' => array( 'titulo' => str_replace( '<', '&lt;', $texto ), 'padre' => $padre, 'orden' => $nuevo ) + $destino, 'orden' => array_values( $orden ) );
			return array( 'mas' => $d, 'toca' => array( 'menu' ), 'antes' => null, 'despues' => array( 'texto' => $texto, 'url' => $op['url'], 'padre' => $padre ? $padre : null, 'enlaza' => 'custom' === $destino['tipo'] ? 'direccion' : 'pagina' ) );
		}
		$e        = self::elemento( $filas, isset( $op['elemento'] ) ? $op['elemento'] : null );
		$id       = $e['id'];
		$d       += array( 'id' => $id );
		$ver      = self::ver( $menu, $id );
		$ref      = array( 'ref' => (string) $id );
		if ( 'menu.editar' === $op['op'] ) {
			$n = array();
			if ( isset( $op['texto'] ) ) {
				$n['titulo'] = str_replace( '<', '&lt;', self::texto( $op ) );
			}
			if ( isset( $op['url'] ) ) {
				$n += self::destino( $op['url'] );
				if ( 'custom' === $n['tipo'] ) {
					$n['objeto_id'] = (string) $id; // Así lo guarda WordPress en los enlaces sueltos.
				}
				if ( '' === $e['titulo'] && ! isset( $n['titulo'] ) ) {
					// Sin texto propio, WordPress enseña el título de la página: al cambiar de destino cambiaría solo.
					$n['titulo'] = str_replace( '<', '&lt;', $ver['texto'] );
				}
			}
			$n = array_diff_assoc( $n, $e );
			if ( ! $n ) {
				throw Kiju2_Textos::sin_cambios();
			}
			$d      += array( 'antes' => array_intersect_key( $e, $n ), 'despues' => $n );
			$despues = array( 'texto' => isset( $op['texto'] ) ? self::texto( $op ) : $ver['texto'], 'url' => isset( $op['url'] ) ? $op['url'] : $ver['url'] );
			return array( 'mas' => $d, 'toca' => array( "menu:{$id}" ), 'antes' => array( 'texto' => $ver['texto'], 'url' => $ver['url'] ), 'despues' => $despues );
		}
		if ( 'menu.quitar' === $op['op'] ) {
			$hijos = array();
			foreach ( $filas as $f ) {
				if ( $f['padre'] === $id ) {
					$hijos[] = $f['id'];
				}
			}
			$d += array( 'padre' => $e['padre'], 'hijos' => $hijos, 'tras' => self::anterior( $ids, $id ), 'copia' => self::copia( $id ) );
			return array( 'mas' => $d, 'toca' => array( 'menu', "menu:{$id}" ), 'antes' => $ver, 'despues' => null );
		}
		list( $padre, $tras ) = self::lugar( $filas, $op, $id );
		$rama                 = self::rama( $filas, $id );
		$lista                = self::meter( array_values( array_diff( $ids, $rama ) ), $tras, $rama );
		$orden                = self::numerar( $lista, $filas );
		if ( ! $orden && $padre === $e['padre'] ) {
			throw Kiju2_Textos::sin_cambios();
		}
		$luego = array();
		foreach ( $lista as $x ) {
			$luego[ $x ] = $filas[ $x ];
		}
		$luego[ $id ]['padre'] = $padre;
		$d                    += array( 'antes' => array( $e['padre'], self::hermano( $filas, $id ), self::anterior( $ids, $id ) ), 'despues' => array( $padre, self::hermano( $luego, $id ), $tras ), 'orden' => $orden );
		return array( 'mas' => $d, 'toca' => array( 'menu', "menu:{$id}" ), 'antes' => array( 'padre' => $e['padre'] ? $e['padre'] : null, 'despues_de' => $d['antes'][1] ? $d['antes'][1] : null ), 'despues' => array( 'padre' => $padre ? $padre : null, 'despues_de' => $d['despues'][1] ? $d['despues'][1] : null ) );
	}

	// --- Clásico: estado y guardado ------------------------------------------------------------------------------------------------

	private static function por_marca( $marca ) {
		global $wpdb;
		return intval( $wpdb->get_var( $wpdb->prepare( "SELECT post_id FROM {$wpdb->postmeta} WHERE meta_key = %s AND meta_value = %s LIMIT 1", self::MARCA, $marca ) ) );
	}

	public static function estado( $obj, $d ) {
		$filas = self::filas( $obj['id'] );
		if ( 'anadir' === $d['accion'] ) {
			$id = self::por_marca( $d['marca'] );
			if ( ! $id || ! isset( $filas[ $id ] ) ) {
				return 'original';
			}
			$quiero = array_diff_key( $d['fila'], array( 'orden' => 1, 'objeto_id' => 1 ) );
			return array_intersect_key( $filas[ $id ], $quiero ) == $quiero ? 'vigente' : 'otro'; // phpcs:ignore -- Mismo contenido, sin mirar el orden.
		}
		$hay = isset( $filas[ $d['id'] ] );
		if ( 'quitar' === $d['accion'] ) {
			return $hay ? 'original' : 'vigente';
		}
		if ( ! $hay ) {
			return 'otro';
		}
		if ( 'editar' === $d['accion'] ) {
			$v = array_intersect_key( $filas[ $d['id'] ], $d['despues'] );
			return $v == $d['despues'] ? 'vigente' : ( $v == $d['antes'] ? 'original' : 'otro' ); // phpcs:ignore
		}
		$v = array( $filas[ $d['id'] ]['padre'], self::hermano( $filas, $d['id'] ) );
		return array_slice( $d['despues'], 0, 2 ) === $v ? 'vigente' : ( array_slice( $d['antes'], 0, 2 ) === $v ? 'original' : 'otro' );
	}

	/** ¿Tiene cada elemento el orden de antes o el que se le estaba poniendo? Si no, alguien ha reordenado el menú después. */
	private static function mismo_orden( $filas, $d ) {
		$puesto = array_column( $d['orden'], 2, 0 );
		foreach ( $filas as $id => $f ) {
			if ( ! isset( $d['ordenes'][ $id ] ) || ( $f['orden'] !== $d['ordenes'][ $id ] && ( ! isset( $puesto[ $id ] ) || $f['orden'] !== $puesto[ $id ] ) ) ) {
				return false;
			}
		}
		return true;
	}

	/** El elemento nuevo lleva nuestra marca, y al quitar «original» no basta para saber si acabó. */
	public static function a_medias( $obj, $d ) {
		$filas = self::filas( $obj['id'] );
		if ( 'mover' === $d['accion'] ) {
			return isset( $filas[ $d['id'] ] ) && in_array( $filas[ $d['id'] ]['padre'], array( $d['antes'][0], $d['despues'][0] ), true ) && self::mismo_orden( $filas, $d );
		}
		if ( 'editar' !== $d['accion'] ) {
			return true;
		}
		foreach ( isset( $filas[ $d['id'] ] ) ? array_intersect_key( $filas[ $d['id'] ], $d['despues'] ) : array() as $k => $v ) {
			if ( $v != $d['antes'][ $k ] && $v != $d['despues'][ $k ] ) { // phpcs:ignore -- Números y textos, como en estado().
				return false;
			}
		}
		return isset( $filas[ $d['id'] ] );
	}

	public static function poner( $obj, $d, $sentido ) {
		$menu = $obj['id'];
		$ida  = 'ida' === $sentido;
		Kiju2_Guardar::con_permisos(
			'nav_menu_item',
			function () use ( $menu, $d, $ida, $sentido ) {
				self::{$d['accion']}( $menu, $d, $ida, $sentido );
			}
		);
		$e = self::estado( $obj, $d );
		if ( $e !== ( $ida ? 'vigente' : 'original' ) ) {
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'El menú no ha quedado como se pidió: se ha dejado como estaba.', array(), "menu.{$d['accion']}" );
		}
	}

	private static function columna( $id, $cols ) {
		global $wpdb;
		$wpdb->update( $wpdb->posts, $cols, array( 'ID' => $id ) );
		clean_post_cache( $id );
	}

	/** Al reponer se escribe directo en la base: el plugin que acaba de fallar volvería a fallar. */
	private static function meta( $id, $clave, $valor, $directo ) {
		global $wpdb;
		if ( ! $directo ) {
			update_post_meta( $id, $clave, wp_slash( (string) $valor ) );
			return;
		}
		$wpdb->update( $wpdb->postmeta, array( 'meta_value' => (string) $valor ), array( 'post_id' => $id, 'meta_key' => $clave ) ); // phpcs:ignore WordPress.DB.SlowDBQuery
		wp_cache_delete( $id, 'post_meta' );
	}

	/** Pone los números de orden. Al deshacer, solo si nadie los ha cambiado; si no, la lista ya está bien ordenada como está. */
	private static function ordenar( $menu, $orden, $ida ) {
		$filas = self::filas( $menu );
		$bien  = true;
		foreach ( $ida ? array() : $orden as $o ) {
			$bien = $bien && isset( $filas[ $o[0] ] ) && $filas[ $o[0] ]['orden'] === $o[2];
		}
		// Al poner, del último al primero: si se corta en medio, no quedan dos con el mismo número ni parece ya hecho.
		foreach ( $bien ? ( $ida ? array_reverse( $orden ) : $orden ) : array() as $o ) {
			if ( isset( $filas[ $o[0] ] ) ) {
				self::columna( $o[0], array( 'menu_order' => $ida ? $o[2] : $o[1] ) );
			}
		}
		return $bien;
	}

	/** Tras un corte puede haber solo una parte de los números puestos: se vuelve a los de antes si nadie ha reordenado. */
	private static function reordenar( $menu, $d ) {
		$filas = self::filas( $menu );
		$bien  = self::mismo_orden( $filas, $d );
		foreach ( $bien ? $filas : array() as $id => $f ) {
			if ( $f['orden'] !== $d['ordenes'][ $id ] ) {
				self::columna( $id, array( 'menu_order' => $d['ordenes'][ $id ] ) );
			}
		}
		return $bien;
	}

	private static function anadir( $menu, $d, $ida, $sentido ) {
		if ( ! $ida ) {
			$id = self::por_marca( $d['marca'] );
			foreach ( $id ? self::filas( $menu ) : array() as $f ) {
				if ( $f['padre'] === $id ) {
					self::meta( $f['id'], self::PADRE, $d['fila']['padre'], true ); // Alguien colgó algo de él: no se pierde.
				}
			}
			try {
				if ( $id ) {
					wp_delete_post( $id, true );
				}
			} catch ( \Throwable $e ) {
				if ( 'reponer' !== $sentido ) {
					throw $e;
				}
				unset( $e );
			}
			'reponer' === $sentido ? self::reordenar( $menu, $d ) : self::ordenar( $menu, $d['orden'], false );
			return;
		}
		if ( self::por_marca( $d['marca'] ) ) {
			return;
		}
		$f     = $d['fila'];
		// La marca va la primera: si otro plugin corta el guardado, por ella se encuentra lo que haya quedado.
		$metas = array( self::MARCA => $d['marca'], self::PADRE => (string) $f['padre'], '_menu_item_target' => '', '_menu_item_classes' => array( '' ), '_menu_item_xfn' => '' );
		foreach ( self::DESTINO as $k => $m ) {
			$metas[ $m ] = (string) $f[ $k ];
		}
		// Nace como borrador: si algo se corta aquí, no se ve en la web.
		$id = wp_insert_post( wp_slash( array( 'post_type' => 'nav_menu_item', 'post_status' => 'draft', 'post_title' => $f['titulo'], 'menu_order' => $f['orden'], 'meta_input' => $metas ) ), true );
		if ( is_wp_error( $id ) || ! $id ) {
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'WordPress no ha creado el elemento del menú.' );
		}
		if ( 'custom' === $f['tipo'] ) {
			update_post_meta( $id, self::DESTINO['objeto_id'], (string) $id );
		}
		wp_set_object_terms( $id, array( $menu ), 'nav_menu' );
		self::ordenar( $menu, $d['orden'], true );
		self::columna( $id, array( 'post_status' => 'publish', 'post_name' => (string) $id ) );
	}

	private static function editar( $menu, $d, $ida, $sentido ) {
		$v = $ida ? $d['despues'] : $d['antes'];
		foreach ( self::DESTINO as $k => $m ) {
			if ( array_key_exists( $k, $v ) ) {
				self::meta( $d['id'], $m, $v[ $k ], 'reponer' === $sentido );
			}
		}
		if ( isset( $v['titulo'] ) ) {
			self::columna( $d['id'], array( 'post_title' => $v['titulo'] ) );
		}
	}

	private static function mover( $menu, $d, $ida, $sentido ) {
		$bien = 'reponer' === $sentido ? self::reordenar( $menu, $d ) : self::ordenar( $menu, $d['orden'], $ida );
		if ( ! $bien && 'reponer' === $sentido ) {
			return;
		}
		self::meta( $d['id'], self::PADRE, $ida ? $d['despues'][0] : $d['antes'][0], 'reponer' === $sentido );
		if ( ! $bien ) {
			self::recolocar( $menu, $d['id'], $d['antes'][2] );
		}
	}

	/** Pone un elemento, con lo que cuelga de él, detrás de otro. Si ese otro ya no está, al final. */
	private static function recolocar( $menu, $id, $tras ) {
		$filas = self::filas( $menu );
		$rama  = self::rama( $filas, $id );
		$lista = self::meter( array_values( array_diff( array_keys( $filas ), $rama ) ), $tras, $rama );
		self::ordenar( $menu, self::numerar( $lista, $filas ), true );
	}

	private static function copia( $id ) {
		global $wpdb;
		return array(
			'fila'     => Kiju2_Guardar::fila( $id ),
			'metas'    => $wpdb->get_results( $wpdb->prepare( "SELECT meta_key, meta_value FROM {$wpdb->postmeta} WHERE post_id = %d ORDER BY meta_id", $id ), ARRAY_N ),
			'terminos' => $wpdb->get_results( $wpdb->prepare( "SELECT term_taxonomy_id, term_order FROM {$wpdb->term_relationships} WHERE object_id = %d", $id ), ARRAY_N ),
		);
	}

	private static function quitar( $menu, $d, $ida, $sentido ) {
		global $wpdb;
		if ( $ida ) {
			// Primero suben los hijos: si se corta en medio, ninguno se queda colgando de algo que ya no existe.
			foreach ( $d['hijos'] as $h ) {
				update_post_meta( $h, self::PADRE, (string) $d['padre'] );
			}
			if ( get_post( $d['id'] ) && ! wp_delete_post( $d['id'], true ) ) {
				throw new Kiju2_Error( 'kiju_guardado_distinto', 'WordPress no ha dejado quitar el elemento del menú.' );
			}
			return;
		}
		$c = $d['copia'];
		if ( ! Kiju2_Guardar::fila( $d['id'] ) ) {
			// Con su mismo número y sus mismos datos, tal cual estaban en la base.
			$wpdb->insert( $wpdb->posts, $c['fila'] );
			$wpdb->delete( $wpdb->postmeta, array( 'post_id' => $d['id'] ) );
			foreach ( $c['metas'] as $m ) {
				$wpdb->insert( $wpdb->postmeta, array( 'post_id' => $d['id'], 'meta_key' => $m[0], 'meta_value' => $m[1] ) ); // phpcs:ignore WordPress.DB.SlowDBQuery
			}
			foreach ( $c['terminos'] as $t ) {
				$wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO {$wpdb->term_relationships} (object_id, term_taxonomy_id, term_order) VALUES (%d, %d, %d)", $d['id'], $t[0], $t[1] ) );
			}
			wp_cache_delete( $d['id'], 'post_meta' );
			clean_post_cache( $d['id'] );
			clean_object_term_cache( $d['id'], 'nav_menu_item' );
			wp_update_term_count_now( array( get_term( $menu, 'nav_menu' )->term_taxonomy_id ), 'nav_menu' );
		}
		$filas = self::filas( $menu );
		foreach ( $d['hijos'] as $h ) {
			if ( isset( $filas[ $h ] ) && $filas[ $h ]['padre'] === $d['padre'] ) {
				self::meta( $h, self::PADRE, $d['id'], true );
			}
		}
		if ( self::anterior( array_keys( $filas ), $d['id'] ) !== $d['tras'] && 'reponer' !== $sentido ) {
			self::recolocar_solo( $menu, $d['id'], $d['tras'] );
		}
	}

	/** Igual que recolocar(), pero sin arrastrar a sus hijos: nunca se movieron de su sitio. */
	private static function recolocar_solo( $menu, $id, $tras ) {
		$filas = self::filas( $menu );
		self::ordenar( $menu, self::numerar( self::meter( array_values( array_diff( array_keys( $filas ), array( $id ) ) ), $tras, array( $id ) ), $filas ), true );
	}

	// --- Menú de bloques -------------------------------------------------------------------------------------------------------------

	private static function atributos( $b ) {
		// Solo el primer nivel como array: un objeto vacío de dentro tiene que seguir siendo un objeto al volver a escribirlo.
		$a = '' === $b['json'] ? new stdClass() : json_decode( $b['json'] );
		return is_object( $a ) ? (array) $a : null;
	}

	/** «n<k>» → bloque k de los que son un elemento del menú. */
	private static function bloques( $h ) {
		$out = array();
		foreach ( $h->bloques as $i => $b ) {
			$padre = $b['padre'];
			while ( null !== $padre && ! isset( $out[ "n{$padre}" ] ) ) {
				$padre = $h->bloques[ $padre ]['padre'];
			}
			$a = self::atributos( $b );
			if ( in_array( $b['n'], array( 'core/navigation-link', 'core/navigation-submenu', 'core/home-link', 'core/page-list' ), true ) ) {
				$out[ "n{$i}" ] = $b + array( 'i' => $i, 'dentro' => null === $padre ? null : "n{$padre}", 'a' => $a, 'enlace' => 0 === strpos( $b['n'], 'core/navigation-' ) && null !== $a );
			}
		}
		return $out;
	}

	public static function leer_bloques( $post ) {
		$doc = new Kiju2_Documento( $post );
		$out = array();
		$n   = 0;
		foreach ( isset( $doc->campos['c'] ) ? self::bloques( $doc->html( 'c' ) ) : array() as $id => $b ) {
			$ref = null;
			if ( ! empty( $b['a']['id'] ) && ! empty( $b['a']['kind'] ) ) {
				$x   = 'taxonomy' === $b['a']['kind'] ? get_term( intval( $b['a']['id'] ) ) : ( 'post-type' === $b['a']['kind'] ? get_post( intval( $b['a']['id'] ) ) : null );
				$ref = $x instanceof WP_Post || $x instanceof WP_Term ? Kiju2_Objeto::referencia( $x ) : null;
			}
			$texto = isset( $b['a']['label'] ) && is_string( $b['a']['label'] ) ? Kiju2_Html::plano( $b['a']['label'] ) : ( 'core/page-list' === $b['n'] ? 'Lista automática de páginas' : ( 'core/home-link' === $b['n'] ? 'Inicio' : '' ) );
			$url   = isset( $b['a']['url'] ) && is_string( $b['a']['url'] ) ? $b['a']['url'] : ( 'core/home-link' === $b['n'] ? home_url( '/' ) : '' );
			$out[] = array( 'id' => $id, 'texto' => $texto, 'url' => $url, 'padre' => $b['dentro'], 'orden' => ++$n, 'objeto' => $ref, 'editable' => $b['enlace'] );
		}
		return array( 'hash' => Kiju2_Html::hash( $post->post_content ), 'elementos' => $out );
	}

	private static function bloque_de( $todos, $id, $que ) {
		if ( ! is_string( $id ) || ! isset( $todos[ $id ] ) ) {
			throw new Kiju2_Error( 'kiju_valor', "El «{$que}» no es de este menú." );
		}
		return $todos[ $id ];
	}

	/** JSON de un comentario de bloque, con los mismos escapes que WordPress. */
	private static function json( $a ) {
		return $a ? serialize_block_attributes( $a ) . ' ' : '';
	}

	private static function fin( $b ) {
		return null === $b['cierre_fin'] ? $b['fin'] : $b['cierre_fin'];
	}

	private static function atributos_enlace( $texto, $url ) {
		$d = self::destino( $url );
		$a = array( 'label' => str_replace( array( '&', '<', '>' ), array( '&amp;', '&lt;', '&gt;' ), $texto ) );
		if ( 'custom' === $d['tipo'] ) {
			return $a + array( 'url' => $d['url'], 'kind' => 'custom', 'isTopLevelLink' => true );
		}
		$tax = 'taxonomy' === $d['tipo'];
		return $a + array( 'type' => $d['objeto'], 'id' => intval( $d['objeto_id'] ), 'url' => $tax ? get_term_link( intval( $d['objeto_id'] ) ) : get_permalink( intval( $d['objeto_id'] ) ), 'kind' => $tax ? 'taxonomy' : 'post-type', 'isTopLevelLink' => true );
	}

	/** Posición donde meter un elemento y, si su padre todavía no es un submenú, el cambio que lo convierte: array( pos, reps, abre, cierra ). */
	private static function hueco( $h, $todos, $op, $quien = null ) {
		$tras  = isset( $op['despues_de'] ) ? self::bloque_de( $todos, $op['despues_de'], 'despues_de' ) : null;
		$padre = ! empty( $op['padre'] ) ? $op['padre'] : null;
		if ( $padre ) {
			self::bloque_de( $todos, $padre, 'padre' );
		}
		if ( $tras && isset( $op['padre'] ) && $tras['dentro'] !== $padre ) {
			throw new Kiju2_Error( 'kiju_valor', '«despues_de» no cuelga de ese «padre».' );
		}
		$padre = $tras ? $tras['dentro'] : $padre;
		for ( $x = $tras ? $op['despues_de'] : $padre; $x; $x = $todos[ $x ]['dentro'] ) {
			if ( $x === $quien ) {
				throw new Kiju2_Error( 'kiju_valor', 'Un elemento no se puede poner dentro ni detrás de sí mismo.' );
			}
		}
		if ( $tras ) {
			return array( self::fin( $tras ), null, $padre );
		}
		if ( ! $padre ) {
			return array( strlen( rtrim( $h->h ) ), null, null );
		}
		$p = $todos[ $padre ];
		if ( ! $p['enlace'] ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Dentro de ese elemento no se puede colgar nada.' );
		}
		return array( null === $p['cierre_ini'] ? $p['fin'] : $p['cierre_ini'], $p, $padre );
	}

	/** Operaciones sobre «wp_navigation», como sustituciones de texto. */
	public static function compilar( $doc, $op ) {
		$h = isset( $doc->campos['c'] ) ? $doc->html( 'c' ) : null;
		if ( ! $h ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Ese menú no se puede leer.' );
		}
		self::pedir_hash( $op, Kiju2_Html::hash( $h->h ) );
		$todos = self::bloques( $h );
		if ( 'menu.anadir' === $op['op'] ) {
			$texto                     = self::texto( $op );
			list( $pos, $en, $padre ) = self::hueco( $h, $todos, $op );
			$a                         = self::atributos_enlace( $texto, isset( $op['url'] ) ? $op['url'] : null );
			$a['isTopLevelLink']       = ! $padre;
			$nuevo                     = '<!-- wp:navigation-link ' . self::json( $a ) . '/-->';
			return self::con_padre( $h, $en, $pos, $nuevo, array() ) + array( 'antes' => null, 'despues' => array( 'texto' => $texto, 'url' => $op['url'], 'padre' => $padre, 'enlaza' => 'custom' === $a['kind'] ? 'direccion' : 'pagina' ) );
		}
		$id  = isset( $op['elemento'] ) ? $op['elemento'] : null;
		$b   = self::bloque_de( $todos, $id, 'elemento' );
		$ver = array( 'texto' => isset( $b['a']['label'] ) ? Kiju2_Html::plano( $b['a']['label'] ) : '', 'url' => isset( $b['a']['url'] ) ? $b['a']['url'] : '' );
		if ( 'menu.editar' === $op['op'] ) {
			if ( ! $b['enlace'] ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'Ese elemento lo pone WordPress solo: no tiene texto ni dirección propios.' );
			}
			$texto = isset( $op['texto'] ) ? self::texto( $op ) : $ver['texto'];
			$a     = $b['a'];
			if ( isset( $op['texto'] ) || isset( $op['url'] ) ) {
				$n          = self::atributos_enlace( $texto, isset( $op['url'] ) ? $op['url'] : '#' );
				$a['label'] = isset( $op['texto'] ) ? $n['label'] : ( isset( $a['label'] ) ? $a['label'] : '' );
				if ( isset( $op['url'] ) ) {
					unset( $a['type'], $a['id'], $n['label'], $n['isTopLevelLink'], $a['metadata'] );
					$a = array_merge( $a, $n );
				}
			}
			if ( $a === $b['a'] ) {
				throw Kiju2_Textos::sin_cambios();
			}
			$nom = substr( $b['n'], 5 );
			$rep = "<!-- wp:{$nom} " . self::json( $a ) . ( null === $b['cierre_fin'] ? '/-->' : '-->' );
			return array( 'reps' => array( array( 'c', $b['ini'], $b['fin'], $rep, false ) ), 'region' => array( 'c', $b['ini'], $b['fin'], 'etiqueta' ), 'antes' => $ver, 'despues' => array( 'texto' => $texto, 'url' => isset( $op['url'] ) ? $op['url'] : $ver['url'] ) );
		}
		$ini = $b['ini'];
		$fin = self::fin( $b );
		if ( 'menu.quitar' === $op['op'] ) {
			$dentro = null === $b['cierre_ini'] ? '' : trim( substr( $h->h, $b['fin'], $b['cierre_ini'] - $b['fin'] ) );
			if ( '' !== $dentro ) {
				return array( 'reps' => array( array( 'c', $b['ini'], $b['fin'], '', false ), array( 'c', $b['cierre_ini'], $b['cierre_fin'], '', false ) ), 'region' => array( 'c', $ini, $fin, 'etiqueta' ), 'antes' => $ver, 'despues' => null );
			}
			$fin += strspn( $h->h, " \t\r\n", $fin );
			return array( 'reps' => array( array( 'c', $ini, $fin, '', false ) ), 'region' => array( 'c', $ini, $fin, 'borrado' ), 'antes' => $ver, 'despues' => null );
		}
		list( $pos, $en, $padre ) = self::hueco( $h, $todos, $op, $id );
		$trozo                    = substr( $h->h, $ini, $fin - $ini );
		$entre                    = $pos < $ini ? substr( $h->h, $pos, $ini - $pos ) : substr( $h->h, $fin, $pos - $fin );
		if ( '' === trim( $entre ) && ! ( $en && null === $en['cierre_ini'] ) ) {
			throw Kiju2_Textos::sin_cambios();
		}
		return self::con_padre( $h, $en, $pos, $trozo, array( array( 'c', $ini, $fin, '', true ) ) ) + array( 'antes' => array( 'padre' => $b['dentro'] ), 'despues' => array( 'padre' => $padre, 'despues_de' => isset( $op['despues_de'] ) ? $op['despues_de'] : null ) );
	}

	/** Mete un trozo en su sitio; si el padre es un enlace sin hijos, pasa a ser submenú con el trozo dentro. */
	private static function con_padre( $h, $en, $pos, $trozo, $reps ) {
		if ( $en && null === $en['cierre_ini'] ) {
			$a      = self::json( $en['a'] );
			$reps[] = array( 'c', $en['ini'], $en['fin'], "<!-- wp:navigation-submenu {$a}-->\n{$trozo}\n<!-- /wp:navigation-submenu -->", true );
		} else {
			$reps[] = array( 'c', $pos, $pos, ( $pos ? "\n\n" : '' ) . $trozo, (bool) $reps );
		}
		$ini = min( array_column( $reps, 1 ) );
		$fin = max( array_column( $reps, 2 ) );
		return array( 'reps' => $reps, 'region' => array( 'c', $ini, $fin, 1 === count( $reps ) && $ini === $fin ? 'nuevo' : 'etiqueta' ) );
	}
}
