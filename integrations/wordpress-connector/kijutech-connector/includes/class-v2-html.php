<?php
/**
 * Lector de HTML por POSICIÓN. No construye un árbol ni vuelve a escribir el documento: recorre el original y apunta dónde
 * empieza y acaba cada texto, enlace e imagen. Las operaciones cambian solo esos trozos, así que el resto queda byte a byte.
 *
 * Distingue etiquetas, comentarios de bloque (Gutenberg), shortcodes y texto. Lo que no es texto editable (script, style,
 * formularios, código, contenido de shortcodes ajenos) se salta entero o se marca como no editable.
 *
 * Modos: «clasico» y «divi4» (WordPress convierte las líneas en blanco en párrafos), «gutenberg» y «elementor» (no).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju2_Html {
	/** Comentario, CDATA, etiqueta (respeta comillas) o shortcode. Cuantificadores posesivos: sin retrocesos caros. */
	const RE = '~<!--.*?-->|<!\[CDATA\[.*?\]\]>|</?[a-zA-Z][^\s/>]*+(?:[^>"\']++|"[^"]*+"|\'[^\']*+\')*+>|\[/?[a-zA-Z][\w-]*+(?:[^\[\]"\']++|"[^"]*+"|\'[^\']*+\')*+\]~s';

	const VACIAS = array( 'br', 'img', 'hr', 'input', 'source', 'wbr', 'embed', 'area', 'col', 'link', 'meta', 'param', 'track' );
	const LINEA  = array( 'a', 'abbr', 'acronym', 'b', 'bdi', 'bdo', 'big', 'br', 'cite', 'data', 'del', 'dfn', 'em', 'font', 'i', 'img', 'input', 'ins', 'label', 'mark', 'picture', 'q', 's', 'small', 'source', 'span', 'strike', 'strong', 'sub', 'sup', 'time', 'tt', 'u', 'var', 'wbr' );
	/** Su contenido no es HTML: se busca el primer cierre literal. */
	const CRUDAS = array( 'script', 'style', 'textarea', 'iframe', 'noscript', 'title', 'xmp', 'noembed' );
	/** Se saltan enteras contando anidamiento. */
	const OPACAS = array( 'code', 'kbd', 'samp', 'svg', 'button', 'video', 'audio', 'object', 'select', 'canvas', 'math', 'form', 'pre', 'template' );
	/** De las que se saltan, las que además cortan el párrafo. */
	const CORTAN = array( 'script', 'style', 'noscript', 'form', 'pre', 'template' );
	const CAJAS  = array( 'div', 'section', 'article', 'main', 'aside', 'header', 'footer', 'blockquote', 'center' );
	const BLOQUES_SIN_TEXTO = array( 'core/html', 'core/code', 'core/preformatted', 'core/shortcode', 'core/embed', 'core/more', 'core/nextpage', 'core/math' );
	/** Módulos de Divi 4 cuyo contenido es HTML de texto. El resto (código, precios, formularios…) no se toca. */
	const DIVI_TEXTO    = array( 'et_pb_text', 'et_pb_blurb', 'et_pb_toggle', 'et_pb_accordion_item', 'et_pb_tab', 'et_pb_cta', 'et_pb_slide', 'et_pb_testimonial', 'et_pb_fullwidth_header', 'et_pb_team_member', 'et_pb_promo' );
	const DIVI_ENLACES  = array( 'button_url' => 'button_text', 'button_one_url' => 'button_one_text', 'button_two_url' => 'button_two_text', 'button_link' => 'button_text', 'url' => 'title', 'link_option_url' => 'title' );
	const DIVI_IMAGENES = array(
		'et_pb_image'           => array( 'src', 'alt' ),
		'et_pb_fullwidth_image' => array( 'src', 'alt' ),
		'et_pb_blurb'           => array( 'image', 'alt' ),
		'et_pb_slide'           => array( 'image', 'image_alt' ),
	);

	public $h;
	public $modo;
	public $segmentos = array();
	public $enlaces   = array();
	public $imagenes  = array();
	/** Bloques de Gutenberg: nombre, posiciones del comentario de apertura y cierre, padre y atributos (texto JSON). */
	public $bloques     = array();
	public $h1_atributo = null;
	public $roto        = false;
	/** Posiciones donde puede empezar o acabar un trozo completo (para volver a localizar cambios). */
	public $inicios = array();
	public $fines   = array();

	private $autop;
	private $run          = null;
	private $elems        = array(); // Pila de índices en $elementos.
	private $elementos    = array();
	private $pila_bloques = array();
	private $pila_a       = array();
	private $ajenos       = array();
	private $divi         = array();

	public function __construct( $html, $modo ) {
		$this->h     = (string) $html;
		$this->modo  = $modo;
		$this->autop = in_array( $modo, array( 'clasico', 'divi4' ), true );
		$this->recorrer();
		$this->cerrar_segmentos();
	}

	public static function hash( $s ) {
		return substr( hash( 'sha256', (string) $s ), 0, 16 );
	}

	public static function decodificar( $s ) {
		return html_entity_decode( (string) $s, ENT_QUOTES | ENT_HTML5, 'UTF-8' );
	}

	/** Shortcode de verdad (registrado o con pinta de serlo) y no un texto entre corchetes como «[ver más]». */
	public static function es_shortcode( $tok ) {
		if ( ! preg_match( '~^\[/?([a-zA-Z][\w-]*+)(.*)\]$~s', $tok, $m ) ) {
			return false;
		}
		return 0 === strpos( $m[1], 'et_pb_' ) || shortcode_exists( $m[1] ) || preg_match( '~[_-]~', $m[1] ) || preg_match( '~\s[\w-]+\s*=~', $m[2] );
	}

	public static function nombre( $tok ) {
		return preg_match( '~^[<\[]/?([a-zA-Z][^\s/>\]]*)~', $tok, $m ) ? strtolower( $m[1] ) : '';
	}

	/** Atributos de una etiqueta o shortcode con la posición del valor dentro del trozo. */
	public static function atributos( $tok ) {
		$out = array();
		if ( ! preg_match( '~^[<\[][a-zA-Z][^\s/>\]]*~', $tok, $m ) ) {
			return $out;
		}
		$pos = strlen( $m[0] );
		$re  = '~\G[\s/]*+([^\s=>/"\'\]]++)(?:\s*+=\s*+(?:"([^"]*+)"|\'([^\']*+)\'|([^\s"\'>\]]++)))?~';
		while ( preg_match( $re, $tok, $a, PREG_OFFSET_CAPTURE, $pos ) ) {
			$n     = strtolower( $a[1][0] );
			$valor = null;
			$q     = '';
			foreach ( array( 2 => '"', 3 => "'", 4 => '' ) as $g => $c ) {
				if ( isset( $a[ $g ] ) && -1 !== $a[ $g ][1] ) {
					$valor = $a[ $g ];
					$q     = $c;
				}
			}
			$total = $a[0][1] + strlen( $a[0][0] );
			if ( ! isset( $out[ $n ] ) ) {
				$out[ $n ] = array(
					'nombre_ini' => $a[1][1],
					'valor'      => $valor ? $valor[0] : '',
					'ini'        => $valor ? $valor[1] : null,
					'fin'        => $valor ? $valor[1] + strlen( $valor[0] ) : null,
					'comilla'    => $q,
					'total_fin'  => $total,
				);
			}
			$pos = $total;
		}
		return $out;
	}

	private function recorrer() {
		$h   = $this->h;
		$len = strlen( $h );
		$pos = 0;
		while ( $pos < $len ) {
			$r = preg_match( self::RE, $h, $m, PREG_OFFSET_CAPTURE, $pos );
			if ( false === $r ) {
				$this->roto = true;
				break;
			}
			if ( ! $r ) {
				$this->texto( $pos, $len );
				break;
			}
			list( $tok, $ini ) = $m[0];
			$fin = $ini + strlen( $tok );
			if ( $ini > $pos ) {
				$this->texto( $pos, $ini );
			}
			if ( '[' === $tok[0] ) {
				$pos = $this->shortcode( $tok, $ini, $fin );
			} elseif ( '<!' === substr( $tok, 0, 2 ) ) {
				$this->comentario( $tok, $ini, $fin );
				$pos = $fin;
			} else {
				$pos = $this->etiqueta( $tok, $ini, $fin );
			}
		}
		$this->cortar();
	}

	private function anadir( $clase, $ini, $fin, $nombre = '', $cierre = false ) {
		if ( null === $this->run ) {
			$this->run = array( 'ini' => $ini, 'fin' => $fin, 'trozos' => array(), 'a_fuera' => count( $this->pila_a ) - ( 'a' === $nombre && ! $cierre ? 1 : 0 ) );
		}
		$ult = count( $this->run['trozos'] ) - 1;
		if ( 't' === $clase && $ult >= 0 && 't' === $this->run['trozos'][ $ult ]['c'] && $this->run['trozos'][ $ult ]['fin'] === $ini ) {
			$this->run['trozos'][ $ult ]['fin'] = $fin;
		} else {
			$this->run['trozos'][] = array( 'c' => $clase, 'ini' => $ini, 'fin' => $fin, 'n' => $nombre, 'cierre' => $cierre, 'en_a' => count( $this->pila_a ) > 0 );
		}
		$this->run['fin'] = $fin;
	}

	private function caja_autop() {
		if ( ! $this->autop ) {
			return false;
		}
		$top = end( $this->elems );
		return false === $top || in_array( $this->elementos[ $top ]['n'], self::CAJAS, true );
	}

	private function texto( $a, $b ) {
		if ( ! $this->caja_autop() ) {
			$this->anadir( 't', $a, $b );
			return;
		}
		$s    = substr( $this->h, $a, $b - $a );
		$prev = 0;
		preg_match_all( '~\r?\n[ \t]*\r?\n\s*~', $s, $m, PREG_OFFSET_CAPTURE );
		foreach ( $m[0] as $x ) {
			if ( $x[1] > $prev ) {
				$this->anadir( 't', $a + $prev, $a + $x[1] );
			}
			$this->cortar();
			$prev = $x[1] + strlen( $x[0] );
		}
		if ( $prev < strlen( $s ) ) {
			$this->anadir( 't', $a + $prev, $b );
		}
	}

	private function comentario( $tok, $ini, $fin ) {
		if ( preg_match( '~^<!--\s+(/)?wp:([a-z][a-z0-9_-]*(?:/[a-z][a-z0-9_-]*)?)\s*(.*?)(/)?-->$~s', $tok, $m ) ) {
			$this->cortar();
			// Solo envuelve los shortcodes de Divi 4: no es un sitio donde poner ni quitar nada.
			if ( 'divi/placeholder' === $m[2] ) {
				return;
			}
			$n = false === strpos( $m[2], '/' ) ? 'core/' . $m[2] : $m[2];
			if ( '' !== $m[1] ) {
				for ( $i = count( $this->pila_bloques ) - 1; $i >= 0; $i-- ) {
					$b = $this->pila_bloques[ $i ];
					if ( $this->bloques[ $b ]['n'] === $n ) {
						$this->bloques[ $b ]['cierre_ini'] = $ini;
						$this->bloques[ $b ]['cierre_fin'] = $fin;
						array_splice( $this->pila_bloques, $i );
						break;
					}
				}
			} else {
				$this->bloques[] = array( 'n' => $n, 'ini' => $ini, 'fin' => $fin, 'cierre_ini' => null, 'cierre_fin' => null, 'padre' => $this->bloque_actual(), 'json' => trim( $m[3] ) );
				if ( empty( $m[4] ) ) {
					$this->pila_bloques[] = count( $this->bloques ) - 1;
				}
			}
			$this->inicios[ $ini ] = true;
			$this->fines[ $fin ]   = true;
			return;
		}
		if ( preg_match( '~^<!--(more|nextpage|noteaser)~', $tok ) ) {
			$this->cortar();
			return;
		}
		$this->anadir( 'o', $ini, $fin, 'comentario' );
	}

	private function etiqueta( $tok, $ini, $fin ) {
		$n      = self::nombre( $tok );
		$cierre = '/' === $tok[1];
		$sola   = '/>' === substr( $tok, -2 );
		$len    = strlen( $this->h );
		if ( ! $cierre && ( in_array( $n, self::CRUDAS, true ) || in_array( $n, self::OPACAS, true ) ) ) {
			if ( in_array( $n, self::CRUDAS, true ) ) {
				$c   = stripos( $this->h, '</' . $n, $fin );
				$g   = false === $c ? false : strpos( $this->h, '>', $c );
				$fin = false === $g ? $len : $g + 1;
			} elseif ( ! $sola ) {
				$prof = 1;
				$re   = '~<(/?)' . $n . '\b(?:[^>"\']++|"[^"]*+"|\'[^\']*+\')*+>~i';
				while ( $prof > 0 ) {
					if ( ! preg_match( $re, $this->h, $m, PREG_OFFSET_CAPTURE, $fin ) ) {
						$fin = $len;
						break;
					}
					$fin   = $m[0][1] + strlen( $m[0][0] );
					$prof += '/' === $m[1][0] ? -1 : 1;
				}
			}
			if ( in_array( $n, self::CORTAN, true ) ) {
				$this->cortar();
			} else {
				$this->anadir( 'o', $ini, $fin, $n );
			}
			return $fin;
		}
		if ( in_array( $n, self::LINEA, true ) ) {
			if ( 'a' === $n && ! $cierre ) {
				$this->pila_a[] = array( 'ini' => $ini, 'fin' => $fin );
			}
			$this->anadir( 'g', $ini, $fin, $n, $cierre );
			if ( 'a' === $n && $cierre && $this->pila_a ) {
				$a               = array_pop( $this->pila_a );
				$this->enlaces[] = array( 'clase' => 'a', 'ini' => $a['ini'], 'fin' => $a['fin'], 'cierre_ini' => $ini, 'cierre_fin' => $fin, 'bloque' => $this->bloque_actual(), 'global' => $this->en_global() );
			}
			if ( 'img' === $n ) {
				if ( preg_match( '~\G[ \t]*(?:\r?\n[ \t]*\r?\n|\z)~', $this->h, $x, 0, $fin ) ) {
					$this->fines[ $fin ] = true; // Una imagen suelta en su propio párrafo no es un texto, pero ahí acaba algo entero.
				}
				$this->imagenes[] = array( 'clase' => 'img', 'ini' => $ini, 'fin' => $fin, 'bloque' => $this->bloque_actual(), 'global' => $this->en_global() );
			}
			return $fin;
		}
		// Etiqueta de bloque: corta el párrafo.
		$this->cortar( $cierre ? array( 'n' => $n, 'ini' => $ini, 'fin' => $fin ) : null );
		$this->inicios[ $ini ] = true;
		$this->fines[ $fin ]   = true;
		if ( $cierre ) {
			for ( $i = count( $this->elems ) - 1; $i >= 0; $i-- ) {
				$e = $this->elems[ $i ];
				if ( $this->elementos[ $e ]['n'] === $n ) {
					$this->elementos[ $e ]['cierre_ini'] = $ini;
					$this->elementos[ $e ]['cierre_fin'] = $fin;
					array_splice( $this->elems, $i );
					break;
				}
			}
			return $fin;
		}
		// Cierres que HTML da por supuestos: <p> ante cualquier bloque, <li> ante <li>, celdas y filas.
		$top = end( $this->elems );
		if ( false !== $top ) {
			$t = $this->elementos[ $top ]['n'];
			if ( 'p' === $t || ( 'li' === $t && 'li' === $n ) || ( in_array( $t, array( 'td', 'th' ), true ) && in_array( $n, array( 'td', 'th', 'tr' ), true ) ) || ( in_array( $t, array( 'dt', 'dd' ), true ) && in_array( $n, array( 'dt', 'dd' ), true ) ) ) {
				array_pop( $this->elems );
			}
		}
		if ( ! in_array( $n, self::VACIAS, true ) ) {
			$this->elementos[] = array( 'n' => $n, 'ini' => $ini, 'fin' => $fin, 'cierre_ini' => null, 'cierre_fin' => null );
			$this->elems[]     = count( $this->elementos ) - 1;
		}
		return $fin;
	}

	private function bloque_actual() {
		$b = end( $this->pila_bloques );
		return false === $b ? null : $b;
	}

	private function en_global() {
		$d = end( $this->divi );
		return $d ? $d['global'] : false;
	}

	private function shortcode( $tok, $ini, $fin ) {
		$n = self::nombre( $tok );
		// «[[nombre]]» es la forma de WordPress de escribir un shortcode como texto.
		$escapado = $ini > 0 && '[' === $this->h[ $ini - 1 ] && $fin < strlen( $this->h ) && ']' === $this->h[ $fin ];
		if ( $escapado || ! self::es_shortcode( $tok ) ) {
			$this->texto( $ini, $ini + 1 );
			return $ini + 1;
		}
		$cierre = '/' === $tok[1];
		$solo   = '/]' === substr( $tok, -2 );
		if ( 0 === strpos( $n, 'et_pb_' ) ) {
			return $this->divi( $tok, $n, $ini, $fin, $cierre, $solo );
		}
		if ( $cierre ) {
			for ( $i = count( $this->ajenos ) - 1; $i >= 0; $i-- ) {
				if ( $this->ajenos[ $i ] === $n ) {
					$this->cortar();
					array_splice( $this->ajenos, $i );
					return $fin;
				}
			}
			$this->anadir( 'o', $ini, $fin, 'shortcode' );
			return $fin;
		}
		$literal = substr( $tok, 1, strlen( $n ) );
		$c       = $solo ? false : strpos( $this->h, '[/' . $literal . ']', $fin );
		if ( false === $c ) {
			$this->anadir( 'o', $ini, $fin, 'shortcode' );
			return $fin;
		}
		$dentro = substr( $this->h, $fin, $c - $fin );
		if ( ! preg_match( '~\r?\n[ \t]*\r?\n|<(?:img|p|div|h[1-6]|ul|ol|li|table|section|blockquote|figure)\b|<!--\s*/?wp:~i', $dentro ) ) {
			$fin = $c + strlen( $n ) + 3;
			$this->anadir( 'o', $ini, $fin, 'shortcode' );
			return $fin;
		}
		$this->cortar();
		$this->ajenos[] = $n;
		return $fin;
	}

	private function divi( $tok, $n, $ini, $fin, $cierre, $solo ) {
		$this->cortar();
		$this->inicios[ $ini ] = true;
		$this->fines[ $fin ]   = true;
		if ( 'et_pb_line_break_holder' === $n ) {
			return $fin;
		}
		if ( $cierre ) {
			for ( $i = count( $this->divi ) - 1; $i >= 0; $i-- ) {
				if ( $this->divi[ $i ]['n'] === $n ) {
					array_splice( $this->divi, $i );
					// Los elementos HTML abiertos dentro del módulo no siguen fuera de él.
					$this->elems = array();
					break;
				}
			}
			return $fin;
		}
		$at     = self::atributos( $tok );
		$global = $this->en_global() || ( isset( $at['global_module'] ) && '' !== $at['global_module']['valor'] );
		foreach ( self::DIVI_ENLACES as $k => $texto ) {
			if ( isset( $at[ $k ] ) && '' !== $at[ $k ]['valor'] && null !== $at[ $k ]['ini'] && false === strpos( $at[ $k ]['valor'], '@ET-DC@' ) ) {
				$this->enlaces[] = array( 'clase' => 'atributo', 'ini' => $ini, 'fin' => $fin, 'v_ini' => $ini + $at[ $k ]['ini'], 'v_fin' => $ini + $at[ $k ]['fin'], 'texto' => isset( $at[ $texto ] ) ? $at[ $texto ]['valor'] : '', 'bloque' => null, 'global' => $global );
			}
		}
		if ( isset( self::DIVI_IMAGENES[ $n ] ) ) {
			list( $src, $alt ) = self::DIVI_IMAGENES[ $n ];
			if ( isset( $at[ $src ] ) && '' !== $at[ $src ]['valor'] && false === strpos( $at[ $src ]['valor'], '@ET-DC@' ) ) {
				$tiene            = isset( $at[ $alt ] ) && null !== $at[ $alt ]['ini'];
				$this->imagenes[] = array( 'clase' => 'atributo', 'ini' => $ini, 'fin' => $fin, 'src' => $at[ $src ]['valor'], 'alt' => $tiene ? $at[ $alt ]['valor'] : '', 'atributo' => $alt, 'v_ini' => $tiene ? $ini + $at[ $alt ]['ini'] : null, 'v_fin' => $tiene ? $ini + $at[ $alt ]['fin'] : null, 'inserta' => $ini + 1 + strlen( $n ), 'bloque' => null, 'global' => $global );
			}
		}
		if ( 'et_pb_fullwidth_header' === $n && null === $this->h1_atributo && ! empty( $at['title']['valor'] ) ) {
			$this->h1_atributo = self::plano( self::divi_decodificar( $at['title']['valor'] ) );
		}
		if ( $solo ) {
			return $fin;
		}
		// Código: se salta hasta su cierre.
		if ( preg_match( '~^et_pb_(fullwidth_)?code$~', $n ) ) {
			$c = strpos( $this->h, '[/' . $n . ']', $fin );
			return false === $c ? $fin : $c + strlen( $n ) + 3;
		}
		// Un módulo sin cierre propio ([et_pb_image …] suelto) no debe quedarse abierto.
		if ( false !== strpos( $this->h, '[/' . $n . ']', $fin ) ) {
			$this->divi[] = array( 'n' => $n, 'global' => $global );
		}
		return $fin;
	}

	public static function divi_decodificar( $v ) {
		return str_replace( array( '%22', '%91', '%93', '%92' ), array( '"', '[', ']', '\\' ), $v );
	}

	public static function divi_codificar( $v ) {
		return str_replace( array( '"', '[', ']', '\\' ), array( '%22', '%91', '%93', '%92' ), $v );
	}

	/** Cierra el tramo de texto en curso y, si tiene letra, lo apunta como segmento. */
	private function cortar( $cierre = null ) {
		$r         = $this->run;
		$this->run = null;
		if ( ! $r ) {
			return;
		}
		$bruto = substr( $this->h, $r['ini'], $r['fin'] - $r['ini'] );
		$a     = $r['ini'] + strlen( $bruto ) - strlen( ltrim( $bruto ) );
		$b     = $r['ini'] + strlen( rtrim( $bruto ) );
		if ( $b <= $a ) {
			return;
		}
		$hay     = false;
		$fuera_a = false;
		$raro    = false;
		$pila    = array();
		$bien    = true;
		foreach ( $r['trozos'] as $t ) {
			if ( 't' === $t['c'] ) {
				$s = substr( $this->h, $t['ini'], $t['fin'] - $t['ini'] );
				if ( preg_match( '~[^\s\x{00A0}]~u', self::decodificar( $s ) ) ) {
					$hay     = true;
					$fuera_a = $fuera_a || ! $t['en_a'];
				}
				$raro = $raro || preg_match( '~<[a-zA-Z/!]~', $s );
			} elseif ( 'g' === $t['c'] && ! in_array( $t['n'], self::VACIAS, true ) ) {
				if ( ! $t['cierre'] ) {
					$pila[] = $t['n'];
				} elseif ( end( $pila ) === $t['n'] ) {
					array_pop( $pila );
				} else {
					$bien = false;
				}
			}
		}
		if ( ! $hay ) {
			return;
		}
		$modulo = end( $this->divi );
		if ( 'divi4' === $this->modo && ( false === $modulo || ! in_array( $modulo['n'], self::DIVI_TEXTO, true ) ) ) {
			return;
		}
		$top = end( $this->elems );
		$el  = false === $top ? null : $this->elementos[ $top ];
		$ext = null;
		if ( $el && $cierre && $cierre['n'] === $el['n'] && '' === trim( substr( $this->h, $el['fin'], $a - $el['fin'] ) ) && '' === trim( substr( $this->h, $b, $cierre['ini'] - $b ) ) ) {
			$ext = array( $el['ini'], $cierre['fin'] );
		}
		$this->segmentos[] = array(
			'ini'     => $a,
			'fin'     => $b,
			'ext'     => $ext,
			'el'      => $el ? $el['n'] : null,
			'el_i'    => false === $top ? null : $top,
			'anc'     => $this->elems,
			'bloque'  => $this->bloque_actual(),
			'trozos'  => $r['trozos'],
			'bien'    => $bien && ! $pila && ! $raro,
			'fuera_a' => $fuera_a && $r['a_fuera'] <= 0,
			'en_a'    => $r['a_fuera'] > 0,
			'ajeno'   => (bool) $this->ajenos,
			'global'  => $modulo ? $modulo['global'] : false,
			'autop'   => $this->caja_autop(),
		);
	}

	private function cerrar_segmentos() {
		$buenos = array();
		foreach ( $this->segmentos as $s ) {
			$nombres = array();
			foreach ( $s['anc'] as $i ) {
				$nombres[] = $this->elementos[ $i ]['n'];
			}
			$bl = null === $s['bloque'] ? null : $this->bloques[ $s['bloque'] ];
			if ( $bl && in_array( $bl['n'], self::BLOQUES_SIN_TEXTO, true ) ) {
				continue;
			}
			$el = $s['el'];
			if ( $el && preg_match( '~^h[1-6]$~', $el ) ) {
				$tipo = $el;
			} elseif ( array_intersect( array( 'td', 'th' ), $nombres ) ) {
				$tipo = 'td';
			} elseif ( in_array( 'li', $nombres, true ) ) {
				$tipo = 'li';
			} elseif ( in_array( 'blockquote', $nombres, true ) ) {
				$tipo = 'cita';
			} elseif ( 'p' === $el || $s['autop'] ) {
				$tipo = 'p';
			} else {
				$tipo = 'texto';
			}
			$s['tipo'] = $tipo;
			// Región: el trozo completo con su etiqueta y, en Gutenberg, su comentario de bloque si no contiene nada más.
			$reg                = $s['ext'] ? $s['ext'] : array( $s['ini'], $s['fin'] );
			$s['bloque_propio'] = false;
			if ( $bl && null !== $bl['cierre_ini'] && '' === trim( substr( $this->h, $bl['fin'], $reg[0] - $bl['fin'] ) ) && '' === trim( substr( $this->h, $reg[1], $bl['cierre_ini'] - $reg[1] ) ) ) {
				$reg                = array( $bl['ini'], $bl['cierre_fin'] );
				$s['bloque_propio'] = true;
			}
			$s['region']    = $reg;
			$s['html']      = substr( $this->h, $s['ini'], $s['fin'] - $s['ini'] );
			$s['texto']     = self::plano( $s['html'] );
			$s['hash']      = self::hash( $s['html'] );
			$solo_url       = (bool) preg_match( '~^https?://\S+$~i', $s['texto'] );
			$s['editable']  = $s['bien'] && ! $s['ajeno'] && ! $s['global'] && ! $solo_url && ! $this->reflejado( $bl, $s['texto'] );
			$boton          = $bl && in_array( $bl['n'], array( 'core/button', 'core/read-more', 'core/file' ), true );
			$s['enlazable'] = $s['editable'] && $s['fuera_a'] && ! $boton && ! array_intersect( array( 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'summary', 'dt', 'legend' ), $nombres );

			$this->inicios[ $reg[0] ] = true;
			$this->fines[ $reg[1] ]   = true;
			$buenos[]                 = $s;
		}
		$this->segmentos = $buenos;
		usort( $this->enlaces, array( __CLASS__, 'por_inicio' ) );
	}

	public static function por_inicio( $a, $b ) {
		return $a['ini'] - $b['ini'];
	}

	/** Bloques de terceros que guardan el mismo texto también en su JSON: cambiar solo el HTML los daría por dañados. */
	private function reflejado( $bl, $texto ) {
		if ( ! $bl || 0 === strpos( $bl['n'], 'core/' ) || '' === $bl['json'] || '' === $texto ) {
			return false;
		}
		$datos = json_decode( $bl['json'], true );
		if ( ! is_array( $datos ) ) {
			return true;
		}
		$si = false;
		array_walk_recursive(
			$datos,
			function ( $v ) use ( &$si, $texto ) {
				if ( is_string( $v ) && false !== strpos( Kiju2_Html::plano( $v ), $texto ) ) {
					$si = true;
				}
			}
		);
		return $si;
	}

	/** Texto visible de un trozo de HTML: sin etiquetas, entidades resueltas y espacios seguidos como uno. */
	public static function plano( $html ) {
		$s = preg_replace( '~<br\b[^>]*>~i', ' ', (string) $html );
		$s = self::decodificar( preg_replace( '~<!--.*?-->|</?[a-zA-Z](?:[^>"\']++|"[^"]*+"|\'[^\']*+\')*+>~s', '', $s ) );
		return trim( (string) preg_replace( '~(?:\s|\x{00A0})+~u', ' ', $s ) );
	}

	/**
	 * Aparición n (desde 1) de un texto literal, contada como en Brain: en los tramos entre etiquetas que no están dentro de un
	 * <a>, con las entidades ya resueltas y sin solaparse. Devuelve [inicio, fin] en el original o null.
	 */
	public function aparicion( $s, $ancla, $n ) {
		$tramos = array();
		$pos    = $s['ini'];
		$en_a   = 0;
		$re     = '~<!--.*?-->|</?[a-zA-Z](?:[^>"\']++|"[^"]*+"|\'[^\']*+\')*+>~s';
		while ( $pos < $s['fin'] ) {
			$hay = preg_match( $re, $this->h, $m, PREG_OFFSET_CAPTURE, $pos ) && $m[0][1] < $s['fin'];
			$fin = $hay ? $m[0][1] : $s['fin'];
			if ( $fin > $pos && 0 === $en_a ) {
				$tramos[] = array( $pos, $fin );
			}
			if ( ! $hay ) {
				break;
			}
			if ( 'a' === self::nombre( $m[0][0] ) ) {
				$en_a = '/' === $m[0][0][1] ? max( 0, $en_a - 1 ) : $en_a + 1;
			}
			$pos = $fin + strlen( $m[0][0] );
		}
		foreach ( array( false, true ) as $espacios ) {
			$van = 0;
			foreach ( $tramos as $t ) {
				$bruto = substr( $this->h, $t[0], $t[1] - $t[0] );
				if ( ! preg_match_all( '~&(?:#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);|.~us', $bruto, $m, PREG_OFFSET_CAPTURE ) ) {
					continue;
				}
				$texto = '';
				$de    = array(); // Byte del texto decodificado → byte del original.
				foreach ( $m[0] as $x ) {
					$c = strlen( $x[0] ) > 1 && '&' === $x[0][0] ? self::decodificar( $x[0] ) : $x[0];
					if ( $espacios && preg_match( '~^(?:\s|\x{00A0})$~u', $c ) ) {
						$c = ' ';
					}
					$de[ strlen( $texto ) ] = $t[0] + $x[1];
					$texto                 .= $c;
				}
				$de[ strlen( $texto ) ] = $t[1];
				$busca                  = $espacios ? preg_replace( '~\s|\x{00A0}~u', ' ', $ancla ) : $ancla;
				$p                      = 0;
				while ( false !== ( $p = strpos( $texto, $busca, $p ) ) ) {
					$q = $p + strlen( $busca );
					if ( ++$van === $n ) {
						if ( ! isset( $de[ $p ], $de[ $q ] ) ) {
							return null;
						}
						// Ni a media palabra ni dentro de un shortcode.
						if ( preg_match( '~[\p{L}\p{N}]$~u', substr( $texto, 0, $p ) ) && preg_match( '~^[\p{L}\p{N}]~u', $busca ) ) {
							return null;
						}
						if ( preg_match( '~^[\p{L}\p{N}]~u', substr( $texto, $q ) ) && preg_match( '~[\p{L}\p{N}]$~u', $busca ) ) {
							return null;
						}
						foreach ( $s['trozos'] as $z ) {
							if ( 't' === $z['c'] && $z['ini'] <= $de[ $p ] && $z['fin'] >= $de[ $q ] ) {
								return array( $de[ $p ], $de[ $q ] );
							}
						}
						return null;
					}
					$p = $q;
				}
			}
			if ( $van > 0 ) {
				return null;
			}
		}
		return null;
	}

	public function elemento( $i ) {
		return $this->elementos[ $i ];
	}

	/** Segmento que contiene una posición (o null). */
	public function segmento_en( $ini, $fin ) {
		foreach ( $this->segmentos as $i => $s ) {
			if ( $s['region'][0] <= $ini && $s['region'][1] >= $fin ) {
				return $i;
			}
		}
		return null;
	}
}
