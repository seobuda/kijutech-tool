import 'server-only';

// Módulo Google Ads · comprobación de las páginas de destino con gasto (regla 3; diseño §6 y §6.5). Usa el `safeFetcher`
// del rastreador del núcleo (solo direcciones públicas, sin seguir redirecciones, con tope de tamaño). Una página cuenta
// como caída cuando falla en DOS comprobaciones seguidas con al menos 10 minutos entre ellas (un fallo suelto no avisa).
// 403/429 → «no comprobable» (cortafuegos ante un bot). Las cuentas simuladas NUNCA salen a internet.
// Solo lectura: una petición GET a la web del cliente, como haría un visitante.
//
// Paso 5 (MED-18 y MED-16, diseño §15.3): una vez al día (cada hora si la última falló; avisa a los 3 fallos) se lee el formulario de la
// página, SIN ENVIAR NADA: si existe, a dónde envía, qué campos tiene (su huella) y si el nombre de su destino se resuelve
// (DNS; al destino no se le pide nada: un GET a un receptor de formularios podría tomarse como un envío).
//
// D1 · R9 (21 dic 2026): en cuentas de tipo «tienda» NO se busca formulario (ni detección ni DNS del destino, tampoco en el
// arranque simulado). La página se sigue pidiendo igual (caída, redirecciones) y se siguen leyendo las etiquetas. Se guarda
// `formStatus: 'no_comprobable'` con `formSummary.reason = 'no_aplica_por_tipo'`, sin borrar huellas ni fechas históricas.
// Contactos y sin tipo (null) siguen como antes; si la cuenta vuelve a contactos, la prueba toca enseguida.
import { safeFetcher, type Fetcher } from '@/lib/core/crawler';
import { normalizeUrl } from '@/lib/core/crawl-extract';
import { resolvesPublic } from '@/lib/core/net';
import { classifyLanding } from '@/lib/ads/finding-rules';
import { detectForms, formCheckDue, FORM_FAIL_GAP_MS } from '@/lib/ads/form-check';
import { extractTagIds, readTagHistory, updateTagHistory } from '@/lib/ads/tag-check';
import { SERVICE_HOURS, zonedParts } from '@/lib/ads/rules';
import { downLandingsToRecheck, landingToCheck, updateLanding } from '@/lib/ads/findings-store';
import { simLandingHtml } from '@/lib/ads/sim';
import { checkableLandingUrl } from '@/lib/ads/landing-url';
import { getAccount, markSyncFail, markSyncOk } from '@/lib/ads/store';
import type { adsLandingUrls } from '@/lib/db/schema';

export const LANDING_MIN_GAP_MS = 10 * 60_000;

/** Motivo en `formSummary.reason` cuando no se busca formulario por el tipo de cuenta (tienda). */
export const FORM_REASON_NOT_APPLICABLE = 'no_aplica_por_tipo';

/** Página simulada (nunca sale a internet). `past`: cómo era antes del escenario del paso 5 (formulario aún presente). */
const simFetcherAt =
  (past: boolean): Fetcher =>
  async (url) => {
    const body = simLandingHtml(url, past);
    return { status: 200, location: null, contentType: 'text/html; charset=utf-8', xRobots: null, body, bytes: body.length, ms: 1 };
  };

type LandingRow = typeof adsLandingUrls.$inferSelect;

const prevSummary = (u: LandingRow): Record<string, unknown> => (u.formSummary as Record<string, unknown> | null) ?? {};
/** ¿La última pasada no buscó formulario por ser tienda? */
const markedNotApplicable = (u: LandingRow): boolean => prevSummary(u).reason === FORM_REASON_NOT_APPLICABLE;

/** HTML de la página siguiendo hasta 3 redirecciones (cada salto pasa otra vez por el filtro de direcciones públicas). */
async function pageHtml(fetcher: Fetcher, url: string, first: Awaited<ReturnType<Fetcher>>): Promise<{ html: string | null; finalUrl: string }> {
  let r = first;
  let current = url;
  for (let hop = 0; hop < 3 && r.status >= 300 && r.status < 400 && r.location; hop++) {
    const next = normalizeUrl(r.location, current);
    if (!next) break;
    current = next;
    r = await fetcher(current);
  }
  return { html: r.status >= 200 && r.status < 300 ? r.body : null, finalUrl: current };
}

