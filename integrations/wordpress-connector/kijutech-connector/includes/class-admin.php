<?php
/**
 * Ajustes → Kijutech Connector (solo administradores): clave, secreto, usuario del conector y modo solo lectura.
 * El secreto se pega desde la herramienta (se enseña una sola vez allí) y no se vuelve a mostrar aquí.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju_Connector_Admin {
	public static function menu() {
		add_options_page( 'Kijutech Connector', 'Kijutech Connector', 'manage_options', 'kijutech-connector', array( __CLASS__, 'page' ) );
	}

	public static function register_settings() {
		register_setting( 'kiju_connector', 'kiju_connector_key_id', array( 'type' => 'string', 'sanitize_callback' => array( __CLASS__, 'clean_key' ) ) );
		register_setting( 'kiju_connector', 'kiju_connector_secret', array( 'type' => 'string', 'sanitize_callback' => array( __CLASS__, 'clean_secret' ) ) );
		register_setting( 'kiju_connector', 'kiju_connector_user', array( 'type' => 'integer', 'sanitize_callback' => 'absint' ) );
		register_setting( 'kiju_connector', 'kiju_connector_read_only', array( 'type' => 'boolean', 'sanitize_callback' => 'rest_sanitize_boolean' ) );
	}

	public static function clean_key( $v ) {
		$v = trim( (string) $v );
		return preg_match( '/^kiju_[0-9a-f]{16}$/', $v ) ? $v : get_option( 'kiju_connector_key_id', '' );
	}

	/** Vacío = no cambiar el secreto guardado. */
	public static function clean_secret( $v ) {
		$v = trim( (string) $v );
		return preg_match( '/^[0-9a-f]{64}$/', $v ) ? $v : get_option( 'kiju_connector_secret', '' );
	}

	public static function page() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$users = get_users( array( 'role' => KIJU_CONNECTOR_ROLE, 'fields' => array( 'ID', 'user_login' ) ) );
		$has   = strlen( (string) get_option( 'kiju_connector_secret', '' ) ) === 64;
		?>
		<div class="wrap">
			<h1>Kijutech Connector</h1>
			<p>Pega aquí la clave y el secreto que da la herramienta de Kijutech (Clientes → Webs gestionadas → la web → «Generar clave del conector»). Crea antes un usuario propio con el rol <strong>Kijutech Connector</strong> (solo ese rol) y elígelo abajo.</p>
			<form method="post" action="options.php">
				<?php settings_fields( 'kiju_connector' ); ?>
				<table class="form-table" role="presentation">
					<tr><th scope="row"><label for="kiju_key">Clave</label></th><td><input id="kiju_key" name="kiju_connector_key_id" type="text" class="regular-text" value="<?php echo esc_attr( get_option( 'kiju_connector_key_id', '' ) ); ?>" placeholder="kiju_…" /></td></tr>
					<tr><th scope="row"><label for="kiju_secret">Secreto</label></th><td><input id="kiju_secret" name="kiju_connector_secret" type="password" class="regular-text" value="" autocomplete="new-password" placeholder="<?php echo $has ? esc_attr( 'Guardado (déjalo vacío para no cambiarlo)' ) : ''; ?>" /></td></tr>
					<tr><th scope="row"><label for="kiju_user">Usuario del conector</label></th><td><select id="kiju_user" name="kiju_connector_user"><option value="0">—</option>
						<?php foreach ( $users as $u ) : ?>
							<option value="<?php echo esc_attr( $u->ID ); ?>" <?php selected( intval( get_option( 'kiju_connector_user', 0 ) ), intval( $u->ID ) ); ?>><?php echo esc_html( $u->user_login ); ?></option>
						<?php endforeach; ?>
					</select></td></tr>
					<tr><th scope="row">Solo lectura</th><td><label><input name="kiju_connector_read_only" type="checkbox" value="1" <?php checked( (bool) get_option( 'kiju_connector_read_only', false ) ); ?> /> La herramienta puede leer el esquema pero no cambiar nada</label></td></tr>
				</table>
				<?php submit_button( 'Guardar' ); ?>
			</form>
			<h2>Últimas operaciones</h2>
			<table class="widefat striped"><thead><tr><th>Fecha (UTC)</th><th>Operación</th><th>Página</th><th>Estado</th></tr></thead><tbody>
			<?php foreach ( Kiju_Connector_Log::recent( 30 ) as $row ) : ?>
				<tr><td><?php echo esc_html( $row['created_at'] ); ?></td><td><?php echo esc_html( $row['operation'] ); ?></td><td><?php echo esc_html( $row['post_id'] ); ?></td><td><?php echo esc_html( $row['status'] ); ?></td></tr>
			<?php endforeach; ?>
			</tbody></table>
		</div>
		<?php
	}
}
