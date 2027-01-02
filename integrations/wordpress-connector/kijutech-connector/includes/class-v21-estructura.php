<?php
/**
 * Lo que se ve en toda la web: menús, plantillas de los maquetadores, partes del tema de bloques y widgets. Aquí se listan y se
 * abren; una plantilla se lee y se cambia después con las mismas operaciones que una entrada.
 *
 * Por dentro, un widget es un objeto «w_block», «w_text» o «w_html» con su número: la tabla de cambios guarda números.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Estructura {
	const PLANTILLAS = array( 'elementor_library', 'et_header_layout', 'et_body_layout', 'et_footer_layout', 'wp_template_part' );
	/** Tipo interno → array( base del widget, campo con el contenido ). */
	const WIDGETS = array( 'w_block' => array( 'block', 'content' ), 'w_text' => array( 'text', 'text' ), 'w_html' => array( 'custom_html', 'content' ) );
	const COPIA   = '_kiju_copia_del_tema';

	// --- Objetos ---------------------------------------------------------------------------------------------------------------

	/** Objetos de la ampliación 2.1. Null si la referencia es de otra clase. */
	public static function abrir( $o ) {
		$tipo = is_array( $o ) && isset( $o['tipo'] ) && is_string( $o['tipo'] ) ? $o['tipo'] : '';
		$id   = is_array( $o ) && isset( $o['id'] ) && is_scalar( $o['id'] ) ? $o['id'] : 0;
		if ( 'web' === $tipo ) {
			return array( 'tipo' => 'web', 'id' => 0, 'post' => null );
		}
		if ( 'menu' === $tipo ) {
			$t = intval( $id ) > 0 ? get_term( intval( $id ), 'nav_menu' ) : null;
			if ( $t instanceof WP_Term ) {
				return array( 'tipo' => 'menu', 'id' => $t->term_id, 'termino' => $t );
			}
			throw new Kiju2_Error( 'kiju_no_objeto', 'Ese menú no existe.' );
		}
		if ( 'plantilla' !== $tipo && ! isset( self::WIDGETS[ $tipo ] ) ) {
			return null;
		}
		$out = null;
		if ( isset( self::WIDGETS[ $tipo ] ) ) {
			$out = self::widget( $tipo, intval( $id ) );
		} elseif ( preg_match( '~^(block|text|custom_html)-(\d+)$~', (string) $id, $m ) ) {
			$out = self::widget( 'custom_html' === $m[1] ? 'w_html' : 'w_' . $m[1], intval( $m[2] ) );
		} elseif ( preg_match( '~^\d+$~', (string) $id ) ) {
			clean_post_cache( intval( $id ) );
			wp_cache_delete( intval( $id ), 'post_meta' );
			$out = self::entrada( get_post( intval( $id ) ) );
		} elseif ( preg_match( '~^[^/\s]+(?:/[^/\s]+)?//[A-Za-z0-9_%-]+$~', (string) $id ) && function_exists( 'get_block_template' ) ) {
			$out = self::parte( (string) $id );
		}
		if ( ! $out ) {
			throw new Kiju2_Error( 'kiju_no_objeto', 'Esa plantilla no existe.' );
		}
		return $out;
	}

	private static function entrada( $p ) {
		if ( ! $p || ! in_array( $p->post_type, self::PLANTILLAS, true ) || in_array( $p->post_status, array( 'trash', 'auto-draft' ), true ) ) {
			return null;
		}
		return array( 'tipo' => 'plantilla', 'id' => $p->ID, 'post' => $p );
	}

	/** Parte del tema de bloques: su copia en la base o, si nadie la ha tocado, el archivo del tema. */
	private static function parte( $clave ) {
		$t = get_block_template( $clave, 'wp_template_part' );
		if ( ! $t ) {
			return null;
		}
		if ( ! empty( $t->wp_id ) ) {
			clean_post_cache( $t->wp_id );
			return self::entrada( get_post( $t->wp_id ) );
		}
		$p = new WP_Post( (object) array( 'ID' => 0, 'post_type' => 'wp_template_part', 'post_status' => 'publish', 'post_title' => (string) $t->title, 'post_name' => $t->slug, 'post_content' => (string) $t->content, 'post_excerpt' => (string) $t->description, 'post_modified_gmt' => '' ) );
		$p->kiju_clave = $t->id;
		return array( 'tipo' => 'plantilla', 'id' => 0, 'post' => $p, 'del_tema' => $t );
	}

	private static function widget( $tipo, $n ) {
		list( $base, $campo ) = self::WIDGETS[ $tipo ];
		wp_cache_delete( "widget_{$base}", 'options' );
		$todos = get_option( "widget_{$base}" );
		if ( ! is_array( $todos ) || ! isset( $todos[ $n ][ $campo ] ) || ! is_string( $todos[ $n ][ $campo ] ) ) {
			return null;
		}
		$titulo = isset( $todos[ $n ]['title'] ) && '' !== $todos[ $n ]['title'] ? $todos[ $n ]['title'] : 'Widget ' . $base . '-' . $n;
		$p      = new WP_Post( (object) array( 'ID' => 0, 'post_type' => 'kiju_widget', 'post_status' => 'publish', 'post_title' => $titulo, 'post_name' => "{$base}-{$n}", 'post_content' => $todos[ $n ][ $campo ], 'post_excerpt' => '', 'post_modified_gmt' => '' ) );
		$p->kiju_widget = "{$base}-{$n}";
		if ( 'w_html' === $tipo ) {
			$p->kiju_modo = 'elementor'; // Se pinta tal cual: una línea en blanco no separa párrafos.
		}
		return array( 'tipo' => $tipo, 'id' => $n, 'post' => $p );
	}

	/** Referencia para Brain de un menú o una plantilla; null si es la web entera; false si $x es otra cosa. */
	public static function referencia( $x ) {
		if ( null === $x ) {
			return null;
		}
		if ( $x instanceof WP_Term ) {
			return 'nav_menu' === $x->taxonomy ? array( 'tipo' => 'menu', 'id' => $x->term_id ) : false;
		}
		if ( isset( $x->kiju_widget ) ) {
			return array( 'tipo' => 'plantilla', 'id' => $x->kiju_widget, 'subtipo' => 'widget' );
		}
		if ( ! in_array( $x->post_type, self::PLANTILLAS, true ) ) {
			return false;
		}
		$id = $x->ID;
		if ( 'wp_template_part' === $x->post_type ) {
			$id = isset( $x->kiju_clave ) ? $x->kiju_clave : self::clave( $x );
		}
		return array( 'tipo' => 'plantilla', 'id' => $id, 'subtipo' => $x->post_type );
	}

	private static function clave( $post ) {
		$t = get_the_terms( $post->ID, 'wp_theme' );
		return is_array( $t ) && $t ? $t[0]->name . '//' . $post->post_name : $post->ID;
	}

	/** Tipo y número guardados en las tablas → referencia de Brain (para el registro). */
	public static function hacia_fuera( $tipo, $id ) {
		return isset( self::WIDGETS[ $tipo ] ) ? array( 'tipo' => 'plantilla', 'id' => self::WIDGETS[ $tipo ][0] . '-' . $id ) : array( 'tipo' => $tipo, 'id' => $id );
	}

	/** ¿Tiene página propia (metadatos, datos estructurados, estilo)? */
	public static function es_pagina( $x ) {
		return false === self::referencia( $x ) && ( $x instanceof WP_Term || 'wp_navigation' !== $x->post_type );
	}

	/** Lanza si esa operación no va con ese objeto. */
	public static function admite( $obj, $op ) {
		$bloques = 'entrada' === $obj['tipo'] && 'wp_navigation' === $obj['post']->post_type;
		$menu    = 0 === strpos( $op, 'menu.' );
		if ( 'menu' === $obj['tipo'] || $bloques || $menu ) {
			if ( ! $menu || ( 'menu' !== $obj['tipo'] && ! $bloques ) ) {
				throw new Kiju2_Error( 'kiju_no_editable', $menu ? 'Eso solo se puede hacer con un menú.' : 'Un menú solo admite operaciones de menú.' );
			}
			return;
		}
		if ( 'web' === $obj['tipo'] ) {
			if ( ! in_array( $op, Kiju2_Operar::DE_LA_WEB, true ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Falta el objeto que hay que cambiar.' );
			}
		} elseif ( 'plantilla' === $obj['tipo'] || isset( self::WIDGETS[ $obj['tipo'] ] ) ) {
			if ( ! Kiju2_Alta::encendida( 'menu.anadir' ) ) {
				throw new Kiju2_Error( 'kiju_sin_capacidad', 'Los menús y las plantillas están apagados en los ajustes de esta web.' );
			}
			if ( ! preg_match( '~^(texto\.|seccion\.|enlace\.editar$|imagen\.alt$)~', $op ) ) {
				throw new Kiju2_Error( 'kiju_no_editable', 'Una plantilla solo admite cambios en sus textos, enlaces, imágenes y secciones.' );
			}
		} elseif ( in_array( $op, array( 'migas.poner', 'boton_fijo' ), true ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Ese ajuste es de toda la web: va sin «objeto».' );
		}
	}

	/** ¿Tiene sentido declarar esa capacidad en esta web? */
	public static function cabe( $op ) {
		if ( 0 === strpos( $op, 'menu.' ) ) {
			return (bool) wp_get_nav_menus( array( 'number' => 1 ) ) || (bool) self::navegaciones( 1 );
		}
		if ( 'seo.plantilla' === $op ) {
			return Kiju2_Plantillas::cabe();
		}
		return 'migas.poner' !== $op || null === Kiju2_Estilos::otras_migas();
	}

	public static function navegaciones( $n = 50 ) {
		return get_posts( array( 'post_type' => 'wp_navigation', 'post_status' => 'publish', 'numberposts' => $n, 'orderby' => 'ID', 'order' => 'ASC', 'suppress_filters' => true ) );
	}

	// --- /estructura -------------------------------------------------------------------------------------------------------------

	public static function todo() {
		$menus = array();
		foreach ( wp_get_nav_menus() as $m ) {
			$menus[] = Kiju2_Menus::ficha( $m );
		}
		foreach ( self::navegaciones() as $p ) {
			$menus[] = array( 'objeto' => Kiju2_Objeto::referencia( $p ), 'nombre' => Kiju2_Html::plano( $p->post_title ), 'ubicaciones' => array() ) + Kiju2_Menus::leer_bloques( $p );
		}
		$p    = 'page' === get_option( 'show_on_front' ) ? get_post( intval( get_option( 'page_on_front' ) ) ) : null;
		$otra = Kiju2_Estilos::otras_migas();
		return array(
			'menus'      => $menus,
			'plantillas' => self::plantillas(),
			'portada'    => array( 'tipo' => $p ? 'pagina' : 'entradas', 'objeto' => $p ? Kiju2_Objeto::referencia( $p ) : null ),
			'migas'      => array( 'pone' => $otra ),
		);
	}

	private static function plantillas() {
		$out  = array();
		$tipo = array_diff( array_filter( self::PLANTILLAS, 'post_type_exists' ), array( 'wp_template_part' ) );
		foreach ( $tipo ? get_posts( array( 'post_type' => $tipo, 'post_status' => array( 'publish', 'draft', 'private' ), 'numberposts' => 300, 'orderby' => 'ID', 'order' => 'ASC', 'suppress_filters' => true ) ) : array() as $p ) {
			$out[] = self::fila( $p, self::zona( $p ) );
		}
		if ( function_exists( 'get_block_templates' ) && current_theme_supports( 'block-templates' ) ) {
			foreach ( get_block_templates( array(), 'wp_template_part' ) as $t ) {
				$o = self::parte( $t->id );
				if ( $o ) {
					$area  = isset( $t->area ) ? $t->area : '';
					$out[] = self::fila( $o['post'], 'header' === $area ? 'cabecera' : ( 'footer' === $area ? 'pie' : ( 'sidebar' === $area ? 'lateral' : 'otra' ) ) );
				}
			}
		}
		foreach ( (array) wp_get_sidebars_widgets() as $barra => $ids ) {
			if ( 'wp_inactive_widgets' === $barra || ! is_array( $ids ) || 0 === strpos( $barra, 'orphaned_widgets' ) ) {
				continue;
			}
			global $wp_registered_sidebars;
			$nombre = $barra . ' ' . ( isset( $wp_registered_sidebars[ $barra ]['name'] ) ? $wp_registered_sidebars[ $barra ]['name'] : '' );
			$zona   = preg_match( '~footer|pie\b~i', $nombre ) ? 'pie' : ( preg_match( '~header|cabecera|top~i', $nombre ) ? 'cabecera' : 'lateral' );
			foreach ( $ids as $id ) {
				if ( preg_match( '~^(block|text|custom_html)-(\d+)$~', (string) $id, $m ) ) {
					$o = self::widget( 'custom_html' === $m[1] ? 'w_html' : 'w_' . $m[1], intval( $m[2] ) );
					if ( $o ) {
						$out[] = self::fila( $o['post'], $zona );
					}
				}
			}
		}
		return $out;
	}

	private static function fila( $p, $zona ) {
		$f = Kiju2_Objeto::ficha( $p );
		$m = Kiju2_Alta::encendida( 'menu.anadir' ) ? $f['motivo'] : 'apagado';
		return array( 'objeto' => self::referencia( $p ), 'nombre' => Kiju2_Html::plano( $p->post_title ), 'zona' => $zona, 'editor' => $f['editor'], 'editable' => null === $m, 'motivo' => $m );
	}

	private static function zona( $p ) {
		$divi = array( 'et_header_layout' => 'cabecera', 'et_body_layout' => 'cuerpo', 'et_footer_layout' => 'pie' );
		if ( isset( $divi[ $p->post_type ] ) ) {
			return $divi[ $p->post_type ];
		}
		$t = (string) get_post_meta( $p->ID, '_elementor_template_type', true );
		if ( 'header' === $t || 'footer' === $t ) {
			return 'header' === $t ? 'cabecera' : 'pie';
		}
		return preg_match( '~^(single|archive|product|search|error|loop)~', $t ) ? 'cuerpo' : 'otra';
	}

	// --- Partes del tema -----------------------------------------------------------------------------------------------------------

	/** Lo mismo que hace WordPress al editar por primera vez una parte del tema: guardar una copia igual al archivo. */
	public static function copiar_del_tema( $obj ) {
		$p  = $obj['post'];
		$t  = $obj['del_tema'];
		$id = Kiju2_Guardar::con_permisos(
			'wp_template_part',
			function () use ( $p, $t ) {
				$id = wp_insert_post( wp_slash( array( 'post_type' => 'wp_template_part', 'post_status' => 'publish', 'post_title' => $p->post_title, 'post_name' => $p->post_name, 'post_excerpt' => $p->post_excerpt, 'post_content' => $p->post_content, 'meta_input' => array( 'origin' => (string) $t->source, self::COPIA => '1' ) ) ), true );
				if ( ! is_wp_error( $id ) ) {
					wp_set_object_terms( $id, $t->theme, 'wp_theme' );
					if ( ! empty( $t->area ) ) {
						wp_set_object_terms( $id, $t->area, 'wp_template_part_area' );
					}
				}
				return $id;
			}
		);
		if ( is_wp_error( $id ) || ! $id ) {
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'WordPress no ha dejado guardar esa parte del tema.' );
		}
		$f = Kiju2_Guardar::fila( $id );
		if ( $f['post_content'] !== $p->post_content || $f['post_name'] !== $p->post_name ) {
			wp_delete_post( $id, true );
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'WordPress guardó esa parte del tema de otra forma: se ha dejado como estaba.', array(), $f['post_name'] !== $p->post_name ? 'wp_posts.post_name' : 'wp_posts.post_content' );
		}
		return intval( $id );
	}

	/** Si la copia que hizo el conector vuelve a ser igual que el archivo del tema, sobra: el tema vuelve a mandar. */
	public static function soltar_copia( $id ) {
		$p = get_post( $id );
		if ( ! $p || 'wp_template_part' !== $p->post_type || '1' !== get_post_meta( $id, self::COPIA, true ) ) {
			return;
		}
		$t = get_block_file_template( (string) self::clave( $p ), 'wp_template_part' );
		if ( $t && $t->content === $p->post_content && $t->title === $p->post_title ) {
			try {
				wp_delete_post( $id, true );
			} catch ( \Throwable $e ) {
				unset( $e ); // Una copia idéntica de más no cambia nada en la web.
			}
		}
	}

	// --- Widgets --------------------------------------------------------------------------------------------------------------------

	public static function guardar_widget( $post, $contenido ) {
		preg_match( '~^(.+)-(\d+)$~', $post->kiju_widget, $m );
		$campo = 'text' === $m[1] ? 'text' : 'content';
		$antes = get_option( "widget_{$m[1]}" );
		$fila  = array( 'kiju_widget' => $post->kiju_widget, 'campo' => $campo, 'valor' => $antes[ $m[2] ][ $campo ] );
		$nuevo = $antes;

		$nuevo[ $m[2] ][ $campo ] = $contenido;
		try {
			update_option( "widget_{$m[1]}", $nuevo );
			wp_cache_delete( "widget_{$m[1]}", 'options' );
			wp_cache_delete( 'alloptions', 'options' );
			if ( get_option( "widget_{$m[1]}" ) !== $nuevo ) {
				throw new Kiju2_Error( 'kiju_guardado_distinto', 'WordPress guardó el widget de otra forma: se ha dejado como estaba.', array(), "widget_{$m[1]}" );
			}
		} catch ( \Throwable $e ) {
			self::reponer_widget( $fila );
			throw $e;
		}
		return $fila;
	}

	/** Directo en la base: otro plugin que falla al guardar no puede impedir la vuelta atrás. */
	public static function reponer_widget( $fila ) {
		global $wpdb;
		preg_match( '~^(.+)-(\d+)$~', $fila['kiju_widget'], $m );
		$o = "widget_{$m[1]}";
		wp_cache_delete( $o, 'options' );
		wp_cache_delete( 'alloptions', 'options' );
		$v = get_option( $o );

		$v[ $m[2] ][ $fila['campo'] ] = $fila['valor'];
		$wpdb->update( $wpdb->options, array( 'option_value' => maybe_serialize( $v ) ), array( 'option_name' => $o ) );
		wp_cache_delete( $o, 'options' );
		wp_cache_delete( 'alloptions', 'options' );
	}
}
