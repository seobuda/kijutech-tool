<?php
/**
 * Rutas REST en LISTA BLANCA (espacio kijutech/v1). Cada una exige la firma HMAC en su permission_callback y actúa como el
 * usuario del conector (rol kiju_connector). No hay ninguna ruta que ejecute PHP, SQL, subidas de archivos, plugins o
 * ajustes. Con «solo lectura» activado en los ajustes, parche y restaurar se niegan.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju_Connector_Rest {
	public static function register_routes() {
		$auth = array( __CLASS__, 'permission' );
		$id   = '(?P<id>\d{1,10})';
		register_rest_route( KIJU_CONNECTOR_NS, '/sitio', array( 'methods' => 'GET', 'callback' => array( __CLASS__, 'site' ), 'permission_callback' => $auth ) );
		register_rest_route( KIJU_CONNECTOR_NS, "/pagina/{$id}/esquema", array( 'methods' => 'GET', 'callback' => array( __CLASS__, 'schema' ), 'permission_callback' => $auth ) );
		register_rest_route( KIJU_CONNECTOR_NS, "/pagina/{$id}/parche", array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'patch' ), 'permission_callback' => $auth ) );
		register_rest_route( KIJU_CONNECTOR_NS, "/pagina/{$id}/copias", array( 'methods' => 'GET', 'callback' => array( __CLASS__, 'backups' ), 'permission_callback' => $auth ) );
		register_rest_route( KIJU_CONNECTOR_NS, "/pagina/{$id}/restaurar", array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'restore' ), 'permission_callback' => $auth ) );
		register_rest_route( KIJU_CONNECTOR_NS, '/cache/purgar', array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'purge' ), 'permission_callback' => $auth ) );
	}

	/** Firma correcta y usuario del conector configurado (con el rol a medida, nunca un administrador). */
	public static function permission( $request ) {
		$ok = Kiju_Connector_Auth::verify( $request );
		if ( true !== $ok ) {
			return $ok;
		}
		$user = get_user_by( 'id', intval( get_option( 'kiju_connector_user', 0 ) ) );
		if ( ! $user || ! in_array( KIJU_CONNECTOR_ROLE, (array) $user->roles, true ) || user_can( $user, 'manage_options' ) || user_can( $user, 'unfiltered_html' ) ) {
			return new WP_Error( 'kiju_sin_usuario', 'Falta el usuario del conector con el rol «Kijutech Connector» (y solo ese rol).', array( 'status' => 503 ) );
		}
		wp_set_current_user( $user->ID );
		if ( 0 === strpos( (string) $request->get_route(), '/' . KIJU_CONNECTOR_NS . '/' ) ) {
			Kiju2_Alta::permisos_1();
		}
		return true;
	}

	private static function read_only() {
		return (bool) get_option( 'kiju_connector_read_only', false );
	}

	public static function site() {
		$builders = array();
		if ( defined( 'ELEMENTOR_VERSION' ) ) {
			$builders[] = 'elementor ' . ELEMENTOR_VERSION;
		}
		if ( defined( 'ET_BUILDER_VERSION' ) ) {
			$builders[] = 'divi ' . ET_BUILDER_VERSION;
		}
		$builders[] = 'gutenberg';
		return rest_ensure_response(
			array(
				'wp'        => get_bloginfo( 'version' ),
				'php'       => PHP_VERSION,
				'builders'  => $builders,
				'cache'     => Kiju_Connector_Cache::detected(),
				'connector' => KIJU_CONNECTOR_VERSION,
				'name'      => get_bloginfo( 'name' ),
				'url'       => home_url( '/' ),
				'read_only' => self::read_only(),
			)
		);
	}

	public static function schema( $request ) {
		$post = Kiju_Connector_Pages::get( $request['id'] );
		if ( is_wp_error( $post ) ) {
			return $post;
		}
		$d = Kiju_Connector_Pages::data( $post );
		return rest_ensure_response(
			array(
				'page_id' => $post->ID,
				'title'   => get_the_title( $post ),
				'url'     => get_permalink( $post ),
				'builder' => $d['builder'],
				'nodes'   => Kiju_Connector_Schema::nodes( $d['builder'], $d['content'], $d['elementor'] ),
			)
		);
	}

	public static function patch( $request ) {
		$post = Kiju_Connector_Pages::get( $request['id'] );
		if ( is_wp_error( $post ) ) {
			return $post;
		}
		$body     = json_decode( $request->get_body(), true );
		$ops      = is_array( $body ) && isset( $body['cambios'] ) && is_array( $body['cambios'] ) ? $body['cambios'] : array();
		$simulate = is_array( $body ) && ! empty( $body['simular'] );
		$d        = Kiju_Connector_Pages::data( $post );
		$r        = Kiju_Connector_Schema::apply( $d['builder'], $d['content'], $d['elementor'], $ops );
		if ( ! $r['ok'] ) {
			Kiju_Connector_Log::add( 'parche', $post->ID, 'rechazado', array( 'errores' => $r['errores'] ) );
			return new WP_REST_Response( array( 'ok' => false, 'simulado' => $simulate, 'cambios' => array(), 'errores' => $r['errores'] ), 422 );
		}
		if ( $simulate ) {
			return rest_ensure_response( array( 'ok' => true, 'simulado' => true, 'cambios' => $r['cambios'] ) );
		}
		if ( self::read_only() ) {
			return new WP_Error( 'kiju_solo_lectura', 'El conector está en solo lectura en esta web.', array( 'status' => 423 ) );
		}
		if ( Kiju_Connector_Pages::would_lose_markup( $d['builder'], $d['content'], $d['elementor'] ) ) {
			Kiju_Connector_Log::add( 'parche', $post->ID, 'rechazado', array( 'errores' => array( 'html_filtrado' ) ) );
			return new WP_Error( 'kiju_html_filtrado', 'La página tiene HTML que WordPress quitaría al guardar (iframe, script, formulario o bloque HTML): no se toca. Hay que cambiarla a mano.', array( 'status' => 409 ) );
		}
		// Un parche a la vez por página, y la página tiene que seguir igual que cuando se validaron los hashes: si alguien la
		// guardó entre medias (otro parche o una persona en el editor), no se pisa.
		if ( ! Kiju_Connector_Pages::lock( $post->ID ) ) {
			return new WP_Error( 'kiju_ocupada', 'Ya se está cambiando esta página: inténtalo en un minuto.', array( 'status' => 409 ) );
		}
		try {
			clean_post_cache( $post->ID );
			$fresh = get_post( $post->ID );
			$now   = $fresh ? Kiju_Connector_Pages::data( $fresh ) : null;
			if ( ! $now || $now['content'] !== $d['content'] || $now['elementor'] !== $d['elementor'] ) {
				Kiju_Connector_Log::add( 'parche', $post->ID, 'rechazado', array( 'errores' => array( 'cambiada' ) ) );
				return new WP_Error( 'kiju_cambiada', 'La página ha cambiado mientras tanto: vuelve a leer los textos.', array( 'status' => 409 ) );
			}
			$backup = Kiju_Connector_Pages::backup( $fresh, $d['builder'] );
			$saved  = Kiju_Connector_Pages::save( $fresh, $d['builder'], $r );
		} finally {
			Kiju_Connector_Pages::unlock( $post->ID );
		}
		if ( is_wp_error( $saved ) ) {
			Kiju_Connector_Log::add( 'parche', $post->ID, 'error', array( 'error' => $saved->get_error_code(), 'copia' => $backup ) );
			return $saved;
		}
		$purged = Kiju_Connector_Cache::purge( $post->ID );
		Kiju_Connector_Log::add( 'parche', $post->ID, 'ok', array( 'cambios' => $r['cambios'], 'copia' => $backup ) );
		return rest_ensure_response( array( 'ok' => true, 'simulado' => false, 'cambios' => $r['cambios'], 'copia_id' => $backup, 'url' => get_permalink( $post ), 'purgado' => $purged ) );
	}

	public static function backups( $request ) {
		$post = Kiju_Connector_Pages::get( $request['id'] );
		if ( is_wp_error( $post ) ) {
			return $post;
		}
		return rest_ensure_response( array( 'copias' => Kiju_Connector_Pages::backups( $post ) ) );
	}

	public static function restore( $request ) {
		$post = Kiju_Connector_Pages::get( $request['id'] );
		if ( is_wp_error( $post ) ) {
			return $post;
		}
		if ( self::read_only() ) {
			return new WP_Error( 'kiju_solo_lectura', 'El conector está en solo lectura en esta web.', array( 'status' => 423 ) );
		}
		$body = json_decode( $request->get_body(), true );
		$id   = is_array( $body ) ? (string) ( $body['copia'] ?? '' ) : '';
		if ( ! preg_match( '/^[a-z0-9_-]{6,64}$/i', $id ) ) {
			return new WP_Error( 'kiju_copia', 'Copia no válida.', array( 'status' => 400 ) );
		}
		// Antes de restaurar, copia del estado actual (se puede deshacer la restauración). La copia se guardó cuando la página
		// pasaba el filtro (si no, el parche se habría negado), así que restaurarla no pierde HTML; aun así se comprueba.
		$d = Kiju_Connector_Pages::data( $post );
		if ( Kiju_Connector_Pages::would_lose_markup( $d['builder'], $d['content'], $d['elementor'] ) ) {
			return new WP_Error( 'kiju_html_filtrado', 'La página tiene ahora HTML que WordPress quitaría al guardar: restáurala a mano desde las revisiones.', array( 'status' => 409 ) );
		}
		// Mismo candado por página que el parche: una restauración no se cruza con un parche en curso.
		if ( ! Kiju_Connector_Pages::lock( $post->ID ) ) {
			return new WP_Error( 'kiju_ocupada', 'Ya se está cambiando esta página: inténtalo en un minuto.', array( 'status' => 409 ) );
		}
		try {
			Kiju_Connector_Pages::backup( $post, $d['builder'] );
			$r = Kiju_Connector_Pages::restore( $post, $id );
		} finally {
			Kiju_Connector_Pages::unlock( $post->ID );
		}
		if ( is_wp_error( $r ) ) {
			return $r;
		}
		Kiju_Connector_Cache::purge( $post->ID );
		Kiju_Connector_Log::add( 'restaurar', $post->ID, 'ok', array( 'copia' => $id ) );
		return rest_ensure_response( array( 'ok' => true, 'url' => get_permalink( $post ) ) );
	}

	public static function purge( $request ) {
		$body = json_decode( $request->get_body(), true );
		$post = Kiju_Connector_Pages::get( is_array( $body ) ? intval( $body['pagina'] ?? 0 ) : 0 );
		if ( is_wp_error( $post ) ) {
			return $post;
		}
		return rest_ensure_response( array( 'purgado' => Kiju_Connector_Cache::purge( $post->ID ) ) );
	}
}
