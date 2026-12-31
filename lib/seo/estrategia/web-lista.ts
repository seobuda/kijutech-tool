import 'server-only';

// Estrategia SEO · sin web conectada se analiza y se propone, pero no se pone en marcha (Enric, 30 dic 2026). Si los trabajos en
// webs están apagados, no hay web o no es WordPress, no se exige: nadie podría cumplirlo.
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { canExecute } from '@/lib/core/executions';
import { projectWebUrl } from '@/lib/core/project-web';

export async function webPorConectar(tenantId: string, projectId: string): Promise<boolean> {
  const [[p], webUrl] = await Promise.all([db.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1), projectWebUrl(tenantId, projectId)]);
  if (!p) return false;
  const d = await canExecute('web', tenantId, { projectId, clientId: p.clientId, webUrl, recipe: 'enlaces' });
  return !d.ok && d.reason === 'sin_conectar';
}
