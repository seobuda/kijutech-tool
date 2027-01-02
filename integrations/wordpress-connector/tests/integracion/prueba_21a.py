"""Pruebas de la ampliación 2.1, parte A (estructura, plantillas y diseño). Uso: python -I -X utf8 prueba_21a.py [grupo…]
Usa el mismo WordPress que prueba.py (bash montar.sh): no lanzar las dos a la vez. Crea sus datos y los quita al terminar."""
import difflib, json, os, re, subprocess, sys, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import prueba as P
from prueba import D, aux, contenido, crudo, deshacer, estado, leer, obj, ok, operar, php, preparar, publico, seg, v2, wp, ORIGEN

X = {}
MONTAR = r'''
if ( 'http://127.0.0.1:8099' !== get_option( 'home' ) ) { exit( 1 ); }
kses_remove_filters();
$antes = array( 'sidebars_widgets' => get_option( 'sidebars_widgets' ), 'widget_block' => get_option( 'widget_block' ), 'widget_text' => get_option( 'widget_text' ), 'widget_custom_html' => get_option( 'widget_custom_html' ) );
update_option( 'kiju_prueba_21a', $antes );
$g = get_page_by_path( 'reformas-de-cocinas' )->ID;
$m = wp_create_nav_menu( 'kiju-principal' );
$x = array();
$poner = function ( $t, $padre = 0, $pag = 0 ) use ( $m, &$x ) {
	$a = $pag ? array( 'menu-item-type' => 'post_type', 'menu-item-object' => 'page', 'menu-item-object-id' => $pag ) : array( 'menu-item-type' => 'custom', 'menu-item-url' => 'https://ejemplo.com/' . sanitize_title( $t ) );
	$x[ $t ] = wp_update_nav_menu_item( $m, 0, $a + array( 'menu-item-title' => $t, 'menu-item-status' => 'publish', 'menu-item-parent-id' => $padre ? $x[ $padre ] : 0 ) );
};
$poner( 'Inicio' ); $poner( 'Servicios' ); $poner( 'Cocinas', 'Servicios', $g ); $poner( 'Baños', 'Servicios' ); $poner( 'Azulejos', 'Baños' ); $poner( 'Contacto' );
$nav = wp_insert_post( wp_slash( array( 'post_type' => 'wp_navigation', 'post_status' => 'publish', 'post_title' => 'Kiju bloques', 'post_content' => "<!-- wp:navigation-link {\"label\":\"Inicio \\u0026amp; más\",\"url\":\"/\",\"kind\":\"custom\",\"isTopLevelLink\":true} /-->\n\n<!-- wp:navigation-submenu {\"label\":\"Servicios\",\"url\":\"https://ejemplo.com/s\",\"kind\":\"custom\",\"style\":{}} -->\n<!-- wp:navigation-link {\"label\":\"Cocinas\",\"url\":\"https://ejemplo.com/c\",\"kind\":\"custom\"} /-->\n<!-- /wp:navigation-submenu -->\n\n<!-- wp:navigation-link {\"label\":\"Contacto\",\"url\":\"https://ejemplo.com/contacto\",\"kind\":\"custom\"} /-->" ) ) );
$plantilla = function ( $tipo, $t, $c, $metas ) { $id = wp_insert_post( wp_slash( array( 'post_type' => $tipo, 'post_status' => 'publish', 'post_title' => $t, 'post_content' => $c ) ) ); foreach ( $metas as $k => $v ) { update_post_meta( $id, $k, wp_slash( $v ) ); } return $id; };
$elj = wp_json_encode( array( array( 'id' => 'ca00001', 'elType' => 'container', 'settings' => array(), 'elements' => array( array( 'id' => 'ta00001', 'elType' => 'widget', 'settings' => array( 'editor' => '<p>Pie de Elementor con pintura.</p>' ), 'elements' => array(), 'widgetType' => 'text-editor' ) ), 'isInner' => false ) ) );
$tel = $plantilla( 'elementor_library', 'Kiju pie', '', array( '_elementor_edit_mode' => 'builder', '_elementor_template_type' => 'container', '_elementor_data' => $elj ) );
$div = $plantilla( 'et_header_layout', 'Kiju cabecera', '[et_pb_section fb_built="1"][et_pb_row][et_pb_column type="4_4"][et_pb_text]<p>Cabecera de Divi con pintura.</p>[/et_pb_text][/et_pb_column][/et_pb_row][/et_pb_section]', array( '_et_pb_use_builder' => 'on' ) );
$w = function ( $o, $n, $v ) { $a = get_option( $o, array() ); $a[ $n ] = $v; $a['_multiwidget'] = 1; update_option( $o, $a ); };
$w( 'widget_block', 901, array( 'content' => "<!-- wp:paragraph -->\n<p>Widget de bloque con pintura.</p>\n<!-- /wp:paragraph -->" ) );
$w( 'widget_text', 902, array( 'title' => 'Aviso', 'text' => "Widget de texto con pintura.\n\nOtro párrafo.", 'filter' => true, 'visual' => true ) );
$w( 'widget_custom_html', 903, array( 'title' => '', 'content' => '<p>Widget HTML con pintura.</p>' ) );
$s = $antes['sidebars_widgets']; $s['kiju-pie'] = array( 'block-901', 'text-902', 'custom_html-903' ); update_option( 'sidebars_widgets', $s );
$una = wp_insert_post( wp_slash( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Kiju un solo grupo', 'post_content' => "<!-- wp:group {\"layout\":{\"type\":\"constrained\"}} -->\n<div class=\"wp-block-group\"><!-- wp:paragraph -->\n<p>Primero del grupo.</p>\n<!-- /wp:paragraph -->\n\n<!-- wp:paragraph -->\n<p>Segundo del grupo.</p>\n<!-- /wp:paragraph --></div>\n<!-- /wp:group -->" ) ) );
$enl = wp_insert_post( wp_slash( array( 'post_type' => 'post', 'post_status' => 'publish', 'post_title' => 'Kiju enlaces', 'post_content' => '<p>Mira <a href="https://ejemplo.com/a">aquí</a> y <a href="https://ejemplo.com/i"><img src="https://ejemplo.com/i.png" alt=""></a> o <a href="https://ejemplo.com/b"><strong>más info</strong></a> y <a href="https://ejemplo.com/p">uno <em>dos</em></a>.</p>' ) ) );
$sec = $plantilla( 'page', 'Kiju Elementor clásico', '', array( '_elementor_edit_mode' => 'builder', '_elementor_template_type' => 'wp-page', '_elementor_data' => wp_json_encode( array( array( 'id' => 'sa00001', 'elType' => 'section', 'settings' => array(), 'elements' => array( array( 'id' => 'cb00001', 'elType' => 'column', 'settings' => array( '_column_size' => 100, '_inline_size' => null ), 'elements' => array( array( 'id' => 'tb00001', 'elType' => 'widget', 'settings' => array( 'editor' => '<p>Página con secciones y columnas.</p>' ), 'elements' => array(), 'widgetType' => 'text-editor' ) ), 'isInner' => false ) ), 'isInner' => false ) ) ) ) );
echo "\nKIJU_JSON" . wp_json_encode( array( 'sec' => $sec, 'menu' => $m, 'el' => $x, 'nav' => $nav, 'tel' => $tel, 'div' => $div, 'una' => $una, 'enl' => $enl ) ) . "\n";
'''
QUITAR = r'''
$a = get_option( 'kiju_prueba_21a' );
if ( is_array( $a ) ) { foreach ( $a as $k => $v ) { false === $v ? delete_option( $k ) : update_option( $k, $v ); } }
$m = get_term_by( 'name', 'kiju-principal', 'nav_menu' ); if ( $m ) { wp_delete_nav_menu( $m ); }
global $wpdb;
foreach ( $wpdb->get_col( "SELECT ID FROM {$wpdb->posts} WHERE ( post_title LIKE 'Kiju %' AND post_type IN ('wp_navigation','elementor_library','et_header_layout') ) OR ( post_type = 'wp_template_part' AND ID IN ( SELECT post_id FROM {$wpdb->postmeta} WHERE meta_key = '_kiju_copia_del_tema' ) )" ) as $id ) { wp_delete_post( $id, true ); }
foreach ( array( 'kiju_prueba_21a', 'kiju_connector_css', 'kiju_connector_migas', 'kiju_connector_boton', 'kiju_prueba_falla', 'kiju_connector_apagados' ) as $o ) { delete_option( $o ); }
delete_transient( 'kiju_migas' );
'''


