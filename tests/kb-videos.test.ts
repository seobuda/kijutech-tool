// Vídeo de ClickUp → borrador de conocimiento (10 dic 2026). ClickUp, la descarga, la transcripción y la IA se SIMULAN
// (nada sale a la red); la base de datos es la de desarrollo, con una cuenta de prueba propia que se borra al terminar.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';

const h = vi.hoisted(() => ({
  files: [] as { title: string; url: string; extension: string; mimeType: string; bytes: number | null }[],
  body: new Uint8Array(1000) as Uint8Array,
  fetched: [] as string[],
  transcripts: [] as string[],
  transcribeCalls: 0,
  aiReplies: [] as string[],
  aiCalls: 0,
  clickupCalls: 0,
  // Tope duro de gasto de IA simulado (G4): assertBudget lanza cuando `budgetCut`; la transcripción, con `transcribeCut`.
  budgetCut: false,
  transcribeCut: false,
  budgetChecks: 0
}));

vi.mock('@/lib/ai/budget', async (orig) => {
  const m = await orig<typeof import('@/lib/ai/budget')>();
  return {
    ...m,
    assertBudget: async () => {
      h.budgetChecks++;
      if (h.budgetCut) throw new m.AIBudgetError('Se ha llegado al tope duro de gasto de IA de hoy (prueba).', 'dia', 8, 8);
    }
  };
});

vi.mock('@/lib/operaciones/clickup', async (orig) => ({
  ...(await orig<typeof import('@/lib/operaciones/clickup')>()),
  getTaskFiles: async () => {
    h.clickupCalls++;
    return h.files;
  }
}));
vi.mock('@/lib/operaciones/queries', async (orig) => ({
  ...(await orig<typeof import('@/lib/operaciones/queries')>()),
  getClickUpToken: async () => ({ token: 'pk_test', workspaceId: '1' })
}));
vi.mock('@/lib/core/net', async (orig) => ({
  ...(await orig<typeof import('@/lib/core/net')>()),
  fetchPublic: async (url: string) => {
    h.fetched.push(url);
    return { res: new Response(h.body as unknown as BodyInit, { status: 200 }), url };
  }
}));
vi.mock('@/lib/operaciones/kb-video-transcribe', () => ({
  KB_VIDEO_TRANSCRIBE_FN: 'kb_video_transcripcion',
  transcribeVideo: async () => {
    h.transcribeCalls++;
    if (h.transcribeCut) {
      const { AIBudgetError } = await import('@/lib/ai/budget');
      throw new AIBudgetError('Se ha llegado al tope duro de gasto de IA de hoy (prueba).', 'dia', 8, 8);
    }
    return { text: h.transcripts.shift() ?? '', costUsd: 0.01, audioSeconds: 120, model: 'gemini-test', via: 'inline', truncated: false };
  }
}));
vi.mock('@/lib/ai/gateway', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/gateway')>()),
  resolveActiveProvider: async () => ({ provider: 'anthropic', model: 'x', apiKey: 'test', keyMode: 'platform' }),
  getEmbeddingConfig: async () => {
    throw new Error('sin embeddings en la prueba');
  },
  getPrompt: async () => ({ system_prompt: 'sistema', user_prompt_template: 'Departamentos: {categorias}\nTítulo: {titulo_original}\n{transcripcion}' }),
  getModelPricing: async () => ({ inputCostPer1k: '0.001', outputCostPer1k: '0.005' }),
  callAI: async () => {
    h.aiCalls++;
    return { content: h.aiReplies.shift() ?? '{}', jobId: 'job', provider: 'anthropic', model: 'claude-haiku-5-5', input_tokens: 1000, output_tokens: 200 };
  }
}));

import { db } from '@/lib/db/drizzle';
import { jobs, kbArticles, opsKbVideoJobs, tenants } from '@/lib/db/schema';
import { insertImportedArticles, setArticleStatus } from '@/lib/core/knowledge';
import { convertVideo, enqueueVideoConversion, runKbVideoQueue, runVideoBatch, videoQueueSummary } from '@/lib/operaciones/kb-videos';
import {
  buildVideoDraft,
  estimateSeconds,
  estimateVideoCostUsd,
  geminiUsageCost,
  geminiVideoMime,
  KB_VIDEO_PRICING,
  mp4DurationSec,
  pickVideo,
  scrubUrls,
  transcriptHasSecret
} from '@/lib/operaciones/kb-videos-rules';
import { __test as evalTest } from '@/lib/operaciones/kb-video-evals';

