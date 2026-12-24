import 'server-only';

// Módulo Google Ads · avisos (diseño §6.4; investigación 7.3; Avisos y tareas v2; tanda 3B «Avisos que llegan bien»,
// 29 nov 2026). Tarea del planificador «ads avisos» (cada 30 s, líder).
//
//  - MODO SOMBRA por defecto (`alerts_enabled` = falso): los hallazgos se guardan y se ven en Hoy, pero no se envía ninguno
//    a nadie. Dos excepciones, solo al dueño (R6): «nuestra fuente sin datos» (15) por el bot de Sistema y el parte de la
//    mañana con el estado de la herramienta. Las cuentas simuladas nunca avisan.
//  - Reparto (Google Ads → Ajustes → Avisos y tareas): cada tipo a quien toque (dueño, gestor de la cuenta o una persona)
//    y por su canal. Sin reparto, al dueño por Telegram solo lo aprobado por Enric (`TELEGRAM_KINDS`) y el técnico; lo demás,
//    solo en Hoy. Un tipo en «Nada» se queda en Hoy (los protegidos nunca se callan). Un aviso con destinatario que no lo puede
//    recibir va al dueño. Al encender, lo acumulado en sombra no sale (lib/ads/encender.ts).
//  - Telegram solo por la cola de avisos del núcleo (notifyOwner / notifyMember); correo por teamMail. Nunca directo. Estado
//    por persona y canal en ads_alert_deliveries (clave con el hash de la causa y el episodio).
//  - Interrupciones solo en horario laboral de la cuenta (hora de Madrid). A1: lo urgente (hechos: 1, 2, 3 y el cero de
//    verdad del 4; y el lanzamiento, 14) sale siempre, solo, con detalle y sin esperar a «Empiezo»; no cuenta para el tope.
//    El resto, ordenado por gravedad y exposición: los que quepan en el tope del día y los demás juntos, como mucho un
//    mensaje cada 2 horas por persona (se acumulan).
//  - A3: cada aviso lleva la cuenta con su número, el enlace al hallazgo y los botones «Ya está», «Lo hago yo» y «Mañana»;
//    al responder por cualquier vía, el aviso pierde los botones (lib/ads/decisions.ts).
//  - A6: correo con tope y agrupación: lo urgente, en su correo; el resto, junto, como mucho cada 15 minutos por persona
//    (pasados 6 correos en el día, cada 2 horas). G8: lo que puede ser una incidencia de Google espera 10 minutos por si es
//    de causa común (lib/ads/findings.ts, `evaluateCommonCause`), y entonces sale un solo aviso de agencia.
//  - Parte de la mañana POR PERSONA a su hora. El del dueño sale SIEMPRE (R6a), con la primera línea del estado de la
//    herramienta y, los lunes, las reglas que llevan más de 7 días sin poder comprobarse (R6d). Para las personas, solo
//    si hay algo, salvo que se marque «también sin nada» en la pantalla.
import { SYSTEM_BOT, teamMail, telegramOutbound, type OutboundButton, type TelegramOutbound } from '@/lib/core/capabilities';
import { inAlertWindow, KIND_INFO, morningCut, parseAlertDays, parseAlertHours, type FindingKind } from '@/lib/ads/finding-rules';
import { listFindings, pendingInterruptions, updateFinding, type FindingListRow } from '@/lib/ads/findings-store';
import { quietAfterClose } from '@/lib/ads/cierre-rules';
import { zonedParts } from '@/lib/ads/rules';
import { getSettingsRow } from '@/lib/ads/store';
import {
  COMMON_CAUSE_HOLD_MINUTES,
  commonCauseEligible,
  deliveryKey,
  findingUrl,
  formatCustomerId,
  interruptionPlan,
  isUrgentFinding,
  mailPlan,
  parteChannels,
  parteDue,
  rankForCap,
  isMutedKind,
  responseButtons,
  shadowCountsLine,
  STATUS_LINE_FAILED,
  type Channels,
  type PersonTarget,
  type Recipient,
  type Resolution
} from '@/lib/ads/avisos-rules';
import {
  bumpAttempt,
  claimDelivery,
  deliveredSet,
  deliveryExists,
  dueRetries,
  groupedMailsToday,
  lastGroupedAt,
  markDelivery,
  skipDelivery,
  telegramInterruptionsToday,
  type DeliveryInsert
} from '@/lib/ads/avisos-store';
import { routingContext, targetOfUser, type RoutingContext } from '@/lib/ads/avisos';
import { evaluateCommonCause } from '@/lib/ads/findings';
import { parteStatusLine, rediscoverOnCredentialError, trackBlindRules } from '@/lib/ads/health';
import { termFindingPath, termFindingUrl } from '@/lib/ads/terms';

