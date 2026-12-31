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
# 31 dic 2026: la batería va en PARTES a la vez. Dentro de cada parte las pruebas siguen de una en una, y cada parte tiene su
# copia de la base local, así que no se pisan. Con PARTES=1 va como antes, sobre la propia base.
CPUS="$(docker exec kijutech_app nproc 2>/dev/null || echo 1)"
PARTES="${PARTES:-$((CPUS > 5 ? 4 : CPUS > 3 ? 2 : 1))}"
[[ "$PARTES" =~ ^[1-9][0-9]?$ ]] || { echo "✗ PARTES tiene que ser un número, de 1 en adelante." >&2; exit 2; }
ID="$$"
BASE="kiju_ci_${ID}" # solo se crean y se borran bases con este nombre
LOGS="$(mktemp -d)"
en_app() { MSYS_NO_PATHCONV=1 docker exec -i kijutech_app sh -c "$1"; }
limpiar() {
  en_app "rm -rf /tmp/kiju-ci.$ID" >/dev/null 2>&1
  [ "$PARTES" -gt 1 ] && for i in $(seq 1 "$PARTES"); do docker exec kijutech_db dropdb -U kijutech --if-exists --force "${BASE}_$i" >/dev/null 2>&1; done
  docker exec kijutech_db sh -c "rm -f /tmp/$BASE" >/dev/null 2>&1
  rm -rf "$LOGS"
}
trap limpiar EXIT
fallo() {
  # Primero lo que falla; los «Error:» sueltos pueden ser de pruebas que simulan fallos.
  { cat "$LOGS"/* | sed 's/\x1b\[[0-9;]*m//g' | grep -E '^ *FAIL |✗|error TS|heap' | sort -u | head -20; tail -qn 3 "$LOGS/mapa"; } >&2 2>/dev/null
  echo "✗ Fallan las pruebas o el Mapa Visual (o kijutech_app no está en marcha): sin marca." >&2
  exit 1
}

echo "→ Pruebas y Mapa Visual sobre $(git rev-parse --short "$SHA") (contenedor local kijutech_app, $PARTES a la vez)"
git archive "$SHA" | en_app "mkdir /tmp/kiju-ci.$ID && tar -x -C /tmp/kiju-ci.$ID && ln -s /app/node_modules /tmp/kiju-ci.$ID/node_modules && cd /tmp/kiju-ci.$ID && node scripts/check-architecture-map.js" > "$LOGS/mapa" 2>&1 || fallo
if [ "$PARTES" -gt 1 ]; then
  # La primera copia sale de la base en uso; las demás, de la primera.
  docker exec kijutech_db sh -c "set -e; createdb -U kijutech -T template0 ${BASE}_1; pg_dump -U kijutech -Fc -Z0 -f /tmp/$BASE kijutech_db; pg_restore -U kijutech --exit-on-error -j 4 -d ${BASE}_1 /tmp/$BASE; rm /tmp/$BASE; for i in \$(seq 2 $PARTES); do createdb -U kijutech -T ${BASE}_1 ${BASE}_\$i; done" > "$LOGS/copias" 2>&1 || { tail -3 "$LOGS/copias" >&2; fallo; }
fi
en_app "cd /tmp/kiju-ci.$ID && NODE_OPTIONS=--max-old-space-size=4096 ./node_modules/.bin/tsc --noEmit --incremental false" > "$LOGS/tipos" 2>&1 &
ESPERA=($!)
for i in $(seq 1 "$PARTES"); do
  URL='' ; [ "$PARTES" -gt 1 ] && URL="export POSTGRES_URL=\$(echo \"\$POSTGRES_URL\" | sed -E 's#/kijutech_db(\\?|\$)#/${BASE}_$i\\1#'); case \"\$POSTGRES_URL\" in *${BASE}_$i*) ;; *) echo 'Error: la parte no usa su copia'; exit 1;; esac;"
  en_app "$URL cd /tmp/kiju-ci.$ID && ./node_modules/.bin/vitest run --shard=$i/$PARTES" > "$LOGS/parte$i" 2>&1 &
  ESPERA+=($!)
done
MAL=0
for p in "${ESPERA[@]}"; do wait "$p" || MAL=1; done
[ "$MAL" = 0 ] || fallo
# Una parte sin resumen no cuenta como pasada.
[ "$(cat "$LOGS"/parte* | sed 's/\x1b\[[0-9;]*m//g' | grep -cE '^ *Tests .* passed')" = "$PARTES" ] || fallo
grep -hE 'Mapa Visual OK' "$LOGS/mapa" | sed 's/^/  /'
cat "$LOGS"/parte* | sed 's/\x1b\[[0-9;]*m//g' | awk '/^ *Tests /{for(i=2;i<=NF;i++){if($i ~ /^passed/)p+=$(i-1); if($i ~ /^skipped/)s+=$(i-1)}} END{print "  Pruebas: " p " bien, " s " omitidas"}'
date -Is > "$MARKS/$SHA"
echo "✓ Marca guardada: deploy.sh no repetirá las pruebas de $(git rev-parse --short "$SHA")"
