// Módulo Google Ads · motor de ejecución (ADS-17-EXEC). Huellas deterministas (JSON canónico + sha256). Solo servidor.
import { createHash } from 'node:crypto';

/** JSON con las claves ordenadas: dos valores iguales dan siempre el mismo texto. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

export const sha256 = (v: unknown): string => createHash('sha256').update(canonicalJson(v)).digest('hex');

/** Huella de las operaciones exactas de un cambio. */
export const hashOperations = (operations: unknown[]): string => sha256(operations);
