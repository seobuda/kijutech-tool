<?php
/**
 * SOLO para el WordPress de pruebas B (montar_b.sh). Un canal de actualización local para dos plugins de mentira y ganchos que
 * fallan o matan el proceso cuando la prueba lo pide. Nunca va en el paquete del plugin.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// Canal «https://canal.kiju.test»: la prueba deja en uploads/kiju-canal/ un <plugin>.json y su zip.
$kiju_canal = WP_CONTENT_DIR . '/uploads/kiju-canal';
add_filter(
	'update_plugins_canal.kiju.test',
	function ( $u, $datos, $archivo ) use ( $kiju_canal ) {
		$f = $kiju_canal . '/' . dirname( $archivo ) . '.json';
		return is_file( $f ) ? json_decode( file_get_contents( $f ), true ) : $u;
	},
	10,
	3
);
add_filter(
	'pre_http_request',
	function ( $r, $args, $url ) use ( $kiju_canal ) {
		if ( 0 !== strpos( $url, 'https://canal.kiju.test/' ) ) {
			return $r;
		}
		$f    = $kiju_canal . '/' . basename( $url );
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

// Una vez: el gancho de kiju_b_falla lanza un error; el de kiju_b_muere mata el proceso, como un servidor que se cae;
// el de kiju_b_agota lo deja sin tiempo (error fatal de PHP). kiju_b_cierra: carpetas que ese fallo deja sin permiso de escritura.
// «query~expresión» espera a esa consulta de la base de datos.
foreach ( array( 'falla', 'muere', 'agota' ) as $kiju_que ) {
	$kiju_h = get_option( "kiju_b_{$kiju_que}" );
	if ( $kiju_h ) {
		list( $kiju_h, $kiju_re ) = explode( '~', $kiju_h . '~' );
		add_filter(
			$kiju_h,
			function ( $x = null ) use ( $kiju_que, $kiju_re ) {
				if ( ( '' !== $kiju_re && ! preg_match( "~{$kiju_re}~", (string) $x ) ) || ! defined( 'REST_REQUEST' ) || ! get_option( "kiju_b_{$kiju_que}" ) ) {
					return $x;
				}
				delete_option( "kiju_b_{$kiju_que}" );
				foreach ( (array) get_option( 'kiju_b_cierra', array() ) as $d ) {
					chmod( $d, 0555 );
				}
				if ( 'agota' === $kiju_que ) {
					set_time_limit( 1 );
					while ( true ) {
						md5( 'x' );
					}
				}
				if ( 'muere' === $kiju_que ) {
					posix_kill( getmypid(), 9 );
				}
				throw new Exception( 'Fallo de otro plugin (prueba)' );
			},
			99
		);
	}
}

// Otro plugin que cambia algo por su cuenta después de guardar: «arbol», «lista», «ajustes» o «fila».
if ( get_option( 'kiju_b_tuerce' ) ) {
	add_action(
		'elementor/document/after_save',
		function ( $doc ) {
			global $wpdb;
			$id  = $doc->get_main_id();
			$que = get_option( 'kiju_b_tuerce' );
			if ( 'arbol' === $que ) {
				$a = json_decode( get_post_meta( $id, '_elementor_data', true ), true );
				$a[0]['elements'][0]['settings']['title'] = 'Secreto de otro plugin';
				update_post_meta( $id, '_elementor_data', wp_slash( wp_json_encode( $a ) ) );
			} elseif ( 'lista' === $que ) {
				$a = json_decode( get_post_meta( $id, '_elementor_data', true ), true );
				$a[0]['elements'][1]['settings']['icon_list'] = array_reverse( $a[0]['elements'][1]['settings']['icon_list'] );
				update_post_meta( $id, '_elementor_data', wp_slash( wp_json_encode( $a ) ) );
			} elseif ( 'ajustes' === $que ) {
				update_post_meta( $id, '_elementor_page_settings', array( 'secreto' => 'x' ) );
			} else {
				$wpdb->update( $wpdb->posts, array( 'menu_order' => 77 ), array( 'ID' => $id ) );
			}
		}
	);
}

if ( get_option( 'kiju_b_idiomas' ) ) {
	define( 'POLYLANG_VERSION', '0' );
}
if ( get_option( 'kiju_b_sin_archivos' ) ) {
	define( 'DISALLOW_FILE_MODS', true );
}

// Un formulario que hace lo mismo que Gravity Forms: valida en el servidor, en «wp», y avisa a los plugins solo si ha valido.
add_action(
	'wp',
	function () {
		if ( isset( $_POST['kiju_gf'] ) && 'mal' !== $_POST['kiju_gf'] ) {
			do_action( 'gform_after_submission', array( 'status' => 'spam' === $_POST['kiju_gf'] ? 'spam' : 'active' ), array() );
		}
	},
	9
);
// Tipos de otros plugins con datos de personas: ninguno se llama de forma reconocible.
add_action(
	'init',
	function () {
		foreach ( array( 'mphb_booking', 'wpcf7s', 'elementor_cf_db', 'tribe_rsvp_attendees' ) as $t ) {
			register_post_type( $t, array( 'public' => false ) );
		}
	}
);

// Correo: «bien» sale por un programa que no hace nada; «mal», por un servidor que no contesta. Se apunta a quién iba.
add_filter(
	'wp_mail',
	function ( $m ) {
		update_option( 'kiju_b_correo_a', array( $m['to'], $m['subject'], $m['message'] ), false );
		return $m;
	}
);
add_action(
	'phpmailer_init',
	function ( $m ) {
		if ( 'bien' === get_option( 'kiju_b_correo' ) ) {
			$m->Mailer   = 'sendmail';
			$m->Sendmail = '/bin/true';
		} elseif ( 'mal' === get_option( 'kiju_b_correo' ) ) {
			$m->isSMTP();
			$m->Host    = '127.0.0.1';
			$m->Port    = 1;
			$m->Timeout = 2;
		} elseif ( 'cuelga' === get_option( 'kiju_b_correo' ) ) {
			// Un servidor que no contesta nunca (TEST-NET).
			$m->isSMTP();
			$m->Host = '192.0.2.1';
			$m->Port = 25;
		}
	},
	99
);
