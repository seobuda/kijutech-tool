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

// Una vez: el gancho de kiju_b_falla lanza un error; el de kiju_b_muere mata el proceso, como un servidor que se cae.
// «query~expresión» espera a esa consulta de la base de datos.
foreach ( array( 'falla', 'muere' ) as $kiju_que ) {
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
				if ( 'muere' === $kiju_que ) {
					posix_kill( getmypid(), 9 );
				}
				throw new Exception( 'Fallo de otro plugin (prueba)' );
			},
			99
		);
	}
}

if ( get_option( 'kiju_b_idiomas' ) ) {
	define( 'POLYLANG_VERSION', '0' );
}
if ( get_option( 'kiju_b_sin_archivos' ) ) {
	define( 'DISALLOW_FILE_MODS', true );
}
