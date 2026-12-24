import 'server-only';

// Google Ads · datos de la cabecera persistente de la cuenta (piloto PA-PRES-01, 1 dic 2026; P1, P2, P11 y P14 de la
// auditoría). La pinta el layout de la cuenta encima de las seis sub-pestañas: nombre, número copiable, nivel, simulada,
// «Abrir Google Ads», cliente, frescura y próxima revisión. Función interna (no se exporta desde 'use server'): quien la
// llama ya comprobó el permiso. Reutiliza las consultas de la página con `cache()` (lib/ads/views.ts): en la misma petición
// no se repite la cartera de 125 días. Sin llamadas a Google.
import { accountViewsCached, portfolioForAccount } from '@/lib/ads/views';
import { dataFreshness } from '@/lib/ads/hoy-cartera';
import { problemsText } from '@/lib/ads/glossary';
import { avanceDescarga, type AvanceDescarga } from '@/lib/ads/avance-descarga';
import { adsDeepLink, type AdsLink } from '@/lib/ads/links';

export type AccountHeaderView = {
  id: string;
  name: string;
  customerIdLabel: string;
  simulated: boolean;
  level: string | null;
  clientId: string | null;
  clientName: string | null;
  /** «Datos cerrados hasta el 28 nov · última descarga hoy 06:30» (fuente: métricas, como Hoy y Cartera). */
  freshness: string | null;
  readings?: string[];
  /** Relleno de fondo de una cuenta antigua: cuánta historia tiene ya. null = nada que decir. */
  history?: string | null;
  nextReview: string | null;
  reviewOverdue: boolean;
  /** Fuentes sin comprobar ahora mismo, una frase por motivo («Descarga atrasada: métricas»). Vacío si está comprobada. */
  unchecked: string[];
  /** Supervisión F5: la parte de estado (frescura, revisión, cobertura) no se pudo leer; la identidad sí se pinta. */
  stateFailed: boolean;
  /** Enlace a Google Ads; nunca en una cuenta simulada (no existe en Google Ads). */
  gads: AdsLink | null;
};

/** Parte de estado (cartera de 125 días). Puede fallar sin tumbar la identidad. */
type HeaderState = Pick<AccountHeaderView, 'freshness' | 'readings' | 'history' | 'nextReview' | 'reviewOverdue' | 'unchecked'>;

/**
 * Dos pasos (supervisión F5): la identidad (nombre, número, simulada, cliente) sale de la lista de cuentas; el estado, de la
 * cartera. Si falla el estado, se pinta la identidad con «No se pudo cargar el estado de la cuenta». Si falla la identidad,
 * lanza (la cabecera no se pinta y la página sigue). `loadState` se puede sustituir en las pruebas.
 */
export async function accountHeaderView(
  tenantId: string,
  accountId: string,
  now: Date = new Date(),
  loadState: (tenantId: string, accountId: string, lastCoverage: string | null, now: Date) => Promise<HeaderState> = headerState
): Promise<AccountHeaderView | null> {
  const account = (await accountViewsCached(tenantId)).find((a) => a.id === accountId);
  if (!account) return null;
  let state: HeaderState = { freshness: null, nextReview: null, reviewOverdue: false, unchecked: [] };
  let stateFailed = false;
  try {
    state = await loadState(tenantId, accountId, account.lastCoverage, now);
  } catch (e) {
    console.error('[ads] cabecera de la cuenta: estado', e);
    stateFailed = true;
  }
  return {
    id: account.id,
    name: account.name ?? account.customerIdLabel,
    customerIdLabel: account.customerIdLabel,
    simulated: account.simulated,
    level: account.level,
    clientId: account.clientId,
    clientName: account.clientName,
    ...state,
    stateFailed,
    gads: account.simulated ? null : adsDeepLink({ customerId: account.customerId, view: 'resumen' })
  };
}

/** «Historia guardada: campañas 8 de 14 meses · búsquedas 3 de 12 meses». Las cuentas nuevas tienen su propio bloque en el Resumen. */
export function historyText(a: AvanceDescarga | null): string | null {
  if (!a?.terminado) return null;
  const nombre = { campanas: 'campañas', busquedas: 'búsquedas', detalle: 'grupos, palabras y anuncios' } as const;
  const faltan = a.pasos.flatMap((p) => (p.estado !== 'hecho' && p.hecho !== null && p.objetivo !== null && (p.paso === 'campanas' || p.paso === 'busquedas' || p.paso === 'detalle') ? [`${nombre[p.paso]} ${p.hecho} de ${p.objetivo} meses`] : []));
  return faltan.length ? `Historia guardada: ${faltan.join(' · ')}` : null;
}

async function headerState(tenantId: string, accountId: string, lastCoverage: string | null, now: Date): Promise<HeaderState> {
  const [portfolio, avance] = await Promise.all([
    portfolioForAccount(tenantId, accountId),
    // Un fallo aquí solo quita su línea.
    avanceDescarga(tenantId, accountId).catch((e) => {
      console.error('[ads] cabecera de la cuenta: historia guardada', e);
      return null;
    })
  ]);
  const row = portfolio.rows.find((r) => r.accountId === accountId) ?? null;
  const coverage = portfolio.coverage.accounts.find((c) => c.accountId === accountId) ?? null;
  // U12: la última descarga correcta de MÉTRICAS (no de cualquier fuente: el historial puede ir al día con las métricas caídas).
  const metricas = coverage?.sources.find((x) => x.source === 'metricas')?.lastOkAt ?? null;
  return {
    freshness: dataFreshness({ lastComplete: [lastCoverage], lastDownloads: [metricas] }, now).text,
    history: historyText(avance),
    readings:coverage?.sources.map(s=>{
      const time=s.lastOkAt?new Date(s.lastOkAt).toLocaleString('es-ES',{timeZone:'Europe/Madrid',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'sin lectura';
      return s.label+' · '+time+(s.lastError?' · última consulta incompleta':'');
    }),
    nextReview: row?.nextReview ?? null,
    reviewOverdue: row?.reviewOverdue ?? false,
    unchecked: coverage && !coverage.checked ? problemsText(coverage.problems) : []
  };
}
