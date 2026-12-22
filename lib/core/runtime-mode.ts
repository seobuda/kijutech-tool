/**
 * Decide qué trabajos de fondo arranca este proceso.
 *
 * Función pura: recibe el entorno por parámetro y no lee `process.env`, no abre
 * conexiones ni importa módulos con efectos. Debe evaluarse ANTES de importar
 * el bot o la cola, para que una configuración inválida detenga el arranque.
 *
 * BRAIN_ISOLATED_PREVIEW es solo una herramienta de desarrollo. No autoriza
 * ninguna salida ni es, por sí sola, una barrera de envíos: el aislamiento real
 * depende de la red interna y de no disponer de credenciales reales.
 */
export interface BackgroundWorkers {
  telegram: boolean;
  queue: boolean;
  preview: boolean;
}

type RuntimeEnv = Record<string, string | undefined>;

const PREVIEW_DATABASE_PATH = /^\/brain_ads_v2_preview_[a-z0-9_]+$/;

// Se comprueba el texto original: el parser descarta `?` y `#` vacíos y
// normaliza espacios y barras invertidas.
const FORBIDDEN_URL_CHARACTERS = /[\s?#\\]/;

/** Devuelve null si la URL no es válida, sin propagar el error del parser. */
function parseUrl(value: string | undefined): URL | null {
  if (!value || FORBIDDEN_URL_CHARACTERS.test(value)) return null;
  try {
    return new URL(value);
  } catch {
    // El error original puede contener la URL completa, con credenciales.
    return null;
  }
}

function isPreviewDatabase(value: string | undefined): boolean {
  const url = parseUrl(value);
  return (
    url !== null &&
    (url.protocol === 'postgres:' || url.protocol === 'postgresql:') &&
    url.hostname === 'postgres-preview' &&
    (url.port === '' || url.port === '5432') &&
    PREVIEW_DATABASE_PATH.test(url.pathname) &&
    url.search === '' &&
    url.hash === ''
  );
}

function isPreviewBaseUrl(value: string | undefined): boolean {
  const url = parseUrl(value);
  return (
    url !== null &&
    url.protocol === 'http:' &&
    url.hostname === '127.0.0.1' &&
    url.port === '3100' &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '' &&
    url.username === '' &&
    url.password === ''
  );
}

export function backgroundWorkers(env: RuntimeEnv): BackgroundWorkers {
  const flag = env.BRAIN_ISOLATED_PREVIEW;

  if (flag === undefined) {
    return {
      telegram: env.APP_ROLE !== 'worker',
      queue: env.APP_ROLE !== 'web',
      preview: false,
    };
  }

  // Cualquier otro valor, incluida la cadena vacía, es un error: nunca se
  // vuelve en silencio al modo normal, que arrancaría el bot y la cola.
  const valid =
    flag === '1' &&
    env.NODE_ENV === 'development' &&
    isPreviewDatabase(env.POSTGRES_URL) &&
    isPreviewBaseUrl(env.BASE_URL);

  if (!valid) {
    // Mensaje genérico a propósito: sin valores, URLs ni secretos.
    throw new Error('Configuración de vista previa aislada no válida.');
  }

  return { telegram: false, queue: false, preview: true };
}
