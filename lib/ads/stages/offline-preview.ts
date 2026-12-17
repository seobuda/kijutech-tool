import { createHash } from 'node:crypto';
import type { StageEvent } from '@/lib/ads/stages/model';

// Sin transporte. El llamante aporta la atribución ya verificada contra el formulario.
type Scope = { tenant: string; client: string; customer: string; locationId: string; pipelineId: string; form: string };
type Route = Scope & { stageId: string; action: string; sale: boolean };
type Attribution = Scope & {
  opportunityId: string; submissionId: string; gclid: string; consent: boolean;
  value?: number; currency?: string; source: 'WEB'|'IN_STORE'|'PHONE'|'OTHER';
};

export function offlinePreview(routes: Route[], events: StageEvent[], lead: Attribution, now: Date) {
  const keys = ['tenant','client','customer','locationId','pipelineId','form'] as const;
  if (!keys.every(k => lead[k]?.trim()) || !/^\d{10}$/.test(lead.customer) || !lead.opportunityId || !lead.submissionId ||
      !/^[\w-]{1,256}$/.test(lead.gclid) || lead.consent !== true || !Number.isFinite(+now) ||
      !['WEB','IN_STORE','PHONE','OTHER'].includes(lead.source)) throw Error('Atribución o consentimiento incompletos');
  const seen = new Set<string>();
  return [...events].sort((a,b) => Date.parse(a.occurredAt)-Date.parse(b.occurredAt)).flatMap(e => {
    if (e.locationId !== lead.locationId || e.pipelineId !== lead.pipelineId ||
        e.opportunityId !== lead.opportunityId || e.submissionId !== lead.submissionId) return [];
    const matches = routes.filter(r => keys.every(k => r[k] === lead[k]) && r.stageId === e.stageId);
    if (!matches.length) return [];
    const [r] = matches;
    if (matches.length !== 1 || !r.stageId || !/^[1-9]\d*$/.test(r.action) || typeof r.sale !== 'boolean') throw Error('Ruta ambigua o inválida');
    const time = Date.parse(e.occurredAt);
    if (e.timeSource !== 'exact' || !Number.isFinite(time) || time > +now || !/(Z|[+-]\d\d:\d\d)$/.test(e.occurredAt)) throw Error('Fecha sin verificar');
    if (r.sale && (!Number.isFinite(lead.value) || !(lead.value! > 0) || !/^[A-Z]{3}$/.test(lead.currency ?? ''))) throw Error('Venta sin importe o moneda');
    const transactionId = createHash('sha256').update(JSON.stringify([lead.tenant,lead.customer,lead.locationId,lead.opportunityId,r.action])).digest('hex');
    if (seen.has(transactionId)) return [];
    seen.add(transactionId);
    return [{
      validateOnly: true as const,
      destinations: [{ operatingAccount: { accountType: 'GOOGLE_ADS', accountId: lead.customer }, productDestinationId: r.action }],
      events: [{ transactionId, eventTimestamp: new Date(time).toISOString(), eventSource: lead.source,
        adIdentifiers: { gclid: lead.gclid }, ...(r.sale ? { conversionValue: lead.value, currency: lead.currency } : {}) }]
    }];
  });
}
