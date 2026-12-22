import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Arranque real de instrumentation.register(): solo se sustituyen los módulos con efectos.
// lib/core/runtime-mode NO se simula, para comprobar la integración y no solo el contrato.
const efectos = vi.hoisted(() => ({
  captureConsole: vi.fn(),
  reportProcessError: vi.fn(),
  reportRequestError: vi.fn(),
  wireApp: vi.fn(),
  startTelegramWorkers: vi.fn(),
  startWorker: vi.fn(),
}));

vi.mock('../lib/core/errors', () => ({
  captureConsole: efectos.captureConsole,
  reportProcessError: efectos.reportProcessError,
  reportRequestError: efectos.reportRequestError,
}));
vi.mock('../lib/app-wiring', () => ({ wireApp: efectos.wireApp }));
vi.mock('../lib/operaciones/telegram-worker', () => ({ startTelegramWorkers: efectos.startTelegramWorkers }));
vi.mock('../lib/core/jobs', () => ({ startWorker: efectos.startWorker }));

type Entorno = Record<string, string | undefined>;

const SECRETO = 'secreto-sintetico';
const DB_VALIDA = `postgres://preview:${SECRETO}@postgres-preview:5432/brain_ads_v2_preview_test`;
const BASE_VALIDA = 'http://127.0.0.1:3100/';

const SIN_FLAG: Entorno = {
  NEXT_RUNTIME: 'nodejs',
  NODE_ENV: 'development',
  APP_ROLE: undefined,
  BRAIN_ISOLATED_PREVIEW: undefined,
  POSTGRES_URL: undefined,
  BASE_URL: undefined,
};

const PREVIEW_VALIDA: Entorno = {
  ...SIN_FLAG,
  BRAIN_ISOLATED_PREVIEW: '1',
  POSTGRES_URL: DB_VALIDA,
  BASE_URL: BASE_VALIDA,
};

function aplicarEntorno(entorno: Entorno) {
  for (const [nombre, valor] of Object.entries(entorno)) {
    // stubEnv guarda el valor original; el borrado posterior deja la variable realmente ausente.
    vi.stubEnv(nombre, valor ?? '');
    if (valor === undefined) delete process.env[nombre];
  }
}

function espiarProcessOn() {
  return vi.spyOn(process, 'on').mockImplementation(() => process);
}

let processOn: ReturnType<typeof espiarProcessOn>;

function eventosDeErrorRegistrados(): string[] {
  return processOn.mock.calls
    .map((llamada) => String(llamada[0]))
    .filter((evento) => evento === 'unhandledRejection' || evento === 'uncaughtExceptionMonitor');
}

async function arrancar(entorno: Entorno) {
  aplicarEntorno(entorno);
  const { register } = await import('../instrumentation');
  await register();
}

function esperarSinEfectos() {
  expect(efectos.captureConsole).not.toHaveBeenCalled();
  expect(efectos.reportProcessError).not.toHaveBeenCalled();
  expect(efectos.wireApp).not.toHaveBeenCalled();
  expect(efectos.startTelegramWorkers).not.toHaveBeenCalled();
  expect(efectos.startWorker).not.toHaveBeenCalled();
  expect(eventosDeErrorRegistrados()).toEqual([]);
}

