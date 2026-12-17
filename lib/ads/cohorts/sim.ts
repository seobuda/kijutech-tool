// Módulo Google Ads · cohortes del CRM en modo simulado (ADS-17-CRM). Determinista, sin base de datos ni red: 12 meses
// de leads inventados de un negocio de reformas, con retraso de cualificación (~2 semanas) y de venta (~5 semanas),
// fechas de etapa que faltan, repetidos, pruebas, leads sin marcar y una importación agregada de llamadas y WhatsApp.
// Sirve a la pantalla y a las pruebas; ninguna clave se parece a un dato real.
import type { LeadStage } from '@/lib/ads/lead-rules';
import { buildCohortView, closedMonths, parseAggregateImport, type BusinessMonthInput, type CohortLead, type CohortView } from '@/lib/ads/cohorts/rules';

const DAY = 86_400_000;

function rnd(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export type CohortSimParams = {
  /** Leads al mes (1-500). */
  leadsPerMonth?: number;
  /** Fracción que acaba cualificada (0-1) y, de esas, la que acaba en venta (0-1). */
  qualifyRate?: number;
  saleRate?: number;
  /** Retraso medio en días hasta cualificar y hasta vender (1-120). */
  qualifyLagDays?: number;
  saleLagDays?: number;
  /** Fracción de etapas alcanzadas sin fecha (0-0,5). */
  missingDateShare?: number;
  seed?: number;
};

const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : d;
  return Math.min(hi, Math.max(lo, n));
};

export function normalizeSimParams(p: CohortSimParams | null | undefined): Required<CohortSimParams> {
  const x = p && typeof p === 'object' ? p : {};
  return {
    leadsPerMonth: Math.round(clamp(x.leadsPerMonth, 1, 500, 40)),
    qualifyRate: clamp(x.qualifyRate, 0, 1, 0.35),
    saleRate: clamp(x.saleRate, 0, 1, 0.3),
    qualifyLagDays: clamp(x.qualifyLagDays, 1, 120, 12),
    saleLagDays: clamp(x.saleLagDays, 1, 120, 35),
    missingDateShare: clamp(x.missingDateShare, 0, 0.5, 0.05),
    seed: Math.round(clamp(x.seed, 1, 2 ** 31 - 1, 20261217))
  };
}

/** 12 meses de leads sintéticos (claves «sim-…»), con repetidos, pruebas y sin marcar. */
export function simCohortLeads(now: Date, params?: CohortSimParams): CohortLead[] {
  const p = normalizeSimParams(params);
  const r = rnd(p.seed);
  const exp = (mean: number) => -Math.log(1 - r() * 0.999) * mean;
  const out: CohortLead[] = [];
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1);
  let n = 0;
  for (let m = 0; m < 12; m++) {
    const from = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + m, 1);
    const to = Math.min(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 10 + m, 1), now.getTime());
    const count = m === 11 ? Math.max(1, Math.round((p.leadsPerMonth * (to - from)) / (30 * DAY))) : p.leadsPerMonth;
    for (let i = 0; i < count; i++) {
      const submitted = new Date(from + r() * Math.max(1, to - from));
      const key = `sim-${++n}`;
      let stage: LeadStage = 'valido';
      let stageAt: Date | null = null;
      if (r() < 0.08) stage = 'no_valido';
      else if (r() < p.qualifyRate) {
        const q = submitted.getTime() + exp(p.qualifyLagDays) * DAY;
        const sold = r() < p.saleRate;
        const s = q + exp(p.saleLagDays) * DAY;
        if (sold && s <= now.getTime()) {
          stage = 'venta';
          stageAt = new Date(s);
        } else if (q <= now.getTime()) {
          stage = 'cualificado';
          stageAt = new Date(q);
        }
      }
      // Lo reciente aún sin marcar: una parte de lo de las 2 últimas semanas.
      if (stage === 'valido' && now.getTime() - submitted.getTime() < 14 * DAY && r() < 0.6) stage = 'nuevo';
      if (stage === 'valido' || stage === 'no_valido') stageAt = new Date(Math.min(now.getTime(), submitted.getTime() + 2 * DAY));
      if ((stage === 'cualificado' || stage === 'venta') && r() < p.missingDateShare) stageAt = null;
      out.push({ dedupKey: key, submittedAt: submitted, stage, stageAt, invalidReason: stage === 'no_valido' ? 'spam' : null, isTest: false });
      // Repetidos: el mismo lead entra dos veces (misma clave, días después) y otro marcado «Repetido».
      if (r() < 0.04) out.push({ dedupKey: key, submittedAt: new Date(Math.min(now.getTime(), submitted.getTime() + 2 * DAY)), stage: 'nuevo', stageAt: null, isTest: false });
      if (r() < 0.02) out.push({ dedupKey: `sim-dup-${n}`, submittedAt: submitted, stage: 'no_valido', stageAt: submitted, invalidReason: 'duplicado', isTest: false });
    }
  }
  out.push({ dedupKey: 'sim-prueba', submittedAt: new Date(start + DAY), stage: 'venta', stageAt: new Date(start + 2 * DAY), isTest: true });
  return out;
}

/** Formularios del negocio y conversiones de Google de los 6 meses cerrados (Google sube, el total no: canibalización). */
export function simBusinessMonths(now: Date): BusinessMonthInput[] {
  return closedMonths(now, 6).map((month, i) => ({ month, forms: i < 3 ? 46 : 45, googleForms: i < 3 ? 32 : 42, googleCalls: i < 3 ? 6 : 9, googleContacts: null }));
}

/** Importación agregada de ejemplo (texto como lo pegaría una persona). */
export function simImportText(now: Date): string {
  const lines = ['mes;canal;cantidad'];
  closedMonths(now, 6).forEach((m, i) => {
    lines.push(`${m};llamada;${i < 3 ? 20 : 19}`);
    lines.push(`${m};whatsapp;8`);
  });
  return lines.join('\n');
}

/** Vista completa con datos sintéticos (el «simulador» de la pantalla). */
export function simCohortView(now: Date, params?: CohortSimParams, opts: { withImport?: boolean } = {}): CohortView {
  const imp = opts.withImport === false ? null : parseAggregateImport(simImportText(now), now);
  return buildCohortView(simCohortLeads(now, params), simBusinessMonths(now), imp, now, { simulated: true });
}
