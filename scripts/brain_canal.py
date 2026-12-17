"""F0. Consultas de texto con los clientes locales, sin cargar el repositorio."""
import os
import json
from datetime import datetime, timezone
from contextlib import contextmanager, nullcontext
import uuid
from pathlib import Path
import select
import re
import shutil
import socket
from socketserver import StreamRequestHandler, ThreadingTCPServer
import subprocess
import tempfile
import threading


class Tunnel(StreamRequestHandler):
    def handle(self):
        self.connection.settimeout(10)
        request = self.rfile.readline(2048).split()
        if len(request) != 3 or request[:2] != [b'CONNECT', b'api.anthropic.com:443']:
            if len(request) > 1 and re.fullmatch(rb'[a-z0-9.-]+:443', request[1]):
                print('Destino bloqueado', request[1].decode())
            self.server.denied += 1
            self.wfile.write(b'HTTP/1.1 403 Forbidden\r\n\r\n')
            return
        for _ in range(64):
            if self.rfile.readline(4096) == b'\r\n':
                break
        else:
            return
        with socket.create_connection(('api.anthropic.com', 443), 12) as remote:
            self.server.allowed += 1
            self.wfile.write(b'HTTP/1.1 200 OK\r\n\r\n')
            peers = [self.connection, remote]
            while ready := select.select(peers, [], [], 90)[0]:
                for src in ready:
                    data = src.recv(65536)
                    if not data:
                        return
                    (remote if src is self.connection else self.connection).sendall(data)


class Proxy(ThreadingTCPServer):
    daemon_threads = True
    allowed = denied = 0

    def handle_error(self, request, client_address):
        print('Conexión interrumpida en el proxy')


def clean(value):
    return ''.join(c for c in value if c.isprintable() or c == '\n').strip()


