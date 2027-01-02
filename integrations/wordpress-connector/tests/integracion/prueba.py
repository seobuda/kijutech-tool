"""Pruebas de integración del conector 2 contra el WordPress local. Uso: python -I -X utf8 prueba.py [grupo…]
Antes: bash montar.sh. Rehace el contenido de prueba al empezar y deja la web limpia y conectada al terminar."""
import base64, html as H, json, os, re, sys, time, urllib.parse, urllib.request, uuid
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comun import *

D = {}
bien, mal = 0, []
ENLACE = '/reformas-de-cocinas/'


def ok(cond, nombre, detalle=''):
    global bien
    if cond:
        bien += 1
    else:
        mal.append(nombre)
        print('  MAL', nombre, str(detalle)[:700])


def aux(que, id=0, datos=None):
    e, _, t = http(f'{ORIGEN}/?kiju_prueba={que}&id={id}', json.dumps(datos or {}).encode(), {'X-Kiju-Pruebas': '1', 'Content-Type': 'application/json'})
    return json.loads(t)


def crudo(id):
    return aux('crudo', id)


def obj(id, tipo='entrada'):
    return {'tipo': tipo, 'id': id}


def leer(id, tipo='entrada'):
    e, r = v2('leer', {'objeto': obj(id, tipo)})
    assert e == 200, (e, r)
    return r


def operar(id, ops, simular=False, clave=None, tipo='entrada'):
    c = {'simular': simular, 'ops': ops, 'clave': clave or f'prueba:{uuid.uuid4()}'}
    if id:
        c['objeto'] = obj(id, tipo)
    return v2('operar', c)


def deshacer(cambio, clave=None):
    return v2('deshacer', {'cambio': cambio, 'clave': clave or f'deshacer:{uuid.uuid4()}'})


def estado(*ids):
    return [x['estado'] for x in v2('comprobar', {'cambios': list(ids)})[1]['resultados']]


def publico(url):
    e, _, t = http(url)
    return e, re.sub(r'(elementor/css/[\w-]+\.css\?ver=)\d+', r'\1', t)  # Elementor rehace esa hoja al guardar.


def seg(r, texto, n=0):
    return [s for s in r['segmentos'] if texto in s['texto']][n]


VOLATIL = {'_elementor_css', '_edit_lock', '_edit_last', '_elementor_data_last_editor', '_elementor_element_cache', '_elementor_version', '_elementor_page_assets', '_encloseme', '_pingme', '_elementor_controls_usage'}


def contenido(c):
    """Lo que tiene que quedar igual: contenido, columnas (menos la fecha de modificación) y metas (menos cachés)."""
    f = {k: v for k, v in c['fila'].items() if k not in ('post_modified', 'post_modified_gmt')}
    m = {k: v for k, v in c['metas'].items() if k not in VOLATIL and not k.startswith('_elementor_migrations_state')}
    if '_elementor_data' in m:
        f.pop('post_content')  # Elementor regenera ahí una copia en texto plano.
    return json.dumps([f, m], sort_keys=True)


def cuerpo(c, editor):
    return c['metas']['_elementor_data'] if editor == 'elementor' else c['fila']['post_content']


def cambio_unico(a, b):
    """Trozo distinto entre dos textos: (viejo, nuevo)."""
    i = 0
    while i < min(len(a), len(b)) and a[i] == b[i]:
        i += 1
    j = 0
    while j < min(len(a), len(b)) - i and a[-1 - j] == b[-1 - j]:
        j += 1
    return a[i:len(a) - j], b[i:len(b) - j]


# --- Grupos -------------------------------------------------------------------------------------------------------------------

def g_firma():
    ok(v2('sitio')[0] == 200, 'sitio')
    ok(v2('sitio', secreto='0' * 64)[0] in (401, 403), 'secreto malo')
    ok(v2('sitio', clave='kiju_' + '0' * 16)[0] in (401, 403), 'clave mala')
    ok(v2('sitio', ts=int(time.time()) - 400)[0] in (401, 403), 'firma caducada')
    n = 'n' * 32 + uuid.uuid4().hex[:8]
    ok(v2('sitio', nonce=n)[0] == 200 and v2('sitio', nonce=n)[0] in (401, 403, 409), 'nonce repetido')
    b = {'objeto': obj(D['ids']['clasico'])}
    ok(v2('leer', b, manipular=json.dumps({'objeto': obj(D['ids']['borrador'])}).encode())[0] in (401, 403), 'cuerpo manipulado')
    e, _, t = http(f'{ORIGEN}/?rest_route=/kijutech/v2/leer', json.dumps(b).encode(), {'Content-Type': 'application/json'})
    ok(e in (401, 403), 'sin firma', e)
    e, _, _ = http(f'{ORIGEN}/wp-json/kijutech/v2/sitio')
    ok(e in (401, 403), 'sin firma por wp-json', e)


def g_resolver():
    u = D['urls']
    e, r = v2('resolver', {'urls': [u['clasico'], u['gutenberg'] + '?utm=1#x', u['termino'], ORIGEN + '/no-existe/', 'https://otra.com/x', u['elementor_roto'], ORIGEN + '/', u['divi5']]})
    ok(e == 200, 'resolver', r)
    x = r['resultados']
    ok(x[0]['objeto'] and x[0]['objeto']['id'] == D['ids']['clasico'] and x[0]['editor'] == 'clasico' and x[0]['editable'], 'resolver clasico', x[0])
    ok(x[1]['objeto'] and x[1]['objeto']['id'] == D['ids']['gutenberg'], 'resolver con parametros', x[1])
    ok(x[2]['objeto'] and x[2]['objeto']['tipo'] == 'termino' and x[2]['objeto']['id'] == D['ids']['termino'], 'resolver termino', x[2])
    ok(x[3]['objeto'] is None and x[4]['objeto'] is None, 'resolver inexistente y ajena', x[3:5])
    print('   ', x[5], x[6], x[7], sep='\n    ')
    e, r = v2('contenidos', {'pagina': 1, 'por_pagina': 3})
    ok(e == 200 and len(r['contenidos']) == 3 and r['total'] >= 8, 'contenidos', r)
    ok(v2('leer', {'objeto': obj(999999)})[0] == 404, 'leer inexistente')