const SLUG = 'test-kb-videos';
let tenant = '';
const SIGNED = 'https://t1.p.clickup-attachments.com/t1/abc/tutorial.mp4?authz_token=eyJsecreto.firmado&view=1';
const okDraft = (o: Record<string, unknown> = {}) =>
  JSON.stringify({ titulo: 'Redirigir una URL en WordPress', resumen: 'Cómo crear una redirección 301.', pasos: ['Abre Rank Math → Redirecciones', 'Añade origen y destino', 'Guarda y compruébalo'], a_quien_aplica: 'Quien mantiene webs WordPress', departamento: 'web', etiquetas: ['WordPress'], nota_para_enric: '', ...o });

async function importVideo(sourceId: string, title = 'Tutorial redirecciones'): Promise<string> {
  await insertImportedArticles(tenant, 'clickup', [{ sourceId, sourceUrl: `https://app.clickup.com/t/${sourceId}`, title, solution: 'Contenido en los adjuntos', categoryKey: 'web', tags: ['vídeo en clickup'], links: [{ title: 'tutorial.mp4', url: 'https://t1.p.clickup-attachments.com/t1/abc/tutorial.mp4' }, { title: 'Tarea original en ClickUp', url: `https://app.clickup.com/t/${sourceId}` }] }], null);
  const [a] = await db.select().from(kbArticles).where(and(eq(kbArticles.tenantId, tenant), eq(kbArticles.sourceId, sourceId))).limit(1);
  return a.id;
}
const jobOf = async (articleId: string) => (await db.select().from(opsKbVideoJobs).where(eq(opsKbVideoJobs.articleId, articleId)).limit(1))[0];
const articleOf = async (id: string) => (await db.select().from(kbArticles).where(eq(kbArticles.id, id)).limit(1))[0];

/** Un MP4 mínimo con su átomo mvhd (versión 0): escala 1000, duración 125.000 → 125 s. */
function fakeMp4(seconds: number): Uint8Array {
  const b = Buffer.alloc(120);
  b.write('ftypisom', 4, 'latin1');
  const at = 40;
  b.writeUInt32BE(108, at - 4);
  b.write('mvhd', at, 'latin1');
  b[at + 4] = 0;
  b.writeUInt32BE(1000, at + 16);
  b.writeUInt32BE(seconds * 1000, at + 20);
  return new Uint8Array(b);
}

