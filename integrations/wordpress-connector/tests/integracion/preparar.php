<?php
/**
 * Contenido difícil para las pruebas (wp eval-file). Borra lo anterior y lo rehace; deja la web conectada con el código que
 * recibe por la variable KIJU_CODIGO y escribe en la salida un JSON con los identificadores. Solo para el WordPress local.
 */

if ( ! defined( 'WP_CLI' ) || 'http://127.0.0.1:8099' !== get_option( 'home' ) ) {
	exit( 1 );
}
kses_remove_filters();
global $wpdb;
foreach ( get_posts( array( 'post_type' => array( 'post', 'page', 'attachment', 'product' ), 'post_status' => 'any', 'numberposts' => -1 ) ) as $p ) {
	wp_delete_post( $p->ID, true );
}
foreach ( array( 'peticiones', 'cambios', 'redirecciones', 'connector_log' ) as $t ) {
	$wpdb->query( "TRUNCATE TABLE {$wpdb->prefix}kiju_{$t}" );
}
foreach ( array( 'redirection_items', 'rank_math_redirections', 'rank_math_redirections_cache' ) as $t ) {
	if ( $wpdb->get_var( "SHOW TABLES LIKE '{$wpdb->prefix}{$t}'" ) ) {
		$wpdb->query( "TRUNCATE TABLE {$wpdb->prefix}{$t}" );
	}
}
delete_transient( 'kiju_hay_divi' );
update_option( 'kiju_connector_read_only', false );
delete_option( 'kiju_connector_apagados' );
update_option( 'kiju_connector_encendidos', Kiju2_Alta::NACEN_APAGADOS );
Kiju2_Alta::conectar( (string) getenv( 'KIJU_CODIGO' ) );

