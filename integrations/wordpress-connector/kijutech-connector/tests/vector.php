<?php
/**
 * Comprobación sin WordPress de la firma y del hash del conector frente a la referencia TypeScript
 * (tests/web-hmac.test.ts usa el mismo vector). Ejecutar: php tests/vector.php  → «OK» o el fallo.
 */

define( 'ABSPATH', __DIR__ . '/' );
require __DIR__ . '/../includes/class-auth.php';

$expected = 'a4d084a1a499e33f858d610d8238b9933a1686c119a1ce2b8adc0fc914cbdee9';
$got      = Kiju_Connector_Auth::sign( str_repeat( 'f', 64 ), 'GET', '/kijutech/v1/pagina/12/esquema', '', 1800000000, 'nonce_de_prueba_123' );
if ( $got !== $expected ) {
	fwrite( STDERR, "Firma distinta: {$got}\n" );
	exit( 1 );
}
// Hash de nodo (16 primeros caracteres de sha256), el mismo que textHash() de lib/web/page-schema.ts.
if ( substr( hash( 'sha256', 'Fisioterapia en Sabadell' ), 0, 16 ) !== '13e9c436ff796923' ) {
	fwrite( STDERR, "Hash distinto\n" );
	exit( 1 );
}
echo "OK\n";
