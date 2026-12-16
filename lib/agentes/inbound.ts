import 'server-only';
import { reportError } from '@/lib/core/errors';

// Conversación con el agente principal por Telegram y por correo (13 nov 2026). Llega por el registro del núcleo
// (dispatchInbound): el bot de Operaciones entrega aquí los mensajes libres y los audios del dueño, y el buzón del agente
// los correos autenticados del dueño.
//   - Audio → transcripción (OpenAI) → el agente → respuesta escrita y, si le hablaste con audio o pides «audio», también
//     en voz (nota de voz de Telegram).
//   - Un mensaje cada vez por conversación (si mandas dos seguidos, el segundo espera al primero).
//   - Cada 20 mensajes se actualiza el resumen de la conversación (contexto corto y barato).
// Fase 1: solo el dueño. El equipo podrá hablar con agentes con herramientas limitadas más adelante.
import { emailOutbound, telegramOutbound, type InboundMessage, type OutboundButton, type ToolContext } from '@/lib/core/capabilities';
import { addMessage, countMessages, departmentByBot, getAgent, getOrCreateConversation, principalAgent, recentMessages, setSummary } from '@/lib/agentes/store';
import { runAgent, summarize, type HistoryItem } from '@/lib/agentes/engine';
import { learningContext } from '@/lib/agentes/learning/context';
import { withLearning } from '@/lib/agentes/learning/rules';
import { speak, speakableText, transcribe } from '@/lib/agentes/voice';
import { handleTeamInbound } from '@/lib/agentes/team';

const chains = new Map<string, Promise<unknown>>();
/** «/jefe ¿cómo hago…?» (también con audio: «/jefe» sin texto y el audio con la duda). */
export const TEST_AS_TEAM_RE = /^\/jefe(?:@\w+)?(?:\s+([\s\S]*))?$/i;
const VOICE_REQUEST_RE = /\b(resp[oó]ndeme|contesta(me)?|d[ií]melo)\b.{0,30}\b(audio|voz|nota de voz)\b|\ben (audio|voz)\b/i;
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * A quién va el mensaje: por el bot de un departamento (organigrama, 20 nov 2026), a su jefe; si no, al principal.
 * Si el departamento no tiene jefe activo, contesta el principal (por el mismo chat), para que nada quede sin respuesta.
 */
async function targetAgent(m: InboundMessage) {
  if (m.bot) {
    const dept = await departmentByBot(m.tenantId, m.bot);
    const head = dept?.headAgentKey ? await getAgent(m.tenantId, dept.headAgentKey) : null;
    if (head?.active) return head;
  }
  return principalAgent(m.tenantId);
}

export async function handleInbound(m: InboundMessage): Promise<boolean> {
  // El equipo (20 nov 2026): sus dudas van al jefe de Operaciones, si está encendido; si no, se ignoran como antes.
  if (!m.isOwner) return handleTeamInbound(m);
  // «/jefe <duda>»: Enric prueba al jefe de Operaciones como si fuera alguien del equipo, desde su propio chat y aunque
  // el jefe esté apagado para el equipo. Le llegan a la vez la respuesta con sus botones y las aprobaciones o escaladas.
  const asTeam = m.text.match(TEST_AS_TEAM_RE);
  if (asTeam && m.channel === 'telegram' && !m.bot) {
    // ownerTest (BRAIN-ENTREGA-01): solo aquí se habilita el atajo «¿Qué hago ahora?» (F2). El ID de ClickUp del dueño viaja
    // tal cual lo puso el canal y la herramienta lo coteja con el del dueño del token.
    return handleTeamInbound({ ...m, isOwner: false, peerName: 'Enric (prueba)', text: asTeam[1] }, { force: true, ownerTest: true });
  }
  const agent = await targetAgent(m);
  if (!agent) return false;
  const key = `${m.tenantId}:${m.channel}:${m.bot ?? ''}:${m.peer}`;
  const prev = chains.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => converse(m, agent));
  chains.set(key, next);
  void next
    .catch((e) => console.error('[agente] conversación:', e instanceof Error ? e.message : e))
    .finally(() => {
      if (chains.get(key) === next) chains.delete(key);
    });
  // No se espera: el webhook de Telegram responde al momento (si tardara, Telegram reenviaría el mensaje y el agente
  // contestaría dos veces). El servidor es un proceso permanente y el trabajo sigue en segundo plano.
  return true;
}