TEMA = r'''
$d = get_theme_root() . '/kiju-tema'; wp_mkdir_p( "$d/parts" ); wp_mkdir_p( "$d/templates" );
file_put_contents( "$d/style.css", "/*\nTheme Name: Kiju tema\n*/" );
file_put_contents( "$d/theme.json", '{"version":3,"templateParts":[{"name":"pie","title":"Pie","area":"footer"}]}' );
file_put_contents( "$d/templates/index.html", '<!-- wp:template-part {"slug":"pie","tagName":"footer"} /-->' );
file_put_contents( "$d/parts/pie.html", "<!-- wp:paragraph -->\n<p>Pie del tema con \\ barra.</p>\n<!-- /wp:paragraph -->" );
update_option( 'kiju_prueba_tema', get_stylesheet() ); wp_clean_themes_cache();
update_option( 'stylesheet', 'kiju-tema' ); update_option( 'template', 'kiju-tema' );
'''
TEMA_FUERA = r'''
$t = get_option( 'kiju_prueba_tema' ); if ( $t ) { update_option( 'stylesheet', $t ); update_option( 'template', $t ); delete_option( 'kiju_prueba_tema' ); }
$d = get_theme_root() . '/kiju-tema';
foreach ( array( 'parts/pie.html', 'templates/index.html', 'theme.json', 'style.css' ) as $f ) { if ( is_file( "$d/$f" ) ) { unlink( "$d/$f" ); } }
foreach ( array( '/parts', '/templates', '' ) as $f ) { if ( is_dir( $d . $f ) ) { rmdir( $d . $f ); } }
wp_clean_themes_cache();
'''


def montar():
    php(QUITAR)
    D.update(preparar())
    X.update(json.loads(php(MONTAR).split('KIJU_JSON', 1)[1].strip().splitlines()[0]))


def foto():
    """Los datos de toda la web, sin lo que cambia solo: fecha de modificación y copias que rehace Elementor."""
    f = aux('foto')
    for p in f['posts']:
        for k in ('post_modified', 'post_modified_gmt'):
            p.pop(k)
        if p['ID'] in (str(D['ids']['elementor']), str(X['tel'])):
            p.pop('post_content')
    return json.dumps(f, sort_keys=True, ensure_ascii=False, indent=0)


def cambio_unico(a, b):
    a, b = (re.split(r'(?<=[,>])|\n', t) for t in (a, b))
    return [q[:200] for q in difflib.unified_diff(a, b, lineterm='', n=1)][2:14]


def pide(o, ops, simular=False, clave=None):
    c = {'simular': simular, 'ops': ops if isinstance(ops, list) else [ops], 'clave': clave or f'p21:{uuid.uuid4()}'}
    if o:
        c['objeto'] = o
    return v2('operar', c)


def lee(o):
    e, r = v2('leer', {'objeto': o})
    assert e == 200, (e, r)
    return r


def ajustes():
    return v2('ajustes', {})[1]


def ciclo(n, o, op, vivo=None, gancho=None, mirar=None):
    """Lo que toda operación cumple. op(): la operación con su hash de ahora. mirar(): foto de lo que toca. Devuelve lo operado."""
    mirar = mirar or foto
    t0, x0 = mirar(), op()
    e, x = pide(o, x0, simular=True)
    ok(e == 200 and x['simulado'] and x['cambios'][0]['id'] is None and mirar() == t0, f'{n}: simular no escribe', x)
    e, x = pide(o, {**x0, 'hash': '0' * 16})
    ok(e == 409 and x['code'] == 'kiju_cambiada' and mirar() == t0, f'{n}: hash cambiado', x)
    if gancho:
        aux('opcion', 0, {'kiju_prueba_falla': gancho})
        e, x = pide(o, x0)
        aux('opcion', 0, {'kiju_prueba_falla': None})
        ok(e >= 400 and x.get('code') == 'kiju_guardado_distinto' and mirar() == t0, f'{n}: otro plugin falla ({gancho}) y queda como estaba', (e, x, cambio_unico(t0, mirar())))
    aux('opcion', 0, {'kiju_connector_read_only': True})
    e, x = pide(o, x0)
    ok(e == 423 and mirar() == t0, f'{n}: solo lectura', x)
    aux('opcion', 0, {'kiju_connector_read_only': False})
    k = f'p21:{uuid.uuid4()}'
    e, x = pide(o, x0, clave=k)
    ok(e == 200 and x.get('ok') and mirar() != t0, f'{n}: se hace', x)
    if e != 200:
        return None
    t1, id = mirar(), x['cambios'][0]['id']
    e, y = pide(o, x0, clave=k)
    ok(e == 200 and y['repetido'] and y['cambios'] == x['cambios'] and mirar() == t1, f'{n}: clave repetida', y)
    aux('cortar', 0, {'clave': k})
    e, y = pide(o, x0, clave=k)
    ok(e == 200 and y['repetido'] and [c['id'] for c in y['cambios']] == [id] and mirar() == t1, f'{n}: cortada tras escribir', (e, y))
    ok(estado(id) == ['vigente'], f'{n}: comprobar', estado(id))
    if vivo:
        vivo(x)
    e, y = deshacer(id)
    ok(e == 200 and y.get('estado') == 'deshecho' and mirar() == t0, f'{n}: deshacer deja todo idéntico', (y, cambio_unico(t0, mirar())))
    ok(estado(id) == ['deshecho'] and deshacer(id)[1].get('estado') == 'ya_deshecho', f'{n}: deshecho')
    return x


def hazlo(n, o, ops):
    e, x = pide(o, ops)
    ok(e == 200, n, x)
    return [c['id'] for c in x['cambios']] if e == 200 else []


def atras(n, ids, t0, mirar=foto):
    r = [deshacer(i)[1].get('estado') for i in ids]
    ok(r == ['deshecho'] * len(ids) and mirar() == t0, n, (r, cambio_unico(t0, mirar())))


def rechaza(n, o, op, *codigos):
    t0 = foto()
    e, x = pide(o, op)
    ok(e >= 400 and x.get('code') in codigos and foto() == t0, n, (e, x))


# --- Grupos -------------------------------------------------------------------------------------------------------------------

def g_estructura():
    e, r = v2('estructura', {})
    ok(e == 200 and set(r) >= {'menus', 'plantillas', 'portada', 'migas'}, 'estructura', r)
    m = [m for m in r['menus'] if m['objeto'] == {'tipo': 'menu', 'id': X['menu']}][0]
    ok([(q['texto'], q['padre']) for q in m['elementos']] == [('Inicio', None), ('Servicios', None), ('Cocinas', X['el']['Servicios']), ('Baños', X['el']['Servicios']), ('Azulejos', X['el']['Baños']), ('Contacto', None)], 'menú en orden', m)
    ok(m['elementos'][2]['objeto']['id'] == D['ids']['destino'] and m['elementos'][0]['objeto'] is None, 'menú dice a qué página lleva', m['elementos'][2])
    ok([q for q in r['menus'] if q['objeto'].get('subtipo') == 'wp_navigation' and q['nombre'] == 'Kiju bloques'], 'menú de bloques')
    pl = {str(p['objeto']['id']): p for p in r['plantillas']}
    for id, zona in ((X['tel'], 'otra'), (X['div'], 'cabecera'), ('block-901', 'pie'), ('text-902', 'pie'), ('custom_html-903', 'pie')):
        ok(str(id) in pl and pl[str(id)]['zona'] == zona and pl[str(id)]['editable'], f'plantilla {id}', pl.get(str(id)))
    partes = [p for p in r['plantillas'] if p['objeto']['subtipo'] == 'wp_template_part']
    ok({p['zona'] for p in partes} >= {'cabecera', 'pie'} and all('//' in p['objeto']['id'] for p in partes), 'partes del tema', partes)
    ok(r['portada'] == {'tipo': 'entradas', 'objeto': None} and r['migas'] == {'pone': None}, 'portada y migas', (r['portada'], r['migas']))
    c = v2('sitio')[1]['capacidades']
    ok({'menu.anadir', 'menu.mover', 'estilo', 'migas.poner', 'boton_fijo'} <= set(c) and [q for q in c if q.startswith('seccion.insertar')], 'capacidades', c)
    ok(v2('leer', {'objeto': {'tipo': 'menu', 'id': 999999}})[0] == 404 and v2('leer', {'objeto': {'tipo': 'plantilla', 'id': '../../wp-config'}})[0] == 404, 'objetos que no existen')
    ok(v2('estructura', {}, secreto='0' * 64)[0] in (401, 403) and v2('ajustes', {}, secreto='0' * 64)[0] in (401, 403), 'sin firma buena no se lee')


