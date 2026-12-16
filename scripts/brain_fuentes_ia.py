"""Comprueba novedades y precios publicados una vez al día por fuente."""
import argparse
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import tempfile
from urllib.request import build_opener, HTTPRedirectHandler, Request
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

SOURCES = {
    'openai-novedades': ('https://developers.openai.com/api/docs/changelog.md', '## '),
    'openai-precios-api': ('https://developers.openai.com/api/docs/pricing.md', '| Model |'),
    'claude-code-novedades': ('https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md', '## '),
    'anthropic-novedades': ('https://platform.claude.com/docs/en/release-notes/overview.md', '### '),
    'anthropic-precios-api': ('https://platform.claude.com/docs/en/about-claude/pricing.md', '| Model |'),
}
MAX_BYTES = 3_000_000


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def fetch(url):
    request = Request(url, headers={'User-Agent': 'Brain-Fuentes/1.0',
                                    'Accept': 'text/markdown, text/plain'})
    with build_opener(NoRedirect()).open(request, timeout=15) as response:
        body = response.read(MAX_BYTES + 1)
    if len(body) > MAX_BYTES:
        raise ValueError('Documento demasiado grande')
    return body.decode('utf-8-sig')


def compare(state, day, read=fetch, *, force=False):
    for name, (url, marker) in SOURCES.items():
        previous = state.get(name, {})
        if not force and day in (previous.get('fecha'), previous.get('fallo')):
            continue
        try:
            lines = [line.strip() for line in read(url).splitlines() if line.strip()]
            if not any(line.startswith(marker) for line in lines):
                raise ValueError('Formato inesperado')
            digest = hashlib.sha256('\n'.join(lines).encode('utf-8')).hexdigest()
        except (OSError, ValueError):
            state[name] = {**previous, 'fallo': day}
            if previous.get('fallo') != day:
                yield name, 'Fuente no disponible. Se conserva la última referencia.'
            continue
        history = previous.get('historial', [])
        changed = digest != previous.get('huella')
        if changed:
            history = [*history, {'fecha': day, 'huella': digest}][-90:]
        state[name] = {'fecha': day, 'huella': digest, 'historial': history}
        if changed:
            yield name, ('Revisar el cambio antes de recomendar ajustes.' if previous.get('huella')
                         else 'Referencia inicial guardada.')


def save(path, state):
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent,
                                     delete=False) as handle:
        temp = Path(handle.name)
        try:
            json.dump(state, handle, ensure_ascii=False, indent=2)
            handle.close()
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description='Compara fuentes oficiales sin invocar modelos.')
    parser.add_argument('--estado', type=Path, required=True, help='Archivo local de referencias.')
    parser.add_argument('--fecha', type=lambda value: datetime.strptime(value, '%Y-%m-%d').date(),
                        help='Fecha de Madrid si el equipo carece de datos de zona horaria IANA.')
    parser.add_argument('--forzar', action='store_true', help='Volver a consultar hoy.')
    args = parser.parse_args()
    try:
        day = args.fecha or datetime.now(ZoneInfo('Europe/Madrid')).date()
    except ZoneInfoNotFoundError:
        parser.error('Faltan datos de zona horaria de Madrid. Indica --fecha AAAA-MM-DD.')
    try:
        state = json.loads(args.estado.read_text(encoding='utf-8'))
    except FileNotFoundError:
        state = {}
    before = json.dumps(state)
    for name, status in compare(state, day.isoformat(), force=args.forzar):
        print(f'{name} · {status} {SOURCES[name][0]}')
    if json.dumps(state) != before:
        save(args.estado, state)


if __name__ == '__main__':
    main()
