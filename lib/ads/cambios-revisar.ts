// Google Ads v2 · Cambios por revisar (ESPECIFICACION 5.3): quién hizo cada cambio y si puede tener efecto. Puro.
import { changeFieldKey } from '@/lib/ads/glossary';

export type Autor = 'cliente' | 'google' | 'desconocido';
export type EventoCambio = { accountId: string; changeAt: Date; actorClass: string; userEmail: string | null; resourceType: string | null; operation: string | null; changedFields: string[]; campaign: string | null };
export type CambioInfo = { autor: Autor; efecto: boolean; eventos: EventoCambio[] };

export const AUTOR_LABEL: Record<Autor, string> = { cliente: 'cliente', google: 'Google', desconocido: 'autor sin identificar' };
export type FiltroCambios = 'efecto' | 'cliente' | 'google' | 'todos';
export const FILTROS: readonly FiltroCambios[] = ['efecto', 'cliente', 'google', 'todos'];

/** Lo que mueve gasto o leads: estado, presupuesto, puja u objetivo, y quitar algo. Un texto o una extensión nueva, no. */
const CON_EFECTO = /status|budget|amountmicros|bid|cpa|roas|targeting|geotarget|startdate|enddate/;
export function tieneEfecto(e: Pick<EventoCambio, 'resourceType' | 'operation' | 'changedFields'>): boolean {
  if ((e.operation ?? '').toUpperCase() === 'REMOVE') return true;
  if (/BUDGET|CRITERION/.test((e.resourceType ?? '').toUpperCase())) return true;
  return e.changedFields.some((f) => CON_EFECTO.test(changeFieldKey(f)));
}

/** Clave del autor tal como la guarda la regla `cambio_ajeno`: «google», «desconocido» o el correo del cliente. */
export const autorDe = (actor: unknown): Autor => (actor === 'google' || actor === 'desconocido' ? actor : 'cliente');
export function esDelActor(e: Pick<EventoCambio, 'actorClass' | 'userEmail'>, actor: string): boolean {
  if (actor === 'google' || actor === 'desconocido') return e.actorClass === actor;
  return e.actorClass === 'cliente' && (e.userEmail ?? 'cliente').toLowerCase() === actor;
}

export function filtroDe(v: string | undefined): FiltroCambios | null {
  return FILTROS.find((f) => f === v) ?? null;
}
export function pasaFiltro(i: Pick<CambioInfo, 'autor' | 'efecto'> | undefined, f: FiltroCambios): boolean {
  if (f === 'todos') return true;
  if (!i) return false;
  return f === 'efecto' ? i.efecto : i.autor === f;
}

/** ¿Es la tarea de una campaña que aportaba y no pausó la agencia? El mismo tipo cubre también los cierres del cliente, que no son un cambio. */
export const esPausaAjena = (t: { kind: string; titulo: string; pruebas: readonly { texto: string }[] }): boolean =>
  t.kind === 'pausado_aportaba' && /aportaba el \d/.test(t.titulo) && !t.pruebas.some((p) => p.texto.startsWith('La pausó la agencia'));
