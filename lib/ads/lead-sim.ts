// Módulo Google Ads · leads en modo simulado (credencial «SIM»). NUNCA sale a internet ni toca la base de datos: genera, de
// forma determinista, 90 días de leads marcados de un negocio de reformas inventado para que la pantalla de leads y las
// pruebas tengan datos. Escenarios: una campaña «barata pero no cierra» (LEAD-02), spam de madrugada (LEAD-03), un 12 % de
// leads fuera de zona (LEAD-06), PMax en «automático sin desglose» y ventas con valor (LEAD-04). Va aparte de sim.ts para no
// mezclar con las cuentas simuladas de la MCC.
import type { QCampaign, QLead, LeadStage, InvalidReason } from '@/lib/ads/lead-rules';

function rnd(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export const SIM_LEAD_CLIENT = 'Reformas Demo (simulado)';

export function simLeadDataset(now: Date = new Date()): { leads: QLead[]; campaigns: QCampaign[]; months: { month: string; totalLeads: number; googleConversions: number }[] } {
  const r = rnd(20261129);
  const campaigns: QCampaign[] = [
    { nativeId: '7700001', name: 'Búsqueda · Reformas integrales', channelType: 'SEARCH', cost: 2400, brand: false },
    { nativeId: '7700002', name: 'Búsqueda · Baños baratos', channelType: 'SEARCH', cost: 900, brand: false },
    { nativeId: '7700003', name: 'Búsqueda · Marca', channelType: 'SEARCH', cost: 150, brand: true },
    { nativeId: '7700004', name: 'PMax · Reformas', channelType: 'PERFORMANCE_MAX', cost: 1100, brand: false }
  ];
  const plan: { camp: string | null; n: number; qual: number; night?: number }[] = [
    { camp: '7700001', n: 40, qual: 0.45 },
    { camp: '7700002', n: 36, qual: 0.08 },
    { camp: '7700003', n: 10, qual: 0.6 },
    { camp: '7700004', n: 24, qual: 0.25, night: 0.35 },
    { camp: null, n: 30, qual: 0.35 }
  ];
  const leads: QLead[] = [];
  let i = 0;
  for (const p of plan) {
    for (let k = 0; k < p.n; k++) {
      const daysAgo = Math.floor(r() * 88) + 1;
      const night = p.night && r() < p.night;
      const hour = night ? Math.floor(r() * 6) + 1 : 8 + Math.floor(r() * 11);
      const at = new Date(now.getTime() - daysAgo * 86_400_000);
      at.setUTCHours(hour - 1, Math.floor(r() * 60), 0, 0);
      const markedRoll = r();
      let stage: LeadStage = 'nuevo';
      let reason: InvalidReason | null = null;
      let value: number | null = null;
      if (markedRoll < 0.85) {
        const q = r();
        if (night && r() < 0.8) {
          stage = 'no_valido';
          reason = 'spam';
        } else if (q < p.qual) {
          stage = r() < 0.3 ? 'venta' : 'cualificado';
          if (stage === 'venta') value = Math.round(3000 + r() * 9000);
        } else if (r() < 0.25) {
          stage = 'no_valido';
          reason = r() < 0.5 ? 'fuera_zona' : 'no_ofrece';
        } else stage = 'valido';
      }
      leads.push({ id: `sim-${i++}`, submittedAt: at, stage, invalidReason: reason, campaignNativeId: p.camp, formName: p.camp === '7700004' ? 'Formulario de Google' : 'Pide presupuesto', service: p.camp === '7700002' ? 'Baños' : 'Reforma integral', value, isTest: false });
    }
  }
  const months: { month: string; totalLeads: number; googleConversions: number }[] = [];
  for (let m = 6; m >= 1; m--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, 1));
    months.push({ month: d.toISOString().slice(0, 7), totalLeads: m <= 3 ? 45 : 46, googleConversions: m <= 3 ? 36 + Math.round(r() * 4) : 26 + Math.round(r() * 3) });
  }
  return { leads, campaigns, months };
}
