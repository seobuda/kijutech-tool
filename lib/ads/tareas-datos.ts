import 'server-only';
// Google Ads v2 · carga del tablero de tareas y de los contadores del menú (D12). Una sola lectura por petición: la página y
// quien la acompañe comparten la misma. Quien llama ya comprobó el permiso. Sin llamadas a Google.
import { cache } from 'react';
import { hoyScreenData } from '@/lib/ads/views';
import { filterTodayView, myFindingIds } from '@/lib/ads/avisos-views';
import { deCuenta, tablero } from '@/lib/ads/tareas-v2';

export const hoyDatos = cache((tenantId: string) => hoyScreenData(tenantId));

/** Tablero de toda la cartera, o solo lo que le toca a una persona («Solo lo mío»). */
export const cargaTablero = cache(async (tenantId: string, soloDe?: number) => {
  const [datos, mine] = await Promise.all([hoyDatos(tenantId), soloDe === undefined ? null : myFindingIds(tenantId, soloDe)]);
  const view = mine ? filterTodayView(datos.full, mine.ids) : datos.full;
  return { ...datos, view, mine, tablero: tablero(view, datos.full.accounts) };
});

export type Contadores = {
  todayTasks: number; pendingChanges: number; accounts: number; measurementProblem?: boolean; unconfiguredAccounts?: number;
  accountTasks?: number; overdueReview?: boolean; missingGoal?: boolean;
  /** Último día completo descargado (AAAA-MM-DD) y última descarga buena de métricas (ISO), para la cabecera del menú. */
  datos?: { hasta: string | null; /** Cuentas que aún no llegan a ese día. */ atras: number; descarga: string | null };
};

/** Contadores del menú: los mismos arrays que pintan las pantallas, nunca otra consulta con otra definición. */
export async function contadoresMenu(tenantId: string, o: { accountId: string | null; isAdmin: boolean }): Promise<Contadores> {
  const { tablero: t, full, portfolio } = await cargaTablero(tenantId);
  const fila = o.accountId ? portfolio?.rows.find((r) => r.accountId === o.accountId) : undefined;
  return {
    todayTasks: t.hacer.length,
    pendingChanges: t.cambios.length,
    accounts: full.accounts.length,
    datos: { hasta: full.freshness.completeUntil, atras: full.freshness.behind, descarga: full.freshness.lastDownload },
    ...(portfolio ? { measurementProblem: portfolio.rows.some((r) => r.measurement === 'rota') } : {}),
    ...(o.isAdmin ? { unconfiguredAccounts: full.accounts.filter((a) => !a.clientId || !a.accountType).length } : {}),
    ...(o.accountId ? { accountTasks: deCuenta(t.hacer, o.accountId).length } : {}),
    ...(fila ? { overdueReview: fila.reviewOverdue, missingGoal: fila.goalKind !== 'acordado' } : {})
  };
}