def g_menu():
    o, el = {'tipo': 'menu', 'id': X['menu']}, X['el']
    h = lambda: lee(o)['hash']
    ver = lambda: [(q['texto'], next((p['texto'] for p in lee(o)['elementos'] if p['id'] == q['padre']), None)) for q in lee(o)['elementos']]
    base = ver()

    def anadido(x):
        v = lee(o)['elementos']
        q = [q for q in v if q['texto'] == 'Divi & < más'][0]
        ok(q['objeto'] and q['objeto']['id'] == D['ids']['divi4'] and q['padre'] == el['Servicios'], 'añadir enlaza como página', q)
        ok([z['texto'] for z in v].index('Divi & < más') == 3, 'añadir: en su sitio', v)
        p = publico(D['urls']['clasico'])[1]
        ok(re.search(r'<a href="[^"]*/reformas-en-divi/"[^>]*>Divi (?:&amp;|&#038;) &lt; más</a>', p), 'añadir: se ve en la web')
    ciclo('menú añadir', o, lambda: {'op': 'menu.anadir', 'hash': h(), 'texto': 'Divi & < más<img src=x onerror=y>', 'url': '/reformas-en-divi/', 'padre': el['Servicios'], 'despues_de': el['Cocinas']}, anadido, 'added_post_meta')
    ciclo('menú añadir suelto', o, lambda: {'op': 'menu.anadir', 'hash': h(), 'texto': 'Mapa', 'url': 'https://ejemplo.com/mapa', 'despues_de': el['Inicio']}, lambda x: ok(ver()[1] == ('Mapa', None), 'añadir en medio', ver()), 'save_post')
    ciclo('menú editar', o, lambda: {'op': 'menu.editar', 'hash': h(), 'elemento': el['Baños'], 'texto': 'Baños y aseos', 'url': 'tel:+34900000000'},
          lambda x: ok('<a href="tel:+34900000000">Baños y aseos</a>' in publico(D['urls']['clasico'])[1], 'editar: se ve'), 'updated_post_meta')
    ciclo('menú editar a página', o, lambda: {'op': 'menu.editar', 'hash': h(), 'elemento': el['Contacto'], 'url': D['urls']['clasico']}, lambda x: ok(lee(o)['elementos'][-1]['objeto']['id'] == D['ids']['clasico'], 'editar: pasa a página'))
    ciclo('menú quitar', o, lambda: {'op': 'menu.quitar', 'hash': h(), 'elemento': el['Baños']}, lambda x: ok(ver() == [q if q[0] != 'Azulejos' else ('Azulejos', 'Servicios') for q in base if q[0] != 'Baños'], 'quitar: los hijos suben', ver()), 'deleted_post')
    ciclo('menú mover', o, lambda: {'op': 'menu.mover', 'hash': h(), 'elemento': el['Servicios'], 'despues_de': el['Contacto']}, lambda x: ok([q[0] for q in ver()] == ['Inicio', 'Contacto', 'Servicios', 'Cocinas', 'Baños', 'Azulejos'], 'mover: arrastra lo suyo', ver()))
    ciclo('menú mover dentro', o, lambda: {'op': 'menu.mover', 'hash': h(), 'elemento': el['Contacto'], 'padre': el['Servicios']}, lambda x: ok(('Contacto', 'Servicios') in ver(), 'mover: cuelga de otro', ver()), 'updated_post_meta')

    # Alguien lo cambia después.
    t0 = foto()
    a, = hazlo('editar para divergir', o, {'op': 'menu.editar', 'hash': h(), 'elemento': el['Inicio'], 'texto': 'Portada'})
    b, = hazlo('otro cambio encima', o, {'op': 'menu.editar', 'hash': h(), 'elemento': el['Inicio'], 'texto': 'Casa'})
    t = foto()
    y = deshacer(a)[1]
    ok(y['estado'] == 'divergido' and not y['ok'] and foto() == t and estado(a) == ['divergido'], 'menú editado después: divergido', y)
    atras('menú: en orden inverso vuelve', [b, a], t0)
    # Quitar y mover otra cosa por medio: vuelve junto al que tenía delante.
    q, = hazlo('quitar', o, {'op': 'menu.quitar', 'hash': h(), 'elemento': el['Baños']})
    m, = hazlo('mover por medio', o, {'op': 'menu.mover', 'hash': h(), 'elemento': el['Contacto'], 'despues_de': el['Inicio']})
    ok(deshacer(q)[1]['estado'] == 'deshecho' and [z[0] for z in ver()] == ['Inicio', 'Contacto', 'Servicios', 'Cocinas', 'Baños', 'Azulejos'], 'deshacer quitar con el menú ya movido', ver())
    ok(deshacer(m)[1]['estado'] == 'deshecho' and ver() == base, 'y deshacer el movimiento', ver())
    # Añadir, colgarle algo y deshacer: lo colgado no se pierde.
    a, = hazlo('añadir padre', o, {'op': 'menu.anadir', 'hash': h(), 'texto': 'Nuevo', 'url': 'https://ejemplo.com/n'})
    nuevo = lee(o)['elementos'][-1]['id']
    hazlo('colgar', o, {'op': 'menu.mover', 'hash': h(), 'elemento': el['Contacto'], 'padre': nuevo})
    ok(deshacer(a)[1]['estado'] == 'deshecho' and ('Contacto', None) in ver(), 'deshacer añadir conserva lo que colgaba', ver())
    php(QUITAR); D.update(preparar()); X.update(json.loads(php(MONTAR).split('KIJU_JSON', 1)[1].strip().splitlines()[0]))
    o, el = {'tipo': 'menu', 'id': X['menu']}, X['el']
    ids = hazlo('dos ediciones a la vez', o, [{'op': 'menu.editar', 'hash': h(), 'elemento': el['Inicio'], 'texto': 'A'}, {'op': 'menu.editar', 'hash': h(), 'elemento': el['Contacto'], 'texto': 'B'}])
    ok(len(ids) == 2 and [deshacer(i)[1]['estado'] for i in ids] == ['deshecho'] * 2, 'y deshacer las dos')
    for u in ('javascript:alert(1)', 'data:text/html,x', '//otra.com', 'http://otra.com/', ''):
        rechaza(f'menú url {u!r}', o, {'op': 'menu.anadir', 'hash': h(), 'texto': 'x', 'url': u}, 'kiju_valor')
    rechaza('menú sin texto', o, {'op': 'menu.anadir', 'hash': h(), 'texto': ' ', 'url': '/'}, 'kiju_valor')
    rechaza('menú elemento de otro sitio', o, {'op': 'menu.quitar', 'hash': h(), 'elemento': D['ids']['clasico']}, 'kiju_valor')
    rechaza('menú dentro de sí mismo', o, {'op': 'menu.mover', 'hash': h(), 'elemento': el['Servicios'], 'padre': el['Azulejos']}, 'kiju_valor')
    rechaza('menú no admite textos', o, {'op': 'texto.borrar', 'ref': 'c:0', 'hash': 'x'}, 'kiju_no_editable')
    rechaza('operación de menú en una página', obj(D['ids']['clasico']), {'op': 'menu.quitar', 'hash': 'x', 'elemento': 1}, 'kiju_no_editable')


def g_menu_bloques():
    o = {'tipo': 'entrada', 'id': X['nav']}
    r = lee(o)
    h = lambda: lee(o)['hash']
    ver = lambda: [(q['texto'], q['padre'] is not None) for q in lee(o)['elementos']]
    ids = {q['texto']: q['id'] for q in r['elementos']}
    ok(ver() == [('Inicio & más', False), ('Servicios', False), ('Cocinas', True), ('Contacto', False)], 'bloques: leer', r['elementos'])
    ciclo('bloques añadir', o, lambda: {'op': 'menu.anadir', 'hash': h(), 'texto': 'Divi & < b', 'url': '/reformas-en-divi/', 'padre': ids['Servicios']},
          lambda x: ok(ver()[3] == ('Divi & < b', True) and lee(o)['elementos'][3]['objeto']['id'] == D['ids']['divi4'], 'bloques: añadido dentro', lee(o)['elementos']), 'post_updated')
    ciclo('bloques añadir a uno sin hijos', o, lambda: {'op': 'menu.anadir', 'hash': h(), 'texto': 'Mapa', 'url': 'https://ejemplo.com/mapa', 'padre': ids['Contacto']}, lambda x: ok(ver()[-1] == ('Mapa', True), 'bloques: pasa a submenú', ver()))
    ciclo('bloques editar', o, lambda: {'op': 'menu.editar', 'hash': h(), 'elemento': ids['Contacto'], 'texto': 'Llámanos', 'url': 'tel:900'}, lambda x: ok(lee(o)['elementos'][-1]['url'] == 'tel:900', 'bloques: editado'))
    ciclo('bloques quitar', o, lambda: {'op': 'menu.quitar', 'hash': h(), 'elemento': ids['Servicios']}, lambda x: ok(ver() == [('Inicio & más', False), ('Cocinas', False), ('Contacto', False)], 'bloques: los hijos suben', ver()))
    ciclo('bloques mover', o, lambda: {'op': 'menu.mover', 'hash': h(), 'elemento': ids['Contacto'], 'despues_de': ids['Inicio & más']}, lambda x: ok([q[0] for q in ver()] == ['Inicio & más', 'Contacto', 'Servicios', 'Cocinas'], 'bloques: movido', ver()))
    a, = hazlo('bloques editar para divergir', o, {'op': 'menu.editar', 'hash': h(), 'elemento': ids['Contacto'], 'texto': 'Hablemos'})
    aux('editar', X['nav'], {'de': 'Hablemos', 'a': 'Habla ya'})
    t = foto()
    ok(deshacer(a)[1]['estado'] == 'divergido' and foto() == t, 'bloques: editado después, divergido')
    aux('editar', X['nav'], {'de': 'Habla ya', 'a': 'Hablemos'})
    ok(deshacer(a)[1]['estado'] == 'deshecho', 'bloques: y vuelve')
    rechaza('bloques url mala', o, {'op': 'menu.anadir', 'hash': h(), 'texto': 'x', 'url': 'javascript:alert(1)'}, 'kiju_valor')


