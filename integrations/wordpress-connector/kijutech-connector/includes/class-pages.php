<?php
/**
 * Leer y guardar páginas con la API de cada maquetador, con copia previa.
 *   - Elementor: SIEMPRE Document::save() (comprueba permisos, lanza sus ganchos, aplica wp_slash, regenera el texto
 *     plano, borra el CSS de la página y la caché de elementos). Nunca update_post_meta directo sobre _elementor_data.
 *   - Divi y Gutenberg: wp_update_post() (deja además una revisión estándar de WordPress).
 * Antes de cada parche se guarda una copia de _elementor_data, _elementor_page_settings y post_content (las 10 últimas).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju_Connector_Pages {
	const BACKUP_META = '_kiju_connector_backups';

	/** Página editable por el usuario del conector, o WP_Error. Solo páginas y entradas, nunca otros tipos. */
	public static function get( $id ) {
		$post = get_post( intval( $id ) );
		if ( ! $post || ! in_array( $post->post_type, array( 'page', 'post' ), true ) || 'trash' === $post->post_status ) {
			return new WP_Error( 'kiju_no_page', 'No existe esa página.', array( 'status' => 404 ) );
		}
		if ( ! current_user_can( 'edit_post', $post->ID ) ) {
			return new WP_Error( 'kiju_sin_permiso', 'El usuario del conector no puede editar esa página.', array( 'status' => 403 ) );
		}
		return $post;
	}

	public static function data( $post ) {
		$elementor = get_post_meta( $post->ID, '_elementor_data', true );
		$mode      = get_post_meta( $post->ID, '_elementor_edit_mode', true );
		$builder   = Kiju_Connector_Schema::detect( (string) $post->post_content, is_string( $elementor ) ? $elementor : null, is_string( $mode ) ? $mode : null );
		return array(
			'builder'   => $builder,
			'content'   => (string) $post->post_content,
			'elementor' => is_string( $elementor ) ? $elementor : null,
		);
	}

	public static function backup( $post, $builder ) {
		$list = get_post_meta( $post->ID, self::BACKUP_META, true );
		$list = is_array( $list ) ? $list : array();
		$id   = 'copia_' . gmdate( 'YmdHis' ) . '_' . wp_generate_password( 6, false, false );
		array_unshift(
			$list,
			array(
				'id'             => $id,
				'fecha'          => gmdate( 'c' ),
				'autor'          => wp_get_current_user()->user_login,
				'builder'        => $builder,
				'content'        => (string) $post->post_content,
				'elementor_data' => get_post_meta( $post->ID, '_elementor_data', true ),
				'page_settings'  => get_post_meta( $post->ID, '_elementor_page_settings', true ),
			)
		);
		update_post_meta( $post->ID, self::BACKUP_META, wp_slash( array_slice( $list, 0, KIJU_CONNECTOR_MAX_BACKUPS ) ) );
		return $id;
	}

	/** Candado por página (fila única en wp_options, INSERT IGNORE atómico). Uno colgado caduca a los 2 minutos. */
	public static function lock( $post_id ) {
		global $wpdb;
		$name = 'kiju_l_' . intval( $post_id );
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name = %s AND option_value < %s", $name, (string) ( time() - 120 ) ) );
		return 1 === intval( $wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, %s, 'no')", $name, (string) time() ) ) );
	}

	public static function unlock( $post_id ) {
		global $wpdb;
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name = %s", 'kiju_l_' . intval( $post_id ) ) );
	}

	public static function backups( $post ) {
		$list = get_post_meta( $post->ID, self::BACKUP_META, true );
		$out  = array();
		foreach ( is_array( $list ) ? $list : array() as $b ) {
			$out[] = array( 'id' => $b['id'], 'fecha' => $b['fecha'], 'autor' => $b['autor'], 'builder' => $b['builder'] );
		}
		return $out;
	}

	/**
	 * El usuario del conector no tiene unfiltered_html: WordPress (y Elementor) filtran con kses TODO el contenido al guardar,
	 * no solo el texto cambiado. Si la página tiene algo que el filtro quitaría (iframe de un mapa, formulario incrustado,
	 * script, <style>…), guardar lo borraría de toda la página: se niega antes de tocar nada.
	 */
	public static function would_lose_markup( $builder, $content, $elementor ) {
		if ( 'elementor' === $builder ) {
			$data = json_decode( (string) $elementor, true );
			$lost = false;
			array_walk_recursive(
				$data,
				function ( $v, $k ) use ( &$lost ) {
					if ( 'widgetType' === $k && 'html' === $v ) {
						$lost = true;
					} elseif ( is_string( $v ) && false !== strpos( $v, '<' ) && wp_kses_post( $v ) !== $v ) {
						$lost = true;
					}
				}
			);
			return $lost;
		}
		return wp_unslash( wp_filter_post_kses( wp_slash( (string) $content ) ) ) !== (string) $content;
	}

	/** Guarda el resultado de un parche. Devuelve true o WP_Error. */
	public static function save( $post, $builder, $result ) {
		if ( 'elementor' === $builder ) {
			return self::save_elementor( $post->ID, $result['elements'] );
		}
		$r = wp_update_post( array( 'ID' => $post->ID, 'post_content' => wp_slash( $result['content'] ) ), true );
		return is_wp_error( $r ) ? $r : true;
	}

	public static function save_elementor( $post_id, $elements, $settings = null ) {
		if ( ! class_exists( '\Elementor\Plugin' ) ) {
			return new WP_Error( 'kiju_sin_elementor', 'Elementor no está activo: no se guarda (nunca se escribe el meta a mano).', array( 'status' => 409 ) );
		}
		$doc = \Elementor\Plugin::$instance->documents->get( $post_id );
		if ( ! $doc ) {
			return new WP_Error( 'kiju_sin_documento', 'Elementor no reconoce esa página.', array( 'status' => 409 ) );
		}
		$data = array( 'elements' => $elements );
		if ( is_array( $settings ) ) {
			$data['settings'] = $settings;
		}
		$ok = $doc->save( $data );
		return $ok ? true : new WP_Error( 'kiju_no_guardado', 'Elementor no guardó la página (permisos o datos).', array( 'status' => 500 ) );
	}

	public static function restore( $post, $backup_id ) {
		$list = get_post_meta( $post->ID, self::BACKUP_META, true );
		foreach ( is_array( $list ) ? $list : array() as $b ) {
			if ( $b['id'] !== $backup_id ) {
				continue;
			}
			if ( 'elementor' === $b['builder'] ) {
				$elements = json_decode( (string) $b['elementor_data'], true );
				return self::save_elementor( $post->ID, is_array( $elements ) ? $elements : array(), is_array( $b['page_settings'] ) ? $b['page_settings'] : null );
			}
			$r = wp_update_post( array( 'ID' => $post->ID, 'post_content' => wp_slash( (string) $b['content'] ) ), true );
			return is_wp_error( $r ) ? $r : true;
		}
		return new WP_Error( 'kiju_no_backup', 'No existe esa copia.', array( 'status' => 404 ) );
	}
}