export const ADS_ALERTS_TASK = 'ads avisos';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const baseUrl = () => process.env.BASE_URL || '';
type Pending = FindingListRow;
type Item = { f: Pending; fellBack: boolean; urgent: boolean; severity: string; exposure: number | null; firstSeenAt: Date };

/** Envía por Telegram a un destino. Si una persona ya no se puede entregar, va al dueño (regla dura). */
async function telegramTo(out: TelegramOutbound, tenantId: string, r: Recipient, key: string, html: string, opts: { urgent?: boolean; system?: boolean; buttons?: OutboundButton[][] }): Promise<{ ok: boolean; fellBack: boolean }> {
  if (r.target !== 'dueno' && r.clickupUserId && out.notifyMember) {
    const ok = await out.notifyMember(tenantId, r.clickupUserId, key, html, opts.buttons, { urgent: opts.urgent }).catch(() => false);
    if (ok) return { ok: true, fellBack: false };
  }
  if (r.target !== 'dueno') html = `<i>Iba para ${esc(r.name)}, que no lo puede recibir por Telegram.</i>\n${html}`;
  await out.notifyOwner(tenantId, key, html, opts.buttons, opts.system ? { bot: SYSTEM_BOT } : undefined);
  return { ok: true, fellBack: r.target !== 'dueno' };
}

/**
 * Reclama la entrega; si ya existía y se quedó «pendiente» (el proceso cayó entre reclamar y enviar), la retoma: la cola
 * de Telegram y Resend descartan el duplicado por su clave, así que reenviar es seguro y no se pierde el aviso.
 */
async function claimOrResume(d: DeliveryInsert): Promise<string | null> {
  const id = await claimDelivery(d);
  if (id) return id;
  const prev = await deliveryExists(d.tenantId, d.key);
  return prev?.status === 'pendiente' ? prev.id : null;
}

async function emailTo(tenantId: string, email: string | null, key: string, subject: string, html: string): Promise<{ ok: boolean; error?: string }> {
  const mail = teamMail();
  if (!mail) return { ok: false, error: 'sin correo interno conectado' };
  if (!email) return { ok: false, error: 'sin correo' };
  return mail.send(tenantId, { email, key, subject, html }).catch(() => ({ ok: false, error: 'error al enviar' }));
}

/** Urgente para el tope: los hechos y el lanzamiento, y el aviso común de G8 (sustituye a varios; no espera al agrupado). */
const urgentNow = (f: { kind: string; causeKey: string; channel: string; confidence: string | null; evidence?: Record<string, unknown> | null }) => isUrgentFinding(f) || f.causeKey.startsWith('comun:');

const log = (what: string) => (e: unknown) => {
  console.error(`[ads] avisos, ${what}:`, e instanceof Error ? e.message : e);
  return null;
};

