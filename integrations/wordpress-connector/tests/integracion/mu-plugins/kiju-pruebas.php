<?php
/**
 * SOLO para el WordPress de pruebas local. Registra módulos de Divi 4 simulados (Divi es de pago: esto pinta su contenido,
 * no es Divi) y un shortcode propio, y sirve en local el manifiesto de actualización. Nunca va en el paquete del plugin.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

add_action(
	'init',
	function () {
		$caja = function ( $a, $c, $t ) {
			$a   = (array) $a;
			$dec = function ( $v ) {
				return str_replace( array( '%22', '%91', '%93', '%92' ), array( '"', '[', ']', '\\' ), $v );
			};
			$x   = '<div class="' . esc_attr( trim( $t . ' ' . ( isset( $a['module_class'] ) ? $a['module_class'] : '' ) ) ) . '">';
			if ( ! empty( $a['src'] ) ) {
				$x .= '<img src="' . esc_url( $dec( $a['src'] ) ) . '" alt="' . esc_attr( html_entity_decode( $dec( isset( $a['alt'] ) ? $a['alt'] : '' ), ENT_QUOTES ) ) . '" />';
			}
			if ( ! empty( $a['title'] ) ) {
				$x .= '<h4>' . esc_html( $dec( $a['title'] ) ) . '</h4>';
			}
			if ( ! empty( $a['button_url'] ) ) {
				$x .= '<a class="et_pb_button" href="' . esc_url( html_entity_decode( $dec( $a['button_url'] ) ) ) . '">' . esc_html( isset( $a['button_text'] ) ? $a['button_text'] : '' ) . '</a>';
			}
			return $x . do_shortcode( shortcode_unautop( $c ) ) . '</div>';
		};
		foreach ( array( 'section', 'row', 'column', 'text', 'blurb', 'image', 'button', 'toggle', 'accordion', 'accordion_item', 'code', 'fullwidth_header', 'testimonial' ) as $m ) {
			add_shortcode( "et_pb_{$m}", $caja );
		}
		add_shortcode(
			'telefono',
			function () {
				return '<span class="tel">900 000 000</span>';
			}
		);
		add_shortcode(
			'aviso',
			function ( $a, $c ) {
				return '<div class="aviso">' . do_shortcode( $c ) . '</div>';
			}
		);
	}
);

// Plantillas de Divi y una zona de widgets, solo mientras corre prueba_21a.py.
if ( get_option( 'kiju_prueba_21a' ) ) {
	add_action(
		'init',
		function () {
			register_post_type( 'et_header_layout', array( 'public' => false, 'label' => 'Cabeceras de Divi' ) );
			register_sidebar( array( 'id' => 'kiju-pie', 'name' => 'Pie de prueba' ) );
		},
		5
	);
	add_action( 'wp_footer', function () {
		dynamic_sidebar( 'kiju-pie' );
		wp_nav_menu( array( 'menu' => 'kiju-principal', 'fallback_cb' => false ) );
	} );
}

// Actualización: manifiesto y zip servidos desde wp-content/uploads/kiju-act/ (los deja la prueba) y clave pública de prueba.
$kiju_act = WP_CONTENT_DIR . '/uploads/kiju-act';
if ( is_file( "{$kiju_act}/publica.txt" ) ) {
	define( 'KIJU_CONNECTOR_CLAVES', trim( file_get_contents( "{$kiju_act}/publica.txt" ) ) );
}
add_filter(
	'pre_http_request',
	function ( $r, $args, $url ) use ( $kiju_act ) {
		if ( 0 !== strpos( $url, 'https://brain.kijutech.com/api/conector/wordpress' ) || ! is_dir( $kiju_act ) ) {
			return $r;
		}
		$f    = $kiju_act . ( false !== strpos( $url, 'v=1' ) ? '/version.json' : '/kijutech-connector.zip' );
		$body = is_file( $f ) ? file_get_contents( $f ) : '';
		if ( ! empty( $args['filename'] ) ) {
			file_put_contents( $args['filename'], $body );
			$body = '';
		}
		return array( 'headers' => array(), 'body' => $body, 'response' => array( 'code' => is_file( $f ) ? 200 : 404, 'message' => '' ), 'cookies' => array(), 'filename' => isset( $args['filename'] ) ? $args['filename'] : null );
	},
	10,
	3
);

/**
 * Lectura en crudo y edición «de una persona» para las pruebas, sin pasar por el conector. Solo en esta web local, y con una
 * cabecera propia para que ninguna otra página del navegador pueda llamarla.
 */
