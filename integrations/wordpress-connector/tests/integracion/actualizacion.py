"""Actualización firmada y paso de la versión 1 a la 2, en otro WordPress desechable con PHP 7.4 (http://127.0.0.1:8098).
Uso: python -I -X utf8 actualizacion.py. Necesita la base de datos de montar.sh. Al acabar borra su contenedor y sus tablas.
La clave de firma es de usar y tirar: se crea aquí y solo vale en este WordPress."""
import json, os, re, shutil, subprocess, sys, tempfile, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import comun
from comun import *

RAIZ = os.path.abspath(os.path.join(AQUI, '..', '..'))
REPO = os.path.abspath(os.path.join(RAIZ, '..', '..'))
V1 = 'b0ec4dee'  # Último commit con el conector 1.0.0.
C = 'kiju_wp_act'
ENV = {**os.environ, 'MSYS_NO_PATHCONV': '1'}
comun.ORIGEN = 'http://127.0.0.1:8098'
bien, mal = 0, []


def ok(c, n, d=''):
    global bien
    if c:
        bien += 1
        print('  bien', n)
    else:
        mal.append(n)
        print('  MAL', n, str(d)[:600])


def sh(*a, check=True, entrada=None, env=None):
    r = subprocess.run(a, capture_output=True, text=True, encoding='utf8', errors='replace', env={**ENV, **(env or {})}, input=entrada)
    if check and r.returncode:
        raise RuntimeError(f'{a[:5]}: {r.stderr[-900:]}{r.stdout[-300:]}')
    return r.stdout + r.stderr


def wpa(*a, check=True):
    return sh('docker', 'run', '--rm', '-i', '--user', '33:33', '--network', 'kiju_wp_net', '--volumes-from', C, '-e', 'HOME=/tmp', '-e', 'WORDPRESS_DB_HOST=kiju_wp_db', '-e', 'WORDPRESS_DB_USER=wp',
              '-e', 'WORDPRESS_DB_PASSWORD=wp_local', '-e', 'WORDPRESS_DB_NAME=wp', '-e', 'WORDPRESS_TABLE_PREFIX=act_', 'wordpress:cli-php8.3', 'wp', '--path=/var/www/html', *a, check=check)


def limpiar():
    sh('docker', 'rm', '-f', '-v', C, check=False)
    t = sh('docker', 'exec', 'kiju_wp_db', 'mariadb', '-uwp', '-pwp_local', 'wp', '-N', '-e', "SHOW TABLES LIKE 'act\\_%'").split()
    if t:
        sh('docker', 'exec', 'kiju_wp_db', 'mariadb', '-uwp', '-pwp_local', 'wp', '-e', 'DROP TABLE ' + ','.join(x for x in t if x.startswith('act_')))


def version():
    return wpa('plugin', 'get', 'kijutech-connector', '--field=version').strip().splitlines()[-1]


