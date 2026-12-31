<?php
/**
 * Purga de caché tras un cambio, en orden: maquetador → caché de página → caché de objetos de WordPress. Solo llama a
 * funciones que existen (comprobado antes). Cloudflare se purga desde la herramienta, no desde aquí.
 * Las de LiteSpeed, W3 Total Cache, WP Super Cache y SiteGround están sin verificar en su documentación (ver el diseño).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju_Connector_Cache {
	public static function detected() {
		$out = array();
		if ( function_exists( 'rocket_clean_post' ) ) {
			$out[] = 'wp-rocket';
		}
		if ( defined( 'LSCWP_V' ) ) {
			$out[] = 'litespeed';
		}
		if ( function_exists( 'w3tc_flush_post' ) ) {
			$out[] = 'w3-total-cache';
		}
		if ( function_exists( 'wp_cache_post_change' ) ) {
			$out[] = 'wp-super-cache';
		}
		if ( function_exists( 'sg_cachepress_purge_cache' ) ) {
			$out[] = 'siteground';
		}
		return $out;
	}

	/** Algo que se ve en toda la web (menú, plantilla, estilo): se vacían las cachés enteras. Nunca lanza: el cambio ya está guardado. */
	public static function purge_all( $obj = null ) {
		$done  = array();
		$pasos = array(
			'elementor'      => array( class_exists( '\Elementor\Plugin' ), function () {
				\Elementor\Plugin::$instance->files_manager->clear_cache();
			} ),
			'divi'           => array( class_exists( 'ET_Core_PageResource' ) && method_exists( 'ET_Core_PageResource', 'remove_static_resources' ), function () {
				ET_Core_PageResource::remove_static_resources( 'all', 'all' );
			} ),
			'wp-rocket'      => array( function_exists( 'rocket_clean_domain' ), 'rocket_clean_domain' ),
			'litespeed'      => array( defined( 'LSCWP_V' ), function () {
				do_action( 'litespeed_purge_all' );
			} ),
			'w3-total-cache' => array( function_exists( 'w3tc_flush_all' ), 'w3tc_flush_all' ),
			'wp-super-cache' => array( function_exists( 'wp_cache_clear_cache' ), 'wp_cache_clear_cache' ),
			'siteground'     => array( function_exists( 'sg_cachepress_purge_everything' ), 'sg_cachepress_purge_everything' ),
			'wordpress'      => array( true, function () use ( $obj ) {
				if ( $obj && ! empty( $obj['id'] ) && isset( $obj['post'] ) ) {
					clean_post_cache( $obj['id'] );
				}
				if ( $obj && 'menu' === $obj['tipo'] ) {
					do_action( 'wp_update_nav_menu', $obj['id'] ); // Los temas y las cachés que guardan el menú pintado escuchan aquí.
				}
			} ),
		);
		foreach ( $pasos as $n => $p ) {
			if ( ! $p[0] ) {
				continue;
			}
			ob_start();
			try {
				call_user_func( $p[1] );
				$done[] = $n;
			} catch ( \Throwable $e ) {
				$done[] = 'fallo';
			}
			ob_end_clean();
		}
		return $done;
	}

	public static function purge( $post_id ) {
		$post_id = intval( $post_id );
		$done    = array();
		// Elementor: Document::save() ya borra el CSS de la página; aquí se borra además por si el cambio vino por otra vía.
		if ( class_exists( '\Elementor\Core\Files\CSS\Post' ) ) {
			\Elementor\Core\Files\CSS\Post::create( $post_id )->delete();
			$done[] = 'elementor';
		}
		// Divi: CSS estático de esa página (método interno de Divi, sin documentar).
		if ( class_exists( 'ET_Core_PageResource' ) && method_exists( 'ET_Core_PageResource', 'remove_static_resources' ) ) {
			ET_Core_PageResource::remove_static_resources( $post_id, 'all' );
			$done[] = 'divi';
		}
		if ( function_exists( 'rocket_clean_post' ) ) {
			rocket_clean_post( $post_id );
			$done[] = 'wp-rocket';
		}
		if ( defined( 'LSCWP_V' ) ) {
			do_action( 'litespeed_purge_post', $post_id );
			$done[] = 'litespeed';
		}
		if ( function_exists( 'w3tc_flush_post' ) ) {
			w3tc_flush_post( $post_id );
			$done[] = 'w3-total-cache';
		}
		if ( function_exists( 'wp_cache_post_change' ) ) {
			wp_cache_post_change( $post_id );
			$done[] = 'wp-super-cache';
		}
		if ( function_exists( 'sg_cachepress_purge_cache' ) ) {
			sg_cachepress_purge_cache( get_permalink( $post_id ) );
			$done[] = 'siteground';
		}
		clean_post_cache( $post_id );
		$done[] = 'wordpress';
		return $done;
	}
}