def environment():
    return {k: v for k, v in os.environ.items() if k.upper() in {
        'SYSTEMROOT', 'WINDIR', 'USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA',
        'TEMP', 'TMP', 'PATH', 'PATHEXT', 'COMSPEC', 'PROGRAMFILES', 'PROGRAMFILES(X86)',
        'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'PROCESSOR_ARCHITECTURE'}}


def configure_proxy(proxy, env):
    url = f'http://127.0.0.1:{proxy.server_address[1]}'
    env.update(HTTPS_PROXY=url, HTTP_PROXY=url, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1',
               DISABLE_TELEMETRY='1', DISABLE_ERROR_REPORTING='1')
    threading.Thread(target=proxy.serve_forever, daemon=True).start()


# MODELOS-001. Codex coordina, encarga y verifica con un perfil ligero. Luna queda solo para
# pruebas sintéticas de comunicación. Codex también implementa y corrige.
CODEX_PROFILES = {
    'sintetico': ('gpt-6-luna', 'low'),
    'estratega': ('gpt-6-astra', 'low'),
}
CODEX_RESPONSIBILITIES = {
    'prueba': 'sintetico',
    'consulta': 'estratega',
    'coordinacion': 'estratega',
    'revision': 'estratega',
}
# Claude Code usa Opus explícito en cada lanzamiento, aunque no exista configuración local.
CLAUDE_MODEL = 'opus'
CLAUDE_TASKS = frozenset({'prueba', 'consulta', 'desarrollo', 'investigacion', 'depuracion', 'correccion'})
HEAVY_TASKS = frozenset({'desarrollo', 'investigacion', 'depuracion', 'correccion'})
TURN_TIMEOUT_SECONDS = 100
MAX_PROMPT_CHARS = 32_000


def codex_options(task):
    # La responsabilidad la fija el llamador local antes de leer el mensaje.
    if task in HEAVY_TASKS:
        task = 'coordinacion'
    model, effort = CODEX_PROFILES[CODEX_RESPONSIBILITIES[task]]
    return ['-m', model, '-c', f'model_reasoning_effort="{effort}"',
            '-c', 'service_tier="default"']


def claude_options(task='consulta'):
    if task not in CLAUDE_TASKS:
        raise KeyError(task)
    return ['--model', CLAUDE_MODEL]


def route(role, task):
    # Una sola ruta por llamada. Sin reintento en el otro cliente ni modelo alternativo.
    if role == 'claude':
        return claude_options(task)
    if role == 'codex':
        return codex_options(task)
    raise ValueError('Cliente desconocido')


USAGE = Path.home() / '.kiju-brain' / 'opus'


# Perfiles versionados. Cada posición representa una fase de esfuerzo comparable.
PROFILES = {'codex': ('codex',), 'claude': ('claude',), '50-50': ('codex', 'claude')}


def assigned(profile, phase):
    if type(phase) is not int or phase < 1:
        raise ValueError('Fase no válida')
    cycle = PROFILES[profile]
    return cycle[(phase - 1) % len(cycle)]


def opus_allowed(profile, purpose, phase):
    if profile == 'claude':
        return True
    return (profile == '50-50' and purpose == 'desarrollo' and phase is not None
            and assigned(profile, phase) == 'claude')


def mode():
    try:
        value = (USAGE / 'modo').read_text(encoding='ascii').strip()
    except (OSError, UnicodeError):
        return 'codex'
    return value if value in PROFILES else 'codex'


def switch(value):
    if value not in PROFILES:
        raise ValueError('Modo desconocido')
    USAGE.mkdir(parents=True, exist_ok=True)
    tmp = USAGE / uuid.uuid4().hex
    try:
        tmp.write_text(value, encoding='ascii')
        tmp.replace(USAGE / 'modo')
    finally:
        tmp.unlink(missing_ok=True)


def quota_error(raw):
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        return False
    if not isinstance(data, dict) or data.get('is_error') is not True:
        return False
    return (data.get('api_error_status') == 429 or data.get('error') == 'rate_limit' or
            data.get('subtype') in ('rate_limit_error', 'usage_limit_reached') or
            str(data.get('result', '')).lower().startswith(("you've hit your limit", "you’ve hit your limit",
                                                            'weekly limit reached', 'session limit reached')))


def take_case():
    return os.environ.pop('BRAIN_OPUS_CASE', '')


@contextmanager
def opus_slot(purpose, phase=None):
    # Se exige un ID de incidencia explícito. Nunca lo deducimos de mensajes.
    profile = mode()
    if not opus_allowed(profile, purpose, phase):
        raise RuntimeError('Claude desactivado. Codex tiene el relevo.')
    key = take_case() or ({'sala': 'SALA-LOCAL', 'taller': 'TALLER-LOCAL'}.get(purpose, ''))
    if not re.fullmatch(r'[A-Z][A-Z0-9-]{1,39}', key):
        raise RuntimeError('Claude desactivado por defecto. Continúa con Codex. Falta un bloqueo identificado.')
    USAGE.mkdir(parents=True, exist_ok=True)
    lock = USAGE / 'activo'
    try:
        lock.mkdir()
    except FileExistsError:
        raise RuntimeError('Opus ocupado. Comprueba el proceso registrado antes de recuperar un cierre anómalo.')
    record = dict(case=key, purpose=purpose, profile=profile, phase=phase, pid=os.getpid(), tokens=None)
    def log(event):
        with (USAGE / 'uso.jsonl').open('a', encoding='utf8') as f:
            print(json.dumps(dict(record, event=event, at=datetime.now(timezone.utc).isoformat())), file=f)
    try:
        if mode() != profile:
            raise RuntimeError('Codex tiene el relevo')
        log('inicio')
        try:
            yield record
        except BaseException:
            log('interrumpido')
            raise
        else:
            log('fin')
    finally:
        lock.rmdir()


def opus_result(raw, record):
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise RuntimeError('Formato de respuesta inesperado')
    usage = data.get('usage')
    if isinstance(usage, dict):
        record['tokens'] = {k: usage[k] for k in ('input_tokens', 'output_tokens',
                            'cache_creation_input_tokens', 'cache_read_input_tokens')
                            if type(usage.get(k)) is int and usage[k] >= 0} or None
    if data.get('is_error') or not isinstance(data.get('result'), str):
        raise RuntimeError('Sin respuesta válida de Claude')
    return data['result']


def ask(role, prompt, *, task='consulta', phase=None):
    route(role, task)
    with opus_slot(task, phase) if role == 'claude' else nullcontext() as record:
        return _ask(role, prompt, task=task, record=record)


def _ask(role, prompt, *, task, record):
    if role not in ('claude', 'codex'):
        raise ValueError('Cliente desconocido')
    if not prompt.strip() or len(prompt) > MAX_PROMPT_CHARS:
        raise ValueError('Encargo vacío o demasiado largo')
    options = route(role, task)
    exe = shutil.which(role)
    if not exe:
        raise RuntimeError(f'No se encuentra {role} en PATH')
    env = environment()
    with tempfile.TemporaryDirectory() as work, Proxy(('127.0.0.1', 0), Tunnel) as proxy:
        output = Path(work) / 'respuesta.txt'
        if role == 'claude':
            folder = USAGE / ('caso-' + record['case'])
            folder.mkdir(exist_ok=True)
            work = str(folder)
            marker = folder / 'session'
            if marker.exists():
                session = ['--resume', str(uuid.UUID(marker.read_text()))]
            else:
                session = ['--session-id', str(uuid.uuid4())]
            configure_proxy(proxy, env)
            cmd = [exe, *options, '--safe-mode', '--tools', '', '--strict-mcp-config',
                   *session, '--output-format', 'json', '--disable-slash-commands', '-p']
        else:
            cmd = [exe, *options, '-a', 'never', 'exec', '--ignore-user-config', '--ephemeral',
                   '--skip-git-repo-check', '--sandbox', 'read-only', '--disable', 'shell_tool',
                   '-o', str(output), '-']
        try:
            result = subprocess.run(cmd, input=prompt, text=True, encoding='utf8', errors='replace',
                                    capture_output=True, env=env, cwd=work, timeout=TURN_TIMEOUT_SECONDS)
        finally:
            if role == 'claude':
                proxy.shutdown()
                print(f'Proxy de Claude · conexiones a Anthropic {proxy.allowed} · rechazos o errores {proxy.denied}')
        if role == 'claude' and quota_error(result.stdout):
            switch('codex')
            raise RuntimeError('Límite de Claude. Continúa con Codex sin reintentar.')
        if result.returncode:
            raise RuntimeError(f'{role} terminó con código {result.returncode}. Comprueba acceso y sesión.')
        if role == 'claude' and (not proxy.allowed or proxy.denied):
            raise RuntimeError('No se pudo verificar el recorrido del proxy. Intercambio detenido.')
        if role == 'claude':
            answer = clean(opus_result(result.stdout, record))
            if session[0] == '--session-id':
                marker.write_text(session[1])
        else:
            answer = clean(output.read_text(encoding='utf8'))
        if not answer or len(answer) > (32000 if role == 'claude' and task in HEAVY_TASKS else 4000):
            raise RuntimeError('Respuesta vacía o demasiado larga. Intercambio detenido.')
        return answer
