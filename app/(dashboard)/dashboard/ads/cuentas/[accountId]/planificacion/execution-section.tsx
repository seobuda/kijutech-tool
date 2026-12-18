// Google Ads · Planificación · ensayo de cambios (ADS-17-EXECUI, 17 dic 2026). Bloque plegado de servidor: lee la foto
// guardada de ESA cuenta de la organización (sin llamar a Google) y el ejemplo ficticio, y pasa al cliente solo el paquete
// público (referencias opacas, sin ids ni customerId). Si la lectura falla, la página sigue y queda el ejemplo.
import type { PlanView } from '@/lib/ads/plan-views';
import { Fold } from '@/app/(dashboard)/dashboard/ads/fold';
import { buildRehearsal } from '@/lib/ads/preview/build';
import { exampleAccount } from '@/lib/ads/preview/example';
import { loadRealRehearsal } from '@/lib/ads/preview/load';
import type { RehearsalBundle } from '@/lib/ads/preview/contract';
import { trainingCases } from '@/lib/ads/execution/sandbox';
import { exerciseProgress, exerciseStep } from '@/lib/ads/preview/exercise-actions';
import { Pilot65 } from './pilot65';
import { ExecutionRehearsal } from './execution-rehearsal';

/** Paquete «sin datos» cuando la cuenta no se puede leer: el flujo sigue con el ejemplo. */
export function unavailableBundle(example: RehearsalBundle, reason: string): RehearsalBundle {
  return { ...example, source: 'real', simulatedAccount: false, campaigns: [], adGroups: [], proposals: [], unsupported: [], limits: { agreed: false, monthlyBudgetMax: null, cplMax: null }, unavailable: reason };
}

export function ExecutionFold({ accountId, real, example }: { accountId: string; real: RehearsalBundle; example: RehearsalBundle }) {
  const n = real.unavailable ? 0 : real.proposals.length;
  return (
    <Fold id="ensayo" block title="Ensayar un cambio" summary={`${n ? `${n} propuestas con ensayo` : 'Ensayo libre'} · sin efectos en Google Ads`}>
      <ExecutionRehearsal accountId={accountId} real={real} example={example} />
    </Fold>
  );
}

export async function ExecutionSection({ tenantId, accountId, checks,practice }: { practice?:number; tenantId: string; accountId: string; checks?:PlanView['checks'] }) {
  const example = buildRehearsal(exampleAccount()).bundle;
  let real: RehearsalBundle;
  try {
    const ctx = await loadRealRehearsal(tenantId, accountId);
    real = ctx ? ctx.bundle : unavailableBundle(example, 'Cuenta no disponible.');
  } catch (e) {
    console.error('[ads/preview] carga', e instanceof Error ? e.message : 'error');
    real = unavailableBundle(example, 'No se pudo leer la cuenta.');
  }
  const saved = real.simulatedAccount ? await exerciseProgress(accountId).catch(()=>null) : null;
  return <>
    <ExecutionFold accountId={accountId} real={{...real,checks:real.simulatedAccount?null:checks}} example={example} />
    <Fold key={practice??0} initiallyOpen={practice!==undefined} id="practica" block title="Practicar optimizaciones" summary="65 casos ficticios · sin conexión con Google Ads">
      <Pilot65 initial={practice} key={accountId} rows={trainingCases()} saved={saved} save={saved ? exerciseStep.bind(null,accountId) : undefined} />
    </Fold>
  </>;
}
