// Módulo Google Ads · ensayo de cambios (ADS-17-EXECUI). Corre el motor REAL de vista previa del compañero
// (`lib/ads/execution/engine.ts`: previewChange, prepareRevert, detectDrift) sobre el contexto del servidor y devuelve una
// vista sin ids, sin operaciones y sin huellas reutilizables. No escribe en ningún sitio ni habla con Google.
// Usa `node:crypto` a través del motor: solo en el servidor (la acción) y en las pruebas.
import { detectDrift, prepareRevert, previewChange } from '@/lib/ads/execution/engine';
import { MODE_LABEL, TECHNIQUES } from '@/lib/ads/execution/catalog';
import type { DiffRow, ExecMode, ExecutionPreview, RevertPlan } from '@/lib/ads/execution/contract';
import { applyChanges, requestToChanges, scheduleText, type RehearsalContext } from '@/lib/ads/preview/build';
import type { RehearsalDiff, RehearsalResult } from '@/lib/ads/preview/contract';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Sustituye cualquier id nativo o de cuenta que se cuele en un texto del motor por su referencia opaca. */
function scrubber(ctx: RehearsalContext): (t: string) => string {
  type Pair = [id: string, label: string];
  const all: Pair[] = [];
  for (const [ref, id] of ctx.campaignRefs) all.push([String(id), ref]);
  for (const [ref, id] of ctx.adGroupRefs) all.push([String(id), ref]);
  ctx.snapshot.budgets.forEach((b, i) => all.push([String(b.id), `n.º ${i + 1}`]));
  all.push([String(ctx.scope.customerId ?? ''), 'la cuenta']);
  const pairs: Pair[] = all.filter(([id]) => id.length >= 3);
  pairs.sort((a, b) => b[0].length - a[0].length);
  const re = pairs.length ? new RegExp(`\\b(${pairs.map(([id]) => escapeRe(id)).join('|')})\\b`, 'g') : null;
  const map = new Map(pairs);
  return (t: string) => (re ? String(t).replace(re, (m) => map.get(m) ?? m) : String(t));
}

const diffView = (d: DiffRow[], s: (t: string) => string): RehearsalDiff[] => d.map((x) => ({ entityName: s(x.entityName), fieldLabel: s(x.fieldLabel), before: s(x.before), after: s(x.after), deltaPct: x.deltaPct }));

function revertText(r: RevertPlan, s: (t: string) => string): string {
  if (r.kind === 'manual') return s([r.note, ...r.steps].join(' '));
  return s(r.note);
}

/**
 * Ensayo completo de una petición: vista previa, foto «después», vuelta atrás ensayada sobre ella y comprobación de que
 * deja todo como estaba. `now` se inyecta para las pruebas.
 */
export function simulateRehearsal(ctx: RehearsalContext, req: unknown, now: Date = new Date()): RehearsalResult {
  const parsed = requestToChanges(ctx, req);
  if (!parsed.ok) return parsed;
  const s = scrubber(ctx);
  const { request, campaignId, changes } = parsed;
  let preview: ExecutionPreview;
  try {
    preview = previewChange({ scope: ctx.scope, technique: request.technique, purpose: 'aplicar', changes, snapshot: ctx.snapshot, limits: ctx.limits, now });
  } catch {
    return { ok: false, error: 'No se pudo preparar el ensayo.' };
  }

  // Degradar lo no fiable: datos reales nunca salen como aplicables desde aquí; una programación reconstruida, a mano.
  let mode: ExecMode = preview.mode;
  const reasons = [...preview.reasons];
  const changing = mode !== 'bloqueado' && mode !== 'sin_cambios';
  if (changing && ctx.source === 'real' && ctx.scheduleUnreliable.has(campaignId) && changes.some((c) => c.kind === 'horario')) {
    reasons.push('Faltan los identificadores de las franjas actuales: la programación se cambia a mano.');
    mode = 'manual';
  }
  if (mode === 'api') {
    // La pantalla no confirma ni ejecuta nada: lo aplicable se presenta como pasos a mano también en el ejemplo.
    reasons.push(ctx.source === 'real' ? 'Ensayo con la foto guardada: se hace a mano.' : 'Ejemplo ficticio: en una cuenta real saldría tras confirmar, fuera de esta pantalla.');
    mode = 'manual';
  }

  // Vuelta atrás ensayada sin red: aplicar a la foto, preparar la vuelta y comprobar que devuelve el «antes».
  let check: Extract<RehearsalResult, { ok: true }>['revert']['check'] = null;
  if (changing && preview.revert.kind === 'cambios') {
    try {
      const after = applyChanges(ctx.snapshot, changes);
      const back = prepareRevert(preview, after, ctx.limits, now);
      if (back) {
        const restored = applyChanges(after, preview.revert.changes);
        check = { modeLabel: MODE_LABEL[back.mode], diffs: diffView(back.diffs, s), restores: detectDrift(preview, restored).length === 0 };
      }
    } catch {
      check = null;
    }
  }

  const proposal = request.proposalRef ? ctx.proposals.get(request.proposalRef) : undefined;
  const camp = ctx.snapshot.campaigns.find((c) => c.id === campaignId);
  return {
    ok: true,
    ref: `E-${preview.previewHash.slice(0, 6)}`,
    source: ctx.source,
    technique: preview.technique,
    techniqueTitle: TECHNIQUES[preview.technique].title,
    campaignName: camp?.name ?? request.campaignRef,
    proposalTitle: proposal?.title ?? null,
    risk: preview.risk,
    mode,
    modeLabel: MODE_LABEL[mode],
    reasons: reasons.map(s),
    issues: preview.issues.map((i) => ({ severity: i.severity, message: s(i.message) })),
    diffs: diffView(preview.diffs, s),
    manualSteps: preview.manualSteps.map(s),
    previousSchedules: preview.previousSchedules.map((p) => ({ campaignName: s(p.campaignName), slots: [scheduleText(p.slots)] })),
    evidence: proposal?.evidence ?? [],
    revert: { kind: preview.revert.kind, text: revertText(preview.revert, s), check },
    preparedAt: preview.preparedAt
  };
}
