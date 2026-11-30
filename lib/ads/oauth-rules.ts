// Módulo Google Ads · descubrimiento con «Conectar con Google» (30 nov 2026; I6 de la auditoría). Reglas PURAS, con
// pruebas: a partir de las cuentas con acceso directo del correo y del árbol de cada gestora, qué cuentas se ofrecen y por
// qué MCC se entra a cada una (login-customer-id), con las rutas alternativas por orden.
//
// Orden de las rutas (determinista):
//  1. Gestoras «de arriba» (las que el correo ve directamente y que no cuelgan de otra gestora que también ve), por id.
//  2. Las demás gestoras con acceso directo, por id.
//  3. La propia cuenta, si el correo tiene acceso directo a ella.
// Se ofrecen solo cuentas finales (no gestoras), no de prueba y no canceladas ni cerradas.
import type { ClientAccount } from '@/lib/ads/queries';

export type DiscoveredAccount = {
  customerId: string;
  name: string | null;
  currency: string | null;
  timeZone: string | null;
  status: string | null;
  test: boolean;
  direct: boolean;
  /** Nombres de las gestoras por las que se ve (para la pantalla). */
  parents: string[];
  routes: string[];
};

export type DiscoveryResult = { accounts: DiscoveredAccount[]; managers: { customerId: string; name: string | null; top: boolean; accounts: number }[]; hidden: { customerId: string; name: string | null; why: string }[] };

const CLOSED = new Set(['CANCELED', 'CANCELLED', 'CLOSED', 'SUSPENDED']);

/**
 * `trees`: para cada cuenta con acceso directo, las filas de `customer_client` pedidas entrando por ella (nivel 0 = ella
 * misma). Una cuenta con acceso directo cuyo árbol falló llega con la lista vacía (se ofrece como directa si no es gestora).
 */
export function planDiscovery(accessible: string[], trees: Map<string, ClientAccount[]>): DiscoveryResult {
  const self = new Map<string, ClientAccount>();
  for (const id of accessible) {
    const own = (trees.get(id) ?? []).find((r) => r.customerId === id && r.level === 0);
    if (own) self.set(id, own);
  }
  const managers = accessible.filter((id) => self.get(id)?.manager);
  // Una gestora es «de arriba» si no aparece por debajo de otra gestora que el correo ve.
  const below = new Set<string>();
  for (const m of managers) for (const r of trees.get(m) ?? []) if (r.level > 0) below.add(r.customerId);
  const top = new Set(managers.filter((m) => !below.has(m)));
  const order = [...managers].sort((a, b) => Number(top.has(b)) - Number(top.has(a)) || a.localeCompare(b));
  const names = new Map(managers.map((m) => [m, self.get(m)?.name ?? null]));

  const acc = new Map<string, DiscoveredAccount>();
  const hidden = new Map<string, { customerId: string; name: string | null; why: string }>();
  const consider = (r: ClientAccount, via: string | null) => {
    if (r.manager) return;
    if (r.test) {
      hidden.set(r.customerId, { customerId: r.customerId, name: r.name, why: 'cuenta de prueba' });
      return;
    }
    if (CLOSED.has(String(r.status ?? '').toUpperCase())) {
      hidden.set(r.customerId, { customerId: r.customerId, name: r.name, why: `cuenta ${String(r.status).toLowerCase()}` });
      return;
    }
    const cur = acc.get(r.customerId) ?? { customerId: r.customerId, name: r.name, currency: r.currency, timeZone: r.timeZone, status: r.status, test: r.test, direct: false, parents: [], routes: [] };
    if (via === null) cur.direct = true;
    else if (!cur.routes.includes(via)) cur.routes.push(via);
    cur.name ??= r.name;
    cur.currency ??= r.currency;
    cur.timeZone ??= r.timeZone;
    acc.set(r.customerId, cur);
  };
  for (const m of order) for (const r of trees.get(m) ?? []) if (r.level > 0) consider(r, m);
  for (const id of accessible) {
    if (managers.includes(id)) continue;
    const own = self.get(id) ?? { customerId: id, name: null, currency: null, timeZone: null, status: null, manager: false, test: false, level: 0 };
    consider(own, null);
  }
  const rank = new Map(order.map((m, i) => [m, i]));
  const accounts = [...acc.values()]
    .map((a) => {
      const routes = [...a.routes].sort((x, y) => (rank.get(x) ?? 99) - (rank.get(y) ?? 99) || x.localeCompare(y));
      if (a.direct) routes.push(a.customerId);
      return { ...a, routes, parents: routes.filter((r) => r !== a.customerId).map((r) => names.get(r) ?? r) };
    })
    .sort((a, b) => (a.name ?? a.customerId).localeCompare(b.name ?? b.customerId, 'es'));
  const counts = new Map<string, number>();
  for (const a of accounts) for (const r of a.routes) counts.set(r, (counts.get(r) ?? 0) + 1);
  for (const id of acc.keys()) hidden.delete(id);
  return {
    accounts,
    managers: order.map((m) => ({ customerId: m, name: names.get(m) ?? null, top: top.has(m), accounts: counts.get(m) ?? 0 })),
    hidden: [...hidden.values()]
  };
}

/** La MCC «principal» (para la sonda y Salud): la gestora de arriba con más cuentas; empate, la de id menor. */
export function mainManager(r: DiscoveryResult): string | null {
  const tops = r.managers.filter((m) => m.top).sort((a, b) => b.accounts - a.accounts || a.customerId.localeCompare(b.customerId));
  return tops[0]?.customerId ?? null;
}

/** Texto de la ruta para la pantalla: «por la MCC X» o «acceso directo». */
export function routeLabel(route: string | null | undefined, customerId: string, names: Map<string, string | null>): string {
  if (!route) return 'sin ruta';
  if (route === customerId) return 'acceso directo';
  return `por ${names.get(route) ?? 'la MCC'} (${route.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3')})`;
}
