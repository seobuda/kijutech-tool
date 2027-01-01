"""Pruebas de la parte B de la ampliación 2.1 (imágenes, velocidad, idiomas, medición y mantenimiento) contra su propio WordPress.
Uso: python -I -X utf8 prueba_21b.py [grupo…]. Antes: bash montar_b.sh. Rehace el contenido de prueba al empezar cada grupo."""
import base64, gzip, io, json, os, re, subprocess, sys, time, uuid, zipfile, zlib, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import comun
from comun import codigo, http, v2, AQUI

comun.ORIGEN = ORIGEN = 'http://127.0.0.1:8098'
C = 'kiju_wp_test_b'
ENV = {**os.environ, 'MSYS_NO_PATHCONV': '1'}
D = {}
TODOS = ['fichas', 'idiomas', 'estructura', 'secciones', 'archivos', 'medicion', 'correo', 'copias', 'actualizaciones']
bien, mal = 0, []


def ok(cond, nombre, detalle=''):
    global bien
    if cond:
        bien += 1
    else:
        mal.append(nombre)
        print('  MAL', nombre, str(detalle)[:900])


def sh(*a, entrada=None, check=True):
    r = subprocess.run(['docker', 'exec', '-i', '-u', '33:33', C, *a], input=entrada, capture_output=True, env=ENV)
    if check and r.returncode:
        raise RuntimeError(f'{a[:3]}: {r.stderr[-900:]!r} {r.stdout[-900:]!r}')
    return r.stdout


def php(cod, **env):
    """Ejecuta PHP con WordPress cargado, sin pasar por el conector. Lo que devuelva «$r» vuelve como JSON."""
    e = [x for k, v in env.items() for x in ('-e', f'{k}={v}')]
    t = "<?php $_SERVER += array('HTTP_HOST'=>'127.0.0.1:8098','REQUEST_URI'=>'/','SERVER_PROTOCOL'=>'HTTP/1.1','REQUEST_METHOD'=>'GET'); $r=null; require '/var/www/html/wp-load.php'; " + cod + " echo \"\\nKIJU_R\".wp_json_encode($r);"
    s = subprocess.run(['docker', 'exec', '-i', '-u', '33:33', *e, C, 'php', '-d', 'memory_limit=512M'], input=t.encode(), capture_output=True, env=ENV)
    if b'KIJU_R' not in s.stdout:
        raise RuntimeError(f'php: {s.stderr[-900:]!r} {s.stdout[-900:]!r}')
    return json.loads(s.stdout.decode('utf8').rsplit('KIJU_R', 1)[1])


def preparar():
    with open(os.path.join(AQUI, 'preparar_b.php'), encoding='utf8') as f:
        c = f.read().split('*/', 1)[1]
    c = c.replace('echo "\\nKIJU_JSON" . wp_json_encode(', '$r = (').replace(') . "\\n";', ');')
    D.clear()
    D.update(php(c, KIJU_CODIGO=codigo()))


def obj(id, tipo='entrada'):
    return {'tipo': tipo, 'id': id}


def leer(id, tipo='entrada'):
    e, r = v2('leer', {'objeto': obj(id, tipo)})
    assert e == 200, (e, r)
    return r


def operar(o, *ops, simular=False, clave=None):
    c = {'simular': simular, 'ops': list(ops), 'clave': clave or f'prueba:{uuid.uuid4()}'}
    if o:
        c['objeto'] = o
    return v2('operar', c)


def deshacer(cambio):
    return v2('deshacer', {'cambio': cambio, 'clave': f'deshacer:{uuid.uuid4()}'})


def estado(id):
    return v2('comprobar', {'cambios': [id]})[1]['resultados'][0]['estado']


def opcion(k, v):
    php(f"null === ($v = json_decode({json.dumps(json.dumps(v))}, true)) ? delete_option('{k}') : update_option('{k}', $v);".replace('$v', '$kv'))


def cortar(clave):
    """Como si el servidor se hubiera caído después de escribir y antes de apuntarlo."""
    php(f"global $wpdb; $wpdb->query(\"UPDATE {{$wpdb->prefix}}kiju_peticiones SET estado='en_curso', respuesta=NULL, creada='2026-01-01 00:00:00' WHERE clave='{clave}'\"); $wpdb->query(\"UPDATE {{$wpdb->prefix}}kiju_cambios SET estado='preparado' WHERE clave='{clave}'\");")


def caducar(clave):
    """Un proceso que murió: ha pasado el tiempo y ni la petición ni su candado siguen vivos."""
    php(f"global $wpdb; $wpdb->query(\"UPDATE {{$wpdb->prefix}}kiju_peticiones SET creada='2026-01-01 00:00:00' WHERE clave='{clave}'\"); $wpdb->query(\"DELETE FROM {{$wpdb->options}} WHERE option_name LIKE 'kiju\\\\_l\\\\_%' OR option_name='auto_updater.lock'\");")


def foto(id):
    """Todo lo que hay en la base de datos de un contenido, menos la fecha de modificación."""
    return json.dumps(php(f"""global $wpdb; $f = $wpdb->get_row("SELECT * FROM {{$wpdb->posts}} WHERE ID={id}", ARRAY_A); unset($f['post_modified'], $f['post_modified_gmt']);
      $r = array($f, $wpdb->get_results("SELECT meta_key, meta_value FROM {{$wpdb->postmeta}} WHERE post_id={id} AND meta_key NOT IN ('_edit_last','_edit_lock') ORDER BY meta_key, meta_id", ARRAY_N),
      $wpdb->get_results("SELECT term_taxonomy_id, term_order FROM {{$wpdb->term_relationships}} WHERE object_id={id} ORDER BY term_taxonomy_id", ARRAY_N));"""), sort_keys=True)


def foto_termino(id):
    return php(f"""global $wpdb; $r = array($wpdb->get_row("SELECT * FROM {{$wpdb->terms}} t JOIN {{$wpdb->term_taxonomy}} x ON x.term_id=t.term_id WHERE t.term_id={id}", ARRAY_A), $wpdb->get_results("SELECT meta_key, meta_value FROM {{$wpdb->termmeta}} WHERE term_id={id} ORDER BY meta_key", ARRAY_N));""")


def archivos():
    """sha256 de cada archivo de la biblioteca."""
    return sh('sh', '-c', 'cd /var/www/html/wp-content/uploads && find . -path "./20*" -type f | sort | xargs -r sha256sum').decode()


def carpeta():
    return '/var/www/html/wp-content/' + php("$r = get_option('kiju_connector_carpeta');")


def carpeta_o_nada():
    return '/var/www/html/wp-content/' + (php("$r = get_option('kiju_connector_carpeta');") or 'no-hay')


def cajas(prefijo):
    return sh('sh', '-c', f'ls {carpeta()} | grep "^{prefijo}-" || true').decode().split()


def ciclo(nombre, o, op, mirar, comprobar, otro=None):
    """Lo que toda operación cumple: simular no escribe, hash cambiado, acierto, clave repetida, corte, deshacer idéntico y divergido."""
    antes = mirar()
    e, r = operar(o, op, simular=True)
    ok(e == 200 and r['simulado'] and r['cambios'][0]['id'] is None and mirar() == antes, f'{nombre}: simular no escribe', r)
    if 'hash' in op:
        e, r = operar(o, {**op, 'hash': '0' * 16})
        ok(e == 409 and r['code'] == 'kiju_cambiada' and mirar() == antes, f'{nombre}: hash cambiado', r)
    k = f'ciclo:{uuid.uuid4()}'
    e, r = operar(o, op, clave=k)
    ok(e == 200 and r['ok'] and not r['repetido'], f'{nombre}: acierto', r)
    if e != 200:
        return None
    id = r['cambios'][0]['id']
    puesto = mirar()
    ok(puesto != antes and estado(id) == 'vigente', f'{nombre}: queda puesto', estado(id))
    comprobar()
    e2, r2 = operar(o, op, clave=k)
    ok(e2 == 200 and r2['repetido'] and r2['cambios'] == r['cambios'] and mirar() == puesto, f'{nombre}: clave repetida', r2)
    cortar(k)
    e2, r2 = operar(o, op, clave=k)
    ok(e2 == 200 and r2['repetido'] and r2['cambios'][0]['id'] == id and mirar() == puesto, f'{nombre}: retoma lo que ya estaba hecho', r2)
    if otro:
        quitar = otro()
        e2, r2 = deshacer(id)
        ok(e2 == 200 and r2['estado'] == 'divergido' and estado(id) == 'divergido', f'{nombre}: cambiado por otro después', r2)
        quitar()
        ok(estado(id) == 'vigente', f'{nombre}: vuelve a contar si lo del otro se quita', estado(id))
    e2, r2 = deshacer(id)
    ok(e2 == 200 and r2.get('estado') == 'deshecho' and mirar() == antes, f'{nombre}: deshacer deja todo idéntico', (r2, antes[:300] if isinstance(antes, str) else antes, mirar()[:300] if isinstance(antes, str) else mirar()))
    ok(deshacer(id)[1].get('estado') == 'ya_deshecho' and estado(id) == 'deshecho', f'{nombre}: deshacer dos veces')
    opcion('kiju_connector_read_only', 1)
    e2, r2 = operar(o, op)
    ok(e2 == 423 and mirar() == antes, f'{nombre}: solo lectura', r2)
    opcion('kiju_connector_read_only', None)
    return id


# --- Grupos -------------------------------------------------------------------------------------------------------------------

def filas_a_medias():
    return php("global $wpdb; $r = (int) $wpdb->get_var(\"SELECT COUNT(*) FROM {$wpdb->prefix}kiju_cambios WHERE estado='preparado'\");")


def operar_crudo(op, k):
    """Código HTTP de una petición que acaba en error fatal: no contesta JSON."""
    try:
        return operar(None, op, clave=k)[0]
    except ValueError:
        return 500


def g_sitio():
    c = v2('sitio')[1]['capacidades']
    for x in ('imagen.optimizar', 'imagen.subir', 'imagen.carga', 'precarga', 'hreflang', 'termino.campos', 'contenido.terminos', 'medicion.contactos', 'producto.campos', 'copia.crear', 'plugin.actualizar'):
        ok(x in c, f'declara {x}', c)
    opcion('kiju_connector_encendidos', [x for x in TODOS if x != 'actualizaciones'])
    ok('plugin.actualizar' not in v2('sitio')[1]['capacidades'], 'actualizaciones nace apagado')
    e, r = operar(None, {'op': 'plugin.actualizar', 'archivo': 'woocommerce/woocommerce.php', 'version_actual': '1'})
    ok(e == 501, 'apagado: no actualiza', r)
    opcion('kiju_connector_encendidos', TODOS)
    opcion('kiju_b_sin_archivos', 1)
    ok('plugin.actualizar' not in v2('sitio')[1]['capacidades'], 'DISALLOW_FILE_MODS: no se declara')
    opcion('kiju_b_sin_archivos', None)
    opcion('kiju_connector_apagados', ['archivos', 'medicion', 'copias'])
    c = v2('sitio')[1]['capacidades']
    ok(not {'imagen.optimizar', 'imagen.subir', 'imagen.carga', 'precarga', 'medicion.contactos', 'copia.crear'} & set(c), 'grupos apagados', c)
    opcion('kiju_connector_apagados', None)
    ok('imagen.alt' in c, 'el texto alternativo va en su propio grupo', c)
    for g in ('Textos alternativos', 'Imágenes', 'Medición', 'Actualizaciones'):
        ok(g in php("require_once ABSPATH.'wp-admin/includes/template.php'; wp_set_current_user(1); ob_start(); Kiju_Connector_Admin::page(); $r = ob_get_clean();"), f'ajustes: grupo {g}')


def g_alta():
    """Qué nace encendido: en una instalación nueva, todo menos actualizar; en una web que ya tenía el plugin, nada de lo nuevo."""
    nuevas = {'hreflang', 'contenido.terminos', 'termino.campos', 'producto.campos', 'menu.anadir', 'estilo', 'imagen.optimizar', 'imagen.subir', 'imagen.carga', 'precarga', 'medicion.contactos', 'copia.crear', 'plugin.actualizar'}
    caps = lambda: set(v2('sitio')[1]['capacidades'])
    apagados = lambda: sorted(php("$r = Kiju2_Alta::apagados();"))
    php("delete_option('kiju_connector_encendidos'); update_option('kiju_connector_esquema', 1); Kiju2_Alta::al_dia();")
    ok(apagados() == sorted(TODOS) and not nuevas & caps() and 'imagen.alt' in caps(), 'alta: al actualizar, lo nuevo sigue apagado', apagados())
    ok(operar(None, {'op': 'copia.crear', 'motivo': 'x'})[0] == 501, 'alta: y no se ejecuta')
    php("foreach (array('encendidos','esquema','key_id','user') as $o) { delete_option('kiju_connector_'.$o); } Kiju2_Alta::instalar(); Kiju2_Alta::conectar(getenv('KIJU_CODIGO'));", KIJU_CODIGO=codigo())
    ok(apagados() == ['actualizaciones'] and nuevas - caps() == {'plugin.actualizar'}, 'alta: instalación nueva, solo actualizar apagado', (apagados(), nuevas - caps()))
    e, r = v2('leer', {'objeto': {'tipo': 'web'}})
    ok(e == 404 and r['code'] == 'kiju_no_objeto', 'leer la web entera: no es un contenido', (e, r))
    r = php("$a = Kiju2_Almacen::bloquear('w_block', 1); try { Kiju2_Almacen::bloquear('w_block', 2); $r = 'pasa'; } catch (Kiju2_Error $e) { $r = $e->codigo; } Kiju2_Almacen::liberar($a); $b = Kiju2_Almacen::bloquear('w_text', 2); Kiju2_Almacen::liberar($b);")
    ok(r == 'kiju_ocupada', 'widgets de la misma clase: un cambio a la vez', r)


