<?php
/**
 * «medicion.contactos»: apunta en dataLayer los toques en teléfono, correo y WhatsApp y los formularios enviados. Solo dice
 * de qué tipo es el contacto: nunca el número, el correo ni lo que se ha escrito.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Medicion {
	const OPCION = 'kiju_connector_medicion';

	public static function activo() {
		$todas = wp_load_alloptions(); // Preguntar por una opción que no existe costaría una consulta en cada visita.
		return isset( $todas[ self::OPCION ] ) && '1' === $todas[ self::OPCION ];
	}

	private static function fresco() {
		wp_cache_delete( self::OPCION, 'options' );
		wp_cache_delete( 'alloptions', 'options' );
		wp_cache_delete( 'notoptions', 'options' );
		return self::activo();
	}

	private static function hash( $si ) {
		return Kiju2_Html::hash( 'medicion:' . ( $si ? '1' : '0' ) );
	}

	public static function leer() {
		$si = self::activo();
		return array( 'activo' => $si, 'hash' => self::hash( $si ) );
	}

	public static function planificar( $obj, $op ) {
		if ( 'web' !== $obj['tipo'] || ! isset( $op['activo'] ) || ! is_bool( $op['activo'] ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'La medición es de toda la web (sin objeto) y «activo» es verdadero o falso.' );
		}
		$si = self::fresco();
		Kiju2_Textos::pedir_hash( $op, self::hash( $si ) );
		if ( $si === $op['activo'] ) {
			throw new Kiju2_Error( 'kiju_valor', 'La medición ya está así.' );
		}
		return array( 'antes' => $si, 'despues' => $op['activo'], 'mas' => array( 'clase' => __CLASS__, 'antes' => $si, 'despues' => $op['activo'] ) );
	}

	public static function poner( $obj, $d, $sentido ) {
		$si = 'ida' === $sentido ? $d['despues'] : $d['antes'];
		if ( $si ) {
			update_option( self::OPCION, '1', true );
		} else {
			delete_option( self::OPCION );
		}
		if ( self::fresco() !== $si ) {
			throw new Kiju2_Error( 'kiju_guardado_distinto', 'La web no ha guardado el ajuste de medición.', array(), self::OPCION );
		}
	}

	public static function estado( $obj, $d ) {
		return self::fresco() === $d['despues'] ? 'vigente' : 'original';
	}

	// --- En la página ----------------------------------------------------------------------------------------------------------

	/**
	 * Gravity Forms valida en el servidor y puede acabar en un mensaje, en otra página o en un marco: solo aquí se sabe que el
	 * envío ha valido. Se avisa a la página siguiente con una cookie de dos minutos que solo dice «hubo un envío».
	 */
	public static function gravity( $envio ) {
		if ( self::activo() && ! headers_sent() && ! ( isset( $envio['status'] ) && 'spam' === $envio['status'] ) ) {
			setcookie( 'kiju_contacto', '1', array( 'expires' => time() + 120, 'path' => '/', 'secure' => is_ssl(), 'samesite' => 'Lax' ) );
		}
	}

	/**
	 * Los formularios que se envían sin cambiar de página avisan con su propio evento cuando de verdad se han enviado; en los
	 * demás cuenta el envío normal del navegador. Quedan fuera la búsqueda, el acceso, los comentarios y el carrito.
	 */
	public static function pintar() {
		if ( is_admin() || is_customize_preview() || ! self::activo() ) {
			return;
		}
		echo '<script id="kijutech-medicion">' . <<<'JS'
(function(w,d){
w.dataLayer=w.dataLayer||[];
var ult={};
function apunta(t){var n=Date.now();if(ult[t]&&n-ult[t]<1000)return;ult[t]=n;w.dataLayer.push({event:'kiju_contacto',tipo:t});}
d.addEventListener('click',function(e){
var a=e.target&&e.target.closest?e.target.closest('a[href]'):null;if(!a)return;
var h=a.getAttribute('href').trim().toLowerCase();
if(h.indexOf('tel:')===0)apunta('telefono');
else if(h.indexOf('mailto:')===0)apunta('correo');
else if(/^(whatsapp:|(https?:)?\/\/(wa\.me|(api|web|www)\.whatsapp\.com|whatsapp\.com)\/)/.test(h))apunta('whatsapp');
},true);
var f=function(){apunta('formulario');};
['wpcf7mailsent','forminator:form:submit:success','fluentform_submission_success'].forEach(function(n){d.addEventListener(n,f);});
var propios='.wpcf7-form,.elementor-form,.wpforms-ajax-form,.forminator-custom-form,.frm-fluent-form,.nf-form-cont form,.gform_wrapper form';
d.addEventListener('submit',function(e){
var x=e.target;if(!x||!x.matches)return;
if(x.matches('.et_pb_contact_form')){setTimeout(function(){if(!x.querySelector('.et_contact_error'))f();},50);return;}
if(e.defaultPrevented)return;
if(x.matches(propios)||(x.getAttribute('method')||'get').toLowerCase()!=='post'||x.querySelector('input[type=password]'))return;
if(x.matches('[role=search],.cart,.woocommerce-cart-form,.checkout,#commentform,.post-password-form'))return;
f();
});
function g(){if(/(^|; )kiju_contacto=1/.test(d.cookie)){d.cookie='kiju_contacto=; path=/; max-age=0';f();}}
g();
function jq(){var $=w.jQuery;if(!$)return;$(d).on('submit_success',f).on('wpformsAjaxSubmitSuccess',f).on('gform_confirmation_loaded',g).on('nfFormSubmitResponse',f);}
if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',jq);else jq();
})(window,document);
JS
		. "</script>\n";
	}
}