export async function runAdsAlerts(tenantId: string, now: Date = new Date()): Promise<{ sent: number; grouped: number; parte: boolean; emails?: number; held?: number; reason?: string }> {
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none') return { sent: 0, grouped: 0, parte: false, reason: 'sin configurar' };
  if (settings.authMode === 'sim') return { sent: 0, grouped: 0, parte: false, reason: settings.alertsEnabled ? 'modo simulado: nunca avisa' : 'modo sombra' };
  const shadow = !settings.alertsEnabled;
  const out = telegramOutbound();
  if (!out) return { sent: 0, grouped: 0, parte: false, reason: 'sin salida de Telegram' };
  const madrid = zonedParts(now, 'Europe/Madrid');
  const today = madrid.date;
  // R6c y G8 antes de mirar qué enviar (sin red; un fallo aquí nunca para los avisos).
  await rediscoverOnCredentialError(tenantId, now).catch(log('volver a descubrir'));
  await evaluateCommonCause(tenantId, now).catch(log('causa común'));
  const ctx = await routingContext(tenantId);
  let sent = 0;
  let grouped = 0;
  let emails = 0;
  let held = 0;

  if (inAlertWindow(madrid, settings.alertHours, settings.alertDays)) {
    const all = await listFindings(tenantId);
    const info = new Map(all.map((f) => [f.id, f]));
    // Entre el cierre de ayer y las 06:30 solo interrumpe una cuenta que no sirve; lo demás sigue pendiente y sale después.
    const quiet = quietAfterClose(now);
    const pending: Pending[] = (await pendingInterruptions(tenantId))
      .filter((f) => !f.simulated && (!quiet || f.kind === 'cuenta_no_sirve'))
      .map((f) => ({ ...f, customerId: info.get(f.id)?.customerId ?? null, clientId: info.get(f.id)?.clientId ?? null, campaignName: info.get(f.id)?.campaignName ?? null, accountType: info.get(f.id)?.accountType ?? null }));
    const tech = pending.filter((f) => f.recipient === 'tecnico');

    // Técnicos: una causa = un aviso. Si cae la MCC entera (agencia), las cuentas sin datos son esa misma causa: no avisan
    // por separado. R6b: también en modo sombra, entonces solo al dueño por el bot de Sistema.
    const agencyDown = all.some((f) => f.causeKey === 'fuente:mcc' && f.status === 'abierto');
    const techSend = agencyDown ? tech.filter((f) => f.causeKey === 'fuente:mcc') : tech;
    const techSkip = tech.filter((f) => !techSend.includes(f));
    if (techSend.length) {
      const res = shadow ? ownerIfNobody({ recipients: [], fellBack: false, problems: [] }) : ownerIfNobody(await ctx.resolve({ kind: 'fuente_sin_datos', clientId: null }));
      const html =
        techSend.length === 1
          ? alertHtml(techSend[0])
          : `<b>Google Ads · ${techSend.length} cuentas sin datos al día</b>\n${techSend.slice(0, 15).map((f) => `• ${esc(f.accountName ?? '')}: ${esc(f.title)}`).join('\n')}${techSend.length > 15 ? `\n…y ${techSend.length - 15} más` : ''}\nMientras tanto sus reglas dicen «sin comprobar». Detalle en Google Ads → Hoy.`;
      for (const r of res.recipients) {
        for (const ch of ['telegram', 'email'] as const) {
          if (!r.channels[ch]) continue;
          // Una entrega por hallazgo (estado y vista previa); el mensaje, uno por destino y canal con la clave del primero.
          const key = deliveryKey(techSend[0], r.target, ch) + (techSend.length > 1 ? `:${techSend.length}` : '');
          const ids: string[] = [];
          for (const f of techSend) {
            const id = await claimOrResume({ tenantId, findingId: f.id, target: r.target, channel: ch, sort: 'tecnico', key: deliveryKey(f, r.target, ch), day: today, fellBack: res.fellBack });
            if (id) ids.push(id);
          }
          if (!ids.length) continue;
          const result = ch === 'telegram' ? await telegramTo(out, tenantId, r, key, html, { system: true }) : await emailTo(tenantId, r.email, key, `Google Ads · ${techSend.length > 1 ? `${techSend.length} cuentas sin datos` : 'nuestra fuente sin datos'}`, html);
          for (const id of ids) await markDelivery(id, result.ok, 'error' in result ? result.error : null, { fellBack: 'fellBack' in result ? result.fellBack : false });
        }
      }
    }
    for (const f of techSend) await updateFinding(tenantId, f.id, { notifiedAt: now, notifyState: 'encolado' });
    for (const f of techSkip) await updateFinding(tenantId, f.id, { notifiedAt: now, notifyState: 'agrupado' });

    if (!shadow) {
      const r = await sendInterruptions(tenantId, now, today, ctx, out, settings.maxInterruptionsPerDay, pending.filter((f) => f.recipient !== 'tecnico'));
      sent += r.sent;
      grouped += r.grouped;
      emails += r.emails;
      held += r.held;
    }
  }

  if (!shadow) emails += await retryEmails(tenantId, now, ctx, out);

  const blind = await trackBlindRules(tenantId, today).catch(log('reglas ciegas'));
  const parte = await runPartes(tenantId, now, ctx, settings, out, { shadow, blind: blind ?? { rules: 0, accounts: 0 } });
  return { sent, grouped, parte, emails, held, ...(shadow ? { reason: 'modo sombra' } : {}) };
}

