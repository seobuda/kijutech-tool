import 'server-only';

// Módulo Google Ads · propuestas de pausa de emergencia y de reanudación (30 nov 2026; antes «pausa automática», decisión
// 10a). Enric: «de momento solo humanos modifican». La tarea del planificador «ads pausa de emergencia» YA NO ESCRIBE en
// Google Ads: detecta igual que antes (todas las páginas con gasto caídas y confirmadas, otra petición ahora, sonda como
// navegador, rastreador sano, campaña activa) y crea una PROPUESTA; avisa por Telegram con un ENLACE al panel (nunca un
// botón que ejecute). Allí una persona pulsa «Pausar campaña…», ve el plan y confirma (billete de un solo uso).
// Lo mismo al volver la página: propuesta «¿reanudar?». Las pausas activas que dejó el código anterior se convierten en
// propuestas de reanudar (I4).
// Coste aceptado (por escrito en el diseño): una página caída de madrugada sigue gastando hasta que una persona confirme.
//
// Este archivo NO importa nada que escriba (ni writes.ts, ni runMutate, ni los billetes): barrera en
// tests/arquitectura-guardrails.test.ts. También vigila a posteriori los cambios hechos por la API con el correo conectado
// que no hizo la herramienta (aviso, no alarma: puede ser otra herramienta del propio Enric).
import { fetchPublic } from '@/lib/core/net';
import { safeFetcher, type Fetcher } from '@/lib/core/crawler';
import { telegramOutbound } from '@/lib/core/capabilities';
import { runQuery, type AdsConnection } from '@/lib/ads/client';
import { connectionFor } from '@/lib/ads/settings';
import { sourceHealthFor } from '@/lib/ads/health';
import { classifyLanding } from '@/lib/ads/finding-rules';
import { checkableLandingUrl } from '@/lib/ads/landing-url';
import { addDays, gaqlDateTime, normalizeLandingUrl, zonedParts } from '@/lib/ads/rules';
import { SIM_WRITE_EMAIL } from '@/lib/ads/sim';
import * as store from '@/lib/ads/store';
import * as ws from '@/lib/ads/write-store';
import { WQ, parseAdUrls, parseLiveCampaigns, parseLiveChanges } from '@/lib/ads/write-queries';
import { currentUrlsAllDown, nextOkChecks, otherAuthor, pausePlan, probeVerdict, resumeVerdict, trackerHealthy } from '@/lib/ads/write-rules';
import type { AdsAccount, AdsEmergencyPauseRow, AdsWriteSettingsRow } from '@/lib/db/schema';
import { changeLabel } from '@/lib/ads/glossary';

export type Probe = (url: string) => Promise<{ status: number; body: string | null; headers?: Record<string, string | null>; error?: string | null }>;

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
/** Sonda independiente (E.11 G3): como un navegador, siguiendo redirecciones, solo direcciones públicas. */
export const browserProbe: Probe = async (url) => {
  const r = await fetchPublic(url, { headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'es-ES,es;q=0.9' }, signal: AbortSignal.timeout(20_000) });
  if ('error' in r) return { status: 0, body: null, error: r.error };
  const ct = r.res.headers.get('content-type') ?? '';
  const body = /text|html/i.test(ct) ? (await r.res.text().catch(() => '')).slice(0, 20_000) : null;
  return { status: r.res.status, body, headers: { server: r.res.headers.get('server'), 'cf-ray': r.res.headers.get('cf-ray'), 'cf-mitigated': r.res.headers.get('cf-mitigated') } };
};

/**
 * En simulado nada sale a internet: la página «responde» según lo último que se guardó de ella (caída si la última
 * comprobación falló). Así se puede probar el circuito entero en pantalla.
 */