def g_plantillas():
    casos = [('plantilla de Elementor', X['tel'], 'Pie de Elementor', 'updated_post_meta'), ('cabecera de Divi', X['div'], 'Cabecera de Divi', 'post_updated'),
             ('widget de bloque', 'block-901', 'Widget de bloque', 'update_option_widget_block'), ('widget de texto', 'text-902', 'Widget de texto', None), ('widget HTML', 'custom_html-903', 'Widget HTML', None)]
    for n, id, t, g in casos:
        o = {'tipo': 'plantilla', 'id': id}
        s = lambda: seg(lee(o), t)
        ciclo(f'{n}: enlace', o, lambda: {'op': 'texto.enlace', 'ref': s()['ref'], 'hash': s()['hash'], 'ancla': 'pintura', 'n': 1, 'url': P.ENLACE},
              lambda x: ok(not str(id).count('-') or 'reformas-de-cocinas/">pintura</a>' in publico(D['urls']['clasico'])[1], f'{n}: se ve en la web'), g)
        rechaza(f'{n}: sin metadatos', o, {'op': 'meta', 'hash': 'x', 'titulo': 'x'}, 'kiju_no_editable')
    # Parte del tema: nace una copia al cambiarla y desaparece al deshacer.
    php(TEMA)
    try:
        o = {'tipo': 'plantilla', 'id': 'kiju-tema//pie'}
        ok([p for p in v2('estructura', {})[1]['plantillas'] if p['objeto']['id'] == 'kiju-tema//pie' and p['zona'] == 'pie' and p['editable']], 'parte del tema en la lista')
        q = seg(lee(o), 'Pie del tema')

        def visto(x):
            ok('Texto de Brain' in publico(ORIGEN + '/')[1] and x['objeto'] == {'tipo': 'plantilla', 'id': 'kiju-tema//pie', 'subtipo': 'wp_template_part'}, 'parte del tema: se ve', x['objeto'])
        ciclo('parte del tema', o, lambda: {'op': 'texto.sustituir', 'ref': q['ref'], 'hash': q['hash'], 'html': 'Texto de Brain'}, visto, 'post_updated')
        ok('Pie del tema' in publico(ORIGEN + '/')[1], 'parte del tema: vuelve la del archivo')
    finally:
        php(TEMA_FUERA)
    # Dos cambios, uno encima de otro, en un widget.
    o = {'tipo': 'plantilla', 'id': 'text-902'}
    t0 = foto()
    a, = hazlo('widget: primero', o, {'op': 'texto.sustituir', 'ref': seg(lee(o), 'Otro')['ref'], 'hash': seg(lee(o), 'Otro')['hash'], 'html': 'Cambio uno'})
    b, = hazlo('widget: encima', o, {'op': 'texto.sustituir', 'ref': seg(lee(o), 'Cambio')['ref'], 'hash': seg(lee(o), 'Cambio')['hash'], 'html': 'Cambio dos'})
    y = deshacer(a)[1]
    ok(y['estado'] == 'divergido' and y.get('deshacer_antes') == [b], 'widget: dice cuál va antes', y)
    atras('widget: y vuelve', [b, a], t0)
    f = v2('registro', {'limite': 200})[1]
    ok('text-902' in json.dumps(f), 'el registro nombra el widget', f)


SECCIONES = {
    'llamada': {'tipo': 'llamada', 'titulo': '¿Hablamos & ya? [x]', 'texto': 'Te <strong>llamamos</strong>.', 'boton': {'texto': 'Pedir cita', 'url': '/reformas-de-cocinas/'}, 'fondo': 'marca'},
    'tarjetas': {'tipo': 'tarjetas', 'titulo': 'Qué hacemos', 'elementos': [{'titulo': f'Tarjeta {i}', 'texto': f'Texto {i}.', 'enlace': '/reformas-de-cocinas/' if i == 1 else None} for i in range(1, 5)], 'columnas': 3, 'fondo': 'claro'},
    'preguntas': {'tipo': 'preguntas', 'titulo': 'Dudas', 'elementos': [{'titulo': '¿Cuánto tarda?', 'texto': 'Dos <em>semanas</em>.'}, {'titulo': '¿Y "cuánto" cuesta?', 'texto': 'Depende.'}]},
    'resenas': {'tipo': 'resenas', 'elementos': [{'texto': 'Muy bien todo.', 'autor': 'Ana P.', 'origen': 'Google'}, {'texto': 'Repetiría.', 'autor': 'Luis'}]},
    'pasos': {'tipo': 'pasos', 'titulo': 'Cómo trabajamos', 'elementos': [{'titulo': 'Visita', 'texto': 'Vamos a verte.'}, {'titulo': 'Obra', 'texto': 'La hacemos.'}]},
    'datos': {'tipo': 'datos', 'elementos': [{'titulo': '25 años', 'texto': 'de oficio'}, {'titulo': '+300', 'texto': 'obras'}], 'fondo': 'marca'},
    'texto_imagen': {'tipo': 'texto_imagen', 'titulo': 'Nuestra cocina', 'texto': 'Hecha a medida.', 'boton': {'texto': 'Ver', 'url': 'https://ejemplo.com/ver'}},
}


def php_r(cod, **env):
    """PHP con WordPress cargado; lo que quede en «$r» vuelve como JSON."""
    t = "<?php $_SERVER += array('HTTP_HOST'=>'127.0.0.1:8099','REQUEST_URI'=>'/','SERVER_PROTOCOL'=>'HTTP/1.1','REQUEST_METHOD'=>'GET'); $r=null; require '/var/www/html/wp-load.php'; " + cod + ' echo "\nKIJU_R".wp_json_encode($r);'
    s = subprocess.run(['docker', 'exec', '-i', '-u', '33:33', *[x for k, v in env.items() for x in ('-e', f'{k}={v}')], 'kiju_wp_test', 'php', '-d', 'memory_limit=512M'], input=t.encode(), capture_output=True)
    if b'KIJU_R' not in s.stdout:
        raise RuntimeError(f'php: {s.stderr[-900:]!r} {s.stdout[-900:]!r}')
    return json.loads(s.stdout.decode('utf8').rsplit('KIJU_R', 1)[1])


