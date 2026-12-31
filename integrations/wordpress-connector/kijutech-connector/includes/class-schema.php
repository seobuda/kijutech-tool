<?php
/**
 * Esquema editable de una página y parches. Mismas reglas que la referencia lib/web/page-schema.ts:
 *   - Elementor: id «el:<id>», campo = ajuste del widget (lista ELEMENTOR_FIELDS).
 *   - Gutenberg / Divi 5: id «gb:<ruta>» (índices de bloques con nombre), campo «texto:<n>», «href:<n>» o «attr:<ruta>»
 *     (textos de innerContent en bloques divi/*). Se lee y se escribe con parse_blocks() y serialize_blocks().
 *   - Divi 4: id «d4:<orden>», campo «attr:<nombre>» o «contenido». Analizador propio con la MISMA expresión que la
 *     referencia, para que el orden y las posiciones coincidan exactamente con lo que vio la herramienta.
 * Nada de estilos ni estructura: solo textos, enlaces e imágenes.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Kiju_Connector_Schema {
	const MAX_OPS   = 50;
	const MAX_VALUE = 20000;

	public static $elementor_fields = array(
		'title'               => 'text',
		'editor'              => 'html',
		'text'                => 'text',
		'description_text'    => 'html',
		'title_text'          => 'text',
		'button_text'         => 'text',
		'testimonial_content' => 'html',
		'link.url'            => 'url',
		'image.url'           => 'url',
	);

	public static $divi4_attrs = array( 'title', 'heading', 'subhead', 'button_text', 'button_one_text', 'button_two_text', 'alt', 'button_url', 'url' );

	public static function hash( $s ) {
		return substr( hash( 'sha256', (string) $s ), 0, 16 );
	}

	public static function detect( $content, $elementor_data, $edit_mode ) {
		if ( 'builder' === $edit_mode && is_string( $elementor_data ) && 0 === strpos( ltrim( $elementor_data ), '[' ) ) {
			return 'elementor';
		}
		if ( preg_match( '~<!--\s+wp:divi/(?!placeholder[\s/])~', $content ) ) {
			return 'divi5';
		}
		if ( false !== strpos( $content, '[et_pb_section' ) ) {
			return 'divi4';
		}
		if ( false !== strpos( $content, '<!-- wp:' ) ) {
			return 'gutenberg';
		}
		return 'clasico';
	}

	// --- Saneado -----------------------------------------------------------------------------------------------------

	public static function safe_url( $u ) {
		$s = trim( (string) $u );
		return (bool) preg_match( '#^(https://|/(?!/)|\#|mailto:|tel:)#i', $s ) && ! preg_match( '/[\s"\'<>]/', $s );
	}

	private static function allowed( $inline ) {
		$tags = $inline ? array( 'br', 'strong', 'b', 'em', 'i', 'span' ) : array( 'p', 'br', 'strong', 'b', 'em', 'i', 'u', 'a', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'h5', 'h6', 'span', 'blockquote' );
		$out  = array();
		foreach ( $tags as $t ) {
			$out[ $t ] = ( 'a' === $t ) ? array( 'href' => true ) : array();
		}
		return $out;
	}

	public static function sanitize_html( $html, $inline = false ) {
		return wp_kses( (string) $html, self::allowed( $inline ), array( 'https', 'mailto', 'tel' ) );
	}

	public static function plain( $s ) {
		return str_replace( array( '<', '>' ), array( '&lt;', '&gt;' ), wp_strip_all_tags( (string) $s ) );
	}

	private static function esc_text( $s ) {
		$s = preg_replace( '/&(?![a-z]+;|#\d+;)/i', '&amp;', (string) $s );
		return str_replace( array( '<', '>' ), array( '&lt;', '&gt;' ), $s );
	}

	// --- Elementor -----------------------------------------------------------------------------------------------------

	private static function get_path( $arr, $path ) {
		$cur = $arr;
		foreach ( explode( '.', $path ) as $k ) {
			if ( ! is_array( $cur ) || ! array_key_exists( $k, $cur ) ) {
				return null;
			}
			$cur = $cur[ $k ];
		}
		return $cur;
	}

	private static function set_path( &$arr, $path, $value ) {
		$keys = explode( '.', $path );
		$ref  = &$arr;
		foreach ( $keys as $k ) {
			$ref = &$ref[ $k ];
		}
		$ref = $value;
	}

	private static function walk_elementor( &$els, $fn ) {
		foreach ( $els as &$el ) {
			if ( ! is_array( $el ) ) {
				continue;
			}
			$fn( $el );
			if ( isset( $el['elements'] ) && is_array( $el['elements'] ) ) {
				self::walk_elementor( $el['elements'], $fn );
			}
		}
	}

	private static function elementor_nodes( $tree ) {
		$out = array();
		self::walk_elementor(
			$tree,
			function ( &$el ) use ( &$out ) {
				if ( ( $el['elType'] ?? '' ) !== 'widget' || empty( $el['id'] ) || empty( $el['settings'] ) || ! is_array( $el['settings'] ) ) {
					return;
				}
				foreach ( array_keys( self::$elementor_fields ) as $campo ) {
					$v = self::get_path( $el['settings'], $campo );
					if ( is_string( $v ) && '' !== trim( $v ) ) {
						$out[] = array( 'id' => 'el:' . $el['id'], 'tipo' => $el['widgetType'] ?? 'widget', 'campo' => $campo, 'texto' => $v, 'hash' => self::hash( $v ) );
					}
				}
			}
		);
		return $out;
	}

	private static function clean_field( $kind, $v ) {
		if ( 'url' === $kind ) {
			return self::safe_url( $v ) ? trim( $v ) : null;
		}
		return self::sanitize_html( $v, 'html' !== $kind );
	}

	// --- Bloques (Gutenberg y Divi 5) ------------------------------------------------------------------------------------

	/** Bloques con nombre (parse_blocks deja el espacio entre bloques como bloques sin nombre: no cuentan en la ruta). */
	private static function named( $blocks ) {
		return array_values( array_filter( $blocks, function ( $b ) { return ! empty( $b['blockName'] ); } ) );
	}

	/** Trozos de texto y href del HTML propio de un bloque hoja, con su posición dentro de ese HTML. */
	private static function html_spans( $html ) {
		$texts = array();
		$hrefs = array();
		preg_match_all( '/<[^>]*>/', $html, $tags, PREG_OFFSET_CAPTURE );
		$last = 0;
		$push = function ( $from, $to ) use ( $html, &$texts ) {
			$raw = substr( $html, $from, $to - $from );
			if ( '' === trim( $raw ) ) {
				return;
			}
			$lead    = strlen( $raw ) - strlen( ltrim( $raw ) );
			$trail   = strlen( $raw ) - strlen( rtrim( $raw ) );
			$texts[] = array( 'start' => $from + $lead, 'end' => $to - $trail, 'text' => trim( $raw ) );
		};
		foreach ( $tags[0] as $t ) {
			$push( $last, $t[1] );
			if ( preg_match( '/^<a\b/i', $t[0] ) && preg_match( '/\bhref="([^"]*)"/', $t[0], $h, PREG_OFFSET_CAPTURE ) ) {
				$off     = $t[1] + $h[0][1] + 6;
				$hrefs[] = array( 'start' => $off, 'end' => $off + strlen( $h[1][0] ), 'text' => $h[1][0] );
			}
			$last = $t[1] + strlen( $t[0] );
		}
		$push( $last, strlen( $html ) );
		return array( $texts, $hrefs );
	}

	private static function divi_leaves( $attrs, $prefix = '' ) {
		$out = array();
		if ( ! is_array( $attrs ) ) {
			return $out;
		}
		foreach ( $attrs as $k => $v ) {
			$p = '' === $prefix ? (string) $k : $prefix . '.' . $k;
			if ( is_string( $v ) ) {
				if ( preg_match( '/(^|\.)innerContent\./', $p ) && '' !== trim( $v ) ) {
					$out[] = array( 'path' => $p, 'value' => $v );
				}
			} elseif ( is_array( $v ) && array_keys( $v ) !== range( 0, count( $v ) - 1 ) ) {
				$out = array_merge( $out, self::divi_leaves( $v, $p ) );
			}
		}
		return $out;
	}

	/** Recorre los bloques con su ruta y una referencia para poder modificarlos en el sitio. */
	private static function walk_blocks( &$blocks, $fn, $prefix = '' ) {
		$i = 0;
		foreach ( $blocks as &$b ) {
			if ( empty( $b['blockName'] ) ) {
				continue;
			}
			$path = '' === $prefix ? (string) $i : $prefix . '.' . $i;
			$fn( $b, $path );
			if ( ! empty( $b['innerBlocks'] ) ) {
				self::walk_blocks( $b['innerBlocks'], $fn, $path );
			}
			$i++;
		}
	}

	private static function block_name( $b ) {
		return false === strpos( $b['blockName'], '/' ) ? 'core/' . $b['blockName'] : $b['blockName'];
	}

	private static function block_nodes( $content ) {
		$blocks = parse_blocks( $content );
		$out    = array();
		self::walk_blocks(
			$blocks,
			function ( &$b, $path ) use ( &$out ) {
				$id   = 'gb:' . $path;
				$name = self::block_name( $b );
				if ( 0 === strpos( $name, 'divi/' ) ) {
					foreach ( self::divi_leaves( $b['attrs'] ?? array() ) as $leaf ) {
						$out[] = array( 'id' => $id, 'tipo' => $name, 'campo' => 'attr:' . $leaf['path'], 'texto' => $leaf['value'], 'hash' => self::hash( $leaf['value'] ) );
					}
					return;
				}
				if ( ! empty( $b['innerBlocks'] ) ) {
					return;
				}
				list( $texts, $hrefs ) = self::html_spans( (string) $b['innerHTML'] );
				foreach ( $texts as $n => $s ) {
					$out[] = array( 'id' => $id, 'tipo' => $name, 'campo' => 'texto:' . $n, 'texto' => $s['text'], 'hash' => self::hash( $s['text'] ) );
				}
				foreach ( $hrefs as $n => $s ) {
					$out[] = array( 'id' => $id, 'tipo' => $name, 'campo' => 'href:' . $n, 'texto' => $s['text'], 'hash' => self::hash( $s['text'] ) );
				}
			}
		);
		return $out;
	}

	// --- Divi 4 ----------------------------------------------------------------------------------------------------

	const DIVI4_RE = '/\[(\/)?(et_pb_[a-z0-9_]+)((?:\s+[a-z0-9_-]+="[^"]*")*)\s*(\/)?\]/';

	public static function parse_divi4( $content ) {
		$out  = array();
		$open = array();
		preg_match_all( self::DIVI4_RE, $content, $m, PREG_SET_ORDER | PREG_OFFSET_CAPTURE );
		foreach ( $m as $x ) {
			$whole = $x[0][0];
			$pos   = $x[0][1];
			$tag   = $x[2][0];
			if ( '' !== $x[1][0] && -1 !== $x[1][1] ) {
				for ( $i = count( $open ) - 1; $i >= 0; $i-- ) {
					if ( $out[ $open[ $i ]['idx'] ]['tag'] === $tag ) {
						$out[ $open[ $i ]['idx'] ]['body'] = array( $open[ $i ]['from'], $pos );
						array_splice( $open, $i );
						break;
					}
				}
				continue;
			}
			if ( $open ) {
				$out[ $open[ count( $open ) - 1 ]['idx'] ]['children']++;
			}
			$attrs    = array();
			$attr_str = isset( $x[3] ) ? $x[3][0] : '';
			$base     = $pos + 1 + strlen( $tag );
			preg_match_all( '/([a-z0-9_-]+)="([^"]*)"/', $attr_str, $am, PREG_SET_ORDER | PREG_OFFSET_CAPTURE );
			foreach ( $am as $a ) {
				$start   = $base + $a[0][1] + strlen( $a[1][0] ) + 2;
				$attrs[] = array( 'name' => $a[1][0], 'start' => $start, 'end' => $start + strlen( $a[2][0] ), 'value' => $a[2][0] );
			}
			$idx         = count( $out );
			$out[]       = array( 'tag' => $tag, 'ordinal' => $idx, 'attrs' => $attrs, 'body' => null, 'children' => 0 );
			$self_close  = isset( $x[4] ) && '' !== $x[4][0] && -1 !== $x[4][1];
			if ( ! $self_close ) {
				$open[] = array( 'idx' => $idx, 'from' => $pos + strlen( $whole ) );
			}
		}
		return $out;
	}

	private static function decode_divi( $v ) {
		return str_replace( array( '%22', '%91', '%93' ), array( '"', '[', ']' ), $v );
	}

	private static function encode_divi( $v ) {
		return str_replace( array( '"', '[', ']' ), array( '%22', '%91', '%93' ), $v );
	}

	private static function divi4_nodes( $content ) {
		$out = array();
		foreach ( self::parse_divi4( $content ) as $sc ) {
			$id = 'd4:' . $sc['ordinal'];
			foreach ( $sc['attrs'] as $a ) {
				if ( ! in_array( $a['name'], self::$divi4_attrs, true ) || '' === trim( $a['value'] ) ) {
					continue;
				}
				$v     = self::decode_divi( $a['value'] );
				$out[] = array( 'id' => $id, 'tipo' => $sc['tag'], 'campo' => 'attr:' . $a['name'], 'texto' => $v, 'hash' => self::hash( $v ) );
			}
			if ( $sc['body'] && 0 === $sc['children'] ) {
				$body = trim( substr( $content, $sc['body'][0], $sc['body'][1] - $sc['body'][0] ) );
				if ( '' !== $body ) {
					$out[] = array( 'id' => $id, 'tipo' => $sc['tag'], 'campo' => 'contenido', 'texto' => $body, 'hash' => self::hash( $body ) );
				}
			}
		}
		return $out;
	}

	// --- API ---------------------------------------------------------------------------------------------------------

	public static function nodes( $builder, $content, $elementor_data ) {
		switch ( $builder ) {
			case 'elementor':
				$tree = json_decode( (string) $elementor_data, true );
				return is_array( $tree ) ? self::elementor_nodes( $tree ) : array();
			case 'divi4':
				return self::divi4_nodes( $content );
			case 'divi5':
			case 'gutenberg':
				return self::block_nodes( $content );
			default:
				return array();
		}
	}

	/**
	 * Valida y aplica el parche en memoria. Devuelve array('ok' => true, 'cambios' => …, 'content' => …|null,
	 * 'elements' => …|null) o array('ok' => false, 'errores' => …). No guarda nada.
	 */
	public static function apply( $builder, $content, $elementor_data, $ops ) {
		if ( ! is_array( $ops ) || ! $ops ) {
			return array( 'ok' => false, 'errores' => array( 'El parche está vacío.' ) );
		}
		if ( count( $ops ) > self::MAX_OPS ) {
			return array( 'ok' => false, 'errores' => array( 'Como mucho ' . self::MAX_OPS . ' cambios por parche.' ) );
		}
		if ( 'clasico' === $builder ) {
			return array( 'ok' => false, 'errores' => array( 'Esta página no usa un maquetador conocido: no hay nodos editables.' ) );
		}
		$nodes   = self::nodes( $builder, $content, $elementor_data );
		$errores = array();
		$seen    = array();
		foreach ( $ops as $op ) {
			$id    = (string) ( $op['id'] ?? '' );
			$campo = (string) ( $op['campo'] ?? '' );
			$key   = $id . '|' . $campo;
			if ( isset( $seen[ $key ] ) ) {
				$errores[] = $key . ': repetido en el parche.';
			}
			$seen[ $key ] = true;
			if ( ! isset( $op['valor_nuevo'] ) || ! is_string( $op['valor_nuevo'] ) || strlen( $op['valor_nuevo'] ) > self::MAX_VALUE ) {
				$errores[] = $key . ': valor no válido.';
			}
			$node = null;
			foreach ( $nodes as $n ) {
				if ( $n['id'] === $id && $n['campo'] === $campo ) {
					$node = $n;
					break;
				}
			}
			if ( ! $node ) {
				$errores[] = $key . ': no existe ese nodo editable (vuelve a leer el esquema).';
			} elseif ( $node['hash'] !== (string) ( $op['hash_anterior'] ?? '' ) ) {
				$errores[] = $key . ': el texto cambió desde que se leyó (hash distinto). Vuelve a leer el esquema.';
			}
		}
		if ( $errores ) {
			return array( 'ok' => false, 'errores' => $errores );
		}

		if ( 'elementor' === $builder ) {
			$tree    = json_decode( (string) $elementor_data, true );
			$cambios = array();
			foreach ( $ops as $op ) {
				$kind  = self::$elementor_fields[ $op['campo'] ] ?? null;
				$clean = $kind ? self::clean_field( $kind, $op['valor_nuevo'] ) : null;
				if ( null === $clean ) {
					return array( 'ok' => false, 'errores' => array( $op['id'] . '|' . $op['campo'] . ': valor no permitido (URL no segura o campo no editable).' ) );
				}
				self::walk_elementor(
					$tree,
					function ( &$el ) use ( $op, $clean, &$cambios ) {
						if ( 'el:' . ( $el['id'] ?? '' ) === $op['id'] && isset( $el['settings'] ) ) {
							$antes = (string) self::get_path( $el['settings'], $op['campo'] );
							self::set_path( $el['settings'], $op['campo'], $clean );
							$cambios[] = array( 'id' => $op['id'], 'campo' => $op['campo'], 'antes' => $antes, 'despues' => $clean );
						}
					}
				);
			}
			return array( 'ok' => true, 'cambios' => $cambios, 'content' => null, 'elements' => $tree );
		}

		if ( 'divi4' === $builder ) {
			$scs  = self::parse_divi4( $content );
			$reps = array();
			foreach ( $ops as $op ) {
				$sc = $scs[ intval( substr( $op['id'], 3 ) ) ] ?? null;
				if ( ! $sc ) {
					continue;
				}
				if ( 'contenido' === $op['campo'] && $sc['body'] ) {
					$raw    = substr( $content, $sc['body'][0], $sc['body'][1] - $sc['body'][0] );
					$lead   = strlen( $raw ) - strlen( ltrim( $raw ) );
					$trail  = strlen( $raw ) - strlen( rtrim( $raw ) );
					$value  = str_replace( array( '[', ']' ), array( '&#91;', '&#93;' ), self::sanitize_html( $op['valor_nuevo'] ) );
					$reps[] = array( $sc['body'][0] + $lead, $sc['body'][1] - $trail, $value, array( 'id' => $op['id'], 'campo' => $op['campo'], 'antes' => trim( $raw ), 'despues' => $value ) );
				} elseif ( 0 === strpos( $op['campo'], 'attr:' ) ) {
					$name = substr( $op['campo'], 5 );
					foreach ( $sc['attrs'] as $a ) {
						if ( $a['name'] !== $name ) {
							continue;
						}
						$is_url = in_array( $name, array( 'button_url', 'url' ), true );
						if ( $is_url && ! self::safe_url( $op['valor_nuevo'] ) ) {
							return array( 'ok' => false, 'errores' => array( $op['id'] . '|' . $op['campo'] . ': URL no segura.' ) );
						}
						$value  = self::encode_divi( $is_url ? trim( $op['valor_nuevo'] ) : self::plain( $op['valor_nuevo'] ) );
						$reps[] = array( $a['start'], $a['end'], $value, array( 'id' => $op['id'], 'campo' => $op['campo'], 'antes' => self::decode_divi( $a['value'] ), 'despues' => self::decode_divi( $value ) ) );
					}
				}
			}
			return self::apply_reps( $content, $reps );
		}

		// Gutenberg y Divi 5: se modifican los bloques en memoria y se vuelven a serializar con serialize_blocks().
		$blocks  = parse_blocks( $content );
		$cambios = array();
		$error   = null;
		self::walk_blocks(
			$blocks,
			function ( &$b, $path ) use ( $ops, &$cambios, &$error ) {
				$mine = array_filter( $ops, function ( $op ) use ( $path ) { return 'gb:' . $path === $op['id']; } );
				if ( ! $mine ) {
					return;
				}
				$reps = array();
				foreach ( $mine as $op ) {
					if ( 0 === strpos( $op['campo'], 'attr:' ) ) {
						$p      = substr( $op['campo'], 5 );
						$is_url = (bool) preg_match( '/url$/i', $p );
						if ( $is_url && ! self::safe_url( $op['valor_nuevo'] ) ) {
							$error = $op['id'] . '|' . $op['campo'] . ': URL no segura.';
							return;
						}
						$antes = (string) self::get_path( $b['attrs'], $p );
						$value = $is_url ? trim( $op['valor_nuevo'] ) : self::sanitize_html( $op['valor_nuevo'], ! preg_match( '/\.value$/', $p ) );
						self::set_path( $b['attrs'], $p, $value );
						$cambios[] = array( 'id' => $op['id'], 'campo' => $op['campo'], 'antes' => $antes, 'despues' => $value );
						continue;
					}
					list( $what, $n )      = array_pad( explode( ':', $op['campo'], 2 ), 2, '' );
					list( $texts, $hrefs ) = self::html_spans( (string) $b['innerHTML'] );
					$list                  = 'href' === $what ? $hrefs : $texts;
					$span                  = $list[ intval( $n ) ] ?? null;
					if ( ! $span ) {
						continue;
					}
					if ( 'href' === $what && ! self::safe_url( $op['valor_nuevo'] ) ) {
						$error = $op['id'] . '|' . $op['campo'] . ': URL no segura.';
						return;
					}
					$value  = 'href' === $what ? str_replace( '"', '%22', trim( $op['valor_nuevo'] ) ) : self::esc_text( $op['valor_nuevo'] );
					$reps[] = array( $span['start'], $span['end'], $value, array( 'id' => $op['id'], 'campo' => $op['campo'], 'antes' => $span['text'], 'despues' => $value ) );
				}
				if ( $reps ) {
					$r = self::apply_reps( (string) $b['innerHTML'], $reps );
					if ( ! $r['ok'] ) {
						$error = $r['errores'][0];
						return;
					}
					// En un bloque hoja el HTML propio es el único trozo de innerContent.
					$b['innerHTML']    = $r['content'];
					$b['innerContent'] = array( $r['content'] );
					$cambios           = array_merge( $cambios, $r['cambios'] );
				}
			}
		);
		if ( $error ) {
			return array( 'ok' => false, 'errores' => array( $error ) );
		}
		return array( 'ok' => true, 'cambios' => $cambios, 'content' => serialize_blocks( $blocks ), 'elements' => null );
	}

	/** Sustituciones por posición, de atrás hacia delante; rechaza solapes. */
	private static function apply_reps( $text, $reps ) {
		usort( $reps, function ( $a, $b ) { return $b[0] - $a[0]; } );
		for ( $i = 1; $i < count( $reps ); $i++ ) {
			if ( $reps[ $i ][1] > $reps[ $i - 1 ][0] ) {
				return array( 'ok' => false, 'errores' => array( 'Dos cambios se solapan en el mismo texto.' ) );
			}
		}
		$cambios = array();
		foreach ( $reps as $r ) {
			$text      = substr( $text, 0, $r[0] ) . $r[2] . substr( $text, $r[1] );
			$cambios[] = $r[3];
		}
		return array( 'ok' => true, 'cambios' => array_reverse( $cambios ), 'content' => $text, 'elements' => null );
	}
}