/** Las interrupciones del gestor: Telegram (A1) y correo (A6) por persona; lo retenido se queda para la pasada siguiente. */
async function sendInterruptions(tenantId: string, now: Date, today: string, ctx: RoutingContext, out: TelegramOutbound, max: number, gestor: Pending[]): Promise<{ sent: number; grouped: number; emails: number; held: number }> {
  let sent = 0;
  let grouped = 0;
  let emails = 0;
  let held = 0;
  // G8: lo que podría ser una incidencia de Google espera unos minutos, por si se junta con otras cuentas.
  const fresh = (f: Pending) => commonCauseEligible(f) && now.getTime() - f.firstSeenAt.getTime() < COMMON_CAUSE_HOLD_MINUTES * 60_000;
  const ready = gestor.filter((f) => !fresh(f));
  held += gestor.length - ready.length;
  const done = await deliveredSet(tenantId, ready.map((f) => f.id));
  const tq = new Map<PersonTarget, { r: Recipient; items: Item[] }>();
  const mq = new Map<PersonTarget, { r: Recipient; items: Item[] }>();
  const silenced = new Set<string>();
  for (const f of ready) {
    const res = ownerIfNobody(await ctx.resolve({ kind: f.kind, clientId: f.clientId }));
    if (res.muted) silenced.add(f.id);
    const item: Item = { f, fellBack: res.fellBack, urgent: urgentNow(f), severity: f.severity, exposure: f.exposure === null ? null : Number(f.exposure), firstSeenAt: f.firstSeenAt };
    for (const r of res.recipients) {
      for (const [ch, q] of [['telegram', tq], ['email', mq]] as const) {
        if (!r.channels[ch] || done.has(`${f.id}|${r.target}|${ch}`)) continue;
        const e = q.get(r.target) ?? { r, items: [] };
        e.items.push(item);
        q.set(r.target, e);
      }
    }
  }
  const blocked = new Set<string>();
  const alone = new Set<string>();

  // Telegram (A1). Los urgentes de hoy no cuentan para el tope.
  const sentToday = new Map<string, number>();
  for (const row of await telegramInterruptionsToday(tenantId, today)) if (!urgentNow(row)) sentToday.set(row.target, (sentToday.get(row.target) ?? 0) + 1);
  const lastGroup = await lastGroupedAt(tenantId, 'telegram', now);
  for (const [target, q] of tq) {
    const plan = interruptionPlan(q.items, { sentToday: sentToday.get(target) ?? 0, max, lastGroupAt: lastGroup.get(target) ?? null, now });
    for (const it of plan.send) {
      alone.add(it.f.id);
      const key = deliveryKey(it.f, target, 'telegram');
      const id = await claimOrResume({ tenantId, findingId: it.f.id, target, channel: 'telegram', sort: 'interrupcion', key, day: today, fellBack: it.fellBack });
      if (!id) continue;
      const res = await telegramTo(out, tenantId, q.r, key, alertHtml(it.f), { urgent: it.urgent, buttons: it.f.accountId ? responseButtons(it.f.id) : undefined });
      await markDelivery(id, res.ok, null, { fellBack: res.fellBack });
      sent++;
    }
    if (plan.group.length) {
      const ids: string[] = [];
      for (const it of plan.group) {
        // Se reclama «pendiente» y se marca al encolar: si el proceso cae a mitad, la pasada siguiente lo retoma.
        const id = await claimOrResume({ tenantId, findingId: it.f.id, target, channel: 'telegram', sort: 'agrupado', key: deliveryKey(it.f, target, 'telegram'), day: today, fellBack: it.fellBack });
        if (id) ids.push(id);
      }
      if (ids.length) {
        grouped += ids.length;
        const res = await telegramTo(out, tenantId, q.r, `ads:agrupado:${target}:${today}:${ids[0]}`, groupHtml(plan.group.map((x) => x.f), max), {});
        for (const id of ids) await markDelivery(id, res.ok, null, { fellBack: res.fellBack });
      }
    }
    for (const it of plan.hold) {
      blocked.add(it.f.id);
      held++;
    }
  }

  // Correo (A6): no cuenta para el tope de Telegram; tiene su propia ventana.
  const lastMail = await lastGroupedAt(tenantId, 'email', now);
  const mailsToday = await groupedMailsToday(tenantId, today);
  for (const [target, q] of mq) {
    const plan = mailPlan(q.items, { lastMailAt: lastMail.get(target) ?? null, mailsToday: mailsToday.get(target) ?? 0, now });
    for (const it of plan.single) {
      alone.add(it.f.id);
      const key = deliveryKey(it.f, target, 'email');
      const id = await claimOrResume({ tenantId, findingId: it.f.id, target, channel: 'email', sort: 'interrupcion', key, day: today, fellBack: it.fellBack });
      if (!id) continue;
      const res = await emailTo(tenantId, q.r.email, key, mailSubject(it.f), alertHtml(it.f));
      await markDelivery(id, res.ok, res.error);
      if (res.ok) emails++;
    }
    if (plan.group.length) {
      const ids: string[] = [];
      for (const it of plan.group) {
        const id = await claimOrResume({ tenantId, findingId: it.f.id, target, channel: 'email', sort: 'agrupado', key: deliveryKey(it.f, target, 'email'), day: today, fellBack: it.fellBack });
        if (id) ids.push(id);
      }
      if (ids.length) {
        const fs = rankForCap(plan.group).map((x) => x.f);
        const res = await emailTo(tenantId, q.r.email, `ads:correo:${target}:${ids[0]}`, fs.length === 1 ? mailSubject(fs[0]) : `Google Ads · ${fs.length} avisos`, mailGroupHtml(fs));
        for (const id of ids) await markDelivery(id, res.ok, res.error);
        if (res.ok) emails++;
      }
    }
    for (const it of plan.hold) {
      blocked.add(it.f.id);
      held++;
    }
  }
  // «silencio»: tipo en «Nada» (solo en Hoy). Estado propio para que diga la verdad: no se avisó a nadie.
  for (const f of ready) if (!blocked.has(f.id)) await updateFinding(tenantId, f.id, { notifiedAt: now, notifyState: silenced.has(f.id) ? 'silencio' : alone.has(f.id) ? 'encolado' : 'agrupado' });
  return { sent, grouped, emails, held };
}

