import { describe, expect, it } from 'vitest';
import { canonicalString, sha256Hex, sign, signedHeaders, verifySignature, newConnectorSecret, HEADER_NONCE, HEADER_SIG, HEADER_TS } from '@/lib/web/hmac';

// Firma de las peticiones al conector de WordPress. El plugin PHP hace lo mismo: el vector fijo de abajo está copiado
// también en integrations/wordpress-connector/kijutech-connector/tests/vector.php para comprobarlo con `php`.
const SECRET = 'f'.repeat(64);
const ROUTE = '/kijutech/v1/pagina/12/esquema';
const NOW = 1_800_000_000_000;

describe('firma HMAC del conector', () => {
  it('la cadena firmada lleva método, ruta, hash del cuerpo, marca de tiempo y nonce', () => {
    expect(canonicalString('post', ROUTE, '{"a":1}', 1800000000, 'nonce_de_prueba_123')).toBe(['POST', ROUTE, sha256Hex('{"a":1}'), '1800000000', 'nonce_de_prueba_123'].join('\n'));
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('vector fijo (el mismo que comprueba el plugin PHP)', () => {
    // Calculado aparte (Python hmac/hashlib) y repetido en el PHP.
    expect(sign(SECRET, 'GET', ROUTE, '', 1800000000, 'nonce_de_prueba_123')).toBe('a4d084a1a499e33f858d610d8238b9933a1686c119a1ce2b8adc0fc914cbdee9');
  });

  const headers = (over: Partial<{ now: number; nonce: string; secret: string; body: string; route: string }> = {}) =>
    signedHeaders({ keyId: 'kiju_1', secret: over.secret ?? SECRET, method: 'POST', route: over.route ?? ROUTE, body: over.body ?? '{"x":1}', now: over.now ?? NOW, nonce: over.nonce ?? 'nonce_de_prueba_123' });
  const verify = (h: Record<string, string>, extra: Partial<{ body: string; route: string; nowMs: number; seen: Set<string>; keyId: string }> = {}) => {
    const seen = extra.seen ?? new Set<string>();
    return verifySignature({ headers: h, method: 'POST', route: extra.route ?? ROUTE, body: extra.body ?? '{"x":1}', keyId: extra.keyId ?? 'kiju_1', secret: SECRET, nowMs: extra.nowMs ?? NOW, seenNonce: (n) => (seen.has(n) ? true : (seen.add(n), false)) });
  };

  it('acepta una petición bien firmada dentro de la ventana', () => {
    expect(verify(headers())).toEqual({ ok: true });
    expect(verify(headers(), { nowMs: NOW + 299_000 })).toEqual({ ok: true });
  });

  it('rechaza fuera de la ventana de 5 minutos', () => {
    expect(verify(headers(), { nowMs: NOW + 301_000 })).toEqual({ ok: false, reason: 'caducada' });
    expect(verify(headers(), { nowMs: NOW - 301_000 })).toEqual({ ok: false, reason: 'caducada' });
  });

  it('un nonce vale una sola vez (no se puede repetir una petición capturada)', () => {
    const seen = new Set<string>();
    const h = headers();
    expect(verify(h, { seen })).toEqual({ ok: true });
    expect(verify(h, { seen })).toEqual({ ok: false, reason: 'nonce_repetido' });
  });

  it('una firma falsa no gasta el nonce de otro', () => {
    const seen = new Set<string>();
    expect(verify(headers({ secret: '0'.repeat(64) }), { seen })).toEqual({ ok: false, reason: 'firma' });
    expect(verify(headers(), { seen })).toEqual({ ok: true });
  });

  it('cualquier cambio en el cuerpo, la ruta o la clave invalida la firma', () => {
    expect(verify(headers(), { body: '{"x":2}' })).toEqual({ ok: false, reason: 'firma' });
    expect(verify(headers(), { route: '/kijutech/v1/pagina/13/esquema' })).toEqual({ ok: false, reason: 'firma' });
    expect(verify(headers(), { keyId: 'kiju_2' })).toEqual({ ok: false, reason: 'clave' });
  });

  it('rechaza cabeceras mal formadas y rutas fuera de la lista', () => {
    const h = headers();
    expect(verify({ ...h, [HEADER_NONCE]: 'corto' })).toEqual({ ok: false, reason: 'cabeceras' });
    expect(verify({ ...h, [HEADER_SIG]: 'xyz' })).toEqual({ ok: false, reason: 'cabeceras' });
    expect(verify({ ...h, [HEADER_TS]: 'ayer' })).toEqual({ ok: false, reason: 'cabeceras' });
    expect(verify(headers({ route: '/wp/v2/users' }), { route: '/wp/v2/users' })).toEqual({ ok: false, reason: 'ruta' });
  });

  it('los secretos nuevos son aleatorios y largos', () => {
    const a = newConnectorSecret();
    const b = newConnectorSecret();
    expect(a.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(a.keyId).toMatch(/^kiju_[0-9a-f]{16}$/);
    expect(a.secret).not.toBe(b.secret);
  });
});
