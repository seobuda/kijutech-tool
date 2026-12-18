import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');

const LOCAL_URL = /process\.env\.BASE_URL\s*(?:===|!==)\s*['"]http:\/\/127\.0\.0\.1:3217(?![0-9])/;
const TENANT = /process\.env\.\bADS_TRIAL_TENANT\b/;
const CALL = /\bcheckTrialBatch\s*(?:<[^>]*>)?\s*\(/g;
const FILES = ['lib/ads/client.ts', 'lib/ads/writes.ts'] as const;

describe('contrato de aislamiento del laboratorio Ads', () => {
  const code = Object.fromEntries(FILES.map(f => [f, read(f)])) as Record<(typeof FILES)[number], string>;

  it.each(FILES)('%s mantiene el control de URL local', file => {
    expect(code[file]).toMatch(LOCAL_URL);
  });

  it.each(FILES)('%s mantiene el control ADS_TRIAL_TENANT', file => {
    expect(code[file]).toMatch(TENANT);
  });

  it('client.ts invoca checkTrialBatch al menos dos veces', () => {
    const calls = code['lib/ads/client.ts'].match(CALL) ?? [];
    expect(calls.length).toBeGreaterThanOrEqual(2);
  });
});
