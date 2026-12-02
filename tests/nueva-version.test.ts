// Versión nueva de la herramienta (2 dic 2026): una pestaña con la versión anterior tras un despliegue se reconoce y no se
// informa como error (antes, 75 errores en 12 minutos desde Correos). Solo se reconoce ese caso, nunca otro fallo.
import { describe, expect, it } from 'vitest';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { isStaleDeploymentError } from '@/components/new-version';

describe('versión nueva: reconocer la pestaña con la versión anterior', () => {
  it('el error de Next y su texto de respaldo', () => {
    expect(isStaleDeploymentError(new UnrecognizedActionError('Server Action "40267ec67a23dc2cca68c6cb71fb684dd22b3a0bfd" was not found on the server.'))).toBe(true);
    expect(isStaleDeploymentError(new Error('Server Action "40267ec67a23dc2cca68c6cb71fb684dd22b3a0bfd" was not found on the server.'))).toBe(true);
  });
  it('cualquier otro fallo NO', () => {
    expect(isStaleDeploymentError(new TypeError('Failed to fetch'))).toBe(false);
    expect(isStaleDeploymentError(new Error('No autorizado'))).toBe(false);
    expect(isStaleDeploymentError('Server Action "abc" was not found')).toBe(false);
    expect(isStaleDeploymentError(null)).toBe(false);
  });
});
