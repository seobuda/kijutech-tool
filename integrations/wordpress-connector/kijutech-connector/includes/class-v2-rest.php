<?php
/**
 * Rutas del protocolo 2 (kijutech/v2). Todas exigen la misma firma que el protocolo 1 y todas, salvo /sitio, son POST con
 * cuerpo JSON (la firma cubre el cuerpo, no la consulta).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Rest {
	const RUTAS = array( 'resolver', 'contenidos', 'leer', 'operar', 'deshacer', 'comprobar', 'registro', 'rotar', 'estructura', 'ajustes', 'medios', 'salud', 'correo' );

	public static function registrar() {
		$firma = array( __CLASS__, 'permiso' );
		register_rest_route( 'kijutech/v2', '/sitio', array( 'methods' => 'GET', 'callback' => array( __CLASS__, 'sitio' ), 'permission_callback' => $firma ) );
		foreach ( self::RUTAS as $r ) {
			register_rest_route(
				'kijutech/v2',
				'/' . $r,
				array(
					'methods'             => 'POST',
					'permission_callback' => $firma,
					'callback'            => function ( $request ) use ( $r ) {
						return self::atender( $r, $request );
					},
				)
			);
		}
	}

	public static function permiso( $request ) {
		$ok = Kiju_Connector_Rest::permission( $request );
		if ( true === $ok ) {
			Kiju2_Alta::al_dia();
			if ( intval( get_option( 'kiju_connector_visto', 0 ) ) < time() - 60 ) {
				update_option( 'kiju_connector_visto', time(), false );
			}
		}
		return $ok;
	}

	private static function responder( $datos, $estado = 200 ) {
		$r = new WP_REST_Response( $datos, $estado );
		$r->header( 'Cache-Control', 'no-store, no-cache, must-revalidate, private' );
		return $r;
	}

	private static function atender( $ruta, $request ) {
		$c = json_decode( $request->get_body(), true );
		try {
			if ( ! is_array( $c ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'El cuerpo no es JSON.' );
			}
			return self::responder( self::$ruta( $c ) );
		} catch ( Kiju2_Error $e ) {
			if ( ( 'operar' === $ruta && empty( $c['simular'] ) ) || ( 'deshacer' === $ruta && null !== $e->detalle ) ) {
				$o = isset( $c['objeto']['tipo'], $c['objeto']['id'] ) && is_scalar( $c['objeto']['tipo'] ) ? array( 'tipo' => substr( (string) $c['objeto']['tipo'], 0, 16 ), 'id' => intval( $c['objeto']['id'] ) ) : null;
				Kiju2_Operar::apuntar( $ruta, $o, 'rechazado', array( 'codigo' => $e->codigo ) + ( null === $e->detalle ? array() : array( 'detalle' => $e->detalle ) ) );
			}
			$cuerpo = array( 'code' => $e->codigo, 'message' => $e->getMessage(), 'data' => array( 'status' => $e->estado() ) );
			if ( 'operar' === $ruta ) {
				$cuerpo += array( 'ok' => false, 'simulado' => ! empty( $c['simular'] ), 'repetido' => false, 'cambios' => array(), 'errores' => $e->errores );
			}
			if ( null !== $e->detalle ) {
				$cuerpo['detalle'] = $e->detalle;
			}
			return self::responder( $cuerpo, $e->estado() );
		} catch ( \Throwable $e ) {
			Kiju2_Operar::apuntar( $ruta, null, 'error', array( 'clase' => get_class( $e ), 'mensaje' => substr( $e->getMessage(), 0, 300 ) ) );
			return self::responder( array( 'code' => 'kiju_error', 'message' => 'Fallo interno del conector.', 'data' => array( 'status' => 500 ) ), 500 );
		}
	}

	public static function sitio() {
		$seo = Kiju2_Seo::activos();
		$ed  = Kiju2_Alta::editores();
		if ( defined( 'ET_BUILDER_VERSION' ) && version_compare( ET_BUILDER_VERSION, '5.0', '>=' ) ) {
			$ed[] = 'divi5';
		}
		return self::responder(
			array(
				'protocolo'    => 2,
				'version'      => KIJU_CONNECTOR_VERSION,
				'wp'           => get_bloginfo( 'version' ),
				'php'          => PHP_VERSION,
				'nombre'       => Kiju2_Html::decodificar( get_bloginfo( 'name' ) ),
				'url'          => home_url( '/' ),
				'hora'         => gmdate( 'Y-m-d\TH:i:s\Z' ),
				'capacidades'  => Kiju2_Alta::capacidades(),
				'solo_lectura' => (bool) get_option( 'kiju_connector_read_only', false ),
				'entorno'      => array(
					'tema'          => get_stylesheet() . ( get_stylesheet() !== get_template() ? ' (' . get_template() . ')' : '' ),
					'editores'      => $ed,
					'seo'           => $seo ? $seo[0] : null,
					'seo_varios'    => count( $seo ) > 1 ? $seo : array(),
					'redirecciones' => Kiju2_Redirecciones::almacen(),
					'idiomas'       => Kiju2_Objeto::idiomas(),
					'woocommerce'   => defined( 'WC_VERSION' ) ? WC_VERSION : null,
					'acf'           => defined( 'ACF_VERSION' ) ? ACF_VERSION : null,
					'cache'         => Kiju_Connector_Cache::detected(),
					'multisitio'    => is_multisite(),
					'subtipos'      => Kiju2_Objeto::tipos(),
				),
			)
		);
	}

	private static function resolver( $c ) {
		$urls = isset( $c['urls'] ) && is_array( $c['urls'] ) ? array_values( $c['urls'] ) : array();
		if ( ! $urls || count( $urls ) > 200 ) {
			throw new Kiju2_Error( 'kiju_valor', 'Entre 1 y 200 direcciones.' );
		}
		return array( 'resultados' => array_map( array( 'Kiju2_Objeto', 'resolver' ), $urls ) );
	}

	private static function contenidos( $c ) {
		$tipos = Kiju2_Objeto::tipos();
		if ( ! empty( $c['subtipo'] ) ) {
			if ( ! in_array( $c['subtipo'], $tipos, true ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'Ese tipo de contenido no existe en esta web.' );
			}
			$tipos = array( $c['subtipo'] );
		}
		$q   = new WP_Query(
			array(
				'post_type'        => $tipos,
				'post_status'      => array( 'publish', 'draft', 'pending', 'private', 'future' ),
				'posts_per_page'   => max( 1, min( 100, isset( $c['por_pagina'] ) ? intval( $c['por_pagina'] ) : 50 ) ),
				'paged'            => max( 1, isset( $c['pagina'] ) ? intval( $c['pagina'] ) : 1 ),
				'orderby'          => 'ID',
				'order'            => 'ASC',
				'suppress_filters' => true,
				'ignore_sticky_posts' => true,
			)
		);
		$out = array();
		foreach ( $q->posts as $p ) {
			$out[] = array( 'objeto' => Kiju2_Objeto::referencia( $p ), 'url' => Kiju2_Objeto::url( $p ), 'titulo' => Kiju2_Html::plano( $p->post_title ), 'estado' => $p->post_status, 'editor' => Kiju2_Objeto::editor( $p ), 'modificado' => self::fecha( $p ) );
		}
		return array( 'total' => intval( $q->found_posts ), 'contenidos' => $out );
	}

	private static function fecha( $p ) {
		if ( ! $p->ID ) {
			return null;
		}
		$f = '0000-00-00 00:00:00' === $p->post_modified_gmt ? get_gmt_from_date( $p->post_modified ) : $p->post_modified_gmt;
		return str_replace( ' ', 'T', $f ) . 'Z';
	}

	private static function leer( $c ) {
		$obj = Kiju2_Objeto::abrir( isset( $c['objeto'] ) ? $c['objeto'] : null );
		if ( 'web' === $obj['tipo'] ) {
			throw new Kiju2_Error( 'kiju_no_objeto', 'Lo que es de toda la web se lee en /ajustes.' );
		}
		if ( 'menu' === $obj['tipo'] ) {
			return Kiju2_Menus::leer( $obj['termino'] );
		}
		if ( 'termino' === $obj['tipo'] ) {
			$t = $obj['termino'];
			return array( 'objeto' => Kiju2_Objeto::referencia( $t ), 'url' => Kiju2_Objeto::url( $t ), 'titulo' => $t->name, 'slug' => $t->slug, 'estado' => 'publish', 'editor' => null, 'modificado' => null, 'huella' => Kiju2_Html::hash( wp_json_encode( array( $t->name, $t->slug, $t->description ) ) ), 'segmentos' => array(), 'imagenes' => array(), 'enlaces' => array(), 'meta' => self::meta( $t ), 'datos_estructurados' => self::jsonld( $t ), 'extracto' => $t->description, 'h1' => null, 'editable' => false, 'motivo' => 'termino_solo_meta', 'descripcion' => $t->description, 'hash_campos' => Kiju2_Valores::hash_termino( $t ), 'extras' => self::extras( $t ) );
		}
		$p   = $obj['post'];
		$out = array( 'objeto' => Kiju2_Objeto::referencia( $p ), 'url' => Kiju2_Objeto::url( $p ), 'titulo' => Kiju2_Html::plano( $p->post_title ), 'slug' => $p->post_name, 'estado' => $p->post_status, 'editor' => null, 'modificado' => self::fecha( $p ) );
		if ( 'medio' === $obj['tipo'] ) {
			$im = Kiju2_Textos::imagen_medio( $p );
			return $out + array( 'huella' => $im['hash'], 'segmentos' => array(), 'imagenes' => array( $im ), 'enlaces' => array(), 'meta' => null, 'extracto' => $p->post_excerpt, 'h1' => null, 'editable' => true, 'motivo' => null, 'extras' => Kiju2_Cabeza::extras( $p ) );
		}
		$doc           = new Kiju2_Documento( $p );
		$motivo        = Kiju2_Objeto::impedimento( $p, $doc->editor );
		$out['editor'] = $doc->editor;
		$segs          = $doc->segmentos();
		if ( $motivo ) {
			foreach ( $segs as $i => $s ) {
				$segs[ $i ]['editable']  = false;
				$segs[ $i ]['enlazable'] = false;
			}
		}
		return $out + array(
			'huella'              => $doc->huella(),
			'segmentos'           => $segs,
			'imagenes'            => $doc->imagenes(),
			'enlaces'             => $doc->enlaces(),
			'meta'                => self::meta( $p ),
			'datos_estructurados' => self::jsonld( $p ),
			'extracto'            => $p->post_excerpt,
			'h1'                  => $doc->h1(),
			'campos_hash'         => Kiju2_Operar::hash_campos( $p ),
			'editable'            => null === $motivo,
			'motivo'              => $motivo,
			'extras'              => self::extras( $p ),
		) + ( 'wp_navigation' === $p->post_type ? Kiju2_Menus::leer_bloques( $p ) : array() );
	}

	/** Valores propios de ese contenido que no están en su texto (ampliación 2.1). */
	private static function extras( $x ) {
		return array(
			'estilo' => Kiju2_Estilos::leer( $x ),
		) + ( Kiju2_Estructura::es_pagina( $x ) ? Kiju2_Cabeza::extras( $x ) : array() );
	}

	/** Los de toda la web. */
	private static function ajustes( $c ) {
		return Kiju2_Estilos::ajustes() + array( 'medicion' => Kiju2_Medicion::leer(), 'titulos' => Kiju2_Plantillas::leer(), 'comentarios' => Kiju2_Comentarios::leer() );
	}

	private static function medios( $c ) {
		return Kiju2_Medios::listar( $c );
	}

	private static function salud( $c ) {
		return Kiju2_Salud::leer();
	}

	private static function correo( $c ) {
		return Kiju2_Correo::probar( $c );
	}

	private static function estructura( $c ) {
		return Kiju2_Estructura::todo();
	}

	private static function meta( $x ) {
		if ( ! Kiju2_Estructura::es_pagina( $x ) ) {
			return null;
		}
		try {
			return Kiju2_Seo::leer( $x );
		} catch ( Kiju2_Error $e ) {
			return null;
		}
	}

	private static function jsonld( $x ) {
		$j = Kiju2_Estructura::es_pagina( $x ) ? Kiju2_Seo::jsonld( $x ) : null;
		return $j ? json_decode( $j, true ) : null;
	}

	private static function operar( $c ) {
		return Kiju2_Operar::operar( $c );
	}

	private static function deshacer( $c ) {
		return Kiju2_Operar::deshacer( $c );
	}

	private static function comprobar( $c ) {
		$ids = isset( $c['cambios'] ) && is_array( $c['cambios'] ) ? array_values( $c['cambios'] ) : array();
		if ( ! $ids || count( $ids ) > 200 ) {
			throw new Kiju2_Error( 'kiju_valor', 'Entre 1 y 200 cambios.' );
		}
		return array( 'resultados' => Kiju2_Operar::comprobar( $ids ) );
	}

	private static function registro( $c ) {
		return array( 'filas' => Kiju2_Almacen::registro( isset( $c['desde_id'] ) ? intval( $c['desde_id'] ) : 0, max( 1, min( 200, isset( $c['limite'] ) ? intval( $c['limite'] ) : 100 ) ) ) );
	}

	private static function rotar( $c ) {
		return Kiju2_Alta::rotar( isset( $c['secreto_nuevo'] ) ? $c['secreto_nuevo'] : null, Kiju_Connector_Auth::$con_previo );
	}
}