def g_colores():
    """Elementor pinta lo nuevo con los colores de fábrica de la web: si allí el principal es casi blanco, los títulos no se ven."""
    kit = "$k = intval(get_option('elementor_active_kit')); "
    antes = php_r(kit + "$r = get_post_meta($k, '_elementor_page_settings', true);")
    c = lambda **q: [{'_id': i, 'title': i, 'color': v} for i, v in q.items()]
    pon = lambda **q: php_r(kit + "$a = get_post_meta($k, '_elementor_page_settings', true); $a = is_array($a) ? $a : array(); $a['system_colors'] = json_decode(getenv('C'), true); update_post_meta($k, '_elementor_page_settings', $a);", C=json.dumps(c(**q)))
    w = lambda i, tipo, **a: {'id': i, 'elType': 'widget', 'widgetType': tipo, 'settings': a, 'elements': []}
    caja = lambda i, hijos, **a: {'id': i, 'elType': 'container', 'settings': a, 'isInner': False, 'elements': hijos}
    roja = caja('cc00009', [w('cc0000a', 'heading', title='Llama ya', title_color='#FFFFFF', typography_typography='custom', typography_font_family='Lobster'), w('cc0000b', 'heading', title='Otra', title_color='#FFFFFF')], background_background='classic', background_color='#C7122C')
    fin = w('cc00003', 'text-editor', editor='<p>Final de la página.</p>')
    propia = {'typography_typography': 'custom', 'typography_font_family': 'Roboto'}
    casos = {
        'como decoranwo': ([caja('cc00001', [w('cc00002', 'heading', title='Oficinas', title_color='#333333', **propia), {**fin, 'settings': {**fin['settings'], 'text_color': '#626161', **propia}}]), roja], '#333333', '#626161', 'Roboto'),
        'sin títulos en la página': ([caja('cc00001', [fin]), roja], '#272727', None, None),
        'web oscura': ([caja('cc00001', [w('cc00002', 'heading', title='Noche', title_color='#ffffff'), {**fin, 'settings': {**fin['settings'], 'text_color': '#eeeeee'}}])], '#ffffff', '#eeeeee', None),
        'cabecera pintada por el tema': ([caja('cc00001', [w('cc00002', 'heading', title='Hola', title_color='#ffffff')]), caja('cc00005', [fin])], '#272727', None, None),
        'color global': ([caja('cc00001', [w('cc00002', 'heading', title='Azul', __globals__={'title_color': 'globals/colors?id=secondary'}), fin])], '#024494', None, None),
    }
    ids = []
    try:
        pon(primary='#F8FBFC', secondary='#024494', text='#272727', accent='#222222')
        for n, (arbol, titulo, texto, letra) in casos.items():
            id = php_r("$r = wp_insert_post(array('post_type'=>'page','post_status'=>'publish','post_title'=>'Colores')); update_post_meta($r,'_elementor_edit_mode','builder'); update_post_meta($r,'_elementor_template_type','wp-page'); update_post_meta($r,'_elementor_version',ELEMENTOR_VERSION); update_post_meta($r,'_elementor_data',wp_slash(getenv('DATOS')));", DATOS=json.dumps(arbol))
            ids.append(id)
            for t in ('pasos', 'preguntas', 'resenas'):
                q = seg(leer(id), 'Final de la página.')
                a, = hazlo(f'colores {n}, {t}', obj(id), {'op': 'seccion.insertar', 'ref': q['ref'], 'hash': q['hash'], 'posicion': 'despues', 'seccion': SECCIONES[t]}) or [0]
                d = json.loads(php_r(f"$r = get_post_meta({id}, '_elementor_data', true);"))
                nuevos = []
                anda = lambda els, dentro: [(nuevos.append((e.get('widgetType'), e['settings'])) if dentro and e.get('widgetType') else None, anda(e['elements'], dentro or 'kiju-seccion' in (e['settings'].get('css_classes', '') if e['settings'] else ''))) for e in els]
                anda(d, False)
                clave = {'heading': ('title_color', None, ''), 'icon-box': ('title_color', 'description_color', 'title_'), 'accordion': ('title_color', 'content_color', 'title_'), 'testimonial': ('name_text_color', 'content_content_color', 'name_')}
                ok(nuevos and all(s.get(clave[k][0]) == titulo and (not clave[k][1] or s.get(clave[k][1]) == texto) and s.get(clave[k][2] + 'typography_font_family') == letra for k, s in nuevos), f'colores {n}, {t}: color y letra', nuevos)
                ok(deshacer(a)[1]['estado'] == 'deshecho', f'colores {n}, {t}: deshecho')
        q = seg(leer(ids[0]), 'Final de la página.')
        a, = hazlo('cuatro pasos', obj(ids[0]), {'op': 'seccion.insertar', 'ref': q['ref'], 'hash': q['hash'], 'posicion': 'despues', 'seccion': {'tipo': 'pasos', 'elementos': [{'titulo': f'P{i}', 'texto': 'x'} for i in range(4)]}}) or [0]
        ok('"grid_columns_grid":{"unit":"fr","size":4' in php_r(f"$r = get_post_meta({ids[0]}, '_elementor_data', true);"), 'cuatro pasos: en una fila')
        deshacer(a)
        # Donde la tableta no baja a dos columnas, cuatro van de dos en dos.
        for ed, si in (('clasico', '100%/2 - 24px'), ('gutenberg', None), ('divi4', '1_4,1_4,1_4,1_4')):
            q = seg(leer(D['ids'][ed]), 'Nuestros servicios')
            a, = hazlo(f'cuatro en {ed}', obj(D['ids'][ed]), {'op': 'seccion.insertar', 'ref': q['ref'], 'hash': q['hash'], 'posicion': 'despues', 'seccion': {'tipo': 'pasos', 'elementos': [{'titulo': f'P{i}', 'texto': 'x'} for i in range(4)]}}) or [0]
            t = crudo(D['ids'][ed])['fila']['post_content']
            ok(si in t if si else t[t.find('kiju-seccion-pasos'):].split('<!-- /wp:group')[0].count('<!-- wp:columns') == 2, f'cuatro en {ed}: reparto', t[t.find('kiju-seccion') - 200:][:900])
            deshacer(a)
        # El color de la web no es un blanco roto: se usa el siguiente que sirva.
        q = seg(leer(ids[0]), 'Final de la página.')
        a, = hazlo('colores: marca', obj(ids[0]), {'op': 'seccion.insertar', 'ref': q['ref'], 'hash': q['hash'], 'posicion': 'despues', 'seccion': SECCIONES['llamada']}) or [0]
        d = php_r(f"$r = get_post_meta({ids[0]}, '_elementor_data', true);")
        ok('id=accent' in d and '"background_color":"#222222"' in d and '"title_color":"#ffffff"' in d, 'colores: la marca se ve', d[-1500:])
        deshacer(a)
        pon(primary='#FFED00', secondary='#024494', text='#272727', accent='#222222')
        q = seg(leer(ids[0]), 'Final de la página.')
        a, = hazlo('colores: marca amarilla', obj(ids[0]), {'op': 'seccion.insertar', 'ref': q['ref'], 'hash': q['hash'], 'posicion': 'despues', 'seccion': SECCIONES['llamada']}) or [0]
        d = php_r(f"$r = get_post_meta({ids[0]}, '_elementor_data', true);")
        ok('id=primary' in d and '"background_color":"#ffed00"' in d and '"title_color":"#111111"' in d, 'colores: marca amarilla, con letra oscura', d[-1500:])
        deshacer(a)
        # Con unos colores normales no se fija ninguno: mandan los de la web.
        pon(primary='#024494', secondary='#54595f', text='#272727', accent='#222222')
        q = seg(leer(ids[1]), 'Final de la página.')
        a, = hazlo('colores: web normal', obj(ids[1]), {'op': 'seccion.insertar', 'ref': q['ref'], 'hash': q['hash'], 'posicion': 'despues', 'seccion': SECCIONES['pasos']}) or [0]
        d = json.loads(php_r(f"$r = get_post_meta({ids[1]}, '_elementor_data', true);"))
        ok('title_color' not in json.dumps(d[1]) and 'description_color' not in json.dumps(d[1]), 'colores: web normal, sin tocar', d[1])
    finally:
        php_r('foreach (json_decode(getenv("IDS")) as $i) { wp_delete_post($i, true); }', IDS=json.dumps(ids))
        php_r(kit + "$a = json_decode(getenv('A'), true); $a ? update_post_meta($k, '_elementor_page_settings', $a) : delete_post_meta($k, '_elementor_page_settings');", A=json.dumps(antes))


