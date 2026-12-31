<?php
/**
 * Ajustes → Kijutech (solo administradores). Conectar es pegar UN código; debajo, el estado, solo lectura, qué puede hacer
 * Brain en esta web y lo último que ha hecho. El secreto no se vuelve a mostrar nunca.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju_Connector_Admin {
	public static function menu() {
		add_options_page( 'Kijutech', 'Kijutech', 'manage_options', 'kijutech-connector', array( __CLASS__, 'page' ) );
	}

	/** Enlace «Ajustes» en la lista de plugins. */
	public static function enlace( $enlaces ) {
		array_unshift( $enlaces, '<a href="' . esc_url( self::url() ) . '">Ajustes</a>' );
		return $enlaces;
	}

	private static function url( $aviso = '' ) {
		return add_query_arg( array_filter( array( 'page' => 'kijutech-connector', 'aviso' => $aviso ) ), admin_url( 'options-general.php' ) );
	}

	public static function guardar() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( 'No tienes permiso.', '', array( 'response' => 403 ) );
		}
		check_admin_referer( 'kiju_connector' );
		$que   = isset( $_POST['que'] ) ? sanitize_key( $_POST['que'] ) : '';
		$aviso = 'guardado';
		if ( 'conectar' === $que ) {
			$codigo = isset( $_POST['codigo'] ) ? sanitize_text_field( wp_unslash( $_POST['codigo'] ) ) : '';
			$aviso  = Kiju2_Alta::conectar( $codigo ) ? 'conectado' : 'codigo_malo';
		} elseif ( 'antiguo' === $que ) {
			$k = isset( $_POST['clave'] ) ? trim( sanitize_text_field( wp_unslash( $_POST['clave'] ) ) ) : '';
			$s = isset( $_POST['secreto'] ) ? trim( sanitize_text_field( wp_unslash( $_POST['secreto'] ) ) ) : '';
			if ( preg_match( '/^kiju_[0-9a-f]{16}$/', $k ) && preg_match( '/^[0-9a-f]{64}$/', $s ) ) {
				update_option( 'kiju_connector_key_id', $k, false );
				update_option( 'kiju_connector_secret', $s, false );
				delete_option( 'kiju_connector_secret_prev' );
				$aviso = 'conectado';
			} else {
				$aviso = 'codigo_malo';
			}
		} elseif ( 'desconectar' === $que ) {
			Kiju2_Alta::desconectar();
			$aviso = 'desconectado';
		} elseif ( 'ajustes' === $que ) {
			$si = isset( $_POST['grupos'] ) && is_array( $_POST['grupos'] ) ? array_map( 'sanitize_key', wp_unslash( $_POST['grupos'] ) ) : array();
			update_option( 'kiju_connector_apagados', array_values( array_diff( array_keys( Kiju2_Alta::GRUPOS ), $si ) ), false );
			update_option( 'kiju_connector_encendidos', array_values( array_intersect( Kiju2_Alta::NACEN_APAGADOS, $si ) ), false );
			update_option( 'kiju_connector_read_only', ! empty( $_POST['solo_lectura'] ) );
			update_option( 'kiju_connector_autoactualizar', empty( $_POST['autoactualizar'] ) ? 0 : 1, false );
		}
		wp_safe_redirect( self::url( $aviso ) );
		exit;
	}

	private static function formulario( $que ) {
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '"><input type="hidden" name="action" value="kiju_connector" /><input type="hidden" name="que" value="' . esc_attr( $que ) . '" />';
		wp_nonce_field( 'kiju_connector' );
	}

	public static function page() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$hay     = 64 === strlen( (string) get_option( 'kiju_connector_secret', '' ) ) && '' !== (string) get_option( 'kiju_connector_key_id', '' );
		$origen  = (string) get_option( 'kiju_connector_origen', '' );
		$visto   = intval( get_option( 'kiju_connector_visto', 0 ) );
		$usuario = get_user_by( 'id', intval( get_option( 'kiju_connector_user', 0 ) ) );
		$avisos  = array(
			'guardado'     => array( 'success', 'Ajustes guardados.' ),
			'conectado'    => array( 'success', 'Código guardado. Vuelve a Brain y pulsa «Comprobar la conexión».' ),
			'desconectado' => array( 'success', 'Desconectado: Brain ya no puede entrar en esta web.' ),
			'codigo_malo'  => array( 'error', 'El código no es válido. Cópialo entero desde Brain: empieza por kiju2_.' ),
		);
		$aviso   = isset( $_GET['aviso'] ) ? sanitize_key( $_GET['aviso'] ) : ''; // phpcs:ignore WordPress.Security.NonceVerification
		$apag    = Kiju2_Alta::apagados();
		?>
		<div class="wrap">
			<h1>Kijutech</h1>
			<?php if ( isset( $avisos[ $aviso ] ) ) : ?>
				<div class="notice notice-<?php echo esc_attr( $avisos[ $aviso ][0] ); ?> is-dismissible"><p><?php echo esc_html( $avisos[ $aviso ][1] ); ?></p></div>
			<?php endif; ?>
			<h2>Conexión</h2>
			<p>
				<?php if ( ! $hay ) : ?>
					<strong>Sin conectar.</strong> Copia el código de conexión de esta web en Brain y pégalo aquí.
				<?php elseif ( ! $visto ) : ?>
					<strong>Código guardado.</strong> Brain todavía no ha llamado: pulsa allí «Comprobar la conexión».
				<?php else : ?>
					<strong>Conectada<?php echo '' !== $origen ? ' con ' . esc_html( $origen ) : ''; ?>.</strong> Última llamada hace <?php echo esc_html( human_time_diff( $visto ) ); ?>.
				<?php endif; ?>
			</p>
			<?php if ( ! $usuario ) : ?>
				<p><strong>Falta el usuario del conector.</strong> Desactiva y vuelve a activar el plugin para crearlo.</p>
			<?php endif; ?>
			<?php self::formulario( 'conectar' ); ?>
				<p><label for="kiju_codigo"><strong>Código de conexión</strong></label><br />
				<input id="kiju_codigo" name="codigo" type="password" class="large-text" style="max-width:50em" autocomplete="off" required placeholder="kiju2_…" /></p>
				<?php submit_button( $hay ? 'Cambiar el código' : 'Conectar', $hay ? 'secondary' : 'primary', 'submit', false ); ?>
			</form>
			<?php if ( $hay && '' === $origen ) : ?>
				<details style="margin-top:1em"><summary>Clave y secreto antiguos</summary>
				<?php self::formulario( 'antiguo' ); ?>
					<p><label>Clave<br /><input name="clave" type="text" class="regular-text" value="<?php echo esc_attr( get_option( 'kiju_connector_key_id', '' ) ); ?>" /></label></p>
					<p><label>Secreto<br /><input name="secreto" type="password" class="regular-text" autocomplete="new-password" placeholder="Guardado" /></label></p>
					<?php submit_button( 'Cambiar', 'secondary', 'submit', false ); ?>
				</form></details>
			<?php endif; ?>
			<?php if ( $hay ) : ?>
				<?php self::formulario( 'desconectar' ); ?><p><button type="submit" class="button-link button-link-delete" onclick="return confirm('¿Desconectar esta web de Brain?');">Desconectar</button></p></form>
			<?php endif; ?>

			<h2>Qué puede hacer Brain en esta web</h2>
			<?php self::formulario( 'ajustes' ); ?>
				<fieldset>
				<p><label><input name="solo_lectura" type="checkbox" value="1" <?php checked( (bool) get_option( 'kiju_connector_read_only', false ) ); ?> /> <strong>Solo lectura</strong>: puede leer, pero no cambiar nada</label></p>
				<?php foreach ( Kiju2_Alta::GRUPOS as $g => $d ) : ?>
					<p><label><input name="grupos[]" type="checkbox" value="<?php echo esc_attr( $g ); ?>" <?php checked( ! in_array( $g, $apag, true ) ); ?> /> <?php echo esc_html( $d[0] ); ?></label></p>
				<?php endforeach; ?>
				<p><label><input name="autoactualizar" type="checkbox" value="1" <?php checked( (bool) get_option( 'kiju_connector_autoactualizar', true ) ); ?> /> Actualizar este plugin automáticamente</label></p>
				</fieldset>
				<?php submit_button( 'Guardar' ); ?>
			</form>

			<h2>Últimas operaciones</h2>
			<table class="widefat striped"><thead><tr><th>Fecha (UTC)</th><th>Operación</th><th>Contenido</th><th>Estado</th></tr></thead><tbody>
			<?php $filas = Kiju_Connector_Log::recent( 30 ); ?>
			<?php foreach ( $filas as $row ) : ?>
				<tr><td><?php echo esc_html( $row['created_at'] ); ?></td><td><?php echo esc_html( $row['operation'] ); ?></td><td>
				<?php if ( intval( $row['post_id'] ) ) : ?>
					<a href="<?php echo esc_url( (string) get_permalink( intval( $row['post_id'] ) ) ); ?>"><?php echo esc_html( get_the_title( intval( $row['post_id'] ) ) ); ?></a>
				<?php else : ?>
					—
				<?php endif; ?>
				</td><td><?php echo esc_html( $row['status'] ); ?><?php $motivo = Kiju_Connector_Log::motivo( $row['detail'] ); ?><?php if ( $motivo ) : ?> <code><?php echo esc_html( $motivo ); ?></code><?php endif; ?></td></tr>
			<?php endforeach; ?>
			<?php if ( ! $filas ) : ?>
				<tr><td colspan="4">Todavía no hay ninguna.</td></tr>
			<?php endif; ?>
			</tbody></table>
		</div>
		<?php
	}
}
