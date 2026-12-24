import 'server-only';

// Módulo Google Ads · encender los avisos (feature/ads-final-avisos2; E3 de la revisión de la tanda 3 y huecos 2 y 3 del
// veredicto final de Fable). Dos piezas:
//  - `switchOnPreview`: lo que enseña el diálogo de confirmación antes de encender (sin cambiar nada): lo acumulado en sombra
//    que NO saldrá, lo urgente que sí, qué tipos avisan y a quién, cuáles están en «Nada», interrupciones al mes por persona
//    (de la última repetición de 90 días) y si cada tipo está listo según las respuestas de Hoy;
//  - `switchAlertsOn`: el cambio del interruptor en UNA transacción con candado (`alerts_enabled` de falso a verdadero; solo
//    marca quien de verdad lo cambia) y, dentro, lo acumulado pasa a `notify_state` «sombra». Después, un único mensaje al
//    dueño por la cola de avisos del núcleo.
// Funciones internas: quien llama ya comprobó el permiso admin.
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsFindings, adsSettings } from '@/lib/db/schema';
import { telegramOutbound } from '@/lib/core/capabilities';
import { KIND_INFO, type FindingKind } from '@/lib/ads/finding-rules';
import { findingUrl, isMutedKind, KIND_GROUPS, switchOnBacklog, switchOnLines, type BacklogRow } from '@/lib/ads/avisos-rules';
import { routingContext } from '@/lib/ads/avisos';
import { loadRouting } from '@/lib/ads/avisos-store';
import { previewView } from '@/lib/ads/previa';
import { usefulByKind } from '@/lib/ads/usefulness';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

type Row = BacklogRow & { accountName: string | null; title: string; firstSeenAt: Date };

/** Lo acumulado que aún no avisó (gestor, interrupción, abierto o silenciado), de cuentas no simuladas o de agencia. */
async function backlogRows(tenantId: string, q: typeof db = db): Promise<Row[]> {
  const rows = await q
    .select({ f: adsFindings, accountName: adsAccounts.name })
    .from(adsFindings)
    .leftJoin(adsAccounts, eq(adsAccounts.id, adsFindings.accountId))
    // Auditoría: los de agencia tienen `simulated` NULL en el leftJoin (IS NOT TRUE); y entran también los de cuentas que
    // ya no se siguen (la regla 1 sí avisa de ellas): si no, saldrían de golpe.
    .where(and(eq(adsFindings.tenantId, tenantId), inArray(adsFindings.status, ['abierto', 'silenciado']), eq(adsFindings.channel, 'interrupcion'), eq(adsFindings.recipient, 'gestor'), sql`${adsAccounts.simulated} IS NOT TRUE`, sql`(${adsFindings.notifyState} IS NULL OR ${adsFindings.notifyState} = 'comun')`));
  return rows.map((r) => ({ ...r.f, accountName: r.accountName }));
}

export type SwitchOnPreview = {
  backlog: { marked: number; kept: number; oldUrgent: { accountName: string | null; title: string }[] };
  /** Tipos que avisarán (no están en «Nada») y a quién; sin reparto, los de `TELEGRAM_KINDS` al dueño. */
  kinds: { kind: string; label: string; to: string; ready: 'listo' | 'no_listo' | 'sin_datos'; readyText: string }[];
  muted: string[];
  /** Interrupciones al mes por persona, de la última repetición de 90 días (null sin repetición). */
  people: { name: string; perMonth: number }[] | null;
  noRecipient: string[];
};