/** Prueba del formulario de una página (sin envío) y su guardado. `checkUrl`: la dirección comprobable que se pidió (D1),
 *  base de redirecciones relativas y de la detección; `u.url` (la persistida) no cambia. */
async function checkForm(u: LandingRow, fetcher: Fetcher, first: Awaited<ReturnType<Fetcher>>, now: Date, simulated: boolean, checkUrl: string): Promise<void> {
  const { html, finalUrl } = await pageHtml(fetcher, checkUrl, first);
  const det = detectForms(html, finalUrl);
  const pageHost = (() => {
    try {
      return new URL(finalUrl).host.toLowerCase();
    } catch {
      return '';
    }
  })();
  let endpointOk: boolean | null = null;
  if (det.status === 'con_formulario') {
    const others = det.summary.actionHosts.filter((h) => h !== pageHost);
    endpointOk = true;
    // Solo el nombre (DNS), nunca una petición al destino. Las simuladas no salen a internet.
    if (!simulated) for (const h of others) if (!(await resolvesPublic(`https://${h}/`))) endpointOk = false;
  }
  const failed = det.status === 'sin_formulario' || endpointOk === false;
  const changed = det.fingerprint && u.formFingerprint && det.fingerprint !== u.formFingerprint;
  // Mejora N3: huella de etiquetas (GTM-, AW-, G-) con el mismo HTML; sin HTML que leer, el historial queda como estaba.
  const tags = updateTagHistory(readTagHistory(u.formSummary as Record<string, unknown> | null), extractTagIds(html), now);
  await updateLanding(u.id, {
    formStatus: det.status,
    formFingerprint: det.fingerprint ?? u.formFingerprint,
    // Resumen nuevo: un resultado real limpia el marcador `reason: 'no_aplica_por_tipo'` de una etapa como tienda.
    formSummary: { ...det.summary, endpointOk, finalUrl: finalUrl !== u.url ? finalUrl.slice(0, 500) : null, tags },
    formCheckedAt: now,
    ...(det.status === 'con_formulario' && endpointOk ? { formSeenAt: now } : {}),
    ...(changed ? { formChangedAt: now } : {}),
    formFailures: det.status === 'no_comprobable' ? u.formFailures : failed ? u.formFailures + 1 : 0
  });
}

/** D1 · R9: pasada de una tienda. Mismo GET seguro y mismas redirecciones; solo etiquetas, sin buscar formulario ni DNS.
 *  Conserva huella, formSeenAt, formChangedAt y el resto del resumen anterior; cambia estado, motivo y etiquetas. */
async function checkStorePage(u: LandingRow, fetcher: Fetcher, first: Awaited<ReturnType<Fetcher>>, now: Date, checkUrl: string): Promise<void> {
  const { html } = await pageHtml(fetcher, checkUrl, first);
  const tags = updateTagHistory(readTagHistory(u.formSummary as Record<string, unknown> | null), extractTagIds(html), now);
  await updateLanding(u.id, {
    formStatus: 'no_comprobable',
    formSummary: { ...prevSummary(u), reason: FORM_REASON_NOT_APPLICABLE, tags },
    // Cadencia de las etiquetas (una vez al día); en una tienda no hay fallos actuales de formulario.
    formCheckedAt: now,
    formFailures: 0
  });
}

