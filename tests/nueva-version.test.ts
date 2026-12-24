// Versión nueva de la herramienta (2 dic 2026): una pestaña con la versión anterior tras un despliegue se reconoce y no se
// informa como error (antes, 75 errores en 12 minutos desde Correos). Solo se reconoce ese caso, nunca otro fallo.
import { describe, expect, it, vi } from 'vitest';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { isStaleDeploymentError, watchStaleActions } from '@/components/new-version';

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
  it('avisa aunque la pantalla capture el fallo de su acción: mira la respuesta y no la toca (24 dic 2026)', async () => {
    const stale = new Response('', { status: 404, headers: { 'x-nextjs-action-not-found': '1' } });
    const normal = new Response('ok');
    const boom = new TypeError('Failed to fetch');
    const original = vi.fn().mockResolvedValueOnce(normal).mockRejectedValueOnce(boom).mockResolvedValueOnce(stale);
    const target = { fetch: original as unknown as typeof fetch };
    const onStale = vi.fn();
    const unwatch = watchStaleActions(target, onStale);
    expect(await target.fetch('/a')).toBe(normal);
    await expect(target.fetch('/b')).rejects.toBe(boom);
    expect(onStale).not.toHaveBeenCalled();
    expect(await target.fetch('/c', { method: 'POST' })).toBe(stale);
    expect(onStale).toHaveBeenCalledTimes(1);
    expect(original).toHaveBeenLastCalledWith('/c', { method: 'POST' });
    unwatch();
    expect(target.fetch).toBe(original);
  });
});
