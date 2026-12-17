// Módulo Google Ads · oportunidades del CRM (ADS-17-OPORT): datos SINTÉTICOS para el modo simulado y las pruebas.
// Deterministas (semilla fija), sin ninguna persona real: contactos «sim-c-…», envíos «sim-s-…», oportunidades «sim-o-…».
// Incluyen a propósito los casos difíciles: duplicados por página, contactos con dos envíos (cruce ambiguo), leads sin
// formulario (llamadas), spam, perdidas tras cualificar y oportunidades sin fecha de etapa.
import type { StageMap } from '@/lib/ads/opportunities/contract';
import type { OppRecord, SubmissionRef } from '@/lib/ads/opportunities/rules';

const DAY = 86_400_000;

export const SIM_STAGE_LABELS: Record<string, string> = {
  'sim-st-nuevo': 'Nuevo lead',
  'sim-st-contactado': 'Contactado',
  'sim-st-cualificado': 'Cualificado',
  'sim-st-ganado': 'Ganado',
  'sim-st-spam': 'No válido'
};

export const SIM_STAGE_MAP: StageMap = {
  'sim-st-nuevo': 'nuevo',
  'sim-st-contactado': 'valido',
  'sim-st-cualificado': 'cualificado',
  'sim-st-ganado': 'venta',
  'sim-st-spam': 'no_valido'
};

/** Generador congruencial con semilla: el mismo resultado en cada ejecución. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0;
    return s / 4_294_967_296;
  };
}

export type SimOpportunities = { records: OppRecord[]; submissions: SubmissionRef[]; stageLabels: Record<string, string>; stageMap: StageMap };

export function simulatedOpportunities(now: Date, opts: { leads?: number; seed?: number } = {}): SimOpportunities {
  const rand = rng(opts.seed ?? 17);
  const n = opts.leads ?? 320;
  const t0 = now.getTime();
  const records: OppRecord[] = [];
  const submissions: SubmissionRef[] = [];
  const expo = (mean: number) => -Math.log(1 - rand()) * mean;
  for (let i = 0; i < n; i++) {
    const contactKey = `sim-c-${i}`;
    const created = new Date(t0 - Math.floor(rand() * 360 * DAY) - DAY);
    const via = rand();
    if (via < 0.7) submissions.push({ ref: `sim-s-${i}`, contactKey, submittedAt: new Date(created.getTime() - Math.floor(rand() * 2 * 3_600_000)) });
    else if (via < 0.8) {
      // Dos envíos del mismo contacto en la ventana: cruce ambiguo.
      submissions.push({ ref: `sim-s-${i}-a`, contactKey, submittedAt: new Date(created.getTime() - 3 * DAY) });
      submissions.push({ ref: `sim-s-${i}-b`, contactKey, submittedAt: new Date(created.getTime() - 3_600_000) });
    }
    const base: OppRecord = { key: `sim-o-${i}`, contactKey, pipelineId: 'sim-pl-1', stageId: 'sim-st-nuevo', stageLabel: null, status: 'abierta', createdAt: created, stageEnteredAt: created, statusChangedAt: null, submissionRef: null, value: null };
    const at = (lagDays: number) => {
      const d = new Date(created.getTime() + lagDays * DAY);
      return d.getTime() <= t0 ? d : null;
    };
    const roll = rand();
    if (roll < 0.15) Object.assign(base, { stageId: 'sim-st-spam', stageEnteredAt: at(0.5) ?? created });
    else {
      const contacted = at(1);
      if (contacted) Object.assign(base, { stageId: 'sim-st-contactado', stageEnteredAt: contacted });
      if (rand() < 0.55) {
        const q = at(1 + expo(6));
        if (q) {
          Object.assign(base, { stageId: 'sim-st-cualificado', stageEnteredAt: q });
          const r2 = rand();
          if (r2 < 0.35) {
            const w = at((q.getTime() - created.getTime()) / DAY + expo(20));
            if (w) Object.assign(base, { stageId: 'sim-st-ganado', stageEnteredAt: w, status: 'ganada', statusChangedAt: w, value: Math.round(800 + rand() * 2400) });
          } else if (r2 < 0.6) {
            const l = at((q.getTime() - created.getTime()) / DAY + expo(15));
            if (l) Object.assign(base, { status: 'perdida', statusChangedAt: l });
          }
        }
      }
    }
    // Algunas oportunidades antiguas sin fecha de etapa (importadas): no hay fecha fiable.
    if (rand() < 0.05) base.stageEnteredAt = null;
    records.push(base);
    // La misma oportunidad repetida en dos páginas de la búsqueda.
    if (i % 53 === 0) records.push({ ...base });
  }
  return { records, submissions, stageLabels: { ...SIM_STAGE_LABELS }, stageMap: { ...SIM_STAGE_MAP } };
}
