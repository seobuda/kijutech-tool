"""Encargo supervisado de F0. Ver primero la vista previa local. Sin permisos de Git para Claude."""
import argparse
import difflib
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess as sp
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
import brain
import brain_canal as canal

# El conector, los controles de Git y el transporte nunca son editables.
PERFILES = {
    'ciclo': ('brain_ciclo.py', 'test_brain_ciclo.py', 'Cycle'),
    'sala': ('brain_mcp.py', 'test_brain_terminales.py', 'Sala'),
}
PY = [sys.executable, '-I', '-B', '-X', 'utf8']
GUIA = ('\nUsa solo las tres herramientas f0. Lee, edita y solicita la prueba una vez al final. '
        'No podrás editar después. Codex revisa el cambio antes de ejecutar. Si faltan herramientas '
        'o el alcance es insuficiente, detente. Resume el resultado en castellano en 600 caracteres.')


def require(ok, message='Operación fuera del alcance revisado'):
    if not ok:
        raise ValueError(message)


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def key(task, attempt):
    require(re.fullmatch(r'F0-[A-Z0-9-]{1,37}', task) and 1 <= attempt <= 3)
    return f'{task}-{attempt:03d}'


def guard(branch, base):
    require(branch.startswith('codex/') and brain.ROOT.name.casefold() != 'kiju-deploy'
            and (brain.ROOT / '.git').is_file(), 'Se necesita una copia de trabajo aislada de Codex')
    require(brain.git('branch', '--show-current') == branch and brain.sha('HEAD') == base,
            'Cambió la rama o su versión')


def source(name):
    path = brain.ROOT / 'scripts' / name
    require(path.resolve() == path and path.is_file() and path.stat().st_nlink == 1)
    return path


def read(name):
    return source(name).read_bytes().decode('utf8')


def section(text, span):
    if span == '-':
        return text, '', ''
    require(re.fullmatch(r'[1-9]\d{0,3}:[1-9]\d{0,3}', span), 'Usa inicio:fin, desde la línea 1')
    start, end = map(int, span.split(':'))
    lines = text.splitlines(keepends=True)
    require(start <= end <= len(lines) and end - start < 80, 'Rango inexistente o mayor de 80 líneas')
    return ''.join(lines[:start-1]), ''.join(lines[start-1:end]), ''.join(lines[end:])


