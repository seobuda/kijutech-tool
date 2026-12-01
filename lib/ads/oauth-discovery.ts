import 'server-only';

// Módulo Google Ads · descubrimiento con «Conectar con Google» y elección de cuentas (30 nov 2026; I6 de la auditoría).
//  1. `customers:listAccessibleCustomers`: las cuentas a las que el correo conectado tiene acceso directo (MCC y sueltas).
//  2. Para cada una, la jerarquía ENTERA (`customer_client` sin tope de nivel) entrando por ella misma.
//  3. Reglas puras (oauth-rules.ts): qué cuentas se ofrecen (finales, no de prueba, no canceladas) y por qué MCC se entra a
//     cada una, con rutas alternativas. Se guarda en ads_oauth_discovery (la pantalla «Elegir cuentas» sale de ahí).
//  4. «Guardar conexión»: las elegidas pasan a ads_accounts SEGUIDAS, con su ruta; las que se desmarcan dejan de seguirse
//     (nada se borra). Una cuenta seguida que el correo ya no ve se dice (no se borra).
// Todo es lectura de Google Ads. Cada consulta cuenta en el cupo como «descubrir».
import { and, eq, inArray, notInArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsOauthDiscovery } from '@/lib/db/schema';
import { AdsApiError, listAccessibleCustomers, runQuery, type AdsConnection } from '@/lib/ads/client';
import { connectionFor } from '@/lib/ads/settings';
import { parseCustomerClients, Q, type ClientAccount } from '@/lib/ads/queries';
import { mainManager, planDiscovery, routeLabel } from '@/lib/ads/oauth-rules';
import { formatCustomerId } from '@/lib/ads/rules';
import * as store from '@/lib/ads/store';

/** Como mucho tantas cuentas con acceso directo (cada una es una consulta): el resto se dice en pantalla. */
export const MAX_ACCESSIBLE = 60;

export type OAuthDiscoverySummary = { visible: number; managers: number; hidden: number; lostTracked: string[]; failed: string[]; failedReason: string | null; truncated: number };

/** ¿Esta conexión va con «Conectar con Google»? (real o simulada). */
export function isOAuthConn(conn: AdsConnection | null): boolean {
  return Boolean(conn && (conn.mode === 'oauth' || (conn.mode === 'sim' && conn.oauth)));
}

