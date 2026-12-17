// ADS-17-HOOK (17 dic 2026): recepción de eventos de etapa de GoHighLevel. Todo sintético: claves Ed25519 generadas aquí,
// ids inventados y un almacén doble. Comprueba apagado por defecto, firma (incluida la caducidad de la clave antigua),
// que una firma mala nunca cae al Bearer, validación estricta de los dos canales, límite de 64 KB por flujo y que ni la
// respuesta ni los registros repiten el cuerpo, el secreto o datos de contacto.
import { createPublicKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StageEvent } from '@/lib/ads/stages/model';
import {
  GHL_SIGNING_KEYS,
  STAGE_EVENTS_MAX_BYTES,
  handleStageEventRequest,
  parseMarketplaceEvent,
  parseWorkflowEvent,
  verifyGhlSignature,
  type GhlSigningKey,
  type StageAuth,
  type StageIngestResult
} from '@/lib/ads/stages/webhook';

const h = vi.hoisted(() => ({ ingest: vi.fn() }));
vi.mock('@/lib/ads/stages/store', () => ({ ingestStageEvent: h.ingest }));

const NOW = new Date('2026-12-17T10:00:00.000Z');
const ON = { ADS_GHL_EVENTS_ENABLED: '1' };
const SECRET = 'S3cr3t0-sint3tic0_' + 'a'.repeat(30);
const URL_ = 'https://x.test/api/ads/ghl/events';

function keypair(): { priv: KeyObject; spki: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return { priv: privateKey, spki: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') };
}
const NUEVA = keypair();
const ANTIGUA = keypair();
const KEYS: GhlSigningKey[] = [
  { spkiBase64: NUEVA.spki, validUntil: null },
  { spkiBase64: ANTIGUA.spki, validUntil: new Date('2026-12-21T07:30:00Z') }
];
const firma = (body: string, priv = NUEVA.priv) => sign(null, Buffer.from(body), priv).toString('base64');

const marketplace = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: 'OpportunityStageUpdate',
    locationId: 'locSint001',
    id: 'oppSint001',
    contactId: 'conSint001',
    pipelineId: 'pipSint001',
    pipelineStageId: 'stgSint002',
    status: 'open',
    dateAdded: '2025-01-01T00:00:00.000Z',
    name: 'Persona Ficticia',
    email: 'ficticia@ejemplo.test',
    monetaryValue: 1200,
    webhookId: 'whSint001',
    ...over
  });

const workflow = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    locationId: 'locSint001',
    pipelineId: 'pipSint001',
    stageId: 'stgSint003',
    opportunityId: 'oppSint001',
    eventId: 'evtSint001',
    occurredAt: '2026-12-17T10:59:00+01:00',
    status: 'won',
    ...over
  });

function req(body: string | ReadableStream<Uint8Array>, headers: Record<string, string> = {}): Request {
  return new Request(URL_, {
    method: 'POST',
    body,
    headers: { 'content-type': 'application/json', ...headers },
    ...(typeof body === 'string' ? {} : { duplex: 'half' })
  } as RequestInit);
}

let calls: { event: StageEvent; auth: StageAuth }[];
let result: StageIngestResult | Error;
let logs: string[];
const ingest = async (event: StageEvent, auth: StageAuth) => {
  calls.push({ event, auth });
  if (result instanceof Error) throw result;
  return result;
};
const run = (r: Request, env: Record<string, string | undefined> = ON, now = NOW) =>
  handleStageEventRequest(r, { ingest, env, keys: KEYS, now: () => now, log: (m) => logs.push(m) });

beforeEach(() => {
  calls = [];
  result = 'accepted';
  logs = [];
});