class Job:
    def __init__(self, spec):
        self.spec = spec
        self.key = key(spec['id'], spec['intento'])
        self.folder = brain.registry() / 'taller' / self.key
        inbox = brain.registry() / 'encargos'
        path = inbox / (self.key + '.pedido.json')
        require(not path.is_symlink() and path.stat().st_size <= 50000)
        require(not (inbox / (self.key + '.respuesta.json')).exists(), 'Intento ya respondido')
        task = json.loads(path.read_text(encoding='utf8'))
        require(task['id'] == spec['id'] and task['intento'] == spec['intento']
                and task['tipo'] == ('desarrollo' if spec['intento'] == 1 else 'correccion'))
        self.branch, self.base = task['rama'], task['base']
        guard(self.branch, self.base)
        require(not brain.git('status', '--porcelain'), 'Se necesita la copia limpia')
        code, tests, self.suite = PERFILES[spec['perfil']]
        self.names = dict(codigo=code, pruebas=tests)
        self.parts = {}
        for label, name in self.names.items():
            raw = read(name)
            require(raw.replace('\r\n', '\n').rstrip('\n') == brain.git('show', self.base + ':scripts/' + name))
            self.parts[label] = section(raw, spec[label])
        require(any(self.fragments().values()), 'Selecciona al menos un fragmento')
        self.prompt = task['texto'] + GUIA
        self.preview = dict(alcance=spec, rama=self.branch, base=self.base, prueba=self.suite,
                            texto=self.prompt, fragmentos=self.fragments(),
                            archivos={k: digest(''.join(v)) for k, v in self.parts.items()})
        self.token = digest(self.preview)
        self.originals = self.texts()
        self.count = 0
        self.closed = False

    def texts(self):
        return {name: ''.join(self.parts[k]) for k, name in self.names.items()}

    def fragments(self):
        return {k: v[1].replace('\r\n', '\n') for k, v in self.parts.items()}

    def check(self):
        guard(self.branch, self.base)
        require(not (self.folder / 'cerrado').exists(), 'Sesión caducada')
        for name, original in self.originals.items():
            require(read(name) == original, 'Cambio concurrente. Se detiene la edición')

    def edit(self, label, old, new):
        require(not self.closed and self.count < 8 and label in self.parts)
        require(type(old) is str and type(new) is str and 0 < len(old) <= 5000 and len(new) <= 6000
                and old != new and '\r' not in new)
        left, part, right = self.parts[label]
        lf = part.replace('\r\n', '\n')
        require(lf.count(old) == 1, 'Se requiere una sola coincidencia literal en el fragmento')
        replacement = lf.replace(old, new, 1)
        if '\r\n' in left + part + right:
            replacement = replacement.replace('\n', '\r\n')
        candidate = left + replacement + right
        require(not right or replacement.endswith('\n'))
        compile(candidate, 'candidato', 'exec')
        # El borrador no debe ser importable por otra terminal antes de la revisión.
        self.check()
        self.parts[label] = left, replacement, right
        self.count += 1

    def request(self):
        require(not self.closed and self.count)
        self.check()
        self.closed = True
        req = dict(base=self.base, rama=self.branch, perfil=self.spec['perfil'], plan=self.token)
        req['originales'] = digest(self.originals)
        texts = self.texts()
        require(texts != self.originals, 'Sin cambios que revisar')
        sha = fingerprint(req, texts)
        publish(self.folder / 'borrador.json', texts)
        publish(self.folder / 'solicitud', dict(req, huella=sha))
        result = self.folder / 'resultado'
        # Leer también después de la última espera, antes de caducar la solicitud.
        for elapsed in range(181):
            if result.exists():
                guard(self.branch, self.base)
                data = json.loads(result.read_text(encoding='utf8'))
                require(data['huella'] == sha and type(data['ok']) is bool)
                expected = texts if data['ok'] else self.originals
                require(all(read(n) == value for n, value in expected.items()))
                return 'Prueba superada' if data['ok'] else 'Prueba fallida. Devuelve el cambio a Codex.'
            if elapsed == 180 or (self.folder / 'cerrado').exists():
                break
            time.sleep(1)
        (self.folder / 'cerrado').touch()
        return 'Sin prueba confirmada. Detente y entrega a Codex.'


def publish(path, data):
    with path.with_suffix('.tmp').open('x', encoding='utf8') as stream:
        json.dump(data, stream)
    os.replace(stream.name, path)


def fingerprint(req, texts):
    return digest([req['plan'], req['base'], req['rama'], req['perfil'], req['originales'], texts])


def snapshot(folder):
    req = json.loads((folder / 'solicitud').read_text(encoding='utf8'))
    code, tests, _ = PERFILES[req['perfil']]
    guard(req['rama'], req['base'])
    originals = {name: read(name) for name in (code, tests)}
    require(digest(originals) == req['originales'], 'Cambió la copia de trabajo')
    texts = json.loads((folder / 'borrador.json').read_text(encoding='utf8'))
    require(set(texts) == {code, tests} and req['huella'] == fingerprint(req, texts),
            'Cambió el borrador')
    require((folder / 'inicio').read_text() == req['plan'])
    return req, originals, texts


def show_draft(folder):
    req, originals, texts = snapshot(folder)
    for name in originals:
        lines = difflib.unified_diff(originals[name].splitlines(keepends=True),
                                     texts[name].splitlines(keepends=True), name, name)
        for line in lines:
            # Hacer visibles caracteres de control, espacios finales y Unicode ambiguo.
            print(ascii(line))
    print('Huella del borrador', req['huella'])


