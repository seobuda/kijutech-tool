<?php
/** Contenido de las pruebas de la parte B. Borra lo anterior y lo rehace; escribe un JSON con los identificadores. */

if ( 'http://127.0.0.1:8098' !== get_option( 'home' ) ) {
	exit( 1 );
}
require_once ABSPATH . 'wp-admin/includes/image.php';
kses_remove_filters();
global $wpdb;
foreach ( get_posts( array( 'post_type' => array( 'post', 'page', 'attachment', 'product', 'shop_order', 'wpcf7_contact_form', 'mphb_booking', 'wpcf7s', 'elementor_cf_db', 'tribe_rsvp_attendees' ), 'post_status' => array( 'any', 'trash' ), 'numberposts' => -1 ) ) as $p ) {
	wp_delete_post( $p->ID, true );
}
foreach ( array( 'peticiones', 'cambios', 'redirecciones', 'connector_log' ) as $t ) {
	$wpdb->query( "TRUNCATE TABLE {$wpdb->prefix}kiju_{$t}" );
}
foreach ( array( 'kiju_connector_read_only', 'kiju_connector_apagados', 'kiju_connector_medicion', 'kiju_b_falla', 'kiju_b_muere', 'kiju_b_agota', 'kiju_b_cierra', 'kiju_b_idiomas', 'kiju_b_sin_archivos', 'kiju_b_correo', 'kiju_b_correo_a', 'kiju_connector_correo', '_transient_kiju_correo_prueba', '_transient_timeout_kiju_correo_prueba', 'auto_updater.lock' ) as $o ) {
	delete_option( $o );
}
$wpdb->query( "DELETE FROM {$wpdb->options} WHERE option_name LIKE 'kiju\_l\_%'" ); // Candados de una tanda cortada.
update_option( 'kiju_connector_encendidos', Kiju2_Alta::NACEN_APAGADOS );
Kiju2_Alta::conectar( (string) getenv( 'KIJU_CODIGO' ) );

$ids  = array();
$foto = function ( $nombre, $w, $h, $tipo ) {
	mt_srand( 7 );
	$im = imagecreatetruecolor( $w, $h );
	for ( $i = 0; $i < 4000; $i++ ) {
		imagefilledellipse( $im, mt_rand( 0, $w ), mt_rand( 0, $h ), mt_rand( 5, 160 ), mt_rand( 5, 160 ), mt_rand( 0, 0xffffff ) );
	}
	ob_start();
	'png' === $tipo ? imagepng( $im, null, 0 ) : ( 'webp' === $tipo ? imagewebp( $im, null, 100 ) : imagejpeg( $im, null, 100 ) );
	$u  = wp_upload_bits( $nombre, null, ob_get_clean() );
	$id = wp_insert_attachment( array( 'post_title' => $nombre, 'post_mime_type' => 'image/' . ( 'jpg' === $tipo ? 'jpeg' : $tipo ), 'post_status' => 'inherit', 'guid' => $u['url'] ), $u['file'] );
	wp_update_attachment_metadata( $id, wp_generate_attachment_metadata( $id, $u['file'] ) );
	return $id;
};
$ids['grande'] = $foto( 'cocina-grande.jpg', 3000, 2000, 'jpg' );
$ids['png']    = $foto( 'plano.png', 1200, 800, 'png' );
$ids['webp']   = $foto( 'salon.webp', 1400, 900, 'webp' );
$urls          = array( 'grande' => wp_get_attachment_url( $ids['grande'] ), 'png' => wp_get_attachment_url( $ids['png'] ), 'media' => wp_get_attachment_image_url( $ids['grande'], 'large' ) );