def g_texto():
    for ed in ('clasico', 'gutenberg', 'divi4', 'divi4_bloques', 'elementor'):
        id, url = D['ids'][ed], D['urls'][ed]
        p0 = publico(url)[1]  # La primera visita a Elementor genera sus estilos: antes de la foto.
        t0 = crudo(id)
        el = ed == 'elementor'
        nc = lambda n: f'{ed}: {n}'
        igual = lambda: contenido(crudo(id)) == contenido(t0)
        difer = lambda: cambio_unico(contenido(t0), contenido(crudo(id)))

        # Enlace: solo cambia el trozo pedido; se ve en la web; simular no escribe; repetir no escribe.
        r = leer(id)
        s = [x for x in r['segmentos'] if x['enlazable'] and 'reformas de cocinas' in x['texto'] and '<a ' in x['html']][0]
        op = {'op': 'texto.enlace', 'ref': s['ref'], 'hash': s['hash'], 'ancla': 'reformas de cocinas', 'n': 1, 'url': ENLACE}
        e, x = operar(id, [op], simular=True)
        ok(e == 200 and x['simulado'] and x['cambios'][0]['id'] is None and crudo(id) == t0, nc('simular no escribe'), x)
        k = f'clave:{uuid.uuid4()}'
        e, x = operar(id, [op], clave=k)
        ok(e == 200 and x['ok'], nc('enlace'), x)
        if e != 200:
            continue
        t1 = crudo(id)
        v, n = cambio_unico(cuerpo(t0, ed), cuerpo(t1, ed))
        ok('reformas-de-cocinas' in n and len(n) - len(v) < 90 and len(v) < 25, nc('solo cambia el enlace'), (v, n))
        for c in ('post_date', 'post_date_gmt', 'post_status', 'post_author', 'post_name', 'post_title', 'post_excerpt', 'post_parent', 'menu_order', 'comment_status'):
            ok(t0['fila'][c] == t1['fila'][c], nc(f'no cambia {c}'), (t0['fila'][c], t1['fila'][c]))
        e, p = publico(url)
        ok(e == 200 and re.search(r'<a [^>]*href="[^"]*/reformas-de-cocinas/"[^>]*>reformas de cocinas</a>', p), nc('enlace en la web'), e)
        for trozo in ('maps/embed?pb=!1m18!2sKiju', 'allowfullscreen', '<form action="/enviar"', '.caja > p', 'console.log("reformas de cocinas")'):
            ok(trozo in p, nc(f'sigue en la web: {trozo}'))
        sin = re.sub(r'<a href="[^"]*/reformas-de-cocinas/">reformas de cocinas</a>', 'reformas de cocinas', p)
        ok(sin == p0, nc('la página pública entera es igual salvo el enlace'), cambio_unico(p0, sin))
        e, y = operar(id, [op], clave=k)
        ok(e == 200 and y['repetido'] and y['cambios'] == x['cambios'] and contenido(crudo(id)) == contenido(t1), nc('repetir la clave no escribe'), y)
        e, y = operar(id, [op])
        ok(e == 409 and y['code'] == 'kiju_cambiada' and contenido(crudo(id)) == contenido(t1), nc('conflicto por hash'), y)
        cid = x['cambios'][0]['id']
        ok(estado(cid) == ['vigente'], nc('comprobar vigente'))
        e, y = deshacer(cid)
        ok(e == 200 and y['estado'] == 'deshecho', nc('deshacer'), y)
        ok(igual(), nc('deshacer deja el original byte a byte'), difer())
        ok(estado(cid) == ['deshecho'], nc('comprobar deshecho'))
        ok(deshacer(cid)[1]['estado'] == 'ya_deshecho', nc('deshacer dos veces'))

        # Ancla repetida (n), partida, inexistente y direcciones malas.
        b = {**op}
        for n, cod in ((0, 'kiju_valor'), (9, 'kiju_no_encontrado')):
            e, y = operar(id, [{**b, 'n': n}], simular=True)
            ok(y.get('code') == cod, nc(f'n={n}'), y)
        ok(operar(id, [{**b, 'ancla': 'No está aquí'}], simular=True)[1].get('code') == 'kiju_no_encontrado', nc('ancla inexistente'))
        sp = [x for x in r['segmentos'] if '<strong>de cocinas' in x['html']][0]
        libres = len(re.findall('reformas de cocinas', re.sub(r'<a .*?</a>', '', sp['html'])))
        e, y = operar(id, [{**b, 'ref': sp['ref'], 'hash': sp['hash'], 'n': libres + 1}], simular=True)
        ok(y.get('code') == 'kiju_no_encontrado', nc('ancla partida por strong o dentro de enlace'), y)
        for mala in ('javascript:alert(1)', 'data:text/html,x', 'http://otra.com/', '//otra.com/x', 'https://a.com/"onclick="x'):
            e, y = operar(id, [{**b, 'url': mala}], simular=True)
            ok(e == 422 or (e == 200 and '"onclick' not in y['cambios'][0]['despues']), nc(f'url mala {mala}'), y)

        # Sustituir con saneado, insertar, borrar y nivel: todo en una petición, contra el documento original.
        a = seg(r, 'Último párrafo con pintura')
        h2 = seg(r, 'Nuestros servicios')
        rep = seg(r, 'Párrafo repetido con pintura', 1)
        prim = [q for q in r['segmentos'] if q['tipo'] == 'p' and 'omos ' in q['texto']][0]
        ok(operar(id, [{'op': 'texto.sustituir', 'ref': a['ref'], 'hash': a['hash'], 'html': 'x<script>alert(1)</script>'}])[0] == 422, nc('script rechazado'))
        ops = [
            {'op': 'texto.nivel', 'ref': h2['ref'], 'hash': h2['hash'], 'nivel': 3},
            {'op': 'texto.sustituir', 'ref': a['ref'], 'hash': a['hash'], 'html': 'Último <b onclick="x()">cambiado</b> &amp; C:\\Ruta\\n con «ñ» 🚀 <a href="/contacto/" onclick="y">contacto</a>'},
            {'op': 'texto.insertar', 'ref': prim['ref'], 'hash': prim['hash'], 'posicion': 'despues', 'bloques': [{'tipo': 'h3', 'html': 'Bloque nuevo & <em>más</em>'}, {'tipo': 'p', 'html': 'Párrafo nuevo con \\barra y <strong>negrita</strong>.'}, {'tipo': 'ul', 'items': ['Uno nuevo', 'Dos <strong>nuevo</strong>']}, {'tipo': 'ol', 'items': ['Primero nuevo']}]},
            {'op': 'texto.borrar', 'ref': rep['ref'], 'hash': rep['hash']},
        ]
        e, x = operar(id, ops)
        ok(e == 200, nc('cuatro operaciones juntas'), x)
        if e == 200:
            r2 = leer(id)
            t = [s['texto'] for s in r2['segmentos']]
            ok(seg(r2, 'Nuestros servicios')['tipo'] == 'h3', nc('nivel leído'))
            z = seg(r2, 'cambiado')
            ok('onclick' not in z['html'] and '<script' not in z['html'] and 'C:\\Ruta\\n' in z['texto'] and '🚀' in z['texto'], nc('sustituir saneado'), z)
            ok(sum('Párrafo repetido' in q for q in t) == 1, nc('borrado uno de los repetidos'), t)
            b0 = t.index('Bloque nuevo & más') if 'Bloque nuevo & más' in t else 0
            ok(t[b0:b0 + 5] == ['Bloque nuevo & más', 'Párrafo nuevo con \\barra y negrita.', 'Uno nuevo', 'Dos nuevo', 'Primero nuevo'], nc('insertado y leído en orden'), t[:9])
            e, p = publico(url)
            ok('<li>Uno nuevo</li>' in p.replace('\n', '') and re.search(r'Bloque nuevo &amp; <em>más</em></h3>', p) and 'Párrafo nuevo con \\barra y <strong>negrita</strong>' in p, nc('insertado en la web'))
            ok(re.search(r'<h3[^>]*>Nuestros servicios</h3>', p), nc('nivel en la web'))
            ok('<script>alert(1)' not in p and 'onclick="x' not in p, nc('sin script en la web'))
            ids = [c['id'] for c in x['cambios']]
            ok(estado(*ids) == ['vigente'] * 4, nc('comprobar cuatro'), estado(*ids))
            for i in (ids[1], ids[0], ids[3], ids[2]):  # Orden cualquiera, no solo el inverso.
                e, y = deshacer(i)
                ok(y.get('estado') == 'deshecho', nc('deshacer cada una en orden suelto'), y)
            ok(igual(), nc('todo deshecho byte a byte'), difer())

        # Edición ajena posterior: en otro párrafo no estorba; en el mismo, divergido y no se toca.
        a = seg(leer(id), 'Último párrafo con pintura')
        op = {'op': 'texto.enlace', 'ref': a['ref'], 'hash': a['hash'], 'ancla': 'pintura', 'n': 1, 'url': ENLACE}
        e, x = operar(id, [op])
        ok(e == 200, nc('enlace en el último'), x)
        cid = x['cambios'][0]['id']
        ok(aux('editar', id, {'elementor': el, 'de': 'Fontanería general', 'a': 'Fontanería y gas, cambiado por una persona'}), nc('edición ajena'))
        ok(estado(cid) == ['vigente'], nc('vigente tras edición ajena en otro sitio'))
        ok(deshacer(cid)[1]['estado'] == 'deshecho', nc('deshacer tras edición ajena en otro sitio'))
        ok('cambiado por una persona' in json.dumps(leer(id), ensure_ascii=False), nc('la edición ajena se conserva'))
        aux('editar', id, {'elementor': el, 'de': 'Fontanería y gas, cambiado por una persona', 'a': 'Fontanería general'})
        ok(igual(), nc('lo demás, igual'), difer())
        cid = operar(id, [op])[1]['cambios'][0]['id']
        aux('editar', id, {'elementor': el, 'de': 'Último párrafo con', 'a': 'Último párrafo retocado con'})
        t = crudo(id)
        e, y = deshacer(cid)
        ok(e == 200 and y['estado'] == 'divergido' and not y['ok'] and crudo(id) == t, nc('mismo párrafo editado: divergido y sin tocar'), y)
        ok(estado(cid) == ['divergido'], nc('comprobar divergido'), estado(cid))
        aux('editar', id, {'elementor': el, 'de': 'Último párrafo retocado con', 'a': 'Último párrafo con'})
        ok(deshacer(cid)[1]['estado'] == 'deshecho' and igual(), nc('al volver el texto, se deshace'), difer())

        # Dos cambios nuestros en el mismo párrafo: el de debajo dice cuál deshacer antes.
        c1 = operar(id, [op])[1]['cambios'][0]['id']
        a2 = seg(leer(id), 'Último párrafo con pintura')
        c2 = operar(id, [{'op': 'texto.sustituir', 'ref': a2['ref'], 'hash': a2['hash'], 'html': 'Otro texto entero.'}])[1]['cambios'][0]['id']
        y = deshacer(c1)[1]
        ok(y['estado'] == 'divergido' and y.get('deshacer_antes') == [c2], nc('tapado por otro cambio nuestro'), y)
        ok(deshacer(c2)[1]['estado'] == 'deshecho' and deshacer(c1)[1]['estado'] == 'deshecho' and igual(), nc('en orden inverso vuelve al original'), difer())

        # Todo o nada: una mala tumba la petición entera y no gasta la clave.
        k = f'clave:{uuid.uuid4()}'
        e, y = operar(id, [op, {**op, 'ancla': 'nada de esto'}], clave=k)
        ok(e == 422 and y['errores'][0]['indice'] == 1 and igual(), nc('todo o nada'), y)
        e, y = operar(id, [op], clave=k)
        ok(e == 200 and not y['repetido'], nc('la clave fallida se puede repetir'), y)

        # La petición se cortó después de escribir: repetirla devuelve los mismos cambios sin volver a escribir.
        t1 = crudo(id)
        aux('cortar', 0, {'clave': k})
        e, z = operar(id, [op], clave=k)
        ok(e == 200 and z['repetido'] and z['cambios'] == y['cambios'] and contenido(crudo(id)) == contenido(t1), nc('petición cortada tras escribir'), (e, z, y['cambios']))
        ok(deshacer(y['cambios'][0]['id'])[1]['estado'] == 'deshecho' and igual(), nc('y se deshace'), difer())

        # Enlaces e imágenes.
        r = leer(id)
        en = [x for x in r['enlaces'] if x['texto'] == 'reformas de cocinas'][0]
        e, x = operar(id, [{'op': 'enlace.editar', 'ref': en['ref'], 'hash': en['hash'], 'url': 'https://ejemplo.com/nuevo?a=1&b=2'}])
        ok(e == 200, nc('editar enlace'), x)
        z = [q for q in leer(id)['enlaces'] if q['ref'] == en['ref']][0]
        ok(z['url'] == 'https://ejemplo.com/nuevo?a=1&b=2' and z['rel'] == en['rel'], nc('enlace editado conserva rel'), z)
        ok(deshacer(x['cambios'][0]['id'])[1]['estado'] == 'deshecho', nc('deshacer enlace editado'))
        e, x = operar(id, [{'op': 'enlace.editar', 'ref': en['ref'], 'hash': en['hash'], 'quitar': True}])
        ok(e == 200 and not [q for q in leer(id)['enlaces'] if q['texto'] == 'reformas de cocinas'], nc('quitar enlace'), x)
        ok(deshacer(x['cambios'][0]['id'])[1]['estado'] == 'deshecho' and igual(), nc('deshacer enlace quitado'), difer())
        bt = [x for x in r['enlaces'] if x['texto'] == 'Pedir presupuesto']
        if bt:
            e, x = operar(id, [{'op': 'enlace.editar', 'ref': bt[0]['ref'], 'hash': bt[0]['hash'], 'url': '/contacto/'}])
            ok(e == 200 and '/contacto/"' in publico(url)[1], nc('editar enlace de botón'), x)
            ok(deshacer(x['cambios'][0]['id'])[1]['estado'] == 'deshecho' and igual(), nc('deshacer botón'), difer())
        im = r['imagenes'][0]
        e, x = operar(id, [{'op': 'imagen.alt', 'ref': im['ref'], 'hash': im['hash'], 'alt': 'Cocina "blanca" & ñ', 'biblioteca': True}])
        ok(e == 200, nc('alt'), x)
        ok(crudo(im['medio_id'])['metas'].get('_wp_attachment_image_alt') == 'Cocina "blanca" & ñ', nc('alt en biblioteca'))
        ok('alt="Cocina "blanca" & ñ"' in H.unescape(publico(url)[1]), nc('alt en la web'))
        ok(deshacer(x['cambios'][0]['id'])[1]['estado'] == 'deshecho' and igual() and not crudo(im['medio_id'])['metas'].get('_wp_attachment_image_alt'), nc('deshacer alt'), difer())


