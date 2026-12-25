import 'server-only';

// Agencia autónoma, fase 1 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md, paso 1.6): las propuestas de tarea de los
// avisos de Google Ads como fuente de aprobaciones del núcleo («ads.task»). La cola de Ads sigue siendo la verdad: aquí
// solo se lee lo pendiente y se aprueba o descarta con las funciones de siempre (reclamo atómico incluido).
// Clase «interno»: aprobar crea una tarea en ClickUp, nada sale hacia un cliente ni toca la cuenta de Google Ads.
// M1: el aviso propio de Ads al dueño sigue saliendo (aviso doble aceptado): Ads no conoce las reglas de delegación y
// cada módulo es independiente; la asignación se crea en la sincronización del planificador (cada 2 min).
// Tarjeta de Acción (F1, 13 dic 2026): cada elemento lleva su tarjeta (plantilla sin IA, lib/ads/action-card.ts) y la
// fuente ofrece «Ya lo hice». Tipo de tarea «ads.tarea»: N1 con techo N0 por ser interno (D2), nunca toca la cuenta (D1).
import { CARD_REASONS, registerApprovalSource, registerTaskType, type ApprovalDecision, type ApprovalItem } from '@/lib/core/capabilities';
import { findingsForCards, getProposal, listOpenProposals, type ProposalView } from '@/lib/ads/avisos-store';
import { approveProposal, discardProposal, markProposalDoneByHuman } from '@/lib/ads/avisos-tasks';
import { AdsDecisionError } from '@/lib/ads/decisions';
import { ADS_NEGATIVES_TYPE, ADS_TASK_TYPE, adsNegativesCard, adsTaskCard } from '@/lib/ads/action-card';
import { pendingSafeNegatives } from '@/lib/ads/term-store';
import { AdsTermError, decideProposals } from '@/lib/ads/terms';
import { MOTIVE_INFO, type TermMotive } from '@/lib/ads/term-labels';


const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
type CardData = Awaited<ReturnType<typeof findingsForCards>> extends Map<string, infer V> ? V : never;

function item(p: ProposalView, f?: CardData): ApprovalItem {
  const where = [p.clientName, p.accountName].filter(Boolean).join(' · ');
  return {
    sourceKey: 'ads.task',
    itemId: p.id,
    title: `Tarea de Google Ads: ${p.findingTitle}`.slice(0, 200),
    summaryHtml: `📣 <b>${esc(p.findingTitle)}</b>${where ? `\n${esc(where)}` : ''}`,
    delegateSummaryHtml: `📣 Crear la tarea de <b>${esc(p.findingTitle)}</b>${where ? ` (${esc(where)})` : ''}`,
    clientId: p.clientId ?? null,
    tool: null,
    area: 'ads',
    actionClass: 'interno',
    createdAt: p.createdAt,
    href: '/dashboard/ads',
    // Las cuentas simuladas no llevan tarjeta: no salen en la bandeja (como antes en Para ti).
    ...(f && !p.simulated
      ? {
          card: adsTaskCard({
            proposalId: p.id,
            findingId: p.findingId,
            title: p.findingTitle,
            kind: f.kind,
            causeKey: f.causeKey,
            severity: f.severity,
            channel: f.channel,
            confidence: f.confidence,
            exposure: f.exposure,
            currency: f.currency,
            lines: f.lines,
            uncheckedSince: f.uncheckedSince,
            clientName: p.clientName,
            accountName: p.accountName,
            accountType: p.accountType,
            assigneeName: p.assigneeName,
            dueDate: p.dueDate,
            failedMessage: p.status === 'fallida' ? p.message : null,
            listId: p.listId
          })
        }
      : {})
  };
}

async function withCards(tenantId: string, list: ProposalView[]): Promise<ApprovalItem[]> {
  const fs = await findingsForCards(tenantId, list.map((p) => p.findingId));
  return list.map((p) => item(p, fs.get(p.findingId)));
}

let wired = false;
export function registerAdsApprovalSource(): void {
  if (wired) return;
  wired = true;
  registerTaskType({ key: ADS_TASK_TYPE, label: 'Google Ads: hallazgo → tarea en ClickUp', module: 'ads', dept: 'cuentas', initial: 'N1', ceiling: 'N0', actionClass: 'interno', family: 'ads' });
  registerApprovalSource({
    key: 'ads.task',
    module: 'ads',
    label: 'Tareas de Google Ads por aprobar',
    delegable: true,
    cards: true,
    classes: ['interno'],
    async listPending(tenantId, limit) {
      return withCards(tenantId, (await listOpenProposals(tenantId)).filter((p) => p.status === 'pendiente' || p.status === 'fallida').slice(0, limit));
    },
    async getItem(tenantId, itemId) {
      const list = (await listOpenProposals(tenantId)).filter((p) => p.id === itemId && (p.status === 'pendiente' || p.status === 'fallida'));
      return (await withCards(tenantId, list))[0] ?? null;
    },
    async isPending(tenantId, itemId) {
      const p = await getProposal(tenantId, itemId);
      return Boolean(p && (p.status === 'pendiente' || p.status === 'fallida' || p.status === 'creando'));
    },
    async decide(tenantId, itemId, d: ApprovalDecision) {
      const who = { id: d.userId ?? null, name: d.byName, email: '' };
      try {
        if (d.decision === 'aprobar') {
          const r = await approveProposal(tenantId, itemId, who, d.via === 'plazo' ? 'automatica' : d.via === 'panel' ? 'para_ti' : 'telegram');
          return { ok: true, message: r.message };
        }
        await discardProposal(tenantId, itemId, who, d.via === 'telegram' ? 'telegram' : d.via === 'panel' ? 'para_ti' : 'web');
        return { ok: true, message: `Descartada por ${d.byName}.` };
      } catch (e) {
        if (e instanceof AdsDecisionError) return { ok: false, message: e.userMessage };
        throw e;
      }
    },
    async markDoneByHuman(tenantId, itemId, w) {
      try {
        const r = await markProposalDoneByHuman(tenantId, itemId, { id: w.userId, name: w.name, email: '' });
        return { ok: true, message: r.message };
      } catch (e) {
        if (e instanceof AdsDecisionError) return { ok: false, message: e.userMessage };
        throw e;
      }
    }
  });
}

