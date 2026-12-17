import 'server-only';

// Google Ads · Hoy → «Por hacer»: lo del piloto de Ads sin salir de Ads (ADS-17-HOY, 17 dic 2026).
// Reglas puras de quién ve qué y cómo se reparten las tarjetas para no duplicar trabajo con «Tareas por aprobar», y la
// lectura de los lotes con negativas aprobadas sin aplicar (aunque ya no quede nada por aprobar). La bandeja, las
// tarjetas y las verificaciones son de Operaciones: este archivo no la importa (un módulo no importa a otro); la página
// une las dos cosas. Sin escrituras: solo lee.
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsTermBatches, adsTermProposals } from '@/lib/db/schema';
import { HACER_BANDS, type TodayBand } from '@/lib/ads/hoy-cartera';
import { hoyHref } from '@/lib/ads/vistas';

/** Familia de trabajo de los pilotos de Google Ads (la misma clave que en el núcleo). */
export const ADS_PILOT_FAMILY = 'ads' as const;
/** Fuente de las propuestas de tarea de Ads: ya se deciden en «Tareas por aprobar». */
export const ADS_TASK_SOURCE = 'ads.task';
/** Filas del piloto a la vista por tipo; el resto, plegado en la misma banda. */
export const PILOT_VISIBLE = 3;
/** Filas por página de cada grupo (por aprobar, por verificar): el detalle pintado queda acotado y nada se pierde. */
export const PILOT_PAGE = 10;
/** Verificaciones leídas como mucho para contar y paginar; con más, el recuento lleva «+». */
export const PILOT_VERIFY_FETCH = 200;

export type PilotSlotLike = { titular: number | null; suplente: number | null };

export type PilotAccess = {
  /** Se piden y se pintan tarjetas y verificaciones de Ads. */
  show: boolean;
  /** Quien mira es titular o suplente del piloto de Ads. */
  isPilot: boolean;
  /** Ads no tiene piloto asignado. Solo se informa a administración (nunca a nadie más). */
  unassigned: boolean;
};

/**
 * Quién ve lo del piloto en Hoy. Decide la administración o el piloto de Ads (las acciones lo comprueban otra vez en el
 * servidor); los demás no lo ven ni se pide. Hace falta poder editar (las acciones piden `edit`). Con «Solo lo mío»,
 * solo el piloto (la administración sin pilotar vería lo de todos).
 */
export function pilotAccess(i: { userId: number; isAdmin: boolean; canEdit: boolean; slot: PilotSlotLike; mine: boolean }): PilotAccess {
  const isPilot = i.slot.titular === i.userId || i.slot.suplente === i.userId;
  const unassigned = i.isAdmin && i.slot.titular === null && i.slot.suplente === null;
  const show = i.canEdit && (isPilot || (i.isAdmin && !i.mine));
  return { show, isPilot, unassigned };
}

type CardLike = { sourceKey: string; itemId: string; family: string };

/**
 * Solo tarjetas de la familia de Ads, y sin duplicar «Tareas por aprobar»: si quien mira puede aprobar allí (con lista,
 * responsable y fecha), las tarjetas de tarea no salen aquí; si no puede (piloto que no es administrador), salen aquí y
 * `moved` dice qué propuestas quitar de aquella lista.
 */
export function splitPilotCards<T extends CardLike>(cards: T[], opts: { proposalsActionable: boolean }): { cards: T[]; moved: Set<string> } {
  const ads = cards.filter((c) => c.family === ADS_PILOT_FAMILY);
  if (opts.proposalsActionable) return { cards: ads.filter((c) => c.sourceKey !== ADS_TASK_SOURCE), moved: new Set() };
  return { cards: ads, moved: new Set(ads.filter((c) => c.sourceKey === ADS_TASK_SOURCE).map((c) => c.itemId)) };
}

// --- ADS-17-ADS17-PILOTO: tarea sin lista habitual y piloto sin administración ------------------------------------------