export async function simPageCheckers(accountId: string): Promise<{ fetcher: Fetcher; probe: Probe }> {
  const landings = await ws.landingsOf(accountId);
  // Se pide la dirección sin marcas de Google: se busca también por ella.
  const clean = (raw: string) => {
    const c = checkableLandingUrl(raw);
    return c.ok ? c.url : null;
  };
  const down = (url: string) => landings.some((l) => (l.url === url || clean(l.url) === url || l.urlNormalized === normalizeLandingUrl(url)) && l.lastCheckOk === false);
  return {
    fetcher: async (url) => (down(url) ? { status: 503, location: null, contentType: 'text/html', xRobots: null, body: 'Service unavailable', bytes: 19, ms: 1 } : { status: 200, location: null, contentType: 'text/html', xRobots: null, body: null, bytes: 0, ms: 1 }),
    probe: async (url) => (down(url) ? { status: 503, body: 'Service unavailable' } : { status: 200, body: null })
  };
}

/** Correo con el que escribe la herramienta (para saber qué cambios del historial son suyos: I2). */
export function writerEmailFor(conn: AdsConnection, settings: AdsWriteSettingsRow | null): string | null {
  if (conn.mode === 'sim') return SIM_WRITE_EMAIL;
  if (conn.mode === 'oauth') return conn.oauth?.email ?? null;
  return settings?.writeCredentialsEmail ?? null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Enlace al panel (el aviso nunca lleva un botón que ejecute). */
export function panelLink(): string {
  const base = String(process.env.BASE_URL || '').replace(/\/$/, '');
  return `${base || ''}/dashboard/ads/ajustes?vista=avanzado#escrituras`;
}
async function notify(tenantId: string, sim: boolean, key: string, html: string): Promise<void> {
  if (sim) return; // las cuentas simuladas nunca avisan
  await telegramOutbound()?.notifyOwner(tenantId, key.slice(0, 200), html).catch(() => undefined);
}
const linkLine = () => `\n<a href="${esc(panelLink())}">Revisar y confirmar en el panel</a> (nada cambia en Google Ads hasta que una persona confirme).`;

export type ProposalRunResult = { proposedPause: number; proposedResume: number; closed: number; expired: number; legacy: number; skipped: string[] };

/**
 * Una vuelta de la tarea del planificador: convierte las pausas antiguas (I4), mira las pausas activas (¿proponer
 * reanudar?), caduca lo que ya no toca y, con escrituras y «pausa de emergencia» encendidas, propone pausar las campañas
 * con todas sus páginas caídas. NUNCA escribe en Google Ads. Las pruebas inyectan `fetcher` y `probe`.
 */
export async function proposeEmergencyPauses(tenantId: string, opts: { now?: Date; fetcher?: Fetcher; probe?: Probe } = {}): Promise<ProposalRunResult> {
  const now = opts.now ?? new Date();
  const out: ProposalRunResult = { proposedPause: 0, proposedResume: 0, closed: 0, expired: 0, legacy: 0, skipped: [] };
  await ws.markStaleInflight(tenantId, now);
  out.expired += await ws.expireOldPlans(tenantId, now);
  const settings = await ws.getWriteSettings(tenantId);
  const { conn } = await connectionFor(tenantId);
  if (!conn) return { ...out, skipped: ['Google Ads no está configurado'] };
  const sim = conn.mode === 'sim';
  const checkers = (accountId: string) => (opts.fetcher && opts.probe ? Promise.resolve({ fetcher: opts.fetcher, probe: opts.probe }) : sim ? simPageCheckers(accountId) : Promise.resolve({ fetcher: opts.fetcher ?? safeFetcher, probe: opts.probe ?? browserProbe }));
  const accounts = new Map((await store.listAccounts(tenantId, { simulated: sim })).map((a) => [a.id, a]));

  // Propuestas de pausar de más de 24 h: caducan (la persona no la vio; si la página sigue caída, se vuelve a proponer).
  for (const p of await ws.openPauseProposals(tenantId, { kind: 'pausar' })) {
    if (now.getTime() - p.createdAt.getTime() > 24 * 3_600_000) {
      await ws.closePauseProposal(tenantId, p.id, { status: 'caducada', closedReason: 'nadie la confirmó en 24 h' }, now);
      out.expired++;
    }
  }

  // Pausas activas: las del código anterior pasan a propuesta de reanudar (I4); las demás, ¿ha vuelto la página?
  for (const p of await ws.pausesOf(tenantId, { status: ['activa'] })) {
    const acc = accounts.get(p.accountId);
    if (!acc) continue;
    try {
      const linked = await ws.proposalsOfPause(tenantId, p.id);
      if (!linked.some((x) => x.kind === 'pausar')) {
        if (!linked.some((x) => x.kind === 'reanudar')) {
          const id = await ws.insertPauseProposal({ tenantId, accountId: p.accountId, kind: 'reanudar', campaignNativeId: p.campaignNativeId, campaignName: p.campaignName, emergencyPauseId: p.id, landingIds: p.landingIds, urls: p.urls, evidence: {}, reason: 'La pausó sola la versión anterior de la herramienta (ya no lo hace). Comprueba que la página funciona y confirma si se reanuda.' });
          if (id) {
            out.legacy++;
            await notify(tenantId, sim, `ads:pausa-antigua:${p.id}`, `<b>Google Ads · campaña que pausó sola la versión anterior</b>\n${esc(acc.name ?? '')}: «${esc(p.campaignName ?? p.campaignNativeId)}» sigue pausada. La herramienta ya no reanuda sola: revisa la página y confirma.${linkLine()}`);
          }
        }
      }
      const r = await checkResume(tenantId, conn, settings, acc, p, now, await checkers(p.accountId));
      if (r === 'propuesta') out.proposedResume++;
      else if (r === 'cerrada') out.closed++;
    } catch (e) {
      out.skipped.push(`reanudar ${p.campaignName ?? p.campaignNativeId}: ${e instanceof Error ? e.message : 'error'}`);
    }
  }

  if (!sim) await watchUnexplainedApiChanges(tenantId, conn, now).catch(() => undefined);
  if (!settings?.writesEnabled || !settings.pauseEnabled) return { ...out, skipped: [...out.skipped, 'escrituras o pausa de emergencia apagadas: no se propone pausar nada'] };

  // ¿Somos nosotros los caídos? (MED-00): muchas páginas fallando a la vez o la URL de control sin responder.
  const tracker = trackerHealthy(await ws.recentLandingChecks(tenantId, new Date(now.getTime() - 2 * 3_600_000)));
  if (!tracker.ok) return { ...out, skipped: [...out.skipped, tracker.reason] };
  const simOk: Fetcher = async () => ({ status: 200, location: null, contentType: 'text/html', xRobots: null, body: null, bytes: 0, ms: 1 });
  const controlFetch = opts.fetcher ?? (sim ? simOk : safeFetcher);
  const control = await controlFetch(settings.controlUrl);
  if (!control.status) return { ...out, skipped: [...out.skipped, `la URL de control no responde (${control.error ?? 'sin respuesta'}): nuestro rastreador no está sano`] };

  const todayMadrid = zonedParts(now, 'Europe/Madrid').date;
  const pausedToday = (await ws.pausesOf(tenantId, { since: new Date(now.getTime() - 26 * 3_600_000) })).filter((x) => zonedParts(x.pausedAt, 'Europe/Madrid').date === todayMadrid && x.pauseWriteId).length;
  const openToday = (await ws.openPauseProposals(tenantId, { kind: 'pausar' })).length;
  let left = settings.maxPausesPerDay - pausedToday - openToday;
  const switches = await ws.writeAccounts(tenantId);
  for (const acc of accounts.values()) {
    if (!acc.tracked || !switches.get(acc.id)?.enabled) continue;
    const health = await sourceHealthFor(tenantId, acc.id, ['landing'], undefined, now);
    if (!health.ok) {
      out.skipped.push(`${acc.name ?? acc.customerId}: comprobación de páginas no sana (${health.reason ?? 'sin datos'})`);
      continue;
    }
    const tz = acc.timeZone || 'Europe/Madrid';
    const today = zonedParts(now, tz).date;
    const landings = await ws.landingsOf(acc.id);
    const lite = landings.map((l) => ({ id: l.id, url: l.url, urlNormalized: l.urlNormalized, campaignNativeIds: l.campaignNativeIds, cost7d: Number(l.cost7d ?? 0), lastCheckAt: l.lastCheckAt, lastCheckOk: l.lastCheckOk, lastCheckStatus: l.lastCheckStatus, consecutiveFailures: l.consecutiveFailures }));
    const recent = await ws.pausesOf(tenantId, { accountId: acc.id, since: new Date(now.getTime() - 7 * 86_400_000) });
    const blocked = new Set(recent.filter((x) => x.status !== 'reanudada' && x.status !== 'caducada').map((x) => x.campaignNativeId));
    const openHere = await ws.openPauseProposals(tenantId, { accountId: acc.id, kind: 'pausar' });
    for (const o of openHere) blocked.add(o.campaignNativeId);
    const picks = pausePlan(lite, await ws.campaignsWithSpend(tenantId, acc.id, addDays(today, -1), today), now, blocked);
    // Propuesta abierta cuyas páginas ya no constan todas como caídas (volvieron o ya no se pueden comprobar): caduca.
    const all = pausePlan(lite, await ws.campaignsWithSpend(tenantId, acc.id, addDays(today, -1), today), now, new Set());
    const stillDown = new Set(all.map((x) => x.campaign.nativeId));
    for (const o of openHere) {
      if (!stillDown.has(o.campaignNativeId)) {
        await ws.closePauseProposal(tenantId, o.id, { status: 'caducada', closedReason: 'ya no consta que todas sus páginas sigan caídas' }, now);
        out.expired++;
      }
    }
    const { fetcher, probe } = await checkers(acc.id);
    for (const pick of picks) {
      if (left <= 0) {
        out.skipped.push(`tope de ${settings.maxPausesPerDay} pausas al día: «${pick.campaign.name ?? pick.campaign.nativeId}» no se propone (sigue el aviso de página caída)`);
        continue;
      }
      try {
        if (await proposeOne(tenantId, conn, acc, pick, lite, { now, fetcher, probe })) {
          out.proposedPause++;
          left--;
        }
      } catch (e) {
        out.skipped.push(`${pick.campaign.name ?? pick.campaign.nativeId}: ${e instanceof Error ? e.message : 'error'}`);
      }
    }
  }
  return out;
}

async function proposeOne(tenantId: string, conn: AdsConnection, acc: AdsAccount, pick: ReturnType<typeof pausePlan>[number], lite: Parameters<typeof pausePlan>[0], o: { now: Date; fetcher: Fetcher; probe: Probe }): Promise<boolean> {
  const run = (q: Parameters<typeof runQuery>[2]) => runQuery(conn, acc.customerId, q, { now: o.now });
  const c = pick.campaign;
  // URL vigentes de la campaña (no las guardadas): todas deben estar caídas y confirmadas (E.11 G2).
  const current = parseAdUrls(await run(WQ.adUrls(c.nativeId))).map((u) => normalizeLandingUrl(u)).filter((u): u is string => Boolean(u));
  const stored = new Map(lite.map((l) => [l.urlNormalized, l]));
  const cur = currentUrlsAllDown(current, stored, o.now);
  if (!cur.ok) return false;
  // Sin marcas de Google. Una dirección no comprobable nunca cuenta como caída: con una sola, no se propone pausar.
  const targets: { stored: (typeof lite)[number]; url: string }[] = [];
  for (const u of current) {
    const s = stored.get(u)!;
    const t = checkableLandingUrl(s.url);
    if (!t.ok) return false;
    targets.push({ stored: s, url: t.url });
  }
  const evidence: { url: string; now: string; probe: string }[] = [];
  for (const { stored: s, url } of targets.slice(0, 5)) {
    const again = await o.fetcher(url);
    if (classifyLanding({ status: again.status, error: again.error ?? null }) !== 'caida') return false;
    const pr = await o.probe(url);
    if (probeVerdict(s, pr) !== 'caida') return false;
    evidence.push({ url, now: again.status ? String(again.status) : (again.error ?? 'error').slice(0, 60), probe: pr.status ? String(pr.status) : (pr.error ?? 'error').slice(0, 60) });
  }
  const live = parseLiveCampaigns(await run(WQ.campaigns([c.nativeId])))[0];
  if (!live || live.status !== 'ENABLED') return false;
  const id = await ws.insertPauseProposal({ tenantId, accountId: acc.id, kind: 'pausar', campaignNativeId: c.nativeId, campaignName: (live.name ?? c.name ?? '').slice(0, 255), landingIds: pick.urls.map((u) => u.id), urls: pick.urls.map((u) => u.url), evidence: { checks: evidence, current: cur.reason, failures: pick.urls.map((u) => ({ url: u.url, status: u.lastCheckStatus, failures: u.consecutiveFailures })) }, reason: 'Todas sus páginas con gasto están caídas (confirmado varias veces y como navegador) y la campaña sigue gastando.' });
  if (!id) return false;
  await notify(
    tenantId,
    conn.mode === 'sim',
    `ads:pausa-propuesta:${id}`,
    `<b>Google Ads · página caída: ¿pausar la campaña?</b>\n${esc(acc.name ?? '')}: «${esc(live.name ?? c.nativeId)}».\n${evidence.map((e) => `• ${esc(e.url.slice(0, 90))}: ${esc(e.now)} (navegador: ${esc(e.probe)})`).join('\n')}\nLa herramienta NO la pausa sola: mientras nadie confirme, la campaña sigue gastando.${linkLine()}`
  );
  return true;
}

/** Una pausa activa: cuenta comprobaciones buenas, lee la campaña y su historial, y propone reanudar o la cierra. */
async function checkResume(tenantId: string, conn: AdsConnection, settings: AdsWriteSettingsRow | null, acc: AdsAccount, p: AdsEmergencyPauseRow, now: Date, o: { fetcher: Fetcher; probe: Probe }): Promise<'esperar' | 'propuesta' | 'cerrada'> {
  const landings = (await ws.landingsOf(p.accountId)).filter((l) => p.landingIds.includes(l.id));
  const okChecks = nextOkChecks(p.okChecks ?? {}, landings);
  await ws.updatePause(tenantId, p.id, { okChecks });
  const run = (q: Parameters<typeof runQuery>[2]) => runQuery(conn, acc.customerId, q, { now });
  const live = parseLiveCampaigns(await run(WQ.campaigns([p.campaignNativeId])))[0];
  const tz = acc.timeZone || 'Europe/Madrid';
  const from = gaqlDateTime(new Date(p.pausedAt.getTime() + 1000), tz);
  const changes = parseLiveChanges(await run(WQ.campaignChanges(acc.customerId, p.campaignNativeId, from, gaqlDateTime(now, tz))));
  const touchedBy = otherAuthor(changes, writerEmailFor(conn, settings));
  let v = resumeVerdict({ pausedAt: p.pausedAt, now, okChecks, urlIds: p.landingIds, liveStatus: live?.status ?? null, touchedBy });
  if (v.action === 'reanudar') {
    for (const l of landings) {
      // Una dirección no comprobable nunca cuenta como recuperada: se espera.
      const t = checkableLandingUrl(l.url);
      if (!t.ok) {
        v = { action: 'esperar', reason: 'la dirección no se puede comprobar' };
        break;
      }
      const again = await o.fetcher(t.url);
      const pr = await o.probe(t.url);
      if (classifyLanding({ status: again.status, error: again.error ?? null }) !== 'ok' || !(pr.status >= 200 && pr.status < 400)) v = { action: 'esperar', reason: 'en el momento la página aún falla' };
    }
  }
  if (v.action === 'esperar') return 'esperar';
  const open = (await ws.proposalsOfPause(tenantId, p.id)).filter((x) => x.kind === 'reanudar' && x.status === 'abierta');
  if (v.action !== 'reanudar') {
    await ws.updatePause(tenantId, p.id, { status: v.action === 'anulada' ? 'anulada' : v.action === 'caducada' ? 'caducada' : 'no_reanudada', closedReason: v.reason.slice(0, 300) });
    for (const x of open) await ws.closePauseProposal(tenantId, x.id, { status: 'caducada', closedReason: v.reason }, now);
    await notify(tenantId, conn.mode === 'sim', `ads:pausa-fin:${p.id}`, `<b>Google Ads · pausa de emergencia cerrada sin reanudar</b>\n${esc(acc.name ?? '')}: «${esc(p.campaignName ?? p.campaignNativeId)}»: ${esc(v.reason)}.`);
    return 'cerrada';
  }
  if (open.length) return 'esperar';
  const id = await ws.insertPauseProposal({ tenantId, accountId: p.accountId, kind: 'reanudar', campaignNativeId: p.campaignNativeId, campaignName: p.campaignName, emergencyPauseId: p.id, landingIds: p.landingIds, urls: p.urls, evidence: { okChecks }, reason: 'La página ha vuelto (dos comprobaciones buenas seguidas y otra en el momento) y nadie más ha tocado la campaña.' });
  if (!id) return 'esperar';
  await notify(tenantId, conn.mode === 'sim', `ads:reanudar-propuesta:${id}`, `<b>Google Ads · la página ha vuelto: ¿reanudar la campaña?</b>\n${esc(acc.name ?? '')}: «${esc(p.campaignName ?? p.campaignNativeId)}». La herramienta NO la reanuda sola.${linkLine()}`);
  return 'propuesta';
}

/**
 * Vigilancia a posteriori (detecta, no previene): un cambio hecho por la API con el correo conectado que la herramienta no
 * tiene en su registro (±30 min). Puede ser otra herramienta del propio Enric: por eso es un aviso, no una alarma.
 */
export async function watchUnexplainedApiChanges(tenantId: string, conn: AdsConnection, now: Date): Promise<number> {
  const email = conn.mode === 'oauth' ? conn.oauth?.email : null;
  if (!email) return 0;
  const since = new Date(now.getTime() - 3 * 86_400_000);
  const changes = await ws.apiChangesByEmail(tenantId, email, since);
  if (!changes.length) return 0;
  const writes = await ws.toolWritesSince(tenantId, since);
  const near = (accountId: string, at: Date) => writes.some((w) => w.accountId === accountId && at.getTime() >= w.at.getTime() - 30 * 60_000 && at.getTime() <= (w.end ?? w.at).getTime() + 30 * 60_000);
  const odd = changes.filter((c) => !near(c.accountId, c.changeAt));
  for (const c of odd.slice(0, 5)) {
    await notify(tenantId, false, `ads:api-ajeno:${c.id}`, `<b>Google Ads · cambio por API con tu correo que no ha hecho la herramienta</b>\n${esc(c.accountName ?? '')}: ${esc(changeLabel(c.resourceType, c.operation))}${c.campaignNativeId ? ` (campaña ${esc(c.campaignNativeId)})` : ''} el ${esc(zonedParts(c.changeAt, 'Europe/Madrid').date)}. Si no lo hiciste tú con otra herramienta, revisa quién usa tu acceso.`);
  }
  return odd.length;
}
