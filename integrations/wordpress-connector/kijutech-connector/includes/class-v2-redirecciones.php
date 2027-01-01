<?php
/**
 * Redirecciones: en el plugin Redirection, en Rank Math (si su módulo está encendido) o en una tabla propia. Antes de crear
 * una se miran las tres: nada de bucles, cadenas ni dos destinos para la misma dirección.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Redirecciones {
	public static function tabla() {
		global $wpdb;
		return $wpdb->prefix . 'kiju_redirecciones';
	}

	private static function hay_redirection() {
		global $wpdb;
		static $si = null;
		if ( null === $si ) {
			$t  = $wpdb->prefix . 'redirection_items';
			$si = defined( 'REDIRECTION_VERSION' ) && class_exists( 'Red_Item' ) && class_exists( 'Red_Group' ) && $t === $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $t ) ) );
		}
		return $si;
	}

	private static function hay_rankmath() {
		return Kiju2_Seo::rankmath() && \RankMath\Helper::is_module_active( 'redirections' ) && class_exists( '\RankMath\Redirections\DB' );
	}

	public static function almacen() {
		return self::hay_redirection() ? 'redirection' : ( self::hay_rankmath() ? 'rankmath' : 'conector' );
	}

	/** Forma comparable: camino dentro de la web o URL completa de fuera. */
	public static function norma( $url ) {
		$c = Kiju2_Objeto::camino( $url );
		return null !== $c ? $c : rtrim( (string) $url, '/' );
	}

	/** Destino de una redirección que ya existe para ese camino («» si es un 410) o null. */
	public static function destino( $camino ) {
		global $wpdb;
		$fila = $wpdb->get_row( $wpdb->prepare( 'SELECT hasta FROM ' . self::tabla() . ' WHERE desde_hash = %s', hash( 'sha256', $camino ) ) );
		if ( $fila ) {
			return (string) $fila->hasta;
		}
		foreach ( array_unique( array( $camino, trailingslashit( $camino ) ) ) as $c ) {
			if ( self::hay_redirection() ) {
				foreach ( Red_Item::get_for_url( $c ) as $r ) {
					$a = $r->get_match( $c );
					if ( $a ) {
						return method_exists( $a, 'get_target' ) ? (string) $a->get_target() : '';
					}
				}
			}
			if ( self::hay_rankmath() ) {
				$r = \RankMath\Redirections\DB::match_redirections( ltrim( $c, '/' ) );
				if ( $r ) {
					return (string) $r['url_to'];
				}
			}
		}
		return null;
	}

	/** ¿Alguna redirección existente acaba en este camino? */
	private static function llega( $camino ) {
		global $wpdb;
		if ( $wpdb->get_var( $wpdb->prepare( 'SELECT id FROM ' . self::tabla() . ' WHERE hasta_hash = %s LIMIT 1', hash( 'sha256', $camino ) ) ) ) {
			return true;
		}
		$como = '%' . $wpdb->esc_like( basename( $camino ) ) . '%';
		$urls = array();
		if ( self::hay_redirection() ) {
			$urls = $wpdb->get_col( $wpdb->prepare( "SELECT action_data FROM {$wpdb->prefix}redirection_items WHERE status = 'enabled' AND action_type = 'url' AND match_type = 'url' AND action_data LIKE %s LIMIT 500", $como ) );
		}
		if ( self::hay_rankmath() ) {
			$urls = array_merge( $urls, $wpdb->get_col( $wpdb->prepare( "SELECT url_to FROM {$wpdb->prefix}rank_math_redirections WHERE status = 'active' AND url_to LIKE %s LIMIT 500", $como ) ) );
		}
		foreach ( $urls as $u ) {
			if ( self::norma( $u ) === $camino ) {
				return true;
			}
		}
		return false;
	}

	/** Valida una operación. $nuevas: las anteriores de la misma petición, desde => hasta. */
	public static function planificar( $op, $nuevas ) {
		$codigo = isset( $op['codigo'] ) ? $op['codigo'] : 301;
		if ( ! in_array( $codigo, array( 301, 302, 410 ), true ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'El código es 301, 302 o 410.' );
		}
		$desde  = isset( $op['desde'] ) && is_string( $op['desde'] ) ? trim( $op['desde'] ) : '';
		$camino = Kiju2_Objeto::camino( $desde );
		if ( null === $camino || '/' === $camino || strlen( $desde ) > 1000 || preg_match( '~[\s<>"\'\\\\*]~', $desde ) || preg_match( '~^/(wp-admin|wp-login\.php|wp-json|wp-content|wp-includes)(/|$)~i', $camino ) ) {
			throw new Kiju2_Error( 'kiju_valor', '«desde» tiene que ser una página de esta web que no sea la portada ni una ruta de WordPress.' );
		}
		$hasta = '';
		$fin   = null;
		if ( 410 !== $codigo ) {
			$hasta = Kiju2_Objeto::url_nueva( isset( $op['hasta'] ) ? $op['hasta'] : null );
			if ( ! preg_match( '~^(https?://|/)~i', $hasta ) ) {
				throw new Kiju2_Error( 'kiju_valor', '«hasta» tiene que ser una página.' );
			}
			$fin = self::norma( preg_replace( '~#.*$~', '', $hasta ) );
			if ( $fin === $camino ) {
				throw new Kiju2_Error( 'kiju_bucle', 'La dirección se redirige a sí misma.' );
			}
			if ( isset( $nuevas[ $fin ] ) || null !== self::destino( $fin ) ) {
				throw new Kiju2_Error( 'kiju_bucle', 'El destino ya está redirigido: sería un bucle o una cadena. Usa el destino final.' );
			}
		}
		if ( isset( $nuevas[ $camino ] ) || null !== self::destino( $camino ) ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'Esa dirección ya tiene una redirección.' );
		}
		if ( in_array( $camino, $nuevas, true ) || self::llega( $camino ) ) {
			throw new Kiju2_Error( 'kiju_bucle', 'Otra redirección acaba en esa dirección: quedaría una cadena.' );
		}
		$partes = wp_parse_url( $desde );
		$limpio = ( isset( $partes['path'] ) ? $partes['path'] : '/' ) . ( isset( $partes['query'] ) ? '?' . $partes['query'] : '' );
		return array( 'desde' => $limpio, 'camino' => $camino, 'hasta' => $hasta, 'fin' => $fin, 'codigo' => $codigo, 'almacen' => self::almacen() );
	}

	/** Crea la redirección y devuelve su id en el almacén. */
	public static function crear( $p ) {
		global $wpdb;
		if ( 'redirection' === $p['almacen'] ) {
			$d = array(
				'url'         => $p['desde'],
				'match_type'  => 'url',
				'action_type' => 410 === $p['codigo'] ? 'error' : 'url',
				'action_code' => $p['codigo'],
				'action_data' => array( 'url' => $p['hasta'] ),
				'group_id'    => self::grupo(),
				'title'       => 'Kijutech',
			);
			$r = Red_Item::create( $d );
			if ( is_wp_error( $r ) || ! $r ) {
				throw new Kiju2_Error( 'kiju_valor', 'El plugin Redirection no ha aceptado la redirección.' );
			}
			return intval( $r->get_id() );
		}
		if ( 'rankmath' === $p['almacen'] ) {
			$id = \RankMath\Redirections\Redirection::from(
				array(
					'sources'     => array( array( 'pattern' => rawurldecode( $p['desde'] ), 'comparison' => 'exact' ) ),
					'url_to'      => $p['hasta'],
					'header_code' => $p['codigo'],
					'status'      => 'active',
				)
			)->save();
			if ( ! $id ) {
				throw new Kiju2_Error( 'kiju_valor', 'Rank Math no ha aceptado la redirección.' );
			}
			return intval( $id );
		}
		$ok = $wpdb->insert(
			self::tabla(),
			array(
				'desde'      => $p['camino'],
				'desde_hash' => hash( 'sha256', $p['camino'] ),
				'hasta'      => $p['hasta'],
				'hasta_hash' => null === $p['fin'] ? '' : hash( 'sha256', $p['fin'] ),
				'codigo'     => $p['codigo'],
				'creada'     => current_time( 'mysql', true ),
			)
		);
		if ( ! $ok ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'Esa dirección ya tiene una redirección.' );
		}
		return intval( $wpdb->insert_id );
	}

	/** Id de una redirección nuestra que se creó pero no llegó a apuntarse (petición cortada), o 0. */
	public static function buscar( $p ) {
		global $wpdb;
		if ( 'redirection' === $p['almacen'] ) {
			$ids = $wpdb->get_col( $wpdb->prepare( "SELECT id FROM {$wpdb->prefix}redirection_items WHERE title = 'Kijutech' AND action_code = %d ORDER BY id DESC LIMIT 200", $p['codigo'] ) );
		} elseif ( 'rankmath' === $p['almacen'] ) {
			$ids = $wpdb->get_col( $wpdb->prepare( "SELECT id FROM {$wpdb->prefix}rank_math_redirections WHERE sources LIKE %s OR sources LIKE %s ORDER BY id DESC LIMIT 20", '%' . $wpdb->esc_like( '"' . ltrim( rawurldecode( $p['desde'] ), '/' ) . '"' ) . '%', '%' . $wpdb->esc_like( '"' . trim( rawurldecode( $p['desde'] ), '/' ) . '"' ) . '%' ) );
		} else {
			$ids = $wpdb->get_col( $wpdb->prepare( 'SELECT id FROM ' . self::tabla() . ' WHERE desde_hash = %s', hash( 'sha256', $p['camino'] ) ) );
		}
		foreach ( $ids as $id ) {
			if ( 'vigente' === self::estado( array( 'id' => intval( $id ) ) + $p ) ) {
				return intval( $id );
			}
		}
		return 0;
	}

	private static function grupo() {
		global $wpdb;
		$id = intval( $wpdb->get_var( $wpdb->prepare( "SELECT id FROM {$wpdb->prefix}redirection_groups WHERE name = %s AND module_id = 1 AND status = 'enabled' LIMIT 1", 'Kijutech' ) ) );
		if ( ! $id ) {
			$g  = Red_Group::create( 'Kijutech', 1 );
			$id = $g ? intval( $g->get_id() ) : 0;
		}
		if ( ! $id ) {
			throw new Kiju2_Error( 'kiju_valor', 'Redirection no está terminado de configurar en esta web.' );
		}
		return $id;
	}

	/** «vigente», «divergido» (alguien la editó) o «no_existe». */
	public static function estado( $d ) {
		global $wpdb;
		if ( 'redirection' === $d['almacen'] ) {
			$f = $wpdb->get_row( $wpdb->prepare( "SELECT url, action_data AS hasta, action_code AS codigo, status FROM {$wpdb->prefix}redirection_items WHERE id = %d", $d['id'] ) );
			if ( ! $f ) {
				return 'no_existe';
			}
			return 'enabled' === $f->status && self::norma( $f->url ) === $d['camino'] && intval( $f->codigo ) === $d['codigo'] && ( 410 === $d['codigo'] || self::norma( $f->hasta ) === $d['fin'] ) ? 'vigente' : 'divergido';
		}
		if ( 'rankmath' === $d['almacen'] ) {
			$f = $wpdb->get_row( $wpdb->prepare( "SELECT url_to, header_code, status FROM {$wpdb->prefix}rank_math_redirections WHERE id = %d", $d['id'] ) );
			if ( ! $f ) {
				return 'no_existe';
			}
			return 'active' === $f->status && intval( $f->header_code ) === $d['codigo'] && ( 410 === $d['codigo'] || self::norma( $f->url_to ) === $d['fin'] ) ? 'vigente' : 'divergido';
		}
		$f = $wpdb->get_row( $wpdb->prepare( 'SELECT hasta, codigo FROM ' . self::tabla() . ' WHERE id = %d', $d['id'] ) );
		if ( ! $f ) {
			return 'no_existe';
		}
		return $f->hasta === $d['hasta'] && intval( $f->codigo ) === $d['codigo'] ? 'vigente' : 'divergido';
	}

	public static function quitar( $d ) {
		global $wpdb;
		if ( 'redirection' === $d['almacen'] ) {
			if ( ! self::hay_redirection() ) {
				throw new Kiju2_Error( 'kiju_sin_capacidad', 'El plugin Redirection ya no está activo.' );
			}
			$r = Red_Item::get_by_id( $d['id'] );
			if ( $r ) {
				$r->delete();
			}
		} elseif ( 'rankmath' === $d['almacen'] ) {
			if ( ! self::hay_rankmath() ) {
				throw new Kiju2_Error( 'kiju_sin_capacidad', 'Las redirecciones de Rank Math ya no están activas.' );
			}
			\RankMath\Redirections\DB::delete( $d['id'] );
		} else {
			$wpdb->delete( self::tabla(), array( 'id' => $d['id'] ) );
		}
	}

	/** Quita, en los tres almacenes, las que llevan justo de un camino a otro, las haya puesto quien las haya puesto. */
	public static function quitar_iguales( $r ) {
		global $wpdb;
		$wpdb->delete( self::tabla(), array( 'desde_hash' => hash( 'sha256', $r['camino'] ), 'hasta_hash' => hash( 'sha256', $r['fin'] ) ) );
		$como = '%' . $wpdb->esc_like( basename( $r['camino'] ) ) . '%';
		if ( self::hay_redirection() ) {
			foreach ( $wpdb->get_results( $wpdb->prepare( "SELECT id, url, action_data FROM {$wpdb->prefix}redirection_items WHERE regex = 0 AND action_type = 'url' AND match_type = 'url' AND url LIKE %s LIMIT 200", $como ) ) as $f ) {
				if ( self::norma( $f->url ) === $r['camino'] && self::norma( $f->action_data ) === $r['fin'] ) {
					self::quitar( array( 'almacen' => 'redirection', 'id' => intval( $f->id ) ) );
				}
			}
		}
		if ( self::hay_rankmath() ) {
			foreach ( $wpdb->get_results( $wpdb->prepare( "SELECT id, sources, url_to FROM {$wpdb->prefix}rank_math_redirections WHERE sources LIKE %s LIMIT 200", $como ) ) as $f ) {
				$s = maybe_unserialize( $f->sources );
				if ( is_array( $s ) && 1 === count( $s ) && 'exact' === $s[0]['comparison'] && self::norma( '/' . ltrim( $s[0]['pattern'], '/' ) ) === $r['camino'] && self::norma( $f->url_to ) === $r['fin'] ) {
					self::quitar( array( 'almacen' => 'rankmath', 'id' => intval( $f->id ) ) );
				}
			}
		}
	}

	/** Tabla propia: se sirve al principio de template_redirect, antes de la adivinación de direcciones de WordPress. */
	public static function servir() {
		if ( is_admin() || empty( $_SERVER['REQUEST_URI'] ) || ! get_option( 'kiju_connector_esquema' ) ) {
			return;
		}
		global $wpdb;
		$uri    = wp_unslash( $_SERVER['REQUEST_URI'] ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput
		$camino = Kiju2_Objeto::camino( '/' . ltrim( $uri, '/' ) );
		if ( null === $camino || '/' === $camino ) {
			return;
		}
		$solo  = explode( '?', $camino, 2 );
		$ver   = $wpdb->suppress_errors( true );
		$filas = $wpdb->get_results( $wpdb->prepare( 'SELECT desde, hasta, codigo FROM ' . self::tabla() . ' WHERE desde_hash IN (%s, %s)', hash( 'sha256', $camino ), hash( 'sha256', $solo[0] ) ) );
		$wpdb->suppress_errors( $ver );
		if ( ! $filas ) {
			return;
		}
		$f = $filas[0];
		foreach ( $filas as $x ) {
			$f = $x->desde === $camino ? $x : $f;
		}
		if ( 410 === intval( $f->codigo ) ) {
			global $wp_query;
			$wp_query->set_404();
			status_header( 410 );
			nocache_headers();
			remove_action( 'template_redirect', 'redirect_canonical' );
			remove_action( 'template_redirect', 'wp_old_slug_redirect' );
			return;
		}
		$hasta = '/' === $f->hasta[0] ? Kiju2_Objeto::absoluta( $f->hasta ) : $f->hasta;
		if ( isset( $solo[1] ) && $f->desde === $solo[0] && false === strpos( $hasta, '?' ) && false === strpos( $hasta, '#' ) ) {
			$hasta .= '?' . $solo[1];
		}
		wp_redirect( $hasta, intval( $f->codigo ), 'Kijutech Connector' ); // phpcs:ignore WordPress.Security.SafeRedirect -- Destino validado al crearla.
		exit;
	}
}