/** Rótulo de la tarjeta de tarea que espera a que administración elija la lista de ClickUp. */
export const LIST_PENDING_LABEL = 'Pendiente de lista · administración';
/** Rótulo de origen (lib/ads/action-card.ts) cuando el cliente no tiene lista habitual. */
export const CHOOSE_LIST_LABEL = 'Elegir lista';

/**
 * La tarjeta de tarea no tiene lista y quien mira no puede elegirla (el selector de «Tareas por aprobar» es solo de
 * dueño o administración): no hay acción posible aquí, solo esperar. Sin esto, «Elegir lista» volvía a la misma banda.
 */
export function pilotListPending(c: { sourceKey: string; applyLabel: string }, canChooseList: boolean): boolean {
  return !canChooseList && c.sourceKey === ADS_TASK_SOURCE && c.applyLabel === CHOOSE_LIST_LABEL;
}

export type PilotCounts = { aprobar: number; verificar: number; total: number; /** Hay más verificaciones de las leídas. */ verificarMas?: boolean };

/** Recuentos del total (no de la página): son los que suman la pestaña, el titular y «Ir a». */
export function pilotCounts(cards: number, verifications: number, verificarMas = false): PilotCounts {
  return { aprobar: cards, verificar: verifications, total: cards + verifications, ...(verificarMas ? { verificarMas: true } : {}) };
}

/** «2 por aprobar · 1 por verificar» (lo que haya); con más verificaciones de las leídas, «200+ por verificar». */
export function pilotLabel(c: PilotCounts): string {
  return [c.aprobar ? `${c.aprobar} por aprobar` : null, c.verificar ? `${c.verificar}${c.verificarMas ? '+' : ''} por verificar` : null].filter(Boolean).join(' · ');
}

/** Lo que se ve y lo que va plegado. */
export function splitVisible<T>(list: T[], max = PILOT_VISIBLE): { shown: T[]; folded: T[] } {
  return { shown: list.slice(0, max), folded: list.slice(max) };
}

// --- Paginación (25 tarjetas no pueden perder las 5 últimas) ------------------------------------------------------------

export type PilotPage = { page: number; pages: number; from: number; to: number; total: number };

/** Número de página de la dirección (`pa`, `pv`): entero de 1 en adelante; cualquier otra cosa, la primera. */
export function parsePilotPage(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 1;
}

/** Qué tramo se pinta. Una página que ya no existe (se decidieron tarjetas) cae en la última, nunca en una vacía. */
export function pilotPage(total: number, requested: number, size = PILOT_PAGE): PilotPage {
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(Math.max(1, Math.floor(requested) || 1), pages);
  const from = (page - 1) * size;
  return { page, pages, from, to: Math.min(total, from + size), total };
}

/** Dirección de «Por hacer» con las páginas del piloto (la primera no se escribe) y el resto de la vista intacto. */
export function pilotHref(o: { mio: boolean; detalle: boolean; pa: number; pv: number; hash?: string }): string {
  const base = hoyHref('hacer', { mio: o.mio, detalle: o.detalle });
  const q = new URLSearchParams();
  if (o.pa > 1) q.set('pa', String(o.pa));
  if (o.pv > 1) q.set('pv', String(o.pv));
  const s = q.toString();
  return `${base}${s ? `${base.includes('?') ? '&' : '?'}${s}` : ''}${o.hash ? `#${o.hash}` : ''}`;
}

type JumpBand = { band: TodayBand; count: number; label: string };

/**
 * Los enlaces «Ir a» de «Por hacer» (franja de Hoy) con lo del piloto dentro de la banda «tareas» y los lotes que solo
 * esperan aplicarse dentro de «lotes»: una entrada por banda (sin claves repetidas) y en el orden de la vista. Si una
 * lectura falló, su banda lo dice (sin cifra inventada) y lleva al aviso con «Reintentar».
 */
