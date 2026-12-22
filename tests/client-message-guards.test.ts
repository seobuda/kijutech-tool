import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clientMessageBlocker, registerClientMessageGuard, type ClientMessageGuard } from '@/lib/core/capabilities';

const store = globalThis as typeof globalThis & {
  __kijuClientMessageGuards?: Map<string, ClientMessageGuard>;
};

const TENANT = 'tenant-prueba';
const MESSAGE = 'mensaje-prueba';
const PHASES = ['approve', 'send'] as const;

function expectBlocked(reason: string | null): asserts reason is string {
  expect(typeof reason).toBe('string');
  expect((reason ?? '').trim()).not.toBe('');
}

describe('guardas de mensajes al cliente', () => {
  let hadStore = false;
  let previous: Map<string, ClientMessageGuard> | undefined;

  beforeEach(() => {
    // Se aparta el registro real sin mutarlo; cada prueba empieza sin guardas.
    hadStore = '__kijuClientMessageGuards' in store;
    previous = store.__kijuClientMessageGuards;
    store.__kijuClientMessageGuards = undefined;
  });

  afterEach(() => {
    if (hadStore) store.__kijuClientMessageGuards = previous;
    else delete store.__kijuClientMessageGuards;
    vi.restoreAllMocks();
  });

  describe.each(PHASES)('fase %s', (phase) => {
    it('bloquea si el registro no existe', async () => {
      expectBlocked(await clientMessageBlocker(TENANT, MESSAGE, phase));
    });

    it('bloquea si el registro existe pero está vacío', async () => {
      store.__kijuClientMessageGuards = new Map();
      expectBlocked(await clientMessageBlocker(TENANT, MESSAGE, phase));
    });

    it('entrega a cada guarda el tenant, el mensaje y la fase exactos', async () => {
      const first = vi.fn<ClientMessageGuard>(async () => null);
      const second = vi.fn<ClientMessageGuard>(async () => null);
      registerClientMessageGuard('primera', first);
      registerClientMessageGuard('segunda', second);

      await clientMessageBlocker(TENANT, MESSAGE, phase);

      expect(first.mock.calls).toEqual([[TENANT, MESSAGE, phase]]);
      expect(second.mock.calls).toEqual([[TENANT, MESSAGE, phase]]);
    });
  });

  it('permite el mensaje cuando todas las guardas lo permiten, una tras otra y en orden de registro', async () => {
    const events: string[] = [];
    for (const key of ['primera', 'segunda', 'tercera']) {
      registerClientMessageGuard(key, async () => {
        events.push(`${key}:inicio`);
        await Promise.resolve();
        events.push(`${key}:fin`);
        return null;
      });
    }

    expect(await clientMessageBlocker(TENANT, MESSAGE, 'send')).toBeNull();
    expect(events).toEqual([
      'primera:inicio', 'primera:fin',
      'segunda:inicio', 'segunda:fin',
      'tercera:inicio', 'tercera:fin',
    ]);
  });

  it('devuelve el primer motivo y no consulta las guardas siguientes', async () => {
    const allows = vi.fn<ClientMessageGuard>(async () => null);
    const blocks = vi.fn<ClientMessageGuard>(async () => 'Falta la revisión del responsable.');
    const later = vi.fn<ClientMessageGuard>(async () => 'Otro motivo.');
    registerClientMessageGuard('permite', allows);
    registerClientMessageGuard('bloquea', blocks);
    registerClientMessageGuard('posterior', later);

    expect(await clientMessageBlocker(TENANT, MESSAGE, 'approve')).toBe('Falta la revisión del responsable.');
    expect(allows).toHaveBeenCalledTimes(1);
    expect(blocks).toHaveBeenCalledTimes(1);
    expect(later).not.toHaveBeenCalled();
  });

  it.each([
    ['promesa rechazada', async () => { throw new Error('SECRETO cliente@ejemplo.test'); }],
    ['excepción síncrona', () => { throw new Error('SECRETO cliente@ejemplo.test'); }],
  ] satisfies [string, ClientMessageGuard][])('bloquea sin filtrar el detalle ante una %s', async (_name, failing) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const later = vi.fn<ClientMessageGuard>(async () => null);
    registerClientMessageGuard('falla', failing);
    registerClientMessageGuard('posterior', later);

    const reason = await clientMessageBlocker(TENANT, MESSAGE, 'send');

    expectBlocked(reason);
    expect(reason).not.toMatch(/SECRETO|cliente@ejemplo\.test/);
    expect(later).not.toHaveBeenCalled();
    // El fallo queda registrado para operación, también sin el detalle.
    expect(log).toHaveBeenCalled();
    expect(inspect(log.mock.calls, { depth: null })).not.toMatch(/SECRETO|cliente@ejemplo\.test/);
  });

  it.each([
    ['vacío', ''],
    ['solo con espacios', ' \n\t '],
  ])('bloquea con un texto legible si el motivo está %s', async (_name, empty) => {
    const later = vi.fn<ClientMessageGuard>(async () => null);
    registerClientMessageGuard('sin-texto', async () => empty);
    registerClientMessageGuard('posterior', later);

    expectBlocked(await clientMessageBlocker(TENANT, MESSAGE, 'send'));
    expect(later).not.toHaveBeenCalled();
  });

  it('sustituye la guarda al registrar de nuevo la misma clave y conserva las demás', async () => {
    const old = vi.fn<ClientMessageGuard>(async () => 'Motivo antiguo.');
    const replacement = vi.fn<ClientMessageGuard>(async () => null);
    const other = vi.fn<ClientMessageGuard>(async () => 'Motivo de otra guarda.');
    registerClientMessageGuard('ads', old);
    registerClientMessageGuard('otra', other);
    registerClientMessageGuard('ads', replacement);

    expect(await clientMessageBlocker(TENANT, MESSAGE, 'approve')).toBe('Motivo de otra guarda.');
    expect(old).not.toHaveBeenCalled();
    expect(replacement).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
  });
});
