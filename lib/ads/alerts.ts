import 'server-only';

// Módulo Google Ads · avisos (diseño §6.4; investigación 7.3; Avisos y tareas v2, 29 nov 2026). Tarea del planificador
// «ads avisos» (cada 30 s, líder).
//
//  - MODO SOMBRA por defecto (`alerts_enabled` = falso): los hallazgos se guardan y se ven en Hoy, pero NO se envía nada.
//    Lo enciende un administrador en Ajustes. Las cuentas simuladas nunca avisan.
//  - Reparto (Google Ads → Ajustes → Avisos y tareas): cada tipo a quien toque (dueño, gestor de la cuenta o una persona)
//    y por su canal (Telegram, correo o los dos). Sin reparto, todo al dueño por Telegram, como antes. Un aviso sin nadie
//    que lo pueda recibir va al dueño (regla dura).
//  - Telegram solo por la cola de avisos del núcleo (notifyOwner / notifyMember: clave única y reintentos); correo por
//    teamMail (buzón del agente, clave de idempotencia). Nunca directo. Estado por persona y canal en
//    ads_alert_deliveries (clave con el hash de la causa y el episodio).
//  - Interrupciones solo en horario laboral de la cuenta (`alert_hours`, `alert_days`, hora de Madrid). Tope por persona:
//    como mucho `max_interruptions_per_day` por Telegram al día; las demás, juntas en UN mensaje. El correo no cuenta.
//    Los hechos (1-4 y 14) van urgentes: no esperan a «Empiezo» ni a la comida de la persona.
//  - Parte de la mañana POR PERSONA, con solo los tipos que le tocan, a su hora de inicio en su zona (el dueño, al empezar
//    el horario de avisos de la cuenta, como antes): 5 decisiones + 3 «para que lo sepas» y «N más por debajo del corte».
//  - «Nuestra fuente sin datos» (15) va al dueño con el bot de Sistema y no cuenta en el tope.
import { SYSTEM_BOT, teamMail, telegramOutbound, type TelegramOutbound } from '@/lib/core/capabilities';
import { alertPlan, inAlertWindow, KIND_INFO, morningCut, parseAlertDays, parseAlertHours, type FindingKind } from '@/lib/ads/finding-rules';
import { listFindings, pendingInterruptions, updateFinding, type FindingRow } from '@/lib/ads/findings-store';
import { zonedParts } from '@/lib/ads/rules';
import { getSettingsRow } from '@/lib/ads/store';
import { deliveryKey, isUrgentFinding, parteChannels, parteDue, type Channels, type PersonTarget, type Recipient, type Resolution } from '@/lib/ads/avisos-rules';
import { bumpAttempt, claimDelivery, deliveryExists, dueRetries, markDelivery, skipDelivery, telegramSentToday, type DeliveryInsert } from '@/lib/ads/avisos-store';
import { routingContext, targetOfUser, type RoutingContext } from '@/lib/ads/avisos';

export const ADS_ALERTS_TASK = 'ads avisos';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
type Pending = FindingRow & { simulated: boolean | null; accountName: string | null; clientId?: string | null };

