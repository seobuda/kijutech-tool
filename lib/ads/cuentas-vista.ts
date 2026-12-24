// Google Ads v2 · Todas las cuentas (ESPECIFICACION 5.4): estado por tareas, filtros y grupos por cliente. Puro.
import type { AccountType } from '@/lib/ads/account-setup';
import { normalizeSearch } from '@/lib/ads/hoy-cartera';
import { estadoCuenta, type Tablero, type Tarea } from '@/lib/ads/tareas-v2';

export type EstadoFila = 'con_tarea' | 'por_comprobar' | 'descargando' | 'sin_datos' | 'sin_novedad';
export const ESTADO_ORDEN: Record<EstadoFila, number> = { con_tarea: 0, por_comprobar: 1, descargando: 2, sin_datos: 3, sin_novedad: 4 };
export type VerCuentas = 'cliente' | 'tarea' | 'comprobar' | 'novedad' | 'todas';
export const VER: readonly [VerCuentas, string][] = [['cliente', 'Por cliente'], ['tarea', 'Con tarea'], ['comprobar', 'Por comprobar'], ['novedad', 'Sin novedad'], ['todas', 'Todas']];
export const verDe = (v: string | undefined): VerCuentas => VER.find(([k]) => k === v)?.[0] ?? 'cliente';

type Fuente = { accountId: string; name: string; customerIdLabel: string; clientId: string | null; clientName: string | null; checked: boolean };
export type FilaCuenta<R extends Fuente> = { r: R; tipo: AccountType | null; estado: EstadoFila; tareas: number; principal: Tarea | null; /** Puesto en Mi día (1, 2…) de la tarea principal; null si está en duda. */ puesto: number | null };

/**
 * Una cuenta sin comprobar hoy y sin tareas no está «sin novedad»: no se sabe (R1). `descargando`: recién añadidas, sin las
 * campañas del periodo todavía.
 */
export function filasCuentas<R extends Fuente>(rows: readonly R[], t: Pick<Tablero, 'hacer' | 'duda'>, tipoDe: ReadonlyMap<string, AccountType | null>, descargando: ReadonlySet<string> = new Set()): FilaCuenta<R>[] {
  return rows
    .map((r) => {
      const e = estadoCuenta(t, r.accountId);
      const i = e.principal ? t.hacer.indexOf(e.principal) : -1;
      return { r, tipo: tipoDe.get(r.accountId) ?? null, estado: e.estado !== 'sin_novedad' ? e.estado : descargando.has(r.accountId) ? ('descargando' as const) : !r.checked ? ('sin_datos' as const) : e.estado, tareas: e.tareas, principal: e.principal, puesto: i >= 0 ? i + 1 : null };
    })
    .sort((a, b) => ESTADO_ORDEN[a.estado] - ESTADO_ORDEN[b.estado] || (a.puesto ?? 999) - (b.puesto ?? 999) || a.r.name.localeCompare(b.r.name, 'es'));
}

export function filtraCuentas<R extends Fuente>(filas: readonly FilaCuenta<R>[], ver: VerCuentas, buscar: string): FilaCuenta<R>[] {
  const q = normalizeSearch(buscar);
  const junto = q.replace(/ /g, '');
  return filas.filter((f) => {
    if (ver === 'tarea' && f.estado !== 'con_tarea') return false;
    // «Descargando» y «Sin datos hoy» también están por comprobar: nadie sabe cómo van.
    if (ver === 'comprobar' && !['por_comprobar', 'descargando', 'sin_datos'].includes(f.estado)) return false;
    if (ver === 'novedad' && f.estado !== 'sin_novedad') return false;
    if (!q) return true;
    return [f.r.name, f.r.clientName ?? ''].some((x) => normalizeSearch(x).includes(q)) || (junto.length >= 3 && normalizeSearch(f.r.customerIdLabel).replace(/ /g, '').includes(junto));
  });
}

export type GrupoCuentas<R extends Fuente> = { clientId: string; nombre: string; filas: FilaCuenta<R>[] };
/** Clientes con dos cuentas o más, cada uno en su bloque; las demás, juntas al final. */
export function agrupaCuentas<R extends Fuente>(filas: readonly FilaCuenta<R>[]): { grupos: GrupoCuentas<R>[]; otras: FilaCuenta<R>[] } {
  const m = new Map<string, GrupoCuentas<R>>();
  for (const f of filas) {
    if (!f.r.clientId) continue;
    const g = m.get(f.r.clientId) ?? { clientId: f.r.clientId, nombre: f.r.clientName ?? 'Cliente sin nombre', filas: [] };
    g.filas.push(f);
    m.set(f.r.clientId, g);
  }
  const grupos = [...m.values()].filter((g) => g.filas.length > 1).sort((a, b) => b.filas.length - a.filas.length || a.nombre.localeCompare(b.nombre, 'es'));
  const dentro = new Set(grupos.map((g) => g.clientId));
  return { grupos, otras: filas.filter((f) => !f.r.clientId || !dentro.has(f.r.clientId)) };
}