/** Lo que enseña el diálogo antes de encender (no cambia nada). */
export async function switchOnPreview(tenantId: string, now: Date = new Date()): Promise<SwitchOnPreview> {
  const ctx = await routingContext(tenantId);
  const b = switchOnBacklog(await backlogRows(tenantId), now, (k) => isMutedKind(k, ctx.cfg.routes));
  const useful = await usefulByKind(tenantId, now).catch(() => null);
  const kinds: SwitchOnPreview['kinds'] = [];
  const muted: string[] = [];
  const noRecipient: string[] = [];
  for (const g of KIND_GROUPS) {
    if (g.key === 'tecnicos') continue;
    for (const kind of g.kinds) {
      const label = `${KIND_INFO[kind].n}. ${KIND_INFO[kind].label}`;
      if (isMutedKind(kind, ctx.cfg.routes)) {
        muted.push(label);
        continue;
      }
      const res = await ctx.resolve({ kind, clientId: null });
      if (!res.recipients.length) noRecipient.push(label);
      const to = res.recipients.map((r) => `${r.target === 'dueno' ? 'dueño' : r.name} (${[r.channels.telegram ? 'Telegram' : '', r.channels.email ? 'correo' : ''].filter(Boolean).join(' y ')})`).join(', ') || 'nadie (falta configurar el dueño)';
      const u = useful?.[kind as FindingKind];
      // Hueco 2 (Fable): ¿se puede encender? Con las respuestas de Hoy en sombra: útil = listo; ruidosa o dudosa = no listo.
      const ready = !u || u.verdict === 'sin_datos' ? 'sin_datos' : u.verdict === 'util' ? 'listo' : 'no_listo';
      const readyText = !u ? 'sin respuestas en Hoy' : u.verdict === 'sin_datos' ? `${u.decided} respuesta${u.decided === 1 ? '' : 's'} en Hoy (hacen falta 5)` : `${u.useful} de ${u.decided} útiles`;
      kinds.push({ kind, label, to: res.fellBack ? `${to} · por la regla dura` : to, ready, readyText });
    }
  }
  const pv = await previewView(tenantId, now).catch(() => null);
  const people = pv?.delivery ? pv.delivery.people.map((p) => ({ name: p.name, perMonth: Math.round(p.perMonth.interrupciones * 10) / 10 })) : null;
  return { backlog: { marked: b.mark.length, kept: b.keep.length, oldUrgent: b.oldUrgent.map((f) => ({ accountName: f.accountName, title: f.title })) }, kinds, muted, people, noRecipient };
}

export type SwitchOnResult = { switched: boolean; marked: number; kept: number; oldUrgent: number };

/**
 * Enciende los avisos. En una transacción: el interruptor solo pasa de falso a verdadero una vez (si ya estaba encendido,
 * no se marca nada: dos clics o dos administradores a la vez no pierden hallazgos nuevos) y lo acumulado hasta este
 * momento pasa a «sombra». Después, un único mensaje al dueño (clave con la hora del cambio: apagar y volver a encender el
 * mismo día también avisa).
 */
export async function switchAlertsOn(tenantId: string, by: string, now: Date = new Date()): Promise<SwitchOnResult> {
  const { routes } = await loadRouting(tenantId);
  const r = await db.transaction(async (tx) => {
    const flipped = await tx
      .update(adsSettings)
      .set({ alertsEnabled: true, updatedBy: by, updatedAt: now })
      .where(and(eq(adsSettings.tenantId, tenantId), eq(adsSettings.alertsEnabled, false)))
      .returning({ tenantId: adsSettings.tenantId });
    if (!flipped.length) return null;
    const rows = (await backlogRows(tenantId, tx as unknown as typeof db)).filter((f) => f.firstSeenAt <= now);
    const b = switchOnBacklog(rows, now, (k) => isMutedKind(k, routes));
    if (b.mark.length) await tx.update(adsFindings).set({ notifyState: 'sombra', notifiedAt: now }).where(and(eq(adsFindings.tenantId, tenantId), inArray(adsFindings.id, b.mark.map((f) => f.id)), lte(adsFindings.firstSeenAt, now)));
    return b;
  });
  if (!r) return { switched: false, marked: 0, kept: 0, oldUrgent: 0 };
  const out = telegramOutbound();
  if (out) {
    const base = process.env.BASE_URL || '';
    const lines = switchOnLines({ marked: r.mark.length, kept: r.keep.length, oldUrgent: r.oldUrgent.map((f) => ({ accountName: f.accountName, title: f.title, url: findingUrl(base, f.id) })) });
    const html = `<b>${esc(lines[0])}</b>\n${lines.slice(1).map(esc).join('\n')}`;
    await out.notifyOwner(tenantId, `ads:encendido:${now.getTime()}`, html).catch((e) => console.error('[ads] encender: mensaje al dueño', e instanceof Error ? e.message : e));
  }
  return { switched: true, marked: r.mark.length, kept: r.keep.length, oldUrgent: r.oldUrgent.length };
}