$nuevo = function ( $tipo, $titulo, $contenido, $mas = array() ) {
	return wp_insert_post( wp_slash( array_merge( array( 'post_type' => $tipo, 'post_status' => 'publish', 'post_title' => $titulo, 'post_content' => $contenido, 'post_author' => 1 ), $mas ) ) );
};
$g = $ids['grande'];
$ids['pagina'] = $nuevo( 'page', 'Página con imágenes', "<!-- wp:paragraph -->\n<p>Llama al <a href=\"tel:+34900000000\">900</a>.</p>\n<!-- /wp:paragraph -->\n\n<!-- wp:image {\"id\":{$g},\"sizeSlug\":\"large\"} -->\n<figure class=\"wp-block-image size-large\"><img src=\"{$urls['media']}\" alt=\"\" class=\"wp-image-{$g}\"/></figure>\n<!-- /wp:image -->\n\n<!-- wp:image {\"id\":{$ids['png']}} -->\n<figure class=\"wp-block-image\"><img src=\"{$urls['png']}\" alt=\"Plano\" class=\"wp-image-{$ids['png']}\"/></figure>\n<!-- /wp:image -->\n\n<!-- wp:image {\"id\":{$g},\"sizeSlug\":\"large\"} -->\n<figure class=\"wp-block-image size-large\"><img src=\"{$urls['media']}\" alt=\"Otra vez\" class=\"wp-image-{$g}\"/></figure>\n<!-- /wp:image -->" );
$ids['elementor'] = $nuevo( 'page', 'Página de Elementor', '' );
$im = function ( $id, $med ) use ( $urls ) {
	return array( 'id' => substr( md5( "{$id}{$med}" ), 0, 7 ), 'elType' => 'widget', 'widgetType' => 'image', 'settings' => array( 'image' => array( 'id' => $id, 'url' => wp_get_attachment_url( $id ) ), 'image_size' => $med ), 'elements' => array() );
};
update_post_meta( $ids['elementor'], '_elementor_data', wp_slash( wp_json_encode( array( array( 'id' => 'aaaaaa1', 'elType' => 'container', 'settings' => array( 'x' => 1 ), 'isInner' => false, 'elements' => array( $im( $g, 'large' ), $im( $ids['png'], 'full' ) ) ) ) ) ) );
update_post_meta( $ids['elementor'], '_elementor_edit_mode', 'builder' );
update_post_meta( $ids['elementor'], '_elementor_version', ELEMENTOR_VERSION );
$dos = 'Hacemos pintura de interiores y reformas de cocinas en toda la zona.';
$ids['dos_bloques']   = $nuevo( 'page', 'Dos enlaces en bloques', "<!-- wp:paragraph -->\n<p>{$dos}</p>\n<!-- /wp:paragraph -->" );
$ids['dos_clasico']   = $nuevo( 'page', 'Dos enlaces en clásico', "<p>{$dos}</p>" );
$ids['dos_elementor'] = $nuevo( 'page', 'Dos enlaces en Elementor', '' );
update_post_meta( $ids['dos_elementor'], '_elementor_data', wp_slash( wp_json_encode( array( array( 'id' => 'bbbbbb1', 'elType' => 'container', 'settings' => array( 'x' => 1 ), 'isInner' => false, 'elements' => array( array( 'id' => 'bbbbbb2', 'elType' => 'widget', 'widgetType' => 'text-editor', 'settings' => array( 'editor' => "<p>{$dos}</p>" ), 'elements' => array() ) ) ) ) ) ) );
update_post_meta( $ids['dos_elementor'], '_elementor_edit_mode', 'builder' );
update_post_meta( $ids['dos_elementor'], '_elementor_version', ELEMENTOR_VERSION );
$ids['entrada'] = $nuevo( 'post', 'Una entrada', 'Texto de la entrada con pintura.' );
foreach ( array( 'obras' => 'Obras & más', 'consejos' => 'Consejos', 'noticias' => 'Noticias' ) as $s => $n ) {
	$t = get_term_by( 'slug', $s, 'category' );
	if ( $t ) {
		wp_delete_term( $t->term_id, 'category' );
	}
	$ids[ $s ] = wp_insert_term( $n, 'category', array( 'slug' => $s, 'description' => 'obras' === $s ? '<p class="intro">Texto <strong>viejo</strong> & con "comillas" \\ y barra</p>' : '' ) )['term_id'];
}
$wpdb->update( $wpdb->term_taxonomy, array( 'description' => '<p class="intro" style="color:red">Texto <strong>viejo</strong> & con "comillas" \\ y barra</p>' ), array( 'term_id' => $ids['obras'] ) );
clean_term_cache( $ids['obras'] );
wp_set_object_terms( $ids['entrada'], array( $ids['obras'], $ids['consejos'] ), 'category' );
$ids['producto'] = $nuevo( 'product', 'Taladro', "Descripción larga del taladro.\n\nSegundo párrafo.", array( 'post_excerpt' => 'Descripción <em>corta</em>.' ) );
wp_set_object_terms( $ids['producto'], 'simple', 'product_type' );
foreach ( array( '_price' => '49.90', '_regular_price' => '49.90', '_stock' => '7', '_manage_stock' => 'yes', '_stock_status' => 'instock', '_sku' => 'TAL-1' ) as $k => $v ) {
	update_post_meta( $ids['producto'], $k, $v );
}
$ids['pedido'] = $nuevo( 'shop_order', 'Pedido secreto-pedido', 'nota secreto-pedido' );
update_post_meta( $ids['pedido'], '_billing_email', 'secreto-pedido@example.test' );
foreach ( array( 'mphb_booking', 'wpcf7s', 'elementor_cf_db', 'tribe_rsvp_attendees' ) as $t ) {
	update_post_meta( $nuevo( $t, "secreto-{$t}", "secreto-{$t}" ), '_correo', "secreto-{$t}@example.test" );
}
$ids['cf7'] = $nuevo( 'wpcf7_contact_form', 'Contacto', '' );
update_post_meta( $ids['cf7'], '_form', "[text* your-name]\n[email* your-email]\n[textarea your-message]\n[submit \"Enviar\"]" );
update_post_meta( $ids['cf7'], '_mail', array( 'recipient' => 'info@reformas.example.test', 'subject' => 'x' ) );
update_post_meta( $ids['cf7'], '_hash', 'abcdef0123456789' );
$ids['contacto'] = $nuevo( 'page', 'Contacto', '[contact-form-7 id="abcdef0" title="Contacto"]' );
echo "\nKIJU_JSON" . wp_json_encode( array( 'ids' => $ids, 'urls' => $urls + array( 'pagina' => get_permalink( $ids['pagina'] ), 'elementor' => get_permalink( $ids['elementor'] ), 'entrada' => get_permalink( $ids['entrada'] ), 'obras' => get_term_link( $ids['obras'] ) ) ) ) . "\n";
