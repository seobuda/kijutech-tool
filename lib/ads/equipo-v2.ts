// Google Ads v2 · Equipo y avisos (solo responsable). Puro: cifras de la cartera, qué pasa por el responsable, calidad de los
// avisos y por dónde empezar con los objetivos. Lo que se dice de cada aviso sale de dónde lo manda `bandejaDe`.
import type { FindingKind } from '@/lib/ads/finding-rules';
import { PERFIL, type Tarea } from '@/lib/ads/tareas-v2';

type Fila = { accountId: string; name: string; clientId: string | null; clientName: string | null; currency: string | null; cost30: number; goalKind: string | null; lastReview: unknown; reviewOverdue: boolean; lastComplete: string | null; simulated: boolean };

export type CifrasEquipo = { total: number; objetivos: number; revisiones: number; sinDatos: number };
/** «Sin datos»: a la cuenta le falta el día de ayer completo. Sin revisión nunca hecha no cuenta como «al día». */
export function cifrasEquipo(filas: readonly Fila[], ayer: string): CifrasEquipo {
  return {
    total: filas.length,
    objetivos: filas.filter((f) => f.goalKind === 'acordado').length,
    revisiones: filas.filter((f) => f.lastReview && !f.reviewOverdue).length,
    sinDatos: filas.filter((f) => f.lastComplete === null || f.lastComplete < ayer).length
  };
}

export const pasanPorTi = (hacer: readonly Tarea[]): Tarea[] => hacer.filter((t) => t.nivel !== 'tu').sort((a, b) => Number(b.nivel === 'responsable') - Number(a.nivel === 'responsable'));

/** Dónde acaba cada aviso en la v2. Los que no salen aquí siguen en Mi día. */
const DESTINO: Partial<Record<FindingKind, string>> = {
  fuente_sin_datos: 'Sale de la vista del junior. Es un fallo de Brain, no de la cuenta.',
  cambio_ajeno: 'Sale de Mi día: va a «Cambios por revisar».',
  lote_terminos: 'Sale de Mi día: va a «Búsquedas».',
  landing_caida: 'Va a «En duda» hasta que alguien lo comprueba.'
};
type Aviso = { kind: string; label: string; sinRespuesta: number; decided: number; criterio: number; aplazado: number; ruido: number; proposal: unknown };
export type FilaCalidad = { kind: string; aviso: string; sinRespuesta: number; total: number; destino: string; aplicado: boolean; propuesta: boolean };
/** Primero los que casi nadie contesta. Un aviso sin ninguno en 90 días no sale. */
export function calidad(kinds: readonly Aviso[]): FilaCalidad[] {
  return kinds
    .map((k) => ({
      kind: k.kind, aviso: k.label, sinRespuesta: k.sinRespuesta, total: k.sinRespuesta + k.decided + k.criterio + k.aplazado,
      destino: DESTINO[k.kind as FindingKind] ?? (PERFIL[k.kind as FindingKind]?.nivel === 'responsable' ? 'Sigue en Mi día, marcado «Solo responsable».' : 'Sigue en Mi día.'),
      aplicado: k.kind in DESTINO, propuesta: Boolean(k.proposal)
    }))
    .filter((f) => f.total > 0)
    .sort((a, b) => b.sinRespuesta / b.total - a.sinRespuesta / a.total || b.total - a.total);
}
export const falsasAlarmas = (kinds: readonly Aviso[]): { aviso: string; ruido: number; de: number }[] =>
  kinds.filter((k) => k.decided > 0).map((k) => ({ aviso: k.label, ruido: k.ruido, de: k.decided })).sort((a, b) => b.ruido / b.de - a.ruido / a.de);

export type PorCliente = { clave: string; nombre: string; cuentas: number; gasto: number; accountId: string };
/** Clientes sin objetivo pactado, por gasto de 30 días. Solo la moneda en la que más se gasta: no se suman monedas distintas. */
export function porDondeEmpezar(filas: readonly Fila[]): { clientes: PorCliente[]; moneda: string | null; cubren: number | null; otraMoneda: number } {
  const gastoPorMoneda = new Map<string | null, number>();
  for (const f of filas) gastoPorMoneda.set(f.currency, (gastoPorMoneda.get(f.currency) ?? 0) + f.cost30);
  const moneda = [...gastoPorMoneda].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const mias = filas.filter((f) => f.currency === moneda);
  const m = new Map<string, PorCliente>();
  for (const f of mias) {
    if (f.goalKind === 'acordado' || f.cost30 <= 0) continue;
    const clave = f.clientId ?? f.accountId;
    const c = m.get(clave) ?? { clave, nombre: f.clientName ?? f.name, cuentas: 0, gasto: 0, accountId: f.accountId };
    m.set(clave, { ...c, cuentas: c.cuentas + 1, gasto: c.gasto + f.cost30 });
  }
  const clientes = [...m.values()].sort((a, b) => b.gasto - a.gasto);
  const total = mias.reduce((s, f) => s + f.cost30, 0);
  return { clientes, moneda, cubren: clientes.length >= 3 && total > 0 ? Math.round(((clientes[0].gasto + clientes[1].gasto) / total) * 100) : null, otraMoneda: filas.length - mias.length };
}
