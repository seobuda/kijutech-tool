// Proveedor externo no disponible (núcleo, 2 dic 2026). Un módulo (SEO, Ads…) no puede importar el adaptador de otro
// (p. ej. DataForSEO vive en Agentes), así que el aviso «este proveedor está bloqueado: no sigas» viaja como un error con
// un código fijo que cualquiera puede reconocer. Se distingue por `code`, no por `instanceof`: Next carga el núcleo en
// varios paquetes del mismo proceso y la clase no sería la misma (ver lib/core/capabilities.ts).
//
// Quien lanza el bloqueo ya lo ha registrado UNA vez (y lo enseña en Integraciones); por eso el registro de errores no
// vuelve a anotar los ecos de este error y la cola de trabajos no lo reintenta.

export const PROVIDER_UNAVAILABLE = 'provider_unavailable';
/** Marca fija al principio del mensaje: muchos llamadores escriben solo `e.message` en la consola, sin el objeto. */
export const PAUSED_MARK = 'Proveedor en pausa · ';

export type ProviderUnavailableError = Error & { code: typeof PROVIDER_UNAVAILABLE; provider: string; until: string | null };

export function providerUnavailable(provider: string, message: string, until: Date | null = null): ProviderUnavailableError {
  const e = new Error(`${PAUSED_MARK}${message}`) as ProviderUnavailableError;
  e.name = 'ProviderUnavailableError';
  e.code = PROVIDER_UNAVAILABLE;
  e.provider = provider;
  e.until = until ? until.toISOString() : null;
  return e;
}

export function isProviderUnavailable(e: unknown): e is ProviderUnavailableError {
  return Boolean(e && typeof e === 'object' && (e as { code?: unknown }).code === PROVIDER_UNAVAILABLE);
}

/** ¿Este texto es el eco de un proveedor en pausa? (para quien solo tiene el mensaje) */
export function isPausedMessage(text: string): boolean {
  return text.includes(PAUSED_MARK);
}