/** Pasos 1-3: pide a Google lo que ve el correo y lo guarda para «Elegir cuentas». Actualiza la ruta de las ya guardadas. */
export async function discoverOAuthAccounts(tenantId: string, opts: { signal?: AbortSignal; conn?: AdsConnection } = {}): Promise<OAuthDiscoverySummary> {
  const conn = opts.conn ?? (await connectionFor(tenantId)).conn;
  if (!conn || !isOAuthConn(conn)) throw new AdsApiError('auth', 'Primero conecta con Google (Ajustes de Google Ads → Conexión).');
  const sim = conn.mode === 'sim';
  const all = await listAccessibleCustomers(conn, { signal: opts.signal });
  const accessible = all.slice(0, MAX_ACCESSIBLE);
  const trees = new Map<string, ClientAccount[]>();
  const failed: string[] = [];
  let firstError: AdsApiError | null = null;
  for (const id of accessible) {
    try {
      trees.set(id, parseCustomerClients(await runQuery(conn, id, Q.customerClientTree(), { signal: opts.signal, loginCustomerId: id, kind: 'descubrir' })));
    } catch (e) {
      // El cupo se respeta (para todo); una cuenta suelta que falla (cancelada, sin permiso) no tumba el resto.
      if (e instanceof AdsApiError && (e.code === 'cupo_propio' || e.code === 'cupo_dia' || e.code === 'auth' || e.code === 'auth_revocada')) throw e;
      firstError ??= e instanceof AdsApiError ? e : new AdsApiError('desconocido', 'Google Ads devolvió un error.');
      failed.push(formatCustomerId(id));
      trees.set(id, []);
    }
  }
  // 1 dic 2026 (primera conexión real): si no se puede leer NINGUNA cuenta (p. ej. el proyecto de Google Cloud sigue en el
  // nivel de prueba, que solo deja leer cuentas de prueba), no se guarda una lista de números sin nombre ni MCC: se para y
  // se dice por qué, con el mensaje literal de Google. Lo ya descubierto antes se queda como estaba.
  if (accessible.length && failed.length === accessible.length && firstError) {
    throw new AdsApiError(firstError.code, `Google deja ver qué cuentas tiene el correo (${accessible.length}), pero no leer ninguna, así que no se sabe su nombre ni qué cuentas cuelgan de cada MCC. ${firstError.userMessage}`, firstError.googleCode);
  }
  const failedReason = firstError?.userMessage ?? null;
  const plan = planDiscovery(accessible, trees);
  const now = new Date();
  await db.transaction(async (tx) => {
    const ids = plan.accounts.map((a) => a.customerId);
    if (ids.length) await tx.delete(adsOauthDiscovery).where(and(eq(adsOauthDiscovery.tenantId, tenantId), notInArray(adsOauthDiscovery.customerId, ids)));
    else await tx.delete(adsOauthDiscovery).where(eq(adsOauthDiscovery.tenantId, tenantId));
    for (const a of plan.accounts) {
      const values = { tenantId, customerId: a.customerId, name: a.name, currency: a.currency, timeZone: a.timeZone, status: a.status, manager: false, isTest: a.test, direct: a.direct, parentNames: a.parents.map((p) => String(p ?? '').slice(0, 255)),loginCustomerId: a.routes[0] ?? null, loginRoutes: a.routes, simulated: sim, seenAt: now };
      await tx.insert(adsOauthDiscovery).values(values).onConflictDoUpdate({ target: [adsOauthDiscovery.tenantId, adsOauthDiscovery.customerId], set: values });
    }
  });
  // Las cuentas ya guardadas (seguidas o no) que se ven: ruta, nombre y estado al día.
  const byId = new Map(plan.accounts.map((a) => [a.customerId, a]));
  const saved = await store.listAccounts(tenantId, { simulated: sim });
  const lostTracked: string[] = [];
  for (const acc of saved) {
    const d = byId.get(acc.customerId);
    if (d) await db.update(adsAccounts).set({ loginCustomerId: d.routes[0] ?? null, loginRoutes: d.routes, name: d.name ?? acc.name, status: d.status ?? acc.status, lastSeenAt: now, updatedAt: now }).where(eq(adsAccounts.id, acc.id));
    else if (acc.tracked) lostTracked.push(`${acc.name ?? formatCustomerId(acc.customerId)} (${formatCustomerId(acc.customerId)})`);
  }
  // La MCC principal (sonda de compatibilidad y Salud): si no hay ninguna puesta, la de arriba con más cuentas.
  const row = await store.getSettingsRow(tenantId);
  const main = mainManager(plan);
  if (main && !row?.mccCustomerId) await store.upsertSettings(tenantId, { mccCustomerId: main });
  await store.markSyncOk(tenantId, null, 'descubrir').catch(() => undefined);
  return { visible: plan.accounts.length, managers: plan.managers.length, hidden: plan.hidden.length, lostTracked, failed, failedReason, truncated: Math.max(0, all.length - accessible.length) };
}

export type OAuthPickerRow = { customerId: string; label: string; name: string; status: string | null; via: string; alternatives: number; tracked: boolean; saved: boolean };
export type OAuthPickerView = { email: string | null; seenAt: string | null; rows: OAuthPickerRow[]; lostTracked: { name: string; label: string }[]; simulated: boolean };

