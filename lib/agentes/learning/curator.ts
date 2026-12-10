import 'server-only';

// Agencia autónoma, fase 3 (11 dic 2026): curador diario de reglas y procedimientos (trabajo «agt.curador»).
//   - Activa sin usarse `staleDays` (14) → obsoleta; obsoleta `archiveDays` (30) → archivada. Nunca borra, nunca activa.
//   - Salta lo bloqueado (`locked`).
//   - Dos activas casi iguales (coseno ≥ 0,92) → propuesta «fusionar» para que la revise una persona.
import { and, eq, isNotNull } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { agtSkills, type AgtSkill } from '@/lib/db/schema';
import { cosine, DUPLICATE_SKILLS } from '@/lib/agentes/learning/rules';
import { learnSwitch } from '@/lib/agentes/learning/corrections';
import { proposeSkill, systemSetStatus } from '@/lib/agentes/learning/skills';

const DAY = 86_400_000;

/** Qué le toca a cada regla hoy. Pura: se prueba sin base de datos. */
export function curatorVerdict(s: Pick<AgtSkill, 'status' | 'locked' | 'lastUsedAt' | 'statusChangedAt' | 'approvedAt' | 'createdAt'>, now: Date, staleDays: number, archiveDays: number): 'obsoleta' | 'archivada' | null {
  if (s.locked) return null;
  if (s.status === 'activa') {
    const last = s.lastUsedAt ?? s.approvedAt ?? s.statusChangedAt ?? s.createdAt;
    return now.getTime() - last.getTime() >= staleDays * DAY ? 'obsoleta' : null;
  }
  if (s.status === 'obsoleta') return now.getTime() - s.statusChangedAt.getTime() >= archiveDays * DAY ? 'archivada' : null;
  return null;
}

export async function runCurator(tenantId: string, now = new Date()): Promise<{ skipped?: string; stale: number; archived: number; merges: number }> {
  const sw = await learnSwitch(tenantId);
  if (!sw.on) return { skipped: 'apagado', stale: 0, archived: 0, merges: 0 };
  const rows = await db.select().from(agtSkills).where(eq(agtSkills.tenantId, tenantId));
  let stale = 0;
  let archived = 0;
  for (const s of rows) {
    const v = curatorVerdict(s, now, sw.staleDays, sw.archiveDays);
    if (!v) continue;
    try {
      await systemSetStatus(tenantId, s.id, v, v === 'obsoleta' ? `Sin usarse ${sw.staleDays} días` : `Obsoleta ${sw.archiveDays} días`);
      if (v === 'obsoleta') stale++;
      else archived++;
    } catch {
      /* cambiada a la vez por una persona: se mira mañana */
    }
  }
  // Duplicados entre activas con vector: una propuesta «fusionar» por pareja (si no hay ya una abierta).
  const active = await db.select().from(agtSkills).where(and(eq(agtSkills.tenantId, tenantId), eq(agtSkills.status, 'activa'), isNotNull(agtSkills.embedding)));
  const openMerges = new Set(
    rows
      .filter((r) => r.sourceType === 'curador' && r.status === 'propuesta')
      .flatMap((r) => (Array.isArray(r.related) ? (r.related as { id?: string }[]).map((x) => x.id ?? '') : []))
  );
  let merges = 0;
  for (let i = 0; i < active.length && merges < 3; i++) {
    for (let j = i + 1; j < active.length && merges < 3; j++) {
      const a = active[i];
      const b = active[j];
      if (a.kind !== b.kind || openMerges.has(a.id) || openMerges.has(b.id)) continue;
      if (cosine(a.embedding as number[], b.embedding as number[]) < DUPLICATE_SKILLS) continue;
      await proposeSkill({
        tenantId,
        kind: a.kind as 'regla' | 'procedimiento',
        title: `Fusionar: ${a.title}`.slice(0, 200),
        body: `${a.body}\n\n(Se parece mucho a «${b.title}»: ${b.body})`.slice(0, 8000),
        scopeType: a.scopeType,
        scopeValue: a.scopeValue,
        sourceType: 'curador',
        related: [{ id: a.id, title: a.title }, { id: b.id, title: b.title }],
        derivedExternal: a.derivedExternal || b.derivedExternal,
        proposedBy: 'Curador'
      });
      openMerges.add(a.id);
      openMerges.add(b.id);
      merges++;
    }
  }
  return { stale, archived, merges };
}
