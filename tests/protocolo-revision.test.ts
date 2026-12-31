// Protocolo de revisión (Enric, 22 dic 2026): quien construye nunca se audita a sí mismo y el reparto vive en un solo sitio,
// la tabla «Quién construye y quién revisa» de CLAUDE.md. Aquí se comprueba que los agentes dicen lo mismo que la tabla y que
// el despliegue sigue exigiendo las revisiones. La lógica del control se prueba en scripts/test_brain.py.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

/** Filas de la tabla con agente propio: | `nombre` | Modelo (`identificador`) | `.claude/agents/nombre.md` | cuándo | */
const rows = [...read('CLAUDE.md').matchAll(/^\| `([a-z-]+)` \| [^|]*\(`([^`]+)`\) \| `(\.claude\/agents\/[a-z-]+\.md)` \|/gm)].map(
  ([, name, model, file]) => ({ name, model, file })
);

describe('Protocolo de revisión', () => {
  it('la tabla de CLAUDE.md cubre todos los agentes del proyecto', () => {
    const agents = readdirSync(join(process.cwd(), '.claude', 'agents')).filter((f) => f.endsWith('.md'));
    expect(rows.map((r) => r.file).sort()).toEqual(agents.map((f) => `.claude/agents/${f}`).sort());
  });

  it.each(rows)('$name usa el modelo de la tabla ($model) y nunca el del constructor', ({ name, model, file }) => {
    const head = read(file).match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
    expect(head.match(/^name:\s*(\S+)/m)?.[1]).toBe(name);
    expect(head.match(/^model:\s*(\S+)/m)?.[1]).toBe(model);
    expect(model).not.toMatch(/opus|inherit/i);
  });

  it('el despliegue pasa el control de revisión y el control conoce a los dos revisores', () => {
    expect(read('scripts/deploy.sh')).toContain('scripts/brain.py control "$BASE_SHA" "$MAIN_SHA"');
    expect(read('scripts/brain.py')).toContain('{"validado": "revisor-codigo", "auditado-ux": "auditor-ux"}');
  });
});

describe('tipos: la imagen no mira las pruebas, así que se miran antes de publicar', () => {
  it('las dos puertas comprueban el proyecto entero y solo se excluyen las pruebas', () => {
    expect(readFileSync('scripts/deploy.sh', 'utf8')).toContain('tsc --noEmit --incremental false &&');
    expect(readFileSync('scripts/test-commit.sh', 'utf8')).toContain('tsc --noEmit --incremental false" > "$LOGS/tipos" 2>&1 &\nESPERA=($!)');
    expect(JSON.parse(readFileSync('tsconfig.build.json', 'utf8'))).toEqual({ extends: './tsconfig.json', exclude: ['node_modules', 'tests'] });
  });
  it('la batería por partes no deja marca si falla algo, falta una parte o no hay partes', () => {
    const s = readFileSync('scripts/test-commit.sh', 'utf8');
    const orden = ['rm -f "$MARKS/$SHA"', '[[ "$PARTES" =~ ^[1-9][0-9]?$ ]] || {', 'vitest run --shard=$i/$PARTES" > "$LOGS/parte$i" 2>&1 &\n  ESPERA+=($!)', 'for p in "${ESPERA[@]}"; do wait "$p" || MAL=1; done\n[ "$MAL" = 0 ] || fallo', '= "$PARTES" ] || fallo', 'date -Is > "$MARKS/$SHA"'].map((x) => s.indexOf(x));
    expect(orden).not.toContain(-1);
    expect(orden).toEqual([...orden].sort((a, b) => a - b));
    expect(s.match(/> "\$MARKS\/\$SHA"/g)).toHaveLength(1);
  });
});
