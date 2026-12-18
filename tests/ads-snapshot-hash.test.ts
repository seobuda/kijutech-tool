import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { snapshotHash } from '@/lib/ads/snapshot-hash';

const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
describe('snapshotHash', () => {
  it('equivale a SHA-256 del JSON con claves ordenadas recursivamente', () => {
    const sorted = '{"a":{"x":null,"y":true},"b":[3,{"a":2,"z":1}],"c":"ñ"}';
    expect(snapshotHash({ c: 'ñ', b: [3, { z: 1, a: 2 }], a: { y: true, x: null } })).toBe(sha(sorted));
    expect(snapshotHash({ a: { x: null, y: true }, b: [3, { a: 2, z: 1 }], c: 'ñ' })).toMatch(/^[0-9a-f]{64}$/);
  });
  it('es sensible al orden de arrays', () => expect(snapshotHash({ a: [1, 2] })).not.toBe(snapshotHash({ a: [2, 1] })));
  it('lib/ads/rules.ts no importa node:crypto', () => expect(readFileSync(resolve(process.cwd(), 'lib/ads/rules.ts'), 'utf8')).not.toMatch(/from\s+['"](node:)?crypto['"]|require\(\s*['"](node:)?crypto['"]\s*\)/));
});