/**
 * Reintentos de correo (los de Telegram los hace la cola del núcleo). Los de un correo agrupado se reintentan juntos (un
 * correo por persona). Al quinto fallo, o si la persona ya no existe, va al dueño por Telegram (regla dura). Un hallazgo ya
 * cerrado no se reenvía.
 */
async function retryEmails(tenantId: string, now: Date, ctx: RoutingContext, out: TelegramOutbound): Promise<number> {
  type Entry = { d: Awaited<ReturnType<typeof dueRetries>>[number]; f: Pending };
  const buckets = new Map<string, Entry[]>();
  for (const d of await dueRetries(tenantId, now)) {
    if (!d.findingId || !(await bumpAttempt(d.id))) continue;
    const f = (await listFindings(tenantId, { id: d.findingId }))[0];
    if (!f || (f.status !== 'abierto' && f.status !== 'silenciado')) {
      await skipDelivery(d.id, 'el hallazgo ya está cerrado');
      continue;
    }
    const b = d.sort === 'agrupado' ? `g:${d.target}` : `s:${d.id}`;
    buckets.set(b, [...(buckets.get(b) ?? []), { d, f }]);
  }
  let ok = 0;
  for (const [b, entries] of buckets) {
    const target = entries[0].d.target as PersonTarget;
    const who = personOf(ctx, target);
    const fs = entries.map((e) => e.f);
    const key = b.startsWith('g:') ? `ads:correo:${target}:${entries.map((e) => e.d.id).sort()[0]}:reintento` : entries[0].d.key;
    const res = who?.email ? await emailTo(tenantId, who.email, key, fs.length === 1 ? mailSubject(fs[0]) : `Google Ads · ${fs.length} avisos`, fs.length === 1 ? alertHtml(fs[0]) : mailGroupHtml(fs)) : { ok: false, error: 'el destinatario ya no existe' };
    if (res.ok) ok++;
    // Al quinto intento (o sin destinatario), el grupo entero va al dueño en UN mensaje de Telegram.
    const giveUp = !res.ok && (!who?.email || entries.some((e) => e.d.attempts + 1 >= 5));
    if (giveUp) await out.notifyOwner(tenantId, `${entries[0].d.key}:dueno`, `<i>Iba por correo para ${esc(who?.name ?? 'otra persona')} y no se pudo enviar.</i>\n${fs.length === 1 ? alertHtml(fs[0]) : mailGroupHtml(fs)}`);
    for (const { d } of entries) {
      if (res.ok) await markDelivery(d.id, true);
      else if (giveUp) await skipDelivery(d.id, `correo fallido: ${res.error ?? 'error'}; enviado al dueño por Telegram`, true);
      else await markDelivery(d.id, false, res.error);
    }
  }
  return ok;
}

/** Nombre y correo de un destino ya guardado (el dueño o una ficha). */
function personOf(ctx: RoutingContext, target: PersonTarget): { name: string; email: string | null } | null {
  if (target === 'dueno') return ctx.owner ? { name: ctx.owner.name, email: ctx.owner.email } : null;
  const p = ctx.people.get(target.slice(2));
  return p ? { name: p.name, email: p.email } : null;
}

/**
 * Regla dura también cuando no se pudo leer el equipo (directorio caído o dueño sin configurar): sin ningún destinatario,
 * el aviso va al dueño por notifyOwner (Operaciones lo resuelve por su cuenta), como antes de esta pantalla.
 */
function ownerIfNobody(res: Resolution): Resolution {
  // Un tipo en «Nada» a propósito no cae al dueño: se queda en Hoy (feature/ads-final-avisos2).
  if (res.recipients.length || res.muted) return res;
  return { ...res, fellBack: true, recipients: [{ target: 'dueno', name: 'Dueño', clickupUserId: null, email: null, channels: { telegram: true, email: false } }] };
}

