"""Cliente firmado y utilidades para las pruebas del conector contra el WordPress local (solo biblioteca estándar)."""
import base64, hashlib, hmac, json, os, secrets, subprocess, time, urllib.error, urllib.request

ORIGEN = 'http://127.0.0.1:8099'
AQUI = os.path.dirname(os.path.abspath(__file__))
CLAVE = 'kiju_' + hashlib.sha256(b'kiju-pruebas-clave').hexdigest()[:16]
SECRETO = hashlib.sha256(b'kiju-pruebas-secreto').hexdigest()  # Secreto fijo de un WordPress local de pruebas.


def codigo(k=CLAVE, s=SECRETO, o='http://127.0.0.1:3000'):
    return 'kiju2_' + base64.urlsafe_b64encode(json.dumps({'k': k, 's': s, 'o': o}).encode()).decode().rstrip('=')


class SinRedir(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


_abrir = urllib.request.build_opener(SinRedir).open


def http(url, datos=None, cab=None, metodo=None):
    """(estado, cabeceras, texto). No sigue redirecciones."""
    try:
        r = _abrir(urllib.request.Request(url, data=datos, headers=cab or {}, method=metodo), timeout=90)
    except urllib.error.HTTPError as e:
        r = e
    return r.status if hasattr(r, 'status') else r.code, dict(r.headers), r.read().decode('utf8', 'replace')


def firmar(ruta, cuerpo=None, *, secreto=SECRETO, clave=CLAVE, ts=None, nonce=None, metodo=None, extra=None, manipular=None):
    metodo = metodo or ('GET' if cuerpo is None else 'POST')
    crudo = b'' if cuerpo is None else json.dumps(cuerpo, ensure_ascii=False).encode()
    ts = str(ts or int(time.time()))
    nonce = nonce or secrets.token_urlsafe(24)
    texto = '\n'.join([metodo, ruta, hashlib.sha256(crudo).hexdigest(), ts, nonce])
    f = hmac.new(secreto.encode(), texto.encode(), hashlib.sha256).hexdigest()
    cab = {'Content-Type': 'application/json', 'X-Kiju-Key': clave, 'X-Kiju-Timestamp': ts, 'X-Kiju-Nonce': nonce, 'X-Kiju-Signature': f, **(extra or {})}
    est, _, t = http(f'{ORIGEN}/?rest_route={ruta}', (manipular or crudo) or None, cab, metodo)
    try:
        return est, json.loads(t)
    except ValueError:
        return est, {'_no_json': t[:500]}


def v2(ruta, cuerpo=None, **k):
    return firmar(f'/kijutech/v2/{ruta}', cuerpo, **k)


def wp(*args, entrada=None, env=None):
    """wp-cli en un contenedor de usar y tirar, con los volúmenes del WordPress de pruebas."""
    e = {**os.environ, 'MSYS_NO_PATHCONV': '1'}
    orden = ['docker', 'run', '--rm', '-i', '--user', '33:33', '--network', 'kiju_wp_net', '--volumes-from', 'kiju_wp_test', '-e', 'HOME=/tmp',
             '-e', 'WORDPRESS_DB_HOST=kiju_wp_db', '-e', 'WORDPRESS_DB_USER=wp', '-e', 'WORDPRESS_DB_PASSWORD=wp_local', '-e', 'WORDPRESS_DB_NAME=wp']
    for k, v in (env or {}).items():
        orden += ['-e', f'{k}={v}']
    r = subprocess.run(orden + ['wordpress:cli-php8.3', 'php', '-d', 'memory_limit=512M', '/usr/local/bin/wp', '--path=/var/www/html', *args], input=entrada, capture_output=True, text=True, encoding='utf8', env=e)
    if r.returncode:
        raise RuntimeError(f'wp {args[:3]}: {r.stderr[-1500:]}{r.stdout[-500:]}')
    return r.stdout


def php(codigo_php, env=None):
    return wp('eval-file', '-', entrada='<?php ' + codigo_php, env=env)


def preparar():
    with open(os.path.join(AQUI, 'preparar.php'), encoding='utf8') as f:
        s = wp('eval-file', '-', entrada=f.read(), env={'KIJU_CODIGO': codigo()})
    return json.loads(s.split('KIJU_JSON', 1)[1].strip().splitlines()[0])
