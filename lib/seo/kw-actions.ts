'use server';

import { randomUUID } from 'crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import {
  projects,
  seoKwClusterKeywords,
  seoKwClusters,
  seoKwCompetitors,
  seoKwProgress,
  seoKwRaw,
  seoShareTokens,
  type NewSeoKwProgress
} from '@/lib/db/schema';
import { KW_STEPS, assertUserInProjectTenant, ensureKwStepInProgress, setKwStepStatus, upsertStageStatus, requireEditPermission } from '@/lib/seo/access';
import { getKwCompetitors, getKwRaw, getKwStepProgress, getShareToken } from '@/lib/seo/kw-queries';
import { buildSeRankingInstructions, buildTutorPrompt } from '@/lib/seo/kw-instructions';
import { publicError } from '@/lib/errors';

async function findRawKeywordMatch(projectId: string, keywordText: string) {
  const normalized = keywordText.trim().toLowerCase();
  if (!normalized) {
    return null;
  }

  const rows = await db
    .select()
    .from(seoKwRaw)
    .where(eq(seoKwRaw.projectId, projectId));

  return rows.find((r) => r.keyword.trim().toLowerCase() === normalized) ?? null;
}

// ---------------------------------------------------------------------------
// Paso 1 — Competidores
// ---------------------------------------------------------------------------

export async function saveTargetKeyword(projectId: string, keyword: string) {
  await assertUserInProjectTenant(projectId);

  const current = await getKwStepProgress(projectId, 'competitors');
  await setKwStepStatus(projectId, 'competitors', current?.status ?? 'in_progress', {
    targetKeyword: keyword
  });
}

async function assertCompetitorAccess(id: string) {
  await requireEditPermission();
  const [competitor] = await db
    .select()
    .from(seoKwCompetitors)
    .where(eq(seoKwCompetitors.id, id))
    .limit(1);

  if (!competitor) {
    throw new Error('Competidor no encontrado');
  }

  await assertUserInProjectTenant(competitor.projectId);
  return competitor;
}

export async function addKwCompetitor(
  projectId: string,
  data: { name: string; url: string; position: number | null }
) {
  await assertUserInProjectTenant(projectId);

  const progress = await getKwStepProgress(projectId, 'competitors');
  const targetKeyword = progress?.targetKeyword?.trim();
  if (!targetKeyword) {
    throw new Error('Guarda primero la keyword objetivo antes de añadir competidores');
  }

  const existing = await getKwCompetitors(projectId);
  const nextOrder =
    existing.length > 0 ? Math.max(...existing.map((c) => c.order)) + 1 : 0;

  const [competitor] = await db
    .insert(seoKwCompetitors)
    .values({
      projectId,
      name: data.name,
      url: data.url,
      targetKeyword,
      position: data.position,
      order: nextOrder
    })
    .returning();

  await ensureKwStepInProgress(projectId, 'competitors');

  return competitor;
}

export async function updateKwCompetitor(
  id: string,
  data: { name: string; url: string; position: number | null }
) {
  await assertCompetitorAccess(id);

  await db
    .update(seoKwCompetitors)
    .set({ name: data.name, url: data.url, position: data.position })
    .where(eq(seoKwCompetitors.id, id));
}

export async function deleteKwCompetitor(id: string) {
  await assertCompetitorAccess(id);
  await db.delete(seoKwCompetitors).where(eq(seoKwCompetitors.id, id));
}

export async function completeStep1(projectId: string) {
  await assertUserInProjectTenant(projectId);

  const competitors = await getKwCompetitors(projectId);
  if (competitors.length < 3) {
    throw new Error('Necesitas al menos 3 competidores para completar este paso');
  }

  const [project] = await db
    .select({ location: projects.location })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  const instructionsText = buildSeRankingInstructions(
    competitors.map((c) => c.url),
    project?.location ?? null
  );
  await setKwStepStatus(projectId, 'competitors', 'completed', { instructionsText });

  return { instructionsText };
}