def g_bordes():
    i = D['ids']
    # Elementor con widget perdido: no se toca.
    t0 = crudo(i['elementor_roto'])
    r = leer(i['elementor_roto'])
    s = r['segmentos'][0]
    e, y = operar(i['elementor_roto'], [{'op': 'texto.sustituir', 'ref': s['ref'], 'hash': s['hash'], 'html': 'x'}])
    ok(e == 409 and y['code'] == 'kiju_no_editable' and contenido(crudo(i['elementor_roto'])) == contenido(t0), 'elementor con widget perdido no se toca', y)
    # Divi 5: sin textos.
    r = leer(i['divi5'])
    ok(r['editor'] == 'divi5' and not r['editable'], 'divi5 no editable', (r['editor'], r['editable'], r['motivo']))
    e, y = operar(i['divi5'], [{'op': 'texto.sustituir', 'ref': 'c:0', 'hash': '0' * 16, 'html': 'x'}])
    ok(e == 501, 'divi5 no edita textos', y)
    e, y = operar(i['divi5'], [{'op': 'meta', 'hash': r['meta']['hash'], 'titulo': 'Título Divi 5'}])
    ok(e == 200 and '<title>Título Divi 5</title>' in publico(D['urls']['divi5'])[1], 'divi5 sí cambia meta', y)
    deshacer(y['cambios'][0]['id'])
    # Acordeón y repetidores en Elementor.
    id = i['elementor']
    t0 = crudo(id)
    r = leer(id)
    s = seg(r, 'dos años')
    q = seg(r, 'Cuánto cuesta')
    e, x = operar(id, [{'op': 'texto.enlace', 'ref': s['ref'], 'hash': s['hash'], 'ancla': 'reformas de cocinas', 'n': 1, 'url': ENLACE}, {'op': 'texto.sustituir', 'ref': q['ref'], 'hash': q['hash'], 'html': '¿Qué precio tiene?'}])
    ok(e == 200 and '¿Qué precio tiene?' in publico(D['urls']['elementor'])[1], 'acordeón de Elementor', x)
    for c in reversed(x['cambios']):
        ok(deshacer(c['id'])[1]['estado'] == 'deshecho', 'deshacer acordeón')
    ok(contenido(crudo(id)) == contenido(t0), 'acordeón vuelve igual')
    # 200 párrafos: 50 operaciones de golpe.
    id = i['larga']
    t0 = crudo(id)
    r = leer(id)
    ok(len(r['segmentos']) == 200, '200 segmentos', len(r['segmentos']))
    t = time.time()
    e, x = operar(id, [{'op': 'texto.enlace', 'ref': s['ref'], 'hash': s['hash'], 'ancla': 'pintura', 'n': 1, 'url': ENLACE} for s in r['segmentos'][::4]])
    ok(e == 200 and len(x['cambios']) == 50, '50 enlaces a la vez', x)
    print(f'    50 enlaces en {time.time() - t:.1f} s')
    ok(re.sub(r'<a href="[^"]*/reformas-de-cocinas/">pintura</a>', 'pintura', crudo(id)['fila']['post_content']) == t0['fila']['post_content'], 'el resto de la página larga, igual')
    t = time.time()
    r2 = [deshacer(c['id'])[1]['estado'] for c in x['cambios']]
    ok(set(r2) == {'deshecho'} and contenido(crudo(id)) == contenido(t0), '50 deshechos en orden directo', r2)
    print(f'    50 deshechos en {time.time() - t:.1f} s')
    ok(operar(id, [{'op': 'texto.borrar', 'ref': 'c:0', 'hash': 'x'}] * 51)[0] == 422, 'más de 50 operaciones')
    # Borrador, contenido abierto por una persona, medio suelto.
    s = leer(i['borrador'])['segmentos'][0]
    t0 = crudo(i['borrador'])
    e, x = operar(i['borrador'], [{'op': 'texto.sustituir', 'ref': s['ref'], 'hash': s['hash'], 'html': 'Cambiado'}])
    t1 = crudo(i['borrador'])
    ok(e == 200 and t1['fila']['post_status'] == 'draft' and t1['fila']['post_date_gmt'] == t0['fila']['post_date_gmt'] and t1['fila']['post_title'] == t0['fila']['post_title'], 'borrador conserva fecha vacía y título con etiquetas', (t0['fila'], t1['fila']))
    aux('meta', i['borrador'], {'_edit_lock': f'{int(time.time())}:1'})
    e, y = deshacer(x['cambios'][0]['id'])
    ok(e == 409 and y['code'] == 'kiju_ocupada', 'abierta en el editor: ocupada', y)
    aux('meta', i['borrador'], {'_edit_lock': None})
    ok(deshacer(x['cambios'][0]['id'])[1]['estado'] == 'deshecho', 'libre: se deshace')
    m = leer(i['bano'], 'medio')
    e, x = operar(i['bano'], [{'op': 'imagen.alt', 'ref': m['imagenes'][0]['ref'], 'hash': m['imagenes'][0]['hash'], 'alt': 'Baño'}], tipo='medio')
    ok(e == 200 and crudo(i['bano'])['metas'].get('_wp_attachment_image_alt') == 'Baño', 'alt de un medio', x)
    ok(deshacer(x['cambios'][0]['id'])[1]['estado'] == 'deshecho', 'deshacer alt de medio')


