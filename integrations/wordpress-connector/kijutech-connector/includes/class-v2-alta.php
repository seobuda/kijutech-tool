<?php
/**
 * Alta del conector: usuario propio (sin contraseña usable, sin panel y sin contraseñas de aplicación), código de conexión,
 * rotación del secreto y grupos de operaciones que un administrador puede apagar.
 *
 * El rol no tiene NINGÚN permiso guardado: los de cada operación se dan dentro de la petición firmada y desaparecen con ella.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Alta {
	const USUARIO = 'kijutech-conector';
	const GRACIA  = 600;
	const GRUPOS  = array(
		'textos'         => array( 'Textos y encabezados', array( 'texto.sustituir', 'texto.insertar', 'texto.borrar', 'texto.nivel' ) ),
		'enlaces'        => array( 'Enlaces', array( 'texto.enlace', 'enlace.editar' ) ),
		'imagenes'       => array( 'Textos alternativos de imágenes', array( 'imagen.alt' ) ),
		'seo'            => array( 'Título, descripción y datos para Google', array( 'meta', 'datos_estructurados' ) ),
		'redirecciones'  => array( 'Redirecciones', array( 'redireccion.crear' ) ),
		'contenidos'     => array( 'Crear borradores, publicar y despublicar', array( 'contenido.crear', 'contenido.estado', 'contenido.campos', 'contenido.mudar' ) ),
		'fichas'         => array( 'Categorías y productos: cambiar sus textos y clasificar los contenidos', array( 'contenido.terminos', 'termino.campos', 'producto.campos' ) ),
		'idiomas'        => array( 'Idiomas: decir a Google qué página es la traducción de otra', array( 'hreflang' ) ),
		'estructura'     => array( 'Menús y plantillas, también la de los títulos en Google y la de los comentarios', array( 'menu.anadir', 'menu.editar', 'menu.quitar', 'menu.mover', 'seo.plantilla', 'comentarios.titulo' ) ),
		'secciones'      => array( 'Secciones y estilos', array( 'seccion.insertar', 'seccion.borrar', 'estilo', 'migas.poner', 'boton_fijo' ) ),
		'archivos'       => array( 'Imágenes: recomprimir, subir, poner la portada y ajustar su carga', array( 'imagen.optimizar', 'imagen.subir', 'imagen.carga', 'precarga', 'portada.poner' ) ),
		'medicion'       => array( 'Medición: apuntar los contactos (teléfono, correo, WhatsApp y formularios), sin datos personales', array( 'medicion.contactos' ) ),
		'correo'         => array( 'Correo: contar si salen los avisos de los formularios y mandar una prueba a Kijutech', array( 'correo.probar' ) ),
		'copias'         => array( 'Copias de los contenidos y ajustes, sin usuarios', array( 'copia.crear' ) ),
		'actualizaciones' => array( 'Actualizaciones: poner al día un plugin, con copia y vuelta atrás', array( 'plugin.actualizar' ) ),
	);
	/**
	 * Grupos de la 2.1: solo valen si están en «encendidos». Una instalación nueva los enciende (menos las actualizaciones); una
	 * web que ya tenía el plugin no ha dado permiso para ellos, y al ponerse al día siguen apagados hasta que alguien los marque.
	 */
	const NACEN_APAGADOS = array( 'fichas', 'idiomas', 'estructura', 'secciones', 'archivos', 'medicion', 'correo', 'copias', 'actualizaciones' );
	/** Permisos del protocolo 1, dentro de su petición firmada. */
	const PERMISOS_1 = array( 'read', 'edit_posts', 'edit_others_posts', 'edit_published_posts', 'edit_pages', 'edit_others_pages', 'edit_published_pages' );

	public static function instalar() {
		remove_role( KIJU_CONNECTOR_ROLE );
		add_role( KIJU_CONNECTOR_ROLE, 'Kijutech Connector', array() );
		$nueva = true;
		foreach ( array( 'esquema', 'key_id', 'user', 'encendidos' ) as $o ) {
			$nueva = $nueva && false === get_option( 'kiju_connector_' . $o );
		}
		if ( $nueva ) {
			update_option( 'kiju_connector_encendidos', array_values( array_diff( self::NACEN_APAGADOS, array( 'actualizaciones' ) ) ), false );
		}
		Kiju2_Almacen::instalar();
		self::usuario();
		if ( ! wp_next_scheduled( 'kiju_connector_cleanup' ) ) {
			wp_schedule_event( time() + 300, 'hourly', 'kiju_connector_cleanup' );
		}
	}

	/** Tras una actualización WordPress no vuelve a llamar a la activación: se mira la versión de esquema. */
	public static function al_dia() {
		if ( intval( get_option( 'kiju_connector_esquema', 0 ) ) < Kiju2_Almacen::ESQUEMA ) {
			self::instalar();
		}
	}

	/** Usuario del conector: respeta el que ya hubiera (versión 1) y, si no hay, crea el suyo. */
	public static function usuario() {
		$u = get_user_by( 'id', intval( get_option( 'kiju_connector_user', 0 ) ) );
		if ( $u && in_array( KIJU_CONNECTOR_ROLE, (array) $u->roles, true ) && ! user_can( $u, 'manage_options' ) ) {
			return $u->ID;
		}
		$login = self::USUARIO;
		$u     = get_user_by( 'login', $login );
		if ( $u && array( KIJU_CONNECTOR_ROLE ) !== array_values( (array) $u->roles ) ) {
			$login .= '-' . strtolower( wp_generate_password( 6, false, false ) );
			$u      = false;
		}
		$id = $u ? $u->ID : wp_insert_user(
			array(
				'user_login'   => $login,
				'user_pass'    => wp_generate_password( 64, true, true ),
				'user_email'   => $login . '@conector.invalid',
				'display_name' => 'Kijutech',
				'role'         => KIJU_CONNECTOR_ROLE,
			)
		);
		if ( is_wp_error( $id ) ) {
			return 0;
		}
		update_option( 'kiju_connector_user', intval( $id ) );
		return intval( $id );
	}

	// --- Nadie entra con ese usuario -----------------------------------------------------------------------------------------

	private static function es_conector( $u ) {
		$u = $u instanceof WP_User ? $u : ( $u ? get_user_by( 'id', intval( is_object( $u ) && isset( $u->ID ) ? $u->ID : $u ) ) : false );
		return $u && in_array( KIJU_CONNECTOR_ROLE, (array) $u->roles, true );
	}

	public static function cerrar_puertas() {
		add_filter(
			'authenticate',
			function ( $u ) {
				return $u instanceof WP_User && self::es_conector( $u ) ? new WP_Error( 'kiju_sin_acceso', 'Este usuario no puede iniciar sesión.' ) : $u;
			},
			9999
		);
		// Cualquier otra forma de identificarse (cookies, contraseñas de aplicación, plugins de tokens).
		add_filter(
			'determine_current_user',
			function ( $id ) {
				return $id && self::es_conector( $id ) ? 0 : $id;
			},
			9999
		);
		add_filter(
			'wp_is_application_passwords_available_for_user',
			function ( $si, $u ) {
				return self::es_conector( $u ) ? false : $si;
			},
			9999,
			2
		);
		add_filter(
			'allow_password_reset',
			function ( $si, $id ) {
				return self::es_conector( $id ) ? false : $si;
			},
			9999,
			2
		);
	}

	/** Protocolo 1: los permisos que antes tenía el rol, solo mientras dura la petición firmada. */
	public static function permisos_1() {
		$yo = get_current_user_id();
		add_filter(
			'user_has_cap',
			function ( $todas, $pide, $args, $user ) use ( $yo ) {
				return intval( $user->ID ) === $yo ? array_merge( $todas, array_fill_keys( self::PERMISOS_1, true ) ) : $todas;
			},
			999,
			4
		);
	}

	// --- Conexión ------------------------------------------------------------------------------------------------------------

	/** kiju2_ + base64url( {"k": clave, "s": secreto, "o": origen de Brain} ) → array o null. */
	public static function leer_codigo( $codigo ) {
		$codigo = preg_replace( '~\s+~', '', (string) $codigo );
		if ( 0 !== strpos( $codigo, 'kiju2_' ) || strlen( $codigo ) > 1000 ) {
			return null;
		}
		$d = json_decode( (string) base64_decode( strtr( substr( $codigo, 6 ), '-_', '+/' ), false ), true ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
		if ( ! is_array( $d ) || ! isset( $d['k'], $d['s'], $d['o'] ) || ! is_string( $d['k'] ) || ! is_string( $d['s'] ) || ! is_string( $d['o'] ) ) {
			return null;
		}
		if ( ! preg_match( '/^kiju_[0-9a-f]{16}$/', $d['k'] ) || ! preg_match( '/^[0-9a-f]{64}$/', $d['s'] ) || ! preg_match( '~^https?://[a-z0-9.-]+(:\d+)?/?$~i', $d['o'] ) ) {
			return null;
		}
		return array( 'clave' => $d['k'], 'secreto' => $d['s'], 'origen' => rtrim( $d['o'], '/' ) );
	}

	public static function conectar( $codigo ) {
		$d = self::leer_codigo( $codigo );
		if ( ! $d ) {
			return false;
		}
		update_option( 'kiju_connector_key_id', $d['clave'], false );
		update_option( 'kiju_connector_secret', $d['secreto'], false );
		update_option( 'kiju_connector_origen', $d['origen'], false );
		delete_option( 'kiju_connector_secret_prev' );
		delete_option( 'kiju_connector_visto' );
		self::usuario();
		return true;
	}

	public static function desconectar() {
		foreach ( array( 'key_id', 'secret', 'secret_prev', 'origen', 'visto' ) as $o ) {
			delete_option( 'kiju_connector_' . $o );
		}
	}

	/** Secreto anterior, aún válido unos minutos tras rotar (la respuesta con el nuevo pudo perderse por el camino). */
	public static function secreto_previo() {
		$p = json_decode( (string) get_option( 'kiju_connector_secret_prev', '' ), true );
		return is_array( $p ) && isset( $p['s'], $p['hasta'] ) && intval( $p['hasta'] ) > time() ? (string) $p['s'] : '';
	}

	public static function rotar( $nuevo, $con_previo ) {
		global $wpdb;
		if ( ! is_ssl() ) {
			throw new Kiju2_Error( 'kiju_valor', 'El secreto solo se cambia por https.' );
		}
		if ( ! is_string( $nuevo ) || ! preg_match( '/^[0-9a-f]{64}$/', $nuevo ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'El secreto nuevo no es válido.' );
		}
		$actual = (string) get_option( 'kiju_connector_secret', '' );
		if ( hash_equals( $actual, $nuevo ) ) {
			return array( 'ok' => true, 'repetido' => true );
		}
		if ( $con_previo ) {
			// El secreto que ya se cambió sirve para trabajar unos minutos, no para volver a cambiarlo.
			throw new Kiju2_Error( 'kiju_cambiada', 'El secreto ya se ha cambiado.' );
		}
		update_option( 'kiju_connector_secret_prev', wp_json_encode( array( 's' => $actual, 'hasta' => time() + self::GRACIA ) ), false );
		$ok = $wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->options} SET option_value = %s WHERE option_name = 'kiju_connector_secret' AND option_value = %s", $nuevo, $actual ) );
		wp_cache_delete( 'kiju_connector_secret', 'options' );
		wp_cache_delete( 'alloptions', 'options' );
		if ( 1 !== intval( $ok ) ) {
			throw new Kiju2_Error( 'kiju_ocupada', 'Otro cambio de secreto se ha adelantado.' );
		}
		Kiju_Connector_Log::add( 'rotar', 0, 'ok', array() );
		return array( 'ok' => true, 'repetido' => false );
	}

	// --- Capacidades -----------------------------------------------------------------------------------------------------------

	public static function apagados() {
		$sin = array_diff( self::NACEN_APAGADOS, (array) get_option( 'kiju_connector_encendidos', array() ) );
		return array_values( array_unique( array_merge( array_intersect( (array) get_option( 'kiju_connector_apagados', array() ), array_keys( self::GRUPOS ) ), $sin ) ) );
	}

	public static function encendida( $op ) {
		foreach ( self::GRUPOS as $g => $d ) {
			if ( in_array( $op, $d[1], true ) ) {
				return ! in_array( $g, self::apagados(), true ) && Kiju2_Sueltas::admite( $op );
			}
		}
		return false;
	}

	/** Editores que hay en esta web y se saben tocar. */
	public static function editores() {
		global $wpdb;
		$out  = array( 'clasico', 'gutenberg' );
		$divi = defined( 'ET_BUILDER_VERSION' ) || in_array( 'Divi', array( get_template(), get_stylesheet() ), true );
		if ( ! $divi ) {
			$divi = get_transient( 'kiju_hay_divi' );
			if ( false === $divi ) {
				$divi = $wpdb->get_var( "SELECT ID FROM {$wpdb->posts} WHERE post_status IN ('publish','draft') AND post_content LIKE '%[et\_pb\_section%' LIMIT 1" ) ? 'si' : 'no';
				set_transient( 'kiju_hay_divi', $divi, HOUR_IN_SECONDS );
			}
			$divi = 'si' === $divi;
		}
		if ( $divi ) {
			$out[] = 'divi4';
		}
		if ( defined( 'ELEMENTOR_VERSION' ) ) {
			$out[] = 'elementor';
		}
		return $out;
	}

	public static function capacidades() {
		$out = array();
		foreach ( self::GRUPOS as $d ) {
			foreach ( $d[1] as $op ) {
				if ( ! self::encendida( $op ) || ( 'meta' === $op && count( Kiju2_Seo::activos() ) > 1 ) ) {
					continue;
				}
				if ( ! Kiju2_Estructura::cabe( $op ) || ( 'contenido.mudar' === $op && ( ! self::encendida( 'redireccion.crear' ) || ! get_option( 'permalink_structure' ) ) ) ) {
					continue;
				}
				if ( 0 === strpos( $op, 'texto.' ) || 0 === strpos( $op, 'seccion.' ) ) {
					foreach ( self::editores() as $e ) {
						$out[] = "{$op}@{$e}";
					}
				} else {
					$out[] = $op;
				}
				if ( 'contenido.crear' === $op ) {
					$out[] = 'bloque.tabla'; // No es una operación: dice que ese tipo de bloque se entiende.
				}
			}
		}
		return $out;
	}
}