describe('apagado por defecto', () => {
  it('sin ADS_GHL_EVENTS_ENABLED=1 responde 404 y no guarda nada', async () => {
    const body = marketplace();
    for (const env of [{}, { ADS_GHL_EVENTS_ENABLED: 'true' }, { ADS_GHL_EVENTS_ENABLED: '0' }]) {
      const res = await run(req(body, { 'x-ghl-signature': firma(body) }), env);
      expect(res.status).toBe(404);
    }
    expect(calls).toHaveLength(0);
  });

  describe('ruta /api/ads/ghl/events', () => {
    const prev = process.env.ADS_GHL_EVENTS_ENABLED;
    afterEach(() => {
      if (prev === undefined) delete process.env.ADS_GHL_EVENTS_ENABLED;
      else process.env.ADS_GHL_EVENTS_ENABLED = prev;
      h.ingest.mockReset();
    });

    it('apagada: 404 sin tocar el almacén', async () => {
      delete process.env.ADS_GHL_EVENTS_ENABLED;
      const { POST } = await import('@/app/api/ads/ghl/events/route');
      const res = await POST(req(workflow(), { authorization: `Bearer ${SECRET}` }));
      expect(res.status).toBe(404);
      expect(h.ingest).not.toHaveBeenCalled();
    });

    it('encendida: el workflow llega al almacén con su secreto; la firma oficial rechaza una clave local', async () => {
      process.env.ADS_GHL_EVENTS_ENABLED = '1';
      h.ingest.mockResolvedValue('accepted');
      const { POST } = await import('@/app/api/ads/ghl/events/route');
      const ok = await POST(req(workflow({ occurredAt: new Date(Date.now() - 60_000).toISOString() }), { authorization: `Bearer ${SECRET}` }));
      expect(ok.status).toBe(200);
      expect(h.ingest).toHaveBeenCalledTimes(1);
      expect(h.ingest.mock.calls[0][1]).toEqual({ kind: 'workflow', secret: SECRET });
      const body = marketplace();
      const malo = await POST(req(body, { 'x-ghl-signature': firma(body) }));
      expect(malo.status).toBe(401);
      expect(h.ingest).toHaveBeenCalledTimes(1);
    });
  });
});

