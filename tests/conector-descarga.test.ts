import { createHash, createPublicKey, verify } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { GET } from '@/app/api/conector/wordpress/route';

const RAIZ = join(process.cwd(), 'integrations', 'wordpress-connector', 'kijutech-connector');
const principal = readFileSync(join(RAIZ, 'kijutech-connector.php'), 'utf8');
const pide = async (q = '') => { const r = await GET(new Request(`https://brain.test/api/conector/wordpress${q}`)); return { r, b: Buffer.from(await r.arrayBuffer()) }; };

/** Archivos de un zip, por su índice final. */
function abrir(z: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  let i = z.readUInt32LE(z.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1')) + 16);
  while (z.readUInt32LE(i) === 0x02014b50) {
    const [n, x, c] = [z.readUInt16LE(i + 28), z.readUInt16LE(i + 30), z.readUInt16LE(i + 32)];
    const at = z.readUInt32LE(i + 42);
    const ini = at + 30 + z.readUInt16LE(at + 26) + z.readUInt16LE(at + 28);
    out.set(z.toString('utf8', i + 46, i + 46 + n), inflateRawSync(z.subarray(ini, ini + z.readUInt32LE(i + 20))).toString('utf8'));
    i += 46 + n + x + c;
  }
  return out;
}

describe('descarga del plugin de WordPress', () => {
  it('sirve el plugin firmado con una de sus claves públicas', async () => {
    const zip = await pide();
    expect(zip.r.headers.get('content-type')).toBe('application/zip');
    const m = JSON.parse((await pide('?v=1')).b.toString('utf8')) as { version: string; sha256: string; firma: string };
    expect(createHash('sha256').update(zip.b).digest('hex')).toBe(m.sha256);
    expect(principal).toContain(`define( 'KIJU_CONNECTOR_VERSION', '${m.version}' )`);
    const claves = /KIJU_CONNECTOR_CLAVES', '([^']*)'/.exec(principal)![1].split(',');
    const vale = claves.some((c) => verify(null, Buffer.from(`kijutech-connector|${m.version}|${m.sha256}`), createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(c, 'base64').toString('base64url') }, format: 'jwk' }), Buffer.from(m.firma, 'base64')));
    expect(vale).toBe(true);
  });
  it('lo que se descarga es el código del repositorio: si cambia, hay que empaquetar y firmar otra vez', async () => {
    const zip = abrir((await pide()).b);
    const suyos = (readdirSync(RAIZ, { recursive: true }) as string[]).map((f) => join(RAIZ, f)).filter((f) => statSync(f).isFile()).map((f) => relative(RAIZ, f).replace(/\\/g, '/')).filter((f) => !f.startsWith('tests/'));
    expect([...zip.keys()].sort()).toEqual(suyos.map((f) => `kijutech-connector/${f}`).sort());
    for (const f of suyos) expect(zip.get(`kijutech-connector/${f}`), f).toBe(readFileSync(join(RAIZ, f), 'utf8').replace(/\r\n/g, '\n'));
  });
});
