// Google Ads · mejoras de UX P0 de la revisión del 29 nov (docs/ads/REVISION-FABLE-29NOV.md §3.1):
//  - U1: `parseEsNumber` (punto de millar y coma decimal), el eco «= 1.500,00 €» y la vuelta al campo sin releer mal;
//  - U4: celda de CPL («sin leads · 800 € gastados», «sin datos», «sin comprobar») y su orden (lo peor primero);
//  - U3: reabrir / deshacer una respuesta (regla pura y, con la base de datos real, ciclo completo con rastro que la
//    evaluación conserva). Cuenta de prueba propia que se borra al terminar.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsFindings, tenants } from '@/lib/db/schema';
import { esEcho, formatEs, parseEsNumber, toEsInput } from '@/lib/ads/es-number';
import { checkedCount, cplCell, cplSortValue, cplText } from '@/lib/ads/cpl-display';
import { reopenEffect, type FindingDraft, type RuleResult } from '@/lib/ads/finding-rules';

describe('U1: parseEsNumber', () => {
  it('lee cifras a la española', () => {
    expect(parseEsNumber('1.500')).toBe(1500);
    expect(parseEsNumber('1.500,25')).toBe(1500.25);
    expect(parseEsNumber('23,5')).toBe(23.5);
    expect(parseEsNumber('1500')).toBe(1500);
    expect(parseEsNumber('0,5')).toBe(0.5);
    expect(parseEsNumber('12.000.000')).toBe(12_000_000);
    expect(parseEsNumber(',5')).toBe(0.5);
    expect(parseEsNumber(' 1.500 € ')).toBe(1500);
    expect(parseEsNumber('12 %')).toBe(12);
    expect(parseEsNumber('-3,5')).toBe(-3.5);
  });
  it('un único punto que no forma grupos de 3 es decimal', () => {
    expect(parseEsNumber('1500.25')).toBe(1500.25);
    expect(parseEsNumber('1.5')).toBe(1.5);
    expect(parseEsNumber('1.50')).toBe(1.5);
    expect(parseEsNumber('0.500')).toBe(0.5);
    expect(parseEsNumber('0.125')).toBe(0.125);
  });
  it('vacío o basura es null (nunca NaN ni 0)', () => {
    for (const v of ['', '   ', 'abc', '1.500.25', '1,500,000', '1.5.5', '.', ',', '1e3', '--1', null, undefined]) expect(parseEsNumber(v as string)).toBeNull();
  });
  it('vuelta al campo y eco del valor interpretado', () => {
    expect(toEsInput(1.255)).toBe('1,255');
    expect(parseEsNumber(toEsInput(1.255))).toBe(1.255); // no se relee como 1255
    expect(parseEsNumber(toEsInput(1500))).toBe(1500);
    expect(toEsInput(null)).toBe('');
    expect(formatEs(1500, 2, 2)).toBe('1.500,00');
    expect(formatEs(1234567.891)).toBe('1.234.567,89');
    expect(esEcho(1500, 'money')).toBe('= 1.500,00 €');
    expect(esEcho(1500, 'money', 'USD')).toBe('= 1.500,00 USD');
    expect(esEcho(23.5, 'pct')).toBe('= 23,5 %');
    expect(esEcho(12, 'num')).toBe('= 12');
    expect(esEcho(null, 'num')).toBe('');
  });
});