export async function resetStep1(projectId: string) {
  await assertUserInProjectTenant(projectId);

  await db.delete(seoKwCompetitors).where(eq(seoKwCompetitors.projectId, projectId));
  await setKwStepStatus(projectId, 'competitors', 'pending', {
    targetKeyword: null,
    instructionsText: null
  });
}

// ---------------------------------------------------------------------------
// Paso 2 — Extracción de keywords
// ---------------------------------------------------------------------------

export async function importKwRaw(projectId: string, rawText: string) {
  await assertUserInProjectTenant(projectId);

  const lines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const existing = await getKwRaw(projectId);
  const existingKeys = new Set(existing.map((r) => r.keyword.trim().toLowerCase()));
  const seenInBatch = new Set<string>();

  const toInsert: { projectId: string; keyword: string; monthlyVolume: number | null }[] = [];

  for (const line of lines) {
    const [kwPart, volPart] = line.split(',').map((p) => p?.trim());
    if (!kwPart) {
      continue;
    }
    const key = kwPart.toLowerCase();
    if (existingKeys.has(key) || seenInBatch.has(key)) {
      continue;
    }
    seenInBatch.add(key);

    let volume: number | null = null;
    if (volPart) {
      const parsed = parseInt(volPart.replace(/\D/g, ''), 10);
      volume = Number.isFinite(parsed) ? parsed : null;
    }

    toInsert.push({ projectId, keyword: kwPart, monthlyVolume: volume });
  }

  let inserted: (typeof seoKwRaw.$inferSelect)[] = [];
  if (toInsert.length > 0) {
    inserted = await db.insert(seoKwRaw).values(toInsert).returning();
  }

  await ensureKwStepInProgress(projectId, 'keywords');

  return inserted;
}

export type SeRankingCsvRow = {
  keyword: string;
  difficulty: number | null;
  position: number | null;
  prevPosition: number | null;
  volume: number | null;
  serpFeatures: string | null;
  url: string | null;
};

export async function importKwRawFromCSV(projectId: string, rows: SeRankingCsvRow[]) {
  await assertUserInProjectTenant(projectId);

  const inserted: (typeof seoKwRaw.$inferSelect)[] = [];

  for (const row of rows) {
    const keyword = row.keyword.trim();
    if (!keyword) {
      continue;
    }

    const values = {
      monthlyVolume: row.volume,
      serankingPosition: row.position,
      serankingPrevPosition: row.prevPosition,
      serankingDifficulty: row.difficulty,
      serankingUrl: row.url,
      serankingSerpFeatures: row.serpFeatures,
      source: 'seranking_csv'
    };

    const [result] = await db
      .insert(seoKwRaw)
      .values({ projectId, keyword, ...values })
      .onConflictDoUpdate({
        target: [seoKwRaw.projectId, seoKwRaw.keyword],
        set: values
      })
      .returning();

    inserted.push(result);
  }

  await ensureKwStepInProgress(projectId, 'keywords');

  return inserted;
}

export async function addKwRawManual(
  projectId: string,
  keyword: string,
  volume: number | null
) {
  await assertUserInProjectTenant(projectId);

  const [row] = await db
    .insert(seoKwRaw)
    .values({ projectId, keyword, monthlyVolume: volume })
    .returning();
  await ensureKwStepInProgress(projectId, 'keywords');

  return row;
}

async function assertRawAccess(id: string) {
  await requireEditPermission();
  const [row] = await db.select().from(seoKwRaw).where(eq(seoKwRaw.id, id)).limit(1);
  if (!row) {
    throw new Error('Keyword no encontrada');
  }
  await assertUserInProjectTenant(row.projectId);
  return row;
}

export async function deleteKwRaw(id: string) {
  await assertRawAccess(id);
  await db.delete(seoKwRaw).where(eq(seoKwRaw.id, id));
}

export async function updateKwRawVolume(id: string, volume: number | null) {
  await assertRawAccess(id);
  await db.update(seoKwRaw).set({ monthlyVolume: volume }).where(eq(seoKwRaw.id, id));
}

