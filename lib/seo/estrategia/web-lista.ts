import 'server-only';

// Estrategia SEO · sin web conectada se analiza y se propone, pero no se pone en marcha (Enric, 30 dic 2026). Si los trabajos en
// webs están apagados, no hay web o no es WordPress, no se exige: nadie podría cumplirlo.
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { canExecute } from '@/lib/core/executions';
import { projectWebUrl } from '@/lib/core/project-web';

async function puedeEnSuWeb(tenantId: string, projectId: string) {
  const [[p], webUrl] = await Promise.all([db.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1), projectWebUrl(tenantId, projectId)]);
  return p ? canExecute('web', tenantId, { projectId, clientId: p.clientId, webUrl, recipe: 'enlaces' }) : null;
}
export async function webPorConectar(tenantId: string, projectId: string): Promise<boolean> {
  const d = await puedeEnSuWeb(tenantId, projectId);
  return Boolean(d && !d.ok && d.reason === 'sin_conectar');
}
/** Brain ya entra en su web: no hace falta que nadie apunte que hay acceso. */
export const webConectada = async (tenantId: string, projectId: string): Promise<boolean> => Boolean((await puedeEnSuWeb(tenantId, projectId).catch(() => null))?.ok);
