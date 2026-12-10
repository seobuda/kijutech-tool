import 'server-only';

// Agencia autónoma, fase 1 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md, paso 1.6): las propuestas de tarea de los
// avisos de Google Ads como fuente de aprobaciones del núcleo («ads.task»). La cola de Ads sigue siendo la verdad: aquí
// solo se lee lo pendiente y se aprueba o descarta con las funciones de siempre (reclamo atómico incluido).
// Clase «interno»: aprobar crea una tarea en ClickUp, nada sale hacia un cliente ni toca la cuenta de Google Ads.
// M1: el aviso propio de Ads al dueño sigue saliendo (aviso doble aceptado): Ads no conoce las reglas de delegación y
// cada módulo es independiente; la asignación se crea en la sincronización del planificador (cada 2 min).
import { registerApprovalSource, type ApprovalDecision, type ApprovalItem } from '@/lib/core/capabilities';
import { getProposal, listOpenProposals, type ProposalView } from '@/lib/ads/avisos-store';
import { approveProposal, discardProposal } from '@/lib/ads/avisos-tasks';
import { AdsDecisionError } from '@/lib/ads/decisions';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function item(p: ProposalView): ApprovalItem {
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
    href: '/dashboard/ads'
  };
}

let wired = false;
export function registerAdsApprovalSource(): void {
  if (wired) return;
  wired = true;
  registerApprovalSource({
    key: 'ads.task',
    module: 'ads',
    label: 'Tareas de Google Ads por aprobar',
    delegable: true,
    classes: ['interno'],
    async listPending(tenantId, limit) {
      return (await listOpenProposals(tenantId)).filter((p) => p.status === 'pendiente' || p.status === 'fallida').slice(0, limit).map(item);
    },
    async getItem(tenantId, itemId) {
      return (await listOpenProposals(tenantId)).filter((p) => p.id === itemId && (p.status === 'pendiente' || p.status === 'fallida')).map(item)[0] ?? null;
    },
    async isPending(tenantId, itemId) {
      const p = await getProposal(tenantId, itemId);
      return Boolean(p && (p.status === 'pendiente' || p.status === 'fallida' || p.status === 'creando'));
    },
    async decide(tenantId, itemId, d: ApprovalDecision) {
      const who = { id: null, name: d.byName, email: '' };
      try {
        if (d.decision === 'aprobar') {
          const r = await approveProposal(tenantId, itemId, who, d.via === 'plazo' ? 'automatica' : d.via === 'panel' ? 'web' : 'telegram');
          return { ok: true, message: r.message };
        }
        await discardProposal(tenantId, itemId, who, d.via === 'telegram' ? 'telegram' : 'web');
        return { ok: true, message: `Descartada por ${d.byName}.` };
      } catch (e) {
        if (e instanceof AdsDecisionError) return { ok: false, message: e.userMessage };
        throw e;
      }
    }
  });
}
