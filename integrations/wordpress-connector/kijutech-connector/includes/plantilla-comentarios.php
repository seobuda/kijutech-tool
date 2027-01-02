<?php
/**
 * Pinta la plantilla de comentarios de la web y cambia su rótulo de H1 a H2 (Kiju2_Comentarios). Se incluye en el mismo sitio que la
 * original para que siga viendo sus variables: por eso no es una función.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

ob_start();
require Kiju2_Comentarios::$original;
echo Kiju2_Comentarios::bajar( (string) ob_get_clean() ); // phpcs:ignore WordPress.Security.EscapeOutput
