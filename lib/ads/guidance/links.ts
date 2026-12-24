// Google Ads · enlaces internos de la guía del manual (ADS-17-GUIA). Solo rutas del módulo; nunca una dirección externa.
// Si el identificador de cuenta no tiene forma de UUID, las rutas de la cuenta no se arman (no se pinta un enlace a otra).
import type { GuideTarget } from '@/lib/ads/guidance/catalog';
import { hoyHref, planHref, resumenHref, terminosHref, mesHref } from '@/lib/ads/vistas';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isAccountId = (id: unknown): id is string => typeof id === 'string' && UUID.test(id);

export const TARGET_LABEL: Record<GuideTarget, string> = {
  hoy: 'Mi día',
  hallazgos: 'Diagnóstico de caídas',
  resumen: 'Resumen',
  revision: 'Resumen · Revisión',
  porque: 'Porqué',
  rendimiento: 'Rendimiento',
  datos: 'Datos',
  datos_horas: 'Datos · Por horas',
  datos_campanas: 'Datos · Por campaña',
  terminos: 'Términos',
  plan_margen: 'Técnicas y ensayos · Margen',
  plan_dinero: 'Técnicas y ensayos · Dinero y anuncios',
  plan_cliente: 'Técnicas y ensayos · Para el cliente',
  plan_resultados: 'Técnicas y ensayos · Resultados',
  plan_ajustes: 'Técnicas y ensayos · Ajustes y datos',
  mes: 'Mes e informe',
  acuerdo: 'Acuerdo',
  leads: 'Leads',
  leads_guia: 'Leads · guía',
  leads_embudo: 'Leads · cliente → Embudo',
  leads_formularios: 'Leads · cliente → Formularios',
  aprendizaje: 'Aprendizaje'
};

/** Vistas de Leads de un cliente (`?vista=` de app/(dashboard)/dashboard/ads/leads/[clientId]/page.tsx). */
const LEADS_CLIENT_VISTA = { leads_embudo: 'embudo', leads_formularios: 'formularios' } as const;

/**
 * Dirección interna de una pantalla para esta cuenta; `null` si la cuenta no es válida y la ruta es de la cuenta.
 * Las vistas de Leads de un cliente necesitan su identificador: sin uno válido se lleva a la lista de Leads, donde se elige.
 */
export function targetHref(target: GuideTarget, accountId: string, clientId?: string | null): string | null {
  switch (target) {
    case 'leads_embudo':
    case 'leads_formularios':
      return isAccountId(clientId) ? `/dashboard/ads/leads/${clientId.toLowerCase()}?vista=${LEADS_CLIENT_VISTA[target]}` : '/dashboard/ads/leads';
    case 'hoy':
      return hoyHref('hacer');
    case 'hallazgos':
      return '/dashboard/ads/hallazgos';
    case 'leads':
      return '/dashboard/ads/leads';
    case 'leads_guia':
      return '/dashboard/ads/leads/guia';
    case 'aprendizaje':
      return '/dashboard/ads/aprendizaje';
  }
  if (!isAccountId(accountId)) return null;
  const base = `/dashboard/ads/cuentas/${accountId}`;
  switch (target) {
    case 'resumen':
      return resumenHref(accountId, 'estado');
    case 'revision':
      return resumenHref(accountId, 'revision');
    case 'porque':
      return `${base}/porque`;
    case 'rendimiento':
      return `${base}/rendimiento`;
    case 'datos':
      return `${base}/datos`;
    case 'datos_horas':
      return `${base}/datos?vista=horas`;
    case 'datos_campanas':
      return `${base}/datos?vista=campanas`;
    case 'terminos':
      return terminosHref(accountId, 'lote');
    case 'plan_margen':
      return planHref(accountId, 'margen');
    case 'plan_dinero':
      return planHref(accountId, 'dinero');
    case 'plan_cliente':
      return planHref(accountId, 'cliente');
    case 'plan_resultados':
      return planHref(accountId, 'resultados');
    case 'plan_ajustes':
      return planHref(accountId, 'ajustes');
    case 'mes':
      return mesHref(accountId, 'cierre');
    case 'acuerdo':
      return `${base}/acuerdo`;
  }
  return null;
}
