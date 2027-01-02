import 'server-only';

// SEO · de dónde parten las búsquedas cuando no hay Search Console: los servicios confirmados o, si la web no vende servicios
// (un blog, una revista), los temas confirmados. Solo lo confirmado: lo que propone la IA no gasta datos.
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { seoDossierFacts } from '@/lib/db/schema';
import { trabajaPorTemas } from '@/lib/seo/expediente/rules';
import { serviciosDe } from '@/lib/seo/expediente/servicios-rules';

/** ¿Lo confirmado son temas y no servicios? */
export async function vaPorTemas(projectId: string): Promise<boolean> {
  const rows = await db.select({ field: seoDossierFacts.field, status: seoDossierFacts.status, source: seoDossierFacts.source }).from(seoDossierFacts).where(eq(seoDossierFacts.projectId, projectId));
  return trabajaPorTemas(rows);
}

export async function semillas(projectId: string, max = 10): Promise<string[]> {
  const rows = await db
    .select({ field: seoDossierFacts.field, value: seoDossierFacts.value })
    .from(seoDossierFacts)
    .where(and(eq(seoDossierFacts.projectId, projectId), inArray(seoDossierFacts.field, ['servicios', 'temas']), eq(seoDossierFacts.status, 'confirmado')));
  const de = (k: string) => serviciosDe(rows.find((r) => r.field === k)?.value).filter((s) => s.length <= 80);
  const servicios = de('servicios');
  return (servicios.length ? servicios : de('temas')).slice(0, max);
}
