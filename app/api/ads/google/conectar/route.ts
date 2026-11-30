import { getUserIfAllowed } from '@/lib/auth/permissions';
import { oauthStartInfo } from '@/lib/ads/settings';
import { ADS_OAUTH_CALLBACK_PATH, AdsOAuthError, adsAuthUrl, baseUrlStatus, pkceCookie, pkcePair, sameOrigin, signAdsState } from '@/lib/ads/oauth';

// Google Ads → Ajustes → Conexión → «Conectar con Google» (30 nov 2026). Solo super_admin (el permiso de Google Ads puede
// escribir: G3). Fable (30 nov): solo por POST desde un formulario del propio panel (mismo origen); un enlace externo o un
// GET no inicia el flujo. Firma el estado (cuenta + persona, 10 min, AUTH_SECRET obligatorio), guarda el verificador PKCE
// en una cookie httpOnly que solo viaja a la ruta de vuelta y lleva al consentimiento de Google con el cliente OAuth
// PROPIO de Ads. En modo simulado no sale a internet: vuelve directamente con el código «sim».

export async function POST(req: Request) {
  const bu = baseUrlStatus();
  const back = (code: string) => new Response(null, { status: 303, headers: { Location: new URL(`/dashboard/ads/ajustes/conexion?google=${code}`, bu.base).toString(), 'Cache-Control': 'no-store' } });
  const user = await getUserIfAllowed('users');
  if (!user) return new Response('No autorizado', { status: 401 });
  if (!sameOrigin(req, bu.base)) return new Response('Petición no permitida', { status: 403 });
  const info = await oauthStartInfo(user.tenantId);
  if (!info.clientId) return back('falta-cliente');
  if (!info.sim && !bu.ok) return back('base-url');
  let state: string;
  try {
    state = signAdsState(user.tenantId, user.id);
  } catch (e) {
    return back(e instanceof AdsOAuthError ? e.code : 'error');
  }
  const { verifier, challenge } = pkcePair();
  const secure = bu.base.startsWith('https://');
  const location = info.sim ? new URL(`${ADS_OAUTH_CALLBACK_PATH}?code=sim&state=${encodeURIComponent(state)}`, bu.base).toString() : adsAuthUrl(info.clientId, state, challenge, { loginHint: info.currentEmail });
  return new Response(null, { status: 303, headers: { Location: location, 'Set-Cookie': pkceCookie(verifier, secure), 'Cache-Control': 'no-store' } });
}
