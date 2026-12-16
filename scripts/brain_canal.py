"""F0. Consultas de texto con los clientes locales, sin cargar el repositorio."""
import os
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


CODEX_PROFILES = {
    'economico': ('gpt-6-luna', 'low'),
    'habitual': ('gpt-6.2-sol', 'low'),
    'profundo': ('gpt-6.2-sol', 'medium'),
}
CODEX_RESPONSIBILITIES = {
    'prueba': 'economico',
    'consulta': 'habitual',
    'desarrollo': 'habitual',
    'depuracion': 'profundo',
    'revision': 'profundo',
}
TURN_TIMEOUT_SECONDS = 100
MAX_PROMPT_CHARS = 32_000


def codex_options(task):
    # La responsabilidad la fija el llamador local antes de leer el mensaje.
    model, effort = CODEX_PROFILES[CODEX_RESPONSIBILITIES[task]]
    return ['-m', model, '-c', f'model_reasoning_effort="{effort}"',
            '-c', 'service_tier="default"']


def ask(role, prompt, *, task='consulta'):
    if role not in ('claude', 'codex'):
        raise ValueError('Cliente desconocido')
    if not prompt.strip() or len(prompt) > MAX_PROMPT_CHARS:
        raise ValueError('Encargo vacío o demasiado largo')
    options = codex_options(task)
    exe = shutil.which(role)
    if not exe:
        raise RuntimeError(f'No se encuentra {role} en PATH')
    env = environment()
    with tempfile.TemporaryDirectory() as work, Proxy(('127.0.0.1', 0), Tunnel) as proxy:
        output = Path(work) / 'respuesta.txt'
        if role == 'claude':
            configure_proxy(proxy, env)
            cmd = [exe, '--safe-mode', '--tools', '', '--strict-mcp-config',
                   '--no-session-persistence', '--disable-slash-commands', '-p']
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
        if result.returncode:
            raise RuntimeError(f'{role} terminó con código {result.returncode}. Comprueba acceso y sesión.')
        if role == 'claude' and (not proxy.allowed or proxy.denied):
            raise RuntimeError('No se pudo verificar el recorrido del proxy. Intercambio detenido.')
        answer = clean(result.stdout if role == 'claude' else output.read_text(encoding='utf8'))
        if not answer or len(answer) > 4000:
            raise RuntimeError('Respuesta vacía o demasiado larga. Intercambio detenido.')
        return answer