export async function completeStep2(projectId: string) {
  await assertUserInProjectTenant(projectId);

  const rawKeywords = await getKwRaw(projectId);
  if (rawKeywords.length < 10) {
    throw new Error('Necesitas al menos 10 keywords para completar este paso');
  }

  const tutorText = buildTutorPrompt(
    rawKeywords.map((k) => ({ keyword: k.keyword, monthlyVolume: k.monthlyVolume }))
  );
  await setKwStepStatus(projectId, 'keywords', 'completed', { tutorText });

  return { tutorText };
}

export async function resetStep2(projectId: string) {
  await assertUserInProjectTenant(projectId);

  await db.delete(seoKwRaw).where(eq(seoKwRaw.projectId, projectId));
  await setKwStepStatus(projectId, 'keywords', 'pending', { tutorText: null });
}

// ---------------------------------------------------------------------------
// Paso 3 — Clustering con IA
// ---------------------------------------------------------------------------

export async function saveStep3Notes(projectId: string, notes: string) {
  await assertUserInProjectTenant(projectId);

  const current = await getKwStepProgress(projectId, 'clustering');
  await setKwStepStatus(projectId, 'clustering', current?.status ?? 'in_progress', { notes });
}

export async function completeStep3(projectId: string) {
  await assertUserInProjectTenant(projectId);
  await setKwStepStatus(projectId, 'clustering', 'completed');
}

export async function resetStep3(projectId: string) {
  await assertUserInProjectTenant(projectId);
  await setKwStepStatus(projectId, 'clustering', 'pending', { notes: null });
}

// ---------------------------------------------------------------------------
// Paso 4 — Mapa de clusters
// ---------------------------------------------------------------------------

type ClusterInput = {
  title: string;
  targetUrl: string | null;
  difficulty: string | null;
  priority: number;
  notes: string | null;
  clientNote: string | null;
};

// M2 (auditoría 11 dic): `data` llega del navegador. Se construye campo a campo con zod (que descarta todo lo demás),
// así un `projectId` o un `id` colados dentro de `data` nunca llegan a la base: el guard valida el primer argumento.
const optText = (max: number) => z.string().max(max).nullable();
const clusterInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  targetUrl: optText(500),
  difficulty: optText(20),
  priority: z.number().int().min(-1_000_000).max(1_000_000).catch(0),
  notes: z.string().max(20_000).nullable(),
  clientNote: z.string().max(20_000).nullable()
});
const clusterKeywordSchema = z.object({
  keyword: z.string().trim().min(1).max(255),
  monthlyVolume: z.number().int().min(0).nullable(),
  isPrimary: z.boolean()
});

function pickClusterInput(data: unknown): ClusterInput {
  const r = clusterInputSchema.safeParse(data);
  if (!r.success) throw new Error('Datos del cluster no válidos');
  return r.data;
}

async function assertClusterAccess(id: string) {
  await requireEditPermission();
  const [cluster] = await db
    .select()
    .from(seoKwClusters)
    .where(eq(seoKwClusters.id, id))
    .limit(1);

  if (!cluster) {
    throw new Error('Cluster no encontrado');
  }

  await assertUserInProjectTenant(cluster.projectId);
  return cluster;
}

export async function createKwCluster(projectId: string, data: ClusterInput) {
  await assertUserInProjectTenant(projectId);

  const [cluster] = await db
    .insert(seoKwClusters)
    .values({ ...pickClusterInput(data), projectId })
    .returning();
  await ensureKwStepInProgress(projectId, 'clusters');

  return { ...cluster, keywords: [] };
}

export async function updateKwCluster(id: string, data: ClusterInput) {
  await assertClusterAccess(id);
  const [cluster] = await db
    .update(seoKwClusters)
    .set(pickClusterInput(data))
    .where(eq(seoKwClusters.id, id))
    .returning();
  return cluster;
}