def g_secciones():
    SECCIONES['texto_imagen']['imagen'] = {'medio_id': D['ids']['cocina'], 'alt': 'Cocina "blanca" & luz'}
    php('update_post_meta(%d, "_wp_attachment_image_alt", "Ya tenía");' % D['ids']['cocina'])  # Que Elementor no tenga que tocar la biblioteca.
    textos = {'llamada': ['¿Hablamos & ya? [x]', 'Te llamamos.'], 'tarjetas': ['Qué hacemos', 'Tarjeta 1', 'Texto 4.'], 'preguntas': ['¿Cuánto tarda?', 'Dos semanas.'], 'resenas': ['Muy bien todo.'], 'pasos': ['1. Visita', 'La hacemos.'], 'datos': ['25 años', 'obras'], 'texto_imagen': ['Nuestra cocina', 'Hecha a medida.']}
    for ed in ('clasico', 'gutenberg', 'divi4', 'divi4_bloques', 'elementor'):
        id, url = D['ids'][ed], D['urls'][ed]
        o = obj(id)
        mirar = lambda: contenido(crudo(id))
        publico(url)
        p0 = publico(url)[1]
        ancla = lambda: seg(leer(id), 'Nuestros servicios')
        for i, (t, s) in enumerate(SECCIONES.items()):
            def visto(x):
                r = leer(id)
                j = [q['texto'] for q in r['segmentos']]
                # En Divi, los títulos de los módulos son atributos: no salen como segmentos.
                ok(all(q in j or ('_builder_version' in crudo(id)['fila']['post_content'] and q in ('Tarjeta 1', '¿Cuánto tarda?', '1. Visita')) for q in textos[t]), f'{ed} {t}: se lee', (textos[t], j[:25]))
                e, p = publico(url)
                ok(e == 200 and 'kiju-seccion' in p and all(P.H.escape(q.split(' & ')[0].split('[')[0], quote=False) in P.H.unescape(p) or q in P.H.unescape(p) for q in (['25 años'] if t == 'datos' else ['Tarjeta 4'] if t == 'tarjetas' else [])), f'{ed} {t}: se ve en la web', e)
                ok('console.log("reformas de cocinas")' in p and 'maps/embed?pb=!1m18!2sKiju' in p, f'{ed} {t}: lo demás sigue')
                ok('Fatal error' not in p and 'wp:kiju' not in p, f'{ed} {t}: sin errores')
                if 'boton' in s:
                    ok([q for q in r['enlaces'] if q['texto'] == s['boton']['texto']], f'{ed} {t}: botón con enlace', r['enlaces'])
                open(os.path.join(os.environ.get('TEMP', '.'), f'k21-{ed}-{t}.html'), 'w', encoding='utf8').write(p)
            ciclo(f'{ed} {t}', o, lambda: {'op': 'seccion.insertar', 'ref': ancla()['ref'], 'hash': ancla()['hash'], 'posicion': 'antes' if i % 2 else 'despues', 'seccion': s}, visto,
                  ('updated_post_meta' if ed == 'elementor' else 'post_updated') if not i else None, mirar)
        hace = lambda p: re.sub(r'\d+ (?:second|minute)s? ago', '', p)  # El tema enseña hace cuánto se publicó cada entrada.
        ok(hace(publico(url)[1]) == hace(p0), f'{ed}: la página pública vuelve igual', cambio_unico(p0, publico(url)[1]))
        # Borrar la nuestra y solo la nuestra.
        t0 = mirar()
        a, = hazlo(f'{ed}: poner', o, {'op': 'seccion.insertar', 'ref': ancla()['ref'], 'hash': ancla()['hash'], 'posicion': 'despues', 'seccion': SECCIONES['pasos']}) or [0]
        t1 = mirar()
        q = lambda: seg(leer(id), 'La hacemos.')
        ciclo(f'{ed} borrar sección', o, lambda: {'op': 'seccion.borrar', 'ref': q()['ref'], 'hash': q()['hash']}, lambda x: ok('kiju-seccion' not in mirar(), f'{ed}: ya no está'), None, mirar)
        ok(mirar() == t1, f'{ed}: borrar y deshacer', cambio_unico(t1, mirar()))
        # Un texto cambiado dentro, por nosotros y por otro.
        z = q()
        b, = hazlo(f'{ed}: texto dentro', o, {'op': 'texto.sustituir', 'ref': z['ref'], 'hash': z['hash'], 'html': 'La hacemos bien.'}) or [0]
        t = mirar()
        y = deshacer(a)[1]
        ok(y['estado'] == 'divergido' and mirar() == t, f'{ed}: sección cambiada después, divergido', y)
        ok(y.get('deshacer_antes') == [b], f'{ed}: dice cuál deshacer antes', y)
        atras(f'{ed}: en orden vuelve', [b, a], t0, mirar)
        x = ancla()
        rechaza(f'{ed}: no borra lo que no es suyo', o, {'op': 'seccion.borrar', 'ref': x['ref'], 'hash': x['hash']}, 'kiju_no_editable')
        base = {'op': 'seccion.insertar', 'ref': x['ref'], 'hash': x['hash'], 'posicion': 'despues'}
        for n, s in (('script', {**SECCIONES['pasos'], 'texto': '<script>alert(1)</script>'}), ('javascript', {**SECCIONES['llamada'], 'boton': {'texto': 'x', 'url': 'javascript:alert(1)'}}), ('enlace de tarjeta', {'tipo': 'tarjetas', 'elementos': [{'titulo': 'a', 'texto': 'b', 'enlace': 'data:text/html,x'}]}),
                     ('tipo', {'tipo': 'carrusel'}), ('fondo', {**SECCIONES['pasos'], 'fondo': 'red;x'}), ('columnas', {**SECCIONES['pasos'], 'columnas': 9}), ('sin elementos', {'tipo': 'pasos', 'elementos': []}), ('imagen ajena', {**SECCIONES['texto_imagen'], 'imagen': {'medio_id': 999999, 'alt': ''}})):
            rechaza(f'{ed}: sección mala ({n})', o, {**base, 'seccion': s}, 'kiju_valor')
        e, y = pide(o, {**base, 'seccion': {'tipo': 'pasos', 'titulo': '"><img src=x onerror=alert(1)>[aviso]', 'elementos': [{'titulo': '" onclick="x', 'texto': 'x<b onclick="y()">z</b>'}]}})
        ok(e in (200, 422), f'{ed}: título hostil', y)
        if e == 200:
            p = publico(url)[1]
            ok('<img src=x' not in p and 'onclick="y' not in p and ' onclick="x"' not in p, f'{ed}: título hostil queda como texto')
            atras(f'{ed}: y se quita', [y['cambios'][0]['id']], t0, mirar)
    # Página que es un solo grupo: la sección va dentro, junto al párrafo, no al final.
    o = obj(X['una'])
    s = seg(leer(X['una']), 'Primero')
    a, = hazlo('grupo único', o, {'op': 'seccion.insertar', 'ref': s['ref'], 'hash': s['hash'], 'posicion': 'despues', 'seccion': SECCIONES['pasos']})
    j = [q['texto'] for q in leer(X['una'])['segmentos']]
    ok(j[0] == 'Primero del grupo.' and j[1] == 'Cómo trabajamos' and j[-1] == 'Segundo del grupo.', 'grupo único: en medio', j)
    deshacer(a)
    # Elementor sin contenedores: secciones y columnas de siempre.
    php('\\Elementor\\Plugin::$instance->experiments; update_option("elementor_experiment-container", "inactive");')
    try:
        id = X['sec']
        t0 = contenido(crudo(id))
        s = seg(leer(id), 'Página con secciones')
        a, = hazlo('Elementor clásico', obj(id), {'op': 'seccion.insertar', 'ref': s['ref'], 'hash': s['hash'], 'posicion': 'despues', 'seccion': SECCIONES['tarjetas']}) or [0]
        ok('Tarjeta 4' in publico(f'{ORIGEN}/kiju-elementor-clasico/')[1] and '"elType":"container"' not in crudo(id)['metas']['_elementor_data'], 'Elementor clásico: se ve')
        atras('Elementor clásico: vuelve', [a], t0, lambda: re.sub(r'"_elementor_global_class_\w+": "1", ', '', contenido(crudo(id))))
    finally:
        php('delete_option("elementor_experiment-container");')
    id = D['ids']['elementor']
    # Alt vacío en la biblioteca: Elementor pinta ese, así que se rellena, y se deshace.
    php('delete_post_meta(%d, "_wp_attachment_image_alt");' % D['ids']['cocina'])
    s = seg(leer(id), 'Nuestros servicios')
    a, = hazlo('Elementor con imagen sin alt', obj(id), {'op': 'seccion.insertar', 'ref': s['ref'], 'hash': s['hash'], 'posicion': 'despues', 'seccion': SECCIONES['texto_imagen']})
    ok(crudo(D['ids']['cocina'])['metas'].get('_wp_attachment_image_alt') == 'Cocina "blanca" & luz', 'alt en la biblioteca')
    ok(deshacer(a)[1]['estado'] == 'deshecho' and not crudo(D['ids']['cocina'])['metas'].get('_wp_attachment_image_alt'), 'y se quita al deshacer')


def g_bloques():
    """texto.insertar con h4, botón e imagen; y enlace.editar con aria y texto."""
    b = [{'tipo': 'h4', 'html': 'Subtítulo cuatro'}, {'tipo': 'boton', 'texto': 'Pide & cita', 'url': 'tel:+34900111222'}, {'tipo': 'imagen', 'medio_id': D['ids']['bano'], 'alt': 'Baño "nuevo"'}]
    for ed in ('clasico', 'gutenberg', 'divi4', 'divi4_bloques', 'elementor'):
        id = D['ids'][ed]
        s = lambda: seg(leer(id), 'omos expertos' if ed != 'clasico' else 'Somos una empresa')

        def visto(x):
            r, p = leer(id), publico(D['urls'][ed])[1]
            ok(seg(r, 'Subtítulo cuatro')['tipo'] == 'h4' and re.search(r'<h4[^>]*>Subtítulo cuatro</h4>', p), f'{ed}: h4')
            ok([q for q in r['enlaces'] if q['url'] == 'tel:+34900111222'] and re.search(r'<a class="[^"]*button[^"]*" href="tel:\+34900111222"', p), f'{ed}: botón')
            ok([q for q in r['imagenes'] if q['medio_id'] == D['ids']['bano'] and q['alt'] == 'Baño "nuevo"'], f'{ed}: imagen', r['imagenes'])
        ciclo(f'{ed} bloques nuevos', obj(id), lambda: {'op': 'texto.insertar', 'ref': s()['ref'], 'hash': s()['hash'], 'posicion': 'despues', 'bloques': b}, visto, None, lambda: contenido(crudo(id)))
        for n, m in (('url', {'tipo': 'boton', 'texto': 'x', 'url': 'javascript:x'}), ('medio', {'tipo': 'imagen', 'medio_id': D['ids']['clasico'], 'alt': ''}), ('tipo', {'tipo': 'h1', 'html': 'x'})):
            rechaza(f'{ed}: bloque malo ({n})', obj(id), {'op': 'texto.insertar', 'ref': s()['ref'], 'hash': s()['hash'], 'posicion': 'despues', 'bloques': [m]}, 'kiju_valor')
        en = lambda t: [q for q in leer(id)['enlaces'] if q['texto'] == t][0]
        if ed != 'clasico':
            bt = lambda: en('Pedir presupuesto')
            ciclo(f'{ed} texto del botón', obj(id), lambda: {'op': 'enlace.editar', 'ref': bt()['ref'], 'hash': bt()['hash'], 'texto': 'Pide <precio & plazo'}, lambda x: ok(en('Pide <precio & plazo')['url'].startswith('https://ejemplo.com/pedir') and 'Pide <precio & plazo' in P.H.unescape(publico(D['urls'][ed])[1]), f'{ed}: botón con otro texto'), None, lambda: contenido(crudo(id)))
            ar = {'op': 'enlace.editar', 'ref': bt()['ref'], 'hash': bt()['hash'], 'aria': 'Pedir presupuesto de reforma'}
            if ed.startswith('divi4'):
                rechaza(f'{ed}: aria en un módulo', obj(id), ar, 'kiju_sin_capacidad')
            else:
                ciclo(f'{ed} aria', obj(id), lambda: ar, lambda x: ok('aria-label="Pedir presupuesto de reforma"' in publico(D['urls'][ed])[1], f'{ed}: aria en la web'), None, lambda: contenido(crudo(id)))
    id = X['enl']
    r = leer(id)['enlaces']
    m = lambda: contenido(crudo(id))
    q = lambda i: {'op': 'enlace.editar', 'ref': r[i]['ref'], 'hash': r[i]['hash']}
    ciclo('enlace texto, url, rel y aria a la vez', obj(id), lambda: {**q(0), 'texto': 'nuestras cocinas', 'url': P.ENLACE, 'rel': 'nofollow', 'aria': 'Ver "cocinas"'},
          lambda x: ok(re.search(r'<a (?=[^>]*rel="nofollow")(?=[^>]*aria-label="Ver &quot;cocinas&quot;")[^>]*href="[^"]*/reformas-de-cocinas/"[^>]*>nuestras cocinas</a>', crudo(id)['fila']['post_content']), 'enlace: todo junto', crudo(id)['fila']['post_content']), None, m)
    ciclo('aria en una imagen con enlace', obj(id), lambda: {**q(1), 'aria': 'Ver la foto'}, None, None, m)
    ciclo('texto dentro de negrita', obj(id), lambda: {**q(2), 'texto': 'precios < 1'}, lambda x: ok('<strong>precios &lt; 1</strong></a>' in crudo(id)['fila']['post_content'], 'conserva la negrita'), None, m)
    rechaza('texto de un enlace sin texto', obj(id), {**q(1), 'texto': 'x'}, 'kiju_no_editable')
    rechaza('texto de un enlace partido', obj(id), {**q(3), 'texto': 'x'}, 'kiju_no_editable')


