import 'server-only';
// Google Ads v2 · carga de Mes y presupuesto y de Informe. Sin `mes` se mira el mes en curso y se ofrece cerrar el anterior.
// Quien llama ya comprobó el permiso. Sin llamadas a Google.
import { getAccount } from '@/lib/ads/store';
import { loadAccountData } from '@/lib/ads/revision';
import { monthStart, nextMonth, prevMonth } from '@/lib/ads/revision-rules';
import { monthView, type MonthView } from '@/lib/ads/revision-views';
import { previsionDelMes } from '@/lib/ads/prevision-mes';
import { cargaTablero } from '@/lib/ads/tareas-datos';
import { cierreFijado, type Margen, type Prevision } from '@/lib/ads/mes-v2';
import type { TipoCuenta } from '@/lib/ads/palabras-tipo';

export type MesDatos = {
  cuenta: { id: string; nombre: string; cliente: string | null; tipo: TipoCuenta; moneda: string | null };
  /** Mes que se mira. Si está cerrado, con las cifras que se fijaron al cerrarlo. */
  mes: MonthView;
  prevision: Prevision;
  /** Mes que toca cerrar: el elegido si ya acabó; si no, el anterior. */
  cierre: MonthView;
  previsionCierre: Prevision;
  /** La del mes que sigue al que se cierra: «Qué esperamos» del informe. */
  previsionSiguiente: Prevision;
  margen: Margen;
};

const esMes = (m: string | null): m is string => m !== null && /^\d{4}-(0[1-9]|1[0-2])-01$/.test(m);

export async function mesDatos(tenantId: string, accountId: string, pedido: string | null, now = new Date()): Promise<MesDatos | null> {
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) return null;
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const d = await loadAccountData(tenantId, acc, now);
  const actual = monthStart(d.today);
  const mes = esMes(pedido) && pedido <= actual ? pedido : actual;
  const mesCierre = mes === actual ? prevMonth(actual) : mes;
  const [vista, cierre, t] = await Promise.all([
    monthView(tenantId, accountId, mes, now),
    mesCierre === mes ? null : monthView(tenantId, accountId, mesCierre, now),
    cargaTablero(tenantId)
  ]);
  if (!vista) return null;
  const fila = t.portfolio?.rows.find((r) => r.accountId === accountId);
  return {
    cuenta: { id: acc.id, nombre: acc.name ?? acc.customerId, cliente: t.full.accounts.find((a) => a.id === accountId)?.clientName ?? null, tipo: acc.accountType ?? null, moneda: acc.currency },
    mes: cierreFijado(vista),
    prevision: previsionDelMes(d, mes),
    cierre: cierreFijado(cierre ?? vista),
    previsionCierre: previsionDelMes(d, mesCierre),
    previsionSiguiente: previsionDelMes(d, nextMonth(mesCierre)),
    margen: {
      medicion: fila?.measurement === 'sana' ? true : fila?.measurement === 'rota' ? false : null,
      coste: d.goal.kind === 'acordado' && d.goal.cplMax !== null,
      capacidad: d.goal.capacityPerWeek !== null
    }
  };
}