export async function deleteKwCluster(id: string) {
  await assertClusterAccess(id);
  await db.delete(seoKwClusters).where(eq(seoKwClusters.id, id));
}

export async function updateKwClusterStatus(id: string, status: string) {
  await assertClusterAccess(id);
  await db.update(seoKwClusters).set({ status }).where(eq(seoKwClusters.id, id));
}

export async function updateClientNote(clusterId: string, note: string) {
  await assertClusterAccess(clusterId);
  await db.update(seoKwClusters).set({ clientNote: note }).where(eq(seoKwClusters.id, clusterId));
}

const STRATEGY_FIELD_COLUMNS = {
  destination: 'destination',
  content_type: 'contentType',
  search_intent: 'searchIntent',
} as const;
type StrategyField = keyof typeof STRATEGY_FIELD_COLUMNS;

// A diferencia del resto de acciones de este archivo, esta devuelve un
// resultado en vez de lanzar: Next.js sustituye el mensaje de los `throw`
// de Server Actions por un texto genérico en el build de producción (visto
// en el Bloque 2 del AI Gateway), y este badge se edita inline sin recargar
// la página — si falla, el usuario necesita saber por qué.
export async function updateClusterStrategy(
  clusterId: string,
  field: string,
  value: string
): Promise<{ error: string } | { success: true }> {
  if (!(field in STRATEGY_FIELD_COLUMNS)) {
    return { error: `Campo desconocido: ${field}` };
  }

  try {
    await assertClusterAccess(clusterId);
  } catch (err) {
    return { error: publicError(err, 'No autorizado')};
  }

  const column = STRATEGY_FIELD_COLUMNS[field as StrategyField];
  await db
    .update(seoKwClusters)
    .set({ [column]: value })
    .where(eq(seoKwClusters.id, clusterId));

  return { success: true };
}

async function assertClusterKeywordAccess(id: string) {
  await requireEditPermission();
  const [row] = await db
    .select()
    .from(seoKwClusterKeywords)
    .where(eq(seoKwClusterKeywords.id, id))
    .limit(1);

  if (!row) {
    throw new Error('Keyword no encontrada');
  }

  const cluster = await assertClusterAccess(row.clusterId);
  return { row, cluster };
}

export async function addClusterKeyword(
  clusterId: string,
  data: { keyword: string; monthlyVolume: number | null; isPrimary: boolean }
) {
  const cluster = await assertClusterAccess(clusterId);
  const rawMatch = await findRawKeywordMatch(cluster.projectId, data.keyword);

  const keyword = await db.transaction(async (tx) => {
    if (data.isPrimary) {
      await tx
        .update(seoKwClusterKeywords)
        .set({ isPrimary: false })
        .where(eq(seoKwClusterKeywords.clusterId, clusterId));
    }
    const [row] = await tx
      .insert(seoKwClusterKeywords)
      .values({
        clusterId,
        keyword: data.keyword,
        monthlyVolume: data.monthlyVolume,
        isPrimary: data.isPrimary,
        difficulty: rawMatch?.serankingDifficulty ?? null
      })
      .returning();
    return row;
  });

  if (rawMatch) {
    await db.update(seoKwRaw).set({ assigned: true }).where(eq(seoKwRaw.id, rawMatch.id));
  }

  return keyword;
}

export async function updateClusterKeyword(
  id: string,
  input: { keyword: string; monthlyVolume: number | null; isPrimary: boolean }
) {
  const { row, cluster } = await assertClusterKeywordAccess(id);
  // M2: sin campos colados (p. ej. `clusterId` de otro proyecto).
  const parsed = clusterKeywordSchema.safeParse(input);
  if (!parsed.success) throw new Error('Datos de la palabra clave no válidos');
  const data = parsed.data;
  const rawMatch = await findRawKeywordMatch(cluster.projectId, data.keyword);

  const updated = await db.transaction(async (tx) => {
    if (data.isPrimary) {
      await tx
        .update(seoKwClusterKeywords)
        .set({ isPrimary: false })
        .where(eq(seoKwClusterKeywords.clusterId, row.clusterId));
    }
    const [updatedRow] = await tx
      .update(seoKwClusterKeywords)
      .set({ ...data, difficulty: rawMatch?.serankingDifficulty ?? null })
      .where(eq(seoKwClusterKeywords.id, id))
      .returning();
    return updatedRow;
  });

  if (rawMatch) {
    await db.update(seoKwRaw).set({ assigned: true }).where(eq(seoKwRaw.id, rawMatch.id));
  }

  return updated;
}

