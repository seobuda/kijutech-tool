'use server';

// Estrategia SEO · resumen para el cliente (26 dic 2026). Solo prepara el texto: lo envía siempre una persona, a mano.
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { clientSummary } from '@/lib/seo/estrategia/resumen-cliente';

export async function clientSummaryAction(projectId: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('edit');
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) return { ok: false, error: 'Proyecto no encontrado' };
    return { ok: true, text: await clientSummary(user.tenantId, projectId) };
  } catch (e) {
    return { ok: false, error: e instanceof StrategyError ? e.userMessage : publicError(e, 'No se pudo preparar el resumen') };
  }
}
