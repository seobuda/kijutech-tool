<?php
/**
 * Firma dist/version.json con Ed25519. La clave privada NUNCA se guarda en el repositorio, ni en Brain, ni en el servidor.
 *
 *   KIJU_FIRMA=<archivo con la semilla de 32 bytes en base64> php tools/firmar.php <carpeta con el zip y version.json>
 *
 * Firma el texto  kijutech-connector|<version>|<sha256 del zip en hexadecimal>  y se niega si la clave pública que sale de la
 * semilla no es una de las que lleva el plugin (KIJU_CLAVES las cambia solo en las pruebas).
 */

function falla( $m ) {
	fwrite( STDERR, $m . "\n" );
	exit( 1 );
}

$dir     = isset( $argv[1] ) ? rtrim( $argv[1], '/' ) : __DIR__ . '/../dist';
$archivo = (string) getenv( 'KIJU_FIRMA' );
if ( '' === $archivo || ! is_file( $archivo ) ) {
	falla( 'Falta KIJU_FIRMA con la ruta del archivo de la semilla.' );
}
$semilla = base64_decode( trim( (string) file_get_contents( $archivo ) ), true );
if ( ! is_string( $semilla ) || SODIUM_CRYPTO_SIGN_SEEDBYTES !== strlen( $semilla ) ) {
	falla( 'La semilla no son 32 bytes en base64.' );
}
$m = json_decode( (string) @file_get_contents( "$dir/version.json" ), true );
if ( ! is_array( $m ) || ! is_file( "$dir/kijutech-connector.zip" ) ) {
	falla( 'Primero, tools/empaquetar.sh.' );
}
$par     = sodium_crypto_sign_seed_keypair( $semilla );
$publica = base64_encode( sodium_crypto_sign_publickey( $par ) );
$claves  = (string) getenv( 'KIJU_CLAVES' );
if ( '' === $claves && preg_match( "/define\( 'KIJU_CONNECTOR_CLAVES', '([^']*)' \)/", (string) file_get_contents( __DIR__ . '/../kijutech-connector/kijutech-connector.php' ), $x ) ) {
	$claves = $x[1];
}
if ( ! in_array( $publica, explode( ',', $claves ), true ) ) {
	falla( 'Esa semilla no corresponde a ninguna clave pública del plugin: las webs rechazarían la actualización.' );
}
$m['sha256'] = hash_file( 'sha256', "$dir/kijutech-connector.zip" );
$texto       = "kijutech-connector|{$m['version']}|{$m['sha256']}";
$m['firma']  = base64_encode( sodium_crypto_sign_detached( $texto, sodium_crypto_sign_secretkey( $par ) ) );
file_put_contents( "$dir/version.json", json_encode( $m, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES ) . "\n" );
sodium_memzero( $semilla );
sodium_memzero( $par );
echo "Firmado: {$texto}\n";