$admin = 1;
$ids   = array();
$png   = base64_decode( 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' );
foreach ( array( 'cocina', 'bano' ) as $n ) {
	$u   = wp_upload_bits( "{$n}.png", null, $png );
	$id  = wp_insert_attachment( array( 'post_title' => $n, 'post_mime_type' => 'image/png', 'post_status' => 'inherit', 'guid' => $u['url'] ), $u['file'] );
	update_post_meta( $id, '_wp_attachment_metadata', array( 'width' => 1, 'height' => 1, 'file' => _wp_relative_upload_path( $u['file'] ), 'sizes' => array() ) );
	$ids[ $n ]          = $id;
	$ids[ "url_{$n}" ] = $u['url'];
}

$nuevo = function ( $tipo, $titulo, $contenido, $mas = array() ) use ( $admin ) {
	return wp_insert_post( wp_slash( array_merge( array( 'post_type' => $tipo, 'post_status' => 'publish', 'post_title' => $titulo, 'post_content' => $contenido, 'post_author' => $admin, 'post_date' => '2025-03-04 10:20:30', 'post_date_gmt' => '2025-03-04 09:20:30' ), $mas ) ) );
};

$ids['destino'] = $nuevo( 'page', 'Reformas de cocinas', 'Página de destino.', array( 'post_name' => 'reformas-de-cocinas' ) );

// Trozos que no se pueden perder ni cambiar en ninguna página.
$dificil = '<iframe src="https://www.google.com/maps/embed?pb=!1m18!2sKiju" width="600" height="450" style="border:0;" allowfullscreen="" loading="lazy"></iframe>' . "\n\n"
	. '<form action="/enviar" method="post"><label for="n">Reformas de cocinas</label><input type="text" id="n" name="n" required><textarea name="m"><p>no</p></textarea><button type="submit">Enviar</button></form>' . "\n\n"
	. '<style>.caja > p { color: #c00; } .x::before{content:"\\201C"}</style>' . "\n\n"
	. '<script>if (a<b && c=="</p>") { console.log("reformas de cocinas"); }</script>';
$tabla   = '<table class="precios" data-x=\'{"a":1}\'><thead><tr><th scope="col">Servicio</th><th>Precio</th></tr></thead><tbody><tr><td>Reforma de baño</td><td>Desde 3.000&nbsp;€</td></tr></tbody></table>';

$clasico = "Somos una empresa de reformas de cocinas en Sabadell &amp; Terrassa: calidad &quot;de verdad&quot; y ñandú 🚀 C:\\Kiju\\nuevo \\\"barra\\\".\n\n"
	. "<h2 class=\"titulo\" id=\"servicios\">Nuestros servicios</h2>\n"
	. "Hacemos reformas de cocinas, y las reformas de cocinas quedan bien. Llama al [telefono] ahora.\n\n"
	. "Ya enlazamos <a class=\"btn\" href=\"https://ejemplo.com/a?b=1&amp;c=2\" target=\"_blank\" rel=\"noopener nofollow\" data-gtm=\"x\">reformas de cocinas</a> y también reformas de cocinas sin enlace.\n\n"
	. "Ancla partida: reformas <strong>de cocinas</strong> con estilo.\n\n"
	. "Párrafo repetido con pintura.\n\nPárrafo repetido con pintura.\n\n"
	. "<p style=\"text-align:center\" class=\"dest\">Texto en su párrafo con <em>énfasis</em> y pintura.</p>\n\n"
	. "<ul>\n<li>Fontanería general</li>\n<li>Electricidad <span class=\"n\">nueva</span></li>\n</ul>\n\n"
	. "<img class=\"alignnone size-full wp-image-{$ids['cocina']}\" src=\"{$ids['url_cocina']}\" alt=\"\" width=\"300\" height=\"200\" />\n\n"
	. "<img src='{$ids['url_bano']}' width=10>\n\n[aviso]Texto dentro de un aviso con pintura.\n\nOtro párrafo del aviso.[/aviso]\n\n"
	. $tabla . "\n\n" . $dificil . "\n\nÚltimo párrafo con pintura y [corchetes sueltos] a < b.";
$ids['clasico'] = $nuevo( 'post', 'Reformas clásicas & más', $clasico, array( 'post_excerpt' => 'Extracto "original"' ) );

$gb = "<!-- wp:paragraph {\"align\":\"center\",\"className\":\"intro\"} -->\n<p class=\"has-text-align-center intro\">Somos expertos en reformas de cocinas en Sabadell &amp; Terrassa 🚀 con \\barras\\.</p>\n<!-- /wp:paragraph -->\n\n"
	. "<!-- wp:heading -->\n<h2 class=\"wp-block-heading\" id=\"h-serv\">Nuestros servicios</h2>\n<!-- /wp:heading -->\n\n"
	. "<!-- wp:heading {\"level\":3,\"style\":{\"color\":{\"text\":\"#cc0000\"}}} -->\n<h3 class=\"wp-block-heading has-text-color\" style=\"color:#cc0000\">Precios de baños</h3>\n<!-- /wp:heading -->\n\n"
	. "<!-- wp:paragraph -->\n<p>Las reformas de cocinas y las <a href=\"https://ejemplo.com/x\" target=\"_blank\" rel=\"noreferrer noopener\">reformas de cocinas</a> son lo nuestro: reformas <strong>de cocinas</strong> y pintura.</p>\n<!-- /wp:paragraph -->\n\n"
	. "<!-- wp:paragraph -->\n<p>Párrafo repetido con pintura.</p>\n<!-- /wp:paragraph -->\n\n<!-- wp:paragraph -->\n<p>Párrafo repetido con pintura.</p>\n<!-- /wp:paragraph -->\n\n"
	. "<!-- wp:list -->\n<ul class=\"wp-block-list\"><!-- wp:list-item -->\n<li>Fontanería general</li>\n<!-- /wp:list-item -->\n\n<!-- wp:list-item -->\n<li>Electricidad nueva</li>\n<!-- /wp:list-item --></ul>\n<!-- /wp:list -->\n\n"
	. "<!-- wp:columns -->\n<div class=\"wp-block-columns\"><!-- wp:column -->\n<div class=\"wp-block-column\"><!-- wp:paragraph -->\n<p>Texto en columna con pintura.</p>\n<!-- /wp:paragraph --></div>\n<!-- /wp:column --></div>\n<!-- /wp:columns -->\n\n"
	. "<!-- wp:image {\"id\":{$ids['cocina']},\"sizeSlug\":\"full\",\"linkDestination\":\"none\"} -->\n<figure class=\"wp-block-image size-full\"><img src=\"{$ids['url_cocina']}\" alt=\"\" class=\"wp-image-{$ids['cocina']}\"/><figcaption class=\"wp-element-caption\">Pie de foto</figcaption></figure>\n<!-- /wp:image -->\n\n"
	. "<!-- wp:buttons -->\n<div class=\"wp-block-buttons\"><!-- wp:button -->\n<div class=\"wp-block-button\"><a class=\"wp-block-button__link wp-element-button\" href=\"https://ejemplo.com/pedir\">Pedir presupuesto</a></div>\n<!-- /wp:button --></div>\n<!-- /wp:buttons -->\n\n"
	. "<!-- wp:quote -->\n<blockquote class=\"wp-block-quote\"><!-- wp:paragraph -->\n<p>Muy contentos con la obra.</p>\n<!-- /wp:paragraph --></blockquote>\n<!-- /wp:quote -->\n\n"
	. "<!-- wp:table -->\n<figure class=\"wp-block-table\"><table><tbody><tr><td>Baño</td><td>3.000 €</td></tr></tbody></table></figure>\n<!-- /wp:table -->\n\n"
	. "<!-- wp:html -->\n{$dificil}\n<!-- /wp:html -->\n\n"
	. "<!-- wp:kiju/ficha {\"titulo\":\"Texto reflejado\"} -->\n<div class=\"ficha\"><p>Texto reflejado</p></div>\n<!-- /wp:kiju/ficha -->\n\n"
	. "<!-- wp:shortcode -->\n[telefono]\n<!-- /wp:shortcode -->\n\n<!-- wp:paragraph -->\n<p>Último párrafo con pintura.</p>\n<!-- /wp:paragraph -->";
$ids['gutenberg'] = $nuevo( 'page', 'Reformas en bloques', $gb );

$divi = '[et_pb_section fb_built="1" _builder_version="4.27.4" background_color="rgba(0,0,0,0.1)"][et_pb_row _builder_version="4.27.4"][et_pb_column type="4_4" _builder_version="4.27.4"]'
	. '[et_pb_text admin_label="Intro reformas de cocinas" _builder_version="4.27.4" custom_css_main_element="color: red;||padding: 0"]<p>Somos expertos en reformas de cocinas en Sabadell &amp; Terrassa 🚀 con \\barras\\.</p>' . "\n" . '<h2>Nuestros servicios</h2>' . "\n" . '<p>Las reformas de cocinas y las <a href="https://ejemplo.com/x" class="b" target="_blank" rel="noopener">reformas de cocinas</a>, llama al [telefono] o reformas <strong>de cocinas</strong>.</p>[/et_pb_text]'
	. '[et_pb_text _builder_version="4.27.4"]Texto suelto con pintura.' . "\n\n" . 'Párrafo repetido con pintura.' . "\n\n" . 'Párrafo repetido con pintura.' . "\n\n" . '<ul><li>Fontanería general</li><li>Electricidad nueva</li></ul>[/et_pb_text]'
	. '[et_pb_image src="' . $ids['url_cocina'] . '" _builder_version="4.27.4"][/et_pb_image]'
	. '[et_pb_blurb title="Título del módulo reformas de cocinas" image="' . $ids['url_bano'] . '" alt="Viejo" url="https://ejemplo.com/blurb" _builder_version="4.27.4"]<p>Contenido del módulo con pintura.</p>[/et_pb_blurb]'
	. '[et_pb_button button_url="https://ejemplo.com/pedir?a=1&amp;b=2" button_text="Pedir presupuesto" _builder_version="4.27.4"][/et_pb_button]'
	. '[et_pb_code _builder_version="4.27.4"]<style>.a{color:red}</style><!-- [et_pb_line_break_holder] --><p>Código con pintura y reformas de cocinas</p>[/et_pb_code]'
	. '[et_pb_text global_module="77" _builder_version="4.27.4"]<p>Módulo global con pintura.</p>[/et_pb_text]'
	. '[et_pb_text _builder_version="4.27.4"]' . $dificil . '<p>Último párrafo con pintura.</p>[/et_pb_text]'
	. '[/et_pb_column][/et_pb_row][/et_pb_section]';
$ids['divi4'] = $nuevo( 'page', 'Reformas en Divi', $divi );
update_post_meta( $ids['divi4'], '_et_pb_use_builder', 'on' );
// La misma, guardada desde el editor de bloques (visto en una web real el 31 dic).
$ids['divi4_bloques'] = $nuevo( 'page', 'Reformas en Divi con bloques', "<!-- wp:divi/placeholder -->\n" . preg_replace( '~<p>Último párrafo con pintura\.</p>~u', "<!-- divi:paragraph -->\n$0\n<!-- /divi:paragraph -->", $divi ) . "\n<!-- /wp:divi/placeholder -->" );
update_post_meta( $ids['divi4_bloques'], '_et_pb_use_builder', 'on' );

$w  = function ( $id, $tipo, $s ) {
	return array( 'id' => $id, 'elType' => 'widget', 'settings' => $s, 'elements' => array(), 'widgetType' => $tipo );
};
$el = array(
	array(
		'id'       => 'c000001',
		'elType'   => 'container',
		'settings' => array( 'flex_direction' => 'column', 'padding' => array( 'unit' => 'px', 'top' => '10', 'right' => '10', 'bottom' => '10', 'left' => '10', 'isLinked' => true ) ),
		'elements' => array(
			$w( 'h000001', 'heading', array( 'title' => 'Reformas de cocinas en Sabadell & Terrassa', 'header_size' => 'h1' ) ),
			$w( 'h000002', 'heading', array( 'title' => 'Nuestros servicios', 'title_color' => '#CC0000' ) ),
			$w( 't000001', 'text-editor', array( 'editor' => '<p class="intro">Somos expertos en reformas de cocinas 🚀 con \\barras\\ y "comillas".</p><p>Las reformas de cocinas y las <a href="https://ejemplo.com/x" class="b" target="_blank" rel="noopener">reformas de cocinas</a>, o reformas <strong>de cocinas</strong> y pintura.</p><p>Párrafo repetido con pintura.</p><p>Párrafo repetido con pintura.</p><ul><li>Fontanería general</li><li>Electricidad nueva</li></ul>' ) ),
			$w( 'b000001', 'button', array( 'text' => 'Pedir presupuesto', 'link' => array( 'url' => 'https://ejemplo.com/pedir', 'is_external' => 'on', 'nofollow' => '', 'custom_attributes' => '' ) ) ),
			$w( 'i000001', 'image', array( 'image' => array( 'url' => $ids['url_cocina'], 'id' => $ids['cocina'], 'size' => '', 'alt' => '', 'source' => 'library' ) ) ),
			$w( 'i000002', 'image', array( 'image' => array( 'url' => 'https://ejemplo.com/fuera.png', 'id' => '', 'size' => '' ) ) ),
			$w( 'a000001', 'accordion', array( 'tabs' => array( array( '_id' => 'aa11111', 'tab_title' => '¿Cuánto cuesta?', 'tab_content' => '<p>Depende de los metros y de la pintura.</p>' ), array( '_id' => 'aa22222', 'tab_title' => '¿Dais garantía?', 'tab_content' => '<p>Sí, dos años en reformas de cocinas.</p>' ) ) ) ),
			$w( 'x000001', 'icon-box', array( 'title_text' => 'Obra limpia', 'description_text' => 'Dejamos la pintura y todo recogido.' ) ),
			$w( 'm000001', 'html', array( 'html' => $dificil ) ),
			array(
				'id'       => 'c000002',
				'elType'   => 'container',
				'settings' => array( 'content_width' => 'full' ),
				'isInner'  => true,
				'elements' => array( $w( 't000002', 'text-editor', array( 'editor' => '<p>Último párrafo con pintura.</p>' ) ) ),
			),
		),
	),
);
$ids['elementor'] = $nuevo( 'page', 'Reformas en Elementor', '' );
update_post_meta( $ids['elementor'], '_elementor_edit_mode', 'builder' );
update_post_meta( $ids['elementor'], '_elementor_template_type', 'wp-page' );
wp_set_current_user( $admin );
\Elementor\Plugin::$instance->documents->get( $ids['elementor'], false )->save( array( 'elements' => $el, 'settings' => array( 'hide_title' => 'yes' ) ) );

// Elementor con un widget de un plugin que ya no está: guardar lo perdería.
$ids['elementor_roto'] = $nuevo( 'page', 'Elementor con widget perdido', '' );
$roto                  = array( array( 'id' => 'c100001', 'elType' => 'container', 'settings' => array(), 'isInner' => false, 'elements' => array( $w( 't100001', 'text-editor', array( 'editor' => '<p>Texto con pintura.</p>' ) ), $w( 'z100001', 'widget-que-no-existe', array( 'dato' => 'x' ) ) ) ) );
update_post_meta( $ids['elementor_roto'], '_elementor_edit_mode', 'builder' );
update_post_meta( $ids['elementor_roto'], '_elementor_data', wp_slash( wp_json_encode( $roto ) ) );

$largo = '';
for ( $i = 1; $i <= 200; $i++ ) {
	$largo .= "<!-- wp:paragraph -->\n<p>Párrafo número {$i} de la página larga, con <strong>detalle {$i}</strong> y pintura.</p>\n<!-- /wp:paragraph -->\n\n";
}
$ids['larga']    = $nuevo( 'page', 'Página de 200 párrafos', rtrim( $largo ) );
$ids['borrador'] = $nuevo( 'post', 'Borrador <em>raro</em>', "Uno con pintura.\n\nDos.", array( 'post_status' => 'draft', 'post_date' => '', 'post_date_gmt' => '' ) );
$ids['divi5']    = $nuevo( 'page', 'Divi 5', "<!-- wp:divi/section {\"builderVersion\":\"5.0\"} -->\n<!-- wp:divi/text {\"content\":{\"innerContent\":{\"desktop\":{\"value\":\"<p>Hola pintura</p>\"}}}} /-->\n<!-- /wp:divi/section -->" );
$cat             = get_term_by( 'slug', 'obras', 'category' );
$ids['termino']  = $cat ? $cat->term_id : wp_insert_term( 'Obras', 'category', array( 'slug' => 'obras' ) )['term_id'];
foreach ( array( '_kiju_titulo', '_kiju_descripcion', '_kiju_canonical', '_kiju_noindex', 'rank_math_title', 'rank_math_description', '_seopress_titles_title', '_seopress_titles_desc' ) as $k ) {
	delete_term_meta( $ids['termino'], $k );
}
wp_set_object_terms( $ids['clasico'], array( $ids['termino'] ), 'category' );
$urls = array();
foreach ( array( 'clasico', 'gutenberg', 'divi4', 'divi4_bloques', 'elementor', 'elementor_roto', 'larga', 'destino', 'divi5' ) as $k ) {
	$urls[ $k ] = get_permalink( $ids[ $k ] );
}
$urls['termino'] = get_term_link( $ids['termino'] );
echo "\nKIJU_JSON" . wp_json_encode( array( 'ids' => $ids, 'urls' => $urls ) ) . "\n";
