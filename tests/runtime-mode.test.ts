import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';

import { backgroundWorkers } from '../lib/core/runtime-mode';

type Env = Record<string, string | undefined>;

// Valores ficticios: este archivo no abre conexiones de red ni de base de datos.
const SECRET = 'clave-ficticia-no-filtrar';
const DB = 'brain_ads_v2_preview_navegador_1';
const VALID_POSTGRES_URL = `postgres://preview:${SECRET}@postgres-preview:5432/${DB}`;
const VALID_BASE_URL = 'http://127.0.0.1:3100';

function previewEnv(overrides: Env = {}): Env {
  return {
    BRAIN_ISOLATED_PREVIEW: '1',
    NODE_ENV: 'development',
    POSTGRES_URL: VALID_POSTGRES_URL,
    BASE_URL: VALID_BASE_URL,
    ...overrides,
  };
}

function captureError(env: Env): Error {
  let result: unknown;
  try {
    result = backgroundWorkers(env);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    return error as Error;
  }
  throw new Error(`Se esperaba un bloqueo y se obtuvo ${JSON.stringify(result)}`);
}

function expectBlockedWithoutLeaks(env: Env): void {
  const error = captureError(env);
  expect(error.message.trim()).not.toBe('');

  // inspect incluye también cause y propiedades propias, como input en ERR_INVALID_URL.
  const exposed = `${String(error)}\n${inspect(error, { depth: 10, showHidden: true })}`;
  expect(exposed).not.toContain(SECRET);
  for (const url of [env.POSTGRES_URL, env.BASE_URL]) {
    if (url) expect(exposed).not.toContain(url);
  }
}

describe('backgroundWorkers sin vista previa aislada', () => {
  it.each([
    { role: 'web', telegram: true, queue: false },
    { role: 'worker', telegram: false, queue: true },
    { role: undefined, telegram: true, queue: true },
    { role: 'desconocido', telegram: true, queue: true },
  ])('conserva el modo existente con APP_ROLE=$role', ({ role, telegram, queue }) => {
    expect(backgroundWorkers({ APP_ROLE: role })).toEqual({
      telegram,
      queue,
      preview: false,
    });
  });

  it('trata el flag undefined como ausente', () => {
    expect(
      backgroundWorkers({ BRAIN_ISOLATED_PREVIEW: undefined, APP_ROLE: 'web' }),
    ).toEqual({ telegram: true, queue: false, preview: false });
  });

  it('no aplica las restricciones de la vista previa al entorno habitual', () => {
    expect(
      backgroundWorkers({
        APP_ROLE: 'worker',
        NODE_ENV: 'production',
        POSTGRES_URL: `postgres://app:${SECRET}@db.example.invalid:6543/app?sslmode=require`,
        BASE_URL: 'https://brain.example.invalid',
      }),
    ).toEqual({ telegram: false, queue: true, preview: false });
  });
});

describe('backgroundWorkers con vista previa aislada válida', () => {
  it.each([undefined, 'web', 'worker', 'desconocido'])(
    'omite Telegram y cola con APP_ROLE=%s',
    (role) => {
      expect(backgroundWorkers(previewEnv({ APP_ROLE: role }))).toEqual({
        telegram: false,
        queue: false,
        preview: true,
      });
    },
  );

  it.each([
    ['protocolo postgres con puerto', { POSTGRES_URL: VALID_POSTGRES_URL }],
    [
      'protocolo postgresql',
      { POSTGRES_URL: `postgresql://preview:${SECRET}@postgres-preview:5432/${DB}` },
    ],
    [
      'puerto de base de datos omitido',
      { POSTGRES_URL: `postgres://preview:${SECRET}@postgres-preview/${DB}` },
    ],
    ['BASE_URL con barra final', { BASE_URL: 'http://127.0.0.1:3100/' }],
  ] satisfies Array<[string, Env]>)('acepta %s', (_name, overrides) => {
    expect(backgroundWorkers(previewEnv(overrides))).toEqual({
      telegram: false,
      queue: false,
      preview: true,
    });
  });
});

