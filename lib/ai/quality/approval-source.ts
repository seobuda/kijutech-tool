import 'server-only';

// Modelo operativo M2 (13 dic 2026; docs/MODELO-OPERATIVO-IA.md §6.9): los arreglos de prompt que prepara el mecánico y
// que pasan su examen llegan como tarjeta a la familia «I+D IA» (Eury), que los aprueba y APLICA desde Mi cabina
// (decisión de Enric: «Eury puede aplicar los cambios»). Solo los arreglos en «propuesta» (examinados, nota antes y
// después); aplicar usa applyFix (transacción, versión base: si el prompt cambió, no se aplica). Riesgo alto: pide la
// pregunta. Solo desde el panel y por una persona (nunca Telegram ni plazo). Descartar = rejectFix (el problema vuelve a
// abierto). La pantalla Calidad (super_admin) sigue igual.
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiFixProposals, aiPrompts, aiQualityIssues, type AiFixProposal } from '@/lib/db/schema';
import { registerApprovalSource, registerTaskType, type ActionCard, type ApprovalDecision, type ApprovalItem } from '@/lib/core/capabilities';
import { applyFix, rejectFix } from '@/lib/ai/quality/mechanic';

export const AI_FIX_TYPE = 'ia.arreglo_prompt';

const pct = (v: string | null) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100));
/**
 * Lo que cambia en el prompt, línea a línea (revisor M2: quien aplica tiene que leer el cambio, y la pantalla Calidad es
 * de administración). Como mucho 40 líneas por lado (avisa de las que no caben), cada una hasta 600 caracteres.
 */
