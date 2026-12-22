import 'server-only';
// Google Ads v2 · carga de Añadir una cuenta. Todo sale de lo ya guardado. Quien llama ya comprobó que es administración.
import { altaView, type AltaRow, type AltaView } from '@/lib/ads/alta';
import { esperandoAlta, type EstadoAlta } from '@/lib/ads/alta-v2';
import { latestGoal } from '@/lib/ads/findings-store';
import type { TipoCuenta } from '@/lib/ads/palabras-tipo';
import { getAccount } from '@/lib/ads/store';
import { cargaTablero } from '@/lib/ads/tareas-datos';

export type AltaDatos = {
  vista: AltaView;
  /** Cuentas sin cliente o sin tipo, con la misma cuenta que el menú. */
  esperando: { id: string; nombre: string; empezada: boolean }[];
  elegida: { fila: AltaRow; cliente: string | null; estado: EstadoAlta; reglas: string[]; medicion: string | null } | null;
};

export async function altaDatos(tenantId: string, pedida: string | null): Promise<AltaDatos> {
  const [vista, t] = await Promise.all([altaView(tenantId), cargaTablero(tenantId)]);
  const pendientes = esperandoAlta(t.full.accounts);
  const fila = vista.rows.find((r) => r.accountId === pedida) ?? vista.rows.find((r) => r.accountId === pendientes[0]?.id) ?? null;
  const esperando = pendientes.map((a) => ({ id: a.id, nombre: a.name ?? a.customerId, empezada: Boolean(a.clientId || a.accountType) }));
  if (!fila) return { vista, esperando, elegida: null };
  const [acc, objetivo] = await Promise.all([getAccount(tenantId, fila.accountId), fila.clientId ? latestGoal(tenantId, fila.clientId) : null]);
  const cartera = t.portfolio?.rows.find((r) => r.accountId === fila.accountId);
  const r = (objetivo?.rules ?? {}) as Record<string, unknown>;
  const reglas = [r.noHace, r.noTocar, r.separaciones].filter((x): x is string => typeof x === 'string' && x.trim() !== '');
  return {
    vista, esperando,
    elegida: {
      fila, reglas,
      cliente: vista.clients.find((c) => c.id === fila.clientId)?.name ?? null,
      medicion: cartera?.measurementNote ?? null,
      estado: {
        clientId: fila.clientId, tipo: (acc?.accountType ?? null) as TipoCuenta,
        mideBien: cartera?.measurement === 'sana' ? true : cartera?.measurement === 'rota' ? false : null,
        objetivo: objetivo?.kind ?? null, reglas: reglas.length > 0, revisada: Boolean(cartera && cartera.audit.state !== 'sin_auditar')
      }
    }
  };
}