tmp = tempfile.mkdtemp(prefix='kiju-act-')
try:
    limpiar()
    # Claves de prueba: la buena y otra.
    par = {}
    for n in ('buena', 'otra'):
        s = sh('docker', 'run', '--rm', 'php:8.3-cli-alpine', 'php', '-r', '$s=random_bytes(32); echo base64_encode($s)," ",base64_encode(sodium_crypto_sign_publickey(sodium_crypto_sign_seed_keypair($s)));').split()
        with open(os.path.join(tmp, n), 'w') as f:
            f.write(s[0])
        par[n] = s[1]

    def paquete(v, clave, sufijo=''):
        """Copia el plugin con otra versión y lo empaqueta con las herramientas de verdad."""
        base = os.path.join(tmp, f'src-{v}-{clave}{sufijo}')
        shutil.copytree(os.path.join(RAIZ, 'kijutech-connector'), os.path.join(base, 'kijutech-connector'))
        shutil.copytree(os.path.join(RAIZ, 'tools'), os.path.join(base, 'tools'))
        p = os.path.join(base, 'kijutech-connector', 'kijutech-connector.php')
        with open(p, encoding='utf8') as f:
            t = f.read()
        act = re.search(r"KIJU_CONNECTOR_VERSION', '([^']+)'", t).group(1)
        with open(p, 'w', encoding='utf8', newline='\n') as f:
            f.write(t.replace(act, v))
        e = {'KIJU_FIRMA': os.path.join(tmp, clave), 'KIJU_CLAVES': par[clave]} if clave else {}
        sh(BASH, os.path.join(base, 'tools', 'empaquetar.sh').replace('\\', '/'), env=e)
        return os.path.join(base, 'dist')

    BASH = shutil.which('bash', path=r'C:\Program Files\Git\bin') or 'bash'

    sh('docker', 'run', '-d', '--name', C, '--network', 'kiju_wp_net', '-p', '127.0.0.1:8098:80', '-v', f'{AQUI}/mu-plugins:/var/www/html/wp-content/mu-plugins:ro',
       '-e', 'WORDPRESS_DB_HOST=kiju_wp_db', '-e', 'WORDPRESS_DB_USER=wp', '-e', 'WORDPRESS_DB_PASSWORD=wp_local', '-e', 'WORDPRESS_DB_NAME=wp', '-e', 'WORDPRESS_TABLE_PREFIX=act_', '-e', 'WORDPRESS_DEBUG=1',
       '-e', "WORDPRESS_CONFIG_EXTRA=define('WP_DEBUG_LOG', true); define('WP_DEBUG_DISPLAY', false); define('DISABLE_WP_CRON', true); define('FS_METHOD','direct');", 'wordpress:php7.4-apache')
    for _ in range(60):
        if subprocess.run(['docker', 'exec', C, 'test', '-f', '/var/www/html/wp-config.php'], env=ENV, capture_output=True).returncode == 0:
            break
        time.sleep(1)
    wpa('core', 'install', '--url=http://127.0.0.1:8098', '--title=Act', '--admin_user=admin', '--admin_password=admin_local', '--admin_email=a@example.test', '--skip-email')
    wpa('core', 'update', '--version=6.4.5', '--force')  # La mínima que admite el plugin.
    wpa('core', 'update-db')
    print('  WordPress', wpa('core', 'version').strip(), sh('docker', 'exec', C, 'php', '-r', 'echo PHP_VERSION;'))

    def poner(origen, destino):
        sh('docker', 'cp', origen, f'{C}:{destino}')
        sh('docker', 'exec', C, 'chown', '-R', '33:33', destino)

    # 1.0.0 con su clave y secreto → 2.0.0 instalando el zip: sigue conectada con los mismos.
    sh('git', '-C', REPO, 'archive', '-o', os.path.join(tmp, 'v1.tar'), f'{V1}:integrations/wordpress-connector', 'kijutech-connector')
    shutil.unpack_archive(os.path.join(tmp, 'v1.tar'), os.path.join(tmp, 'v1'), filter='data')
    poner(os.path.join(tmp, 'v1', 'kijutech-connector'), '/var/www/html/wp-content/plugins/kijutech-connector')
    wpa('plugin', 'activate', 'kijutech-connector')
    wpa('option', 'update', 'kiju_connector_key_id', CLAVE)
    wpa('option', 'update', 'kiju_connector_secret', SECRETO)
    wpa('option', 'update', 'kiju_connector_user', wpa('user', 'create', 'kijutech', 'k@example.test', '--role=kiju_connector', '--porcelain').strip().splitlines()[-1])
    id = int(wpa('post', 'create', '--post_type=page', '--post_status=publish', '--post_title=Hola', '--post_content=<!-- wp:paragraph --><p>Uno con pintura.</p><!-- /wp:paragraph -->', '--porcelain').strip().splitlines()[-1])

    def protocolo1():
        """Recorre las seis rutas del protocolo 1 y devuelve lo que contestan, sin lo que cambia cada vez."""
        out, r = [], f'/kijutech/v1/pagina/{id}'
        out.append(firmar('/kijutech/v1/sitio'))
        e, x = firmar(r + '/esquema')
        out.append((e, x))
        n = x['nodes'][0]
        c = [{'id': n['id'], 'campo': n['campo'], 'hash_anterior': n['hash'], 'valor_nuevo': 'Dos con pintura.'}]
        out.append(firmar(r + '/parche', {'simular': True, 'cambios': c}))
        e, x = firmar(r + '/parche', {'cambios': c})
        out.append((e, x.get('ok'), x.get('cambios'), x.get('url'), sorted(x), wpa('post', 'get', str(id), '--field=content')))
        e, y = firmar(r + '/copias')
        out.append((e, sorted(y['copias'][0]) if y.get('copias') else y))
        e, x = firmar(r + '/restaurar', {'copia': x.get('copia_id')})
        out.append((e, x, wpa('post', 'get', str(id), '--field=content')))
        out.append(firmar('/kijutech/v1/cache/purgar', {'pagina': id}))
        return json.loads(re.sub(r'"connector": "[^"]*"', '"connector": ""', json.dumps(out)))

    antes = protocolo1()
    ok(version() == '1.0.0' and all(x[0] == 200 for x in antes), 'versión 1 conectada', antes)
    d = paquete('2.0.0', 'buena')
    poner(os.path.join(d, 'kijutech-connector.zip'), '/tmp/k.zip')
    sh('docker', 'exec', C, 'cp', '-p', '/tmp/k.zip', '/var/www/html/wp-content/k.zip')
    wpa('plugin', 'install', '/var/www/html/wp-content/k.zip', '--force')
    ok(version() == '2.0.0', 'pasa a la 2 con el zip')
    e, s = v2('sitio')
    ok(e == 200 and s['protocolo'] == 2 and s['php'].startswith('7.4'), 'la 2 contesta con la clave antigua, en PHP 7.4', s)
    ok(not [q for q in s['capacidades'] if q.split('@')[0].split('.')[0] in ('menu', 'seccion', 'estilo', 'migas', 'boton_fijo', 'medicion', 'copia', 'plugin', 'termino', 'producto', 'hreflang')] and not {'imagen.optimizar', 'contenido.terminos'} & set(s['capacidades']) and {'meta', 'contenido.campos'} <= set(s['capacidades']) and 'imagen.alt' in s['capacidades'],
       'lo nuevo de la 2.1 no se enciende solo al actualizar', s)
    x = protocolo1()
    ok(x == antes, 'las seis rutas del protocolo 1 contestan igual que antes', (x, antes))
    o = {'tipo': 'entrada', 'id': id}
    q = v2('leer', {'objeto': o})[1]['segmentos'][0]
    e, y = v2('operar', {'clave': 'act-prueba-1', 'simular': False, 'objeto': o, 'ops': [{'op': 'texto.enlace', 'ref': q['ref'], 'hash': q['hash'], 'ancla': 'pintura', 'n': 1, 'url': '/hola/'}]})
    ok(e == 200 and 'href' in http(f'{comun.ORIGEN}/?page_id={id}')[2].split('Uno con', 1)[1][:30], 'operar en PHP 7.4', y)
    ok(v2('deshacer', {'clave': 'act-prueba-2', 'cambio': y['cambios'][0]['id']})[1].get('estado') == 'deshecho', 'deshacer en PHP 7.4')

    act = '/var/www/html/wp-content/uploads/kiju-act'

    def servir(dist, zip_de=None, cambia=None):
        with open(os.path.join(dist, 'version.json'), encoding='utf8') as f:
            m = json.load(f)
        m.update(cambia or {})
        j = os.path.join(tmp, 'serv')
        shutil.rmtree(j, ignore_errors=True)
        os.mkdir(j)
        with open(os.path.join(j, 'version.json'), 'w') as f:
            json.dump(m, f)
        shutil.copy(os.path.join(zip_de or dist, 'kijutech-connector.zip'), j)
        with open(os.path.join(j, 'publica.txt'), 'w') as f:
            f.write(par['buena'])
        sh('docker', 'exec', C, 'rm', '-rf', act)
        sh('docker', 'exec', C, 'mkdir', '-p', os.path.dirname(act))
        poner(j, act)

    def intenta():
        wpa('transient', 'delete', 'update_plugins', '--network', check=False)
        s = wpa('plugin', 'update', 'kijutech-connector', check=False)
        return version(), s

    buena = paquete('2.0.2', 'buena')
    otra = paquete('2.0.2', 'otra')
    vieja = paquete('1.9.9', 'buena')
    # El mismo zip con código añadido: válido como zip, pero con otro sha256.
    trucado = os.path.join(tmp, 'trucado')
    shutil.copytree(buena, trucado)
    with zipfile.ZipFile(os.path.join(trucado, 'kijutech-connector.zip'), 'a') as z:
        z.writestr('kijutech-connector/extra.php', '<?php // colado')
    for n, a in (('firmada con otra clave', (otra,)), ('sin firma', (buena, None, {'firma': ''})), ('versión cambiada en el manifiesto', (buena, None, {'version': '2.0.9'})),
                 ('zip cambiado', (buena, trucado)), ('misma versión', (d,)), ('versión menor', (vieja,))):
        servir(*a)
        v, s = intenta()
        ok(v == '2.0.0', f'rechazada: {n}', s)
    # Se ofrece una buena y, entre el aviso y la instalación, alguien cambia el zip.
    servir(buena)
    wpa('transient', 'delete', 'update_plugins', '--network', check=False)
    ok('2.0.2' in wpa('plugin', 'list', '--name=kijutech-connector', '--fields=name,update_version'), 'la buena se ofrece')
    shutil.copy(os.path.join(trucado, 'kijutech-connector.zip'), os.path.join(tmp, 'z.zip'))
    poner(os.path.join(tmp, 'z.zip'), f'{act}/kijutech-connector.zip')
    s = wpa('plugin', 'update', 'kijutech-connector', check=False)
    ok(version() == '2.0.0' and 'firmada' in s, 'rechazada: zip cambiado tras ofrecerla', s)
    servir(buena)
    v, s = intenta()
    ok(v == '2.0.2' and v2('sitio')[1].get('version') == '2.0.2', 'aceptada: bien firmada y mayor; sigue conectada', (v, s))
    a, b = (open(os.path.join(paquete('2.0.0', 'buena', x), 'kijutech-connector.zip'), 'rb').read() for x in ('-a', '-b'))
    ok(a == b, 'zip reproducible')
    r = sh('docker', 'exec', C, 'sh', '-c', 'grep -i "kiju" /var/www/html/wp-content/debug.log 2>/dev/null | head -5', check=False)
    ok(not r.strip(), 'sin avisos de PHP 7.4', r)
finally:
    limpiar()
    shutil.rmtree(tmp, ignore_errors=True)
print(f'\n{bien} bien, {len(mal)} mal')
sys.exit(1 if mal else 0)
