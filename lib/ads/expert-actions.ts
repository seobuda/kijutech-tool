'use server';

// Acciones web de «Pregunta a la IA» (rediseño E9b, 2 dic 2026; docs/ads/REDISENO-ADS.md §10.3). Solo lectura de la cuenta:
// permiso «view», como las pantallas donde está el botón. La cuenta la manda la página y el servidor la comprueba contra la
// empresa del usuario; el modelo nunca la elige. El gasto lo frenan el límite por persona y día, el candado (una pendiente
// a la vez) y el tope de IA de Ads (lib/ads/expert.ts). Ninguna escribe en Google Ads.
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { askExpert, expertHistory, expertQuestion, ExpertAskError, type ExpertQuestionView } from '@/lib/ads/expert';
import { parseExpertContext } from '@/lib/ads/expert-questions';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const UUID = /^[0-9a-f-]{36}$/i;
const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({ ok: false, error: e instanceof ExpertAskError ? e.message : publicError(e, fallback) });

export async function askAdsExpertAction(input: { accountId: string; text?: string; questionId?: string | null; section?: string; days?: number; level?: string; rowId?: string }): Promise<Ok<{ id: string }>> {
  try {
    const user = await requirePermission('view');
    if (!UUID.test(String(input?.accountId))) throw new ExpertAskError('Cuenta no válida.');
    const ctx = parseExpertContext({ section: input.section, days: input.days, level: input.level, rowId: input.rowId });
    const id = await askExpert({ tenantId: user.tenantId, userId: user.id, accountId: input.accountId, text: String(input.text ?? ''), questionId: input.questionId ? String(input.questionId).slice(0, 32) : null, ctx });
    return { ok: true, id };
  } catch (e) {
    return fail(e, 'No se pudo hacer la pregunta');
  }
}

export async function adsExpertQuestionAction(accountId: string, id: string): Promise<Ok<{ question: ExpertQuestionView }>> {
  try {
    const user = await requirePermission('view');
    if (!UUID.test(String(accountId)) || !UUID.test(String(id))) throw new ExpertAskError('Pregunta no válida.');
    const q = await expertQuestion(user.tenantId, accountId, id);
    if (!q) throw new ExpertAskError('No encuentro esa pregunta.');
    return { ok: true, question: q };
  } catch (e) {
    return fail(e, 'No se pudo leer la respuesta');
  }
}

export async function adsExpertHistoryAction(accountId: string): Promise<Ok<{ questions: ExpertQuestionView[] }>> {
  try {
    const user = await requirePermission('view');
    if (!UUID.test(String(accountId))) throw new ExpertAskError('Cuenta no válida.');
    return { ok: true, questions: await expertHistory(user.tenantId, accountId) };
  } catch (e) {
    return fail(e, 'No se pudo leer el historial');
  }
}
