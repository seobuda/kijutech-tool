import { getUserIfAllowed } from '@/lib/auth/permissions';
import { reportError } from '@/lib/core/errors';
import { completeOAuth } from '@/lib/ads/settings';
import { discoverOAuthAccounts } from '@/lib/ads/oauth-discovery';
import { syncSchedules } from '@/lib/ads/sync';
import { ADS_OAUTH_COOKIE, AdsOAuthError, baseUrlStatus, clearPkceCookie, oauthErrorCode, readCookie, verifyAdsState } from '@/lib/ads/oauth';

// Vuelta del consentimiento de Google para Google Ads (30 nov 2026). Comprueba la sesión (super_admin), el estado firmado
// (misma cuenta, misma persona, 10 min) y el verificador PKCE de la cookie; cambia el código por el permiso permanente,
// comprueba que se marcó Google Ads, lee el correo del id_token y lo guarda cifrado (lib/ads/settings.ts). Después busca
// las cuentas que ve el correo para la pantalla «Elegir cuentas». Nunca enseña ni devuelve un token al navegador.
export async function GET(req: Request) {
  const bu = baseUrlStatus();
  const secure = bu.base.startsWith('https://');
  const back = (code: string) => new Response(null, { status: 303, headers: { Location: new URL(`/dashboard/ads/ajustes/conexion?google=${code}`, bu.base).toString(), 'Set-Cookie': clearPkceCookie(secure), 'Cache-Control': 'no-store' } });
  const user = await getUserIfAllowed('users');
  if (!user) return new Response('No autorizado', { status: 401 });
  const url = new URL(req.url);
  let state: { tenantId: string; userId: number } | null;
  try {
    state = verifyAdsState(url.searchParams.get('state') ?? '');
  } catch (e) {
    return back(e instanceof AdsOAuthError ? e.code : 'error');
  }
  if (!state || state.tenantId !== user.tenantId || state.userId !== user.id) return back('estado-no-valido');
  const gErr = url.searchParams.get('error');
  if (gErr) return back(gErr === 'access_denied' ? 'access_denied' : oauthErrorCode(gErr));
  const code = url.searchParams.get('code');
  if (!code) return back('cancelado');
  const verifier = readCookie(req.headers.get('cookie'), ADS_OAUTH_COOKIE);
  if (!verifier) return back('sin-pkce');
  try {
    const r = await completeOAuth(user.tenantId, user, code, verifier);
    if (r.code === 'ok' || r.code === 'ok-cambio') {
      // Lo que ve el correo, para «Elegir cuentas». Si falla, la pantalla tiene «Buscar cuentas».
      await discoverOAuthAccounts(user.tenantId).catch(() => undefined);
      await syncSchedules(user.tenantId).catch(() => undefined);
    }
    return back(r.code);
  } catch (e) {
    reportError({ source: 'ads', area: 'conexion', tenantId: user.tenantId, message: 'Google Ads: fallo al completar «Conectar con Google»', error: e, severity: 'error' });
    return back('error');
  }
}