add_action(
	'init',
	function () {
		if ( ! isset( $_SERVER['HTTP_X_KIJU_PRUEBAS'], $_GET['kiju_prueba'] ) || 'http://127.0.0.1:8099' !== get_option( 'home' ) ) {
			return;
		}
		global $wpdb;
		$id = isset( $_GET['id'] ) ? intval( $_GET['id'] ) : 0;
		$c  = json_decode( file_get_contents( 'php://input' ), true );
		$r  = true;
		if ( 'crudo' === $_GET['kiju_prueba'] ) {
			$r = array( 'fila' => $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$wpdb->posts} WHERE ID=%d", $id ), ARRAY_A ), 'metas' => new stdClass() );
			foreach ( $wpdb->get_results( $wpdb->prepare( "SELECT meta_key k, meta_value v FROM {$wpdb->postmeta} WHERE post_id=%d ORDER BY meta_key, meta_id", $id ) ) as $m ) {
				$r['metas']->{$m->k} = $m->v;
			}
		} elseif ( 'foto' === $_GET['kiju_prueba'] ) {
			// Todo lo que una operación de estructura podría tocar, en crudo.
			$r = array(
				'posts'  => $wpdb->get_results( "SELECT * FROM {$wpdb->posts} WHERE post_type IN ('nav_menu_item','wp_navigation','wp_template_part','elementor_library','et_header_layout','page','post') ORDER BY ID", ARRAY_A ),
				'metas'  => $wpdb->get_results( "SELECT m.post_id, m.meta_key, m.meta_value FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE p.post_type IN ('nav_menu_item','wp_navigation','wp_template_part') OR ( p.post_type = 'elementor_library' AND m.meta_key = '_elementor_data' ) ORDER BY m.post_id, m.meta_key", ARRAY_A ),
				'termin' => $wpdb->get_results( "SELECT r.*, t.taxonomy, t.count FROM {$wpdb->term_relationships} r JOIN {$wpdb->term_taxonomy} t USING (term_taxonomy_id) WHERE t.taxonomy IN ('nav_menu','wp_theme','wp_template_part_area') ORDER BY 1, 2", ARRAY_A ),
				'tmeta'  => $wpdb->get_results( "SELECT term_id, meta_key, meta_value FROM {$wpdb->termmeta} ORDER BY 1, 2", ARRAY_A ),
				'opc'    => $wpdb->get_results( "SELECT option_name, option_value FROM {$wpdb->options} WHERE option_name LIKE 'widget%' OR option_name = 'sidebars_widgets' OR option_name IN ('kiju_connector_css','kiju_connector_migas','kiju_connector_boton','nav_menu_options') ORDER BY 1", ARRAY_A ),
			);
		} elseif ( 'editar' === $_GET['kiju_prueba'] ) {
			// Una persona cambia un texto: directo en la base de datos, como lo dejaría el editor.
			if ( ! empty( $c['elementor'] ) ) {
				$v = get_post_meta( $id, '_elementor_data', true );
				$n = str_replace( trim( wp_json_encode( $c['de'] ), '"' ), trim( wp_json_encode( $c['a'] ), '"' ), $v );
				$r = $n !== $v;
				update_post_meta( $id, '_elementor_data', wp_slash( $n ) );
			} else {
				$v = get_post( $id )->post_content;
				$n = str_replace( $c['de'], $c['a'], $v );
				$r = $n !== $v;
				$wpdb->update( $wpdb->posts, array( 'post_content' => $n ), array( 'ID' => $id ) );
			}
			clean_post_cache( $id );
		} elseif ( 'opcion' === $_GET['kiju_prueba'] ) {
			foreach ( $c as $k => $v ) {
				null === $v ? delete_option( $k ) : update_option( $k, $v );
			}
		} elseif ( 'meta' === $_GET['kiju_prueba'] ) {
			foreach ( $c as $k => $v ) {
				null === $v ? delete_post_meta( $id, $k ) : update_post_meta( $id, $k, wp_slash( $v ) );
			}
		} elseif ( 'cortar' === $_GET['kiju_prueba'] ) {
			// Deja la petición como si el servidor se hubiera caído después de escribir y antes de apuntarlo.
			$wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->prefix}kiju_peticiones SET estado='en_curso', respuesta=NULL, creada='2026-01-01 00:00:00' WHERE clave=%s", $c['clave'] ) );
			$wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->prefix}kiju_cambios SET estado='preparado' WHERE clave=%s", $c['clave'] ) );
			foreach ( $wpdb->get_results( $wpdb->prepare( "SELECT id, datos FROM {$wpdb->prefix}kiju_cambios WHERE clave=%s AND tipo='redireccion'", $c['clave'] ) ) as $f ) {
				$d                      = json_decode( $f->datos, true );
				$d['redireccion']['id'] = 0;
				$wpdb->update( $wpdb->prefix . 'kiju_cambios', array( 'datos' => wp_json_encode( $d ), 'objeto_id' => 0 ), array( 'id' => $f->id ) );
			}
		}
		wp_send_json( $r );
	},
	99
);

// LiteSpeed de mentira: apunta las direcciones que le mandan vaciar.
if ( get_option( 'kiju_prueba_litespeed' ) && ! defined( 'LSCWP_V' ) ) {
	define( 'LSCWP_V', 'prueba' );
	add_action(
		'litespeed_purge_url',
		function ( $u ) {
			update_option( 'kiju_prueba_vaciadas', array_merge( (array) get_option( 'kiju_prueba_vaciadas', array() ), array( $u ) ) );
		}
	);
}

// «Otro plugin» que falla justo DESPUÉS de que se haya guardado: la prueba pone el nombre del gancho en esta opción.
$kiju_falla = get_option( 'kiju_prueba_falla' );
if ( $kiju_falla ) {
	add_action(
		$kiju_falla,
		function () {
			if ( ! isset( $_GET['kiju_prueba'] ) ) {
				throw new Exception( 'Fallo de otro plugin (prueba)' );
			}
		}
	);
}

// Un tema clásico de mentira que pinta los comentarios con un H1, como Divi.
add_filter( 'comments_template', function ( $r ) { return get_option( 'kiju_prueba_comentarios' ) ? __DIR__ . '/plantillas/comentarios.php' : $r; } );
add_filter( 'the_content', function ( $t ) {
	if ( ! get_option( 'kiju_prueba_comentarios' ) || ! is_single() || ! in_the_loop() ) {
		return $t;
	}
	ob_start();
	comments_template();
	return $t . ob_get_clean();
}, 999 );