def g_desinstalar():
    operar(None, {'op': 'copia.crear', 'motivo': 'x'})
    c = carpeta()
    sh('sh', '-c', f'echo x > {c}/antes-1-{"0" * 24}.php; echo x > /var/www/html/wp-content/uploads/no-es-nuestro.txt')
    ok(sh('ls', c), 'desinstalar: hay copias')
    php("define('WP_UNINSTALL_PLUGIN', 'x'); include WP_PLUGIN_DIR.'/kijutech-connector/uninstall.php';")
    ok(sh('sh', '-c', f'ls -d {c} 2>/dev/null || true') == b'' and php("$r = get_option('kiju_connector_carpeta');") is False, 'desinstalar: se van la carpeta de copias y su nombre')
    ok(sh('ls', '/var/www/html/wp-content/uploads/no-es-nuestro.txt'), 'desinstalar: lo demás sigue')
    php("Kiju2_Alta::instalar();")


def g_retomar():
    """Cortes en mitad de operaciones que escriben en varios pasos."""
    e = D['ids']['entrada']
    def corte(o, op, donde):
        k = f'muere:{uuid.uuid4()}'
        opcion('kiju_b_muere', donde)
        try:
            r = operar(o, op, clave=k)
            ok(False, f'retomar: el corte en {donde} no ha cortado', r)
        except Exception:
            pass
        caducar(k)
        return k
    terminos = lambda: leer(e)['extras']['terminos']['category']
    x, a = terminos(), foto(e)
    op = {'op': 'contenido.terminos', 'hash': x['hash'], 'taxonomia': 'category', 'terminos': [D['ids']['noticias']]}
    k = corte(obj(e), op, 'added_term_relationship')
    ok(terminos()['terminos'] != x['terminos'], 'retomar categorías: quedaron a medias', terminos())
    s, r = operar(obj(e), op, clave=k)
    ok(s == 200 and terminos()['terminos'] == [D['ids']['noticias']], 'retomar categorías: repone y termina', r)
    ok(s == 200 and deshacer(r['cambios'][0]['id'])[1]['estado'] == 'deshecho' and foto(e) == a, 'retomar categorías: deshacer vuelve al original de verdad')
    # Después del corte, una persona deja otras: no se pisan.
    k = corte(obj(e), op, 'added_term_relationship')
    php(f"wp_set_object_terms({e}, array(1), 'category');")
    s, r = operar(obj(e), op, clave=k)
    ok(s == 409 and terminos()['terminos'] == [1], 'retomar categorías: lo que puso otra persona se queda', (r, terminos()))
    # Un menú.
    m = php("$m = get_term_by('name','kiju-b','nav_menu'); if ($m) { wp_delete_nav_menu($m); } $r = wp_create_nav_menu('kiju-b'); foreach (array('Uno','Dos','Tres') as $i=>$t) { wp_update_nav_menu_item($r, 0, array('menu-item-title'=>$t,'menu-item-url'=>'https://ejemplo.com/'.$i,'menu-item-status'=>'publish','menu-item-type'=>'custom','menu-item-position'=>$i+1)); }")
    menu = lambda: v2('leer', {'objeto': {'tipo': 'menu', 'id': m}})[1]
    sueltos = lambda: php("global $wpdb; $r = (int) $wpdb->get_var(\"SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_type='nav_menu_item'\");")
    y, n = menu(), sueltos()
    op = {'op': 'menu.anadir', 'hash': y['hash'], 'texto': 'Nuevo', 'url': 'https://ejemplo.com/n', 'despues_de': y['elementos'][0]['id']}
    for donde in ('added_post_meta', 'query~UPDATE.*menu_order'):
        k = corte({'tipo': 'menu', 'id': m}, op, donde)
        ok(sueltos() == n + 1, f'retomar menú ({donde}): quedó un elemento a medias', sueltos())
        s, r = operar({'tipo': 'menu', 'id': m}, op, clave=k)
        ok(s == 200 and sueltos() == n + 1 and [q['texto'] for q in menu()['elementos']] == ['Uno', 'Nuevo', 'Dos', 'Tres'], f'retomar menú ({donde}): uno solo y en su sitio', (r, menu()['elementos']))
        ok(s == 200 and deshacer(r['cambios'][0]['id'])[1]['estado'] == 'deshecho' and menu() == y and sueltos() == n, f'retomar menú ({donde}): deshacer')
    # Se corta con una parte de los números puestos: se repone; si entretanto alguien ha reordenado, manda su orden.
    ids = [q['id'] for q in y['elementos']]
    orden = lambda: {str(q['id']): q['orden'] for q in php(f"$m = new ReflectionMethod('Kiju2_Menus', 'filas'); $m->setAccessible(true); $r = array_values($m->invoke(null, {m}));")}
    def poner(*filas):
        php('global $wpdb;' + ''.join(f"$wpdb->update($wpdb->posts, array('menu_order'=>{o}), array('ID'=>{i})); clean_post_cache({i});" for i, o in filas))
    poner((ids[0], 1), (ids[1], 2), (ids[2], 3))
    mueve = {'op': 'menu.mover', 'hash': y['hash'], 'elemento': ids[0], 'despues_de': ids[1]}
    pone = {'op': 'menu.anadir', 'hash': y['hash'], 'texto': 'Nuevo', 'url': 'https://ejemplo.com/n', 'despues_de': ids[0]}
    x = orden()
    corta = "query~UPDATE.*menu_order. = .?3"
    for nombre, op in (('mover', mueve), ('añadir', pone)):
        k = corte({'tipo': 'menu', 'id': m}, op, corta)
        s, r = operar({'tipo': 'menu', 'id': m}, op, clave=k)
        ok(s == 200 and deshacer(r['cambios'][0]['id'])[1]['estado'] == 'deshecho' and orden() == x, f'retomar menú: {nombre} a medias, repone y termina', (r, orden(), x))
        k = corte({'tipo': 'menu', 'id': m}, op, corta)
        poner((ids[0], 3), (ids[1], 1), (ids[2], 2))
        s, r = operar({'tipo': 'menu', 'id': m}, op, clave=k)
        ok(s == 409 and orden() == {str(ids[1]): 1, str(ids[2]): 2, str(ids[0]): 3} and sueltos() == n, f'retomar menú: {nombre} a medias, el orden de otra persona se queda', (r, orden()))
        poner((ids[0], 1), (ids[1], 2), (ids[2], 3))
    # Los números coinciden con los nuestros, pero hay un elemento que ha puesto otra persona.
    k = corte({'tipo': 'menu', 'id': m}, mueve, corta)
    otro = php(f"$r = wp_update_nav_menu_item({m}, 0, array('menu-item-title'=>'Otro','menu-item-url'=>'https://ejemplo.com/o','menu-item-status'=>'publish','menu-item-type'=>'custom','menu-item-position'=>1));")
    poner((ids[0], 1), (ids[1], 2), (otro, 3), (ids[2], 4))
    a = orden()
    s, r = operar({'tipo': 'menu', 'id': m}, mueve, clave=k)
    ok(s == 409 and orden() == a and len(a) == 4, 'retomar menú: con un elemento nuevo de otra persona, tampoco se toca', (r, orden(), a))
    php(f'wp_delete_post({otro}, true);')
    poner((ids[0], 1), (ids[1], 2), (ids[2], 3))


def g_medios():
    e, r = v2('medios', {'pagina': 1, 'por_pagina': 2})
    ok(e == 200 and r['total'] == 3 and len(r['medios']) == 2, 'medios: páginas', r)
    e, r = v2('medios', {'pagina': 1, 'por_pagina': 100})
    m = {x['objeto']['id']: x for x in r['medios']}
    g = m[D['ids']['grande']]
    ok(g['mime'] == 'image/jpeg' and g['ancho'] == 2560 and g['kb'] > 100 and len(g['hash']) == 16 and {x['objeto']['id'] for x in g['usado_en']} == {D['ids']['pagina'], D['ids']['elementor']}, 'medios: ficha y dónde se usa', g)
    ok(m[D['ids']['webp']]['usado_en'] == [], 'medios: sin uso', m[D['ids']['webp']])
    tope = sorted(x['kb'] for x in m.values())[-1]
    e, r = v2('medios', {'pagina': 1, 'por_pagina': 100, 'minimo_kb': tope - 0.1})
    ok(r['total'] == 1 and r['medios'][0]['kb'] == tope, 'medios: mínimo de peso', r)
    ok(leer(D['ids']['grande'], 'medio')['extras']['archivo']['hash'] == g['hash'], 'leer medio: mismo hash que medios')