function esperarNucleoConectado() {
  expect(efectos.captureConsole).toHaveBeenCalledTimes(1);
  expect(efectos.wireApp).toHaveBeenCalledTimes(1);
  expect(eventosDeErrorRegistrados()).toEqual(['unhandledRejection', 'uncaughtExceptionMonitor']);
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  processOn = espiarProcessOn();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('arranque de la vista previa aislada', () => {
  const invalidos: Array<[string, Entorno]> = [
    ['flag vacío', { BRAIN_ISOLATED_PREVIEW: '' }],
    ['flag 0', { BRAIN_ISOLATED_PREVIEW: '0' }],
    ['flag true', { BRAIN_ISOLATED_PREVIEW: 'true' }],
    ['NODE_ENV de producción', { NODE_ENV: 'production' }],
    ['NODE_ENV de test', { NODE_ENV: 'test' }],
    ['sin POSTGRES_URL', { POSTGRES_URL: undefined }],
    ['POSTGRES_URL ilegible', { POSTGRES_URL: `postgres://preview:${SECRETO}@postgres-preview:puerto/brain_ads_v2_preview_test` }],
    ['protocolo de base no permitido', { POSTGRES_URL: `mysql://preview:${SECRETO}@postgres-preview:5432/brain_ads_v2_preview_test` }],
    ['otro host de base', { POSTGRES_URL: `postgres://preview:${SECRETO}@postgres:5432/brain_ads_v2_preview_test` }],
    ['host de base con sufijo', { POSTGRES_URL: `postgres://preview:${SECRETO}@postgres-preview.example.com:5432/brain_ads_v2_preview_test` }],
    ['otro puerto de base', { POSTGRES_URL: `postgres://preview:${SECRETO}@postgres-preview:5433/brain_ads_v2_preview_test` }],
    ['otra base de datos', { POSTGRES_URL: `postgres://preview:${SECRETO}@postgres-preview:5432/brain` }],
    ['nombre de base sin sufijo', { POSTGRES_URL: `postgres://preview:${SECRETO}@postgres-preview:5432/brain_ads_v2_preview_` }],
    ['nombre de base con mayúsculas', { POSTGRES_URL: `postgres://preview:${SECRETO}@postgres-preview:5432/brain_ads_v2_preview_Test` }],
    ['POSTGRES_URL con parámetros', { POSTGRES_URL: `${DB_VALIDA}?host=otro` }],
    ['POSTGRES_URL con fragmento', { POSTGRES_URL: `${DB_VALIDA}#otro` }],
    ['sin BASE_URL', { BASE_URL: undefined }],
    ['BASE_URL ilegible', { BASE_URL: `http://preview:${SECRETO}@127.0.0.1:puerto/` }],
    ['BASE_URL con https', { BASE_URL: 'https://127.0.0.1:3100/' }],
    ['BASE_URL con otro host', { BASE_URL: 'http://localhost:3100/' }],
    ['BASE_URL con otro puerto', { BASE_URL: 'http://127.0.0.1:3000/' }],
    ['BASE_URL con ruta', { BASE_URL: 'http://127.0.0.1:3100/panel' }],
    ['BASE_URL con parámetros', { BASE_URL: 'http://127.0.0.1:3100/?a=1' }],
    ['BASE_URL con fragmento', { BASE_URL: 'http://127.0.0.1:3100/#a' }],
    ['BASE_URL con credenciales', { BASE_URL: `http://preview:${SECRETO}@127.0.0.1:3100/` }],
  ];

  it.each(invalidos)('bloquea antes de cualquier efecto: %s', async (_caso, cambios) => {
    const entorno = { ...PREVIEW_VALIDA, ...cambios };
    const error = await arrancar(entorno).then(
      () => undefined,
      (motivo: unknown) => motivo,
    );

    expect(error).toBeInstanceOf(Error);
    // inspect incluye también propiedades como `input` (errores de URL) y `cause`.
    const detalle = inspect(error);
    expect(detalle).not.toContain(SECRETO);
    if (entorno.POSTGRES_URL) expect(detalle).not.toContain(entorno.POSTGRES_URL);
    if (entorno.BASE_URL) expect(detalle).not.toContain(entorno.BASE_URL);
    esperarSinEfectos();
  });

  it.each([
    ['sin APP_ROLE', undefined],
    ['APP_ROLE=web', 'web'],
    ['APP_ROLE=worker', 'worker'],
  ])('válida, conecta el núcleo sin procesos de fondo: %s', async (_caso, role) => {
    await arrancar({ ...PREVIEW_VALIDA, APP_ROLE: role });

    esperarNucleoConectado();
    expect(efectos.startTelegramWorkers).not.toHaveBeenCalled();
    expect(efectos.startWorker).not.toHaveBeenCalled();
  });

  it('acepta postgresql: y el puerto de base implícito', async () => {
    await arrancar({
      ...PREVIEW_VALIDA,
      POSTGRES_URL: `postgresql://preview:${SECRETO}@postgres-preview/brain_ads_v2_preview_test_2`,
    });

    esperarNucleoConectado();
    expect(efectos.startTelegramWorkers).not.toHaveBeenCalled();
    expect(efectos.startWorker).not.toHaveBeenCalled();
  });
});

describe('arranque habitual, sin flag de vista previa', () => {
  it('el registro de errores de petición no carga el almacén Node en Edge', async () => {
    aplicarEntorno({ ...SIN_FLAG, NEXT_RUNTIME: 'edge' });
    const { onRequestError } = await import('../instrumentation');
    await onRequestError(new Error('prueba'), { path: '/prueba' }, { routerKind: 'App Router' });
    expect(efectos.reportRequestError).not.toHaveBeenCalled();
  });

  it('mantiene el registro de errores de petición en Node', async () => {
    aplicarEntorno(SIN_FLAG);
    const { onRequestError } = await import('../instrumentation');
    const error = new Error('prueba');
    const request = { path: '/prueba' };
    const context = { routerKind: 'App Router' };
    await onRequestError(error, request, context);
    expect(efectos.reportRequestError).toHaveBeenCalledWith(error, request, context);
  });

  it.each([
    { caso: 'sin APP_ROLE', role: undefined, telegram: 1, queue: 1 },
    { caso: 'APP_ROLE=web', role: 'web', telegram: 1, queue: 0 },
    { caso: 'APP_ROLE=worker', role: 'worker', telegram: 0, queue: 1 },
  ])('conserva los procesos de fondo: $caso', async ({ role, telegram, queue }) => {
    await arrancar({ ...SIN_FLAG, APP_ROLE: role });

    esperarNucleoConectado();
    expect(efectos.startTelegramWorkers).toHaveBeenCalledTimes(telegram);
    expect(efectos.startWorker).toHaveBeenCalledTimes(queue);
  });

  it('no produce efectos en el runtime edge', async () => {
    await arrancar({ ...SIN_FLAG, NEXT_RUNTIME: 'edge' });

    esperarSinEfectos();
  });
});
