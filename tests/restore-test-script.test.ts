// Prueba mensual de restauración (scripts/restore-test.sh, cron del servidor el día 1 a las 04:00): guarda que no vuelvan
// los tres fallos que tuvo (10 dic 2026, bloque F). El script corre en el servidor con Docker y no se puede ejecutar en
// las pruebas; aquí se comprueba su texto:
//  1. 1 dic: restauró antes de que existiera la base («database "kijutech_db" does not exist»). pg_isready no basta: la
//     imagen arranca primero un servidor temporal solo por socket. Hay que esperar a un `SELECT 1` por TCP.
//  2. 3 dic: marcó «fallo» por las tablas de una migración desplegada después de la copia de las 03:00.
//  3. 3 dic: marcó «fallo» por las particiones mensuales de Search Console que crea la app (no las migraciones).
// Y lo que no puede perder: PostgreSQL desechable sin red, revisar los errores de psql, y anotar el resultado para Salud.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const script = readFileSync(join(process.cwd(), 'scripts', 'restore-test.sh'), 'utf8');
const runNow = readFileSync(join(process.cwd(), 'scripts', 'run-restore-test.sh'), 'utf8');

describe('prueba de restauración: el script no vuelve a los fallos de diciembre', () => {
  it('restaura en un PostgreSQL desechable, sin red, de la misma imagen que producción, y lo borra al salir', () => {
    expect(script).toMatch(/docker run -d --name "\$NAME" --network none [^\n]*pgvector\/pgvector:pg16/);
    expect(script).toContain('trap cleanup EXIT');
    const compose = readFileSync(join(process.cwd(), 'docker-compose.prod.yml'), 'utf8');
    expect(compose).toContain('image: pgvector/pgvector:pg16');
  });

  it('1 dic: espera a que la base acepte una consulta por TCP antes de restaurar (no a pg_isready)', () => {
    const wait = script.indexOf("psql -h 127.0.0.1 -U kijutech -d kijutech_db -tAc 'SELECT 1'");
    const restore = script.indexOf('zcat "$LATEST" | docker exec -i "$NAME" psql');
    expect(wait).toBeGreaterThan(0);
    expect(restore).toBeGreaterThan(wait);
    expect(script).not.toMatch(/^\s*[^#\n]*pg_isready/m);
    expect(script).toContain('[[ "$READY" == 1 ]] ||');
  });

  it('revisa los errores de psql (ON_ERROR_STOP=0 sigue tras un error) y solo tolera «ya existe»', () => {
    expect(script).toContain('-v ON_ERROR_STOP=0');
    expect(script).toMatch(/grep -E '\^\(psql:\.\*\)\?ERROR' \/tmp\/restore-test\.err \| grep -viE 'already exists\|ya existe'/);
  });

  it('3 dic: las tablas de migraciones posteriores a la copia y las particiones de Search Console no son un fallo', () => {
    expect(script).toContain("table_name !~ '^gsc_daily_y[0-9]{4}m[0-9]{2}$'");
    expect(script).toContain('SELECT count(*) FROM drizzle.__drizzle_migrations');
    expect(script).toMatch(/T_TEST < T_LIVE && M_TEST < M_LIVE/);
    // Como mucho una partición menos (un mes nuevo tras la copia); más diferencia es una copia rota.
    expect(script).toMatch(/P_TEST > P_LIVE \|\| P_LIVE - P_TEST > 1/);
  });

  it('anota el resultado donde lo lee Salud (ops_settings: restore_test_at y restore_test_result «ok|…» o «fallo|…»)', () => {
    expect(script).toContain("'restore_test_at'");
    expect(script).toContain("'restore_test_result', '$1|$detail'");
    expect(script).toMatch(/record ok "/);
    const health = readFileSync(join(process.cwd(), 'lib', 'operaciones', 'health.ts'), 'utf8');
    expect(health).toContain("'restore_test_at', 'restore_test_result'");
    expect(health).toContain("ok: restoreStatus === 'ok'");
  });

  it('se puede lanzar a mano en el servidor con el mismo script que el cron', () => {
    expect(runNow).toContain('/opt/kijutech/scripts/restore-test.sh >> /opt/kijutech/backups/restore-test.log');
  });
});
