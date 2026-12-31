<?php
/**
 * El contenido editable de una entrada como un conjunto de campos de texto: «c» (post_content) en el editor clásico,
 * Gutenberg y Divi 4; «el:<id>:<campo>» en Elementor (también dentro de repetidores: «el:<id>:tabs.0.tab_content»).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Documento {
	/** Widgets cuyo contenido no es texto de la página. */
	const WIDGETS_FUERA = array( 'html', 'shortcode', 'code-highlight', 'menu-anchor', 'global', 'template', 'nav-menu', 'form', 'google_maps', 'sidebar' );
	/** Ajustes de texto llano que se ven en la página. Un control de texto con otro nombre (clases, ids…) no se ofrece. */
	const TEXTOS = '~^(title|text|title_text|description|description_text|heading|sub_?heading|sub_?title|content|button_text|button|link_text|tab_title|item_title|item_text|item_description|testimonial_(content|name|job)|name|job|inner_text|alert_title|alert_description|caption|before_text|highlighted_text|after_text|rotating_text|ribbon_title|footer_additional_info|question|answer|quote|prefix_text|suffix_text|title_text_a|title_text_b|description_text_a|description_text_b)$~';
	/** De esos, los que pintan HTML y admiten un enlace dentro. */
	const TEXTOS_CON_ENLACE = '~(^|\.)(description_text|testimonial_content|alert_description|item_description)$~';
	/** Widget → ajuste del titular, ajuste de su nivel y nivel por defecto. */
	const TITULARES = array( 'heading' => array( 'title', 'header_size', 'h2' ), 'icon-box' => array( 'title_text', 'title_size', 'h3' ), 'image-box' => array( 'title_text', 'title_size', 'h3' ) );

	public $post;
	public $editor;
	public $campos = array();
	/** Por campo: modo de lectura, si es texto llano y su nivel de encabezado (Elementor). */
	public $info         = array();
	public $arbol        = null;
	public $desconocidos = array();
	/** Enlaces e imágenes de Elementor que viven en ajustes y no en texto. */
	public $controles = array();

	private $lecturas = array();

	public function __construct( $post ) {
		$this->post   = $post;
		$this->editor = Kiju2_Objeto::editor( $post );
		if ( 'elementor' === $this->editor ) {
			$this->arbol = json_decode( (string) get_post_meta( $post->ID, '_elementor_data', true ), true );
			$this->leer_elementor();
		} elseif ( in_array( $this->editor, Kiju2_Objeto::EDITORES, true ) && kiju2_utf8( $post->post_content ) ) {
			$this->campos['c'] = (string) $post->post_content;
			$this->info['c']   = array( 'modo' => isset( $post->kiju_modo ) ? $post->kiju_modo : $this->editor, 'llano' => false, 'hn' => null );
		}
	}

	public function html( $campo ) {
		if ( ! isset( $this->lecturas[ $campo ] ) ) {
			$this->lecturas[ $campo ] = $this->leer_html( $campo, $this->campos[ $campo ] );
		}
		return $this->lecturas[ $campo ];
	}

	/** Lee un texto con las reglas de ese campo (también una versión nueva que aún no está guardada). */
	public function leer_html( $campo, $texto ) {
		$i = $this->info[ $campo ];
		$h = new Kiju2_Html( $texto, $i['modo'] );
		if ( $h->roto ) {
			throw new Kiju2_Error( 'kiju_no_editable', 'No se puede leer el HTML de esta página.' );
		}
		foreach ( $h->segmentos as $k => $s ) {
			if ( $i['hn'] && null === $s['el'] ) {
				$h->segmentos[ $k ]['tipo'] = $i['hn'];
			}
			if ( $i['llano'] && ! $i['admite_a'] ) {
				$h->segmentos[ $k ]['enlazable'] = false;
			}
		}
		return $h;
	}

	// --- Elementor -------------------------------------------------------------------------------------------------------

	private function leer_elementor() {
		if ( ! is_array( $this->arbol ) || ! class_exists( '\Elementor\Plugin' ) ) {
			return;
		}
		$vistos = array();
		$this->recorrer(
			$this->arbol,
			function ( $el ) use ( &$vistos ) {
				$id = isset( $el['id'] ) ? (string) $el['id'] : '';
				if ( 'widget' !== ( isset( $el['elType'] ) ? $el['elType'] : '' ) || ! preg_match( '~^[A-Za-z0-9_-]{1,40}$~', $id ) || isset( $vistos[ $id ] ) ) {
					return;
				}
				$vistos[ $id ] = true;
				$tipo          = isset( $el['widgetType'] ) ? (string) $el['widgetType'] : '';
				$w             = \Elementor\Plugin::$instance->widgets_manager->get_widget_types( $tipo );
				if ( ! $w ) {
					$this->desconocidos[ $tipo ] = true;
				} elseif ( ! in_array( $tipo, self::WIDGETS_FUERA, true ) && ! empty( $el['settings'] ) && is_array( $el['settings'] ) ) {
					$this->ajustes( $id, $tipo, $el['settings'], (array) $w->get_controls(), '', $el['settings'] );
				}
			}
		);
	}

	private function recorrer( $els, $fn ) {
		foreach ( (array) $els as $el ) {
			if ( is_array( $el ) ) {
				$fn( $el );
				if ( ! empty( $el['elements'] ) ) {
					$this->recorrer( $el['elements'], $fn );
				}
			}
		}
	}

	private function ajustes( $id, $widget, $valores, $controles, $prefijo, $raiz ) {
		$dinamicos = isset( $valores['__dynamic__'] ) && is_array( $valores['__dynamic__'] ) ? $valores['__dynamic__'] : array();
		foreach ( $valores as $k => $v ) {
			if ( ! isset( $controles[ $k ]['type'] ) || ! empty( $dinamicos[ $k ] ) ) {
				continue;
			}
			$tipo  = $controles[ $k ]['type'];
			$ruta  = $prefijo . $k;
			$campo = "el:{$id}:{$ruta}";
			if ( is_string( $v ) && in_array( $tipo, array( 'wysiwyg', 'text', 'textarea' ), true ) ) {
				if ( '' === trim( $v ) || ! kiju2_utf8( $v ) || ( 'wysiwyg' !== $tipo && ! preg_match( self::TEXTOS, $k ) ) ) {
					continue;
				}
				$hn = null;
				if ( isset( self::TITULARES[ $widget ] ) && self::TITULARES[ $widget ][0] === $ruta ) {
					list( , $ajuste, $defecto ) = self::TITULARES[ $widget ];
					$hn                         = ! empty( $raiz[ $ajuste ] ) ? (string) $raiz[ $ajuste ] : $defecto;
					$hn                         = preg_match( '~^h[1-6]$~', $hn ) ? $hn : null;
				}
				$this->campos[ $campo ] = $v;
				$this->info[ $campo ]   = array( 'modo' => 'elementor', 'llano' => 'wysiwyg' !== $tipo, 'hn' => $hn, 'admite_a' => preg_match( self::TEXTOS_CON_ENLACE, $ruta ) && empty( $raiz['link']['url'] ), 'id' => $id, 'ruta' => $ruta, 'widget' => $widget );
			} elseif ( 'repeater' === $tipo && is_array( $v ) ) {
				$sub = array();
				foreach ( (array) ( isset( $controles[ $k ]['fields'] ) ? $controles[ $k ]['fields'] : array() ) as $n => $f ) {
					$sub[ isset( $f['name'] ) ? $f['name'] : $n ] = $f;
				}
				foreach ( $v as $i => $fila ) {
					if ( is_array( $fila ) ) {
						$this->ajustes( $id, $widget, $fila, $sub, "{$ruta}.{$i}.", $fila );
					}
				}
			} elseif ( 'url' === $tipo && is_array( $v ) && ! empty( $v['url'] ) ) {
				$this->controles[ $campo . ':a0' ] = array( 'clase' => 'enlace', 'id' => $id, 'ruta' => $ruta, 'valor' => $v, 'texto' => $this->rotulo( $valores ) );
			} elseif ( 'media' === $tipo && is_array( $v ) && ! empty( $v['url'] ) ) {
				$this->controles[ $campo . ':img0' ] = array( 'clase' => 'imagen', 'id' => $id, 'ruta' => $ruta, 'valor' => $v );
			} elseif ( 'gallery' === $tipo && is_array( $v ) ) {
				foreach ( $v as $i => $im ) {
					if ( is_array( $im ) && ! empty( $im['url'] ) ) {
						$this->controles[ "{$campo}.{$i}:img0" ] = array( 'clase' => 'imagen', 'id' => $id, 'ruta' => "{$ruta}.{$i}", 'valor' => $im );
					}
				}
			}
		}
	}

	private function rotulo( $valores ) {
		foreach ( array( 'text', 'title', 'title_text', 'button_text', 'item_title', 'link_text' ) as $k ) {
			if ( ! empty( $valores[ $k ] ) && is_string( $valores[ $k ] ) ) {
				return Kiju2_Html::plano( $valores[ $k ] );
			}
		}
		return '';
	}

	/** Cambia el elemento con ese id en su sitio con $fn( &$elemento ). False si no está. */
	public static function con_elemento( &$els, $id, $fn ) {
		foreach ( array_keys( $els ) as $i ) {
			if ( isset( $els[ $i ]['id'] ) && (string) $els[ $i ]['id'] === (string) $id ) {
				$fn( $els[ $i ] );
				return true;
			}
			if ( ! empty( $els[ $i ]['elements'] ) && self::con_elemento( $els[ $i ]['elements'], $id, $fn ) ) {
				return true;
			}
		}
		return false;
	}

	public static function buscar( $arbol, $id ) {
		$out = null;
		self::con_elemento(
			$arbol,
			$id,
			function ( &$el ) use ( &$out ) {
				$out = $el;
			}
		);
		return $out;
	}

	public static function valor( $arbol, $id, $ruta ) {
		$el = self::buscar( $arbol, $id );
		$v  = $el && isset( $el['settings'] ) ? $el['settings'] : null;
		foreach ( explode( '.', $ruta ) as $k ) {
			if ( ! is_array( $v ) || ! array_key_exists( $k, $v ) ) {
				return null;
			}
			$v = $v[ $k ];
		}
		return $v;
	}

	/** Pone un ajuste; con null lo quita. */
	public static function poner( &$arbol, $id, $ruta, $valor ) {
		$ok = self::con_elemento(
			$arbol,
			$id,
			function ( &$el ) use ( $ruta, $valor ) {
				if ( ! isset( $el['settings'] ) || ! is_array( $el['settings'] ) ) {
					$el['settings'] = array();
				}
				$ref   = &$el['settings'];
				$pasos = explode( '.', $ruta );
				$ult   = array_pop( $pasos );
				foreach ( $pasos as $k ) {
					$ref = &$ref[ $k ];
				}
				if ( null === $valor ) {
					unset( $ref[ $ult ] );
				} else {
					$ref[ $ult ] = $valor;
				}
			}
		);
		if ( ! $ok ) {
			throw new Kiju2_Error( 'kiju_cambiada', 'Ese elemento ya no está en la página.' );
		}
	}

	/** Inserta un elemento detrás (o delante) de otro. False si no encuentra el de referencia. */
	public static function insertar_junto( &$els, $id, $nuevo, $antes ) {
		foreach ( array_keys( $els ) as $i => $k ) {
			if ( isset( $els[ $k ]['id'] ) && (string) $els[ $k ]['id'] === (string) $id ) {
				array_splice( $els, $antes ? $i : $i + 1, 0, array( $nuevo ) );
				return true;
			}
			if ( ! empty( $els[ $k ]['elements'] ) && self::insertar_junto( $els[ $k ]['elements'], $id, $nuevo, $antes ) ) {
				return true;
			}
		}
		return false;
	}

	public static function quitar( &$els, $id ) {
		foreach ( array_keys( $els ) as $i => $k ) {
			if ( isset( $els[ $k ]['id'] ) && (string) $els[ $k ]['id'] === (string) $id ) {
				array_splice( $els, $i, 1 );
				return true;
			}
			if ( ! empty( $els[ $k ]['elements'] ) && self::quitar( $els[ $k ]['elements'], $id ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Compara dos árboles de Elementor. Al guardar, Elementor solo puede completar «isInner» o cambiar un ajuste vacío entre
	 * {} y [], y rehacer los iconos propios; cualquier otra diferencia (un widget perdido, un texto filtrado) cuenta como distinta.
	 */
	public static function iguales( $a, $b ) {
		return self::normal( $a ) === self::normal( $b );
	}

	/** Dónde difieren dos árboles que no son iguales(): «3.elements.0.settings.title». Solo claves, nunca valores. */
	public static function diferencia( $a, $b ) {
		return self::ruta_distinta( self::normal( $a ), self::normal( $b ) );
	}

	private static function ruta_distinta( $a, $b ) {
		if ( ! is_array( $a ) || ! is_array( $b ) ) {
			return $a === $b ? null : '';
		}
		foreach ( array_keys( $a + $b ) as $k ) {
			$r = array_key_exists( $k, $a ) && array_key_exists( $k, $b ) ? self::ruta_distinta( $a[ $k ], $b[ $k ] ) : '';
			if ( null !== $r ) {
				return $k . ( '' === $r ? '' : ".{$r}" );
			}
		}
		return array_keys( $a ) === array_keys( $b ) ? null : 'orden';
	}

	/** ¿Sigue igual un elemento que añadió el conector? De un widget de texto suelto solo se mira su texto. */
	public static function mismo( $el, $puesto ) {
		if ( isset( $puesto['settings']['editor'] ) ) {
			return isset( $el['settings']['editor'] ) && $el['settings']['editor'] === $puesto['settings']['editor'];
		}
		return self::iguales( array( $el ), array( $puesto ) );
	}

	/**
	 * Los datos con nombre no tienen orden; las listas sí. Al guardar, Elementor rehace cada icono propio como { id, url } con el
	 * número en entero (normalize_svg_icon), aunque al elegirlo lo guardó de otra forma: es el mismo icono.
	 */
	private static function sin_orden( $v ) {
		if ( ! is_array( $v ) ) {
			return $v;
		}
		if ( isset( $v['library'], $v['value']['id'], $v['value']['url'] ) && 'svg' === $v['library'] ) {
			$v['value'] = array( 'id' => intval( $v['value']['id'] ), 'url' => $v['value']['url'] );
		}
		if ( array_filter( array_keys( $v ), 'is_string' ) ) {
			ksort( $v, SORT_STRING );
		}
		return array_map( array( __CLASS__, 'sin_orden' ), $v );
	}

	private static function normal( $els ) {
		$out = array();
		foreach ( (array) $els as $el ) {
			if ( is_array( $el ) ) {
				$el['isInner']  = ! empty( $el['isInner'] );
				$el['settings'] = isset( $el['settings'] ) ? (array) $el['settings'] : array();
				$el['elements'] = self::normal( isset( $el['elements'] ) ? $el['elements'] : array() );
				ksort( $el );
				$el['settings'] = self::sin_orden( $el['settings'] );
			}
			$out[] = $el;
		}
		return $out;
	}

	// --- Lectura para Brain ------------------------------------------------------------------------------------------------

	public function huella() {
		$p = $this->post;
		return Kiju2_Html::hash( wp_json_encode( array( $p->post_content, $this->arbol, $p->post_title, $p->post_name, $p->post_excerpt, $p->post_status ), JSON_PARTIAL_OUTPUT_ON_ERROR ) );
	}

	public function segmentos() {
		$out = array();
		foreach ( array_keys( $this->campos ) as $campo ) {
			foreach ( $this->html( $campo )->segmentos as $n => $s ) {
				$out[] = array( 'ref' => "{$campo}:{$n}", 'tipo' => $s['tipo'], 'html' => $s['html'], 'texto' => $s['texto'], 'hash' => $s['hash'], 'enlazable' => (bool) $s['enlazable'], 'editable' => (bool) $s['editable'] );
			}
		}
		return $out;
	}

	public function enlaces() {
		$out = array();
		foreach ( array_keys( $this->campos ) as $campo ) {
			$h = $this->html( $campo );
			foreach ( $h->enlaces as $n => $e ) {
				$out[] = array( 'ref' => "{$campo}:a{$n}" ) + $this->enlace( $h, $e );
			}
		}
		foreach ( $this->controles as $ref => $c ) {
			if ( 'enlace' === $c['clase'] ) {
				$out[] = array( 'ref' => $ref ) + self::enlace_control( $c );
			}
		}
		return $out;
	}

	public static function enlace_control( $c ) {
		return array( 'url' => (string) $c['valor']['url'], 'texto' => $c['texto'], 'rel' => empty( $c['valor']['nofollow'] ) ? null : 'nofollow', 'hash' => Kiju2_Html::hash( wp_json_encode( $c['valor'] ) ) );
	}

	public function enlace( $h, $e ) {
		if ( 'atributo' === $e['clase'] ) {
			$v = substr( $h->h, $e['v_ini'], $e['v_fin'] - $e['v_ini'] );
			return array( 'url' => Kiju2_Html::decodificar( Kiju2_Html::divi_decodificar( $v ) ), 'texto' => Kiju2_Html::plano( Kiju2_Html::divi_decodificar( $e['texto'] ) ), 'rel' => null, 'hash' => Kiju2_Html::hash( $v ) );
		}
		$at = Kiju2_Html::atributos( substr( $h->h, $e['ini'], $e['fin'] - $e['ini'] ) );
		return array(
			'url'   => isset( $at['href'] ) ? Kiju2_Html::decodificar( $at['href']['valor'] ) : '',
			'texto' => Kiju2_Html::plano( substr( $h->h, $e['fin'], $e['cierre_ini'] - $e['fin'] ) ),
			'rel'   => isset( $at['rel'] ) ? Kiju2_Html::decodificar( $at['rel']['valor'] ) : null,
			'hash'  => Kiju2_Html::hash( substr( $h->h, $e['ini'], $e['cierre_fin'] - $e['ini'] ) ),
		);
	}

	public function imagenes() {
		$out = array();
		foreach ( array_keys( $this->campos ) as $campo ) {
			$h = $this->html( $campo );
			foreach ( $h->imagenes as $n => $im ) {
				$out[] = array( 'ref' => "{$campo}:img{$n}" ) + $this->imagen( $h, $im );
			}
		}
		foreach ( $this->controles as $ref => $c ) {
			if ( 'imagen' === $c['clase'] ) {
				$out[] = array( 'ref' => $ref ) + self::imagen_control( $c );
			}
		}
		return $out;
	}

	/** En Elementor el alt de una imagen de la biblioteca se lee de la biblioteca, no de la página. */
	public static function imagen_control( $c ) {
		$v   = $c['valor'];
		$id  = ! empty( $v['id'] ) ? intval( $v['id'] ) : null;
		$alt = $id ? (string) get_post_meta( $id, '_wp_attachment_image_alt', true ) : ( isset( $v['alt'] ) ? (string) $v['alt'] : '' );
		return array( 'src' => (string) $v['url'], 'alt' => $alt, 'medio_id' => $id, 'hash' => Kiju2_Html::hash( wp_json_encode( array( $v['url'], $id, $alt ) ) ), 'alt_en' => $id ? 'biblioteca' : 'pagina' );
	}

	public function imagen( $h, $im ) {
		$tag = substr( $h->h, $im['ini'], $im['fin'] - $im['ini'] );
		$id  = null;
		if ( 'atributo' === $im['clase'] ) {
			$src = Kiju2_Html::decodificar( Kiju2_Html::divi_decodificar( $im['src'] ) );
			$alt = Kiju2_Html::decodificar( Kiju2_Html::divi_decodificar( $im['alt'] ) );
		} else {
			$at  = Kiju2_Html::atributos( $tag );
			$src = isset( $at['src'] ) ? Kiju2_Html::decodificar( $at['src']['valor'] ) : '';
			$alt = isset( $at['alt'] ) ? Kiju2_Html::decodificar( $at['alt']['valor'] ) : '';
			$id  = isset( $at['class'] ) && preg_match( '~\bwp-image-(\d+)\b~', $at['class']['valor'], $m ) ? intval( $m[1] ) : null;
		}
		return array( 'src' => $src, 'alt' => $alt, 'medio_id' => self::medio( $src, $id ), 'hash' => Kiju2_Html::hash( $tag ), 'alt_en' => 'pagina' );
	}

	private static function medio( $src, $id ) {
		static $cache = array();
		if ( $id && 'attachment' === get_post_type( $id ) ) {
			return $id;
		}
		if ( '' === $src || null === Kiju2_Objeto::camino( $src ) ) {
			return null;
		}
		if ( ! array_key_exists( $src, $cache ) ) {
			$abs = '/' === $src[0] ? Kiju2_Objeto::absoluta( $src ) : $src;
			$r   = attachment_url_to_postid( $abs );
			if ( ! $r ) {
				$r = attachment_url_to_postid( preg_replace( '~-\d+x\d+(\.[a-z0-9]+)$~i', '$1', $abs ) );
			}
			$cache[ $src ] = $r ? intval( $r ) : null;
		}
		return $cache[ $src ];
	}

	public function h1() {
		foreach ( array_keys( $this->campos ) as $campo ) {
			$h = $this->html( $campo );
			foreach ( $h->segmentos as $s ) {
				if ( 'h1' === $s['tipo'] ) {
					return $s['texto'];
				}
			}
			if ( null !== $h->h1_atributo ) {
				return $h->h1_atributo;
			}
		}
		return null;
	}

	/** «campo:n», «campo:aN» o «campo:imgN» → array( campo, clase, n ). */
	public static function partir( $ref ) {
		if ( ! is_string( $ref ) || ! preg_match( '~^(c|el:[A-Za-z0-9_-]{1,40}:[A-Za-z0-9_.-]{1,120}):(a|img)?(\d{1,6})$~', $ref, $m ) ) {
			throw new Kiju2_Error( 'kiju_valor', 'Referencia no válida.' );
		}
		return array( $m[1], $m[2], intval( $m[3] ) );
	}
}