export async function deleteClusterKeyword(id: string) {
  await assertClusterKeywordAccess(id);
  await db.delete(seoKwClusterKeywords).where(eq(seoKwClusterKeywords.id, id));
}

export async function moveKeywordBetweenClusters(
  keywordId: string,
  newClusterId: string
): Promise<{ error: string } | { success: true }> {
  try {
    const { row, cluster: originCluster } = await assertClusterKeywordAccess(keywordId);
    const destCluster = await assertClusterAccess(newClusterId);

    if (destCluster.projectId !== originCluster.projectId) {
      return { error: 'El cluster destino no pertenece al mismo proyecto' };
    }
    if (destCluster.id === originCluster.id) {
      return { success: true };
    }

    await db.transaction(async (tx) => {
      await tx
        .update(seoKwClusterKeywords)
        .set({ clusterId: newClusterId, isPrimary: false })
        .where(eq(seoKwClusterKeywords.id, keywordId));

      // Si la keyword movida era la principal del cluster de origen, la
      // siguiente por volumen la sustituye — un cluster nunca se queda sin
      // principal mientras tenga keywords.
      if (row.isPrimary) {
        const remaining = await tx
          .select()
          .from(seoKwClusterKeywords)
          .where(eq(seoKwClusterKeywords.clusterId, originCluster.id));

        const next = [...remaining].sort(
          (a, b) => (b.monthlyVolume ?? 0) - (a.monthlyVolume ?? 0)
        )[0];
        if (next) {
          await tx
            .update(seoKwClusterKeywords)
            .set({ isPrimary: true })
            .where(eq(seoKwClusterKeywords.id, next.id));
        }
      }
    });

    return { success: true };
  } catch (err) {
    return { error: publicError(err, 'No se pudo mover la keyword')};
  }
}

export async function completeStep4(projectId: string) {
  await assertUserInProjectTenant(projectId);
  await setKwStepStatus(projectId, 'clusters', 'completed');
}

export async function resetStep4(projectId: string) {
  await assertUserInProjectTenant(projectId);

  await db.delete(seoKwClusters).where(eq(seoKwClusters.projectId, projectId));
  await setKwStepStatus(projectId, 'clusters', 'pending');
}

export async function generateShareToken(projectId: string) {
  await assertUserInProjectTenant(projectId);

  const existing = await getShareToken(projectId);
  if (existing) {
    return existing.token;
  }

  const token = randomUUID();
  await db
    .insert(seoShareTokens)
    .values({ projectId, token })
    .onConflictDoNothing({ target: seoShareTokens.projectId });

  const row = await getShareToken(projectId);
  return row!.token;
}

// Apaga el enlace público: el token se borra, así que la URL deja de funcionar al instante.
export async function disableShareToken(projectId: string) {
  await assertUserInProjectTenant(projectId);
  await db.delete(seoShareTokens).where(eq(seoShareTokens.projectId, projectId));
}

// Invalida el enlace anterior y crea uno nuevo (para cuando se ha compartido por error).
export async function regenerateShareToken(projectId: string) {
  await assertUserInProjectTenant(projectId);
  const token = randomUUID();
  await db.transaction(async (tx) => {
    await tx.delete(seoShareTokens).where(eq(seoShareTokens.projectId, projectId));
    await tx.insert(seoShareTokens).values({ projectId, token });
  });
  return token;
}