export function withPilotBands(bands: JumpBand[], pilot: PilotCounts | null, extraLots: number, errors: { pilot?: boolean; lots?: boolean } = {}): JumpBand[] {
  const out = bands.map((b) => ({ ...b }));
  const add = (band: TodayBand, count: number, inside: string, alone: string) => {
    const e = out.find((b) => b.band === band);
    if (e) {
      e.count += count;
      e.label = `${e.label} · ${inside}`;
    } else out.push({ band, count, label: alone });
  };
  const text = pilot ? pilotLabel(pilot) : '';
  if (pilot && pilot.total > 0) add('tareas', pilot.total, `piloto: ${text}`, `Piloto: ${text}`);
  if (errors.pilot) add('tareas', 0, 'piloto sin leer', 'Piloto: no se pudo leer');
  if (extraLots > 0) {
    const more = `${extraLots} lote${extraLots === 1 ? '' : 's'} por aplicar`;
    add('lotes', extraLots, more, more);
  }
  if (errors.lots) add('lotes', 0, 'por aplicar sin leer', 'Lotes por aplicar: no se pudo leer');
  const order: readonly string[] = HACER_BANDS;
  return out.sort((a, b) => order.indexOf(a.band) - order.indexOf(b.band));
}

// --- Lotes con negativas aprobadas sin aplicar --------------------------------------------------------------------------

export type LotApply = { accountId: string; accountName: string | null; batchId: string; approved: number; pending: number };

/**
 * Reparte lo aprobado sin aplicar entre las filas de lote que ya pinta Hoy (por cuenta) y las que faltan: un lote sin
 * nada pendiente puede no tener hallazgo y, sin esto, lo aprobado quedaría escondido hasta abrir Términos.
 */
export function mergeLotApply(rows: LotApply[], lotAccountIds: (string | null)[]): { byAccount: Map<string, LotApply>; extra: LotApply[] } {
  const byAccount = new Map<string, LotApply>();
  for (const r of rows) if (r.approved > 0) byAccount.set(r.accountId, r);
  const inLots = new Set(lotAccountIds.filter((x): x is string => Boolean(x)));
  const extra = [...byAccount.values()].filter((r) => !inLots.has(r.accountId)).sort((a, b) => b.approved - a.approved || (a.accountName ?? '').localeCompare(b.accountName ?? '', 'es'));
  return { byAccount, extra };
}

/**
 * Lotes abiertos de cuentas seguidas con negativas aprobadas y sin aplicar, con lo que aún queda por aprobar. Una
 * consulta agrupada; siempre por tenant (lotes, propuestas y cuentas).
 */
export async function approvedUnappliedLots(tenantId: string): Promise<LotApply[]> {
  const rows = await db
    .select({
      batchId: adsTermBatches.id,
      accountId: adsTermBatches.accountId,
      accountName: adsAccounts.name,
      approved: sql<number>`count(*)::int`,
      pending: sql<number>`(SELECT count(*)::int FROM ads_term_proposals p WHERE p.batch_id = ${adsTermBatches.id} AND p.tenant_id = ${tenantId} AND p.decision = 'pendiente' AND p.applied_at IS NULL)`
    })
    .from(adsTermProposals)
    .innerJoin(adsTermBatches, and(eq(adsTermBatches.id, adsTermProposals.batchId), eq(adsTermBatches.tenantId, tenantId)))
    .innerJoin(adsAccounts, and(eq(adsAccounts.id, adsTermBatches.accountId), eq(adsAccounts.tenantId, tenantId)))
    .where(
      and(
        eq(adsTermProposals.tenantId, tenantId),
        eq(adsTermBatches.status, 'abierto'),
        eq(adsAccounts.tracked, true),
        eq(adsTermProposals.kind, 'negativa'),
        eq(adsTermProposals.decision, 'aprobada'),
        isNull(adsTermProposals.appliedAt)
      )
    )
    .groupBy(adsTermBatches.id, adsTermBatches.accountId, adsAccounts.name);
  return rows.map((r) => ({ batchId: r.batchId, accountId: r.accountId, accountName: r.accountName, approved: Number(r.approved), pending: Number(r.pending) }));
}
