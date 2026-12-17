// Módulo Google Ads · motor de ejecución (ADS-17-EXEC). Vista para la pantalla: solo lo que se pinta. Sin organización,
// cliente, cuenta de Google, usuarios, nombres de recurso ni operaciones en bruto. Puro y sin dependencias de Node.
import { MODE_LABEL, TECHNIQUES } from '@/lib/ads/execution/catalog';
import type { ExecutionPreview, ExecutionResult, ExecutionView, PreviewView, RevertPlan } from '@/lib/ads/execution/contract';
import { DAY_LABEL, fmtSlot } from '@/lib/ads/execution/format';

const STATUS_LABEL: Record<ExecutionResult['status'], string> = {
  ejecutado: 'Aplicado',
  validado: 'Validado sin aplicar',
  bloqueado: 'Bloqueado',
  rechazado: 'No aplicado',
  error: 'Error',
  repetido: 'Ya estaba aplicado'
};

function revertText(r: RevertPlan): string {
  if (r.kind === 'no_reversible') return r.note;
  if (r.kind === 'manual') return [r.note, ...r.steps].join(' ');
  return r.note;
}

export function toPreviewView(p: ExecutionPreview): PreviewView {
  const spec = TECHNIQUES[p.technique];
  return {
    ref: p.previewHash,
    technique: p.technique,
    title: spec?.title ?? p.technique,
    risk: p.risk,
    mode: p.mode,
    modeLabel: MODE_LABEL[p.mode],
    reasons: [...p.reasons],
    issues: p.issues.map((i) => ({ severity: i.severity, message: i.message })),
    diffs: p.diffs.map((d) => ({ entityName: d.entityName, fieldLabel: d.fieldLabel, before: d.before, after: d.after, deltaPct: d.deltaPct })),
    manualSteps: [...p.manualSteps],
    revert: { kind: p.revert.kind, text: revertText(p.revert) },
    previousSchedules: p.previousSchedules.map((s) => ({ campaignName: s.campaignName, slots: s.slots.length ? s.slots.map((x) => `${DAY_LABEL[x.day]} ${fmtSlot(x)}`) : ['todo el día, todos los días'] })),
    operationsCount: p.operations.length,
    canConfirm: p.mode === 'api',
    preparedAt: p.preparedAt
  };
}

export function toExecutionView(r: ExecutionResult): ExecutionView {
  return { status: r.status, statusLabel: STATUS_LABEL[r.status], message: r.message, executedAt: r.executedAt, revert: { kind: r.revert.kind, text: revertText(r.revert) } };
}
