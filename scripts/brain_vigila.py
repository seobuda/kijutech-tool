"""Vigilancia local de Git y de la bandeja. Nunca invoca un modelo."""
import json
from pathlib import Path
import re
import sys
import subprocess
import threading

sys.path.insert(0, str(Path(__file__).resolve().parent))
import brain


def inbox(directory):
    states = {}
    if not directory.exists():
        return states
    for path in directory.iterdir():
        if not path.name.endswith(('.pedido.json', '.respuesta.json')):
            continue
        match = re.fullmatch(r'([A-Z][A-Z0-9-]{1,39})-(\d{3})\.(pedido|respuesta)\.json', path.name)
        if not match or path.is_symlink() or path.stat().st_size > 100000:
            raise ValueError('Registro no reconocido')
        key, attempt, kind = match.groups()
        def unique(pairs):
            if len({k for k, _ in pairs}) != len(pairs):
                raise ValueError('Clave duplicada')
            return dict(pairs)
        try:
            row = json.loads(path.read_text(encoding='utf8'), object_pairs_hook=unique)
        except RecursionError:
            raise ValueError('JSON demasiado profundo') from None
        except ValueError:
            raise ValueError('JSON inválido') from None
        if not isinstance(row, dict):
            raise ValueError('Registro inválido')
        if kind == 'pedido' and row.get('tipo') not in ('consulta', 'desarrollo', 'correccion'):
            raise ValueError('Tipo inválido')
        if (row['id'] != key or type(row['intento']) is not int
                or row['intento'] != int(attempt) or not int(attempt)
                or not re.fullmatch('[a-f0-9]{40}', row['base'])):
            raise ValueError('Identidad inválida')
        states.setdefault(f'{key}-{attempt}', {})[kind] = row
    result = {}
    for name, pair in states.items():
        task = pair['pedido']
        base = task['base']
        label = f'Pendiente · base {base[:10]}'
        if 'respuesta' in pair:
            reply = pair['respuesta']
            target = reply['objetivo']
            if (reply['base'] != base or not re.fullmatch('[a-f0-9]{40}', target)
                    or (task['tipo'] == 'consulta' and target != base)
                    or not brain.ancestor(base, target)):
                raise ValueError('Respuesta sobre otra versión')
            label = f'Respuesta {target[:10]} · sin validar'
        result[name] = label
    return result


def snapshot():
    rows = {}
    for index, block in enumerate(brain.git('worktree', 'list', '--porcelain', '-z').split('\0\0')):
        fields = dict(line.split(' ', 1) for line in block.split('\0') if ' ' in line)
        if 'HEAD' not in fields:
            continue
        branch = fields.get('branch', '').removeprefix('refs/heads/') or 'HEAD separado'
        if index == 0:
            rows['Principal'] = (branch, fields['HEAD'])
        if Path(fields['worktree']) == brain.ROOT:
            rows['F0'] = (branch, fields['HEAD'])
    if 'F0' not in rows or 'Principal' not in rows:
        raise ValueError('Falta una copia')
    rows['Integración'] = ('main', brain.sha('main'))
    return rows, inbox(brain.registry() / 'encargos')


def changes(previous, current):
    before, old_tasks = previous or ({}, {})
    rows, tasks = current
    messages = []
    for label, (branch, sha) in rows.items():
        old = before.get(label)
        if old == (branch, sha):
            continue
        text = f'{label} · {branch} · {sha[:10]}'
        if old:
            if old[0] != branch:
                text += ' · cambio de rama, nueva referencia'
            elif not brain.ancestor(old[1], sha):
                text += ' · historial divergente, revisar manualmente'
            else:
                files = brain.paths(old[1], sha)
                text += (f' · desde {old[1][:10]} · {len(files)} archivos · '
                         f'riesgo mínimo {brain.risk(files)} · pendiente de revisión')
        messages.append(text)
    for name in sorted(set(old_tasks) | set(tasks)):
        if old_tasks.get(name) != tasks.get(name):
            messages.append(f'{name} · ' + tasks.get(name, 'ya no figura en la bandeja'))
    return messages


def watch(stop, notify, interval=15):
    previous = None
    failed = False
    while not stop.is_set():
        try:
            current = snapshot()
            messages = changes(previous, current)
            if failed:
                messages.insert(0, 'Vigilancia recuperada')
            if messages:
                notify('\n'.join(messages))
            previous, failed = current, False
        except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError):
            if not failed:
                notify('Sin cobertura · Git o bandeja inaccesible o inconsistente. Reintentando.')
            failed = True
        stop.wait(interval)


if __name__ == '__main__':
    if sys.argv[1:] == ['--vigilar']:
        watch(threading.Event(), lambda text: print(text, flush=True))
    else:
        print('\n'.join(changes(None, snapshot())))