/** Envía por Telegram a un destino. Si una persona ya no se puede entregar, va al dueño (regla dura). */
async function telegramTo(out: TelegramOutbound, tenantId: string, r: Recipient, key: string, html: string, opts: { urgent?: boolean; system?: boolean }): Promise<{ ok: boolean; fellBack: boolean }> {
  if (r.target !== 'dueno' && r.clickupUserId && out.notifyMember) {
    const ok = await out.notifyMember(tenantId, r.clickupUserId, key, html, undefined, { urgent: opts.urgent }).catch(() => false);
    if (ok) return { ok: true, fellBack: false };
  }
  if (r.target !== 'dueno') html = `<i>Iba para ${esc(r.name)}, que no lo puede recibir por Telegram.</i>\n${html}`;
  await out.notifyOwner(tenantId, key, html, undefined, opts.system ? { bot: SYSTEM_BOT } : undefined);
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

export async function runAdsAlerts(tenantId: string, now: Date = new Date()): Promise<{ sent: number; grouped: number; parte: boolean; emails?: number; reason?: string }> {
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none') return { sent: 0, grouped: 0, parte: false, reason: 'sin configurar' };
  if (!settings.alertsEnabled) return { sent: 0, grouped: 0, parte: false, reason: 'modo sombra' };
  if (settings.authMode === 'sim') return { sent: 0, grouped: 0, parte: false, reason: 'modo simulado: nunca avisa' };
  const out = telegramOutbound();
  if (!out) return { sent: 0, grouped: 0, parte: false, reason: 'sin salida de Telegram' };
  const madrid = zonedParts(now, 'Europe/Madrid');
  const today = madrid.date;
  const ctx = await routingContext(tenantId);
  let sent = 0;
  let grouped = 0;
  let emails = 0;

  if (inAlertWindow(madrid, settings.alertHours, settings.alertDays)) {
    const pending = (await pendingInterruptions(tenantId)).filter((f) => !f.simulated) as Pending[];
    const all = await listFindings(tenantId);
    const clientOf = new Map(all.map((f) => [f.id, f.clientId]));
    const tech = pending.filter((f) => f.recipient === 'tecnico');
    const gestor = pending.filter((f) => f.recipient !== 'tecnico');

    // Técnicos: una causa = un aviso. Si cae la MCC entera (agencia), las cuentas sin datos son esa misma causa: no avisan
    // por separado. Varias a la vez van en un solo mensaje (revisor, 28 nov).
    const agencyDown = all.some((f) => f.causeKey === 'fuente:mcc' && f.status === 'abierto');
    const techSend = agencyDown ? tech.filter((f) => f.causeKey === 'fuente:mcc') : tech;
    const techSkip = tech.filter((f) => !techSend.includes(f));
    if (techSend.length) {
      const res = ownerIfNobody(await ctx.resolve({ kind: 'fuente_sin_datos', clientId: null }));
      const html =
        techSend.length === 1
          ? alertHtml(techSend[0])
          : `<b>Google Ads · ${techSend.length} cuentas sin datos al día</b>\n${techSend.slice(0, 15).map((f) => `• ${esc(f.accountName ?? '')}: ${esc(f.title)}`).join('\n')}${techSend.length > 15 ? `\n…y ${techSend.length - 15} más` : ''}\nMientras tanto sus reglas dicen «no comprobado». Detalle en Google Ads → Hoy.`;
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

    // Del gestor: cada hallazgo a sus destinatarios. Telegram con el tope por persona; correo, uno por hallazgo.
    const queue = new Map<PersonTarget, { r: Recipient; items: { f: Pending; fellBack: boolean }[] }>();
    const mails: { f: Pending; r: Recipient; fellBack: boolean }[] = [];
    for (const f of gestor) {
      const res = ownerIfNobody(await ctx.resolve({ kind: f.kind, clientId: clientOf.get(f.id) ?? null }));
      for (const r of res.recipients) {
        if (r.channels.telegram) {
          const q = queue.get(r.target) ?? { r, items: [] };
          q.items.push({ f, fellBack: res.fellBack });
          queue.set(r.target, q);
        }
        if (r.channels.email) mails.push({ f, r, fellBack: res.fellBack });
      }
    }
    const sentToday = await telegramSentToday(tenantId, today);
    const alone = new Set<string>();
    for (const [target, q] of queue) {
      const plan = alertPlan(q.items, sentToday.get(target) ?? 0, settings.maxInterruptionsPerDay);
      for (const { f, fellBack } of plan.send) {
        alone.add(f.id);
        const key = deliveryKey(f, target, 'telegram');
        const id = await claimOrResume({ tenantId, findingId: f.id, target, channel: 'telegram', sort: 'interrupcion', key, day: today, fellBack });
        if (!id) continue;
        const res = await telegramTo(out, tenantId, q.r, key, alertHtml(f), { urgent: isUrgentFinding(f) });
        await markDelivery(id, res.ok, null, { fellBack: res.fellBack });
        sent++;
      }
      if (plan.group.length) {
        const ids: string[] = [];
        for (const { f, fellBack } of plan.group) {
          // Se reclama «pendiente» y se marca al encolar: si el proceso cae a mitad, la pasada siguiente lo retoma.
          const id = await claimOrResume({ tenantId, findingId: f.id, target, channel: 'telegram', sort: 'agrupado', key: deliveryKey(f, target, 'telegram'), day: today, fellBack });
          if (id) ids.push(id);
        }
        if (ids.length) {
          grouped += ids.length;
          const items = plan.group;
          const html = `<b>Google Ads: ${items.length} aviso${items.length > 1 ? 's' : ''} más hoy</b> (tope de ${settings.maxInterruptionsPerDay} al día alcanzado)\n${items
            .slice(0, 10)
            .map(({ f }) => `• ${esc(f.accountName ?? '')}: ${esc(f.title)}`)
            .join('\n')}${items.length > 10 ? `\n…y ${items.length - 10} más` : ''}\nTodos en Google Ads → Hoy.`;
          const res = await telegramTo(out, tenantId, q.r, `ads:agrupado:${target}:${today}:${ids[0]}`, html, {});
          for (const id of ids) await markDelivery(id, res.ok, null, { fellBack: res.fellBack });
        }
      }
    }
    for (const { f, r, fellBack } of mails) {
      alone.add(f.id);
      const key = deliveryKey(f, r.target, 'email');
      const id = await claimOrResume({ tenantId, findingId: f.id, target: r.target, channel: 'email', sort: 'interrupcion', key, day: today, fellBack });
      if (!id) continue;
      const res = await emailTo(tenantId, r.email, key, mailSubject(f), alertHtml(f));
      await markDelivery(id, res.ok, res.error);
      if (res.ok) emails++;
    }
    for (const f of gestor) await updateFinding(tenantId, f.id, { notifiedAt: now, notifyState: alone.has(f.id) ? 'encolado' : 'agrupado' });
  }

  // Reintentos de correo (los de Telegram los hace la cola del núcleo). Al quinto fallo, o si el destinatario ya no
  // existe, el aviso va al dueño por Telegram (regla dura: nunca se pierde). Un hallazgo ya cerrado no se reenvía.
  for (const d of await dueRetries(tenantId, now)) {
    if (!d.findingId || !(await bumpAttempt(d.id))) continue;
    const f = (await listFindings(tenantId, { id: d.findingId }))[0];
    if (!f || (f.status !== 'abierto' && f.status !== 'silenciado')) {
      await skipDelivery(d.id, 'el hallazgo ya está cerrado');
      continue;
    }
    const r = await recipientFor(ctx, d.target as PersonTarget, f);
    const res = r ? await emailTo(tenantId, r.email, d.key, mailSubject(f), alertHtml(f)) : { ok: false, error: 'el destinatario ya no existe' };
    if (res.ok) {
      await markDelivery(d.id, true);
      continue;
    }
    if (!r || d.attempts + 1 >= 5) {
      await out.notifyOwner(tenantId, `${d.key}:dueno`, `<i>Iba por correo para ${esc(r?.name ?? 'otra persona')} y no se pudo enviar.</i>
${alertHtml(f)}`);
      await skipDelivery(d.id, `correo fallido: ${res.error ?? 'error'}; enviado al dueño por Telegram`, true);
    } else await markDelivery(d.id, false, res.error);
  }

  const parte = await runPartes(tenantId, now, ctx, settings, out);
  return { sent, grouped, parte, emails };
}

/**
 * Regla dura también cuando no se pudo leer el equipo (directorio caído o dueño sin configurar): sin ningún destinatario,
 * el aviso va al dueño por notifyOwner (Operaciones lo resuelve por su cuenta), como antes de esta pantalla.
 */
function ownerIfNobody(res: Resolution): Resolution {
  if (res.recipients.length) return res;
  return { ...res, fellBack: true, recipients: [{ target: 'dueno', name: 'Dueño', clickupUserId: null, email: null, channels: { telegram: true, email: false } }] };
}

/** El destinatario de un destino ya guardado (para reintentar un correo). */
async function recipientFor(ctx: RoutingContext, target: PersonTarget, f: { kind: string; clientId: string | null }): Promise<Recipient | null> {
  const res = await ctx.resolve(f);
  return res.recipients.find((r) => r.target === target) ?? null;
}

/** Parte de la mañana por persona: a su hora y con solo los tipos que le tocan. Una vez al día por destino y canal. */
async function runPartes(tenantId: string, now: Date, ctx: RoutingContext, settings: { alertHours: string; alertDays: string }, out: TelegramOutbound): Promise<boolean> {
  const open = (await listFindings(tenantId)).filter((f) => f.status === 'abierto' && f.channel === 'parte' && !f.simulated);
  if (!open.length) return false;
  // Destinatarios de cada hallazgo del parte.
  const perTarget = new Map<PersonTarget, { r: Recipient; items: typeof open }>();
  for (const f of open) {
    const res = ownerIfNobody(await ctx.resolve({ kind: f.kind, clientId: f.clientId }));
    for (const r of res.recipients) {
      const e = perTarget.get(r.target) ?? { r, items: [] };
      e.items.push(f);
      perTarget.set(r.target, e);
    }
  }
  let any = false;
  for (const [target, { r, items }] of perTarget) {
    // Cuándo: el dueño, al empezar el horario de avisos de la cuenta (Madrid); cada persona, a su hora y en su zona.
    const person = target === 'dueno' ? null : ctx.people.get(target.slice(2));
    const tz = person?.timezone ?? 'Europe/Madrid';
    const local = zonedParts(now, tz);
    const due = person ? parteDue(local, person.workStart, person.workDays) : parteDue(local, `${String(Math.floor(parseAlertHours(settings.alertHours).from / 60)).padStart(2, '0')}:${String(parseAlertHours(settings.alertHours).from % 60).padStart(2, '0')}`, parseAlertDays(settings.alertDays));
    if (!due) continue;
    const want: Channels = parteChannels(target, ctx.cfg.people);
    const can = { telegram: want.telegram && (target === 'dueno' || Boolean(person?.clickupUserId && person.telegramLinked)), email: want.email && Boolean(r.email) };
    if (!can.telegram && !can.email) continue;
    const cut = morningCut(items.map((f) => ({ id: f.id, severity: f.severity, firstSeenAt: f.firstSeenAt, exposure: f.exposure === null ? null : Number(f.exposure), fyi: Boolean((f.evidence as { fyi?: boolean }).fyi), accountName: f.accountName, title: f.title })));
    const line = (f: { accountName: string | null; title: string }) => `• ${esc(f.accountName ?? '')}: ${esc(f.title)}`;
    const html = [
      `<b>Google Ads · parte de hoy${target === 'dueno' ? '' : ` para ${esc(r.name)}`}</b>`,
      cut.decisions.length ? `\n<b>Por decidir</b>\n${cut.decisions.map(line).join('\n')}` : '',
      cut.fyi.length ? `\n<b>Para que lo sepas</b>\n${cut.fyi.map(line).join('\n')}` : '',
      cut.below.length ? `\n${cut.below.length} más por debajo del corte.` : '',
      '\nResponde en Google Ads → Hoy.'
    ]
      .filter(Boolean)
      .join('\n');
    for (const ch of ['telegram', 'email'] as const) {
      if (!can[ch]) continue;
      const key = `ads:parte:${target}:${local.date}:${ch}`;
      const prev = await deliveryExists(tenantId, key);
      // Se retoma un parte que se quedó a medias («pendiente», el proceso cayó) o un correo fallido que toca reintentar.
      if (prev && prev.status !== 'pendiente' && !(prev.status === 'fallido' && prev.attempts < 3 && (!prev.nextAttemptAt || prev.nextAttemptAt <= now))) continue;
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

function mailSubject(f: { kind: string; accountName: string | null }): string {
  return `Google Ads · ${KIND_INFO[f.kind as FindingKind]?.label ?? f.kind}${f.accountName ? `: ${f.accountName}` : ''}`;
}

function alertHtml(f: { kind: string; title: string; accountName: string | null; evidence: Record<string, unknown> }): string {
  const lines = ((f.evidence as { lines?: string[] }).lines ?? []).slice(0, 4);
  const info = KIND_INFO[f.kind as FindingKind];
  return `<b>Google Ads · ${esc(info?.label ?? f.kind)}</b>\n${esc(f.accountName ?? '')}: ${esc(f.title)}\n${lines.map((l) => `• ${esc(l)}`).join('\n')}\nResponde en Google Ads → Hoy.`;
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
