// Módulo Google Ads · G4: el ÚNICO sitio donde se construye un enlace a la interfaz de Google Ads (revisión del 29 nov,
// docs/ads/REVISION-FABLE-29NOV.md §2 G4 y U5). Función pura, sin dependencias: la usan Hoy, la tarjeta del hallazgo,
// el lote de términos y las pruebas.
//
// Estado (29 nov 2026): **sin verificar con una sesión real.** Los parámetros que eligen la cuenta y la campaña en la URL
// de Google Ads (`ocid`, `__c`, `__u`, `campaignId`…) no están documentados y cambian; no se inventan. Mientras
// `DEEP_LINK_VERIFIED` sea `false`, el enlace lleva a la pantalla genérica y Google abre la ÚLTIMA cuenta usada: por eso
// cada botón dice «comprueba arriba que estás en 123-456-7890» y deja el número copiable (degradación de U5).
//
// Qué verificar el día de la cuenta real (y luego cubrir con una prueba en tests/ads-hoy-cartera.test.ts):
//  1. Abrir la cuenta desde la MCC y copiar la URL de «Resumen», «Campañas», una campaña concreta, «Palabras clave
//     negativas», «Términos de búsqueda» e «Historial de cambios».
//  2. Anotar qué parámetro elige la cuenta (¿`ocid` = id interno, distinto del número 123-456-7890?) y cuál la campaña
//     (¿`campaignId` = id nativo de la API?). Si hace falta un id interno que la API no da, el enlace profundo NO es
//     posible y se queda la degradación.
//  3. Comprobar que el enlace funciona con OTRA cuenta abierta antes (que cambia de cuenta de verdad) y con un usuario
//     que entra por la MCC.
//  4. Solo entonces: rellenar `accountParams` / `campaignParams`, poner `DEEP_LINK_VERIFIED = true` y quitar el «comprueba
//     arriba» de las pantallas (lo deciden `link.deep` y `link.checkAccount`).

/** Pantallas de Google Ads a las que se enlaza. Las rutas son las de la interfaz web [por verificar con la sesión real]. */
export type AdsLinkView = 'resumen' | 'campanas' | 'negativas' | 'historial';

const BASE = 'https://ads.google.com';
const VIEW_PATH: Record<AdsLinkView, string> = {
  resumen: '/aw/overview',
  campanas: '/aw/campaigns',
  // La única que ya se usaba (lote de términos, paso 4).
  negativas: '/aw/keywords/negative',
  historial: '/aw/changehistory'
};

/** Cambiar a `true` solo tras la verificación con una sesión real (lista de arriba). */
export const DEEP_LINK_VERIFIED = false;

export type AdsLink = {
  url: string;
  /** `true` solo si la URL abre de verdad esta cuenta (y la campaña, si se pidió). */
  deep: boolean;
  /** Número de cuenta con guiones para comprobar arriba en Google Ads y copiarlo; `null` si no hay cuenta. */
  checkAccount: string | null;
  /** Texto del botón, honesto con lo anterior. */
  label: string;
};

/** «1234567890» → «123-456-7890» (lo que enseña Google Ads arriba). Acepta también el número ya con guiones. */
export function customerIdLabel(customerId: string | null | undefined): string | null {
  if (!customerId) return null;
  const digits = customerId.replace(/\D/g, '');
  return digits.length === 10 ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}` : customerId;
}

/**
 * Enlace a Google Ads para una cuenta (y, cuando se verifique, una campaña). Hoy siempre degrada: URL genérica de la
 * vista y `deep: false`, con el número para comprobar.
 */
export function adsDeepLink(opts: { customerId: string | null | undefined; campaignNativeId?: string | null; view?: AdsLinkView }): AdsLink {
  const view = opts.view ?? 'resumen';
  const check = customerIdLabel(opts.customerId);
  const url = `${BASE}${VIEW_PATH[view]}`;
  // Aquí irán `accountParams(customerId)` y `campaignParams(campaignNativeId)` cuando se conozcan (ver cabecera).
  // Mientras no esté verificado, `deep` es `false` aunque se pida campaña: la URL no la lleva.
  return { url, deep: DEEP_LINK_VERIFIED, checkAccount: check, label: 'Abrir Google Ads' };
}
