import 'server-only';

// Módulo Google Ads · cortacircuitos del cupo de Google (24 dic 2026).
//
// Nuestro tope propio cuenta lo que pedimos; el cupo de verdad lo lleva Google. Si Google responde «cupo del día agotado», seguir
// llamando no trae datos y puede alargar el bloqueo. Con ese error se deja de llamar un rato y después prueba UNA sola consulta:
//  - se guarda en `ads_settings.state.googleQuota` (la web y el trabajador son procesos distintos y los dos deben verlo);
//  - espera 1 h, luego 2 h y luego 4 h (o lo que diga Google, entre 15 min y 4 h), y nunca más allá del siguiente cambio de día
//    del Pacífico. No está verificado si Google reinicia a medianoche o cuenta 24 h seguidas: por eso se prueba y no se supone;
//  - al vencer, un UPDATE atómico elige la sonda y le da 10 minutos: si el proceso cae, otra consulta lo intenta. No puede
//    quedarse cerrado para siempre;
//  - lo que confirma una persona (pausar, reanudar, negativas, optimización y sus lecturas de antes y de después) NO se frena: son muy pocas operaciones y su
//    error, si lo hay, debe darlo Google en ese momento. Si van bien, además abren el paso a todo lo demás.
// El rechazo sale como `cupo_dia`: quien llama ya lo trata como «aplazado», nunca como fallo de la fuente.
import { sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { quotaDayBounds } from '@/lib/ads/quota';
import { zonedParts } from '@/lib/ads/rules';

export type QuotaCut = { until: string; strikes: number; at: string };
/** Lo que se le dio a una consulta: `until` identifica el corte con el que salió (null, sin corte); `probe`, que es la sonda. */
export type CutPass = { until: string | null; probe?: boolean };

const MIN = 60_000;
const HOUR = 3_600_000;
export const PROBE_LEASE_MS = 10 * MIN;
const WAITS = [HOUR, 2 * HOUR, 4 * HOUR];

/** El corte que sigue a un «cupo agotado» de Google. Puro. */
export function nextCut(prev: QuotaCut | null, now: Date, retryAfterMs: number | null = null): QuotaCut {
  const recent = prev && now.getTime() - Date.parse(prev.at) < 12 * HOUR;
  const strikes = recent ? prev.strikes + 1 : 1;
  const wait = retryAfterMs ? Math.min(4 * HOUR, Math.max(15 * MIN, retryAfterMs)) : WAITS[Math.min(strikes, WAITS.length) - 1];
  const reset = quotaDayBounds(now).end.getTime() + 5 * MIN;
  return { until: new Date(Math.min(now.getTime() + wait, reset)).toISOString(), strikes, at: now.toISOString() };
}

export function readCut(raw: unknown): QuotaCut | null {
  const c = raw as Partial<QuotaCut> | null | undefined;
  if (!c || typeof c !== 'object' || !Number.isFinite(Date.parse(String(c.until))) || !Number.isFinite(Date.parse(String(c.at)))) return null;
  return { until: String(c.until), at: String(c.at), strikes: Math.max(1, Number(c.strikes) || 1) };
}

export function cutMessage(cut: QuotaCut): string {
  const z = zonedParts(new Date(cut.until), 'Europe/Madrid');
  return `Google ha agotado el cupo diario de la API de Google Ads. Se vuelve a probar a las ${String(z.hour).padStart(2, '0')}:${String(z.minute).padStart(2, '0')} (Madrid).`;
}

/** El corte guardado (vencido o no). Un fallo de lectura no frena la descarga: devuelve null. */
export async function currentCut(tenantId: string): Promise<QuotaCut | null> {
  try {
    const rows = await db.execute<{ cut: unknown }>(sql`SELECT state -> 'googleQuota' AS cut FROM ads_settings WHERE tenant_id = ${tenantId}`);
    return readCut([...rows][0]?.cut);
  } catch {
    return null;
  }
}

export const cutIsOpen = (cut: QuotaCut | null, now = new Date()): boolean => Boolean(cut && Date.parse(cut.until) > now.getTime());

/** Cambia el corte solo si sigue siendo el que se leyó (dos procesos a la vez: gana uno). */
async function swap(tenantId: string, expected: string | null, next: QuotaCut | null): Promise<boolean> {
  const value = next ? sql`jsonb_set(coalesce(state, '{}'::jsonb), '{googleQuota}', ${JSON.stringify(next)}::jsonb)` : sql`coalesce(state, '{}'::jsonb) - 'googleQuota'`;
  const rows = await db.execute<{ ok: number }>(sql`
    UPDATE ads_settings SET state = ${value}, updated_at = now()
    WHERE tenant_id = ${tenantId} AND (state -> 'googleQuota' ->> 'until') IS NOT DISTINCT FROM ${expected}::text
    RETURNING 1 AS ok`);
  return [...rows].length > 0;
}

/**
 * Tras un corte vencido, pide el turno de sonda. Devuelve el pase, o null si ya hay otra consulta probando. `cut` es lo que se leyó
 * antes de contar la operación.
 */
export async function claimPass(tenantId: string, cut: QuotaCut | null, now = new Date()): Promise<CutPass | null> {
  if (!cut) return { until: null };
  if (cutIsOpen(cut, now)) return null;
  const lease = { ...cut, until: new Date(now.getTime() + PROBE_LEASE_MS).toISOString() };
  return (await swap(tenantId, cut.until, lease)) ? { until: lease.until, probe: true } : null;
}

/** Google ha dicho «cupo agotado». Las consultas que ya estaban en vuelo, y las de una persona, no alargan un corte abierto. */
export async function tripCut(tenantId: string, pass: CutPass | null, retryAfterMs: number | null, now = new Date()): Promise<void> {
  const cut = await currentCut(tenantId);
  if (cut && cutIsOpen(cut, now) && !(pass?.probe && cut.until === pass.until)) return;
  await swap(tenantId, cut?.until ?? null, nextCut(cut, now, retryAfterMs));
}

/** Google ha respondido: el corte con el que salió esta consulta ya no hace falta. */
export async function clearCut(tenantId: string, pass: CutPass | null): Promise<void> {
  if (pass?.until) await swap(tenantId, pass.until, null);
}
