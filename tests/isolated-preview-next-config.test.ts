import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Se comprueba la configuración real: `backgroundWorkers` no se simula.
// next.config.ts lee el entorno al importarse, así que cada caso fija antes
// sus variables y vuelve a cargar el módulo. No se abre ninguna conexión.

const PREVIEW_ERROR = 'Configuración de vista previa aislada no válida.';

// Credenciales ficticias: solo se analiza el texto de la URL.
const PREVIEW_ENV = {
  BRAIN_ISOLATED_PREVIEW: '1',
  NODE_ENV: 'development',
  POSTGRES_URL:
    'postgres://preview:ficticia@postgres-preview:5432/brain_ads_v2_preview_test',
  BASE_URL: 'http://127.0.0.1:3100'
};

function stubAll(env: Record<string, string | undefined>) {
  for (const [name, value] of Object.entries(env)) {
    vi.stubEnv(name, value);
  }
}

async function loadConfig() {
  vi.resetModules();
  const { default: config } = await import('../next.config');
  return config;
}

async function loadGlobalHeaders() {
  const config = await loadConfig();
  const rules = (await config.headers?.()) ?? [];
  const rule = rules.find(({ source }) => source === '/:path*');
  return new Map(
    (rule?.headers ?? []).map(({ key, value }) => [key, value] as const)
  );
}

describe('next.config y la vista previa aislada', () => {
  beforeEach(() => {
    // Punto de partida independiente del entorno de quien ejecuta las pruebas.
    stubAll({
      BRAIN_ISOLATED_PREVIEW: undefined,
      ADS_TRIAL_TENANT: undefined,
      BASE_URL: undefined,
      POSTGRES_URL: undefined,
      APP_ROLE: undefined,
      NODE_ENV: 'test'
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  describe('sin BRAIN_ISOLATED_PREVIEW', () => {
    it('no añade allowedDevOrigins fuera del laboratorio', async () => {
      const config = await loadConfig();

      expect(config).not.toHaveProperty('allowedDevOrigins');
    });

    it('no añade allowedDevOrigins solo por usar la base y la URL de la vista previa', async () => {
      stubAll({ ...PREVIEW_ENV, BRAIN_ISOLATED_PREVIEW: undefined });

      const config = await loadConfig();

      expect(config).not.toHaveProperty('allowedDevOrigins');
    });

    it('conserva el origen local del laboratorio en el puerto 3217', async () => {
      stubAll({
        ADS_TRIAL_TENANT: 'laboratorio-ficticio',
        BASE_URL: 'http://127.0.0.1:3217'
      });

      const config = await loadConfig();

      expect(config.allowedDevOrigins).toEqual(['127.0.0.1']);
    });

    it.each([
      {
        name: 'falta el tenant de prueba',
        env: { BASE_URL: 'http://127.0.0.1:3217' }
      },
      {
        name: 'la URL no es la del laboratorio',
        env: {
          ADS_TRIAL_TENANT: 'laboratorio-ficticio',
          BASE_URL: 'http://127.0.0.1:3000'
        }
      }
    ])('no activa el laboratorio si $name', async ({ env }) => {
      stubAll(env);

      const config = await loadConfig();

      expect(config).not.toHaveProperty('allowedDevOrigins');
    });
  });

  describe('con BRAIN_ISOLATED_PREVIEW', () => {
    it('permite únicamente 127.0.0.1 cuando la vista previa es válida', async () => {
      stubAll(PREVIEW_ENV);

      const config = await loadConfig();

      expect(config.allowedDevOrigins).toEqual(['127.0.0.1']);
    });

    it.each(['', '0', 'true', ' 1'])(
      'rechaza el valor de flag no válido %j',
      async (flag) => {
        stubAll({ ...PREVIEW_ENV, BRAIN_ISOLATED_PREVIEW: flag });

        await expect(loadConfig()).rejects.toThrow(PREVIEW_ERROR);
      }
    );

    it('rechaza la vista previa en production', async () => {
      stubAll({ ...PREVIEW_ENV, NODE_ENV: 'production' });

      await expect(loadConfig()).rejects.toThrow(PREVIEW_ERROR);
    });

    it('un flag no válido se rechaza también con el laboratorio configurado', async () => {
      stubAll({
        BRAIN_ISOLATED_PREVIEW: '0',
        ADS_TRIAL_TENANT: 'laboratorio-ficticio',
        BASE_URL: 'http://127.0.0.1:3217'
      });

      await expect(loadConfig()).rejects.toThrow(PREVIEW_ERROR);
    });
  });

  describe.each([
    { mode: 'modo normal', env: {} },
    { mode: 'vista previa aislada', env: PREVIEW_ENV }
  ])('protecciones en $mode', ({ env }) => {
    beforeEach(() => {
      stubAll(env);
    });

    it('conserva form-action en la CSP y X-Frame-Options DENY en todas las rutas', async () => {
      const headers = await loadGlobalHeaders();
      const directives = (headers.get('Content-Security-Policy') ?? '')
        .split(';')
        .map((directive) => directive.trim());

      expect(directives).toContain(
        "form-action 'self' https://accounts.google.com"
      );
      expect(directives).toContain("frame-ancestors 'none'");
      expect(headers.get('X-Frame-Options')).toBe('DENY');
    });

    it('mantiene desactivada la cabecera X-Powered-By', async () => {
      const config = await loadConfig();

      expect(config.poweredByHeader).toBe(false);
    });
  });
});