def g_estado():
    i = D['ids']
    id, url = i['clasico'], D['urls']['clasico']
    t0 = crudo(id)
    r = leer(id)
    e, x = operar(id, [{'op': 'contenido.campos', 'hash': r['campos_hash'], 'titulo': 'Título "nuevo" & \\ñ', 'extracto': 'Otro extracto'}])
    f = crudo(id)['fila']
    ok(e == 200 and f['post_title'] in ('Título "nuevo" & \\ñ', 'Título "nuevo" &amp; \\ñ') and f['post_excerpt'] == 'Otro extracto' and f['post_name'] == t0['fila']['post_name'], 'campos', (x, f['post_title']))
    ok(operar(id, [{'op': 'contenido.campos', 'hash': r['campos_hash'], 'titulo': 'z'}])[0] == 409, 'campos con hash viejo')
    ok(deshacer(x['cambios'][0]['id'])[1]['estado'] == 'deshecho' and contenido(crudo(id)) == contenido(t0), 'deshacer campos')
    # Título, un texto y Google a la vez: todo o nada, y vuelve todo (habilidad «al_dia»).
    r = leer(id)
    s0 = next(s for s in r['segmentos'] if s['editable'])
    e, x = operar(id, [{'op': 'meta', 'hash': r['meta']['hash'], 'titulo': 'Título de Google sin el año'}, {'op': 'texto.sustituir', 'ref': s0['ref'], 'hash': s0['hash'], 'html': 'Texto sin el año'}, {'op': 'contenido.campos', 'hash': r['campos_hash'], 'titulo': 'Sin el año'}])
    f = crudo(id)['fila']
    ok(e == 200 and f['post_title'] == 'Sin el año' and 'Texto sin el año' in f['post_content'], 'título, texto y Google juntos', x)
    for c in reversed(x['cambios']):
        ok(deshacer(c['id'])[1]['estado'] == 'deshecho', 'deshacer juntos: ' + c['op'])
    ok(contenido(crudo(id)) == contenido(t0), 'deshacer juntos: queda igual')
    e, y = operar(id, [{'op': 'contenido.campos', 'hash': r['campos_hash'], 'slug': 'Mal Escrito'}])
    ok(e == 422, 'slug mal escrito', y)
    ok(operar(id, [{'op': 'contenido.estado', 'hash_estado': 'draft', 'estado': 'draft'}])[0] == 409, 'estado con hash viejo')
    e, x = operar(id, [{'op': 'contenido.estado', 'hash_estado': 'publish', 'estado': 'draft'}])
    f = crudo(id)['fila']
    ok(e == 200 and f['post_status'] == 'draft' and f['post_date'] == t0['fila']['post_date'] and publico(url)[0] == 404, 'retirar', (x, f['post_status']))
    ok(deshacer(x['cambios'][0]['id'])[1]['estado'] == 'deshecho' and publico(url)[0] == 200 and contenido(crudo(id)) == contenido(t0), 'volver a publicar', cambio_unico(contenido(t0), contenido(crudo(id))))
    # Crear: bloques y duplicado de cada editor.
    k = f'crear:{uuid.uuid4()}'
    nuevo = [{'op': 'contenido.crear', 'subtipo': 'post', 'titulo': 'Artículo nuevo & bueno', 'slug': 'articulo-nuevo', 'extracto': 'Resumen', 'categorias': [i['termino']], 'bloques': [{'tipo': 'h2', 'html': 'Hola'}, {'tipo': 'p', 'html': 'Texto <a href="/contacto/">con enlace</a>.'}]}]
    e, x = operar(0, nuevo, clave=k)
    ok(e == 200 and x['objeto']['id'], 'crear', x)
    n = crudo(x['objeto']['id'])
    ok(n['fila']['post_status'] == 'draft' and n['fila']['post_name'] == 'articulo-nuevo' and '<!-- wp:heading' in n['fila']['post_content'] and n['fila']['post_author'] == '1' and '_kiju_clave' not in n['metas'], 'creado en borrador', n)
    e, y = operar(0, nuevo, clave=k)
    ok(y['repetido'] and y['objeto'] == x['objeto'], 'crear repetido no duplica', y)
    # Cortada justo después de insertar: lo medio creado va a la papelera y queda uno solo.
    aux('cortar', 0, {'clave': k})
    aux('meta', x['objeto']['id'], {'_kiju_clave': k})
    e, y = operar(0, nuevo, clave=k)
    ok(e == 200 and crudo(x['objeto']['id'])['fila']['post_status'] == 'trash' and crudo(y['objeto']['id'])['fila']['post_name'] == 'articulo-nuevo', 'crear cortado no duplica', y)
    x = y
    ok(estado(x['cambios'][0]['id']) == ['vigente'], 'crear vigente')
    ok(deshacer(x['cambios'][0]['id'])[1]['estado'] == 'deshecho' and crudo(x['objeto']['id'])['fila']['post_status'] == 'trash', 'deshacer crear va a la papelera')
    for ed in ('clasico', 'gutenberg', 'divi4', 'elementor'):
        e, x = operar(0, [{'op': 'contenido.crear', 'subtipo': 'post' if ed == 'clasico' else 'page', 'titulo': f'Copia {ed}', 'desde_objeto': obj(i[ed])}])
        ok(e == 200, f'duplicar {ed}', x)
        if e == 200:
            a, b = crudo(i[ed]), crudo(x['objeto']['id'])
            ok(cuerpo(a, ed) == cuerpo(b, ed) and b['fila']['post_status'] == 'draft', f'duplicado {ed} igual', cambio_unico(cuerpo(a, ed), cuerpo(b, ed)))
            ok(leer(x['objeto']['id'])['editor'] == ed, f'duplicado {ed} mismo editor')
            deshacer(x['cambios'][0]['id'])
    ok(operar(0, [{'op': 'contenido.crear', 'subtipo': 'nav_menu_item', 'titulo': 'x', 'bloques': []}])[0] == 422, 'crear tipo no público')


def g_gancho():
    """Otro plugin falla justo después de guardar: la página queda como estaba, no se apunta nada y se puede volver a intentar."""
    i = D['ids']

    def con_fallo(gancho, id, ops, nombre, tipo='entrada'):
        t0, k = crudo(id), f'gancho:{uuid.uuid4()}'
        aux('opcion', 0, {'kiju_prueba_falla': gancho})
        e, x = operar(id, ops, clave=k, tipo=tipo)
        aux('opcion', 0, {'kiju_prueba_falla': None})
        t1 = crudo(id)
        ok(e >= 400 and x['code'] == 'kiju_guardado_distinto', f'{nombre}: avisa del fallo', x)
        ok(contenido(t1) == contenido(t0) and t1['fila'] == t0['fila'], f'{nombre}: queda como estaba', cambio_unico(json.dumps(t0), json.dumps(t1)))
        e, x = operar(id, ops, clave=k, tipo=tipo)
        ok(e == 200 and not x['repetido'], f'{nombre}: se puede repetir', x)
        ok(deshacer(x['cambios'][0]['id'])[1]['estado'] == 'deshecho' and contenido(crudo(id)) == contenido(t0), f'{nombre}: y deshacer')

    for ed, ganchos in (('clasico', ['save_post']), ('gutenberg', ['save_post', 'post_updated']), ('divi4', ['save_post']), ('elementor', ['save_post', 'elementor/document/after_save', 'updated_post_meta'])):
        for g in ganchos:
            s = next(x for x in leer(i[ed])['segmentos'] if x['editable'] and x['tipo'] == 'p')
            con_fallo(g, i[ed], [{'op': 'texto.sustituir', 'ref': s['ref'], 'hash': s['hash'], 'html': 'Texto que no debe quedarse.'}], f'{ed} con {g}')
    con_fallo('transition_post_status', i['clasico'], [{'op': 'contenido.estado', 'hash_estado': 'publish', 'estado': 'draft'}], 'retirar')
    medio = i['bano']
    for g, alt in (('added_post_meta', None), ('updated_post_meta', 'El de siempre')):
        aux('meta', medio, {'_wp_attachment_image_alt': alt})
        m = leer(medio, 'medio')['imagenes'][0]
        con_fallo(g, medio, [{'op': 'imagen.alt', 'ref': m['ref'], 'hash': m['hash'], 'alt': 'Alt que no debe quedarse'}], f'alt con {g}', 'medio')
    n = [{'op': 'contenido.crear', 'subtipo': 'post', 'titulo': 'Huérfano no', 'bloques': [{'tipo': 'p', 'html': 'Hola'}]}]
    aux('opcion', 0, {'kiju_prueba_falla': 'save_post'})
    ok(operar(0, n)[0] >= 400, 'crear con fallo: avisa')
    aux('opcion', 0, {'kiju_prueba_falla': None})
    suelto = lambda: [c for c in v2('contenidos', {'subtipo': 'post', 'por_pagina': 100})[1]['contenidos'] if c['titulo'] == 'Huérfano no']
    ok(not suelto(), 'crear con fallo: no deja un borrador suelto')
    # Antes de poner la marca (categorías), al quitarla y al ir a la papelera.
    aux('opcion', 0, {'kiju_prueba_falla': 'set_object_terms'})
    ok(operar(0, n)[0] >= 400, 'crear con fallo en categorías: avisa')
    aux('opcion', 0, {'kiju_prueba_falla': None})
    ok(not suelto(), 'crear con fallo en categorías: no deja un borrador suelto')
    aux('opcion', 0, {'kiju_prueba_falla': 'deleted_post_meta'})
    e, x = operar(0, n)
    aux('opcion', 0, {'kiju_prueba_falla': None})
    ok(e == 200, 'crear con fallo al quitar la marca: queda creado', x)
    if e == 200:
        aux('opcion', 0, {'kiju_prueba_falla': 'trashed_post'})
        e, y = deshacer(x['cambios'][0]['id'])
        aux('opcion', 0, {'kiju_prueba_falla': None})
        ok(e == 200 and y['estado'] == 'deshecho' and not suelto(), 'deshacer una creación aunque falle otro plugin', y)


