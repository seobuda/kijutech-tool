// Google Ads · Recorrido de la medición: simulador (ADS-17-TAGS). PURO: razona sobre el escenario que elige el gestor.
// No abre la web, no envía formularios, no lee Google Ads ni el CRM. El resultado lleva `simulated: true` siempre.
import { isScenario, TRACE_STAGE_TECHNIQUE, TRACE_STAGES, type TraceScenario, type TraceStage } from '@/lib/ads/trace/model';

export type StepOutcome = 'ok' | 'aviso' | 'roto' | 'no_llega';
export type SimStep = { stage: TraceStage; outcome: StepOutcome; text: string; technique: string };
export type SimResult = {
  simulated: true;
  scenario: TraceScenario;
  leadSent: boolean;
  ads: { kind: 'observada' | 'modelada' | 'ninguna'; count: number };
  ga4: 'observado' | 'modelado' | 'no';
  crm: { lead: boolean; clickId: boolean };
  offlineMatch: boolean;
  steps: SimStep[];
  verdict: { tone: 'ok' | 'aviso' | 'roto'; text: string };
};

const NOT_REACHED = 'Sin envío, no se llega aquí.';

export function simulateJourney(s: TraceScenario): SimResult {
  if (!isScenario(s)) throw new Error('Escenario no válido');
  const leadSent = s.formulario !== 'caido';
  const tagsLoad = s.gtm === 'carga';
  const formVisible = s.formulario === 'ghl_pagina_gracias' || s.formulario === 'ghl_iframe_con_escucha';
  const basicDenied = s.consentimiento === 'rechazado_basico';
  const advancedDenied = s.consentimiento === 'rechazado_avanzado';
  const fires = leadSent && tagsLoad && formVisible;
  const perSend = s.duplicados === 'dos_veces' ? 2 : 1;

  const ads: SimResult['ads'] = !fires || basicDenied ? { kind: 'ninguna', count: 0 } : advancedDenied ? { kind: 'modelada', count: perSend } : { kind: 'observada', count: perSend };
  const ga4: SimResult['ga4'] = !fires || s.ga4 === 'no_dispara' || basicDenied ? 'no' : advancedDenied ? 'modelado' : 'observado';
  const crmLead = leadSent && s.crm === 'llega';
  const crm = { lead: crmLead, clickId: crmLead && s.clic_id === 'se_conserva' };

  const text: Record<TraceStage, { outcome: StepOutcome; text: string }> = {
    consentimiento:
      s.consentimiento === 'aceptado'
        ? { outcome: 'ok', text: 'Acepta: las etiquetas guardan cookies.' }
        : advancedDenied
          ? { outcome: 'aviso', text: 'Rechaza: pings sin cookies; Google modela la conversión.' }
          : basicDenied
            ? { outcome: 'aviso', text: 'Rechaza: las etiquetas no cargan; no hay dato por conversión.' }
            : { outcome: 'roto', text: 'Sin modo de consentimiento: mide, pero no cumple. Lo decide el cliente.' },
    gtm: tagsLoad ? { outcome: 'ok', text: 'El contenedor carga en la página.' } : { outcome: 'roto', text: 'El contenedor no carga: no dispara ninguna etiqueta.' },
    formulario:
      s.formulario === 'caido'
        ? { outcome: 'roto', text: 'El formulario no está: no hay lead.' }
        : s.formulario === 'ghl_pagina_gracias'
          ? { outcome: 'ok', text: 'Envía y redirige a una página de gracias con etiqueta.' }
          : s.formulario === 'ghl_iframe_con_escucha'
            ? { outcome: 'ok', text: 'Iframe de GHL; la página escucha el envío.' }
            : { outcome: 'roto', text: 'Iframe de otro dominio: la página no ve el envío.' },
    ga4: !leadSent
      ? { outcome: 'no_llega', text: NOT_REACHED }
      : !tagsLoad || !formVisible
        ? { outcome: 'roto', text: 'Ninguna etiqueta ve el envío.' }
        : s.ga4 === 'no_dispara'
          ? { outcome: 'roto', text: 'El evento de lead no dispara.' }
          : basicDenied
            ? { outcome: 'aviso', text: 'Sin consentimiento no se envía nada.' }
            : advancedDenied
              ? { outcome: 'aviso', text: 'Ping sin cookies: GA4 lo modela.' }
              : { outcome: 'ok', text: 'El evento de lead llega a GA4.' },
    conversion_ads: !leadSent
      ? { outcome: 'no_llega', text: NOT_REACHED }
      : ads.kind === 'ninguna'
        ? { outcome: 'roto', text: basicDenied && fires ? 'Sin consentimiento: ninguna conversión observada.' : 'Google Ads no recibe la conversión.' }
        : ads.count > 1
          ? { outcome: 'roto', text: `Dispara ${ads.count} veces: ${ads.count} conversiones por 1 lead.` }
          : ads.kind === 'modelada'
            ? { outcome: 'aviso', text: 'Conversión modelada, no observada.' }
            : { outcome: 'ok', text: 'Una conversión por lead.' },
    clic_id: !leadSent
      ? { outcome: 'no_llega', text: NOT_REACHED }
      : s.clic_id === 'se_pierde'
        ? { outcome: 'roto', text: 'El gclid no se guarda: la venta no vuelve a Google.' }
        : { outcome: 'ok', text: 'El gclid viaja en un campo oculto.' },
    crm: !leadSent
      ? { outcome: 'no_llega', text: NOT_REACHED }
      : !crmLead
        ? { outcome: 'roto', text: 'El lead no entra en el CRM: el cliente no lo recibe.' }
        : { outcome: crm.clickId ? 'ok' : 'aviso', text: crm.clickId ? 'Entra con su identificador.' : 'Entra sin identificador.' }
  };
  const steps = TRACE_STAGES.map((stage) => ({ stage, technique: TRACE_STAGE_TECHNIQUE[stage], ...text[stage] }));

  const verdict: SimResult['verdict'] = !leadSent
    ? { tone: 'roto', text: 'Formulario caído: ni lead ni conversión (T09).' }
    : !crmLead && ads.count > 0
      ? { tone: 'roto', text: 'Google Ads cuenta y el CRM no recibe: el lead se pierde (T10).' }
      : ads.count === 0 && crmLead
        ? { tone: 'roto', text: 'Hay lead y Google Ads no lo ve: la puja aprende sin señal.' }
        : ads.count === 0
          ? { tone: 'roto', text: 'Ni Google Ads ni el CRM registran el lead.' }
          : ads.count > 1
            ? { tone: 'roto', text: `Inflada: ${ads.count} conversiones por 1 lead.` }
            : !crm.clickId
              ? { tone: 'aviso', text: 'Lead sin identificador: la venta no se puede importar (T06).' }
              : s.consentimiento === 'sin_modo'
                ? { tone: 'aviso', text: 'Mide, pero sin modo de consentimiento (T04).' }
                : ads.kind === 'modelada'
                  ? { tone: 'aviso', text: 'Funciona; con el rechazo, Google modela la conversión.' }
                  : { tone: 'ok', text: 'Recorrido completo: 1 lead, 1 conversión, con identificador.' };

  return { simulated: true, scenario: { ...s }, leadSent, ads, ga4, crm, offlineMatch: crm.lead && crm.clickId, steps, verdict };
}