const MAX_DIFF = 40;
export function promptDiff(before: { system: string; user: string } | null, after: { system: string; user: string }): string[] {
  const out: string[] = [];
  for (const part of ['system', 'user'] as const) {
    const a = (before?.[part] ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
    const b = after[part].split('\n').map((l) => l.trim()).filter(Boolean);
    const inA = new Set(a);
    const inB = new Set(b);
    const label = part === 'system' ? 'Instrucciones' : 'Plantilla';
    const cut = (l: string) => (l.length > 600 ? `${l.slice(0, 599)}… (línea recortada)` : l);
    const removedAll = a.filter((l) => !inB.has(l));
    const addedAll = b.filter((l) => !inA.has(l));
    out.push(...removedAll.slice(0, MAX_DIFF).map((l) => `${label} − ${cut(l)}`), ...addedAll.slice(0, MAX_DIFF).map((l) => `${label} + ${cut(l)}`));
    const hidden = Math.max(0, removedAll.length - MAX_DIFF) + Math.max(0, addedAll.length - MAX_DIFF);
    if (hidden) out.push(`${label}: y ${hidden} línea${hidden === 1 ? '' : 's'} más que no caben aquí: pide a un super_admin que lo revise en Calidad.`);
  }
  if (out.length) return out;
  const same = (before?.system ?? '').trim() === after.system.trim() && (before?.user ?? '').trim() === after.user.trim();
  return [same ? 'El texto del prompt no cambia.' : 'Cambia el orden de las líneas o quita líneas repetidas (el texto de cada línea es el mismo).'];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** La tarjeta de un arreglo examinado (pura). */
export function aiFixCard(
  p: Pick<AiFixProposal, 'id' | 'promptKey' | 'baseVersion' | 'rationale' | 'scoreBefore' | 'scoreAfter' | 'proposedSystem' | 'proposedUser'>,
  issue: { title: string; deliverableType: string; occurrences: number },
  current: { system: string; user: string } | null = null
): ActionCard {
  const before = pct(p.scoreBefore);
  const after = pct(p.scoreAfter);
  const exam = before !== null && after !== null ? `${before} % → ${after} %` : 'sin nota';
  return {
    taskType: AI_FIX_TYPE,
    problem: `${issue.title} (${issue.occurrences} ${issue.occurrences === 1 ? 'vez' : 'veces'})`,
    solution: `Aplicar el arreglo del prompt «${p.promptKey}» (versión ${(p.baseVersion ?? 0) + 1})`,
    impact: { text: `Examen ${exam}` },
    confidence: { level: after !== null && before !== null && after > before ? 'alta' : 'media' },
    severity: 'normal',
    context: issue.deliverableType,
    explain: {
      why: p.rationale?.trim() || `El juez de calidad ha encontrado este fallo ${issue.occurrences} veces en «${issue.deliverableType}».`,
      steps: ['Leer el porqué y el examen (antes y después).', 'Aplicar: el prompt pasa a la versión nueva (si alguien lo cambió entretanto, no se aplica).', 'Vigilar las siguientes revisiones del juez de este tipo.'],
      verify: null,
      evidence: [`Prompt: ${p.promptKey} (versión base ${p.baseVersion ?? '—'}; cambia para todas las cuentas)`, `Examen del caso: ${exam}`, ...promptDiff(current, { system: p.proposedSystem ?? '', user: p.proposedUser ?? '' })]
    },
    applyLabel: 'Aplicar el arreglo',
    href: '/dashboard/cabina',
    expected: `El fallo «${issue.title}» deja de aparecer en las revisiones del juez de «${issue.deliverableType}».`,
    measure: 'Revisiones del juez de calidad de este tipo en las 2 semanas siguientes, y el examen del prompt.',
    risk: 'alto'
  };
}

async function readyFixes(tenantId: string, id?: string) {
  return db
    .select({ p: aiFixProposals, title: aiQualityIssues.title, deliverableType: aiQualityIssues.deliverableType, occurrences: aiQualityIssues.occurrences, curSystem: aiPrompts.systemPrompt, curUser: aiPrompts.userPromptTemplate })
    .from(aiFixProposals)
    .innerJoin(aiQualityIssues, eq(aiQualityIssues.id, aiFixProposals.issueId))
    .leftJoin(aiPrompts, eq(aiPrompts.key, aiFixProposals.promptKey))
    .where(and(eq(aiFixProposals.tenantId, tenantId), inArray(aiFixProposals.status, ['propuesta']), ...(id ? [eq(aiFixProposals.id, id)] : [])))
    .limit(50);
}

function item(r: Awaited<ReturnType<typeof readyFixes>>[number]): ApprovalItem {
  const card = aiFixCard(r.p, { title: r.title, deliverableType: r.deliverableType, occurrences: r.occurrences }, r.curSystem === null ? null : { system: r.curSystem, user: r.curUser ?? '' });
  return {
    sourceKey: 'ia.arreglo',
    itemId: r.p.id,
    title: card.problem.slice(0, 200),
    summaryHtml: `🔧 <b>${esc(card.problem)}</b>`,
    clientId: null,
    tool: null,
    area: 'ia',
    actionClass: 'interno',
    createdAt: r.p.createdAt,
    href: card.href,
    card
  };
}

let wired = false;
export function registerFixApprovalSource(): void {
  if (wired) return;
  wired = true;
  registerTaskType({ key: AI_FIX_TYPE, label: 'IA: arreglo de prompt examinado', module: 'ia', dept: 'sistema', initial: 'N1', ceiling: 'N1', actionClass: 'interno', family: 'ia', pilotOnly: true });
  registerApprovalSource({
    key: 'ia.arreglo',
    module: 'ia',
    label: 'IA: arreglos de prompt',
    delegable: false,
    cards: true,
    classes: ['interno'],
    async listPending(tenantId) {
      return (await readyFixes(tenantId)).map(item);
    },
    async getItem(tenantId, itemId) {
      if (!/^[0-9a-f-]{36}$/i.test(itemId)) return null;
      const [r] = await readyFixes(tenantId, itemId);
      return r ? item(r) : null;
    },
    async isPending(tenantId, itemId) {
      if (!/^[0-9a-f-]{36}$/i.test(itemId)) return false;
      return (await readyFixes(tenantId, itemId)).length > 0;
    },
    async decide(tenantId, itemId, d: ApprovalDecision) {
      if (d.via !== 'panel' || !d.userId) return { ok: false, message: 'Los arreglos de la IA se deciden en el panel, por una persona.' };
      if (d.decision === 'aprobar' && !d.checked) return { ok: false, message: 'Responde antes la pregunta de comprobación.' };
      return d.decision === 'aprobar' ? applyFix(tenantId, itemId, d.userId) : rejectFix(tenantId, itemId, d.userId);
    }
  });
}