describe('U4: CPL con gasto y sin leads, sin datos y sin comprobar', () => {
  const eur = (v: number) => `${formatEs(v, 0, 2)} €`;
  const row = (p: Partial<Parameters<typeof cplCell>[0]>) => ({ checked: true, cpl30: null, cost30: 0, conv30: 0, target: null, ...p });
  it('estados', () => {
    expect(cplCell(row({ cost30: 800 }))).toEqual({ kind: 'sin_leads', spent: 800 });
    expect(cplCell(row({}))).toEqual({ kind: 'sin_datos' });
    expect(cplCell(row({ checked: false }))).toEqual({ kind: 'no_comprobado', spent: 0 });
    expect(cplCell(row({ checked: false, cost30: 800 }))).toEqual({ kind: 'no_comprobado', spent: 800 });
    expect(cplCell(row({ cpl30: 40, conv30: 10, cost30: 400, target: { value: 20 } }))).toEqual({ kind: 'cpl', value: 40, ratio: 2, unchecked: false });
  });
  it('textos', () => {
    expect(cplText(cplCell(row({ cost30: 800 })), eur)).toEqual({ text: 'sin leads · 800 € gastados', tone: 'danger', note: null });
    expect(cplText(cplCell(row({ cost30: 800 })), eur, true).text).toBe('sin ventas · 800 € gastados');
    expect(cplText(cplCell(row({})), eur).text).toBe('sin datos');
    expect(cplText(cplCell(row({ checked: false })), eur)).toEqual({ text: '—', tone: 'muted', note: 'sin comprobar' });
    expect(cplText(cplCell(row({ checked: false, cpl30: 30, conv30: 2, cost30: 60 })), eur).note).toBe('sin comprobar');
  });
  it('gastar sin leads es lo peor al ordenar; sin datos y sin comprobar, al final', () => {
    const rows = {
      sinLeads: cplSortValue(cplCell(row({ cost30: 800 }))),
      sinLeadsPoco: cplSortValue(cplCell(row({ cost30: 50 }))),
      caro: cplSortValue(cplCell(row({ cpl30: 500, conv30: 1, cost30: 500, target: { value: 20 } }))),
      bien: cplSortValue(cplCell(row({ cpl30: 10, conv30: 5, cost30: 50, target: { value: 20 } }))),
      sinDatos: cplSortValue(cplCell(row({}))),
      noComprobado: cplSortValue(cplCell(row({ checked: false })))
    };
    const order = Object.entries(rows).sort((a, b) => b[1] - a[1]).map(([k]) => k);
    expect(order).toEqual(['sinLeads', 'sinLeadsPoco', 'caro', 'bien', 'noComprobado', 'sinDatos']);
  });
  it('cifras de una cuenta sin comprobar', () => {
    expect(checkedCount(0, false)).toEqual({ text: '—', note: 'sin comprobar' });
    expect(checkedCount(3, false)).toEqual({ text: '3', note: 'sin comprobar' });
    expect(checkedCount(0, true)).toEqual({ text: '0', note: null });
  });
});

describe('U3: reabrir (regla pura)', () => {
  const now = new Date('2026-11-29T10:00:00Z');
  const user = { id: 7, name: 'Eury', email: 'eury@kijutech.com' };
  it('solo lo que cerró o silenció una persona', () => {
    expect(reopenEffect({ status: 'abierto', evidence: {} }, { now, user, lastResponse: null, liveDuplicate: false })).toMatchObject({ ok: false, error: expect.stringMatching(/ya está abierto/) });
    expect(reopenEffect({ status: 'resuelto', evidence: {} }, { now, user, lastResponse: null, liveDuplicate: false })).toMatchObject({ ok: false, error: expect.stringMatching(/herramienta/) });
    expect(reopenEffect({ status: 'descartado', evidence: {} }, { now, user, lastResponse: 'no_es_problema', liveDuplicate: true })).toMatchObject({ ok: false, error: expect.stringMatching(/misma causa/) });
  });
  it('deja rastro de quién y cuándo, y conserva la evidencia', () => {
    const r = reopenEffect({ status: 'descartado', evidence: { lines: ['a'], reopened: [{ at: 'x', userId: 1, by: 'Otro', from: 'silenciado', undid: 'hecho' }] } }, { now, user, lastResponse: 'no_es_problema', liveDuplicate: false });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.status).toBe('abierto');
    expect(r.evidence.lines).toEqual(['a']);
    expect(r.evidence.reopened).toHaveLength(2);
    expect(r.entry).toEqual({ at: now.toISOString(), userId: 7, by: 'Eury', from: 'descartado', undid: 'no_es_problema' });
    expect(r.message).toMatch(/Falsa alarma/);
    const enc = reopenEffect({ status: 'silenciado', evidence: {} }, { now, user, lastResponse: 'encargar', liveDuplicate: false });
    expect(enc.ok && enc.message).toMatch(/tarea que se creó/);
  });
});