def g_optimizar():
    for n in ('grande', 'png', 'webp'):
        id = D['ids'][n]
        o = obj(id, 'medio')
        h = leer(id, 'medio')['extras']['archivo']['hash']
        op = {'op': 'imagen.optimizar', 'hash': h, 'max_ancho': 1000 if n == 'png' else 1600, 'calidad': 70}
        ruta = php(f"$r = get_attached_file({id});")

        def comprobar():
            a = leer(id, 'medio')['extras']['archivo']
            ok(a['hash'] != h and a['ancho'] <= op['max_ancho'], f'optimizar {n}: medidas nuevas', a)
            e, cab, _ = http(leer(id, 'medio')['url'])
            ok(e == 200 and cab.get('Content-Type', 'image/webp') == {'grande': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp'}[n], f'optimizar {n}: misma dirección y formato', cab)

        def otro():
            sh('cp', '-p', ruta, '/tmp/kiju-otra')
            sh('sh', '-c', f'printf x >> "{ruta}"')
            return lambda: sh('cp', '-p', '/tmp/kiju-otra', ruta)

        if n == 'png':
            e, r = operar(o, op, simular=True)
            print('    png:', r.get('cambios') or r)
        ciclo(f'optimizar {n}', o, op, lambda: archivos() + foto(id), comprobar, otro)
    id = D['ids']['grande']
    o = obj(id, 'medio')
    h = leer(id, 'medio')['extras']['archivo']['hash']
    op = {'op': 'imagen.optimizar', 'hash': h, 'max_ancho': 1600, 'calidad': 60}
    for c in ({'max_ancho': 4000}, {'calidad': 20}, {'calidad': '70'}):
        ok(operar(o, {**op, **c})[0] == 422, f'optimizar: rechaza {c}')
    antes = archivos() + foto(id)
    # Otro plugin falla cuando los archivos ya están cambiados.
    opcion('kiju_b_falla', 'query~^UPDATE.*_wp_attachment_metadata')
    e, r = operar(o, op)
    opcion('kiju_b_falla', None)
    ok(archivos() + foto(id) == antes, 'optimizar: si falla otro plugin, todo como estaba', r)
    # El servidor se cae con parte de los archivos cambiados.
    k = f'muere:{uuid.uuid4()}'
    opcion('kiju_b_muere', 'query~^UPDATE.*_wp_attachment_metadata')
    try:
        operar(o, op, clave=k)
    except Exception as x:
        print('    corte:', type(x).__name__)
    a_medias = archivos() + foto(id)
    ok(a_medias != antes, 'optimizar: el corte deja la imagen a medias')
    ok(operar(o, op, clave=k)[1].get('code') == 'kiju_ocupada', 'optimizar: mientras puede seguir viva, ocupada')
    caducar(k)
    php("Kiju2_Sueltas::recoger();")
    ok(archivos() + foto(id) == antes, 'optimizar: la limpieza horaria la repone aunque nadie repita')
    opcion('kiju_b_muere', 'query~^UPDATE.*_wp_attachment_metadata')
    k = f'muere:{uuid.uuid4()}'
    try:
        operar(o, op, clave=k)
    except Exception:
        pass
    caducar(k)
    e, r = operar(o, op, clave=k)
    ok(e == 200 and not r['repetido'] and archivos() != a_medias, 'optimizar: repetir tras el corte repone y termina', r)
    ok(deshacer(r['cambios'][0]['id'])[1]['estado'] == 'deshecho' and archivos() + foto(id) == antes, 'optimizar: y deshacer vuelve al original de verdad')
    # Una vuelta atrás que se corta se puede terminar.
    e, r = operar(o, op)
    c = r['cambios'][0]['id']
    opcion('kiju_b_muere', 'query~^UPDATE.*_wp_attachment_metadata')
    try:
        deshacer(c)
        ok(False, 'optimizar: el corte al deshacer no ha cortado')
    except Exception:
        pass
    caducar('')
    ok(archivos() + foto(id) != antes and estado(c) == 'divergido', 'optimizar: deshacer cortado deja una mezcla')
    e, r = deshacer(c)
    ok(r.get('estado') == 'deshecho' and archivos() + foto(id) == antes, 'optimizar: deshacer otra vez la termina', r)
    # Cortada a medias y, después, alguien pone otra imagen en el mismo archivo: esa se respeta.
    k = f'muere:{uuid.uuid4()}'
    opcion('kiju_b_muere', 'query~^UPDATE.*_wp_attachment_metadata')
    try:
        operar(o, op, clave=k)
    except Exception:
        pass
    ruta = php(f"$r = get_attached_file({id});")
    sh('sh', '-c', f'printf otra > "{ruta}"')
    caducar(k)
    php('Kiju2_Sueltas::recoger();')
    a = [x for x in antes.splitlines() if 'cocina-grande-' in x and '-scaled' not in x]
    ok(sh('cat', ruta) == b'otra' and all(x in archivos() for x in a) and not filas_a_medias() and not cajas('antes'), 'optimizar: repone lo suyo y respeta la imagen de otro', (filas_a_medias(), cajas('antes')))
    preparar()
    id = D['ids']['grande']
    o = obj(id, 'medio')
    op['hash'] = leer(id, 'medio')['extras']['archivo']['hash']
    e, r = operar(o, op)
    h2 = leer(id, 'medio')['extras']['archivo']['hash']
    e, r = operar(o, {**op, 'hash': h2, 'calidad': 90})
    ok(e == 422 and '10 %' in r['message'], 'optimizar: menos del 10 % no hace nada', r)
    ok(operar(obj(D['ids']['pagina']), op)[0] == 409, 'optimizar: una página no es una imagen')
    ok(operar(o, op, {'op': 'imagen.alt', 'alt': 'x', 'hash': 'x'})[0] == 422, 'optimizar: va sola')


def png(w=40, h=30):
    f = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + f(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + f(b'IDAT', zlib.compress(b''.join(b'\0' + bytes([y * 5 % 256, 80, 90]) * w for y in range(h)))) + f(b'IEND', b'')


def g_subir():
    b64 = lambda b: base64.b64encode(b).decode()
    op = {'op': 'imagen.subir', 'nombre': '../../Cocina Ñandú.PHP.png', 'mime': 'image/png', 'datos': b64(png()), 'alt': 'Cocina "nueva" & <b>blanca</b>'}
    antes = archivos()
    n0 = v2('medios', {'pagina': 1})[1]['total']
    e, r = operar(None, op, simular=True)
    ok(e == 200 and r['cambios'][0]['despues']['ancho'] == 40 and archivos() == antes, 'subir: simular no escribe', r)
    malos = {
        'php con extensión de imagen': b'<?php echo 1; ?>' + b'x' * 200, 'svg': b'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><script>1</script></svg>',
        'gif': base64.b64decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), 'png con php dentro': png() + b'<?php system(1);', 'png cortado': png()[:60], 'vacío': b'',
        'cabecera de png y basura': png()[:33] + b'\0' * 300,
    }
    for n, b in malos.items():
        e, r = operar(None, {**op, 'datos': b64(b)})
        ok(e == 422, f'subir: rechaza {n}', r)
    ok(operar(None, {**op, 'mime': 'image/jpeg'})[0] == 422, 'subir: rechaza el tipo que no es')
    ok(operar(None, {**op, 'datos': 'no es base64 %%%'})[0] == 422, 'subir: rechaza base64 roto')
    ok(operar(None, {**op, 'datos': b64(png() + os.urandom(6291456))})[0] == 422, 'subir: rechaza más de 6 MB')
    ok(operar(None, {**op, 'datos': b64(png(6000, 5000))}, simular=True)[0] == 422, 'subir: rechaza 30 millones de píxeles')
    e, r = operar(None, {**op, 'datos': b64(png(6000, 4000))}, simular=True)
    ok(e == 200, 'subir: 24 millones de píxeles caben', r)
    m = php("$r = array(); foreach (array('140M', '400M', '-1') as $l) { ini_set('memory_limit', $l); $r[] = Kiju2_Medios::cabe(6000, 4000, 'image/jpeg'); }")
    ok(m == [False, True, True], 'subir: se mira la memoria que hay', m)
    ok(archivos() == antes and v2('medios', {'pagina': 1})[1]['total'] == n0, 'subir: los rechazados no dejan nada')
    k = f'subir:{uuid.uuid4()}'
    e, r = operar(None, op, clave=k)
    ok(e == 200 and r['cambios'][0]['objeto']['tipo'] == 'medio', 'subir: acierto', r)
    id, c = r['objeto']['id'], r['cambios'][0]['id']
    e, cab, _ = http(r['url'])
    ok(e == 200 and cab['Content-Type'] == 'image/png' and r['url'].endswith('.png') and 'php' not in r['url'].rsplit('.', 1)[1], 'subir: se sirve como png', (r['url'], cab))
    ok(leer(id, 'medio')['imagenes'][0]['alt'] == 'Cocina "nueva" & blanca', 'subir: texto alternativo', leer(id, 'medio')['imagenes'])
    n = archivos()
    e, r2 = operar(None, op, clave=k)
    ok(r2['repetido'] and r2['objeto']['id'] == id and archivos() == n, 'subir: clave repetida', r2)
    cortar(k)
    e, r2 = operar(None, op, clave=k)
    ok(e == 200 and r2['repetido'] and r2['objeto']['id'] == id and archivos() == n, 'subir: retoma lo hecho', r2)
    php(f"wp_update_post(array('ID'=>{D['ids']['entrada']}, 'post_content'=>'<img src=\"'.wp_get_attachment_url({id}).'\">'));")
    ok(deshacer(c)[1].get('motivo') == 'en_uso', 'subir: si ya se usa, no se quita')
    php(f"wp_update_post(array('ID'=>{D['ids']['entrada']}, 'post_content'=>'Texto.'));")
    php(f"update_post_meta({id}, '_wp_attachment_image_alt', 'De una persona');")
    ok(deshacer(c)[1]['estado'] == 'divergido', 'subir: cambiada por otro después')
    php(f"update_post_meta({id}, '_wp_attachment_image_alt', wp_slash('Cocina \"nueva\" & blanca'));")
    ok(deshacer(c)[1]['estado'] == 'deshecho' and php(f"$r = get_post_status({id});") == 'trash' and v2('medios', {'pagina': 1})[1]['total'] == n0, 'subir: deshacer la lleva a la papelera')
    for h, q in (('wp_generate_attachment_metadata', 'con el adjunto creado'), ('add_attachment', 'justo al crear el adjunto')):
        a = archivos()
        opcion('kiju_b_falla', h)
        e, r = operar(None, op)
        ok(e == 500 and archivos() == a and v2('medios', {'pagina': 1})[1]['total'] == n0, f'subir: falla otro plugin {q} y no queda nada', r)
    a = archivos()
    k = f'muere:{uuid.uuid4()}'
    opcion('kiju_b_muere', 'wp_generate_attachment_metadata')
    try:
        operar(None, op, clave=k)
    except Exception:
        pass
    ok(archivos() != a, 'subir: el corte deja restos')
    caducar(k)
    e, r = operar(None, op, clave=k)
    ok(e == 200 and v2('medios', {'pagina': 1})[1]['total'] == n0 + 1, 'subir: repetir tras el corte deja una sola', r)
    opcion('kiju_connector_read_only', 1)
    ok(operar(None, op)[0] == 423, 'subir: solo lectura')


def g_portada():
    i = D['ids']['entrada']
    nueva = lambda n, w=1300, h=700, alt='': operar(None, {'op': 'imagen.subir', 'nombre': n, 'mime': 'image/png', 'datos': base64.b64encode(png(w, h)).decode(), 'alt': alt})[1]
    s1, s2 = nueva('dormitorio-azul.png', alt='Dormitorio azul'), nueva('logotipo.png', 300, 100)
    a, b = s1['objeto']['id'], s2['objeto']['id']
    lee = lambda: leer(i)['extras']['portada']
    mirar = lambda: php(f"wp_cache_flush(); $r = array(get_post_meta({i}, '_thumbnail_id'), get_post_field('post_content', {i}), get_post_field('post_modified', {i}));")
    ok(lee()['imagen'] is None, 'portada: sin portada', lee())
    vacia = lee()['hash']
    op = {'op': 'portada.poner', 'medio_id': a, 'hash': vacia}

    def comprobar():
        ok(lee()['imagen']['id'] == a and lee()['imagen']['ancho'] == 1300 and lee()['imagen']['alt'] == 'Dormitorio azul' and lee()['hash'] != vacia, 'portada: se lee', lee())
        m = {x['objeto']['id']: x for x in v2('medios', {'buscar': ['Dormitorios']})[1]['medios']}
        ok(a in m and [x['objeto']['id'] for x in m[a]['usado_en']] == [i], 'portada: recién puesta, ya consta como usada', m)
        ok(deshacer(s1['cambios'][0]['id'])[1].get('motivo') == 'en_uso', 'portada: deshacer la subida no quita la que es portada')

    def otro():
        php(f"update_post_meta({i}, '_thumbnail_id', '{b}');")
        return lambda: php(f"update_post_meta({i}, '_thumbnail_id', '{a}');")

    v2('medios', {'buscar': ['dormitorio']})  # deja hecha la memoria de usos, con la foto libre
    huella = leer(i)['huella']
    ciclo('portada', obj(i), op, mirar, comprobar, otro)
    ok(lee()['imagen'] is None and leer(i)['huella'] == huella, 'portada: deshecha, vuelve a no tener', lee())
    e, r = operar(obj(i), op)
    ok(leer(i)['huella'] == huella, 'portada: no cambia la huella del texto')
    e, r2 = operar(obj(i), {'op': 'portada.poner', 'medio_id': None, 'hash': lee()['hash']})
    ok(e == 200 and lee()['imagen'] is None, 'portada: se quita', r2)
    ok(deshacer(r2['cambios'][0]['id'])[1]['estado'] == 'deshecho' and lee()['imagen']['id'] == a, 'portada: deshacer repone la anterior', lee())
    ok(operar(obj(i), {'op': 'portada.poner', 'medio_id': a, 'hash': lee()['hash']})[0] == 422, 'portada: la misma no')
    deshacer(r['cambios'][0]['id'])
    svg = php("$d = wp_upload_dir(); file_put_contents($d['path'].'/p.svg', '<svg/>'); $r = wp_insert_attachment(array('post_mime_type'=>'image/svg+xml','post_title'=>'p','post_status'=>'inherit'), $d['path'].'/p.svg');")
    for n, x in (('que no existe', 999999), ('que no es una imagen', i), ('svg', svg), ('en texto', str(a)), ('negativa', -1)):
        e, r = operar(obj(i), {**op, 'medio_id': x})
        ok(e == 422 and lee()['hash'] == vacia, f'portada: rechaza una {n}', r)
    php(f"wp_trash_post({b});")
    ok(operar(obj(i), {**op, 'medio_id': b})[0] == 422, 'portada: rechaza una de la papelera')
    ok(operar(obj(i), {'op': 'portada.poner', 'hash': vacia})[0] == 422, 'portada: falta la imagen')
    p = php("$x = get_posts(array('post_type'=>'product','numberposts'=>1)); $r = $x ? $x[0]->ID : wp_insert_post(array('post_type'=>'product','post_status'=>'publish','post_title'=>'Prod'));")
    e, r = operar(obj(p), op)
    ok(r.get('errores', [{}])[0].get('codigo', r.get('code')) == 'kiju_no_editable' and 'portada' not in leer(p)['extras'], 'portada: nunca en un producto', (e, r))
    # Borrador nuevo: portada y publicar en una sola petición, y qué pasa al deshacer.
    e, c = operar(None, {'op': 'contenido.crear', 'subtipo': 'post', 'titulo': 'Con portada', 'bloques': [{'tipo': 'p', 'html': 'Hola'}]})
    n = c['objeto']['id']
    e, r = operar(obj(n), {**op}, {'op': 'contenido.estado', 'estado': 'publish', 'hash_estado': 'draft'})
    x = leer(n)
    ok(e == 200 and x['estado'] == 'publish' and x['extras']['portada']['imagen']['id'] == a, 'portada: con publicar, en una petición', r)
    for k in reversed(r['cambios']):
        ok(deshacer(k['id'])[1]['estado'] == 'deshecho', 'portada: deshacer las dos')
    e, c = operar(None, {'op': 'contenido.crear', 'subtipo': 'post', 'titulo': 'Con portada, sin publicar', 'bloques': [{'tipo': 'p', 'html': 'Hola'}]})
    n = c['objeto']['id']
    e, r = operar(obj(n), {**op})
    ok(deshacer(c['cambios'][0]['id'])[1]['estado'] == 'deshecho' and php(f"$r = get_post_status({n});") == 'trash', 'portada: deshacer el borrador con la portada puesta lo retira')
    ok(deshacer(r['cambios'][0]['id'])[1]['estado'] == 'divergido', 'portada: la de un borrador retirado ya no se toca')
    # La biblioteca: por palabras, sin acentos ni plurales, y solo las anchas.
    e, r = v2('medios', {'buscar': ['DORMITORIOS', 'azules', 'nada']})
    ok(r['total'] >= 1 and r['medios'][0]['objeto']['id'] == a and r['medios'][0]['titulo'] and r['medios'][0]['miniatura'].startswith('http'), 'biblioteca: busca por palabras', r)
    salas = [nueva(f'decoracion-salon-{k}.png', 900 + k, 500)['objeto']['id'] for k in range(4)]
    cuna = nueva('habitacion-clara.png', 950, 500)['objeto']['id']
    m = v2('medios', {'buscar': ['decoracion', 'habitacion', 'bebe']})[1]['medios']
    ok(m[0]['objeto']['id'] == cuna and m[0]['parecido'] == 1 and {x['objeto']['id'] for x in m[1:]} == set(salas) and all(x['parecido'] < 1 for x in m[1:]), 'biblioteca: la palabra rara cuenta más que la que está en todas', [(x['titulo'], x['parecido']) for x in m])
    ok('parecido' not in v2('medios', {'pagina': 1})[1]['medios'][0], 'biblioteca: sin buscar, como siempre')
    alta = nueva('bebe-habitacion-alta.png', 600, 900)['objeto']['id']
    m = v2('medios', {'buscar': ['decoracion', 'habitacion', 'bebe']})[1]['medios']
    ok(m[0]['objeto']['id'] == alta and next(x['parecido'] for x in m if x['objeto']['id'] == cuna) < 1, 'biblioteca: la vertical gana si no se pide para portada', [(x['titulo'], x['parecido']) for x in m])
    php(f"$wpdb->update($wpdb->posts, array('post_mime_type' => 'image/gif'), array('ID' => {salas[0]})); clean_post_cache({salas[0]});")
    m = v2('medios', {'buscar': ['decoracion', 'habitacion', 'bebe'], 'para': 'portada'})[1]['medios']
    ok(m[0]['objeto']['id'] == cuna and m[0]['parecido'] == 1 and {x['objeto']['id'] for x in m[1:]} == set(salas[1:]), 'biblioteca: para portada, ni verticales ni gif, y no rebajan a las demás', [(x['titulo'], x['parecido']) for x in m])
    ok(v2('medios', {'buscar': ['dormitorio'], 'minimo_ancho': 1301})[1]['total'] == 0, 'biblioteca: ancho mínimo')
    ok(v2('medios', {'buscar': ['zzz']})[1]['total'] == 0 and v2('medios', {'buscar': [1]})[0] == 422, 'biblioteca: sin resultados y mal pedida')


def g_tabla():
    t = {'tipo': 'tabla', 'cabecera': ['Medida', 'Para <strong>qué</strong>'], 'filas': [['40 × 60', 'Cabecero & <a href="/contacto/">mesilla</a>'], ['50 × 70', '']]}
    for ed in ('gutenberg', 'clasico', 'elementor'):
        e, r = operar(None, {'op': 'contenido.crear', 'subtipo': 'post', 'titulo': f'Tabla {ed}', 'editor': ed, 'bloques': [{'tipo': 'p', 'html': 'Antes'}, t, {'tipo': 'p', 'html': 'Después'}]})
        ok(e == 200, f'tabla {ed}: se crea', r)
        n = r['objeto']['id']
        php(f"wp_update_post(array('ID'=>{n},'post_status'=>'publish'));")
        h = http(r['url'] if '?' not in r['url'] else f'{ORIGEN}/?p={n}')[2]
        h = h if 'wp-block-table' in h else http(php(f"$r = get_permalink({n});"))[2]
        m = re.search(r'<figure[^>]*wp-block-table[^>]*>(.*?)</figure>', h, re.S)
        ok(m and m[1].count('<tr>') == 3 and m[1].count('<th>') == 2 and '<td></td>' in m[1] and 'Cabecero &amp; <a href=' in m[1], f'tabla {ed}: se pinta entera', m and m[0])
    for n, x in (('filas desiguales', {**t, 'filas': [['a']]}), ('sin filas', {**t, 'filas': []}), ('código', {**t, 'filas': [['<script>x</script>', 'b']]}), ('once columnas', {'tipo': 'tabla', 'filas': [['x'] * 11]})):
        e, r = operar(None, {'op': 'contenido.crear', 'subtipo': 'post', 'titulo': 'No', 'bloques': [x]})
        ok(e == 422, f'tabla: rechaza {n}', r)
    ok('bloque.tabla' in v2('sitio')[1]['capacidades'], 'tabla: se anuncia')


def g_carga():
    id = D['ids']['pagina']
    r = leer(id)
    im = [x for x in r['imagenes'] if x['medio_id'] == D['ids']['grande']]
    mirar = lambda: foto(id)
    pinta = lambda: re.findall(r'<img[^>]*wp-image-[^>]*>', http(D['urls']['pagina'])[2])
    base = pinta()

    def comprobar():
        p = pinta()
        ok('loading="eager"' in p[0] and 'fetchpriority="high"' in p[0], 'carga: se pinta en esa imagen', p[0])
        ok(p[1:] == base[1:], 'carga: las demás, incluida la misma imagen repetida, siguen igual', (p, base))
        ok(leer(id)['extras']['carga'] == [{'ref': im[0]['ref'], 'carga': 'normal', 'prioridad': 'alta'}], 'carga: se lee', leer(id)['extras'])

    def otro():
        v = php(f"$r = get_post_meta({id}, '_kiju_carga', true);")
        php(f"$m = json_decode(get_post_meta({id}, '_kiju_carga', true), true); foreach ($m as $k => $x) {{ $m[$k]['carga'] = 'diferida'; }} update_post_meta({id}, '_kiju_carga', wp_slash(wp_json_encode($m)));")
        return lambda: php(f"update_post_meta({id}, '_kiju_carga', wp_slash({json.dumps(v)}));".replace('$', '\\$') if False else f"update_post_meta({id}, '_kiju_carga', wp_slash(base64_decode('{base64.b64encode(v.encode()).decode()}')));")

    ciclo('carga', obj(id), {'op': 'imagen.carga', 'ref': im[0]['ref'], 'hash': im[0]['hash'], 'carga': 'normal', 'prioridad': 'alta'}, mirar, comprobar, otro)
    ok(pinta() == base, 'carga: deshecha, se pinta como antes')
    e, r = operar(obj(id), {'op': 'imagen.carga', 'ref': im[0]['ref'], 'hash': im[0]['hash'], 'carga': 'normal', 'prioridad': 'alta'}, {'op': 'imagen.carga', 'ref': im[1]['ref'], 'hash': im[1]['hash'], 'carga': 'diferida'}, {'op': 'imagen.alt', 'ref': im[0]['ref'], 'hash': im[0]['hash'], 'alt': 'Cocina'})
    p = pinta()
    ok(e == 200 and 'loading="eager"' in p[0] and 'loading="lazy"' in p[2] and 'alt="Cocina"' in p[0], 'carga: varias en una petición, junto a un alt', (r, p))
    a = foto(id)
    for c in reversed(r['cambios']):
        ok(deshacer(c['id'])[1]['estado'] == 'deshecho', 'carga: deshacer cada una')
    ok(pinta() == base and foto(id) != a, 'carga: todas deshechas')
    ok(operar(obj(id), {'op': 'imagen.carga', 'ref': im[0]['ref'], 'hash': im[0]['hash'], 'carga': 'diferida', 'prioridad': 'alta'})[0] == 422, 'carga: diferida y alta no casan')


def g_elementor():
    id = D['ids']['elementor']
    pinta = lambda: re.findall(r'<img[^>]*wp-image-[^>]*>', http(D['urls']['elementor'])[2])
    base = pinta()
    im = leer(id)['imagenes']
    ok(len(base) == 2 and len(im) == 2, 'elementor: dos imágenes', (base, im))
    e, r = operar(obj(id), {'op': 'imagen.carga', 'ref': im[1]['ref'], 'hash': im[1]['hash'], 'carga': 'normal', 'prioridad': 'alta'})
    p = pinta()
    ok(e == 200 and 'fetchpriority="high"' in p[1] and 'loading="eager"' in p[1] and p[0] == base[0], 'elementor: carga en la segunda', (r, p))
    ok(deshacer(r['cambios'][0]['id'])[1]['estado'] == 'deshecho' and pinta() == base, 'elementor: carga deshecha')
    m = {x['objeto']['id']: x for x in v2('medios', {'pagina': 1})[1]['medios']}
    ok(id in [x['objeto']['id'] for x in m[D['ids']['png']]['usado_en']], 'elementor: sale en dónde se usa', m[D['ids']['png']])


def g_guardar():
    """WordPress corrige la fila entera al guardar: lo que nadie ha pedido se queda como estaba. Y si algo difiere, se dice qué."""
    # Un icono propio tal como lo deja el editor al elegirlo: «url, id» y el número en texto.
    svg = php("$d = wp_upload_dir(); file_put_contents($d['path'].'/kiju-i.svg', '<svg xmlns=\"http://www.w3.org/2000/svg\"/>'); $i = wp_insert_attachment(array('post_mime_type'=>'image/svg+xml','post_title'=>'i','post_status'=>'inherit'), $d['path'].'/kiju-i.svg'); $r = array('url'=>wp_get_attachment_url($i),'id'=>(string)$i);")
    datos = json.dumps([{'id': 'ca00001', 'elType': 'container', 'settings': {}, 'isInner': False, 'elements': [
        {'id': 'ca00002', 'elType': 'widget', 'widgetType': 'heading', 'settings': {'title': 'Oficinas & más'}, 'elements': []},
        {'id': 'ca00004', 'elType': 'widget', 'widgetType': 'icon-list', 'settings': {'icon_list': [{'_id': 'f00001', 'text': 'Uno', 'selected_icon': {'value': svg, 'library': 'svg'}}, {'_id': 'f00002', 'text': 'Dos'}]}, 'elements': []},
        {'id': 'ca00003', 'elType': 'widget', 'widgetType': 'text-editor', 'settings': {'editor': '<p>Final de la página.</p>'}, 'elements': []}]}])
    crea = lambda ed, col: php(f"global $wpdb; $r = wp_insert_post(array('post_type'=>'page','post_status'=>'publish','post_title'=>'Oficinas','post_content'=>'<p>Final de la página.</p>'));"
                               + (f"update_post_meta($r,'_elementor_edit_mode','builder'); update_post_meta($r,'_elementor_template_type','wp-page'); update_post_meta($r,'_elementor_version',ELEMENTOR_VERSION); update_post_meta($r,'_elementor_page_settings',array('hide_title'=>'yes')); update_post_meta($r,'_elementor_data',wp_slash(getenv('DATOS')));" if ed else '')
                               + f"$c = json_decode(getenv('COL'), true); if (isset($c['plantilla'])) {{ update_post_meta($r,'_wp_page_template',$c['plantilla']); unset($c['plantilla']); }} if ($c) {{ $wpdb->update($wpdb->posts,$c,array('ID'=>$r)); }} clean_post_cache($r);", DATOS=datos, COL=json.dumps(col))
    fila = lambda id: php(f"global $wpdb; $r = $wpdb->get_row('SELECT * FROM '.$wpdb->posts.' WHERE ID={id}', ARRAY_A); unset($r['post_modified'],$r['post_modified_gmt'],$r['post_content']); $r['plantilla'] = get_post_meta({id},'_wp_page_template',true); $r['ajustes'] = get_post_meta({id},'_elementor_page_settings',true);")
    seccion = {'tipo': 'pasos', 'titulo': 'Cómo trabajamos', 'texto': 'Entrada.', 'elementos': [{'titulo': f'Paso {i}', 'texto': f'Texto {i}.'} for i in range(4)]}
    hechas = [int(svg['id'])]
    for n, col in {'normal': {}, 'un borrador con su dirección': {'post_name': 'kiju-repe'}, 'título con espacio': {'post_title': 'Oficinas '}, 'comentarios sin valor': {'comment_status': '', 'ping_status': ''},
                   'avisos pendientes': {'to_ping': 'x', 'pinged': 'y'}, 'plantilla perdida': {'plantilla': 'no-existe.php'}, 'fecha futura': {'post_date': '2035-01-01 10:00:00', 'post_date_gmt': '2035-01-01 10:00:00'}}.items():
        if 'dirección' in n:
            hechas.append(php("$r = wp_insert_post(array('post_type'=>'page','post_status'=>'draft','post_title'=>'Copia','post_name'=>'kiju-repe','post_content'=>'x'));"))
        for ed in (True, False):
            id = crea(ed, col)
            hechas.append(id)
            f, c0 = fila(id), leer(id)
            q = c0['segmentos'][-1]
            e, r = operar(obj(id), {'op': 'seccion.insertar', 'ref': q['ref'], 'hash': q['hash'], 'posicion': 'despues', 'seccion': seccion})
            m = f'guardar {"Elementor" if ed else "clásico"}, {n}'
            ok(e == 200 and fila(id) == f and 'Paso 3' in json.dumps(leer(id), ensure_ascii=False), m, (r, fila(id), f))
            if e == 200:
                ok(deshacer(r['cambios'][0]['id'])[1]['estado'] == 'deshecho' and fila(id) == f and leer(id)['segmentos'] == c0['segmentos'], f'{m}: deshacer', (fila(id), f))
    id = hechas[1]
    q = leer(id)['segmentos'][-1]
    op = {'op': 'seccion.insertar', 'ref': q['ref'], 'hash': q['hash'], 'posicion': 'despues', 'seccion': seccion}
    a = foto(id)
    for que, detalle in (('arbol', '_elementor_data: elements.0.elements.0.settings.title'), ('lista', '_elementor_data: elements.0.elements.1.settings.icon_list.0._id'), ('ajustes', '_elementor_page_settings'), ('fila', 'wp_posts.menu_order')):
        opcion('kiju_b_tuerce', que)
        e, r = operar(obj(id), op)
        opcion('kiju_b_tuerce', None)
        x = v2('registro', {'limite': 200})[1]['filas'][-1]
        ok(e == 500 and r['code'] == 'kiju_guardado_distinto' and r.get('detalle') == detalle and x.get('detalle') == detalle and x['estado'] == 'rechazado', f'detalle: {que}', (r, x))
        ok('Secreto' not in json.dumps(r) and leer(id)['huella'] and fila(id)['ajustes'] == {'hide_title': 'yes'} and fila(id)['menu_order'] == '0', f'detalle: {que}, sin contenido y como estaba', fila(id))
    opcion('kiju_b_falla', 'elementor/document/after_save')
    e, r = operar(obj(id), op)
    ok(e == 500 and re.fullmatch(r'Exception: mu-plugins/kiju-pruebas-b\.php:\d+', r.get('detalle', '')), 'detalle: falla otro plugin, dónde', r)
    p = php("require_once ABSPATH.'wp-admin/includes/template.php'; wp_set_current_user(1); ob_start(); Kiju_Connector_Admin::page(); $r = ob_get_clean();")
    ok('<code>_elementor_page_settings</code>' in p and '<code>Exception: mu-plugins/' in p, 'detalle: sale en los ajustes')
    e, r = operar(obj(id), {**op, 'hash': '0' * 16})
    ok(e == 409 and 'detalle' not in r, 'detalle: solo cuando algo difiere', r)
    php('foreach (json_decode(getenv("IDS")) as $i) { wp_delete_post($i, true); }', IDS=json.dumps(hechas))


def g_repetir():
    """Crear dos veces con la misma clave, y dos enlaces en el mismo párrafo dentro de una petición."""
    cuantos = lambda: php("global $wpdb; $r = (int) $wpdb->get_var(\"SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_title='Una sola vez' AND post_type='post' AND post_status<>'trash'\");")
    op = {'op': 'contenido.crear', 'subtipo': 'post', 'titulo': 'Una sola vez', 'bloques': [{'tipo': 'p', 'html': 'Hola'}]}
    k = f'crear:{uuid.uuid4()}'
    e, r = operar(None, op, clave=k)
    ok(e == 200 and cuantos() == 1, 'crear: acierto', r)
    e, r2 = operar(None, op, clave=k)
    ok(e == 200 and r2['repetido'] and r2['objeto'] == r['objeto'] and cuantos() == 1, 'crear: clave repetida, no duplica', r2)
    for h in ('save_post', 'added_post_meta', 'deleted_post_meta'):
        antes, k = cuantos(), f'muere:{uuid.uuid4()}'
        opcion('kiju_b_muere', h)
        try:
            operar(None, op, clave=k)
            ok(False, f'crear: el corte en {h} no ha cortado')
        except Exception:
            pass
        caducar(k)
        e, r2 = operar(None, op, clave=k)
        ok(e == 200 and cuantos() == antes + 1, f'crear: tras un corte en {h}, uno solo', (r2, antes, cuantos()))
    for n in ('dos_bloques', 'dos_clasico', 'dos_elementor'):
        id = D['ids'][n]

        def igual():
            f = json.loads(foto(id))
            if n != 'dos_elementor':
                return f
            # Elementor reescribe su árbol y sus cachés al guardar: cuenta lo que hay en el editor y lo que se pinta.
            t = next(v for k, v in f[1] if k == '_elementor_data')
            return [f[0]['post_title'], f[0]['post_status'], f[2], sorted(re.findall(r'"(?:id|editor|widgetType|elType)":"(?:[^"\\]|\\.)*"', t))]

        for orden in ('al revés', 'en el mismo orden'):
            a, s = igual(), leer(id)['segmentos'][0]
            e, r = operar(obj(id), *[{'op': 'texto.enlace', 'ref': s['ref'], 'hash': s['hash'], 'ancla': x, 'n': 1, 'url': u} for x, u in (('pintura', D['urls']['entrada']), ('reformas de cocinas', D['urls']['pagina']))])
            h = leer(id)['segmentos'][0]['html'] if e == 200 else ''
            ok(e == 200 and len(r['cambios']) == 2 and f'href="{D["urls"]["entrada"]}">pintura</a>' in h and f'href="{D["urls"]["pagina"]}">reformas de cocinas</a>' in h, f'{n}: dos enlaces en el mismo párrafo', (r, h))
            if e != 200:
                continue
            c = [x['id'] for x in r['cambios']]
            d = [deshacer(x)[1].get('estado') for x in (c[::-1] if orden == 'al revés' else c)]
            ok(d == ['deshecho'] * 2 and igual() == a, f'{n}: los dos deshechos {orden}', (d, leer(id)['segmentos'][0]))


def g_cabeza():
    id, u = D['ids']['pagina'], D['urls']
    h = leer(id)['extras']['precarga']['hash']
    url = lambda: re.findall(r'<link rel="preload" as="image"[^>]*>', http(u['pagina'])[2])

    def comprobar():
        l = url()
        ok(len(l) == 1 and u['media'] in l[0] and 'imagesrcset=' in l[0] and 'imagesizes=' in l[0], 'precarga: se pinta con sus tamaños', l)
        s = re.search(r'imagesrcset="([^"]*)" imagesizes="([^"]*)"', l[0]) if l else None
        img = re.search(r'<img[^>]*wp-image-[^>]*>', http(u['pagina'])[2]).group(0)
        ok(s and f'srcset="{s.group(1)}"' in img and s.group(2) in img, 'precarga: los mismos tamaños que la imagen', (l, img))
        ok(leer(id)['extras']['precarga']['url'] == u['media'], 'precarga: se lee')

    def otro():
        v = php(f"$r = get_post_meta({id}, '_kiju_precarga', true);")
        php(f"update_post_meta({id}, '_kiju_precarga', wp_slash('{{\"url\":\"http://127.0.0.1:8098/x.jpg\",\"medio\":null}}'));")
        return lambda: php(f"update_post_meta({id}, '_kiju_precarga', wp_slash(base64_decode('{base64.b64encode(v.encode()).decode()}')));")

    ciclo('precarga', obj(id), {'op': 'precarga', 'hash': h, 'url': u['media']}, lambda: foto(id), comprobar, otro)
    ok(url() == [], 'precarga: deshecha, no se pinta')
    for x in ('https://otra.com/a.jpg', '/pagina/', 'javascript:alert(1)//a.jpg'):
        ok(operar(obj(id), {'op': 'precarga', 'hash': h, 'url': x})[0] == 422, f'precarga: rechaza {x}')

    o = obj(D['ids']['obras'], 'termino')
    for nombre, ob, dire, mirar in (('hreflang', obj(id), u['pagina'], lambda: foto(id)), ('hreflang en categoría', o, u['obras'], lambda: json.dumps(foto_termino(D['ids']['obras'])))):
        hh = v2('leer', {'objeto': ob})[1]['extras']['hreflang']['hash']
        idi = [{'codigo': 'es', 'url': dire}, {'codigo': 'en-GB', 'url': 'https://example.com/en/'}, {'codigo': 'x-default', 'url': dire}]

        def comprobar():
            l = re.findall(r'hreflang="([^"]+)" href="([^"]+)"', http(dire)[2])
            ok(l == [(x['codigo'], x['url']) for x in idi], f'{nombre}: se pinta', l)

        ciclo(nombre, ob, {'op': 'hreflang', 'hash': hh, 'idiomas': idi}, mirar, comprobar)
    hh = leer(id)['extras']['hreflang']['hash']
    e, r = operar(obj(id), {'op': 'hreflang', 'hash': hh, 'idiomas': [{'codigo': 'fr', 'url': 'https://example.com/fr/'}]}, simular=True)
    ok([x['url'] for x in r['cambios'][0]['despues']] == [u['pagina'], 'https://example.com/fr/'], 'hreflang: añade la propia página', r)
    for l in ([{'codigo': 'es_ES', 'url': u['pagina']}], [{'codigo': 'es', 'url': 'mailto:a@b.c'}], [{'codigo': 'fr', 'url': u['pagina']}, {'codigo': 'fr', 'url': 'https://e.com/'}], []):
        ok(operar(obj(id), {'op': 'hreflang', 'hash': hh, 'idiomas': l})[0] == 422, f'hreflang: rechaza {l}')
    e, r = operar(obj(id), {'op': 'hreflang', 'hash': hh, 'idiomas': [{'codigo': 'fr', 'url': 'https://example.com/fr/'}]})
    opcion('kiju_b_idiomas', 1)
    ok('hreflang' not in v2('sitio')[1]['capacidades'] and 'hreflang="fr"' not in http(u['pagina'])[2], 'hreflang: con un plugin de idiomas ni se ofrece ni se pinta')
    ok(operar(obj(id), {'op': 'hreflang', 'hash': hh, 'idiomas': None})[0] == 501, 'hreflang: con un plugin de idiomas, no')
    opcion('kiju_b_idiomas', None)


def g_textos():
    t = D['ids']['obras']
    o = obj(t, 'termino')
    r = leer(t, 'termino')
    ok('hash_campos' in r and 'viejo' in r['descripcion'], 'término: se lee la descripción', r)

    def comprobar():
        r = leer(t, 'termino')
        ok(r['titulo'] == 'Reformas &amp; obras' and '<h2>Obras</h2>' in r['descripcion'] and 'onclick' not in r['descripcion'] and 'class' not in r['descripcion'], 'término: saneado', r['descripcion'])

    def otro():
        v = php(f"$r = get_term({t})->description;")
        php(f"global $wpdb; $wpdb->update($wpdb->term_taxonomy, array('description'=>'De una persona'), array('term_id'=>{t})); clean_term_cache({t});")
        return lambda: php(f"global $wpdb; $wpdb->update($wpdb->term_taxonomy, array('description'=>base64_decode('{base64.b64encode(v.encode()).decode()}')), array('term_id'=>{t})); clean_term_cache({t});")

    ciclo('término', o, {'op': 'termino.campos', 'hash': r['hash_campos'], 'nombre': 'Reformas & obras', 'descripcion': '<h2 class="x">Obras</h2><p onclick="x()">Con <a href="/contacto/">contacto</a>.</p><script>alert(1)</script>'}, lambda: foto_termino(t), comprobar, otro)
    for v in ('<a href="http://otra.com/">x</a>', '[gallery]', '<!-- wp:x -->'):
        ok(operar(o, {'op': 'termino.campos', 'hash': r['hash_campos'], 'descripcion': v})[0] == 422, f'término: rechaza {v}')

    e = D['ids']['entrada']
    x = leer(e)['extras']['terminos']['category']
    ok(x['terminos'] == sorted([t, D['ids']['consejos']]), 'categorías: se leen', x)
    ciclo('categorías', obj(e), {'op': 'contenido.terminos', 'hash': x['hash'], 'taxonomia': 'category', 'terminos': [D['ids']['noticias'], t]}, lambda: foto(e),
          lambda: ok(leer(e)['extras']['terminos']['category']['terminos'] == sorted([t, D['ids']['noticias']]), 'categorías: puestas'),
          lambda: (php(f"wp_set_object_terms({e}, array({D['ids']['consejos']}), 'category');"), lambda: php(f"wp_set_object_terms({e}, array({t},{D['ids']['noticias']}), 'category');"))[1])
    ok(operar(obj(e), {'op': 'contenido.terminos', 'hash': x['hash'], 'taxonomia': 'category', 'terminos': [99999]})[0] == 422, 'categorías: rechaza la que no existe')
    ok(operar(obj(e), {'op': 'contenido.terminos', 'hash': x['hash'], 'taxonomia': 'nav_menu', 'terminos': [t]})[0] == 422, 'categorías: rechaza otra taxonomía')

    p = D['ids']['producto']
    x = leer(p)['extras']['producto']
    ok(x['descripcion_corta'] == 'Descripción <em>corta</em>.', 'producto: se lee', x)
    precio = lambda: php(f"$q = wc_get_product({p}); $r = array($q->get_price(), $q->get_stock_quantity(), $q->get_sku(), $q->get_tax_class());")
    p0 = precio()

    def comprobar():
        x = leer(p)['extras']['producto']
        ok(x['descripcion'] == '<p>Nueva <strong>larga</strong></p>' and x['descripcion_corta'] == 'Nueva corta' and precio() == p0, 'producto: textos nuevos y precio intacto', (x, precio()))

    def otro():
        php(f"global $wpdb; $wpdb->update($wpdb->posts, array('post_excerpt'=>'De una persona'), array('ID'=>{p})); clean_post_cache({p});")
        return lambda: php(f"global $wpdb; $wpdb->update($wpdb->posts, array('post_excerpt'=>'Nueva corta'), array('ID'=>{p})); clean_post_cache({p});")

    op = {'op': 'producto.campos', 'hash': x['hash'], 'descripcion': '<p>Nueva <strong>larga</strong></p>', 'descripcion_corta': 'Nueva corta', 'precio': 1}
    ciclo('producto', obj(p), op, lambda: foto(p), comprobar, otro)
    ok(operar(obj(e), op)[0] == 409, 'producto: una entrada no lo es')
    r = leer(p)
    e2, r2 = operar(obj(p), op, {'op': 'contenido.campos', 'hash': r['campos_hash'], 'extracto': 'Otro'})
    ok(e2 == 422 and foto(p) == foto(p), 'producto: no se cruza con otra operación sobre lo mismo', r2)
    e2, r2 = operar(obj(p), op, {'op': 'texto.sustituir', 'ref': r['segmentos'][0]['ref'], 'hash': r['segmentos'][0]['hash'], 'html': 'Otro'})
    ok(e2 == 422, 'producto: ni con un cambio de texto', r2)
    # Dos operaciones juntas y la segunda falla al guardar: vuelve también la primera.
    a = foto(p)
    q = leer(p)['extras']
    opcion('kiju_b_falla', 'post_updated')
    e2, r2 = operar(obj(p), {'op': 'precarga', 'hash': q['precarga']['hash'], 'url': D['urls']['media']}, {**op, 'hash': q['producto']['hash']})
    opcion('kiju_b_falla', None)
    ok(e2 == 500 and foto(p) == a, 'producto: si falla otro plugin, vuelve todo', r2)


def g_medicion():
    s = lambda: v2('ajustes', {})[1]['medicion']
    ok(s()['activo'] is False, 'medición: apagada al empezar', s())
    hay = lambda: 'kijutech-medicion' in http(D['urls']['pagina'])[2]
    mirar = lambda: json.dumps([php("$r = get_option('kiju_connector_medicion');"), hay()])

    def comprobar():
        t = http(D['urls']['pagina'])[2]
        js = re.search(r'<script id="kijutech-medicion">(.*?)</script>', t, re.S)
        ok(js and 'kiju_contacto' in js.group(1), 'medición: se pinta', t[-500:])
        with open(os.path.join(AQUI, 'medicion.js'), encoding='utf8') as f:
            r = subprocess.run(['docker', 'run', '--rm', '-i', '--network', 'none', 'node:24-alpine', 'node', '-'], input=('const CODIGO=' + json.dumps(js.group(1)) + ';\n' + f.read()).encode(), capture_output=True, env=ENV)
        x = r.stdout.decode().strip()
        ok(x == 'formulario formulario telefono correo whatsapp whatsapp formulario formulario | sin datos', 'medición: qué apunta y qué no', x + r.stderr.decode()[-500:])

    def galleta(v):
        c = http(D['urls']['pagina'], f'kiju_gf={v}'.encode(), {'Content-Type': 'application/x-www-form-urlencoded'})[1]
        return 'kiju_contacto=1' in str(c.get('Set-Cookie', ''))

    ok(not galleta('bien'), 'medición: apagada, sin cookie')
    opcion('kiju_connector_medicion', '1')
    ok(galleta('bien') and not galleta('mal') and not galleta('spam'), 'medición: Gravity sin AJAX cuenta solo si ha valido')
    opcion('kiju_connector_medicion', None)
    ciclo('medición', None, {'op': 'medicion.contactos', 'hash': s()['hash'], 'activo': True}, mirar, comprobar)
    ok(operar(obj(D['ids']['pagina']), {'op': 'medicion.contactos', 'hash': s()['hash'], 'activo': True})[0] in (409, 422), 'medición: no lleva objeto')


def abrir_copia(nombre):
    b = sh('cat', f'{carpeta()}/{nombre}')
    cab = b'<?php http_response_code( 404 ); exit; __halt_compiler();'
    ok(b.startswith(cab), 'copia: cabecera')
    return gzip.decompress(b[len(cab):]).decode('utf8')


def g_copias():
    op = {'op': 'copia.crear', 'motivo': 'Antes de cambiar\nla cabecera'}
    php("update_option('_wp_session_abc', 'secreto-sesion'); set_transient('kiju_t', 'secreto-transitorio');")
    php("wp_insert_comment(array('comment_post_ID'=>1,'comment_content'=>'secreto-comentario','comment_author_email'=>'secreto-comentario@example.test'));")
    dirs = lambda: sh('sh', '-c', 'ls /var/www/html/wp-content | grep "^kijutech-" | wc -l').decode().strip()
    n = len(cajas('copia')) if php("$r = get_option('kiju_connector_carpeta');") else 0
    e, r = operar(None, op, simular=True)
    ok(e == 200 and r['cambios'][0]['despues']['tablas'] >= 8 and (n == 0 or len(cajas('copia')) == n), 'copia: simular no escribe', r)
    k = f'copia:{uuid.uuid4()}'
    e, r = operar(None, op, clave=k)
    ok(e == 200, 'copia: acierto', r)
    d, id = r['cambios'][0]['despues'], r['cambios'][0]['id']
    print('    copia:', d)
    sql = abrir_copia(d['nombre'])
    ok(sql.rstrip().endswith('-- Fin') and 'Página con imágenes' in sql and 'blogname' in sql, 'copia: entera')
    php("foreach (array('wp_mail_smtp','woocommerce_stripe_settings','woocommerce_ppcp-gateway_settings','mi_plugin_api_key','elementor_pro_license_key','redsys_datos') as $o) { update_option($o, array('x'=>'secreto-opcion')); } update_option('mi_tema_color', 'opcion-normal');")
    sql = abrir_copia(operar(None, op)[1]['cambios'][0]['despues']['nombre'])
    ok('opcion-normal' in sql and 'nav_menu_item' in sql and '\'_form\'' in sql, 'copia: ajustes, menús y formularios sí')
    for x in ('secreto-opcion', 'secreto-mphb_booking', 'secreto-wpcf7s', 'secreto-elementor_cf_db', 'secreto-tribe_rsvp_attendees', 'secreto-pedido', 'secreto-sesion', 'secreto-transitorio', 'secreto-comentario', comun.SECRETO, comun.CLAVE, 'admin@example.test\',\'admin', 'wp_users` ', 'wp_usermeta', 'user_pass', 'session_tokens', 'kiju_connector_carpeta', 'CREATE TABLE IF NOT EXISTS `wp_comments'):
        ok(x not in sql, f'copia: no lleva «{x[:30]}»')
    # Restaurada en una base vacía, deja las mismas filas.
    m = lambda *a, entrada=None: subprocess.run(['docker', 'exec', '-i', 'kiju_wp_db_b', 'mariadb', '-uroot', '-praiz_local', *a], input=entrada, capture_output=True, env=ENV)
    m('-e', 'DROP DATABASE IF EXISTS copia; CREATE DATABASE copia;')
    x = m('copia', entrada=sql.encode())
    ok(x.returncode == 0, 'copia: se puede importar', x.stderr[-500:])
    q = "SELECT MD5(GROUP_CONCAT(CONCAT(ID,MD5(post_content),MD5(post_title)) ORDER BY ID SEPARATOR ',')) FROM {}.wp_posts WHERE post_type IN ({t}); SELECT COUNT(*), MD5(GROUP_CONCAT(MD5(m.meta_value) ORDER BY m.meta_id)) FROM {}.wp_postmeta m JOIN {}.wp_posts p ON p.ID=m.post_id WHERE p.post_type IN ({t}); SELECT COUNT(*) FROM {}.wp_term_relationships WHERE object_id IN (SELECT ID FROM wp.wp_posts WHERE post_type IN ({t}));".replace('{t}', "'page','post','attachment','product','wpcf7_contact_form','elementor_library','nav_menu_item'")
    a, b = (m('-N', '-e', 'SET SESSION group_concat_max_len=100000000; ' + q.replace('{}', z)).stdout for z in ('wp', 'copia'))
    ok(a == b and len(a) > 40, 'copia: importada, mismas filas', (a, b))
    m('-e', 'DROP DATABASE copia;')
    # Desde fuera no se lee, ni aunque el servidor no haga caso de .htaccess.
    base = f'{ORIGEN}/wp-content/{carpeta().rsplit("/", 1)[1]}'
    ok(http(f'{base}/{d["nombre"]}')[0] in (403, 404), 'copia: cerrada con .htaccess')
    sh('mv', f'{carpeta()}/.htaccess', '/tmp/kiju-ht')
    e, cab, t = http(f'{base}/{d["nombre"]}')
    ok(e == 404 and t == '', 'copia: sin .htaccess tampoco sale nada', (e, t[:100]))
    e, _, t = http(f'{base}/')
    ok(e == 404 and t == '', 'copia: sin listado de carpeta', (e, t[:100]))
    sh('mv', '/tmp/kiju-ht', f'{carpeta()}/.htaccess')
    hay = cajas('copia')
    ok(estado(id) == 'vigente' and operar(None, op, clave=k)[1]['repetido'] and cajas('copia') == hay, 'copia: clave repetida, no duplica')
    cortar(k)
    ok(operar(None, op, clave=k)[1]['cambios'][0]['id'] == id and cajas('copia') == hay, 'copia: tras un corte retoma la hecha, no duplica')
    s = v2('salud', {})[1]['copias']['propias']
    ok(s['cuantas'] == min(5, n + 2) and s['tope_mb'] == 200, 'copia: sale en salud', s)
    # Una por segundo: se ordenan por la hora de su nombre, y en el mismo segundo es azar cuál se queda.
    ids = [(time.sleep(1.1), operar(None, op)[1]['cambios'][0])[1] for _ in range(6)]
    ok(len(cajas('copia')) == 5 and ids[-1]['despues']['nombre'] in cajas('copia') and estado(id) == 'divergido', 'copia: se guardan las 5 últimas', cajas('copia'))
    c = ids[-1]
    sh('sh', '-c', f'printf x >> {carpeta()}/{c["despues"]["nombre"]}')
    ok(deshacer(c['id'])[1]['estado'] == 'divergido', 'copia: tocada por otro')
    ok(deshacer(ids[-2]['id'])[1]['estado'] == 'deshecho' and len(cajas('copia')) == 4, 'copia: deshacer la borra')
    ok(dirs() == '1', 'copia: una sola carpeta', dirs())
    # Muchas filas grandes con poca memoria.
    php("global $wpdb; for ($i=0;$i<60;$i++) { $wpdb->insert($wpdb->postmeta, array('post_id'=>1,'meta_key'=>'_peso','meta_value'=>str_repeat(md5($i).\"'\\\\\\n\", 60000))); }")
    r = php("$r = array(memory_get_peak_usage()); $p = Kiju2_Copias::planificar(null, array('motivo'=>'x'), false); $d = Kiju2_Copias::aplicar($p, 0, function(){}); $r[] = memory_get_peak_usage(); Kiju2_Copias::revertir($d['datos']); $wpdb->query(\"DELETE FROM {$wpdb->postmeta} WHERE meta_key='_peso'\");")
    print('    memoria:', [round(x / 1048576) for x in r], 'MB para', 60 * 35 * 60000 // 1048576, 'MB de filas')
    ok(r[1] - r[0] < 40 * 1048576, 'copia: memoria acotada', r)
    opcion('kiju_connector_read_only', 1)
    ok(operar(None, op)[0] == 423, 'copia: solo lectura')
    php("delete_option('_wp_session_abc');")


CAB = '<?php\n/*\nPlugin Name: {n}\nVersion: {v}\nUpdate URI: https://canal.kiju.test/{n}\n*/\n'
ROTURAS = {
    'fatal al cargar': "no_existe_esta_funcion();",
    'error de sintaxis': "if ( { ",
    'portada en blanco': "add_action('template_redirect', function () { while (ob_get_level()) { ob_end_clean(); } exit; });",
    'fatal solo en el panel': "add_action('admin_init', function () { no_existe(); });",
    'fatal solo en la entrada': "add_action('login_head', function () { no_existe(); });",
    'error 500 en la portada': "add_action('template_redirect', function () { status_header(503); echo 'x'; exit; });",
    'tira la API': "add_action('rest_api_init', function () { no_existe(); });",
}


def ofrecer(n, v, extra, quitar=False, zip_malo=False):
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w') as z:
        z.writestr(f'{n}/{n}.php', CAB.format(n=n, v=v) + extra)
        z.writestr(f'{n}/nuevo/{v}.txt', 'nuevo ' + v)
    j = {'id': f'https://canal.kiju.test/{n}', 'slug': n, 'plugin': f'{n}/{n}.php', 'version': v, 'new_version': v, 'url': '', 'package': f'https://canal.kiju.test/{n}.zip'}
    d = '/var/www/html/wp-content/uploads/kiju-canal'
    sh('mkdir', '-p', d)
    sh('sh', '-c', f'cat > {d}/{n}.zip', entrada=b.getvalue()[:200] if zip_malo else b.getvalue())
    sh('sh', '-c', f'cat > {d}/{n}.json', entrada=json.dumps(j).encode())


def instalar(n, v='1.0.0'):
    d = f'/var/www/html/wp-content/plugins/{n}'
    sh('rm', '-rf', d)
    sh('mkdir', '-p', f'{d}/incluye/vacia')
    sh('sh', '-c', f'cat > {d}/{n}.php', entrada=(CAB.format(n=n, v=v) + f"add_action('wp_footer', function () {{ echo '<!-- {n} {v} -->'; }});").encode())
    sh('sh', '-c', f'head -c 3000 /dev/urandom > "{d}/incluye/dato ñ.bin"; chmod 640 "{d}/incluye/dato ñ.bin"')
    php(f"require_once ABSPATH.'wp-admin/includes/plugin.php'; wp_clean_plugins_cache(true); $r = activate_plugin('{n}/{n}.php');")


def g_plugins():
    n = 'kiju-ensayo'
    a = f'{n}/{n}.php'
    d = f'/var/www/html/wp-content/plugins/{n}'
    arbol = lambda: sh('sh', '-c', f'cd {d} 2>/dev/null || exit 0; find . -printf "%P %y %m\\n" | sort && find . -type f | sort | xargs -d "\\n" sha256sum').decode() + json.dumps(php("$r = get_option('active_plugins');"))
    sh('sh', '-c', 'rm -rf /var/www/html/wp-content/uploads/kiju-canal; rm -f ' + carpeta_o_nada() + '/antes-*')
    instalar(n)
    antes = arbol()
    op = {'op': 'plugin.actualizar', 'archivo': a, 'version_actual': '1.0.0'}
    e, r = operar(None, op)
    ok(e == 409 and arbol() == antes, 'plugin: sin versión nueva', r)
    ofrecer(n, '1.1.0', f"add_action('wp_footer', function () {{ echo '<!-- {n} 1.1.0 -->'; }});")
    php("wp_clean_plugins_cache(true); require_once ABSPATH.'wp-admin/includes/update.php'; wp_update_plugins();")
    s = {x['archivo']: x for x in v2('salud', {})[1]['plugins']}
    ok(s[a]['disponible'] == '1.1.0' and s[a]['activo'], 'plugin: salud lo ofrece', s[a])
    ok(operar(None, {**op, 'version_actual': '0.9'})[0] == 409, 'plugin: versión cambiada')
    e, r = operar(None, {**op, 'archivo': 'kijutech-connector/kijutech-connector.php'})
    ok(e == 409, 'plugin: el conector no', r)
    for x in ('../../x.php', 'no-existe/x.php', '/etc/passwd'):
        ok(operar(None, {**op, 'archivo': x})[0] in (404, 422), f'plugin: rechaza {x}')
    ciclo('plugin', None, op, arbol, lambda: ok(f'{n} 1.1.0' in http(ORIGEN + '/')[2] and php("$r = file_exists(ABSPATH.'.maintenance');") is False, 'plugin: la versión nueva funciona'),
          lambda: (sh('sh', '-c', f'printf "//x" >> {d}/{n}.php'), lambda: sh('sh', '-c', f'truncate -s -3 {d}/{n}.php'))[1])
    ok(f'{n} 1.0.0' in http(ORIGEN + '/')[2] and not cajas('antes'), 'plugin: deshecho, funciona la anterior y no quedan restos', cajas('antes'))
    for q, cod in ROTURAS.items():
        ofrecer(n, '2.0.0', cod)
        e, r = operar(None, op)
        ok(e == 500 and r['code'] == 'kiju_guardado_distinto' and arbol() == antes and f'{n} 1.0.0' in http(ORIGEN + '/')[2], f'plugin: vuelve solo con {q}', (r, arbol() == antes))
    ofrecer(n, '2.0.0', '', zip_malo=True)
    e, r = operar(None, op)
    ok(e == 500 and arbol() == antes, 'plugin: zip dañado', r)
    ofrecer(n, '1.2.0', "/* 1.2 */")
    for h in ('upgrader_process_complete', 'upgrader_clear_destination'):
        k = f'muere:{uuid.uuid4()}'
        opcion('kiju_b_muere', h)
        try:
            operar(None, op, clave=k)
        except Exception:
            pass
        sh('rm', '-f', '/var/www/html/.maintenance')  # WordPress lo caduca solo a los 10 minutos.
        ok(arbol() != antes, f'plugin: el corte en {h} deja la carpeta a medias')
        caducar(k)
        php('Kiju2_Sueltas::recoger();')
        ok(arbol() == antes, f'plugin: tras el corte en {h}, repuesto', arbol())
    opcion('kiju_b_falla', 'upgrader_process_complete')
    e, r = operar(None, op)
    ok(e == 500 and arbol() == antes, 'plugin: falla otro plugin al terminar', r)
    plugins_dir = '/var/www/html/wp-content/plugins'
    # No se puede renombrar en la carpeta de plugins (pasa lo mismo entre dos discos): se copia encima.
    opcion('kiju_b_cierra', [plugins_dir])
    opcion('kiju_b_falla', 'upgrader_process_complete')
    e, r = operar(None, op)
    sh('chmod', '755', plugins_dir)
    ok(e == 500 and r['code'] == 'kiju_guardado_distinto' and arbol() == antes and not filas_a_medias() and not cajas('antes'), 'plugin: sin poder renombrar también se repone', (r, arbol()))
    # Tampoco se puede escribir dentro: la reposición falla y no se pierde con qué reintentarla.
    opcion('kiju_b_cierra', [plugins_dir, d])
    opcion('kiju_b_falla', 'upgrader_process_complete')
    k = f'falla:{uuid.uuid4()}'
    e, r = operar(None, op, clave=k)
    ok(e == 500 and r['code'] == 'kiju_a_medias' and filas_a_medias() == 1 and len(cajas('antes')) == 1 and arbol() != antes, 'plugin: si no se puede reponer, se dice y se guarda la copia', (r, filas_a_medias(), cajas('antes')))
    opcion('kiju_b_cierra', None)
    php(f"global $wpdb; $wpdb->query(\"UPDATE {{$wpdb->prefix}}kiju_peticiones SET creada='2025-01-01'\"); $wpdb->query(\"UPDATE {{$wpdb->prefix}}kiju_cambios SET creado='2025-01-01'\");")
    sh('sh', '-c', f'touch -d 2025-01-01 {carpeta()}/antes-*')
    php('Kiju2_Almacen::purgar(); Kiju2_Caja::purgar();')
    ok(filas_a_medias() == 1 and len(cajas('antes')) == 1, 'plugin: la limpieza respeta lo que está a medias')
    sh('chmod', '755', plugins_dir, d)
    caducar(k)
    opcion('auto_updater.lock', int(time.time()))
    php('Kiju2_Sueltas::recoger();')
    ok(filas_a_medias() == 1 and arbol() != antes, 'plugin: mientras WordPress actualiza, no se repone')
    opcion('auto_updater.lock', None)
    php('Kiju2_Sueltas::recoger();')
    ok(arbol() == antes and not filas_a_medias() and not cajas('antes'), 'plugin: en cuanto se puede, la limpieza horaria repone', arbol())
    # PHP se queda sin tiempo: se repone al salir y no queda nada pendiente.
    k = f'agota:{uuid.uuid4()}'
    opcion('kiju_b_agota', 'upgrader_process_complete')
    e = operar_crudo(op, k)
    ok(e == 500 and arbol() == antes and not filas_a_medias() and not cajas('antes'), 'plugin: sin tiempo, se repone al salir y queda resuelto', (e, filas_a_medias(), cajas('antes')))
    e, r = operar(None, op, clave=k)
    ok(e == 200, 'plugin: y se puede repetir enseguida', r)
    ok(deshacer(r['cambios'][0]['id'])[1]['estado'] == 'deshecho' and arbol() == antes, 'plugin: deshecho')
    # Se corta y, antes de reponer, una persona instala otra versión a mano y apaga otro plugin.
    k = f'muere:{uuid.uuid4()}'
    opcion('kiju_b_muere', 'upgrader_process_complete')
    try:
        operar(None, op, clave=k)
    except Exception:
        pass
    sh('rm', '-f', '/var/www/html/.maintenance')
    instalar(n, '3.0.0')
    php("update_option('active_plugins', array_values(array_diff(get_option('active_plugins'), array('contact-form-7/wp-contact-form-7.php'))));")
    x = arbol()
    caducar(k)
    php('Kiju2_Sueltas::recoger();')
    ok(arbol() == x and not filas_a_medias() and len(cajas('antes')) == 1, 'plugin: la versión que puso una persona no se pisa, queda resuelto y se guarda la copia', (filas_a_medias(), cajas('antes')))
    sh('sh', '-c', f"touch -d '-29 days' {carpeta()}/antes-*")
    php('Kiju2_Caja::purgar();')
    ok(len(cajas('antes')) == 1, 'plugin: esa copia sigue a los 29 días')
    sh('sh', '-c', f"touch -d '-31 days' {carpeta()}/antes-*")
    php('Kiju2_Caja::purgar();')
    ok(not cajas('antes'), 'plugin: y la retira la purga a los 30')
    php("require_once ABSPATH.'wp-admin/includes/plugin.php'; activate_plugin('contact-form-7/wp-contact-form-7.php');")
    instalar(n)
    antes = arbol()
    # Una vuelta atrás cortada a medias se termina.
    e, r = operar(None, op)
    c = r['cambios'][0]['id']
    php(f"$f = Kiju2_Almacen::cambio({c}); $x = $f->datos; $x['suelta']['deshaciendo'] = true; Kiju2_Almacen::actualizar({c}, array('datos'=>$x));")
    sh('rm', '-rf', f'{d}/nuevo')
    e, r = deshacer(c)
    ok(r.get('estado') == 'deshecho' and arbol() == antes, 'plugin: una vuelta atrás cortada se termina', r)
    # Deshacer que no se puede hacer: se queda la nueva entera, sin marca, y luego se deshace bien.
    marca = lambda c: php(f"$f = Kiju2_Almacen::cambio({c}); $r = array($f->estado, !empty($f->datos['suelta']['deshaciendo']));")
    e, r = operar(None, op)
    c = r['cambios'][0]['id']
    x = arbol()
    opcion('auto_updater.lock', int(time.time()))
    e, r = deshacer(c)
    ok(e == 409 and r['code'] == 'kiju_ocupada' and marca(c) == ['vigente', False] and arbol() == x, 'plugin: deshacer mientras WordPress actualiza no deja marca', (r, marca(c)))
    opcion('auto_updater.lock', None)
    sh('chmod', '555', d)
    e, r = deshacer(c)
    sh('chmod', '755', d)
    ok(e == 500 and r['code'] == 'kiju_guardado_distinto' and marca(c) == ['vigente', False] and arbol() == x and not cajas('antes-0'), 'plugin: si no se puede volver atrás, se queda la nueva y sin marca', (r, marca(c), cajas('antes')))
    ok(deshacer(c)[1].get('estado') == 'deshecho' and arbol() == antes, 'plugin: y después sí se deshace')
    # La versión anterior ya no funciona con lo que hay ahora: se deja lo que había, entero o a medias.
    sh('sh', '-c', f"echo \"if (get_option('kiju_b_rompe')) {{ no_existe(); }}\" >> {d}/{n}.php")
    antes = arbol()
    e, r = operar(None, op)
    c = r['cambios'][0]['id']
    opcion('kiju_b_rompe', 1)
    x = arbol()
    e, r = deshacer(c)
    ok(e == 500 and r['code'] == 'kiju_guardado_distinto' and 'portada' in r['message'] and arbol() == x and marca(c) == ['vigente', False], 'plugin: si con la anterior falla la web, se deja la nueva', (r, marca(c)))
    php(f"$f = Kiju2_Almacen::cambio({c}); $x = $f->datos; $x['suelta']['deshaciendo'] = true; Kiju2_Almacen::actualizar({c}, array('datos'=>$x));")
    sh('rm', '-rf', f'{d}/nuevo')
    x = arbol()
    e, r = deshacer(c)
    ok(e == 500 and r['code'] == 'kiju_guardado_distinto' and arbol() == x and marca(c) == ['vigente', True], 'plugin: también si la carpeta estaba a medias, y se puede repetir', (r, marca(c)))
    # La web ya fallaba con la nueva por otra cosa: se vuelve a la anterior y se dice que sigue fallando.
    opcion('kiju_b_rompe', None)
    php("$f = WP_PLUGIN_DIR.'/kiju-malo'; @mkdir($f); file_put_contents($f.'/kiju-malo.php', \"<?php\\n/* Plugin Name: Malo */\\nadd_action('template_redirect', function () { no_existe(); });\"); update_option('active_plugins', array_merge(get_option('active_plugins'), array('kiju-malo/kiju-malo.php')));")
    e, r = deshacer(c)
    ok(e == 500 and r['code'] == 'kiju_a_medias' and 'sigue fallando' in r['message'], 'plugin: deshacer con la web ya rota lo dice', r)
    ok(marca(c)[0] == 'deshecho' and not cajas('antes'), 'plugin: y el cambio cuenta como deshecho', marca(c))
    php("update_option('active_plugins', array_values(array_diff(get_option('active_plugins'), array('kiju-malo/kiju-malo.php')))); unlink(WP_PLUGIN_DIR.'/kiju-malo/kiju-malo.php'); rmdir(WP_PLUGIN_DIR.'/kiju-malo');")
    ok(arbol() == antes and deshacer(c)[1].get('estado') == 'ya_deshecho', 'plugin: y queda la anterior entera')
    # Falla escribir un archivo al reponer (no una carpeta): también es «a medias», y la limpieza lo termina.
    sh('rm', '-rf', f'{d}/incluye')
    antes = arbol()
    opcion('kiju_b_cierra', [plugins_dir, d])
    opcion('kiju_b_falla', 'upgrader_process_complete')
    k = f'falla:{uuid.uuid4()}'
    e, r = operar(None, op, clave=k)
    ok(e == 500 and r['code'] == 'kiju_a_medias' and filas_a_medias() == 1, 'plugin: si no se puede escribir un archivo al reponer, a medias', r)
    opcion('kiju_b_cierra', None)
    caducar(k)
    e, r = operar(None, op, clave=k)
    ok(e == 500 and r['code'] == 'kiju_a_medias' and filas_a_medias() == 1, 'plugin: y al repetir sin poder escribir, también', r)
    sh('chmod', '755', plugins_dir, d)
    # Se corta mientras reponía: lo que falta es nuestro, aunque la nueva se llegó a poner.
    sh('rm', '-rf', d)
    caducar(k)
    php('Kiju2_Sueltas::recoger();')
    ok(arbol() == antes and not filas_a_medias() and not cajas('antes'), 'plugin: una reposición cortada se termina', arbol())
    # Con la fila pendiente, una persona pone a mano la versión ofrecida o borra el plugin: manda lo suyo.
    def cortado(h):
        k = f'muere:{uuid.uuid4()}'
        opcion('kiju_b_muere', h)
        try:
            operar(None, op, clave=k)
            ok(False, f'plugin: el corte en {h} no ha cortado')
        except Exception:
            pass
        sh('rm', '-f', '/var/www/html/.maintenance')
        caducar(k)
    a_mano = lambda: (time.sleep(1.1), sh('sh', '-c', f'rm -rf {d}; cd /tmp && rm -rf kiju-mano && mkdir kiju-mano && php -r \'$z = new ZipArchive; $z->open("/var/www/html/wp-content/uploads/kiju-canal/{n}.zip"); $z->extractTo("/tmp/kiju-mano");\' && cp -r kiju-mano/{n} {d}'))
    borra = lambda: php(f"require_once ABSPATH.'wp-admin/includes/plugin.php'; require_once ABSPATH.'wp-admin/includes/file.php'; deactivate_plugins('{a}'); $r = delete_plugins(array('{a}'));")
    for h in ('upgrader_process_complete', 'upgrader_clear_destination'):
        for que, hacer in (('pone la ofrecida', a_mano), ('lo borra desde WordPress', borra)):
            cortado(h)
            if que != 'pone la ofrecida' and h == 'upgrader_clear_destination':
                sh('mkdir', '-p', d)
                sh('sh', '-c', f'cat > {d}/{n}.php', entrada=CAB.format(n=n, v='1.0.0').encode())  # A medio vaciar.
            hacer()
            x = arbol()
            php('Kiju2_Sueltas::recoger();')
            ok(arbol() == x != antes and not filas_a_medias() and len(cajas('antes')) == 1, f'plugin: corte en {h} y alguien {que}: no se repone', (filas_a_medias(), cajas('antes'), arbol()))
            sh('sh', '-c', f'rm -f {carpeta()}/antes-*')
            instalar(n)
            sh('rm', '-rf', f'{d}/incluye')
            antes = arbol()
    cortado('upgrader_process_complete')
    sh('rm', '-rf', d)
    php('Kiju2_Sueltas::recoger();')
    ok(sh('sh', '-c', f'test -d {d} && echo si || echo no').decode().strip() == 'no' and not filas_a_medias(), 'plugin: ya puesta la nueva y borrada por FTP: no se repone')
    sh('sh', '-c', f'rm -f {carpeta()}/antes-*')
    instalar(n)
    antes = arbol()
    # La web ya fallaba: no se toca.
    opcion('kiju_b_falla', None)
    php("$f = WP_PLUGIN_DIR.'/kiju-malo'; @mkdir($f); file_put_contents($f.'/kiju-malo.php', \"<?php\\n/* Plugin Name: Malo */\\nadd_action('template_redirect', function () { no_existe(); });\"); update_option('active_plugins', array_merge(get_option('active_plugins'), array('kiju-malo/kiju-malo.php')));")
    x = arbol()
    e, r = operar(None, op)
    ok(e == 409 and arbol() == x, 'plugin: si la web ya da errores, no se toca', r)
    php("update_option('active_plugins', array_values(array_diff(get_option('active_plugins'), array('kiju-malo/kiju-malo.php')))); unlink(WP_PLUGIN_DIR.'/kiju-malo/kiju-malo.php'); rmdir(WP_PLUGIN_DIR.'/kiju-malo');")
    # Tres seguidas: se guardan dos copias.
    v, ids = '1.0.0', []
    for w in ('1.3.0', '1.4.0', '1.5.0'):
        ofrecer(n, w, f'/* {w} */')
        e, r = operar(None, {**op, 'version_actual': v})
        ok(e == 200, f'plugin: a la {w}', r)
        ids.append(r['cambios'][0]['id'])
        v = w
    ok(len(cajas('antes')) == 2 and deshacer(ids[1])[1]['estado'] == 'divergido', 'plugin: dos copias por plugin, y en orden', cajas('antes'))
    ok(deshacer(ids[2])[1]['estado'] == 'deshecho' and deshacer(ids[1])[1]['estado'] == 'deshecho' and deshacer(ids[0])[1].get('motivo') == 'copia_retirada', 'plugin: se deshacen de la última a la primera')
    php(f"require_once ABSPATH.'wp-admin/includes/plugin.php'; deactivate_plugins('{a}');")
    sh('rm', '-rf', d, '/var/www/html/wp-content/uploads/kiju-canal')
    php("wp_clean_plugins_cache(true);")


def g_real():
    """Un plugin de verdad desde wordpress.org."""
    php("require_once ABSPATH.'wp-admin/includes/plugin.php'; require_once ABSPATH.'wp-admin/includes/file.php'; require_once ABSPATH.'wp-admin/includes/class-wp-upgrader.php'; ob_start(); (new Plugin_Upgrader(new Automatic_Upgrader_Skin()))->install('https://downloads.wordpress.org/plugin/classic-editor.1.6.3.zip', array('overwrite_package'=>true)); ob_end_clean(); $r = activate_plugin('classic-editor/classic-editor.php');")
    a = 'classic-editor/classic-editor.php'
    x = lambda: sh('sh', '-c', 'cd /var/www/html/wp-content/plugins/classic-editor && find . -type f | sort | xargs -d "\\n" sha256sum').decode()
    antes = x()
    t = time.time()
    e, r = operar(None, {'op': 'plugin.actualizar', 'archivo': a, 'version_actual': '1.6.3'})
    ok(e == 200 and x() != antes, 'real: se actualiza desde wordpress.org', r)
    print('    real:', r.get('cambios'), round(time.time() - t, 1), 's')
    if e == 200:
        ok(deshacer(r['cambios'][0]['id'])[1]['estado'] == 'deshecho' and x() == antes, 'real: deshacer')
    php(f"require_once ABSPATH.'wp-admin/includes/plugin.php'; deactivate_plugins('{a}');")
    sh('rm', '-rf', '/var/www/html/wp-content/plugins/classic-editor')


def g_salud():
    e, r = v2('salud', {})
    ok(e == 200 and set(r) >= {'wp', 'php', 'plugins', 'temas', 'copias', 'correo', 'formularios', 'cookies', 'cache', 'disco_mb', 'depuracion_visible', 'usuarios_admin', 'indexable', 'tareas_atrasadas'}, 'salud: campos', r)
    f = [x for x in r['formularios'] if x['id'] == str(D['ids']['cf7'])]
    ok(f and f[0]['destino_oculto'] == 'i…@reformas.example.test' and [c['nombre'] for c in f[0]['campos']] == ['your-name', 'your-email', 'your-message'] and len(f[0]['paginas']) == 1, 'salud: formulario', f)
    t = json.dumps(r, ensure_ascii=False)
    ok(not re.search(r'[\w.+-]{2,}@[\w-]+\.', t) and comun.SECRETO not in t and comun.CLAVE not in t, 'salud: sin correos ni claves')
    ok(r['usuarios_admin'] == 1 and r['indexable'] is True and r['depuracion_visible'] is False and r['disco_mb'] > 0, 'salud: valores', {k: v for k, v in r.items() if k not in ('plugins', 'formularios')})
    ok(any(x['archivo'] == 'woocommerce/woocommerce.php' and x['activo'] and x['php_requerido'] for x in r['plugins']), 'salud: plugins', r['plugins'])
    ok(http(f'{ORIGEN}/?rest_route=/kijutech/v2/salud', b'{}', {'Content-Type': 'application/json'})[0] in (401, 403), 'salud: sin firma no')


def g_correo():
    """Los avisos de un formulario de verdad (Contact Form 7), la prueba de correo y a quién avisa cada formulario."""
    f = D['ids']['cf7']
    correo = lambda: v2('salud', {})[1]['correo']

    def enviar(quien='ana@example.test'):
        b = 'kijub'
        datos = {'_wpcf7': f, '_wpcf7_version': '6', '_wpcf7_locale': 'es_ES', '_wpcf7_unit_tag': f'wpcf7-f{f}-p{D["ids"]["contacto"]}-o1', '_wpcf7_container_post': D['ids']['contacto'], 'your-name': 'Ana', 'your-email': quien, 'your-message': 'Hola'}
        cuerpo = ''.join(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n' for k, v in datos.items()) + f'--{b}--\r\n'
        return json.loads(http(f'{ORIGEN}/?rest_route=/contact-form-7/v1/contact-forms/{f}/feedback', cuerpo.encode(), {'Content-Type': f'multipart/form-data; boundary={b}'})[2])
    php(f"update_post_meta({f}, '_mail', array('active'=>true,'recipient'=>'info@reformas.example.test','sender'=>'Web <wordpress@reformas.example.test>','subject'=>'Aviso','body'=>'[your-message]','additional_headers'=>'','attachments'=>'','use_html'=>false,'exclude_blank'=>false));")
    ok(correo()['envios'] == {'bien_30': 0, 'mal_30': 0, 'ultimo_bien': None, 'ultimo_mal': None, 'clase': None} and correo()['sustituido'] is False, 'correo: de entrada, cero', correo())
    opcion('kiju_b_correo', 'bien')
    r = enviar()
    x = correo()['envios']
    ok(r.get('status') == 'mail_sent' and (x['bien_30'], x['mal_30']) == (1, 0) and x['ultimo_bien'], 'correo: un aviso que sale', (r, x))
    opcion('kiju_b_correo', 'mal')
    r = enviar()
    x = correo()['envios']
    ok(r.get('status') == 'mail_failed' and (x['bien_30'], x['mal_30'], x['clase']) == (1, 1, 'conexion'), 'correo: un aviso que falla', (r, x))
    # Un correo que no es de un formulario no cuenta.
    php("wp_mail('otro@example.test', 'Pedido', 'x');")
    ok(correo()['envios']['mal_30'] == 1, 'correo: los demás correos no cuentan')
    g = php("$r = get_option('kiju_connector_correo');")
    ok('@' not in json.dumps(g) and 'Ana' not in json.dumps(g), 'correo: no guarda datos', g)
    # La prueba.
    c = uuid.uuid4().hex
    for malo in ({}, {'codigo': 'x'}, {'codigo': c + '\n'}, {'codigo': [c]}):
        ok(v2('correo', malo)[1].get('code') == 'kiju_valor', 'correo: código malo', malo)
    e, r = v2('correo', {'codigo': c, 'para': 'otro@example.test', 'to': 'otro@example.test'})
    a = php("$r = get_option('kiju_b_correo_a');")
    ok(e == 200 and r == {'sale': False, 'clase': 'conexion'} and a[0] in ('prueba-web@equipo.kijutech.com', ['prueba-web@equipo.kijutech.com']) and a[1] == f'Kijutech: prueba de correo {c}' and 'otro@' not in json.dumps(a), 'correo: la prueba que no sale, y solo a Kijutech', (r, a))
    ok(v2('correo', {'codigo': c})[1].get('code') == 'kiju_ocupada', 'correo: no se repite seguida')
    php("delete_transient('kiju_correo_prueba');")
    opcion('kiju_b_correo', 'bien')
    ok(v2('correo', {'codigo': c})[1] == {'sale': True, 'clase': None} and correo()['envios']['mal_30'] == 1 and correo()['envios']['bien_30'] == 1, 'correo: la prueba que sale no cuenta como aviso')
    php("delete_transient('kiju_correo_prueba');")
    opcion('kiju_b_correo', 'cuelga')
    t0 = time.time()
    r = v2('correo', {'codigo': c})[1]
    ok(r == {'sale': False, 'clase': 'conexion'} and time.time() - t0 < 50, 'correo: un servidor que no contesta no la deja colgada', (r, time.time() - t0))
    php("delete_transient('kiju_correo_prueba');")
    opcion('kiju_connector_read_only', 1)
    ok(v2('correo', {'codigo': c})[1].get('code') == 'kiju_sin_capacidad', 'correo: en solo lectura no')
    opcion('kiju_connector_read_only', None)
    ok('correo.probar' in v2('sitio')[1]['capacidades'], 'correo: se declara')
    opcion('kiju_connector_apagados', ['correo'])
    enviar()
    ok(v2('correo', {'codigo': c})[1].get('code') == 'kiju_sin_capacidad' and correo()['envios'] is None and 'correo.probar' not in v2('sitio')[1]['capacidades'], 'correo: apagado, nada')
    ok(php("$r = get_option('kiju_connector_correo')['bien'];") and sum(x[0] for x in php("$r = get_option('kiju_connector_correo')['dias'];").values()) == 1, 'correo: apagado no cuenta')
    opcion('kiju_connector_apagados', None)
    ok(http(f'{ORIGEN}/?rest_route=/kijutech/v2/correo', b'{}', {'Content-Type': 'application/json'})[0] in (401, 403), 'correo: sin firma no')
    # A quién avisa.
    suyo = lambda: [(x['destino'], x['destino_oculto']) for x in v2('salud', {})[1]['formularios'] if x['id'] == str(f)][0]
    for para, debe in (('info@a.example.test', 'fijo'), ('[your-email]', 'dinamico'), ('', 'vacio')):
        php(f"$m = get_post_meta({f}, '_mail', true); $m['recipient'] = '{para}'; update_post_meta({f}, '_mail', $m);")
        ok(suyo()[0] == debe, f'correo: destino {debe}', suyo())
    php(f"update_post_meta({f}, '_additional_settings', 'skip_mail: on');")
    ok(suyo()[0] == 'no_avisa', 'correo: no avisa a propósito', suyo())
    # Elementor y Divi, sin tocar: escriben al administrador.
    wid = lambda s: json.dumps([{'id': 'f1', 'elType': 'widget', 'widgetType': 'form', 'settings': s, 'elements': []}], separators=(',', ':'))
    for s, debe in (({}, 'fijo'), ({'email_to': ''}, 'vacio'), ({'submit_actions': ['webhook']}, 'no_avisa'), ({'submit_actions': ['email'], 'email_to': '[field id="email"]'}, 'dinamico')):
        php(f"update_post_meta({D['ids']['pagina']}, '_elementor_data', wp_slash({json.dumps(wid(s))}));")
        x = [y['destino'] for y in v2('salud', {})[1]['formularios'] if y['plugin'] == 'Elementor']
        ok(x == [debe], f'correo: Elementor {debe}', x)


def g_registro():
    """Al final: ni avisos de PHP del conector ni permisos que se queden puestos."""
    r = sh('sh', '-c', 'grep -a -i "kijutech-connector" /var/www/html/wp-content/debug.log | grep -a -v "Fallo de otro plugin (prueba)" | sort | uniq -c | sort -rn | head -8 || true').decode()
    ok(not r.strip(), 'sin avisos de PHP del conector', r)
    caps = php("$u = get_user_by('id', intval(get_option('kiju_connector_user'))); $r = array_keys(array_filter($u->allcaps));")
    ok(caps == ['kiju_connector'], 'el usuario del conector no se queda con ningún permiso', caps)
    ok(php("global $wpdb; $r = (int) $wpdb->get_var(\"SELECT COUNT(*) FROM {$wpdb->options} WHERE option_name LIKE 'kiju\\\\_l\\\\_%' OR option_name='auto_updater.lock' OR option_name LIKE '%scrape_key%'\");") == 0, 'sin candados ni claves olvidadas')


GRUPOS = {k[2:]: f for k, f in list(globals().items()) if k.startswith('g_')}
sh('sh', '-c', 'rm -f /var/www/html/.maintenance; : > /var/www/html/wp-content/debug.log')
for g in sys.argv[1:] or GRUPOS:
    print(g)
    if g != 'registro':
        preparar()
    try:
        GRUPOS[g]()
    except Exception as x:
        ok(False, f'{g}: excepción', repr(x))
        import traceback
        traceback.print_exc()
preparar()
print(f'\n{bien} bien, {len(mal)} mal')
for m in mal:
    print('  -', m)
sys.exit(1 if mal else 0)
