import 'server-only';

// Módulo Google Ads · INF-06 «Preguntar a la cuenta»: herramienta de SOLO LECTURA para los agentes que ya existen (se
// publica en el registro de herramientas del núcleo; el módulo Agentes no importa Ads). Las cifras las calcula el código
// y la fecha va siempre explícita (6.3): el modelo que la use solo redacta. Nunca devuelve la cuota de agencia ni datos de
// leads.
import { registerTools, type AgentTool } from '@/lib/core/capabilities';
import { listAccounts, getSettingsRow } from '@/lib/ads/store';
import { formatCustomerId } from '@/lib/ads/rules';
import { planView } from '@/lib/ads/plan-views';
import { normTerm } from '@/lib/ads/term-rules';

const money = (v: number | null | undefined, cur: string | null) => (v === null || v === undefined ? '—' : `${Math.round(v * 100) / 100} ${cur ?? 'EUR'}`);
const clip = (s: string, n = 160) => s.replace(/\s+/g, ' ').slice(0, n);

export async function askAccount(tenantId: string, query: string): Promise<string> {
  const row = await getSettingsRow(tenantId);
  if (!row || row.authMode === 'none') return 'Google Ads no está configurado.';
  const q = normTerm(query);
  const digits = query.replace(/\D/g, '');
  const accounts = await listAccounts(tenantId, { trackedOnly: true, simulated: row.authMode === 'sim' });
  const acc = accounts.find((a) => (digits.length === 10 && a.customerId === digits) || (q && normTerm(a.name ?? '').includes(q)));
  if (!acc) return `No encuentro una cuenta de Google Ads seguida que se llame «${clip(query, 60)}». Cuentas: ${accounts.map((a) => a.name ?? formatCustomerId(a.customerId)).join(', ').slice(0, 600)}.`;
  const v = await planView(tenantId, acc.id);
  if (!v?.review || !v.summary) return `La cuenta ${acc.name ?? acc.customerId} aún no tiene revisión de planificación.`;
  const s = v.summary;
  const cur = v.account.currency;
  const out: string[] = [];
  out.push(`Cuenta ${acc.name ?? acc.customerId}${acc.simulated ? ' (SIMULADA)' : ''}. Revisión de planificación del ${v.review.createdAt.slice(0, 10)} con datos del ${v.review.periodFrom} al ${v.review.periodTo} (30 días cerrados).`);
  out.push(`Gasto sin marca ${money(s.spend30, cur)}; ${s.leadsMonth} conversiones; CPL ${money(s.cpl30, cur)}; CPL máximo ${s.cplMax.value ? `${money(s.cplMax.value, cur)} (${s.cplMax.note})` : `sin definir (${s.cplMax.note})`}. Marca aparte: ${money(s.brandSpend30, cur)}.`);
  out.push(`Semáforo de escalado: medición ${s.lights.medicion.state} (${s.lights.medicion.why}); calidad del lead ${s.lights.calidad.state} (${s.lights.calidad.why}); capacidad ${s.lights.capacidad.state} (${s.lights.capacidad.why}).`);
  if (s.scenarios.length) out.push(`Escenarios (curva: ${clip(s.curveNote)}): ${s.scenarios.map((x) => `${x.delta === 0 ? 'igual' : `${x.delta > 0 ? '+' : ''}${Math.round(x.delta * 100)} %`} → ${x.leadsLow}–${x.leadsHigh} leads/mes`).join('; ')}.`);
  else out.push(`Sin escenarios: ${clip(s.curveNote)}.`);
  if (v.top.length) out.push(`Dónde hay margen: ${v.top.map((i) => clip(i.title, 120)).join(' · ')}.`);
  out.push(`Pendiente en la revisión: ${v.counts.mal} cosas que mirar, ${v.counts.noComprobado} sin comprobar.`);
  return out.join('\n').slice(0, 4000);
}

const tool: AgentTool = {
  name: 'ads_preguntar_cuenta',
  module: 'ads',
  title: 'Google Ads: preguntar a una cuenta',
  description:
    'Resumen de planificación de una cuenta de Google Ads con fechas explícitas: gasto, conversiones, CPL frente al máximo, semáforo de escalado (medición, calidad del lead, capacidad), escenarios de presupuesto y dónde hay margen. Las cifras ya vienen calculadas: no las recalcules. Solo lectura; nada de esto cambia la cuenta.',
  risk: 'lectura',
  inputSchema: { type: 'object', properties: { cuenta: { type: 'string', description: 'Nombre de la cuenta o del cliente, o el id de 10 dígitos' } }, required: ['cuenta'], additionalProperties: false },
  available: async (tenantId) => {
    const row = await getSettingsRow(tenantId);
    return Boolean(row && row.authMode !== 'none');
  },
  run: async (ctx, input) => ({ ok: true, content: await askAccount(ctx.tenantId, String(input.cuenta ?? '')) })
};

let registered = false;
export function registerAdsAgentTools(): void {
  if (registered) return;
  registered = true;
  registerTools([tool]);
}