def replace_checked(name, expected, value):
    path = source(name)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(value.encode())
    try:
        require(read(name) == expected, 'Edición concurrente. Revisa los archivos del taller')
        os.replace(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def apply_reviewed(folder, req, originals, texts):
    applied = []
    try:
        for name, value in texts.items():
            if value != originals[name]:
                guard(req['rama'], req['base'])
                require(not (folder / 'cerrado').exists(), 'Sesión caducada')
                replace_checked(name, originals[name], value)
                applied.append(name)
        require(not (folder / 'cerrado').exists() and all(read(n) == v for n, v in texts.items()))
    except (OSError, ValueError):
        # Si falla el segundo archivo, retirar solo cambios propios que sigan intactos.
        guard(req['rama'], req['base'])
        for name in reversed(applied):
            replace_checked(name, texts[name], originals[name])
        raise


def verify(jobkey, reviewed):
    # Solo el supervisor puede invocar este comando. Claude recibe únicamente el veredicto.
    folder = brain.registry() / 'taller' / jobkey
    req, originals, texts = snapshot(folder)
    _, tests, suite = PERFILES[req['perfil']]
    require(reviewed == req['huella'], 'Revisar de nuevo el cambio exacto')
    require(not (folder / 'cerrado').exists() and not (folder / 'resultado').exists())
    with (folder / 'revision').open('x'):
        pass
    # Ejecutar los bytes revisados en otra carpeta, sin importar código ajeno del worktree.
    with tempfile.TemporaryDirectory() as work:
        scripts = Path(work) / 'scripts'
        scripts.mkdir()
        for name in ('brain.py', 'brain_canal.py', 'brain_reservas.py', 'brain_vigila.py', 'brain_terminales.py',
                     'brain_nativo.py', 'brain_ciclo.py', 'brain_mcp.py', tests):
            src = texts[name] if name in texts else brain.git('show', req['base'] + ':scripts/' + name)
            (scripts / name).write_bytes(src.encode())
        result = sp.run([*PY, str(scripts / tests), suite, '-v'], cwd=work, env=canal.environment(),
                        capture_output=True, timeout=35, encoding='utf8', errors='replace')
    print(canal.clean(result.stderr)[-3000:])
    ok = result.returncode == 0 and bool(re.search(r'^Ran [1-9]\d* tests? in ', result.stderr, re.M))
    require(not (folder / 'cerrado').exists() and snapshot(folder) == (req, originals, texts))
    if ok:
        apply_reviewed(folder, req, originals, texts)
    publish(folder / 'resultado', dict(huella=reviewed, ok=ok))
    return ok


def tool(name, desc, *keys):
    return dict(name=name, description=desc, inputSchema=dict(
        type='object', additionalProperties=False, required=list(keys),
        properties={k: dict(type='string') for k in keys}))


TOOLS = [tool('leer', 'Lee las secciones permitidas en JSON. Conserva los escapes Unicode al editar.'),
         tool('editar', 'Una sustitución literal única en seccion codigo o pruebas. Saltos LF.',
              'seccion', 'antes', 'despues'),
         tool('probar', 'Cerrar la edición y pedir la prueba a Codex. Espera al supervisor.')]


def dispatch(job, method, params):
    if method == 'initialize':
        return dict(protocolVersion=params['protocolVersion'], capabilities={'tools': {}},
                    serverInfo=dict(name='f0', version='1'))
    if method == 'tools/list':
        return dict(tools=TOOLS)
    if method == 'ping':
        return {}
    require(method == 'tools/call')
    job.check()
    name, args = params['name'], params.get('arguments', {})
    if name == 'leer' and args == {}:
        # Los clientes pueden recomponer las tildes al copiar un fragmento literal.
        out = json.dumps(job.fragments(), ensure_ascii=True)
    elif name == 'editar' and set(args) == {'seccion', 'antes', 'despues'}:
        job.edit(args['seccion'], args['antes'], args['despues'])
        out = 'Borrador pendiente de revisión'
    elif name == 'probar' and args == {}:
        out = job.request()
    else:
        raise ValueError()
    return dict(content=[dict(type='text', text=out)])


def serve(job):
    require((job.folder / 'inicio').read_text() == job.token)
    with (job.folder / 'servidor').open('x'):
        pass
    for line in sys.stdin.buffer:
        msg = json.loads(line)
        if 'id' not in msg:
            continue
        reply = dict(jsonrpc='2.0', id=msg['id'])
        try:
            reply['result'] = dispatch(job, msg['method'], msg.get('params', {}))
        except (ValueError, KeyError, TypeError, SyntaxError, OSError):
            reply['error'] = dict(code=-32602, message='Revisa el alcance, la coincidencia literal y la sintaxis')
        print(json.dumps(reply), flush=True)


def launch(job):
    with canal.opus_slot("taller") as record:
        return _launch(job, record)


def _launch(job, record):
    exe = shutil.which('claude')
    require(exe, 'Claude Code no disponible')
    config = dict(mcpServers={'f0': dict(command=PY[0], args=[
        *PY[1:], str(Path(__file__).resolve()), '_mcp', json.dumps(job.spec), job.token])})
    # Edición supervisada: siempre Claude Code con Opus explícito, sin alternativa.
    tipo = 'desarrollo' if job.spec['intento'] == 1 else 'correccion'
    cmd = [exe, *canal.claude_options(tipo), '--restricted', '--tools', '', '--strict-mcp-config',
           '--mcp-config', json.dumps(config),
           '--allowedTools', 'mcp__f0__leer,mcp__f0__editar,mcp__f0__probar',
           '--permission-mode', 'dontAsk', '--disable-slash-commands', '--no-session-persistence',
           '--max-turns', '12', '--output-format', 'json', '-p']
    job.folder.parent.mkdir(parents=True, exist_ok=True)
    lock = job.folder.parent / 'activo'
    lock.touch(exist_ok=False)
    try:
        job.check()
        job.folder.mkdir()
        try:
            (job.folder / 'inicio').write_text(job.token)
            env = canal.environment()
            with tempfile.TemporaryDirectory() as work, canal.Proxy(('127.0.0.1', 0), canal.Tunnel) as proxy:
                canal.configure_proxy(proxy, env)
                try:
                    r = sp.run(cmd, input=job.prompt, capture_output=True, timeout=360,
                               cwd=work, env=env, encoding='utf8', errors='replace')
                finally:
                    proxy.shutdown()
                    print('Conexiones a Anthropic', proxy.allowed, 'rechazadas', proxy.denied)
                if canal.quota_error(r.stdout):
                    canal.switch('codex')
                    raise RuntimeError('Límite de Claude. Continúa con Codex.')
                require(proxy.allowed and not proxy.denied and not r.returncode,
                        'Intercambio interrumpido. Revisar la rama local')
                print('Respuesta de Claude (sin autoridad)\n' + canal.clean(canal.opus_result(r.stdout, record))[:1200])
                path = job.folder / 'resultado'
                require(path.is_file() and json.loads(path.read_text())['ok'],
                        'Sin prueba superada. Revisar el borrador local')
        finally:
            (job.folder / 'cerrado').touch()
    finally:
        lock.unlink()


def main():
    if len(sys.argv) == 4 and sys.argv[1] == '_mcp':
        job = Job(json.loads(sys.argv[2]))
        require(job.token == sys.argv[3])
        serve(job)
        return 0
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest='accion', required=True)
    for action in ('preparar', 'estado', 'probar'):
        sub = subs.add_parser(action)
        sub.add_argument('id')
        sub.add_argument('--intento', type=int, default=1)
        if action == 'preparar':
            sub.add_argument('perfil', choices=PERFILES)
            sub.add_argument('codigo', help='inicio:fin en el módulo o - para excluirlo')
            sub.add_argument('pruebas', help='inicio:fin en las pruebas o - para excluirlas')
            sub.add_argument('--enviar', help='Huella exacta de la vista previa autorizada')
        if action == 'probar':
            sub.add_argument('huella', help='Huella revisada por Codex')
    opts = vars(parser.parse_args())
    action = opts.pop('accion')
    jobkey = key(opts['id'], opts['intento'])
    if action == 'preparar':
        send = opts.pop('enviar')
        job = Job(opts)
        if send is None:
            print(json.dumps(job.preview, indent=2, ensure_ascii=False))
            print('Vista previa local. Sin envío. Huella', job.token)
        else:
            require(send == job.token, 'La vista previa cambió')
            launch(job)
    elif action == 'probar':
        return 0 if verify(jobkey, opts['huella']) else 1
    else:
        folder = brain.registry() / 'taller' / jobkey
        require(folder.is_dir(), 'Sin sesión')
        print('Cerrada' if (folder / 'cerrado').exists() else 'Sin cierre registrado')
        if (folder / 'solicitud').exists() and not (folder / 'resultado').exists():
            show_draft(folder)
        for name in ('solicitud', 'resultado'):
            if (folder / name).exists():
                print(name, (folder / name).read_text())
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (ValueError, OSError, TypeError, KeyError, sp.SubprocessError) as err:
        print('Detenido.', err, file=sys.stderr)
        sys.exit(2)
