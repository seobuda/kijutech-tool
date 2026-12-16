"""Prueba F1 sobre un commit en Docker local, con esquema y datos ficticios."""
import os
import subprocess as sp
import sys
from uuid import uuid4


def main():
    context = sp.check_output(['docker', 'context', 'show'], text=True).strip()
    host = os.environ.get('DOCKER_HOST')
    if not host:
        host = sp.check_output([
            'docker', 'context', 'inspect', '--format', '{{.Endpoints.docker.Host}}', context,
        ], text=True).strip()
    if not host.startswith(('npipe://', 'unix://')):
        raise SystemExit('La prueba exige Docker local')

    ref = sys.argv[1] if len(sys.argv) > 1 else 'HEAD'
    commit = sp.check_output(
        ['git', 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}'], text=True,
    ).strip()
    name = 'kiju_f1_test_' + uuid4().hex[:12]
    db = ['docker', 'exec', 'kijutech_db']
    sp.run([*db, 'createdb', '-U', 'kijutech', '--template=template0', '--locale=C', name], check=True)
    try:
        with sp.Popen([
            *db, 'pg_dump', '--schema-only', '--no-owner', '--no-privileges', '-U', 'kijutech', '-d', 'kijutech_db',
        ], stdout=sp.PIPE) as dump:
            restore = sp.run([
                'docker', 'exec', '-i', 'kijutech_db', 'psql', '-U', 'kijutech', '-d', name, '-v', 'ON_ERROR_STOP=1', '-q',
            ], stdin=dump.stdout, stdout=sp.DEVNULL)
            dump.stdout.close()
            if dump.wait() or restore.returncode:
                raise SystemExit('No se pudo copiar el esquema a la base ficticia')
        runner = """set -e
D=$(mktemp -d /tmp/kiju-f1-ci.XXXXXX)
trap 'rm -rf "$D"' EXIT
tar -xf - -C "$D"
ln -s /app/node_modules "$D/node_modules"
cd "$D"
export POSTGRES_URL="$(node -e 'const u = new URL(process.env.POSTGRES_URL); u.pathname = "/" + process.env.F1_DB_NAME; process.stdout.write(u.href)')"
node scripts/check-architecture-map.js
./node_modules/.bin/vitest run tests/private-closures.test.ts tests/private-brief.test.ts
NODE_OPTIONS=--max-old-space-size=4096 ./node_modules/.bin/tsc --noEmit --incremental false
"""
        print(f'F1 sobre {commit} · PostgreSQL aislado', flush=True)
        with sp.Popen(['git', 'archive', commit], stdout=sp.PIPE) as files:
            result = sp.run([
                'docker', 'exec', '-i', '-e', 'F1_ISOLATED_DB=1', '-e', 'F1_DB_NAME=' + name,
                'kijutech_app', 'sh', '-c', runner,
            ], stdin=files.stdout)
            files.stdout.close()
            return files.wait() or result.returncode
    finally:
        sp.run([*db, 'dropdb', '-U', 'kijutech', '--if-exists', name], check=True)


if __name__ == '__main__':
    sys.exit(main())