export async function checkLandings(tenantId: string, accountId: string, opts: { fetcher?: Fetcher; now?: Date; force?: boolean } = {}): Promise<{ checked: number; down: number; forms: number; skipped?: string }> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return { checked: 0, down: 0, forms: 0, skipped: 'esa cuenta ya no existe' };
  const now = opts.now ?? new Date();
  const local = zonedParts(now, acc.timeZone || 'Europe/Madrid');
  if (!opts.force && (local.hour < SERVICE_HOURS.from || local.hour >= SERVICE_HOURS.to)) return { checked: 0, down: 0, forms: 0, skipped: 'fuera del horario de servicio de la cuenta' };
  const fetcher = acc.simulated ? simFetcherAt(false) : (opts.fetcher ?? safeFetcher);
  const isStore = acc.accountType === 'tienda';
  // Tienda: se pasa enseguida a «no aplica» si aún no estaba marcada; luego, cadencia diaria de etiquetas.
  // Contactos/null: como siempre, pero si venía marcada como tienda, la prueba del formulario toca ya (sin esperar un día).
  const pageDue = (u: LandingRow): boolean =>
    isStore
      ? !markedNotApplicable(u) || formCheckDue({ formCheckedAt: u.formCheckedAt, formFailures: 0 }, now)
      : markedNotApplicable(u) || formCheckDue({ formCheckedAt: u.formCheckedAt, formFailures: u.formFailures }, now);
  let checked = 0;
  let down = 0;
  let forms = 0;
  try {
    let rows = await landingToCheck(accountId);
    // Simulado: la primera vez se reproduce el pasado del escenario (formulario visto ayer y ausente hace un rato) para que
    // el modo simulado enseñe el caso «formulario caído» sin esperar dos días. Solo cuentas simuladas.
    if (acc.simulated && rows.length && rows.every((r) => !r.formCheckedAt)) {
      // Mejora N3: también hace 8 días (pasado), para que la etiqueta que desaparece en el escenario lleve 7 días estable.
      for (const [ms, past] of [[8 * 24 * 3_600_000, true], [26 * 3_600_000, true], [2 * FORM_FAIL_GAP_MS, false], [FORM_FAIL_GAP_MS, false]] as const) {
        const at = new Date(now.getTime() - ms);
        const f = simFetcherAt(past);
        for (const u of rows) {
          // D1: misma regla que la comprobación real; la no comprobable se marca en el bucle de abajo.
          const target = checkableLandingUrl(u.url);
          if (!target.ok) continue;
          // D1 · R9: en tiendas tampoco aquí se busca formulario (sí se reproduce el pasado de las etiquetas).
          if (isStore) await checkStorePage(u, f, await f(target.url), at, target.url);
          else await checkForm(u, f, await f(target.url), at, true, target.url);
        }
        rows = await landingToCheck(accountId);
      }
    }
    // Una alarma vieja no se queda colgada: también las caídas con aviso vivo que ya no están entre las de más gasto.
    rows = [...rows, ...(await downLandingsToRecheck(tenantId, accountId, rows.map((r) => r.id)))];
    for (const u of rows) {
      // D1: se pide la dirección comprobable (sin marcas de Google). Si no la hay, no se pide nada (no cuenta como
      // comprobada) y la ausencia antigua de formulario deja de valer como evidencia actual (sin borrar formSeenAt ni huellas).
      const target = checkableLandingUrl(u.url);
      if (!target.ok) {
        await updateLanding(u.id, { lastCheckAt: now, lastCheckStatus: `no comprobable: ${target.reason}`.slice(0, 40), lastCheckOk: null, consecutiveFailures: 0, formStatus: 'no_comprobable' });
        continue;
      }
      const r = await fetcher(target.url);
      const verdict = classifyLanding({ status: r.status, error: r.error ?? null });
      const label = r.status ? String(r.status) : (r.error ?? 'error de red').slice(0, 30);
      checked++;
      if (verdict === 'ok') {
        await updateLanding(u.id, { lastCheckAt: now, lastCheckStatus: label, lastCheckOk: true, consecutiveFailures: 0 });
        if (pageDue(u)) {
          if (isStore) {
            await checkStorePage(u, fetcher, r, now, target.url);
          } else {
            await checkForm(u, fetcher, r, now, acc.simulated, target.url);
            forms++;
          }
        }
      } else if (verdict === 'no_comprobable') {
        await updateLanding(u.id, { lastCheckAt: now, lastCheckStatus: `${label} (no comprobable)`.slice(0, 40), lastCheckOk: null, consecutiveFailures: 0 });
      } else {
        // Dos fallos seguidos con ≥ 10 min entre ellos: un fallo a menos de 10 min del anterior no suma.
        const tooSoon = u.lastCheckOk === false && u.lastCheckAt && now.getTime() - u.lastCheckAt.getTime() < LANDING_MIN_GAP_MS;
        if (tooSoon) continue;
        const failures = u.lastCheckOk === false ? u.consecutiveFailures + 1 : 1;
        await updateLanding(u.id, { lastCheckAt: now, lastCheckStatus: label.slice(0, 40), lastCheckOk: false, consecutiveFailures: failures });
        if (failures >= 2) down++;
      }
    }
    await markSyncOk(tenantId, accountId, 'landing', { lastDataDate: local.date });
  } catch (e) {
    await markSyncFail(tenantId, accountId, 'landing', 'Error interno al comprobar las páginas de destino.');
    throw e;
  }
  return { checked, down, forms };
}