def g_meta(nombre='conector'):
    i = D['ids']
    for id, tipo, url in ((i['clasico'], 'entrada', D['urls']['clasico']), (i['elementor'], 'entrada', D['urls']['elementor']), (i['termino'], 'termino', D['urls']['termino'])):
        nc = lambda n: f'meta {nombre} {tipo} {id}: {n}'
        r = leer(id, tipo)
        if nombre == 'aioseo' and tipo == 'termino':  # El AIOSEO gratuito no guarda datos en categorías.
            ok(r['meta'] is None and operar(id, [{'op': 'meta', 'hash': 'x', 'titulo': 'y'}], tipo=tipo)[0] == 501, nc('sin capacidad'), r['meta'])
            continue
        ok(r['meta'] and r['meta']['fuente'] == nombre, nc('fuente'), r['meta'])
        if not r['meta']:
            return
        antes = r['meta']
        barra = '' if nombre == 'rankmath' else ' \\o/'  # Rank Math quita las barras invertidas al pintar el título.
        op = {'op': 'meta', 'hash': antes['hash'], 'titulo': 'Título SEO "ñ" & 100%' + barra, 'descripcion': 'Descripción con «comillas» & 50% más', 'canonical': ORIGEN + '/reformas-de-cocinas/', 'noindex': True}
        e, x = operar(id, [op], tipo=tipo)
        ok(e == 200, nc('escribir'), x)
        if e != 200:
            continue
        m = leer(id, tipo)['meta']
        ok(m['titulo'] == op['titulo'] and m['descripcion'] == op['descripcion'] and m['noindex'] is True and m['canonical'] == op['canonical'], nc('leer lo escrito'), m)
        p = publico(url)[1]
        t = H.unescape(re.search(r'<title>(.*?)</title>', p, re.S).group(1))
        ok(t == op['titulo'], nc('title en la web'), t)
        d = re.findall(r'<meta[^>]+name=[\'"]description[\'"][^>]*>', p)
        ok(len(d) == 1 and 'Descripción con «comillas»' in H.unescape(d[0]), nc('description única en la web'), d)
        rb = re.findall(r'<meta[^>]+name=[\'"]robots[\'"][^>]*>', p)
        ok(rb and all('noindex' in q for q in rb), nc('noindex en la web'), rb)
        ok(operar(id, [op], tipo=tipo)[0] == 409, nc('hash viejo'))
        # El canonical se mira con la página indexable: con noindex varios plugins lo quitan.
        m2 = leer(id, tipo)['meta']
        e, y = operar(id, [{'op': 'meta', 'hash': m2['hash'], 'noindex': False}], tipo=tipo)
        c = re.findall(r'<link[^>]+rel=[\'"]canonical[\'"][^>]*>', publico(url)[1])
        ok(e == 200 and len(c) == 1 and 'reformas-de-cocinas' in c[0], nc('canonical único en la web'), (y.get('message'), c))
        if e == 200:
            ok(deshacer(y['cambios'][0]['id'])[1]['estado'] == 'deshecho', nc('deshacer noindex'))
        ok(deshacer(x['cambios'][0]['id'])[1]['estado'] == 'deshecho', nc('deshacer'))
        z = leer(id, tipo)['meta']
        ok(z == antes, nc('vuelve igual'), (antes, z))
    id, url = i['gutenberg'], D['urls']['gutenberg']
    e, x = operar(id, [{'op': 'datos_estructurados', 'jsonld': {'@context': 'https://schema.org', '@type': 'Service', 'name': 'Reformas </script><b>"ñ"'}}])
    p = publico(url)[1]
    bl = [json.loads(q) for q in re.findall(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', p, re.S)]
    ok(e == 200 and any(isinstance(q, dict) and q.get('name') == 'Reformas </script><b>"ñ"' for q in bl), f'jsonld {nombre} en la web', (x, bl))
    ok(deshacer(x['cambios'][0]['id'])[1]['estado'] == 'deshecho' and 'Reformas \\u003C' not in publico(url)[1], f'jsonld {nombre} deshecho')


def g_redirecciones(almacen='conector'):
    nc = lambda n: f'redirecciones {almacen}: {n}'
    a = v2('sitio')[1]['entorno']['redirecciones']
    ok(a == almacen, nc('almacén'), a)
    r = lambda d, h, c=301: {'op': 'redireccion.crear', 'desde': d, 'hasta': h, 'codigo': c}
    s = uuid.uuid4().hex[:6]
    k = f'redir:{s}:{uuid.uuid4()}'
    ops = [r(f'/vieja-{s}/', '/reformas-de-cocinas/'), r(f'/temporal-{s}', '/reformas-de-cocinas/', 302), r(f'/fuera-{s}/', None, 410)]
    e, x = operar(0, ops, clave=k)
    ok(e == 200 and len(x['cambios']) == 3, nc('crear tres'), x)
    if e != 200:
        return
    for ruta, cod in ((f'/vieja-{s}/', 301), (f'/vieja-{s}', 301), (f'/temporal-{s}', 302), (f'/fuera-{s}/', 410)):
        e, c, _ = http(ORIGEN + ruta)
        ok(e == cod and (cod == 410 or c.get('Location', '').rstrip('/').endswith('/reformas-de-cocinas')), nc(f'{ruta} da {cod}'), (e, c.get('Location')))
    ids = [c['id'] for c in x['cambios']]
    ok(estado(*ids) == ['vigente'] * 3, nc('comprobar'))
    aux('cortar', 0, {'clave': k})
    e, y = operar(0, ops, clave=k)
    ok(e == 200 and y['repetido'] and [c['id'] for c in y['cambios']] == ids and estado(*ids) == ['vigente'] * 3, nc('petición cortada'), y)
    for d, h, cod in ((f'/a-{s}/', f'/a-{s}', 'kiju_bucle'), (f'/a-{s}/', f'/vieja-{s}/', 'kiju_bucle'), ('/reformas-de-cocinas/', f'/vieja-{s}/', 'kiju_bucle'), (f'/vieja-{s}/', '/reformas-en-divi/', 'kiju_cambiada'), (f'/a-{s}/', 'javascript:alert(1)', 'kiju_valor'), ('/wp-admin/', '/reformas-en-divi/', 'kiju_valor'), ('/', '/reformas-en-divi/', 'kiju_valor')):
        e, y = operar(0, [r(d, h)])
        ok(y.get('code') == cod, nc(f'rechaza {d} a {h}'), (e, y))
    e, y = operar(0, [r(f'/b-{s}/', f'/c-{s}/'), r(f'/c-{s}/', f'/b-{s}/')])
    ok(e == 422, nc('bucle dentro de la misma petición'), y)
    if almacen == 'redirection':  # Con el plugin de redirecciones apagado, el motivo es ese.
        wp('plugin', 'deactivate', 'redirection')
        e, y = deshacer(ids[0])
        wp('plugin', 'activate', 'redirection')
        ok(e == 501 and y['code'] == 'kiju_sin_capacidad', nc('deshacer sin el plugin: dice por qué'), (e, y))
    # La caché puede tener guardado el 404 de la dirección vieja: se vacía con y sin barra, al crear y al deshacer.
    aux('opcion', 0, {'kiju_prueba_litespeed': 1, 'kiju_prueba_vaciadas': None})
    e, y = operar(0, [r(f'/guardada-{s}', '/reformas-de-cocinas/')])
    vaciadas = lambda: sorted({u.replace(ORIGEN, '') for u in dentro("$r = get_option('kiju_prueba_vaciadas', array());")})
    dos = [f'/guardada-{s}', f'/guardada-{s}/']
    ok(e == 200 and y['purgado'] == ['litespeed'] and vaciadas() == dos, nc('vacía la caché de la dirección vieja'), (y, vaciadas()))
    aux('opcion', 0, {'kiju_prueba_vaciadas': None})
    ok(e == 200 and deshacer(y['cambios'][0]['id'])[1]['estado'] == 'deshecho' and vaciadas() == dos, nc('al deshacer, también'), vaciadas())
    aux('opcion', 0, {'kiju_prueba_litespeed': None, 'kiju_prueba_vaciadas': None})
    # Página publicada: redirigir y luego retirar (orden de Brain).
    e, y = operar(0, [r('/reformas-clasicas-mas/', '/reformas-de-cocinas/')])
    ok(e == 200, nc('desde una página publicada'), y)
    if e == 200:
        ok(http(D['urls']['clasico'])[0] == 301, nc('redirige aunque siga publicada'))
        ok(deshacer(y['cambios'][0]['id'])[1]['estado'] == 'deshecho' and http(D['urls']['clasico'])[0] == 200, nc('deshacer esa'))
    # Otro plugin falla con la redirección ya guardada: no queda ninguna, ni la que estaba a medias.
    if almacen == 'redirection':
        k2, dos = f'redir:{uuid.uuid4()}', [r(f'/g1-{s}/', '/reformas-de-cocinas/'), r(f'/g2-{s}/', '/reformas-de-cocinas/')]
        aux('opcion', 0, {'kiju_prueba_falla': 'redirection_redirect_updated'})
        e, y = operar(0, dos, clave=k2)
        aux('opcion', 0, {'kiju_prueba_falla': None})
        ok(e >= 400 and y['code'] == 'kiju_guardado_distinto', nc('fallo de otro plugin: avisa'), (e, y))
        ok([http(f'{ORIGEN}/g{n}-{s}/')[0] for n in (1, 2)] == [404, 404], nc('fallo de otro plugin: no queda ninguna'))
        e, y = operar(0, dos, clave=k2)
        ok(e == 200, nc('fallo de otro plugin: se puede repetir'), y)
        if e == 200:
            aux('opcion', 0, {'kiju_prueba_falla': 'redirection_redirect_deleted'})
            z = [deshacer(c['id'])[1].get('estado') for c in y['cambios']]
            aux('opcion', 0, {'kiju_prueba_falla': None})
            ok(z == ['deshecho'] * 2 and http(f'{ORIGEN}/g1-{s}/')[0] == 404, nc('deshacer aunque falle otro plugin'), z)
    for c in ids:
        ok(deshacer(c)[1]['estado'] == 'deshecho', nc('deshacer'))
    ok(http(f'{ORIGEN}/vieja-{s}/')[0] == 404 and estado(ids[0]) == ['deshecho'], nc('ya no redirige'))


def dentro(cod):
    """PHP con WordPress cargado, dentro del propio contenedor (más rápido que wp-cli). Devuelve «$r»."""
    import subprocess
    t = "<?php $_SERVER += array('HTTP_HOST'=>'127.0.0.1:8099','REQUEST_URI'=>'/','SERVER_PROTOCOL'=>'HTTP/1.1','REQUEST_METHOD'=>'GET'); $r=null; require '/var/www/html/wp-load.php'; " + cod + ' echo "\\nKIJU_R".wp_json_encode($r);'
    s = subprocess.run(['docker', 'exec', '-i', '-u', '33:33', 'kiju_wp_test', 'php', '-d', 'memory_limit=512M'], input=t.encode(), capture_output=True, env={**os.environ, 'MSYS_NO_PATHCONV': '1'})
    return json.loads(s.stdout.decode('utf8').rsplit('KIJU_R', 1)[1])


def g_mudar(almacen='conector', vigila=False):
    """Cambiar la dirección y redirigir la antigua, juntas. «vigila»: el otro plugin pone su propia redirección al ver el cambio."""
    nc = lambda n: f'mudar {almacen}{" (vigila)" if vigila else ""}: {n}'
    s = uuid.uuid4().hex[:6]
    ok('contenido.mudar' in v2('sitio')[1]['capacidades'], nc('se declara'))
    for tipo, id in (('página', dentro(f"$r = wp_insert_post(array('post_type'=>'page','post_status'=>'publish','post_title'=>'Mudo','post_name'=>'vieja-{s}','post_content'=>'Hola mundo'));")), ('entrada', dentro(f"$r = wp_insert_post(array('post_type'=>'post','post_status'=>'publish','post_title'=>'Muda','post_name'=>'antigua-{s}','post_content'=>'Hola'));"))):
        nt = lambda n: nc(f'{tipo}, {n}')
        r0 = leer(id)
        v, n = r0['url'], f'nueva-{tipo[0]}-{s}'
        nueva = v.rstrip('/').rsplit('/', 1)[0] + f'/{n}/'
        t0 = contenido(crudo(id))
        va = lambda u: (lambda q: (q[0], urllib.parse.urljoin(u, q[1].get('Location') or '').rstrip('/')))(http(u))
        sano = lambda: http(v)[0] == 200 and contenido(crudo(id)) == t0 and http(nueva)[0] != 200
        op = {'op': 'contenido.mudar', 'slug': n, 'hash': r0['campos_hash']}
        e, x = operar(id, [op], simular=True)
        ok(e == 200 and x['cambios'][0]['despues']['url'] == nueva and contenido(crudo(id)) == t0, nt('simular no escribe'), x)
        ok(operar(id, [{**op, 'hash': '0' * 16}])[0] == 409, nt('hash cambiado'))
        k = f'mudar:{uuid.uuid4()}'
        e, x = operar(id, [op], clave=k)
        ok(e == 200 and x['url'] == nueva, nt('se cambia'), x)
        if e != 200:
            continue
        c = x['cambios'][0]['id']
        ok(va(v) == (301, nueva.rstrip('/')) and va(v.rstrip('/')) == (301, nueva.rstrip('/')) and http(nueva)[0] == 200, nt('la antigua lleva a la nueva'), (va(v), http(nueva)[0]))
        ok(estado(c) == ['vigente'], nt('comprobar'))
        aux('cortar', 0, {'clave': k})
        e, y = operar(id, [op], clave=k)
        ok(e == 200 and y['repetido'] and y['cambios'][0]['id'] == c and va(v)[0] == 301, nt('retoma lo ya hecho'), y)
        # La antigua, ocupada por otra: no se vuelve a «…-2».
        otra = dentro(f"$r = wp_insert_post(array('post_type'=>'{'page' if tipo == 'página' else 'post'}','post_status'=>'publish','post_title'=>'Otra','post_name'=>'{v.rstrip('/').rsplit('/', 1)[1]}','post_content'=>'x'));")
        e, y = deshacer(c)
        ok(e == 409 and y['code'] == 'kiju_cambiada' and http(nueva)[0] == 200 and estado(c) == ['vigente'], nt('deshacer con la antigua ocupada: para'), (e, y))
        dentro(f"wp_delete_post({otra}, true);")
        cruzada = dentro(f"$r = wp_insert_post(array('post_type'=>'{'post' if tipo == 'página' else 'page'}','post_status'=>'publish','post_title'=>'Cruzada','post_name'=>'{v.rstrip('/').rsplit('/', 1)[1]}','post_content'=>'x'));")
        if http(v)[0] != 404 and leer(cruzada)['url'] == v:
            ok(deshacer(c)[0] == 409 and http(nueva)[0] == 200, nt('deshacer con la antigua ocupada por otro tipo: para'))
        dentro(f"wp_delete_post({cruzada}, true);")
        e, y = deshacer(c)
        ok(e == 200 and y['estado'] == 'deshecho' and sano(), nt('deshacer deja todo igual'), (y, http(v)[0], http(nueva)[0], contenido(crudo(id)) == t0))
        ok(deshacer(c)[1]['estado'] == 'ya_deshecho', nt('deshacer dos veces'))
        # Otra vez, cortada con la dirección puesta y sin la redirección.
        k = f'mudar:{uuid.uuid4()}'
        e, x = operar(id, [op], clave=k)
        ok(e == 200, nt('se puede repetir tras deshacer'), x)
        aux('cortar', 0, {'clave': k})
        dentro(f"Kiju2_Redirecciones::quitar_iguales(array('camino'=>'{urllib.parse.urlparse(v).path.rstrip('/')}','fin'=>'{urllib.parse.urlparse(nueva).path.rstrip('/')}'));")
        e, x = operar(id, [op], clave=k)
        ok(e == 200 and va(v)[0] == 301 and http(nueva)[0] == 200, nt('cortada a medias: se repone y termina'), x)
        # Una persona cambia luego la dirección: no se toca.
        dentro(f"wp_update_post(array('ID'=>{id}, 'post_name'=>'de-una-persona-{s}'));")
        ok(deshacer(x['cambios'][0]['id'])[1]['estado'] == 'divergido', nt('cambiada después por una persona'))
        dentro(f"wp_delete_post({id}, true);")
    if almacen != 'conector':
        return
    def no(id, slug, que, cod='kiju_no_editable'):
        e, y = operar(id, [{'op': 'contenido.mudar', 'slug': slug, 'hash': leer(id)['campos_hash']}])
        ok(y.get('code') == cod, nc(f'para: {que}'), (e, y))
    i = D['ids']
    for bad in ('Con Mayúsculas', '', 'a/b', '-x-'):
        no(i['gutenberg'], bad, f'dirección «{bad}»', 'kiju_valor')
    no(i['gutenberg'], leer(i['gutenberg'])['slug'], 'la misma', 'kiju_valor')
    no(i['gutenberg'], leer(i['clasico'])['slug'], 'ocupada', 'kiju_valor')
    no(i['borrador'], f'x-{s}', 'un borrador')
    aux('opcion', 0, {'show_on_front': 'page', 'page_on_front': i['gutenberg']})
    no(i['gutenberg'], f'x-{s}', 'la portada')
    aux('opcion', 0, {'show_on_front': 'posts', 'page_on_front': 0})
    madre = dentro(f"$r = wp_insert_post(array('post_type'=>'page','post_status'=>'publish','post_title'=>'Madre','post_name'=>'madre-{s}'));")
    hija = dentro(f"$r = wp_insert_post(array('post_type'=>'page','post_status'=>'publish','post_title'=>'Hija','post_name'=>'hija-{s}','post_parent'=>{madre}));")
    no(madre, f'x-{s}', 'con páginas dentro')
    e, x = operar(hija, [{'op': 'contenido.mudar', 'slug': f'hijita-{s}', 'hash': leer(hija)['campos_hash']}])
    ok(e == 200 and x['url'].endswith(f'/madre-{s}/hijita-{s}/') and http(f'{ORIGEN}/madre-{s}/hija-{s}/')[0] == 301, nc('una página hija'), x)
    no(hija, f'hija-{s}', 'volver por otro camino haría un bucle', 'kiju_bucle')
    dentro(f"wp_delete_post({hija}, true); wp_delete_post({madre}, true);")
    aux('opcion', 0, {'kiju_connector_apagados': ['redirecciones']})
    no(i['gutenberg'], f'x-{s}', 'sin permiso para redirigir', 'kiju_sin_capacidad')
    ok('contenido.mudar' not in v2('sitio')[1]['capacidades'], nc('sin redirecciones no se declara'))
    aux('opcion', 0, {'kiju_connector_apagados': []})
    # Diez seguidas: diez redirecciones y ninguna cadena.
    suyas = [dentro(f"$r = wp_insert_post(array('post_type'=>'page','post_status'=>'publish','post_title'=>'D{q}','post_name'=>'d{q}-{s}'));") for q in range(10)]
    for q, id in enumerate(suyas):
        ok(operar(id, [{'op': 'contenido.mudar', 'slug': f'n{q}-{s}', 'hash': leer(id)['campos_hash']}])[0] == 200, nc(f'diez: {q}'))
    saltos = [http(f'{ORIGEN}/d{q}-{s}/') for q in range(10)]
    ok(all(a == 301 and http(h['Location'])[0] == 200 for a, h, _ in saltos), nc('diez direcciones, diez saltos de un paso'))
    for id in suyas:
        dentro(f"wp_delete_post({id}, true);")


def g_mudar_plugins():
    def red():
        wp('redirection', 'database', 'install')
        php("red_set_options(array('monitor_post'=>0,'monitor_types'=>array()));")
        g_mudar('redirection')
        php("$g = Red_Group::get_all(); red_set_options(array('monitor_post'=>intval($g[0]['id']),'monitor_types'=>array('post','page')));")
        g_mudar('redirection', True)
    con_plugin(['redirection'], red)

    def rm():
        php("update_option('rank_math_modules', array('redirections')); RankMath\\Installer::create_tables(array('redirections'));")
        for v in ('off', 'on'):
            php(f"$o = (array) get_option('rank-math-options-general'); $o['redirections_post_redirect'] = '{v}'; update_option('rank-math-options-general', $o);")
            g_mudar('rankmath', v == 'on')
    con_plugin(['seo-by-rank-math'], rm)


def g_seguridad():
    i = D['ids']
    s = seg(leer(i['clasico']), 'Último párrafo')
    op = {'op': 'texto.enlace', 'ref': s['ref'], 'hash': s['hash'], 'ancla': 'pintura', 'n': 1, 'url': ENLACE}
    aux('opcion', 0, {'kiju_connector_read_only': True})
    e, y = operar(i['clasico'], [op])
    ok(e == 423 and y['code'] == 'kiju_solo_lectura', 'solo lectura', y)
    ok(operar(i['clasico'], [op], simular=True)[0] == 200 and v2('sitio')[1]['solo_lectura'], 'solo lectura deja simular')
    ok(deshacer(1)[0] == 423, 'solo lectura impide deshacer')
    aux('opcion', 0, {'kiju_connector_read_only': False, 'kiju_connector_apagados': ['textos']})
    c = v2('sitio')[1]['capacidades']
    ok(not [x for x in c if x.startswith('texto.') and 'enlace' not in x] and 'meta' in c, 'grupo apagado no se declara', c)
    ok(operar(i['clasico'], [{'op': 'texto.borrar', 'ref': op['ref'], 'hash': op['hash']}])[0] == 501, 'grupo apagado no se ejecuta')
    aux('opcion', 0, {'kiju_connector_apagados': None})
    # El usuario del conector no sirve para nada fuera de la petición firmada, ni sabiendo su contraseña.
    s = php('''$u=get_user_by('id',(int)get_option('kiju_connector_user')); wp_set_password('ClaveConocida123',$u->ID); $u=get_user_by('id',$u->ID);
      $a=wp_authenticate($u->user_login,'ClaveConocida123'); $p=WP_Application_Passwords::create_new_application_password($u->ID,array('name'=>'x'));
      echo 'JSON'.json_encode(array('login'=>$u->user_login,'entra'=>!is_wp_error($a),'caps'=>array_keys(array_filter($u->allcaps)),'app'=>is_array($p)?$p[0]:null,'app_ok'=>wp_is_application_passwords_available_for_user($u)));''')
    d = json.loads(s.split('JSON', 1)[1])
    ok(not d['entra'] and not d['app_ok'], 'no puede iniciar sesión ni usar contraseñas de aplicación', d)
    ok(not set(d['caps']) & {'edit_posts', 'edit_pages', 'publish_posts', 'unfiltered_html', 'manage_options', 'edit_others_posts', 'upload_files'}, 'sin permisos fuera de la petición', d['caps'])
    for clave in ('ClaveConocida123', d['app'] or 'x'):
        b = base64.b64encode(f"{d['login']}:{clave}".encode()).decode()
        for m, ru in (('GET', '/wp/v2/users/me'), ('POST', f"/wp/v2/posts/{i['clasico']}")):
            e, _, t = http(f'{ORIGEN}/?rest_route={ru}', b'{"title":"cambiado"}' if m == 'POST' else None, {'Authorization': f'Basic {b}', 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https'}, m)
            ok(e in (401, 403), f'{m} {ru} rechazado', (e, t[:200]))
    e, _, t = http(f'{ORIGEN}/xmlrpc.php', f"<?xml version='1.0'?><methodCall><methodName>wp.getUsersBlogs</methodName><params><param><value>{d['login']}</value></param><param><value>ClaveConocida123</value></param></params></methodCall>".encode(), {'Content-Type': 'text/xml'})
    ok('faultCode' in t or e in (403, 405), 'xmlrpc rechazado', t[:200])
    e, c, t = http(f'{ORIGEN}/wp-login.php', f"log={d['login']}&pwd=ClaveConocida123&testcookie=1".encode(), {'Cookie': 'wordpress_test_cookie=WP+Cookie+check', 'Content-Type': 'application/x-www-form-urlencoded'})
    ok(e == 200 and 'login_error' in t and 'wordpress_logged_in' not in str(c), 'wp-login rechazado', e)
    e, _, t = http(f'{ORIGEN}/?rest_route=/wp/v2/users')
    ok(d['login'] not in t, 'no sale en la lista pública de usuarios', t[:200])
    php("$u=get_user_by('id',(int)get_option('kiju_connector_user')); WP_Application_Passwords::delete_all_application_passwords($u->ID); wp_set_password(wp_generate_password(64,true,true),$u->ID);")


def g_rotar():
    nuevo, h = 'ab' * 32, {'X-Forwarded-Proto': 'https'}
    e, y = v2('rotar', {'secreto_nuevo': nuevo})
    ok(e == 422, 'rotar por http se rechaza', y)
    ok(v2('rotar', {'secreto_nuevo': 'corto'}, extra=h)[0] == 422, 'secreto mal formado')
    e, y = v2('rotar', {'secreto_nuevo': nuevo}, extra=h)
    ok(e == 200, 'rotar', y)
    ok(v2('sitio', secreto=nuevo)[0] == 200 and v2('sitio')[0] == 200, 'valen el nuevo y, 10 minutos, el anterior')
    ok(v2('rotar', {'secreto_nuevo': 'cd' * 32}, extra=h)[0] != 200, 'con el anterior no se vuelve a rotar')
    p = json.loads(php("echo 'JSON'.json_encode(get_option('kiju_connector_secret_prev'));").split('JSON', 1)[1])
    aux('opcion', 0, {'kiju_connector_secret_prev': json.dumps({**json.loads(p), 'hasta': int(time.time()) - 1})})
    ok(v2('sitio')[0] in (401, 403) and v2('sitio', secreto=nuevo)[0] == 200, 'pasado el plazo solo vale el nuevo')
    php("Kiju2_Alta::conectar(getenv('KIJU_CODIGO'));", {'KIJU_CODIGO': codigo()})
    ok(v2('sitio')[0] == 200, 'volver a pegar el código')


def g_registro():
    s = leer(D['ids']['clasico'])['segmentos'][1]
    for _ in range(4):
        operar(D['ids']['clasico'], [{'op': 'texto.nivel', 'ref': s['ref'], 'hash': '0' * 16, 'nivel': 4}])
    e, r = v2('registro', {'desde_id': 0, 'limite': 2})
    ok(e == 200 and len(r['filas']) == 2 and r['filas'][0]['id'] < r['filas'][1]['id'], 'registro', r)
    e, r2 = v2('registro', {'desde_id': r['filas'][1]['id'], 'limite': 2})
    ok(e == 200 and r2['filas'][0]['id'] > r['filas'][1]['id'], 'registro por páginas', r2)


def con_plugin(plugins, fn):
    try:
        wp('plugin', 'activate', *plugins)
        http(ORIGEN + '/')
        fn()
    finally:
        wp('--skip-plugins', 'plugin', 'deactivate', *plugins)  # Algunos redirigen a su asistente y cortarían la orden.


def g_ajustes():
    """La pantalla Ajustes → Kijutech como administrador: pegar el código, uno malo, y apagar un grupo."""
    jarra = urllib.request.build_opener(urllib.request.HTTPCookieProcessor())
    jarra.open(f'{ORIGEN}/wp-login.php').read()
    jarra.open(f'{ORIGEN}/wp-login.php', b'log=admin&pwd=admin_local&testcookie=1').read()
    url = f'{ORIGEN}/wp-admin/options-general.php?page=kijutech-connector'

    def ver(u=url):
        return jarra.open(u).read().decode('utf8')

    def enviar(**campos):
        n = re.search(r'name="_wpnonce" value="([^"]+)"', ver()).group(1)
        d = [('action', 'kiju_connector'), ('_wpnonce', n)] + [(k, v) for k, vs in campos.items() for v in (vs if isinstance(vs, list) else [vs])]
        q = jarra.open(f'{ORIGEN}/wp-admin/admin-post.php', urllib.parse.urlencode(d).encode())
        return q.read().decode('utf8')
    v2('sitio')
    p = ver()
    ok('Código de conexión' in p and 'Conectada' in p and 'Qué puede hacer Brain' in p, 'pantalla de ajustes')
    ok(SECRETO not in p and codigo() not in p, 'el secreto no se enseña')
    ok('El código no es válido' in enviar(que='conectar', codigo='kiju2_loquesea') and v2('sitio')[0] == 200, 'código malo: aviso y la conexión sigue')
    otro = 'ef' * 32
    ok('Código guardado' in enviar(que='conectar', codigo=codigo(s=otro)) and v2('sitio', secreto=otro)[0] == 200 and v2('sitio')[0] in (401, 403), 'código nuevo: vale el nuevo y no el viejo')
    enviar(que='conectar', codigo='  ' + codigo() + ' ')
    ok(v2('sitio')[0] == 200, 'código con espacios alrededor')
    enviar(**{'que': 'ajustes', 'grupos[]': ['textos', 'enlaces', 'imagenes', 'seo', 'contenidos'], 'autoactualizar': '1'})
    s = v2('sitio')[1]
    ok('redireccion.crear' not in s['capacidades'] and 'meta' in s['capacidades'] and not s['solo_lectura'], 'apagar un grupo desde la pantalla', s['capacidades'])
    enviar(que='desconectar')
    e, y = v2('sitio')
    ok(e in (401, 403, 503), 'desconectar', (e, y))
    php("delete_option('kiju_connector_apagados'); Kiju2_Alta::conectar(getenv('KIJU_CODIGO'));", {'KIJU_CODIGO': codigo()})
    ok(v2('sitio')[0] == 200, 'vuelta a conectar')


def g_tienda():
    """WooCommerce: un producto se lee y se cambia sin tocar su precio; y la portada estática se resuelve."""
    def con():
        id = int(php("$p=new WC_Product_Simple(); $p->set_name('Mampara'); $p->set_regular_price('99.90'); $p->set_sku('M-'.time()); $p->set_description('Mampara con pintura.'); $p->set_short_description('Corta'); $p->set_status('publish'); echo 'ID'.$p->save();").split('ID')[1])
        t0 = crudo(id)
        r = leer(id)
        ok(r['objeto']['subtipo'] == 'product' and 'product' in v2('sitio')[1]['entorno']['subtipos'], 'producto', r['objeto'])
        s = r['segmentos'][0]
        e, x = operar(id, [{'op': 'texto.enlace', 'ref': s['ref'], 'hash': s['hash'], 'ancla': 'pintura', 'n': 1, 'url': ENLACE}, {'op': 'meta', 'hash': r['meta']['hash'], 'titulo': 'Mampara SEO'}])
        t1 = crudo(id)
        ok(e == 200 and t1['metas']['_price'] == '99.90' and 'reformas-de-cocinas' in t1['fila']['post_content'], 'producto cambiado con su precio', x)
        for c in reversed(x['cambios']):
            deshacer(c['id'])
        ok(contenido(crudo(id)) == contenido(t0), 'producto vuelve igual', cambio_unico(contenido(t0), contenido(crudo(id))))
        php(f'wp_delete_post({id}, true);')
    con_plugin(['woocommerce'], con)
    aux('opcion', 0, {'show_on_front': 'page', 'page_on_front': D['ids']['gutenberg']})
    x = v2('resolver', {'urls': [ORIGEN + '/']})[1]['resultados'][0]
    ok(x['objeto'] and x['objeto']['id'] == D['ids']['gutenberg'], 'portada estática', x)
    e, y = operar(D['ids']['gutenberg'], [{'op': 'contenido.estado', 'hash_estado': 'publish', 'estado': 'draft'}])
    ok(e == 409 and y['code'] == 'kiju_no_editable', 'la portada no se retira', y)
    aux('opcion', 0, {'show_on_front': 'posts', 'page_on_front': 0})


def g_seo():
    for p, n in (('wordpress-seo', 'yoast'), ('seo-by-rank-math', 'rankmath'), ('wp-seopress', 'seopress'), ('all-in-one-seo-pack', 'aioseo')):
        print('  --', p)
        # Rank Math no pinta nada hasta pasar su asistente; aquí se da por pasado.
        aux('opcion', 0, {'rank_math_registration_skip': '1'})
        con_plugin([p], lambda: g_meta(n))

    def dos():
        s = v2('sitio')[1]
        ok('meta' not in s['capacidades'] and len(s['entorno']['seo_varios']) == 2, 'dos plugins SEO: no se declara meta', s)
    con_plugin(['wordpress-seo', 'wp-seopress'], dos)


def g_mapa():
    """Una página que se marca como oculta sale del mapa del sitio, y vuelve al deshacer. Es lo que da por hecho la habilidad `mapa_sitio`."""
    id = D['ids']['gutenberg']

    def urls():
        cola, vistos, out = [f'{ORIGEN}/sitemap_index.xml', f'{ORIGEN}/sitemap.xml', f'{ORIGEN}/sitemaps.xml'], set(), set()
        while cola and len(vistos) < 20:
            u = cola.pop(0)
            if u in vistos:
                continue
            vistos.add(u)
            try:
                x = urllib.request.urlopen(f'{u}?kiju={uuid.uuid4().hex}', timeout=20).read().decode('utf8', 'replace')
            except Exception:
                continue
            locs = re.findall(r'<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)', x)
            (cola.extend if '<sitemapindex' in x else out.update)(locs)
        return out
    for p in ('wordpress-seo', 'seo-by-rank-math', 'wp-seopress', 'all-in-one-seo-pack'):
        aux('opcion', 0, {'rank_math_registration_skip': '1'})

        def mira():
            if p == 'seo-by-rank-math':
                php("update_option('rank_math_modules', array('sitemap'));")
            if p == 'wp-seopress':
                php("$t=(array)get_option('seopress_toggle',array()); $t['toggle-xml-sitemap']='1'; update_option('seopress_toggle',$t); $o=(array)get_option('seopress_xml_sitemap_option_name',array()); $o['seopress_xml_sitemap_general_enable']='1'; $o['seopress_xml_sitemap_post_types_list']=array('post'=>array('include'=>'1'),'page'=>array('include'=>'1')); update_option('seopress_xml_sitemap_option_name',$o);")
            wp('rewrite', 'flush')
            r = leer(id)
            antes = urls()
            ok(r['url'] in antes, f'{p}: la página está en el mapa', (r['url'], sorted(antes)[:6]))
            e, y = operar(id, [{'op': 'meta', 'hash': r['meta']['hash'], 'noindex': True}])
            ok(e == 200, f'{p}: se marca como oculta', y)
            if p == 'seo-by-rank-math':
                # Guarda el mapa hecho y no se entera del cambio. El plugin de Brain 2.7.0 lo vaciará; hasta entonces la habilidad avisa.
                php("RankMath\\Sitemap\\Cache::invalidate_storage();")
            luego = urls()
            ok(r['url'] not in luego and luego == antes - {r['url']}, f'{p}: sale del mapa y las demás siguen', sorted(antes ^ luego)[:6])
            for c in reversed(y.get('cambios', [])):
                deshacer(c['id'])
            if p == 'seo-by-rank-math':
                php("RankMath\\Sitemap\\Cache::invalidate_storage();")
            ok(urls() == antes, f'{p}: al deshacer, vuelve')
        con_plugin([p], mira)
    wp('rewrite', 'flush')


def g_redirecciones_plugins():
    def red():
        wp('redirection', 'database', 'install')
        g_redirecciones('redirection')
    con_plugin(['redirection'], red)

    def rm():
        php("update_option('rank_math_modules', array('redirections')); RankMath\\Installer::create_tables(array('redirections'));")
        g_redirecciones('rankmath')
    con_plugin(['seo-by-rank-math'], rm)


GRUPOS = {k[2:]: v for k, v in list(globals().items()) if k.startswith('g_')}

if __name__ == '__main__':
    D.update(preparar())
    for g in sys.argv[1:] or list(GRUPOS):
        print('==', g, flush=True)
        try:
            GRUPOS[g]()
        except Exception as ex:
            import traceback
            mal.append(f'{g}: {ex!r}')
            traceback.print_exc(file=sys.stdout)
    D.update(preparar())  # Deja la web limpia y conectada.
    print(f'\n{bien} bien, {len(mal)} mal')
    for m in mal:
        print(' -', m)
    sys.exit(1 if mal else 0)