describe('U3: reabrir con la base de datos real', () => {
  const SLUG = 'ads-test-ux-p0';
  let tid = '';
  let userId = 0;
  const cleanup = async () => {
    const [t] = await db.select().from(tenants).where(eq(tenants.slug, SLUG));
    if (t) await db.delete(tenants).where(eq(tenants.id, t.id));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads UX P0', slug: SLUG }).returning();
    tid = t.id;
    const [u] = [...(await db.execute<{ id: number }>(sql`SELECT id FROM users ORDER BY id LIMIT 1`))];
    userId = Number(u?.id ?? 0);
  });
  afterAll(cleanup);

  const CAUSE = 'prueba-ux:fuente';
  const draft: FindingDraft = { kind: 'fuente_sin_datos', scope: 'agencia', campaignNativeId: null, causeKey: CAUSE, channel: 'parte', recipient: 'tecnico', severity: 'media', fyi: false, title: 'Fuente de prueba sin datos', lines: ['línea de prueba'], data: {}, exposure: null, confidence: 'alta' };
  const results = (findings: FindingDraft[]) => new Map([['fuente_sin_datos', { outcome: findings.length ? 'hallazgo' : 'ok', reason: null, findings, dataThrough: null } as RuleResult]]) as Map<'fuente_sin_datos', RuleResult>;
  const get = async (id: string) => (await db.select().from(adsFindings).where(eq(adsFindings.id, id)))[0];

  it('descartar, reabrir, deshacer y el rastro sobrevive a la evaluación', async () => {
    const { applyRuleResults } = await import('@/lib/ads/findings');
    const { respondToFinding, reopenFinding } = await import('@/lib/ads/decisions');
    const { activeDiscard } = await import('@/lib/ads/findings-store');
    const who = { id: userId, name: 'Prueba', email: 'prueba@kijutech.com' };
    const now = new Date();
    await applyRuleResults(tid, null, results([draft]), now);
    const [f] = await db.select().from(adsFindings).where(eq(adsFindings.tenantId, tid));
    expect(f.status).toBe('abierto');

    // Un clic equivocado en «No es un problema» lo descarta 90 días…
    await respondToFinding(tid, who, f.id, 'no_es_problema', { reason: 'clic equivocado de prueba' });
    expect((await get(f.id)).status).toBe('descartado');
    expect(await activeDiscard(tid, CAUSE, new Date())).toBe(true);

    // …y «Reabrir» lo devuelve: abierto, sin silencio ni cierre, sin descarte activo, con rastro.
    const r = await reopenFinding(tid, who, f.id);
    expect(r.message).toMatch(/Reabierto/);
    let row = await get(f.id);
    expect(row.status).toBe('abierto');
    expect(row.silencedUntil).toBeNull();
    expect(row.resolvedAt).toBeNull();
    expect(await activeDiscard(tid, CAUSE, new Date())).toBe(false);
    const trail = (row.evidence as { reopened?: { by: string; undid: string; from: string }[] }).reopened ?? [];
    expect(trail).toHaveLength(1);
    expect(trail[0]).toMatchObject({ by: 'Prueba', undid: 'no_es_problema', from: 'descartado' });
    await expect(reopenFinding(tid, who, f.id)).rejects.toThrow(/ya está abierto/);

    // «Hecho» → silenciado; «Deshacer» → abierto otra vez.
    await respondToFinding(tid, who, f.id, 'hecho', {});
    expect((await get(f.id)).status).toBe('silenciado');
    await reopenFinding(tid, who, f.id);
    row = await get(f.id);
    expect(row.status).toBe('abierto');

    // La evaluación siguiente refresca la evidencia y conserva el rastro.
    await applyRuleResults(tid, null, results([draft]), new Date());
    row = await get(f.id);
    expect((row.evidence as { reopened?: unknown[] }).reopened).toHaveLength(2);
    expect((row.evidence as { lines?: string[] }).lines).toEqual(['línea de prueba']);

    // Un descartado viejo de la misma causa no se reabre si ya hay uno vivo.
    const [old] = await db.insert(adsFindings).values({ tenantId: tid, scope: 'agencia', kind: 'fuente_sin_datos', causeKey: CAUSE, channel: 'parte', recipient: 'tecnico', title: 'viejo', status: 'descartado' }).returning();
    await expect(reopenFinding(tid, who, old.id)).rejects.toThrow(/misma causa/);

    // Lo que resolvió la herramienta no se reabre a mano.
    await applyRuleResults(tid, null, results([]), new Date());
    expect((await get(f.id)).status).toBe('resuelto');
    await expect(reopenFinding(tid, who, f.id)).rejects.toThrow(/herramienta/);
  }, 60_000);
});
