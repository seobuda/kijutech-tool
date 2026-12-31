<?php
/**
 * «imagen.subir»: una imagen nueva en la biblioteca. Manda lo que el archivo es de verdad, no su nombre ni lo que diga la
 * petición. SVG nunca. Deshacer la lleva a la papelera, salvo que ya se esté usando.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Subir {
	const TIPO     = 'medio';
	const MAX      = 6291456;
	const MAX_PIX  = 25000000;
	const FORMATOS = array( 'image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp' );

	/** Los bytes, ya comprobados, y su tipo real. */
	private static function imagen( $op ) {
		$b = isset( $op['datos'] ) && is_string( $op['datos'] ) && strlen( $op['datos'] ) <= self::MAX * 4 / 3 + 4 ? base64_decode( $op['datos'], true ) : false; // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions
		if ( ! $b || strlen( $b ) > self::MAX ) {
			throw new Kiju2_Error( 'kiju_valor', 'La imagen no llega bien o pasa de 6 MB.' );
		}
		$t    = @getimagesizefromstring( $b ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		$mime = $t && $t[0] > 0 && $t[1] > 0 ? $t['mime'] : '';
		if ( ! isset( self::FORMATOS[ $mime ] ) || ( isset( $op['mime'] ) && $op['mime'] !== $mime ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'El archivo no es una imagen jpg, png o webp de verdad, o no es del tipo que dice.' );
		}
		if ( function_exists( 'finfo_open' ) && ( new finfo( FILEINFO_MIME_TYPE ) )->buffer( $b ) !== $mime ) {
			throw new Kiju2_Error( 'kiju_valor', 'El archivo no es del tipo que parece.' );
		}
		if ( $t[0] * $t[1] > self::MAX_PIX ) {
			throw new Kiju2_Error( 'kiju_valor', 'La imagen tiene demasiados píxeles: como mucho, 25 millones.' );
		}
		if ( preg_match( '~<\?php|<script\b|__halt_compiler~i', $b ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'La imagen lleva código dentro.' );
		}
		wp_raise_memory_limit( 'image' );
		$lee = array( 'image/jpeg' => 'imagecreatefromjpeg', 'image/png' => 'imagecreatefrompng', 'image/webp' => 'imagecreatefromwebp' )[ $mime ];
		if ( function_exists( $lee ) ) {
			if ( ! Kiju2_Medios::cabe( $t[0], $t[1], $mime ) ) {
				throw new Kiju2_Error( 'kiju_valor', 'La imagen es demasiado grande para la memoria de este servidor: redúcela antes de subirla.' );
			}
			$im = @imagecreatefromstring( $b ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
			if ( ! $im ) {
				throw new Kiju2_Error( 'kiju_valor', 'La imagen está dañada.' );
			}
			unset( $im );
		}
		return array( $b, $mime, $t[0], $t[1] );
	}

	public static function planificar( $objeto, $op, $simular ) {
		if ( null !== $objeto ) {
			throw new Kiju2_Error( 'kiju_valor', 'Subir una imagen no lleva objeto.' );
		}
		list( $b, $mime, $w, $h ) = self::imagen( $op );
		$alt    = Kiju2_Objeto::linea( isset( $op['alt'] ) ? $op['alt'] : null, 500, 'Texto alternativo' );
		$nombre = isset( $op['nombre'] ) && is_string( $op['nombre'] ) ? sanitize_title( remove_accents( pathinfo( wp_basename( $op['nombre'] ), PATHINFO_FILENAME ) ) ) : '';
		if ( '' === $nombre ) {
			throw new Kiju2_Error( 'kiju_valor', 'Falta el nombre de la imagen.' );
		}
		$nombre = substr( $nombre, 0, 100 ) . '.' . self::FORMATOS[ $mime ];
		$u      = wp_upload_dir( null, false );
		if ( ! empty( $u['error'] ) ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'Esta web no deja guardar archivos.' );
		}
		return array(
			'tipo'    => self::TIPO,
			'id'      => 0,
			'ref'     => $nombre,
			'antes'   => null,
			'despues' => array( 'nombre' => $nombre, 'mime' => $mime, 'ancho' => $w, 'alto' => $h, 'kb' => round( strlen( $b ) / 1024, 1 ), 'alt' => $alt ),
			'datos'   => array( 'id' => 0, 'archivo' => null, 'huella' => null ),
			'bytes'   => $b,
			'marca'   => $alt,
		);
	}

	private static function huella( $id ) {
		$p = get_post( $id );
		return hash( 'sha256', wp_json_encode( array( $p->post_title, $p->post_excerpt, $p->post_content, $p->post_name, (string) get_post_meta( $id, '_wp_attachment_image_alt', true ), get_post_meta( $id, '_wp_attached_file', true ), Kiju2_Medios::hash_archivo( get_attached_file( $id ) ) ) ) );
	}

	/** Con los permisos de subir archivos solo mientras dura. */
	private static function con_permiso( $fn ) {
		$yo  = get_current_user_id();
		$dar = function ( $todas, $pide, $args, $user ) use ( $yo ) {
			return intval( $user->ID ) === $yo ? array_merge( $todas, array( 'upload_files' => true ) ) : $todas;
		};
		add_filter( 'user_has_cap', $dar, 1000, 4 );
		ob_start();
		try {
			return $fn();
		} finally {
			ob_end_clean();
			remove_filter( 'user_has_cap', $dar, 1000 );
		}
	}

	public static function aplicar( $p, $cambio, $guardar ) {
		require_once ABSPATH . 'wp-admin/includes/image.php';
		require_once ABSPATH . 'wp-admin/includes/file.php';
		require_once ABSPATH . 'wp-admin/includes/media.php';
		$d = $p['datos'];
		try {
			self::con_permiso(
				function () use ( $p, &$d, $guardar ) {
					$u = wp_upload_bits( $p['ref'], null, $p['bytes'] );
					if ( ! empty( $u['error'] ) ) {
						throw new Kiju2_Error( 'kiju_no_editable', 'Esta web no ha dejado guardar el archivo.' );
					}
					$d['archivo'] = _wp_relative_upload_path( $u['file'] );
					$guardar( $d );
					$a  = get_users( array( 'role' => 'administrator', 'orderby' => 'ID', 'number' => 1, 'fields' => 'ID' ) );
					$id = wp_insert_attachment(
						wp_slash( array( 'post_title' => pathinfo( $p['ref'], PATHINFO_FILENAME ), 'post_mime_type' => $p['despues']['mime'], 'post_status' => 'inherit', 'post_author' => $a ? intval( $a[0] ) : 0, 'guid' => $u['url'] ) ),
						$u['file'],
						0,
						true
					);
					if ( is_wp_error( $id ) ) {
						throw new Kiju2_Error( 'kiju_guardado_distinto', 'WordPress no ha guardado la imagen.' );
					}
					$d['id'] = $id;
					$guardar( $d );
					Kiju2_Almacen::latir();
					wp_update_attachment_metadata( $id, wp_generate_attachment_metadata( $id, $u['file'] ) );
					if ( '' !== $p['marca'] ) {
						update_post_meta( $id, '_wp_attachment_image_alt', wp_slash( $p['marca'] ) );
					}
					clean_post_cache( $id );
				}
			);
			if ( ! is_file( get_attached_file( $d['id'] ) ) || (string) get_post_meta( $d['id'], '_wp_attachment_image_alt', true ) !== $p['marca'] ) {
				throw new Kiju2_Error( 'kiju_guardado_distinto', 'La imagen no se ha guardado como se esperaba: se ha quitado.', array(), is_file( get_attached_file( $d['id'] ) ) ? '_wp_attachment_image_alt' : 'archivo' );
			}
			$d['huella'] = self::huella( $d['id'] );
		} catch ( \Throwable $e ) {
			self::recuperar( $d, '' );
			throw $e;
		}
		return array( 'datos' => $d, 'id' => $d['id'], 'despues' => array( 'url' => (string) wp_get_attachment_url( $d['id'] ) ) + $p['despues'] );
	}

	public static function estado( $d ) {
		$p = $d['id'] ? get_post( $d['id'] ) : null;
		if ( ! $d['huella'] ) {
			return 'divergido';
		}
		if ( ! $p || 'trash' === $p->post_status ) {
			return 'antes';
		}
		return self::huella( $d['id'] ) === $d['huella'] ? 'vigente' : 'divergido';
	}

	public static function revertir( $d ) {
		if ( Kiju2_Medios::usado_en( $d['id'] ) ) {
			return 'en_uso';
		}
		try {
			wp_trash_post( $d['id'] );
		} catch ( \Throwable $e ) {
			unset( $e ); // Se mira abajo si de verdad está en la papelera.
		}
		clean_post_cache( $d['id'] );
		if ( ! in_array( get_post_status( $d['id'] ), array( 'trash', false ), true ) ) {
			throw new Kiju2_Error( 'kiju_a_medias', 'Otro plugin no ha dejado quitar la imagen: sigue en la biblioteca.' );
		}
		return null;
	}

	/** ¿Sigue en la web algo de una subida que no terminó? */
	public static function queda( $d ) {
		return ( $d['id'] && get_post( $d['id'] ) ) || is_file( wp_upload_dir( null, false )['basedir'] . '/' . $d['archivo'] );
	}

	/** Una subida que no terminó no la ha visto nadie: se quita entera. */
	public static function recuperar( $d, $clave ) {
		$u = wp_upload_dir( null, false );
		if ( ! $d['id'] && $d['archivo'] ) {
			// Se cortó mientras WordPress la apuntaba en la biblioteca, antes de decirnos su número.
			global $wpdb;
			$d['id'] = intval( $wpdb->get_var( $wpdb->prepare( "SELECT ID FROM {$wpdb->posts} WHERE post_type = 'attachment' AND guid = %s ORDER BY ID DESC LIMIT 1", $u['baseurl'] . '/' . $d['archivo'] ) ) );
		}
		if ( $d['id'] && 'attachment' === get_post_type( $d['id'] ) ) {
			try {
				wp_delete_attachment( $d['id'], true );
			} catch ( \Throwable $e ) {
				unset( $e );
			}
			clean_post_cache( $d['id'] );
			if ( get_post( $d['id'] ) ) {
				throw new Kiju2_Error( 'kiju_a_medias', 'Una imagen a medio subir no se ha podido quitar: bórrala a mano de la biblioteca.' );
			}
		}
		$r = $d['archivo'] ? $u['basedir'] . '/' . $d['archivo'] : '';
		if ( $r && 0 === validate_file( $d['archivo'] ) && is_file( $r ) ) {
			unlink( $r );
		}
	}
}
