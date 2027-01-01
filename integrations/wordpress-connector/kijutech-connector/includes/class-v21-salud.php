<?php
/**
 * /salud: versiones, copias, correo, formularios y avisos de la web. Nunca claves, correos completos ni nombres de usuario.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Salud {
	/** Carpeta del plugin → nombre que se cuenta. */
	const COPIAS  = array( 'updraftplus' => 'UpdraftPlus', 'backwpup' => 'BackWPup', 'duplicator' => 'Duplicator', 'duplicator-pro' => 'Duplicator Pro', 'all-in-one-wp-migration' => 'All-in-One WP Migration', 'wpvivid-backuprestore' => 'WPvivid', 'backup-backup' => 'Backup Migration', 'backupbuddy' => 'Solid Backups', 'blogvault-real-time-backup' => 'BlogVault', 'jetpack-backup' => 'Jetpack VaultPress Backup', 'wp-staging' => 'WP Staging' );
	const CORREO  = array( 'wp-mail-smtp' => 'WP Mail SMTP', 'wp-mail-smtp-pro' => 'WP Mail SMTP Pro', 'fluent-smtp' => 'FluentSMTP', 'post-smtp' => 'Post SMTP', 'easy-wp-smtp' => 'Easy WP SMTP', 'smtp-mailer' => 'SMTP Mailer', 'wp-ses' => 'WP Offload SES', 'mailgun' => 'Mailgun', 'sendgrid-email-delivery-simplified' => 'SendGrid', 'mailin' => 'Brevo', 'site-mailer' => 'Site Mailer', 'suremails' => 'SureMail' );
	const COOKIES = array( 'complianz-gdpr' => 'Complianz', 'complianz-gdpr-premium' => 'Complianz Premium', 'cookie-law-info' => 'CookieYes', 'cookiebot' => 'Cookiebot', 'cookie-notice' => 'Cookie Notice', 'iubenda-cookie-law-solution' => 'iubenda', 'real-cookie-banner' => 'Real Cookie Banner', 'real-cookie-banner-pro' => 'Real Cookie Banner Pro', 'borlabs-cookie' => 'Borlabs Cookie', 'gdpr-cookie-compliance' => 'GDPR Cookie Compliance', 'uk-cookie-consent' => 'Termly', 'cookieadmin' => 'CookieAdmin', 'pressidium-cookie-consent' => 'Pressidium Cookie Consent' );

	private static function cual( $lista ) {
		foreach ( (array) get_option( 'active_plugins', array() ) as $p ) {
			$d = dirname( (string) $p );
			if ( isset( $lista[ $d ] ) ) {
				return $lista[ $d ];
			}
		}
		return null;
	}

	private static function fecha( $t ) {
		return $t ? gmdate( 'Y-m-d\TH:i:s\Z', intval( $t ) ) : null;
	}

	public static function leer() {
		require_once ABSPATH . 'wp-admin/includes/plugin.php';
		require_once ABSPATH . 'wp-admin/includes/update.php';
		ob_start();
		try {
			// Solo preguntan a wordpress.org si lo que hay tiene más de 12 horas.
			wp_version_check();
			wp_update_plugins();
			wp_update_themes();
		} catch ( \Throwable $e ) {
			unset( $e ); // Sin esa respuesta se cuenta lo último que se supo.
		}
		ob_end_clean();
		$nucleo = get_site_transient( 'update_core' );
		$sube   = null;
		foreach ( isset( $nucleo->updates ) ? (array) $nucleo->updates : array() as $u ) {
			if ( isset( $u->response, $u->current ) && 'upgrade' === $u->response && version_compare( $u->current, get_bloginfo( 'version' ), '>' ) ) {
				$sube = $u->current;
				break;
			}
		}
		$cron     = 0;
		foreach ( (array) _get_cron_array() as $t => $x ) {
			$cron += is_array( $x ) && intval( $t ) < time() - 600 ? array_sum( array_map( 'count', $x ) ) : 0;
		}
		$updraft = get_option( 'updraft_last_backup' );
		$libre   = function_exists( 'disk_free_space' ) ? @disk_free_space( ABSPATH ) : false; // phpcs:ignore WordPress.PHP.NoSilencedErrors
		$admins  = new WP_User_Query( array( 'role' => 'administrator', 'fields' => 'ID', 'number' => 1, 'count_total' => true ) );
		return array(
			'wp'                 => array( 'version' => get_bloginfo( 'version' ), 'disponible' => $sube ),
			'php'                => PHP_VERSION,
			'plugins'            => self::plugins(),
			'temas'              => self::temas(),
			'copias'             => array( 'plugin' => self::cual( self::COPIAS ), 'ultima' => self::fecha( is_array( $updraft ) && isset( $updraft['backup_time'] ) ? $updraft['backup_time'] : 0 ), 'propias' => Kiju2_Copias::resumen() ),
			'correo'             => array( 'plugin_smtp' => self::cual( self::CORREO ) ) + Kiju2_Correo::leer(),
			'formularios'        => self::formularios(),
			'cookies'            => array( 'plugin' => self::cual( self::COOKIES ) ),
			'cache'              => Kiju_Connector_Cache::detected(),
			'disco_mb'           => false === $libre ? null : intval( $libre / MB_IN_BYTES ),
			'depuracion_visible' => defined( 'WP_DEBUG' ) && WP_DEBUG && ( ! defined( 'WP_DEBUG_DISPLAY' ) || (bool) WP_DEBUG_DISPLAY ),
			'usuarios_admin'     => intval( $admins->get_total() ),
			'indexable'          => (bool) get_option( 'blog_public' ),
			'tareas_atrasadas'   => $cron,
			'comprobado'         => self::fecha( ( $t = get_site_transient( 'update_plugins' ) ) && isset( $t->last_checked ) ? $t->last_checked : 0 ),
		);
	}

	private static function plugins() {
		$t   = get_site_transient( 'update_plugins' );
		$out = array();
		foreach ( get_plugins() as $a => $p ) {
			$o = isset( $t->response[ $a ] ) ? (object) $t->response[ $a ] : null;
			$o = $o && ! empty( $o->new_version ) && version_compare( $o->new_version, $p['Version'], '>' ) ? $o : null;
			// Lo que pide la versión nueva, si la hay: es lo que decide si se puede actualizar.
			$out[] = array(
				'archivo'       => $a,
				'nombre'        => Kiju2_Html::plano( $p['Name'] ),
				'version'       => $p['Version'],
				'disponible'    => $o ? (string) $o->new_version : null,
				'activo'        => is_plugin_active( $a ),
				'wp_requerido'  => $o && ! empty( $o->requires ) ? (string) $o->requires : ( $p['RequiresWP'] ? $p['RequiresWP'] : null ),
				'php_requerido' => $o && ! empty( $o->requires_php ) ? (string) $o->requires_php : ( $p['RequiresPHP'] ? $p['RequiresPHP'] : null ),
			);
		}
		return $out;
	}

	private static function temas() {
		$t   = get_site_transient( 'update_themes' );
		$out = array();
		foreach ( wp_get_themes() as $c => $x ) {
			$n     = isset( $t->response[ $c ]['new_version'] ) && version_compare( $t->response[ $c ]['new_version'], $x->get( 'Version' ), '>' ) ? (string) $t->response[ $c ]['new_version'] : null;
			$out[] = array( 'carpeta' => (string) $c, 'nombre' => Kiju2_Html::plano( $x->get( 'Name' ) ), 'version' => (string) $x->get( 'Version' ), 'disponible' => $n, 'activo' => get_stylesheet() === $c || get_template() === $c );
		}
		return $out;
	}

	// --- Formularios ---------------------------------------------------------------------------------------------------------------

	/** «info@dominio.com» → «i…@dominio.com». Varios, separados por comas. */
	private static function ocultar( $texto ) {
		$texto = str_replace( array( '{admin_email}', '[_site_admin_email]', '{wp.admin_email}' ), (string) get_option( 'admin_email' ), (string) $texto );
		if ( ! preg_match_all( '~([^\s,;<>"\'@]+)@([A-Za-z0-9.-]+)~', $texto, $m, PREG_SET_ORDER ) ) {
			return null;
		}
		$out = array();
		foreach ( $m as $c ) {
			$out[] = ( function_exists( 'mb_substr' ) ? mb_substr( $c[1], 0, 1, 'UTF-8' ) : substr( $c[1], 0, 1 ) ) . "…@{$c[2]}";
		}
		return implode( ', ', array_unique( $out ) );
	}

	/** A quién avisa. «fijo»: a una dirección. «dinamico»: según lo que se rellene. «vacio»: debería avisar y no dice a quién. «no_avisa»: solo guarda o lo manda a otro sitio. */
	private static function destino( $avisos ) {
		$lleno = false;
		foreach ( $avisos as $a ) {
			if ( null !== self::ocultar( $a ) ) {
				return 'fijo';
			}
			$lleno = $lleno || '' !== trim( (string) $a );
		}
		return $avisos ? ( $lleno ? 'dinamico' : 'vacio' ) : 'no_avisa';
	}

	private static function formularios() {
		$out = array();
		foreach ( array( 'cf7', 'wpforms', 'gravity', 'fluent', 'en_paginas' ) as $f ) {
			try {
				$out = array_merge( $out, self::$f() );
			} catch ( \Throwable $e ) {
				unset( $e ); // Un plugin que ha cambiado por dentro no deja sin respuesta a los demás.
			}
		}
		return $out;
	}

	private static function campo( $tipo, $nombre, $obligatorio ) {
		return array( 'tipo' => (string) $tipo, 'nombre' => Kiju2_Html::plano( (string) $nombre ), 'obligatorio' => (bool) $obligatorio );
	}

	/** Direcciones publicadas cuyo contenido cumple la expresión (hasta 20). $busca acota la consulta. */
	private static function paginas( $busca, $re ) {
		global $wpdb;
		$tipos = "'" . implode( "','", array_map( 'esc_sql', Kiju2_Objeto::tipos() ) ) . "'";
		$l     = '%' . $wpdb->esc_like( $busca ) . '%';
		$out   = array();
		foreach ( $wpdb->get_results( $wpdb->prepare( "SELECT p.ID, CONCAT(p.post_content, ' ', COALESCE(m.meta_value,'')) AS t FROM {$wpdb->posts} p LEFT JOIN {$wpdb->postmeta} m ON m.post_id = p.ID AND m.meta_key = '_elementor_data' WHERE p.post_status = 'publish' AND p.post_type IN ({$tipos}) AND (p.post_content LIKE %s OR m.meta_value LIKE %s) LIMIT 300", $l, $l ) ) as $f ) { // phpcs:ignore
			if ( preg_match( $re, str_replace( array( '\"', '\/' ), array( '"', '/' ), $f->t ) ) ) {
				$out[ $f->ID ] = (string) get_permalink( intval( $f->ID ) );
			}
		}
		return array_slice( array_values( $out ), 0, 20 );
	}

	private static function cf7() {
		$out = array();
		foreach ( defined( 'WPCF7_VERSION' ) ? get_posts( array( 'post_type' => 'wpcf7_contact_form', 'numberposts' => 50, 'post_status' => 'publish' ) ) : array() as $p ) {
			$campos = array();
			preg_match_all( '~\[([a-z]+)(\*?)\s+([A-Za-z][\w-]*)~', (string) get_post_meta( $p->ID, '_form', true ), $m, PREG_SET_ORDER );
			foreach ( $m as $c ) {
				if ( 'submit' !== $c[1] ) {
					$campos[] = self::campo( $c[1], $c[3], $c[2] );
				}
			}
			$mail  = (array) get_post_meta( $p->ID, '_mail', true );
			$hash  = substr( (string) get_post_meta( $p->ID, '_hash', true ), 0, 7 );
			$para  = preg_match( '~^\s*(skip_mail|demo_mode)\s*:\s*(on|true|1)~mi', (string) get_post_meta( $p->ID, '_additional_settings', true ) ) ? array() : array( isset( $mail['recipient'] ) ? $mail['recipient'] : '' );
			$out[] = array( 'plugin' => 'Contact Form 7', 'id' => (string) $p->ID, 'nombre' => Kiju2_Html::plano( $p->post_title ), 'campos' => $campos, 'destino_oculto' => self::ocultar( isset( $mail['recipient'] ) ? $mail['recipient'] : '' ), 'destino' => self::destino( $para ), 'paginas' => self::paginas( 'contact-form-7', '~\[contact-form-7[^\]]*\bid="?(' . $p->ID . ( '' !== $hash ? '|' . preg_quote( $hash, '~' ) : '' ) . ')\w*"?|contact-form-selector\s+\{[^}]*"id":' . $p->ID . '\b~' ) );
		}
		return $out;
	}

	private static function wpforms() {
		$out = array();
		foreach ( defined( 'WPFORMS_VERSION' ) ? get_posts( array( 'post_type' => 'wpforms', 'numberposts' => 50, 'post_status' => 'publish' ) ) : array() as $p ) {
			$d      = json_decode( $p->post_content, true );
			$campos = array();
			foreach ( isset( $d['fields'] ) ? (array) $d['fields'] : array() as $c ) {
				$campos[] = self::campo( isset( $c['type'] ) ? $c['type'] : '', isset( $c['label'] ) ? $c['label'] : '', ! empty( $c['required'] ) );
			}
			$a     = isset( $d['settings']['notifications'] ) ? array_column( (array) $d['settings']['notifications'], 'email' ) : array();
			$a     = isset( $d['settings']['notification_enable'] ) && ! $d['settings']['notification_enable'] ? array() : $a;
			$out[] = array( 'plugin' => 'WPForms', 'id' => (string) $p->ID, 'nombre' => Kiju2_Html::plano( $p->post_title ), 'campos' => $campos, 'destino_oculto' => self::ocultar( implode( ',', $a ) ), 'destino' => self::destino( $a ), 'paginas' => self::paginas( 'wpforms', '~\[wpforms[^\]]*\bid="?' . $p->ID . '\b|wp:wpforms/form-selector\s+\{[^}]*"formId":"?' . $p->ID . '\b|"form_id":"?' . $p->ID . '\b~' ) );
		}
		return $out;
	}

	private static function gravity() {
		$out = array();
		foreach ( class_exists( 'GFAPI' ) ? (array) GFAPI::get_forms() : array() as $f ) {
			$campos = array();
			foreach ( (array) $f['fields'] as $c ) {
				$campos[] = self::campo( $c->type, $c->label, $c->isRequired ); // phpcs:ignore WordPress.NamingConventions
			}
			$a = array();
			foreach ( (array) $f['notifications'] as $x ) {
				if ( ! isset( $x['isActive'] ) || $x['isActive'] ) {
					$a[] = isset( $x['toType'] ) && 'email' !== $x['toType'] ? 'campo' : ( isset( $x['to'] ) && is_string( $x['to'] ) ? $x['to'] : '' );
				}
			}
			$out[] = array( 'plugin' => 'Gravity Forms', 'id' => (string) $f['id'], 'nombre' => Kiju2_Html::plano( $f['title'] ), 'campos' => $campos, 'destino_oculto' => self::ocultar( implode( ',', $a ) ), 'destino' => self::destino( $a ), 'paginas' => self::paginas( 'gravityform', '~\[gravityforms?[^\]]*\bid="?' . intval( $f['id'] ) . '\b|wp:gravityforms/form\s+\{[^}]*"formId":"?' . intval( $f['id'] ) . '\b~' ) );
		}
		return $out;
	}

	private static function fluent() {
		global $wpdb;
		$out = array();
		foreach ( defined( 'FLUENTFORM' ) || defined( 'FLUENTFORM_VERSION' ) ? $wpdb->get_results( "SELECT id, title, form_fields FROM {$wpdb->prefix}fluentform_forms WHERE status = 'published' LIMIT 50" ) : array() as $f ) {
			$campos = array();
			$d      = json_decode( (string) $f->form_fields, true );
			foreach ( isset( $d['fields'] ) ? (array) $d['fields'] : array() as $c ) {
				$campos[] = self::campo( isset( $c['element'] ) ? $c['element'] : '', isset( $c['settings']['label'] ) ? $c['settings']['label'] : '', ! empty( $c['settings']['validation_rules']['required']['value'] ) );
			}
			$a = array();
			foreach ( $wpdb->get_col( $wpdb->prepare( "SELECT value FROM {$wpdb->prefix}fluentform_form_meta WHERE form_id = %d AND meta_key = 'notifications' LIMIT 20", $f->id ) ) as $n ) {
				$n = json_decode( (string) $n, true );
				if ( ! empty( $n['enabled'] ) ) {
					$a[] = isset( $n['sendTo']['type'] ) && 'email' !== $n['sendTo']['type'] ? 'campo' : ( isset( $n['sendTo']['email'] ) ? (string) $n['sendTo']['email'] : '' );
				}
			}
			$out[] = array( 'plugin' => 'Fluent Forms', 'id' => (string) $f->id, 'nombre' => Kiju2_Html::plano( $f->title ), 'campos' => $campos, 'destino_oculto' => self::ocultar( implode( ',', $a ) ), 'destino' => self::destino( $a ), 'paginas' => self::paginas( 'fluentform', '~\[fluentform[^\]]*\bid="?' . intval( $f->id ) . '\b|"formId":"?' . intval( $f->id ) . '\b~' ) );
		}
		return $out;
	}

	/** Formularios que viven dentro de la página: Elementor Pro y Divi. */
	private static function en_paginas() {
		global $wpdb;
		$out = array();
		foreach ( $wpdb->get_results( "SELECT p.ID, m.meta_value AS t FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key = '_elementor_data' AND p.post_status = 'publish' AND m.meta_value LIKE '%\"widgetType\":\"form\"%' LIMIT 50" ) as $f ) {
			$pila = (array) json_decode( $f->t, true );
			while ( $pila ) {
				$e = array_pop( $pila );
				if ( ! is_array( $e ) ) {
					continue;
				}
				foreach ( isset( $e['elements'] ) ? (array) $e['elements'] : array() as $h ) {
					$pila[] = $h;
				}
				if ( isset( $e['widgetType'] ) && 'form' === $e['widgetType'] ) {
					$s      = isset( $e['settings'] ) ? (array) $e['settings'] : array();
					$campos = array();
					foreach ( isset( $s['form_fields'] ) ? (array) $s['form_fields'] : array() as $c ) {
						$campos[] = self::campo( isset( $c['field_type'] ) ? $c['field_type'] : 'text', isset( $c['field_label'] ) ? $c['field_label'] : '', ! empty( $c['required'] ) );
					}
					// Sin tocar, Elementor escribe a la dirección del administrador.
					$a     = ! isset( $s['submit_actions'] ) || in_array( 'email', (array) $s['submit_actions'], true ) ? array( isset( $s['email_to'] ) ? $s['email_to'] : '{admin_email}' ) : array();
					$out[] = array( 'plugin' => 'Elementor', 'id' => (string) $e['id'], 'nombre' => Kiju2_Html::plano( isset( $s['form_name'] ) ? $s['form_name'] : '' ), 'campos' => $campos, 'destino_oculto' => self::ocultar( implode( ',', $a ) ), 'destino' => self::destino( $a ), 'paginas' => array( (string) get_permalink( intval( $f->ID ) ) ) );
				}
			}
		}
		foreach ( $wpdb->get_results( "SELECT ID, post_content AS t FROM {$wpdb->posts} WHERE post_status = 'publish' AND post_content LIKE '%[et\\_pb\\_contact\\_form %' LIMIT 50" ) as $f ) {
			preg_match_all( '~\[et_pb_contact_form ([^\]]*)\](.*?)\[/et_pb_contact_form\]~s', $f->t, $m, PREG_SET_ORDER );
			foreach ( $m as $i => $c ) {
				$a      = (array) shortcode_parse_atts( $c[1] );
				$campos = array();
				preg_match_all( '~\[et_pb_contact_field ([^\]]*)\]~', $c[2], $cs );
				foreach ( $cs[1] as $x ) {
					$x        = (array) shortcode_parse_atts( $x );
					$campos[] = self::campo( isset( $x['field_type'] ) ? $x['field_type'] : 'input', isset( $x['field_title'] ) ? $x['field_title'] : '', ! isset( $x['required_mark'] ) || 'off' !== $x['required_mark'] );
				}
				$out[] = array( 'plugin' => 'Divi', 'id' => $f->ID . '-' . $i, 'nombre' => Kiju2_Html::plano( isset( $a['title'] ) ? $a['title'] : '' ), 'campos' => $campos, 'destino_oculto' => self::ocultar( empty( $a['email'] ) ? '{admin_email}' : $a['email'] ), 'destino' => self::destino( array( empty( $a['email'] ) ? '{admin_email}' : $a['email'] ) ), 'paginas' => array( (string) get_permalink( intval( $f->ID ) ) ) );
			}
		}
		return $out;
	}
}
