import 'server-only';
// Google Ads · Resumen de la cuenta · «panel de la cuenta» (4 dic 2026; docs/ads/REFERENCIA-PANEL-2026-12-04.md): la carga
// de datos de las tarjetas del panel. Función interna (no es una acción): la página ya comprobó el permiso «view».
//  - Sin consultas a Google, sin IA y sin escribir nada: solo lee lo que ya se descarga.
//  - Todas las lecturas van en paralelo y CADA UNA con su `.catch`: si una falla, su tarjeta dice «No se pudo cargar» y
//    las demás se pintan (decisión §3 del documento). El detalle del fallo va al registro, no a la pantalla.
//  - Todas las consultas propias filtran por `tenantId` y `accountId`; las reutilizadas (perfView, whyData, auditView) ya
//    lo hacen.
// El cálculo (top 5, repartos, cambios, ideas rápidas) vive en lib/ads/resumen-panel-rules.ts, puro y con pruebas.
import { and, desc, eq, gte, max, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsChangeEvents, adsLandingUrls, adsQualityDaily } from '@/lib/db/schema';
import { auditView } from '@/lib/ads/audit-views';
import { perfView } from '@/lib/ads/perf-views';
import { getAccount } from '@/lib/ads/store';
import { whyData } from '@/lib/ads/why-data';
import { DEVICE_LABEL, NETWORK_LABEL } from '@/lib/ads/why-dims';
import type { PanelAudit, PanelCampaign, PanelChangeGroup, PanelKeywords, PanelLanding, PanelQuality, PanelSegments, PanelWhy, ResumenPanelData } from '@/lib/ads/resumen-panel-rules';

/** Días de las tarjetas (los mismos 30 de la tira de cifras y del «¿por qué?»). */
export const PANEL_DAYS = 30;

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const nOrNull = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Una lectura aislada: si falla, null y el detalle al registro (la tarjeta dirá «No se pudo cargar»). */
function safe<T>(what: string, p: Promise<T>): Promise<T | null> {
  return p.catch((e) => {
    console.error(`[ads] panel de la cuenta: ${what}:`, e instanceof Error ? e.message : e);
    return null;
  });
}

async function keywords(tenantId: string, accountId: string, now: Date): Promise<PanelKeywords | null> {
  const v = await perfView(tenantId, accountId, { level: 'palabras', days: PANEL_DAYS }, now);
  if (!v) return null;
  return {
    state: v.state,
    from: v.from,
    to: v.to,
    coverageFrom: v.coverageFrom,
    lastDay: v.lastDay,
    rows: v.rows.map((r) => ({ id: r.id, name: String(r.name ?? r.id), sub: String(r.sub ?? ''), cost: n(r.cost), clicks: n(r.clicks), conversions: n(r.conversions), cpl: nOrNull(r.cpl), qs: nOrNull(r.qs) }))
  };
}

async function segments(tenantId: string, accountId: string, now: Date): Promise<PanelSegments | null> {
  const v = await perfView(tenantId, accountId, { level: 'dispositivos', days: PANEL_DAYS }, now);
  if (!v) return null;
  return {
    state: v.state === 'ok' ? 'ok' : 'sin_descargar',
    coverageFrom: v.coverageFrom,
    lastDay: v.lastDay,
    // El identificador de la fila es «DISPOSITIVO|RED» (perf-views.ts): se rotula aquí, en español.
    rows: v.rows.map((r) => {
      const [device, network] = r.id.split('|');
      return { device: DEVICE_LABEL[device] ?? device, network: NETWORK_LABEL[network] ?? network, cost: n(r.cost), impressions: n(r.impressions) };
    })
  };
}

async function why(tenantId: string, accountId: string, now: Date): Promise<PanelWhy | null> {
  const w = await whyData(tenantId, accountId, 'conversiones', PANEL_DAYS, now);
  if (!w) return null;
  const period = (m: { cost: number; conversions: number } | null | undefined) => (m ? { cost: m.cost, conversions: m.conversions } : null);
  const before = new Map((w.prev?.byCampaign ?? []).map((c) => [c.nativeId, c]));
  const after = new Map((w.cur.byCampaign ?? []).map((c) => [c.nativeId, c]));
  const campaigns: PanelCampaign[] = [...new Set([...after.keys(), ...before.keys()])].map((id) => ({ id, name: after.get(id)?.name ?? before.get(id)?.name ?? id, before: period(before.get(id)?.m), after: period(after.get(id)?.m) }));
  return {
    periodLabel: w.periodLabel,
    gap: w.gap,
    hasPrev: Boolean(w.prev),
    campaigns,
    chain: w.view ? w.view.chain.map((l) => ({ key: l.key, label: l.label, kind: l.kind, before: l.before, after: l.after, change: l.change, significant: l.significant, good: l.good })) : null,
    headline: w.view?.headline ?? null
  };
}

