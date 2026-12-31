<?php
/**
 * Guardado sin sorpresas. Durante ese guardado, y solo durante él, el usuario del conector tiene los permisos de ese tipo de
 * contenido y WordPress no pasa sus filtros de HTML (kses quitaría iframes o formularios que ya estaban en la página). Todo
 * se restaura siempre (finally). Después se relee de la base y se compara con lo esperado: si algo más cambió, se repone.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Guardar {
	/** Ganchos que reescriben contenido al guardar. */
	const FILTROS = array( 'content_save_pre', 'content_filtered_save_pre', 'excerpt_save_pre', 'title_save_pre', 'pre_comment_content' );
	const METAS_ELEMENTOR = array( '_elementor_data', '_elementor_page_settings', '_elementor_version', '_elementor_template_type', '_elementor_edit_mode', '_wp_page_template' );

	/** Ejecuta $fn con permisos de edición sobre un tipo de contenido y sin filtros de HTML. */
	public static function con_permisos( $tipo, $fn ) {
		global $wp_filter;
		$yo    = get_current_user_id();
		$obj   = get_post_type_object( $tipo );
		$caps  = array( 'read' => true );
		foreach ( array( 'edit_posts', 'edit_others_posts', 'edit_published_posts', 'edit_private_posts', 'publish_posts', 'create_posts' ) as $c ) {
			if ( $obj && ! empty( $obj->cap->$c ) && 'do_not_allow' !== $obj->cap->$c ) {
				$caps[ $obj->cap->$c ] = true;
			}
		}
		$dar   = function ( $todas, $pide, $args, $user ) use ( $yo, $caps ) {
			return intval( $user->ID ) === $yo ? array_merge( $todas, $caps ) : $todas;
		};
		$html  = function ( $pide, $cap, $uid ) use ( $yo ) {
			return 'unfiltered_html' === $cap && intval( $uid ) === $yo ? array( 'exist' ) : $pide;
		};
		$foto  = array();
		foreach ( self::FILTROS as $h ) {
			$foto[ $h ] = isset( $wp_filter[ $h ] ) ? clone $wp_filter[ $h ] : null;
		}
		add_filter( 'user_has_cap', $dar, 1000, 4 );
		add_filter( 'map_meta_cap', $html, 1000, 3 );
		kses_remove_filters();
		if ( false !== has_filter( 'content_save_pre', 'wp_targeted_link_rel' ) && function_exists( 'wp_remove_targeted_link_rel_filters' ) ) {
			wp_remove_targeted_link_rel_filters();
		}
		foreach ( array( 'content_save_pre', 'content_filtered_save_pre', 'excerpt_save_pre' ) as $h ) {
			unset( $wp_filter[ $h ] );
		}
		ob_start();
		try {
			return $fn();
		} finally {
			ob_end_clean();
			remove_filter( 'user_has_cap', $dar, 1000 );
			remove_filter( 'map_meta_cap', $html, 1000 );
			foreach ( $foto as $h => $f ) {
				if ( null === $f ) {
					unset( $wp_filter[ $h ] );
				} else {
					$wp_filter[ $h ] = $f; // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited
				}
			}
		}
	}

	/**
	 * WordPress vuelve a escribir la fila ENTERA al guardar, y por el camino corrige columnas que nadie ha pedido tocar: quita el
	 * espacio final de un título, da por cerrados unos comentarios sin valor, cambia una dirección repetida… Mientras dura $fn, de
	 * esa entrada solo cambian las columnas de $libres; las demás se vuelven a escribir como estaban.
	 */
	private static function conservando( $antes, $libres, $fn ) {
		$libres = array_merge( $libres, array( 'ID', 'post_modified', 'post_modified_gmt' ) );
		$igual  = function ( $data, $postarr ) use ( $antes, $libres ) {
			if ( isset( $postarr['ID'] ) && intval( $postarr['ID'] ) === intval( $antes['ID'] ) ) {
				foreach ( array_diff( array_keys( array_intersect_key( $data, $antes ) ), $libres ) as $k ) {
					$data[ $k ] = wp_slash( $antes[ $k ] );
				}
			}
			return $data;
		};
		add_filter( 'wp_insert_post_data', $igual, PHP_INT_MAX, 2 );
		try {
			return $fn();
		} finally {
			remove_filter( 'wp_insert_post_data', $igual, PHP_INT_MAX );
		}
	}

	public static function fila( $id ) {
		global $wpdb;
		return $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$wpdb->posts} WHERE ID = %d", $id ), ARRAY_A );
	}

	/** Cambia columnas de una entrada y exige que solo cambien esas (y las fechas de modificación). */
	public static function post( $post, $cols ) {
		if ( isset( $post->kiju_widget ) ) {
			return Kiju2_Estructura::guardar_widget( $post, $cols['post_content'] );
		}
		$id      = $post->ID;
		$antes   = self::fila( $id );
		$publica = isset( $cols['post_status'] ) && 'publish' === $cols['post_status'];
		$libres  = array( 'post_modified', 'post_modified_gmt' );
		// Sin «page_template», WordPress no comprueba la plantilla: si es de un tema que ya no está, rechazaría el guardado.
		$datos   = array_merge( array( 'ID' => $id, 'page_template' => '' ), $cols );
		if ( isset( $cols['post_status'] ) ) {
			// WordPress pone la fecha al publicar un borrador sin fecha y crea su dirección si no la tenía.
			$libres[] = 'post_date';
			$libres[] = 'post_date_gmt';
			if ( '' === $antes['post_name'] ) {
				$libres[] = 'post_name';
			}
			if ( $publica && '0000-00-00 00:00:00' !== $antes['post_date_gmt'] ) {
				$datos['edit_date'] = true;
			}
		} else {
			$datos['edit_date'] = true;
		}
		try {
			$r = self::con_permisos(
				$post->post_type,
				function () use ( $datos, $antes, $cols ) {
					$fn = function () use ( $datos ) {
						return wp_update_post( wp_slash( $datos ), true );
					};
					// Al cambiar el estado, WordPress sí tiene que poder poner la fecha y la dirección.
					return isset( $cols['post_status'] ) ? $fn() : self::conservando( $antes, array_keys( $cols ), $fn );
				}
			);
		} catch ( \Throwable $e ) {
			self::reponer( $antes ); // Puede haber fallado otro plugin cuando WordPress ya había escrito.
			throw $e;
		}
		clean_post_cache( $id );
		$ahora = self::fila( $id );
		$mal   = ! is_wp_error( $r ) && $r && $ahora ? array() : array( is_wp_error( $r ) ? 'wp_error:' . $r->get_error_code() : 'wp_update_post' );
		foreach ( $mal ? array() : $antes as $k => $v ) {
			if ( ! in_array( $k, $libres, true ) && (string) $ahora[ $k ] !== (string) ( array_key_exists( $k, $cols ) ? $cols[ $k ] : $v ) ) {
				$mal[] = "wp_posts.{$k}";
			}
		}
		if ( $mal ) {
			self::reponer( $antes );
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'WordPress guardó algo distinto de lo pedido: se ha dejado como estaba.', array(), implode( ', ', $mal ) );
		}
		return $antes;
	}

	/** Vuelve a poner la fila tal cual estaba, sin pasar por filtros. Solo para deshacer un guardado que salió mal. */
	public static function reponer( $fila ) {
		global $wpdb;
		if ( isset( $fila['kiju_widget'] ) ) {
			Kiju2_Estructura::reponer_widget( $fila );
			return;
		}
		$wpdb->update( $wpdb->posts, $fila, array( 'ID' => $fila['ID'] ) );
		clean_post_cache( $fila['ID'] );
	}

	// --- Elementor -----------------------------------------------------------------------------------------------------------

	private static function documento( $post ) {
		$doc = class_exists( '\Elementor\Plugin' ) ? \Elementor\Plugin::$instance->documents->get( $post->ID, false ) : null;
		if ( ! $doc ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Elementor no está activo o no reconoce esta página.' );
		}
		return $doc;
	}

	/** Lo que Elementor guardaría. Si no es lo mismo que se le da (un widget de un plugin apagado se perdería), no se toca. */
	public static function ensayar_elementor( $post, $arbol ) {
		$doc = self::documento( $post );
		try {
			$crudo = json_decode( wp_json_encode( $doc->get_elements_raw_data( $arbol ) ), true );
		} catch ( \Throwable $e ) {
			$crudo = null;
		}
		if ( ! is_array( $crudo ) || ! Kiju2_Documento::iguales( $crudo, json_decode( wp_json_encode( $arbol ), true ) ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Al guardar, Elementor perdería o cambiaría otras partes de esta página (suele ser un widget de un plugin apagado).', array(), is_array( $crudo ) ? 'elements.' . Kiju2_Documento::diferencia( $crudo, json_decode( wp_json_encode( $arbol ), true ) ) : 'elements' );
		}
	}

	/** Guarda SIEMPRE con Document::save() y comprueba el resultado. */
	public static function elementor( $post, $arbol ) {
		global $wpdb;
		$id    = $post->ID;
		$antes = self::fila( $id );
		$metas = array();
		foreach ( self::METAS_ELEMENTOR as $k ) {
			$metas[ $k ] = $wpdb->get_var( $wpdb->prepare( "SELECT meta_value FROM {$wpdb->postmeta} WHERE post_id = %d AND meta_key = %s ORDER BY meta_id LIMIT 1", $id, $k ) );
		}
		$vuelta = function () use ( $antes, $metas, $id ) {
			global $wpdb;
			self::reponer( $antes );
			foreach ( $metas as $k => $v ) {
				if ( null === $v ) {
					delete_post_meta( $id, $k );
				} else {
					$wpdb->update( $wpdb->postmeta, array( 'meta_value' => $v ), array( 'post_id' => $id, 'meta_key' => $k ) ); // phpcs:ignore WordPress.DB.SlowDBQuery
				}
			}
			wp_cache_delete( $id, 'post_meta' );
			Kiju_Connector_Cache::purge( $id );
		};
		// Elementor sanea los títulos de TODA la página si quien guarda no es administrador («&» pasa a «&amp;»). Lo nuevo ya
		// viene saneado; el resto se queda como estaba.
		$mismo = function ( $data, $doc = null ) use ( $id, $arbol ) {
			if ( isset( $data['elements'] ) && ( ! $doc || intval( $doc->get_main_id() ) === $id ) ) {
				$data['elements'] = $arbol;
			}
			return $data;
		};
		add_filter( 'elementor/document/save/data', $mismo, PHP_INT_MAX, 2 );
		try {
			$ok = self::con_permisos(
				$post->post_type,
				function () use ( $post, $arbol, $antes ) {
					// Elementor rehace post_content (el texto plano para buscadores) con su propio wp_update_post().
					return self::conservando(
						$antes,
						array( 'post_content' ),
						function () use ( $post, $arbol ) {
							return self::documento( $post )->save( array( 'elements' => $arbol ) );
						}
					);
				}
			);
		} catch ( \Throwable $e ) {
			$vuelta(); // Puede haber fallado otro plugin cuando Elementor ya había escrito.
			throw $e;
		} finally {
			remove_filter( 'elementor/document/save/data', $mismo, PHP_INT_MAX );
		}
		clean_post_cache( $id );
		wp_cache_delete( $id, 'post_meta' );
		$queda = json_decode( (string) get_post_meta( $id, '_elementor_data', true ), true );
		$ahora = self::fila( $id );
		if ( $ahora['post_date'] !== $antes['post_date'] || $ahora['post_date_gmt'] !== $antes['post_date_gmt'] ) {
			// Elementor pone fecha a los borradores que aún no la tienen: se deja como estaba.
			$wpdb->update( $wpdb->posts, array( 'post_date' => $antes['post_date'], 'post_date_gmt' => $antes['post_date_gmt'] ), array( 'ID' => $id ) );
			clean_post_cache( $id );
			$ahora = self::fila( $id );
		}
		if ( null !== $metas['_wp_page_template'] && get_post_meta( $id, '_wp_page_template', true ) !== $metas['_wp_page_template'] ) {
			// WordPress pone «default» si la plantilla es de un tema que ahora no está: se deja la que tenía.
			$wpdb->update( $wpdb->postmeta, array( 'meta_value' => $metas['_wp_page_template'] ), array( 'post_id' => $id, 'meta_key' => '_wp_page_template' ) ); // phpcs:ignore WordPress.DB.SlowDBQuery
			wp_cache_delete( $id, 'post_meta' );
		}
		$pedido = json_decode( wp_json_encode( $arbol ), true );
		$mal    = $ok ? array() : array( 'Document::save' );
		if ( ! is_array( $queda ) || ! Kiju2_Documento::iguales( $queda, $pedido ) ) {
			$mal[] = '_elementor_data' . ( is_array( $queda ) ? ': elements.' . Kiju2_Documento::diferencia( $queda, $pedido ) : '' );
		}
		foreach ( $antes as $k => $v ) {
			if ( ! in_array( $k, array( 'post_content', 'post_modified', 'post_modified_gmt' ), true ) && (string) $ahora[ $k ] !== (string) $v ) {
				$mal[] = "wp_posts.{$k}";
			}
		}
		$ajustes = $wpdb->get_var( $wpdb->prepare( "SELECT meta_value FROM {$wpdb->postmeta} WHERE post_id = %d AND meta_key = '_elementor_page_settings' ORDER BY meta_id LIMIT 1", $id ) );
		if ( $ajustes !== $metas['_elementor_page_settings'] ) {
			$mal[] = '_elementor_page_settings';
		}
		if ( $mal ) {
			$vuelta();
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'Elementor guardó algo distinto de lo pedido: se ha dejado como estaba.', array(), implode( ', ', $mal ) );
		}
		return $vuelta;
	}
}