describe('canal firmado (Marketplace)', () => {
  it('acepta una firma válida y traduce sin fecha de etapa (observed) ni datos personales', async () => {
    const body = marketplace();
    const res = await run(req(body, { 'x-ghl-signature': firma(body) }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].auth).toEqual({ kind: 'signed' });
    expect(calls[0].event).toEqual({
      locationId: 'locSint001',
      pipelineId: 'pipSint001',
      stageId: 'stgSint002',
      opportunityId: 'oppSint001',
      contactId: 'conSint001',
      submissionId: null,
      status: 'open',
      occurredAt: NOW.toISOString(),
      timeSource: 'observed',
      eventId: 'whSint001'
    });
    expect(JSON.stringify(calls[0].event)).not.toMatch(/Ficticia|ejemplo\.test|1200|2025-01-01/);
  });

  it('los tres tipos de oportunidad entran; otros tipos se ignoran sin guardar', async () => {
    for (const type of ['OpportunityCreate', 'OpportunityStatusUpdate']) {
      const body = marketplace({ type, status: 'WON' });
      expect((await run(req(body, { 'x-ghl-signature': firma(body) }))).status).toBe(200);
    }
    expect(calls.map((c) => c.event.status)).toEqual(['won', 'won']);
    const otro = marketplace({ type: 'ContactCreate' });
    const res = await run(req(otro, { 'x-ghl-signature': firma(otro) }));
    expect(await res.json()).toEqual({ ok: true, ignored: true });
    expect(calls).toHaveLength(2);
  });

  it('una firma mala da 401 aunque traiga un Bearer válido (sin caída al workflow)', async () => {
    const body = workflow();
    const res = await run(req(body, { 'x-ghl-signature': firma('otro cuerpo'), authorization: `Bearer ${SECRET}` }));
    expect(res.status).toBe(401);
    const vacia = await run(req(body, { 'x-ghl-signature': '', authorization: `Bearer ${SECRET}` }));
    expect(vacia.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('un byte cambiado, una firma de otra clave o solo la cabecera RSA antigua dan 401', async () => {
    const body = marketplace();
    const sig = firma(body);
    expect((await run(req(body.replace('stgSint002', 'stgSint009'), { 'x-ghl-signature': sig }))).status).toBe(401);
    expect((await run(req(body, { 'x-ghl-signature': firma(body, keypair().priv) }))).status).toBe(401);
    expect((await run(req(body, { 'x-wh-signature': sig }))).status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('la clave antigua vale hasta el 21 dic 2026 07:30 UTC y después no', async () => {
    const body = marketplace();
    const sig = firma(body, ANTIGUA.priv);
    expect((await run(req(body, { 'x-ghl-signature': sig }), ON, new Date('2026-12-21T07:29:59Z'))).status).toBe(200);
    expect((await run(req(body, { 'x-ghl-signature': sig }), ON, new Date('2026-12-21T07:30:00Z'))).status).toBe(401);
    expect((await run(req(body, { 'x-ghl-signature': firma(body) }), ON, new Date('2027-06-01T00:00:00Z'))).status).toBe(200);
  });

  it('las claves oficiales son Ed25519 válidas y la antigua caduca en la fecha publicada', () => {
    expect(GHL_SIGNING_KEYS).toHaveLength(2);
    for (const k of GHL_SIGNING_KEYS) {
      expect(createPublicKey({ key: Buffer.from(k.spkiBase64, 'base64'), format: 'der', type: 'spki' }).asymmetricKeyType).toBe('ed25519');
    }
    expect(GHL_SIGNING_KEYS[0].validUntil).toBeNull();
    expect(GHL_SIGNING_KEYS[1].validUntil?.toISOString()).toBe('2026-12-21T07:30:00.000Z');
    expect(verifyGhlSignature(Buffer.from('x'), firma('x'), GHL_SIGNING_KEYS, NOW)).toBe(false);
    expect(verifyGhlSignature(Buffer.from('x'), 'no-es-base64', KEYS, NOW)).toBe(false);
  });

  it('firma válida pero campos inválidos → 400', () => {
    for (const over of [{ id: undefined }, { pipelineStageId: '' }, { locationId: 'a b' }, { status: 'ganado' }, { contactId: 42 }, { webhookId: 'x'.repeat(200) }]) {
      expect(parseMarketplaceEvent(JSON.parse(marketplace(over)), NOW).ok).toBe(false);
    }
    expect(parseMarketplaceEvent([], NOW).ok).toBe(false);
    expect(parseMarketplaceEvent({ ...JSON.parse(marketplace()), contactId: null, webhookId: undefined }, NOW)).toMatchObject({ ok: true, value: { contactId: null, eventId: null } });
  });
});

describe('canal workflow (Bearer por cliente)', () => {
  it('acepta el JSON mínimo con fecha explícita (exact) y pasa el secreto al almacén', async () => {
    const res = await run(req(workflow({ submissionId: 'subSint001', contactId: 'conSint001' }), { authorization: `Bearer ${SECRET}` }));
    expect(res.status).toBe(200);
    expect(calls[0].auth).toEqual({ kind: 'workflow', secret: SECRET });
    expect(calls[0].event).toEqual({
      locationId: 'locSint001',
      pipelineId: 'pipSint001',
      stageId: 'stgSint003',
      opportunityId: 'oppSint001',
      contactId: 'conSint001',
      submissionId: 'subSint001',
      status: 'won',
      occurredAt: '2026-12-17T09:59:00.000Z',
      timeSource: 'exact',
      eventId: 'evtSint001'
    });
  });

  it('sin autenticación o con un Bearer corto o raro → 401 sin leer el cuerpo', async () => {
    for (const authorization of [undefined, 'Bearer corto', `Basic ${SECRET}`, `Bearer ${SECRET} extra`, `Bearer ${'é'.repeat(40)}`]) {
      const res = await run(req(workflow(), authorization ? { authorization } : {}));
      expect(res.status).toBe(401);
    }
    expect(calls).toHaveLength(0);
  });

  it('validación estricta: clave desconocida, falta un campo, fecha sin zona, futura o vieja → 400', async () => {
    const malos = [
      workflow({ name: 'Persona Ficticia' }),
      workflow({ eventId: undefined }),
      workflow({ occurredAt: '2026-12-17T10:00:00' }),
      workflow({ occurredAt: '17/12/2026' }),
      workflow({ occurredAt: '2026-12-17T10:06:00Z' }),
      workflow({ occurredAt: '2026-01-01T00:00:00Z' }),
      workflow({ status: 'cerrado' }),
      workflow({ submissionId: '' }),
      '[]'
    ];
    for (const body of malos) expect((await run(req(body, { authorization: `Bearer ${SECRET}` }))).status).toBe(400);
    expect(calls).toHaveLength(0);
    expect(parseWorkflowEvent(JSON.parse(workflow({ contactId: null })), NOW)).toMatchObject({ ok: true, value: { contactId: null, submissionId: null } });
  });
});

describe('cuerpo, errores y fugas', () => {
  it('más de 64 KB: 413 por Content-Length y también por flujo sin Content-Length', async () => {
    const grande = await run(req('{}', { authorization: `Bearer ${SECRET}`, 'content-length': String(STAGE_EVENTS_MAX_BYTES + 1) }));
    expect(grande.status).toBe(413);
    let enviados = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        enviados += 8192;
        if (enviados > STAGE_EVENTS_MAX_BYTES * 4) return c.close();
        c.enqueue(new Uint8Array(8192).fill(0x20));
      }
    });
    const res = await run(req(stream, { authorization: `Bearer ${SECRET}` }));
    expect(res.status).toBe(413);
    expect(enviados).toBeLessThan(STAGE_EVENTS_MAX_BYTES * 2);
    expect(calls).toHaveLength(0);
  });

  it('no JSON → 415; JSON roto o vacío → 400', async () => {
    expect((await run(req(workflow(), { authorization: `Bearer ${SECRET}`, 'content-type': 'text/plain' }))).status).toBe(415);
    expect((await run(req('{roto', { authorization: `Bearer ${SECRET}` }))).status).toBe(400);
    expect((await run(req('', { authorization: `Bearer ${SECRET}` }))).status).toBe(400);
  });

  it('traduce las respuestas del almacén: unauthorized 401, duplicate, ignored y fallo 500', async () => {
    const r = () => run(req(workflow(), { authorization: `Bearer ${SECRET}` }));
    result = 'unauthorized';
    expect((await r()).status).toBe(401);
    result = 'duplicate';
    expect(await (await r()).json()).toEqual({ ok: true, duplicate: true });
    result = 'ignored';
    expect(await (await r()).json()).toEqual({ ok: true, ignored: true });
    result = new Error('failed query: insert … params: conSint001, Persona Ficticia');
    const fallo = await r();
    expect(fallo.status).toBe(500);
    expect(await fallo.text()).toBe('{"ok":false}');
  });

  it('ni respuestas ni registros repiten cuerpo, secreto o datos de contacto', async () => {
    const respuestas: string[] = [];
    const body = marketplace();
    respuestas.push(await (await run(req(body, { 'x-ghl-signature': firma('x') }))).text());
    respuestas.push(await (await run(req(workflow({ name: 'Persona Ficticia' }), { authorization: `Bearer ${SECRET}` }))).text());
    result = new Error('params: conSint001 ficticia@ejemplo.test');
    respuestas.push(await (await run(req(body, { 'x-ghl-signature': firma(body) }))).text());
    const todo = respuestas.join('\n') + '\n' + logs.join('\n');
    expect(todo).not.toMatch(/Ficticia|ficticia|ejemplo\.test|conSint001|locSint001|oppSint001|S3cr3t0/);
    expect(logs.length).toBeGreaterThan(0);
  });
});