/** Parte de la mañana por persona: a su hora y con solo los tipos que le tocan. Una vez al día por destino y canal. */
async function runPartes(
  tenantId: string,
  now: Date,
  ctx: RoutingContext,
  settings: { alertHours: string; alertDays: string; state: unknown },
  out: TelegramOutbound,
  o: { shadow: boolean; blind: { rules: number; accounts: number } }
): Promise<boolean> {
  const open = (await listFindings(tenantId)).filter((f) => f.status === 'abierto' && f.channel === 'parte' && !f.simulated);
  const ownerR: Recipient = { target: 'dueno', name: ctx.owner?.name ?? 'Dueño', clickupUserId: ctx.owner?.clickupUserId ?? null, email: ctx.owner?.email ?? null, channels: { telegram: true, email: Boolean(ctx.owner?.email) } };
  // R6a: el dueño, siempre (también sin hallazgos y en modo sombra, con el estado de la herramienta).
  const perTarget = new Map<PersonTarget, { r: Recipient; items: typeof open }>([['dueno', { r: ownerR, items: [] }]]);
  let muted = 0;
  if (!o.shadow) {
    // Lo abierto de tipos en «Nada» (también interrupciones): el parte del dueño lo cuenta en una línea.
    muted = (await listFindings(tenantId)).filter((f) => f.status === 'abierto' && !f.simulated && (f.channel === 'parte' || f.channel === 'interrupcion') && isMutedKind(f.kind, ctx.cfg.routes)).length;
    for (const f of open) {
      const res = ownerIfNobody(await ctx.resolve({ kind: f.kind, clientId: f.clientId }));
      if (res.muted) continue;
      for (const r of res.recipients) {
        const e = perTarget.get(r.target) ?? { r, items: [] };
        e.items.push(f);
        perTarget.set(r.target, e);
      }
    }
    // Las personas que quieren el parte también sin nada que decidir.
    const st = (settings.state ?? {}) as { avisosParteVacio?: unknown };
    for (const t of Array.isArray(st.avisosParteVacio) ? st.avisosParteVacio : []) {
      const p = typeof t === 'string' && t.startsWith('p:') ? ctx.people.get(t.slice(2)) : null;
      if (p && !perTarget.has(t as PersonTarget)) perTarget.set(t as PersonTarget, { r: { target: t as PersonTarget, name: p.name, clickupUserId: p.clickupUserId, email: p.email, channels: { telegram: true, email: true } }, items: [] });
    }
  }
  let any = false;
  const hours = parseAlertHours(settings.alertHours);
  for (const [target, { r, items }] of perTarget) {
    // Cuándo: el dueño, al empezar el horario de avisos de la cuenta (Madrid); cada persona, a su hora y en su zona.
    const person = target === 'dueno' ? null : ctx.people.get(target.slice(2));
    const tz = person?.timezone ?? 'Europe/Madrid';
    const local = zonedParts(now, tz);
    const due = person ? parteDue(local, person.workStart, person.workDays) : parteDue(local, `${String(Math.floor(hours.from / 60)).padStart(2, '0')}:${String(hours.from % 60).padStart(2, '0')}`, parseAlertDays(settings.alertDays));
    if (!due) continue;
    const want: Channels = parteChannels(target, ctx.cfg.people);
    const can = { telegram: want.telegram && (target === 'dueno' || Boolean(person?.clickupUserId && person.telegramLinked)), email: want.email && Boolean(r.email) };
    if (!can.telegram && !can.email) continue;
    // Se comprueba antes de calcular nada: el parte sale una vez al día.
    const keys = { telegram: `ads:parte:${target}:${local.date}:telegram`, email: `ads:parte:${target}:${local.date}:email` };
    const todo: ('telegram' | 'email')[] = [];
    for (const ch of ['telegram', 'email'] as const) {
      if (!can[ch]) continue;
      const prev = await deliveryExists(tenantId, keys[ch]);
      // Se retoma un parte que se quedó a medias («pendiente», el proceso cayó) o un correo fallido que toca reintentar.
      if (prev && prev.status !== 'pendiente' && !(prev.status === 'fallido' && prev.attempts < 3 && (!prev.nextAttemptAt || prev.nextAttemptAt <= now))) continue;
      todo.push(ch);
    }
    if (!todo.length) continue;
    const html = await parteHtml(tenantId, now, target, r.name, items, { ...o, muted: target === 'dueno' ? muted : 0, silent: (k) => isMutedKind(k, ctx.cfg.routes) }, local.weekday);
    for (const ch of todo) {
      const key = keys[ch];
      const prev = await deliveryExists(tenantId, key);
      const id = prev?.id ?? (await claimDelivery({ tenantId, findingId: null, target, channel: ch, sort: 'parte', key, day: local.date }));
      if (!id) continue;
      if (prev?.status === 'fallido' && !(await bumpAttempt(prev.id))) continue;
      const res = ch === 'telegram' ? await telegramTo(out, tenantId, { ...r, channels: { telegram: true, email: false } }, key, html, {}) : await emailTo(tenantId, r.email, key, `Google Ads · parte de hoy (${local.date})`, html);
      await markDelivery(id, res.ok, 'error' in res ? res.error : null, { fellBack: 'fellBack' in res ? res.fellBack : false });
      any = true;
    }
  }
  return any;
}

