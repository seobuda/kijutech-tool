import { describe, expect, it } from 'vitest';
import { localClient } from '@/lib/ads/preview/local-client';

const P = '123456', id = (s = 'a'.repeat(8), p = P) => `${p}-${s}.apps.googleusercontent.com`;
const S = 'x'.repeat(12), D = 'T'.repeat(10);
const body = (o: Record<string, string> = {}, extra: [string, string][] = []) => {
  const b = new URLSearchParams({ clientId: id(), clientSecret: S, ...o });
  extra.forEach(([k, v]) => b.append(k, v));
  return b;
};

describe('localClient', () => {
  it('acepta configuración válida con y sin token y límites', () => {
    expect(localClient(body({ developerToken: D }), P)).toEqual({ clientId: id(), clientSecret: S, developerToken: D });
    expect(localClient(body(), P)?.developerToken).toBeNull();
    expect(localClient(body({ developerToken: '' }), P)?.developerToken).toBeNull();
    expect(localClient(body({ clientId: id('9'.repeat(100)), clientSecret: 'a_-'.repeat(33) + 'z', developerToken: 'b-'.repeat(32) }), P)).not.toBeNull();
    expect(localClient(body({ clientId: id('1'.repeat(10), '9'.repeat(20)) }), '9'.repeat(20))).not.toBeNull();
  });
  it('rechaza proyecto, clientId, secreto y token inválidos', () => {
    for (const p of ['12345', '1'.repeat(21), '12a456', ` ${P}`]) expect(localClient(body({ clientId: id('a'.repeat(8), p) }), p)).toBeNull();
    const bad: Record<string, string>[] = [
      { clientId: id('a'.repeat(7)) }, { clientId: id('a'.repeat(101)) }, { clientId: id('ABCDEFGH') }, { clientId: id('abc_defg') },
      { clientId: id('a'.repeat(8), '654321') }, { clientId: `${P}-${'a'.repeat(8)}.apps.example.com` }, { clientId: ` ${id()}` }, { clientId: `${id()} ` },
      { clientSecret: 'x'.repeat(11) }, { clientSecret: 'x'.repeat(101) }, { clientSecret: `${S}.` }, { clientSecret: ` ${S}` }, { clientSecret: '' },
      { developerToken: 'T'.repeat(9) }, { developerToken: 'T'.repeat(65) }, { developerToken: `${D}!` }, { developerToken: ` ${D}` },
    ];
    for (const o of bad) expect(localClient(body(o), P)).toBeNull();
  });
  it('rechaza ausencias, extras y duplicados', () => {
    expect(localClient(new URLSearchParams({ clientId: id() }), P)).toBeNull();
    expect(localClient(new URLSearchParams({ clientSecret: S }), P)).toBeNull();
    for (const e of [['extra', '1'], ['clientId', id()], ['clientSecret', S], ['developerToken', D]] as [string, string][])
      expect(localClient(body({ developerToken: D }, [e]), P)).toBeNull();
  });
});