// --- Modelo operativo M1, tanda 2 (13 dic 2026): negativas seguras del lote como tarjeta del piloto de Ads ---------------
// Una tarjeta por lote abierto con negativas R1 de campaña pendientes. Aprobar = aprobarlas en el lote (decideProposals,
// lo mismo que en Términos); la escritura en Google Ads sigue en Términos con su plan y su confirmación (G2), o se pegan a
// mano. Solo desde el panel, por una persona y con la pregunta superada (riesgo medio): nunca Telegram ni plazo vencido.
// Descartar = sacarlas del lote (no se vuelven a proponer en 90 días), con el motivo de la tarjeta.

// Revisor (tanda 2): la tarjeta enseña TODAS las que aprueba. Como mucho 12 por tarjeta (las de más gasto); al aprobarlas
// sale otra tarjeta con las siguientes.
const MAX_PER_CARD = 12;
type SafeBatch = Awaited<ReturnType<typeof pendingSafeNegatives>>[number];
const shown = (b: SafeBatch) => ({ ...b, proposals: b.proposals.slice(0, MAX_PER_CARD) });
const motiveLabel = (m: string) => MOTIVE_INFO[m as TermMotive]?.label ?? m;

function negativesItem(b: SafeBatch): ApprovalItem {
  const card = adsNegativesCard({
    batchId: b.batchId,
    accountId: b.accountId,
    accountName: b.accountName,
    currency: b.currency,
    periodFrom: b.periodFrom,
    periodTo: b.periodTo,
    proposals: b.proposals.map((p) => ({ text: p.text, matchType: p.matchType, motive: p.motive, cost: Number(p.cost), clicks: p.clicks })),
    motiveLabel
  });
  return {
    sourceKey: 'ads.negativas',
    itemId: b.batchId,
    title: card.problem.slice(0, 200),
    summaryHtml: `🚫 <b>${esc(card.problem)}</b>${b.accountName ? `\n${esc(b.accountName)}` : ''}`,
    clientId: b.clientId,
    tool: null,
    area: 'ads',
    actionClass: 'gastar',
    createdAt: b.createdAt,
    href: card.href,
    card
  };
}

let negativesWired = false;
export function registerAdsNegativesSource(): void {
  if (negativesWired) return;
  negativesWired = true;
  // Modelo operativo M1, tanda 2 (13 dic 2026): las negativas que escribe la herramienta (G2, con confirmación humana en
  // Términos) quedan «pendientes de verificar» en la cabina del piloto de Ads. Toca la cuenta: nunca N0.
  registerTaskType({ key: ADS_NEGATIVES_TYPE, label: 'Google Ads: negativas aplicadas por la herramienta', module: 'ads', dept: 'cuentas', initial: 'N1', ceiling: 'N1', actionClass: 'gastar', family: 'ads' });
  registerApprovalSource({
    key: 'ads.negativas',
    module: 'ads',
    label: 'Google Ads: negativas del lote',
    delegable: false,
    cards: true,
    classes: ['gastar'],
    async listPending(tenantId) {
      return (await pendingSafeNegatives(tenantId)).map((b) => negativesItem(shown(b)));
    },
    async getItem(tenantId, itemId) {
      const [b] = await pendingSafeNegatives(tenantId, itemId);
      return b ? negativesItem(shown(b)) : null;
    },
    async isPending(tenantId, itemId) {
      return (await pendingSafeNegatives(tenantId, itemId)).length > 0;
    },
    async decide(tenantId, itemId, d: ApprovalDecision) {
      if (d.via !== 'panel' || !d.userId) return { ok: false, message: 'Las negativas se deciden en el panel, por una persona.' };
      if (d.decision === 'aprobar' && !d.checked) return { ok: false, message: 'Responde antes la pregunta de comprobación.' };
      if (d.decision === 'rechazar' && (d.reason === 'ahora_no' || d.reason === 'ya_hecho'))
        return { ok: false, message: d.reason === 'ahora_no' ? 'Si es para más tarde, déjalas: siguen en el lote. Descartar las saca 90 días.' : 'Si ya las pegaste, márcalo en Términos con «Marcar como pegadas a mano».' };
      const [all] = await pendingSafeNegatives(tenantId, itemId);
      if (!all) return { ok: false, message: 'Estas negativas ya no están pendientes.' };
      const b = shown(all);
      try {
        const ids = b.proposals.map((p) => p.id);
        if (d.decision === 'aprobar') {
          await decideProposals(tenantId, { id: d.userId }, ids, 'aprobada', null);
          return { ok: true, message: `${ids.length} negativa${ids.length === 1 ? '' : 's'} aprobada${ids.length === 1 ? '' : 's'}: aplícalas en Términos o pégalas a mano.` };
        }
        const why = [d.reason ? CARD_REASONS[d.reason] : null, d.note].filter(Boolean).join(': ') || 'Descartadas desde la tarjeta';
        await decideProposals(tenantId, { id: d.userId }, ids, 'excluida', why);
        return { ok: true, message: `Sacadas del lote: no se volverán a proponer en 90 días.` };
      } catch (e) {
        if (e instanceof AdsTermError) return { ok: false, message: e.userMessage };
        throw e;
      }
    }
  });
}