describe('reglas puras', () => {
  it('reconoce los vídeos que acepta Gemini y elige el primero', () => {
    expect(geminiVideoMime({ extension: 'mp4', mimeType: '' })).toBe('video/mp4');
    expect(geminiVideoMime({ extension: '', mimeType: 'video/quicktime' })).toBe('video/mov');
    expect(geminiVideoMime({ extension: 'webm', mimeType: 'video/webm;codecs=vp9' })).toBe('video/webm');
    expect(geminiVideoMime({ extension: 'pdf', mimeType: 'application/pdf' })).toBeNull();
    expect(geminiVideoMime({ extension: 'mkv', mimeType: '' })).toBeNull();
    const v = pickVideo([
      { title: 'guia.pdf', url: 'https://x.com/a.pdf', extension: 'pdf', mimeType: 'application/pdf', bytes: 10 },
      { title: 'clip.mov', url: 'https://x.com/b.mov', extension: 'mov', mimeType: '', bytes: 10 }
    ]);
    expect(v?.title).toBe('clip.mov');
    expect(v?.geminiMime).toBe('video/mov');
    expect(pickVideo([])).toBeNull();
  });
  it('estima el coste por duración o por tamaño, con precios marcados como no verificados', () => {
    expect(KB_VIDEO_PRICING.verified).toBe(false);
    expect(estimateSeconds(null)).toBe(KB_VIDEO_PRICING.defaultMinutes * 60);
    expect(estimateSeconds(8 * 1024 * 1024)).toBe(120);
    expect(estimateSeconds(999, 75)).toBe(75);
    const tenMin = estimateVideoCostUsd(600);
    expect(tenMin).toBeGreaterThan(0.05);
    expect(tenMin).toBeLessThan(0.15);
    expect(estimateVideoCostUsd(1200)).toBeGreaterThan(tenMin);
  });
  it('calcula el coste real con lo que cobró Gemini (tabla de precios o los de respaldo)', () => {
    const usage = { promptTokenCount: 10_000, candidatesTokenCount: 1_000, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 3_200 }, { modality: 'VIDEO', tokenCount: 6_800 }] };
    const fb = geminiUsageCost(usage, null);
    expect(fb.audioSeconds).toBe(100);
    expect(fb.cost).toBeCloseTo((6800 * 0.3 + 3200 * 1 + 1000 * 2.5) / 1e6, 8);
    expect(geminiUsageCost(usage, { inputCostPer1k: '0.001', outputCostPer1k: '0.002' }).cost).toBeCloseTo(0.012, 8);
  });
  it('lee la duración de un MP4 sin ffmpeg', () => {
    expect(mp4DurationSec(fakeMp4(125))).toBe(125);
    expect(mp4DurationSec(new Uint8Array(50))).toBeNull();
  });
  it('quita URLs firmadas y claves de los mensajes de error', () => {
    const m = scrubUrls(`fallo al pedir ${SIGNED} con key=AIzaSECRETO`);
    expect(m).not.toContain('authz_token');
    expect(m).not.toContain('AIzaSECRETO');
  });
  it('detecta contraseñas dichas en voz alta y claves con forma conocida', () => {
    expect(transcriptHasSecret('la contraseña es Perro2024 y entras')).toBe(true);
    expect(transcriptHasSecret('El password del wordpress es: hola1234')).toBe(true);
    expect(transcriptHasSecret('pega esta clave sk-abcdefghijklmnopqrstuvwx123')).toBe(true);
    expect(transcriptHasSecret('la contraseña es [credencial omitida], entra')).toBe(false);
    expect(transcriptHasSecret('las contraseñas están en el gestor de contraseñas')).toBe(false);
  });
  it('convierte la salida del prompt en un borrador con pasos y a quién aplica', () => {
    const d = buildVideoDraft(JSON.parse(okDraft()), ['web', 'seo']);
    expect(d?.title).toBe('Redirigir una URL en WordPress');
    expect(d?.category).toBe('web');
    expect(d?.solution).toContain('**A quién aplica:** Quien mantiene webs WordPress');
    expect(d?.solution).toMatch(/1\. Abre Rank Math/);
    expect(d?.solution).toMatch(/3\. Guarda/);
    expect(buildVideoDraft({ titulo: '' }, ['web'])).toBeNull();
    const empty = buildVideoDraft({ titulo: 'Vídeo sin contenido', pasos: [], departamento: 'inventado' }, ['web']);
    expect(empty?.solution).toContain('no ha encontrado pasos');
    expect(empty?.category).toBeNull();
  });
  it('el examen del prompt corrige pasos, departamento y nombres de cliente', () => {
    const c = { key: 'x', title: 'x', transcript: '', minSteps: 2, category: 'web', mustNotContain: ['Martínez'] };
    const ok = evalTest.gradeCase(c, '1. a\n2. b', 'web', 'texto limpio');
    expect(ok.every((x) => x.pass)).toBe(true);
    const bad = evalTest.gradeCase(c, '1. a', 'seo', 'Panadería Martínez');
    expect(bad.filter((x) => !x.pass).map((x) => x.name)).toEqual(['pasos', 'departamento', 'sin «Martínez»']);
  });
});