async function parteHtml(tenantId: string, now: Date, target: PersonTarget, name: string, items: FindingListRow[], o: { shadow: boolean; blind: { rules: number; accounts: number }; muted?: number; silent?: (kind: string) => boolean }, weekday: number): Promise<string> {
  const owner = target === 'dueno';
  const cut = morningCut(items.map((f) => ({ id: f.id, severity: f.severity, firstSeenAt: f.firstSeenAt, exposure: f.exposure === null ? null : Number(f.exposure), fyi: Boolean((f.evidence as { fyi?: boolean }).fyi), accountName: f.accountName, title: f.title })));
  // B3 (revisión de la tanda 3): si el estado no se puede calcular, el parte lo dice (nunca sale sin la línea en silencio).
  const status = owner ? await parteStatusLine(tenantId, now).catch(() => STATUS_LINE_FAILED) : null;
  // P1-4: en sombra, la cifra de las últimas 24 h (lo que habría llegado), que invita a abrir Hoy.
  const shadowLine =
    owner && o.shadow
      ? await listFindings(tenantId, { includeClosedDays: 2 })
          .then((rows) => shadowCountsLine(rows.filter((f) => !f.simulated).map((f) => (o.silent?.(f.kind) ? { ...f, channel: 'parte' } : f)), now))
          .catch(() => null)
      : null;
  const url = baseUrl() ? `${baseUrl().replace(/\/+$/, '')}/dashboard/ads` : null;
  // ADS-17-AVISOS: el gasto en búsquedas se trabaja en Términos de su cuenta, no en Hoy: cada línea lleva su enlace.
  const byId = new Map(items.map((f) => [f.id, f]));
  const line = (x: { id: string; accountName: string | null; title: string }) => {
    const f = byId.get(x.id);
    return `• ${esc(x.accountName ?? '')}: ${esc(x.title)}${f ? termLinkSuffix(f) : ''}`;
  };
  const allTerms = items.length > 0 && items.every((f) => termFindingPath(f));
  return [
    `<b>Google Ads · parte de hoy${owner ? '' : ` para ${esc(name)}`}</b>`,
    status ? esc(status) : '',
    owner && weekday === 1 && o.blind.rules ? `⚠️ ${o.blind.rules} regla${o.blind.rules > 1 ? 's llevan' : ' lleva'} más de 7 días sin poder comprobarse en ${o.blind.accounts} cuenta${o.blind.accounts > 1 ? 's' : ''}: mira Google Ads → Ajustes (reglas «sin comprobar»).` : '',
    o.shadow ? '\n<i>Modo sombra: los hallazgos no se envían; están en Google Ads → Hoy.</i>' : '',
    shadowLine ? esc(shadowLine) : '',
    !o.shadow && !items.length ? (o.muted ? '\nNada que decidir en lo que te llega.' : '\nHoy no hay nada que decidir.') : '',
    o.muted ? `${o.muted} hallazgo${o.muted === 1 ? '' : 's'} abierto${o.muted === 1 ? '' : 's'} de tipos que no avisan (Avisos y tareas): solo en Google Ads → Hoy.` : '',
    cut.decisions.length ? `\n<b>Por decidir</b>\n${cut.decisions.map(line).join('\n')}` : '',
    cut.fyi.length ? `\n<b>Para que lo sepas</b>\n${cut.fyi.map(line).join('\n')}` : '',
    cut.below.length ? `\n${cut.below.length} más por debajo del corte.` : '',
    items.length && !allTerms ? `\nResponde en Google Ads → Hoy${url ? `: ${url}` : '.'}` : '',
    allTerms ? '\nSe revisa en Términos de cada cuenta (enlace en cada línea).' : ''
  ]
    .filter(Boolean)
    .join('\n');
}

function mailSubject(f: { kind: string; accountName: string | null }): string {
  return `Google Ads · ${KIND_INFO[f.kind as FindingKind]?.label ?? f.kind}${f.accountName ? `: ${f.accountName}` : ''}`;
}

/** Cuenta con su número de Google Ads, o «Varias cuentas» si es de agencia. */
function accountLabel(f: { accountName: string | null; customerId?: string | null; accountId?: string | null }): string {
  if (!f.accountId && !f.accountName) return 'Varias cuentas';
  const cid = formatCustomerId(f.customerId);
  return `${f.accountName ?? ''}${cid ? ` (${cid})` : ''}`.trim();
}

/**
 * ADS-17-AVISOS: un hallazgo de términos (gasto en búsquedas o lote) se trabaja en Términos de SU cuenta. Devuelve lo que
 * se añade a su línea: el enlace absoluto si hay BASE_URL, o el camino en palabras si no. Vacío si no es de términos.
 */
function termLinkSuffix(f: { kind: string; accountId?: string | null; accountName?: string | null }): string {
  if (!termFindingPath(f)) return '';
  const url = termFindingUrl(baseUrl(), f);
  return url ? ` · Términos: ${url}` : ` · en Google Ads → ${esc(f.accountName ?? 'su cuenta')} → Términos`;
}