def g_estilo():
    css = '.entry-content > p { color: #123456; background: url(/fondo.png) }\n@media (max-width: 600px) { h2 { font-size: 1.2rem } }'
    i = D['ids']
    for n, id, tipo, url in (('página', i['gutenberg'], 'entrada', D['urls']['gutenberg']), ('Divi 5', i['divi5'], 'entrada', D['urls']['divi5']), ('categoría', i['termino'], 'termino', D['urls']['termino'])):
        def visto(x):
            ok(css in publico(url)[1] and css not in publico(D['urls']['elementor'])[1], f'estilo {n}: solo ahí')
            ok(leer(id, tipo)['extras']['estilo']['css'] == css, f'estilo {n}: se lee')
        ciclo(f'estilo {n}', obj(id, tipo), lambda: {'op': 'estilo', 'hash': leer(id, tipo)['extras']['estilo']['hash'], 'css': css}, visto, None, (lambda: foto()) if tipo == 'termino' else (lambda: contenido(crudo(id))))
    ciclo('estilo de la web', None, lambda: {'op': 'estilo', 'hash': ajustes()['estilo']['hash'], 'css': css}, lambda x: ok(css in publico(D['urls']['elementor'])[1] and x['objeto'] is None, 'estilo de la web: se ve', x))
    t0 = foto()
    a, = hazlo('estilo uno', None, {'op': 'estilo', 'hash': ajustes()['estilo']['hash'], 'css': 'a{color:red}'})
    b, = hazlo('estilo dos', None, {'op': 'estilo', 'hash': ajustes()['estilo']['hash'], 'css': 'a{color:blue}'})
    y = deshacer(a)[1]
    ok(y['estado'] == 'divergido', 'estilo cambiado después: divergido', y)
    c, = hazlo('quitar estilo', None, {'op': 'estilo', 'hash': ajustes()['estilo']['hash'], 'css': None})
    atras('estilo: en orden vuelve', [c, b, a], t0)
    for m in ('a{background:url(https://malo.com/x.png)}', 'a{background:url(//malo.com/x)}', '@import "x.css";', '</style><script>alert(1)</script>', 'a{width:expression(alert(1))}', 'a{background:u\\72l(https://malo.com)}', 'a{behavior:url(/x.htc)}', 'a{-moz-binding:url(/x)}',
              'a{background:url(data:image/svg+xml,x)}', 'a{background:url("javascript:x")}', 'a{color:red', 'a{color:red}}', '/* abierto', 'a{content:"x}', 'x' * 8001, '', 7, 'a{background:image-set("https://malo.com/a.png" 1x)}', '@\\69mport "x";', 'a{background:url(\n"//malo.com/x")}'):
        rechaza(f'css malo {str(m)[:40]!r}', None, {'op': 'estilo', 'hash': ajustes()['estilo']['hash'], 'css': m}, 'kiju_valor')


def g_migas():
    h = lambda: ajustes()['migas']['hash']

    def visto(x):
        p = publico(D['urls']['clasico'])[1]
        ok(p.count('class="kiju-migas"') == 1 and '>Obras</a>' in p and '"BreadcrumbList"' in p, 'migas: se ven con sus datos', re.findall(r'<nav class="kiju-migas.*?</nav>', p))
        ok('kiju-migas"' in publico(D['urls']['elementor'])[1] and 'kiju-migas"' in publico(D['urls']['divi4'])[1], 'migas: también con maquetador')
        ok('kiju-migas"' not in publico(ORIGEN + '/')[1], 'migas: no en la portada')
        ok(ajustes()['migas']['activo'], 'migas: se leen')
    ciclo('migas', None, lambda: {'op': 'migas.poner', 'hash': h(), 'activo': True}, visto, None, lambda: str(ajustes()['comentarios']['activo']))
    rechaza('migas: valor malo', None, {'op': 'migas.poner', 'hash': h(), 'activo': 'si'}, 'kiju_valor')
    rechaza('migas: con objeto', obj(D['ids']['clasico']), {'op': 'migas.poner', 'hash': h(), 'activo': True}, 'kiju_valor')


def g_boton():
    h = lambda: ajustes()['boton_fijo']['hash']
    b = {'op': 'boton_fijo', 'activo': True, 'texto': 'Llámanos & ya', 'url': 'tel:+34 900 000 000', 'ambito': 'movil'}

    def visto(x):
        p = publico(ORIGEN + '/')[1]
        ok(p.count('class="kiju-boton-fijo"') == 1 and 'Llámanos &amp; ya</a>' in p and 'min-width:768px' in p, 'botón: se ve', re.findall('<a class="kiju-boton.*', p))
        ok(ajustes()['boton_fijo']['texto'] == 'Llámanos & ya', 'botón: se lee', ajustes())
        ok('body:has(.grecaptcha-badge[data-style="bottomright"]) .kiju-boton-fijo{bottom:88px}' in p, 'botón: no tapa el sello de reCAPTCHA')
    b['url'] = 'tel:+34900000000'
    ciclo('botón fijo', None, lambda: {**b, 'hash': h()}, visto)
    t0 = foto()
    a, = hazlo('botón uno', None, {**b, 'hash': h()})
    c, = hazlo('botón a WhatsApp', None, {**b, 'hash': h(), 'url': 'https://wa.me/34900000000', 'ambito': 'todo'})
    d, = hazlo('botón apagado', None, {'op': 'boton_fijo', 'hash': h(), 'activo': False})
    ok('kiju-boton-fijo' not in publico(ORIGEN + '/')[1], 'botón apagado')
    atras('botón: en orden vuelve', [d, c, a], t0)
    for n, m in (('url ajena', {'url': 'https://otra.com/'}), ('javascript', {'url': 'javascript:alert(1)'}), ('ámbito', {'ambito': 'x'}), ('texto vacío', {'texto': ''}), ('texto largo', {'texto': 'x' * 41})):
        rechaza(f'botón malo: {n}', None, {**b, 'hash': h(), **m}, 'kiju_valor')


def g_titulos():
    """La plantilla de título de Yoast y Rank Math: solo cambia el nombre de la web, se ve al momento y vuelve igual."""
    titulo = lambda u: html_titulo(publico(u)[1])
    html_titulo = lambda p: __import__('html').unescape(re.search(r'<title>(.*?)</title>', p, re.S).group(1)).strip()
    u, portada = D['urls']['clasico'], ORIGEN + '/'
    ok(ajustes()['titulos'] == {'pone': None, 'nombre': ajustes()['titulos']['nombre'], 'tipos': []} and 'seo.plantilla' not in v2('sitio')[1]['capacidades'], 'títulos: sin plugin de SEO no se ofrece', ajustes()['titulos'])

    def con(fuente, opcion):
        t = ajustes()['titulos']
        mia = lambda: next(x for x in ajustes()['titulos']['tipos'] if x['tipo'] == 'post')
        n = f'títulos {fuente}'
        ok(t['pone'] == fuente and {'post', 'page', 'tax:category'} <= {x['tipo'] for x in t['tipos'] if x['con_nombre']} and 'seo.plantilla' in v2('sitio')[1]['capacidades'], f'{n}: se leen', t)
        nombre, era, casa, cat = t['nombre'], titulo(u), titulo(portada), titulo(D['urls']['termino'])
        ok(era.endswith(nombre), f'{n}: antes acaba en el nombre de la web', era)
        mirar = lambda: json.dumps(php_r(f"$r = get_option('{opcion}');"), ensure_ascii=False, indent=0)
        def vivo(x):
            ok(titulo(u) == era[:-len(nombre)] + "Marca & Co" and titulo(portada) == casa and titulo(D['urls']['termino']) == cat, f'{n}: en la web, solo ese tipo', (era, titulo(u), titulo(portada)))
        op = lambda: {'op': 'seo.plantilla', 'tipo': 'post', 'hash': mia()['hash'], 'marca': 'Marca & Co'}
        ciclo(n, None, op, vivo, None, mirar)
        ok(titulo(u) == era, f'{n}: deshecho, el título vuelve', titulo(u))
        for m, v in (('variable', {'marca': '%%title%%'}), ('vacía', {'marca': ''}), ('larga', {'marca': 'x' * 31}), ('tipo', {'tipo': 'no_existe'})):
            rechaza(f'{n}: {m}', None, {**op(), **v}, 'kiju_valor')
        # Otro cambio después en otro tipo no impide deshacer el primero, ni lo pisa.
        t0 = mirar()
        otro = lambda k: next(x['hash'] for x in ajustes()['titulos']['tipos'] if x['tipo'] == k)
        e, x = pide(None, [{'op': 'seo.plantilla', 'tipo': k, 'hash': otro(k), 'marca': 'Marca'} for k in ('post', 'page')])
        ok(e == 200 and len(x['cambios']) == 2, f'{n}: dos tipos a la vez', x)
        rechaza(f'{n}: ya no lleva el nombre', None, {'op': 'seo.plantilla', 'tipo': 'post', 'hash': otro('post'), 'marca': 'Otra'}, 'kiju_no_editable')
        ok(deshacer(x['cambios'][0]['id'])[1].get('estado') == 'deshecho' and estado(x['cambios'][1]['id']) == ['vigente'], f'{n}: se deshace uno solo')
        ok(deshacer(x['cambios'][1]['id'])[1].get('estado') == 'deshecho' and mirar() == t0, f'{n}: los dos deshechos')
    for p, f, o in (('wordpress-seo', 'yoast', 'wpseo_titles'), ('seo-by-rank-math', 'rankmath', 'rank-math-options-titles')):
        aux('opcion', 0, {'rank_math_registration_skip': '1'})
        P.con_plugin([p], lambda: con(f, o))


