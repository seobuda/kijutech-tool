#!/usr/bin/env bash
# Deja en dist/ el zip del plugin y version.json. El zip es reproducible: mismo código, mismos bytes, mismo sha256.
#   bash tools/empaquetar.sh                       → sin firmar (ninguna web lo aceptará como actualización)
#   KIJU_FIRMA=C:/ruta/semilla.txt bash tools/empaquetar.sh   → firmado (ver tools/firmar.php)
set -euo pipefail
export MSYS_NO_PATHCONV=1
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
case "$(uname -s)" in MINGW*|MSYS*) RAIZ="$(cygpath -m "$RAIZ")";; esac
SALIDA="${KIJU_SALIDA:-$RAIZ/dist}"
for v in 7.4 8.3; do
  docker run --rm -v "$RAIZ/kijutech-connector:/p:ro" "php:$v-cli-alpine" sh -c 'for f in $(find /p -name "*.php"); do php -l "$f" >/dev/null || exit 1; done'
done
python -I -X utf8 - "$RAIZ/kijutech-connector" "$SALIDA" <<'PY'
import hashlib, json, pathlib, re, sys, time, zipfile
origen, salida = map(pathlib.Path, sys.argv[1:])
principal = (origen / 'kijutech-connector.php').read_text('utf8')
dato = lambda n: re.search(rf'^ \* {n}:\s*(\S+)', principal, re.M).group(1)
version = dato('Version')
if f"define( 'KIJU_CONNECTOR_VERSION', '{version}' )" not in principal:
    sys.exit('La versión de la cabecera y la de la constante no coinciden.')
salida.mkdir(parents=True, exist_ok=True)
zip_ = salida / 'kijutech-connector.zip'
with zipfile.ZipFile(zip_, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for f in sorted(p for p in origen.rglob('*') if p.is_file()):
        ruta = f.relative_to(origen)
        if ruta.parts[0] == 'tests' or any(x.startswith('.') for x in ruta.parts):
            continue
        i = zipfile.ZipInfo('kijutech-connector/' + ruta.as_posix(), (2026, 1, 1, 0, 0, 0))
        i.compress_type, i.external_attr, i.create_system = zipfile.ZIP_DEFLATED, 0o644 << 16, 3
        z.writestr(i, f.read_bytes().replace(b'\r\n', b'\n'), compresslevel=9)
sha = hashlib.sha256(zip_.read_bytes()).hexdigest()
m = {'version': version, 'sha256': sha, 'firma': '', 'requiere_wp': dato('Requires at least'), 'requiere_php': dato('Requires PHP'), 'fecha': time.strftime('%Y-%m-%d')}
(salida / 'version.json').write_text(json.dumps(m, indent=2) + '\n', 'utf8')
print(f'{zip_}  versión {version}  sha256 {sha}')
PY
if [ -n "${KIJU_FIRMA:-}" ]; then
  FIRMA="$KIJU_FIRMA"; case "$(uname -s)" in MINGW*|MSYS*) FIRMA="$(cygpath -m "$KIJU_FIRMA")";; esac
  docker run --rm --network none -v "$SALIDA:/dist" -v "$RAIZ:/repo:ro" -v "$FIRMA:/semilla:ro" -e KIJU_FIRMA=/semilla -e KIJU_CLAVES="${KIJU_CLAVES:-}" \
    php:8.3-cli-alpine php /repo/tools/firmar.php /dist
else
  echo 'SIN FIRMAR: pon KIJU_FIRMA=<archivo con la semilla> para firmarlo.'
fi