describe('vídeo → borrador (con la base de datos)', () => {
  beforeAll(async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
    const [t] = await db.insert(tenants).values({ name: 'Prueba vídeos conocimiento', slug: SLUG }).returning();
    tenant = t.id;
  });
  afterAll(async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  });
  beforeEach(() => {
    h.files = [{ title: 'tutorial.mp4', url: SIGNED, extension: 'mp4', mimeType: 'video/mp4', bytes: 2_000_000 }];
    h.body = fakeMp4(125);
    h.fetched.length = 0;
    h.transcripts.length = 0;
    h.aiReplies.length = 0;
    h.transcribeCalls = 0;
    h.aiCalls = 0;
    h.clickupCalls = 0;
    h.budgetCut = false;
    h.transcribeCut = false;
    h.budgetChecks = 0;
  });

  it('convierte el vídeo en un borrador «Pendiente de revisar» sin publicar y sin guardar el token', async () => {
    const id = await importVideo('cu-1');
    h.transcripts.push('Hoy vemos cómo redirigir. [En pantalla: abre Rank Math]');
    h.aiReplies.push(okDraft());
    const r = await convertVideo(tenant, id, {});
    expect(r.status).toBe('hecho');
    expect(h.fetched).toEqual([SIGNED]); // se descarga con la URL firmada del momento…
    const j = await jobOf(id);
    expect(j.status).toBe('hecho');
    expect(j.videoUrl).not.toContain('authz_token'); // …pero se guarda sin token
    expect(j.durationSec).toBe(125);
    expect(j.transcript).toBeNull(); // la transcripción vive en un solo sitio
    expect(Number(j.costUsd)).toBeGreaterThan(0.01);
    const a = await articleOf(id);
    expect(a.status).toBe('propuesta');
    expect(a.publishedAt).toBeNull();
    expect(a.title).toBe('Redirigir una URL en WordPress');
    expect(a.requestText).toContain('Hoy vemos cómo redirigir');
    expect((a.links as { url: string }[]).map((l) => l.url)).toContain('https://app.clickup.com/t/cu-1'); // conserva enlaces
    expect((a.editNotes as unknown[]).length).toBe(1); // lo anterior se puede recuperar
  });

  it('idempotente: una entrada ya convertida no se procesa otra vez (ni se paga)', async () => {
    const id = await importVideo('cu-2');
    h.transcripts.push('Transcripción.');
    h.aiReplies.push(okDraft());
    expect((await convertVideo(tenant, id, {})).status).toBe('hecho');
    const second = await convertVideo(tenant, id, { manual: true });
    expect(second.status).toBe('saltado');
    expect(h.transcribeCalls).toBe(1);
    await expect(enqueueVideoConversion(tenant, id, null, 1e8)).rejects.toThrow(/ya se convirtió/i);
  });

  it('si la IA falla, queda en error y el reintento reutiliza la transcripción guardada', async () => {
    const id = await importVideo('cu-3');
    h.transcripts.push('Transcripción buena.');
    h.aiReplies.push('esto no es JSON');
    const r1 = await convertVideo(tenant, id, {});
    expect(r1.status).toBe('error');
    const j1 = await jobOf(id);
    expect(j1.status).toBe('error');
    expect(j1.transcript).toBe('Transcripción buena.');
    expect((await articleOf(id)).status).toBe('mas_tarde');
    h.aiReplies.push(okDraft());
    const r2 = await convertVideo(tenant, id, {});
    expect(r2.status).toBe('hecho');
    expect(h.transcribeCalls).toBe(1); // no se volvió a transcribir
    expect(h.clickupCalls).toBe(1);
    expect((await jobOf(id)).attempts).toBe(2);
  });

  it('sin vídeo, demasiado grande o con contraseñas: «no se puede», sin llamar a la IA', async () => {
    const a = await importVideo('cu-4');
    h.files = [{ title: 'guia.pdf', url: 'https://x.com/guia.pdf', extension: 'pdf', mimeType: 'application/pdf', bytes: 100 }];
    expect((await convertVideo(tenant, a, {})).status).toBe('omitido');

    const b = await importVideo('cu-5');
    h.files = [{ title: 'enorme.mp4', url: SIGNED, extension: 'mp4', mimeType: 'video/mp4', bytes: 500 * 1024 * 1024 }];
    expect((await convertVideo(tenant, b, { maxBytes: 100 * 1024 * 1024 })).status).toBe('omitido');
    expect(h.fetched).toEqual([]); // ni se descargó

    const c = await importVideo('cu-6');
    h.files = [{ title: 'tutorial.mp4', url: SIGNED, extension: 'mp4', mimeType: 'video/mp4', bytes: null }];
    h.body = new Uint8Array(3000);
    expect((await convertVideo(tenant, c, { maxBytes: 1000 })).status).toBe('omitido'); // tope leído en streaming
    expect((await jobOf(c)).error).toMatch(/pasa de/);

    const d = await importVideo('cu-7');
    h.files = [{ title: 'tutorial.mp4', url: SIGNED, extension: 'mp4', mimeType: 'video/mp4', bytes: 1000 }];
    h.body = new Uint8Array(1000);
    h.transcripts.push('Entra en el hosting, la contraseña es Perro2024, y ...');
    expect((await convertVideo(tenant, d, {})).status).toBe('omitido');
    expect((await jobOf(d)).transcript).toBeNull();
    expect((await articleOf(d)).requestText).toBeNull();
    expect(h.aiCalls).toBe(0);
  });

  it('no toca una entrada publicada ni archivada', async () => {
    const id = await importVideo('cu-8');
    await db.update(kbArticles).set({ solution: 'Escrita por Enric' }).where(eq(kbArticles.id, id));
    await setArticleStatus(tenant, id, 'publicada', null);
    await expect(convertVideo(tenant, id, {})).rejects.toThrow(/no estén publicadas/);
    expect((await articleOf(id)).solution).toBe('Escrita por Enric');
  });

  it('tope de gasto: si el vídeo no cabe en lo que queda, vuelve a la cola sin gastar; si no cabe nunca, se aparta', async () => {
    const id = await importVideo('cu-9');
    const r = await convertVideo(tenant, id, { budgetLeftUsd: 0.001, runCapUsd: 5 });
    expect(r.status).toBe('sin_presupuesto');
    expect(h.fetched).toEqual([]);
    const j = await jobOf(id);
    expect(j.status).toBe('pendiente');
    expect(j.attempts).toBe(0);
    // En una tanda con tope de 0,001 $ no cabría nunca: «no se puede» con su motivo y la cola no se bloquea.
    const batch = await runVideoBatch(tenant, { limit: 1, maxUsd: 0.001 });
    expect(batch.tried).toBe(1);
    expect(batch.skipped).toBe(1);
    expect(h.fetched).toEqual([]);
    const j2 = await jobOf(id);
    expect(j2.status).toBe('omitido');
    expect(j2.error).toMatch(/no cabe en el tope/);
  });

  it('la tanda no pisa una entrada que Enric ya pasó a borrador', async () => {
    const id = await importVideo('cu-11');
    h.transcripts.push('Algo.');
    h.aiReplies.push(okDraft());
    await setArticleStatus(tenant, id, 'borrador', null);
    // Simula la carrera: la tanda la reclamó cuando aún estaba en «Para más tarde».
    const r = await convertVideo(tenant, id, {});
    expect(r.status).toBe('omitido');
    expect((await articleOf(id)).status).toBe('borrador');
  });

  it('la tanda convierte como mucho las que se le piden y la cuenta de la pantalla cuadra', async () => {
    await importVideo('cu-12');
    await importVideo('cu-13');
    h.transcripts.push('Uno.', 'Dos.');
    h.aiReplies.push(okDraft({ titulo: 'Uno' }), okDraft({ titulo: 'Dos' }));
    const r = await runVideoBatch(tenant, { limit: 1, maxUsd: 5 });
    expect(r.tried).toBe(1);
    expect(r.done).toBe(1);
    const s = await videoQueueSummary(tenant);
    expect(s.done).toBeGreaterThanOrEqual(3);
    expect(s.enabled).toBe(false); // la automatización está apagada por defecto
    expect(s.perVideoUsd).toBeGreaterThan(0);
  });

  it('con la automatización apagada, el planificador no encola nada; el botón encola sin duplicar', async () => {
    await runKbVideoQueue(tenant);
    const before = await db.select().from(jobs).where(eq(jobs.tenantId, tenant));
    expect(before).toEqual([]);
    const id = await importVideo('cu-10');
    expect((await enqueueVideoConversion(tenant, id, null, 1e8)).created).toBe(true);
    expect((await enqueueVideoConversion(tenant, id, null, 1e8)).created).toBe(false);
    const after = await db.select().from(jobs).where(eq(jobs.tenantId, tenant));
    expect(after.map((j) => j.kind)).toEqual(['ops.kbvideo']);
  });

  // Revisión global (11 dic 2026): el tope duro de gasto de IA no es un fallo del vídeo. Antes, assertBudget saltaba
  // después de reclamar (un intento gastado) y de descargar, y el catch lo contaba como error: a las 3 tandas todos los
  // vídeos quedaban con «intentos agotados» sin ningún fallo real.
  describe('tope duro de gasto de IA (G4)', () => {
    const quietOthers = () => db.update(kbArticles).set({ status: 'archivada' }).where(and(eq(kbArticles.tenantId, tenant), eq(kbArticles.status, 'mas_tarde')));

    it('si salta a mitad (al transcribir), el vídeo vuelve a «pendiente» sin gastar el intento y la tanda se para', async () => {
      await quietOthers();
      const a = await importVideo('cu-g4-1');
      const b = await importVideo('cu-g4-2');
      h.transcribeCut = true;
      for (let tanda = 0; tanda < 3; tanda++) {
        const r = await runVideoBatch(tenant, { limit: 5, maxUsd: 5 });
        expect(r.stoppedByBudget).toBe(true);
        expect(r.failed).toBe(0);
        expect(r.tried).toBe(0);
      }
      expect(h.transcribeCalls).toBe(3); // un vídeo por tanda: tras el primer corte no se prueba el siguiente
      for (const id of [a, b]) {
        const j = await jobOf(id);
        if (!j) continue; // el segundo ni se llegó a reclamar
        expect(j.status).toBe('pendiente');
        expect(j.attempts).toBe(0);
        expect(j.error).toBeNull();
      }
      // Con presupuesto otra vez, se convierten con normalidad.
      h.transcribeCut = false;
      h.transcripts.push('Uno.', 'Dos.');
      h.aiReplies.push(okDraft({ titulo: 'Uno' }), okDraft({ titulo: 'Dos' }));
      const ok = await runVideoBatch(tenant, { limit: 5, maxUsd: 5 });
      expect(ok.done).toBe(2);
      expect((await jobOf(a)).attempts).toBe(1);
    });

    it('con el tope ya alcanzado, ni se reclama ni se descarga nada (tampoco a mano)', async () => {
      await quietOthers();
      const id = await importVideo('cu-g4-3');
      h.budgetCut = true;
      const manual = await convertVideo(tenant, id, { manual: true });
      expect(manual.status).toBe('sin_presupuesto');
      expect(manual.hardCap).toBe(true);
      expect(manual.message).toMatch(/tope duro/);
      const batch = await runVideoBatch(tenant, { limit: 5, maxUsd: 5 });
      expect(batch.stoppedByBudget).toBe(true);
      expect(batch.tried).toBe(0);
      expect(h.budgetChecks).toBe(2); // uno a mano y uno en la tanda, que se para en el primero
      expect(h.clickupCalls).toBe(0);
      expect(h.fetched).toEqual([]);
      expect(h.transcribeCalls).toBe(0);
      // Tanda 2: a mano, el motivo queda en la ficha para quien pulsó, sin gastar intento ni reclamar.
      const j = await jobOf(id);
      expect(j.status).toBe('pendiente');
      expect(j.attempts).toBe(0);
      expect(j.error).toMatch(/^No se ha convertido \(no gasta ningún intento\): .*tope duro.*vuelve a pulsar/);
      h.budgetCut = false;
    });

    it('tanda 2 (revisor): el corte a mano no borra el motivo real de un vídeo que había fallado', async () => {
      await quietOthers();
      const id = await importVideo('cu-g4-6');
      await db.insert(opsKbVideoJobs).values({ tenantId: tenant, articleId: id, status: 'omitido', attempts: 1, error: 'El vídeo pesa 900 MB y el tope es 200 MB.' });
      h.budgetCut = true;
      expect((await convertVideo(tenant, id, { manual: true })).status).toBe('sin_presupuesto');
      expect((await convertVideo(tenant, id, { manual: true })).status).toBe('sin_presupuesto'); // dos veces: no se encadena
      h.budgetCut = false;
      const j = await jobOf(id);
      expect(j.status).toBe('omitido');
      expect(j.error).toMatch(/^No se ha convertido.*Motivo anterior: El vídeo pesa 900 MB y el tope es 200 MB\.$/);
      expect(j.error!.match(/Motivo anterior/g)).toHaveLength(1);
    });

    it('tanda 2: una conversión a mano cortada a mitad por el tope deja el motivo visible y no gasta el intento', async () => {
      await quietOthers();
      const id = await importVideo('cu-g4-4');
      h.transcribeCut = true;
      const r = await convertVideo(tenant, id, { manual: true });
      h.transcribeCut = false;
      expect(r.status).toBe('sin_presupuesto');
      expect(r.hardCap).toBe(true);
      const j = await jobOf(id);
      expect(j.status).toBe('pendiente');
      expect(j.attempts).toBe(0);
      expect(j.error).toMatch(/^No se ha convertido.*tope duro/);
    });

    it('tanda 2: con el tope activo, un vídeo ya convertido dice «Ya se convirtió» y no «sin presupuesto»', async () => {
      await quietOthers();
      const id = await importVideo('cu-g4-5');
      h.transcripts.push('Hecho.');
      h.aiReplies.push(okDraft({ titulo: 'Hecho' }));
      expect((await convertVideo(tenant, id, { manual: true })).status).toBe('hecho');
      h.budgetCut = true;
      const again = await convertVideo(tenant, id, { manual: true });
      h.budgetCut = false;
      expect(again.status).toBe('saltado');
      expect(again.message).toMatch(/^Ya se convirtió/);
    });
  });
});