async function changes(tenantId: string, accountId: string, now: Date): Promise<PanelChangeGroup[]> {
  const since = new Date(now.getTime() - PANEL_DAYS * 86_400_000);
  const rows = await db
    .select({ resourceType: adsChangeEvents.resourceType, operation: adsChangeEvents.operation, n: sql<string>`count(*)` })
    .from(adsChangeEvents)
    .where(and(eq(adsChangeEvents.tenantId, tenantId), eq(adsChangeEvents.accountId, accountId), gte(adsChangeEvents.changeAt, since)))
    .groupBy(adsChangeEvents.resourceType, adsChangeEvents.operation);
  return rows.map((r) => ({ resourceType: r.resourceType, operation: r.operation, n: n(r.n) }));
}

async function audit(tenantId: string, accountId: string, now: Date): Promise<PanelAudit | null> {
  const v = await auditView(tenantId, accountId, now);
  if (!v) return null;
  return { date: v.audit?.createdAt ?? null, counts: v.counts, top: v.top.map((i) => ({ id: i.id, label: i.label, title: i.title })) };
}

/** La foto más reciente del nivel de calidad (un día), con sus tres componentes. */
async function quality(tenantId: string, accountId: string): Promise<PanelQuality> {
  const scope = and(eq(adsQualityDaily.tenantId, tenantId), eq(adsQualityDaily.accountId, accountId));
  const [last] = await db.select({ day: max(adsQualityDaily.day) }).from(adsQualityDaily).where(scope);
  if (!last?.day) return { day: null, rows: [] };
  const rows = await db
    .select({ qs: adsQualityDaily.qualityScore, impressions: adsQualityDaily.impressions30d, predictedCtr: adsQualityDaily.predictedCtr, creative: adsQualityDaily.creative, postClick: adsQualityDaily.postClick })
    .from(adsQualityDaily)
    .where(and(scope, eq(adsQualityDaily.day, last.day)));
  return { day: last.day, rows: rows.map((r) => ({ qs: r.qs, impressions: n(r.impressions), predictedCtr: r.predictedCtr, creative: r.creative, postClick: r.postClick })) };
}

/** Las URL con gasto que vigila la comprobación de páginas de destino (lib/ads/landing.ts), con su último resultado. */
async function landings(tenantId: string, accountId: string): Promise<PanelLanding[]> {
  const rows = await db
    .select({
      url: adsLandingUrls.url,
      cost7d: adsLandingUrls.cost7d,
      lastCheckAt: adsLandingUrls.lastCheckAt,
      lastCheckOk: adsLandingUrls.lastCheckOk,
      lastCheckStatus: adsLandingUrls.lastCheckStatus,
      consecutiveFailures: adsLandingUrls.consecutiveFailures,
      formStatus: adsLandingUrls.formStatus,
      formFailures: adsLandingUrls.formFailures,
      formSummary: adsLandingUrls.formSummary
    })
    .from(adsLandingUrls)
    .where(and(eq(adsLandingUrls.tenantId, tenantId), eq(adsLandingUrls.accountId, accountId), sql`${adsLandingUrls.cost7d} > 0`))
    .orderBy(desc(adsLandingUrls.cost7d))
    .limit(200);
  return rows.map((r) => {
    const endpoint = (r.formSummary ?? {}).endpointOk;
    return { url: r.url, cost7d: n(r.cost7d), checkedAt: r.lastCheckAt?.toISOString() ?? null, ok: r.lastCheckOk, status: r.lastCheckStatus, failures: r.consecutiveFailures, formStatus: r.formStatus, formFailures: r.formFailures, endpointOk: typeof endpoint === 'boolean' ? endpoint : null };
  });
}

/**
 * Los datos de las tarjetas del panel de la cuenta. Cada pieza es null si su lectura falló. La cuenta ya viene validada por
 * la página (pertenece al tenant); aun así, todas las consultas llevan `tenantId`.
 */
export async function resumenPanel(tenantId: string, accountId: string, now: Date = new Date()): Promise<ResumenPanelData> {
  const [acc, kw, seg, w, ch, au, qs, lan] = await Promise.all([
    safe('cuenta', getAccount(tenantId, accountId)),
    safe('palabras clave', keywords(tenantId, accountId, now)),
    safe('dispositivos y redes', segments(tenantId, accountId, now)),
    safe('cambio por campaña y «¿por qué?»', why(tenantId, accountId, now)),
    safe('cambios en la cuenta', changes(tenantId, accountId, now)),
    safe('auditoría', audit(tenantId, accountId, now)),
    safe('nivel de calidad', quality(tenantId, accountId)),
    safe('páginas de destino', landings(tenantId, accountId))
  ]);
  return { accountId, currency: acc?.currency ?? null, keywords: kw, segments: seg, why: w, changes: ch, audit: au, quality: qs, landings: lan };
}