async function converse(m: InboundMessage, agent: NonNullable<Awaited<ReturnType<typeof principalAgent>>>): Promise<void> {
  const base = m.channel === 'telegram' ? telegramOutbound() : null;
  // Se contesta por el mismo bot por el que llegó (el del departamento, o el principal).
  const o = { bot: m.bot ?? null };
  const tgOut = base
    ? {
        sendText: (t: string, c: string, h: string, b?: OutboundButton[][]) => base.sendText(t, c, h, b, o),
        sendTyping: (t: string, c: string, a: 'typing' | 'record_voice') => base.sendTyping(t, c, a, o),
        sendVoice: (t: string, c: string, ogg: Uint8Array) => base.sendVoice(t, c, ogg, undefined, o)
      }
    : null;
  const say = async (html: string) => {
    if (tgOut) await tgOut.sendText(m.tenantId, m.peer, html);
  };
  if (tgOut) await tgOut.sendTyping(m.tenantId, m.peer, m.audio ? 'record_voice' : 'typing');

  let text = m.text.trim();
  let transcript: string | null = null;
  if (m.audio) {
    const t = await transcribe(m.tenantId, m.audio);
    if (!t.ok) {
      reportError({ message: t.error, source: 'agentes', area: 'voz transcripción', tenantId: m.tenantId, actor: m.peerName, channel: m.channel, userMessage: t.error, context: { segundos: m.audio.seconds, bytes: m.audio.data.byteLength, tipo: m.audio.mimeType } });
      return void (await say(`🎙 ${escape(t.error)}`));
    }
    transcript = t.text;
    if (!t.text.trim() && !text) return void (await say('🎙 No he entendido nada en el audio. ¿Me lo repites o me lo escribes?'));
    text = [text, t.text].filter(Boolean).join('\n');
  }
  if (!text) return;

  const conv = await getOrCreateConversation(m.tenantId, agent.id, m.channel, m.peer, m.peerName);
  const history: HistoryItem[] = (await recentMessages(conv.id, 16)).map((x) => ({ role: x.role as 'user' | 'assistant', content: x.content }));
  await addMessage({ tenantId: m.tenantId, conversationId: conv.id, role: 'user', content: text, audio: m.audio ? { seconds: m.audio.seconds, transcript } : null });

  const ctx: ToolContext = { tenantId: m.tenantId, agentKey: agent.key, channel: m.channel, conversationId: conv.id, actor: { name: m.peerName, isOwner: true, clickupUserId: m.clickupUserId } };
  if (tgOut) await tgOut.sendTyping(m.tenantId, m.peer, 'typing');
  // Si la respuesta se va a escuchar, el agente lo sabe (va en el turno, no en las instrucciones fijas: así no rompe la caché).
  const wantsVoice = m.channel === 'telegram' && (Boolean(m.audio) || VOICE_REQUEST_RE.test(text));
  const userText = wantsVoice
    ? `${text}\n\n[Nota del sistema: tu respuesta se enviará por escrito y también como nota de voz. Escribe como hablarías: frases naturales y cortas, sin emojis, sin listas largas ni símbolos; si hay datos, los esenciales.]`
    : text;
  // Agencia, fase 3: lo aprendido (reglas, procedimientos y memoria aprobados) entra por extraSystem; apagado, nada.
  const learned = await learningContext(m.tenantId, agent, text);
  const run = await runAgent({ tenantId: m.tenantId, agent, ctx, userText, history, summary: conv.summary, extraSystem: withLearning(undefined, learned) });
  await addMessage({ tenantId: m.tenantId, conversationId: conv.id, role: 'assistant', content: run.text, toolCalls: run.toolCalls.length ? run.toolCalls : null, costUsd: run.costUsd });

  if (m.channel === 'email') {
    const out = emailOutbound();
    if (out && m.email) {
      await out.reply(m.tenantId, { to: m.peer, subject: m.email.subject, text: run.text, inReplyTo: m.email.messageId, references: m.email.references, key: `agt:mail:${m.email.messageId ?? conv.id}:${Date.now()}` });
    }
  } else if (tgOut) {
    const heard = transcript ? `<i>🎙 «${escape(transcript.length > 220 ? `${transcript.slice(0, 220)}…` : transcript)}»</i>\n\n` : '';
    // Las propuestas (con sus botones) van en el mismo mensaje que la respuesta: un solo mensaje por cosa.
    // Si son varias o no caben (límite de Telegram), la respuesta va primero y cada propuesta en su mensaje.
    const [first, ...rest] = run.cards;
    const joined = first ? `${heard}${run.text}\n\n${first.html}` : '';
    if (first && joined.length <= 3900) {
      await tgOut.sendText(m.tenantId, m.peer, joined, first.buttons);
    } else {
      await tgOut.sendText(m.tenantId, m.peer, `${heard}${run.text}`);
      if (first) await tgOut.sendText(m.tenantId, m.peer, first.html, first.buttons);
    }
    for (const c of rest) await tgOut.sendText(m.tenantId, m.peer, c.html, c.buttons);
    if (wantsVoice && !run.error) {
      await tgOut.sendTyping(m.tenantId, m.peer, 'record_voice');
      const v = await speak(m.tenantId, speakableText(run.text), agent.voice);
      if (v.ok) await tgOut.sendVoice(m.tenantId, m.peer, v.ogg);
    }
  }

  // Resumen cada 20 mensajes: lo anterior a los últimos 16 queda resumido.
  const total = await countMessages(conv.id);
  if (total >= 36 && total % 20 < 2) {
    const older = (await recentMessages(conv.id, 36)).slice(0, -16).map((x) => ({ role: x.role as 'user' | 'assistant', content: x.content }));
    const s = await summarize(m.tenantId, agent, conv.summary, older);
    if (s) await setSummary(conv.id, s);
  }
}

/** Para las pruebas: espera a que terminen las conversaciones en curso. */
export async function waitIdle(): Promise<void> {
  await Promise.all([...chains.values()].map((p) => p.catch(() => undefined)));
}