/** Lo que enseña «Elegir cuentas»: lo descubierto, marcando las que ya se siguen, y las seguidas que el correo no ve. */
export async function oauthPickerView(tenantId: string): Promise<OAuthPickerView> {
  const row = await store.getSettingsRow(tenantId);
  const sim = row?.authMode === 'sim';
  const found = await db.select().from(adsOauthDiscovery).where(and(eq(adsOauthDiscovery.tenantId, tenantId), eq(adsOauthDiscovery.simulated, sim)));
  const saved = await store.listAccounts(tenantId, { simulated: sim });
  const savedBy = new Map(saved.map((a) => [a.customerId, a]));
  const names = new Map<string, string | null>();
  for (const f of found) f.loginRoutes.forEach((r, i) => names.set(r, r === f.customerId ? null : (f.parentNames[i] ?? null)));
  const seen = new Set(found.map((f) => f.customerId));
  return {
    email: row?.connectionKind === 'oauth' ? (row.oauthEmail ?? null) : null,
    seenAt: found.length ? new Date(Math.max(...found.map((f) => f.seenAt.getTime()))).toISOString() : null,
    simulated: sim,
    rows: found
      .map((f) => ({
        customerId: f.customerId,
        label: formatCustomerId(f.customerId),
        name: f.name ?? formatCustomerId(f.customerId),
        status: f.status,
        via: routeLabel(f.loginCustomerId, f.customerId, names),
        alternatives: Math.max(0, f.loginRoutes.length - 1),
        tracked: Boolean(savedBy.get(f.customerId)?.tracked),
        saved: savedBy.has(f.customerId)
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    lostTracked: saved.filter((a) => a.tracked && !seen.has(a.customerId) && found.length > 0).map((a) => ({ name: a.name ?? formatCustomerId(a.customerId), label: formatCustomerId(a.customerId) }))
  };
}

/**
 * «Guardar conexión»: las elegidas se guardan y se siguen (con su ruta); las que estaban seguidas y se desmarcan dejan de
 * seguirse. Solo se pueden elegir cuentas que el correo ve ahora. Nada se borra.
 */
export async function saveAccountChoice(tenantId: string, customerIds: string[]): Promise<{ followed: number; added: number; unfollowed: number }> {
  const row = await store.getSettingsRow(tenantId);
  const sim = row?.authMode === 'sim';
  const wanted = [...new Set(customerIds.map((x) => String(x).replace(/\D/g, '')).filter((x) => /^\d{10}$/.test(x)))].slice(0, 200);
  // Guardar sin ninguna marcada dejaría de seguir todas: se pide al menos una (para dejar de seguir todo, Desconectar).
  if (!wanted.length) throw new AdsApiError('consulta', 'Marca al menos una cuenta (para dejar de seguir todas, usa «Desconectar»).');
  const found = wanted.length ? await db.select().from(adsOauthDiscovery).where(and(eq(adsOauthDiscovery.tenantId, tenantId), eq(adsOauthDiscovery.simulated, sim), inArray(adsOauthDiscovery.customerId, wanted))) : [];
  let added = 0;
  for (const f of found) {
    const r = await store.upsertAccount(tenantId, { customerId: f.customerId, name: f.name, currency: f.currency, timeZone: f.timeZone, status: f.status, isTest: f.isTest, simulated: sim });
    if (r.created) added++;
    await db
      .update(adsAccounts)
      .set({ tracked: f.status === 'ENABLED' || f.status === null, loginCustomerId: f.loginCustomerId, loginRoutes: f.loginRoutes, updatedAt: new Date() })
      .where(eq(adsAccounts.id, r.account.id));
  }
  const chosen = new Set(found.map((f) => f.customerId));
  let unfollowed = 0;
  for (const acc of await store.listAccounts(tenantId, { simulated: sim, trackedOnly: true })) {
    if (chosen.has(acc.customerId)) continue;
    await store.updateAccount(tenantId, acc.id, { tracked: false });
    unfollowed++;
  }
  return { followed: chosen.size, added, unfollowed };
}