/** A3: tipo, cuenta con su número, título, hasta cuatro líneas de evidencia y el enlace directo al hallazgo. */
function alertHtml(f: { id: string; kind: string; title: string; accountName: string | null; customerId?: string | null; accountId?: string | null; evidence: Record<string, unknown> }): string {
  const lines = ((f.evidence as { lines?: string[] }).lines ?? []).slice(0, 4);
  const info = KIND_INFO[f.kind as FindingKind];
  // Los de términos llevan a Términos de su cuenta; el resto, a la pantalla del hallazgo (o a Hoy sin BASE_URL).
  const isTerm = Boolean(termFindingPath(f));
  const url = isTerm ? termFindingUrl(baseUrl(), f) : findingUrl(baseUrl(), f.id);
  const fallback = isTerm ? `Revísalo en Google Ads → ${esc(f.accountName ?? 'su cuenta')} → Términos.` : 'Responde en Google Ads → Hoy.';
  return `<b>Google Ads · ${esc(info?.label ?? f.kind)}</b>\n${esc(accountLabel(f))}: ${esc(f.title)}\n${lines.map((l) => `• ${esc(l)}`).join('\n')}\n${url ? `Ábrelo${isTerm ? ' en Términos' : ''}: ${url}` : fallback}`;
}

function groupHtml(fs: Pending[], max: number): string {
  const url = baseUrl() ? `${baseUrl().replace(/\/+$/, '')}/dashboard/ads` : null;
  const allTerms = fs.length > 0 && fs.every((f) => termFindingPath(f));
  return `<b>Google Ads: ${fs.length} aviso${fs.length > 1 ? 's' : ''} más</b> (tope de ${max} al día alcanzado; van juntos como mucho cada 2 horas)\n${fs
    .slice(0, 10)
    .map((f) => `• ${esc(accountLabel(f))}: ${esc(f.title)}${termLinkSuffix(f)}`)
    .join('\n')}${fs.length > 10 ? `\n…y ${fs.length - 10} más` : ''}\n${allTerms ? 'Cada uno en Términos de su cuenta (enlace en cada línea).' : `Todos en Google Ads → Hoy${url ? `: ${url}` : '.'}`}`;
}

function mailGroupHtml(fs: Pending[]): string {
  return [`<b>Google Ads · ${fs.length} aviso${fs.length > 1 ? 's' : ''}</b>`, ...fs.map((f) => alertHtml(f))].join('\n\n');
}

/** «Enviarme una prueba»: solo al propio usuario, por los canales que tenga. Nunca a otra persona. */
export async function sendSelfTest(tenantId: string, userId: number, now: Date = new Date()): Promise<{ telegram: boolean | null; email: boolean | null; name: string }> {
  const ctx = await routingContext(tenantId);
  const me = await targetOfUser(tenantId, userId, ctx);
  if (!me) throw new Error('sin ficha');
  const person = me.target === 'dueno' ? null : ctx.people.get(me.target.slice(2));
  const r: Recipient = me.target === 'dueno' ? { target: 'dueno', name: ctx.owner?.name ?? me.name, clickupUserId: ctx.owner?.clickupUserId ?? null, email: ctx.owner?.email ?? null, channels: { telegram: Boolean(ctx.owner), email: Boolean(ctx.owner?.email) } } : { target: me.target, name: me.name, clickupUserId: person?.clickupUserId ?? null, email: person?.email ?? null, channels: { telegram: Boolean(person?.clickupUserId && person.telegramLinked), email: Boolean(person?.email) } };
  const stamp = `${now.getTime()}`;
  const html = `<b>Google Ads · aviso de prueba</b>\nAsí te llegarán los avisos de Google Ads que te toquen. No hace falta hacer nada.`;
  const out = telegramOutbound();
  const day = zonedParts(now, 'Europe/Madrid').date;
  let telegram: boolean | null = null;
  let email: boolean | null = null;
  if (r.channels.telegram && out) {
    const key = `ads:prueba:${r.target}:${stamp}:telegram`;
    const id = await claimDelivery({ tenantId, findingId: null, target: r.target, channel: 'telegram', sort: 'prueba', key, day });
    if (r.target === 'dueno') {
      await out.notifyOwner(tenantId, key, html);
      telegram = true;
    } else telegram = Boolean(r.clickupUserId && out.notifyMember && (await out.notifyMember(tenantId, r.clickupUserId, key, html).catch(() => false)));
    if (id) await markDelivery(id, telegram, telegram ? null : 'no se pudo encolar');
  }
  if (r.channels.email) {
    const key = `ads:prueba:${r.target}:${stamp}:email`;
    const id = await claimDelivery({ tenantId, findingId: null, target: r.target, channel: 'email', sort: 'prueba', key, day });
    const res = await emailTo(tenantId, r.email, key, 'Google Ads · aviso de prueba', html);
    email = res.ok;
    if (id) await markDelivery(id, res.ok, res.error);
  }
  return { telegram, email, name: r.name };
}