def g_comentarios():
    i, u = D['ids']['clasico'], D['urls']['clasico']
    aux('opcion', 0, {'kiju_prueba_comentarios': '1'})
    c = php_r(f"$r = wp_insert_comment(array('comment_post_ID' => {i}, 'comment_content' => 'Hola <h1>mío</h1>', 'comment_approved' => 1));")
    try:
        h = lambda: ajustes()['comentarios']['hash']
        antes = publico(u)[1]
        ok('<h1 id="comments" class="page_title">1 Comentarios</h1>' in antes and 'data-ambito="si"' in antes, 'comentarios: el tema los pinta con H1')
        def visto(x):
            p = publico(u)[1]
            ok('<h2 id="comments" class="page_title">1 Comentarios</h2>' in p and 'data-ambito="si"' in p and 'Hola <h1>mío</h1>' in p, 'comentarios: H2, y lo escrito en un comentario no cambia', re.findall(r'<section id="comment-wrap".*?</section>', p, re.S))
        ciclo('rótulo de comentarios', None, lambda: {'op': 'comentarios.titulo', 'hash': h(), 'activo': True}, visto, None, lambda: str(ajustes()['comentarios']['activo']))
        ok('<h1 id="comments"' in publico(u)[1], 'comentarios: al deshacer vuelve el H1')
        rechaza('comentarios: ya está así', None, {'op': 'comentarios.titulo', 'hash': h(), 'activo': False}, 'kiju_valor')
        rechaza('comentarios: con objeto', {'tipo': 'entrada', 'id': i}, {'op': 'comentarios.titulo', 'hash': h(), 'activo': True}, 'kiju_valor')
    finally:
        php(f"wp_delete_comment({c}, true);")
        aux('opcion', 0, {'kiju_prueba_comentarios': None})


def g_crear():
    s = [SECCIONES['llamada'], SECCIONES['tarjetas'], SECCIONES['preguntas']]
    n = {'op': 'contenido.crear', 'subtipo': 'page', 'titulo': 'Página con secciones', 'bloques': [{'tipo': 'p', 'html': 'Entrada de la página.'}, {'tipo': 'boton', 'texto': 'Llama', 'url': 'tel:900'}], 'secciones': s}
    eds = [c.split('@')[1] for c in v2('sitio')[1]['capacidades'] if c.startswith('seccion.insertar@')] or v2('sitio')[1].get('editores') or []
    print('    editores:', eds)
    for ed in [None] + ['gutenberg', 'elementor'] + [q for q in ('clasico', 'divi4') if q in eds]:
        op = {**n, **({'editor': ed} if ed else {})}
        e, x = pide(None, op, simular=True)
        ok(e == 200, f'crear {ed}: simular', x)
        k = f'crear:{uuid.uuid4()}'
        e, x = pide(None, op, clave=k)
        ok(e == 200, f'crear {ed}', x)
        if e != 200:
            continue
        id = x['objeto']['id']
        r = leer(id)
        t = [q['texto'] for q in r['segmentos']]
        ok(r['editor'] == (ed or 'gutenberg') and r['estado'] == 'draft' and t[0] == 'Entrada de la página.' and 'Dos semanas.' in t and 'Texto 4.' in t, f'crear {ed}: se lee', (r['editor'], t))
        y = pide(None, op, clave=k)[1]
        ok(y['repetido'] and y['objeto'] == x['objeto'], f'crear {ed}: no duplica')
        ok(estado(x['cambios'][0]['id']) == ['vigente'], f'crear {ed}: vigente')
        e, y = pide(x['objeto'], {'op': 'contenido.estado', 'estado': 'publish', 'hash': r.get('hash_estado', '')})
        ok(deshacer(x['cambios'][0]['id'])[1].get('estado') in ('deshecho', 'divergido'), f'crear {ed}: deshacer')
        wp('post', 'delete', str(id), '--force')
    for q, m in (('editor que no hay', {'editor': 'bricks'}), ('sección mala', {'secciones': [{'tipo': 'x'}]}), ('sin secciones', {'secciones': []})):
        rechaza(f'crear: {q}', None, {**n, **m}, 'kiju_valor')
    a = {**n}
    a.pop('bloques')
    e, x = pide(None, a)
    ok(e == 200, 'crear solo con secciones', x)
    if e == 200:
        wp('post', 'delete', str(x['objeto']['id']), '--force')


def g_permisos():
    s = seg(leer(D['ids']['gutenberg']), 'Nuestros servicios')
    aux('opcion', 0, {'kiju_connector_apagados': ['estructura', 'secciones']})
    try:
        c = v2('sitio')[1]['capacidades']
        ok(not [q for q in c if q.split('.')[0] in ('menu', 'seccion', 'estilo', 'migas', 'boton_fijo')], 'grupos apagados no se declaran', c)
        rechaza('menú apagado', {'tipo': 'menu', 'id': X['menu']}, {'op': 'menu.quitar', 'hash': lee({'tipo': 'menu', 'id': X['menu']})['hash'], 'elemento': X['el']['Inicio']}, 'kiju_sin_capacidad')
        o = {'tipo': 'plantilla', 'id': 'block-901'}
        q = lee(o)['segmentos'][0]
        rechaza('plantilla apagada', o, {'op': 'texto.sustituir', 'ref': q['ref'], 'hash': q['hash'], 'html': 'x'}, 'kiju_sin_capacidad')
        rechaza('sección apagada', obj(D['ids']['gutenberg']), {'op': 'seccion.insertar', 'ref': s['ref'], 'hash': s['hash'], 'posicion': 'antes', 'seccion': SECCIONES['pasos']}, 'kiju_sin_capacidad')
        rechaza('estilo apagado', None, {'op': 'estilo', 'hash': ajustes()['estilo']['hash'], 'css': 'a{}'}, 'kiju_sin_capacidad')
        rechaza('crear con secciones apagadas', None, {'op': 'contenido.crear', 'subtipo': 'page', 'titulo': 'x', 'secciones': [SECCIONES['pasos']]}, 'kiju_sin_capacidad')
    finally:
        aux('opcion', 0, {'kiju_connector_apagados': None})
    s = php('$u=get_user_by("id",(int)get_option("kiju_connector_user")); echo "JSON".json_encode(array_keys(array_filter($u->allcaps)));')
    ok('edit_theme_options' not in s and 'unfiltered_html' not in s, 'el usuario del conector no se queda con permisos', s)
    rechaza('sin objeto', None, {'op': 'texto.borrar', 'ref': 'c:0', 'hash': 'x'}, 'kiju_valor', 'kiju_no_objeto')


GRUPOS = {k[2:]: v for k, v in list(globals().items()) if k.startswith('g_')}

if __name__ == '__main__':
    try:
        montar()
        for g in sys.argv[1:] or list(GRUPOS):
            print('==', g, flush=True)
            try:
                GRUPOS[g]()
            except Exception as ex:
                import traceback
                P.mal.append(f'{g}: {ex!r}')
                traceback.print_exc(file=sys.stdout)
    finally:
        aux('opcion', 0, {'kiju_prueba_falla': None, 'kiju_connector_read_only': False})
        php(TEMA_FUERA)
        php(QUITAR)
        preparar()
    print(f'\n{P.bien} bien, {len(P.mal)} mal')
    for m in P.mal:
        print(' -', m)
    sys.exit(1 if P.mal else 0)
