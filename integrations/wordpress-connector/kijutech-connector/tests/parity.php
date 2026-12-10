<?php
/**
 * Paridad con la referencia TypeScript sin WordPress: Elementor y Divi 4 (los que no dependen de parse_blocks) con los
 * MISMOS datos y resultados esperados que tests/web-esquema.test.ts. Las funciones de WordPress que usa el saneado se
 * sustituyen por versiones mínimas. Ejecutar: php tests/parity.php → «OK» o el fallo.
 */

define( 'ABSPATH', __DIR__ . '/' );
function wp_kses( $html, $allowed, $protocols ) {
	return strip_tags( $html, '<' . implode( '><', array_keys( $allowed ) ) . '>' );
}
function wp_strip_all_tags( $s ) {
	return strip_tags( $s );
}
require __DIR__ . '/../includes/class-schema.php';

function check( $label, $got, $want ) {
	if ( $got !== $want ) {
		fwrite( STDERR, "FALLO {$label}:\n" . print_r( $got, true ) . "\nesperado:\n" . print_r( $want, true ) );
		exit( 1 );
	}
}
$list = function ( $nodes ) {
	return array_map( function ( $n ) { return $n['id'] . '|' . $n['campo'] . '|' . $n['texto']; }, $nodes );
};

$elementor = json_encode(
	array(
		array(
			'id'       => 'a1b2c3d',
			'elType'   => 'section',
			'settings' => array( 'background_color' => '#fff' ),
			'elements' => array(
				array(
					'id'       => 'col1',
					'elType'   => 'column',
					'settings' => array( '_column_size' => 100 ),
					'elements' => array(
						array( 'id' => 'h1aaaaa', 'elType' => 'widget', 'widgetType' => 'heading', 'settings' => array( 'title' => 'Fisioterapia en Sabadell', 'header_size' => 'h1' ), 'elements' => array() ),
						array( 'id' => 'tx1bbbb', 'elType' => 'widget', 'widgetType' => 'text-editor', 'settings' => array( 'editor' => '<p>Tratamos lesiones <strong>deportivas</strong>.</p>' ), 'elements' => array() ),
						array( 'id' => 'bt1cccc', 'elType' => 'widget', 'widgetType' => 'button', 'settings' => array( 'text' => 'Pide cita', 'link' => array( 'url' => 'https://fisio.example.com/cita', 'is_external' => '' ) ), 'elements' => array() ),
					),
				),
			),
		),
	)
);
$b = Kiju_Connector_Schema::detect( '', $elementor, 'builder' );
check( 'detect elementor', $b, 'elementor' );
$nodes = Kiju_Connector_Schema::nodes( $b, '', $elementor );
check(
	'nodos elementor',
	array_map( function ( $n ) { return $n['id'] . '|' . $n['campo']; }, $nodes ),
	array( 'el:h1aaaaa|title', 'el:tx1bbbb|editor', 'el:bt1cccc|text', 'el:bt1cccc|link.url' )
);
check( 'hash', $nodes[0]['hash'], '13e9c436ff796923' );
$r = Kiju_Connector_Schema::apply( $b, '', $elementor, array( array( 'id' => 'el:h1aaaaa', 'campo' => 'title', 'hash_anterior' => $nodes[0]['hash'], 'valor_nuevo' => 'Fisioterapia deportiva en Sabadell' ) ) );
check( 'parche elementor', $r['elements'][0]['elements'][0]['elements'][0]['settings'], array( 'title' => 'Fisioterapia deportiva en Sabadell', 'header_size' => 'h1' ) );
$bad = Kiju_Connector_Schema::apply( $b, '', $elementor, array( array( 'id' => 'el:bt1cccc', 'campo' => 'link.url', 'hash_anterior' => $nodes[3]['hash'], 'valor_nuevo' => 'javascript:alert(1)' ) ) );
check( 'url insegura', $bad['ok'], false );
$stale = Kiju_Connector_Schema::apply( $b, '', $elementor, array( array( 'id' => 'el:h1aaaaa', 'campo' => 'title', 'hash_anterior' => '0000000000000000', 'valor_nuevo' => 'x' ) ) );
check( 'hash distinto', $stale['ok'], false );

$divi = '[et_pb_section fb_built="1"][et_pb_row][et_pb_column type="4_4"]'
	. '[et_pb_text admin_label="Intro"]<p>Bienvenido a la clínica</p>[/et_pb_text]'
	. '[et_pb_button button_text="Reservar" button_url="https://clinica.example.com/reserva" /]'
	. '[et_pb_blurb title="Masajes %22relajantes%22"]<p>Para la espalda</p>[/et_pb_blurb]'
	. '[/et_pb_column][/et_pb_row][/et_pb_section]';
check( 'detect divi4', Kiju_Connector_Schema::detect( $divi, null, null ), 'divi4' );
$dn = Kiju_Connector_Schema::nodes( 'divi4', $divi, null );
check(
	'nodos divi4',
	$list( $dn ),
	array(
		'd4:3|contenido|<p>Bienvenido a la clínica</p>',
		'd4:4|attr:button_text|Reservar',
		'd4:4|attr:button_url|https://clinica.example.com/reserva',
		'd4:5|attr:title|Masajes "relajantes"',
		'd4:5|contenido|<p>Para la espalda</p>',
	)
);
$dr = Kiju_Connector_Schema::apply(
	'divi4',
	$divi,
	null,
	array(
		array( 'id' => 'd4:3', 'campo' => 'contenido', 'hash_anterior' => $dn[0]['hash'], 'valor_nuevo' => '<p>Hola [et_pb_code]x[/et_pb_code]</p>' ),
		array( 'id' => 'd4:5', 'campo' => 'attr:title', 'hash_anterior' => $dn[3]['hash'], 'valor_nuevo' => 'Masajes "deportivos"' ),
	)
);
check( 'parche divi4 ok', $dr['ok'], true );
check( 'parche divi4 cuerpo', false !== strpos( $dr['content'], '[et_pb_text admin_label="Intro"]<p>Hola &#91;et_pb_code&#93;x&#91;/et_pb_code&#93;</p>[/et_pb_text]' ), true );
check( 'parche divi4 atributo', false !== strpos( $dr['content'], '[et_pb_blurb title="Masajes %22deportivos%22"]' ), true );
check( 'esquema tras el parche', count( Kiju_Connector_Schema::nodes( 'divi4', $dr['content'], null ) ), 5 );
echo "OK\n";