describe('backgroundWorkers bloquea una vista previa mal configurada', () => {
  it.each(['0', '', 'true', 'false', ' 1', '1 ', '01'])(
    'rechaza el valor de flag %j aunque el resto sea válido',
    (flag) => {
      expectBlockedWithoutLeaks(previewEnv({ BRAIN_ISOLATED_PREVIEW: flag }));
    },
  );

  it('rechaza un flag inválido también sin más configuración', () => {
    expectBlockedWithoutLeaks({ BRAIN_ISOLATED_PREVIEW: '0' });
  });

  it.each(['production', 'test', '', undefined])('rechaza NODE_ENV=%s', (nodeEnv) => {
    expectBlockedWithoutLeaks(previewEnv({ NODE_ENV: nodeEnv }));
  });

  it.each([
    ['ausente', undefined],
    ['vacía', ''],
    ['malformada sin protocolo', `preview:${SECRET}@postgres-preview/${DB}`],
    ['malformada con puerto no numérico', `postgres://preview:${SECRET}@postgres-preview:abc/${DB}`],
    ['malformada con host IPv6 incompleto', `postgres://preview:${SECRET}@[::1/${DB}`],
    ['de otro protocolo', `http://preview:${SECRET}@postgres-preview:5432/${DB}`],
    ['con host externo', `postgres://preview:${SECRET}@db.example.invalid:5432/${DB}`],
    ['con localhost', `postgres://preview:${SECRET}@localhost:5432/${DB}`],
    ['con sufijo de host engañoso', `postgres://preview:${SECRET}@postgres-preview.example.invalid/${DB}`],
    ['con prefijo de host engañoso', `postgres://preview:${SECRET}@real-postgres-preview/${DB}`],
    ['con el host esperado como usuario', `postgres://postgres-preview:${SECRET}@db.example.invalid/${DB}`],
    ['con puerto ajeno', `postgres://preview:${SECRET}@postgres-preview:5433/${DB}`],
    ['sin base de datos', `postgres://preview:${SECRET}@postgres-preview:5432`],
    ['con base de datos real', `postgres://preview:${SECRET}@postgres-preview:5432/brain_ads`],
    ['con sufijo de base vacío', `postgres://preview:${SECRET}@postgres-preview/brain_ads_v2_preview_`],
    ['con prefijo añadido a la base', `postgres://preview:${SECRET}@postgres-preview/x_${DB}`],
    ['con mayúsculas en la base', `postgres://preview:${SECRET}@postgres-preview/brain_ads_v2_preview_ABC`],
    ['con guion en la base', `postgres://preview:${SECRET}@postgres-preview/brain_ads_v2_preview_a-b`],
    ['con una ruta adicional', `postgres://preview:${SECRET}@postgres-preview/${DB}/otra`],
    ['con host alternativo en la consulta', `${VALID_POSTGRES_URL}?host=db.example.invalid`],
    ['con fragmento', `${VALID_POSTGRES_URL}#fragmento`],
  ])('rechaza POSTGRES_URL %s sin exponer datos', (_name, postgresUrl) => {
    expectBlockedWithoutLeaks(previewEnv({ POSTGRES_URL: postgresUrl }));
  });

  it.each([
    ['ausente', undefined],
    ['vacía', ''],
    ['malformada sin protocolo', `//preview:${SECRET}@127.0.0.1:3100`],
    ['malformada con puerto no numérico', `http://preview:${SECRET}@127.0.0.1:abc`],
    ['con https', 'https://127.0.0.1:3100'],
    ['con localhost', 'http://localhost:3100'],
    ['con host externo', 'http://brain.example.invalid:3100'],
    ['con sufijo de host engañoso', 'http://127.0.0.1.example.invalid:3100'],
    ['con el host esperado como usuario', 'http://127.0.0.1@brain.example.invalid:3100'],
    ['sin puerto', 'http://127.0.0.1'],
    ['con puerto ajeno', 'http://127.0.0.1:3000'],
    ['con usuario', 'http://preview@127.0.0.1:3100'],
    ['con usuario y contraseña', `http://preview:${SECRET}@127.0.0.1:3100`],
    ['con contraseña y sin usuario', `http://:${SECRET}@127.0.0.1:3100`],
    ['con ruta', 'http://127.0.0.1:3100/panel'],
    ['con consulta', `http://127.0.0.1:3100/?token=${SECRET}`],
    ['con fragmento', `http://127.0.0.1:3100/#${SECRET}`],
  ])('rechaza BASE_URL %s sin exponer datos', (_name, baseUrl) => {
    expectBlockedWithoutLeaks(previewEnv({ BASE_URL: baseUrl }));
  });

  it.each(['web', 'worker'])('no recurre al modo %s cuando la vista previa es inválida', (role) => {
    expectBlockedWithoutLeaks(
      previewEnv({
        APP_ROLE: role,
        POSTGRES_URL: `postgres://preview:${SECRET}@db.example.invalid/${DB}`,
      }),
    );
  });
});
