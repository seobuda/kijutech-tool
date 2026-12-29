#!/usr/bin/env bash
# Pasa la batería completa y el Mapa Visual sobre un commit EXACTO (como deploy.sh) y, si todo va bien, deja una marca con
# su identificador en ~/.kiju-tested/. deploy.sh no repite las pruebas de un commit con marca (3 dic 2026: ahorra ~4 min
# por despliegue). Cualquier cambio es otro commit y otro identificador: sin marca, deploy.sh las pasa igual. La marca
# vale 24 h.
#   bash scripts/test-commit.sh            el commit actual (HEAD)
#   bash scripts/test-commit.sh <commit>   otro commit de este repositorio
set -uo pipefail

cd "$(git rev-parse --show-toplevel)" || exit 2
REV="${1:-HEAD}"
SHA="$(git rev-parse --verify "$REV^{commit}" 2>/dev/null)" || { echo "✗ No encuentro el commit $REV" >&2; exit 2; }
MARKS="$HOME/.kiju-tested"
mkdir -p "$MARKS"
rm -f "$MARKS/$SHA" # si esta pasada falla, no queda una marca anterior
LOG="$(mktemp)"
trap 'rm -f "$LOG"' EXIT

echo "→ Pruebas y Mapa Visual sobre $(git rev-parse --short "$SHA") (contenedor local kijutech_app)"
if ! git archive "$SHA" | docker exec -i kijutech_app sh -c 'D=$(mktemp -d /tmp/kiju-ci.XXXXXX) && tar -x -C "$D" && ln -s /app/node_modules "$D/node_modules" && cd "$D" && node scripts/check-architecture-map.js && NODE_OPTIONS=--max-old-space-size=4096 ./node_modules/.bin/tsc --noEmit --incremental false && ./node_modules/.bin/vitest run' > "$LOG" 2>&1; then
  grep -E 'FAIL|✗|×|Error:|error TS|heap' "$LOG" | head -20 >&2
  echo "✗ Fallan las pruebas o el Mapa Visual (o kijutech_app no está en marcha): sin marca." >&2
  exit 1
fi
grep -E 'Mapa Visual OK|Tests ' "$LOG" | sed 's/^/  /'
date -Is > "$MARKS/$SHA"
echo "✓ Marca guardada: deploy.sh no repetirá las pruebas de $(git rev-parse --short "$SHA")"
