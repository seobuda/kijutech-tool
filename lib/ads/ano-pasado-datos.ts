import 'server-only';
// Google Ads · lo que pasó hace un año en las cuentas pedidas: dos consultas agrupadas para todas, nunca una por cuenta. Quien
// llama ya comprobó el permiso. Sin llamadas a Google.
import { haceUnAnoDe, sumaComparada, type ComparadoAno, type RangoComparado } from '@/lib/ads/ano-pasado';
import { coveredDaysByAccount, dailyTotalsByAccount } from '@/lib/ads/findings-store';

/** `rangos`: lo que se compara ahora en cada cuenta; aquí se desplaza un año. */
export async function haceUnAno(tenantId: string, rangos: ReadonlyMap<string, RangoComparado>): Promise<Map<string, ComparadoAno>> {
  const antes = new Map([...rangos].map(([id, r]) => [id, haceUnAnoDe(r)]));
  if (!antes.size) return new Map();
  const ids = [...antes.keys()];
  const desde = [...antes.values()].map((r) => r.prevFrom).sort()[0];
  const hasta = [...antes.values()].map((r) => r.to).sort().at(-1)!;
  const [dias, cubiertos] = await Promise.all([dailyTotalsByAccount(ids, desde, hasta, tenantId), coveredDaysByAccount(ids, desde, hasta, tenantId)]);
  const de = new Map<string, typeof dias>();
  for (const d of dias) (de.get(d.accountId) ?? de.set(d.accountId, []).get(d.accountId)!).push(d);
  return new Map([...antes].map(([id, r]) => [id, sumaComparada(r, de.get(id) ?? [], cubiertos.get(id) ?? new Set())]));
}
