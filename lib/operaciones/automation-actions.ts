'use server';

// Acciones del panel de Automatizaciones: guardar, restaurar, vista previa y «Enviarme una prueba».
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/db/drizzle';
import { opsNotifications } from '@/lib/db/schema';
import { getUser } from '@/lib/db/queries';
import { getUserIfAllowed, requirePermission, type Permission } from '@/lib/auth/permissions';
import {
  DEF,
  getAuto,
  invalidateAutomations,
  logAutomationChange,
  OWNER_ONLY_AUTOMATIONS,
  renderTemplate,
  resetAutomation,
  sampleValues,
  saveAutomation,
  validateTemplate,
  type SaveInput
} from '@/lib/operaciones/automations';
import { getOwnerMember } from '@/lib/operaciones/telegram-config';
import { processNotifications } from '@/lib/operaciones/notifications';
import { clampMessage, escapeHtml } from '@/lib/operaciones/telegram';
import { disableWatch, enableWatch } from '@/lib/operaciones/watch';
import { buildStartupText, getLastHeartbeat } from '@/lib/operaciones/startup';
import { jornadaTestPrompt } from '@/lib/operaciones/jornada-bot';
import { publicError } from '@/lib/errors';
import { isInboxOwner } from '@/lib/operaciones/inbox-owner';

type Res<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function requireUser(permission: Permission = 'edit') {
  return requirePermission(permission);
}

const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({
  ok: false,
  error: publicError(e, fallback)
});

const refresh = () => revalidatePath('/dashboard/operaciones/automatizaciones');

export async function saveAutomationAction(key: string, input: SaveInput): Promise<Res> {
  try {
    const user = await requireUser('admin');
    // M3 (agencia autónoma): la confianza de los agentes solo la cambia quien lleva las operaciones.
    if (OWNER_ONLY_AUTOMATIONS.has(key) && !(await isInboxOwner(user))) return { ok: false, error: 'Esta automatización solo la cambia quien lleva las operaciones.' };
    const res = await saveAutomation(user.tenantId, user.id, key, input);
    refresh();
    return res;
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function resetAutomationAction(key: string): Promise<Res> {
  try {
    const user = await requireUser('admin');
    if (OWNER_ONLY_AUTOMATIONS.has(key) && !(await isInboxOwner(user))) return { ok: false, error: 'Esta automatización solo la cambia quien lleva las operaciones.' };
    await resetAutomation(user.tenantId, user.id, key);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo restaurar');
  }
}

// La vigilancia se enciende con su propia lógica (lectura inicial sin avisar); aquí solo se registra el cambio.
export async function setWatchEnabledAction(enabled: boolean): Promise<Res<{ message: string }>> {
  try {
    const user = await requireUser('admin');
    const before = (await getAuto(user.tenantId, 'watch')).enabled;
    let message = 'Vigilancia desactivada.';
    if (enabled) {
      const r = await enableWatch(user.tenantId);
      if (!r.ok) return r;
      message = `Activada. Se han anotado ${r.baseline} tareas abiertas como punto de partida (no avisan).`;
    } else {
      await disableWatch(user.tenantId);
    }
    if (before !== enabled) {
      await logAutomationChange(user.tenantId, user.id, 'watch', 'enabled', before ? 'encendida' : 'apagada', enabled ? 'encendida' : 'apagada');
    }
    invalidateAutomations(user.tenantId);
    refresh();
    return { ok: true, message };
  } catch (e) {
    return fail(e, 'No se pudo cambiar la vigilancia');
  }
}

// Vista previa de un texto con datos de ejemplo (sin guardar nada).
export async function previewTemplateAction(key: string, template: string): Promise<Res<{ html: string }>> {
  try {
    await requireUser('admin');
    const def = DEF.get(key);
    if (!def?.template) return { ok: false, error: 'Sin texto editable' };
    const err = validateTemplate(def, template);
    if (err) return { ok: false, error: err };
    return { ok: true, html: renderTemplate(def, template.trim(), sampleValues(def)) };
  } catch (e) {
    return fail(e, 'No se pudo generar la vista previa');
  }
}

// «Enviarme una prueba»: llega siempre al Telegram del dueño, con el texto (guardado, o el borrador si se envía)
// rellenado con datos de ejemplo y el mismo código de formato que los avisos reales.
export async function sendAutomationTestAction(key: string, draft?: string): Promise<Res<{ message: string }>> {
  try {
    const user = await requireUser('admin');
    const def = DEF.get(key);
    if (!def) return { ok: false, error: 'Automatización desconocida' };
    const owner = await getOwnerMember(user.tenantId);
    if (!owner?.telegramChatId) return { ok: false, error: 'Tu Telegram aún no está vinculado (Telegram → Vincular).' };
    const auto = await getAuto(user.tenantId, key);

    let body: string;
    if (def.template) {
      const tpl = (draft ?? auto.template).trim();
      const err = validateTemplate(def, tpl);
      if (err) return { ok: false, error: err };
      body = renderTemplate(def, tpl, sampleValues(def));
    } else if (key === 'jornada') {
      // Los buenos días reales del dueño, con sus botones (funcionan de verdad: registran tu propia jornada).
      const p = await jornadaTestPrompt(user.tenantId, owner);
      await db.insert(opsNotifications).values({
        tenantId: user.tenantId,
        kind: 'test',
        dedupeKey: `test:automation:${key}:${Date.now()}`,
        forClickupUserId: owner.clickupUserId,
        forName: owner.username,
        payload: {
          text: clampMessage(`🧪 <b>Prueba · ${escapeHtml(def.title)}</b> <i>(los botones registran TU jornada)</i>\n\n${p.text}`),
          testMode: false,
          buttons: p.buttons,
          jwTasks: p.jwTasks
        }
      });
      void processNotifications(user.tenantId);
      return { ok: true, message: 'Prueba en cola: te llegará a Telegram en unos segundos.' };
    } else if (key === 'system_digest') {
      // El parte real de ahora, por el chat de Sistema (o el principal si aún no está listo).
      const { queueSystemDigest } = await import('@/lib/operaciones/system-report');
      await queueSystemDigest(user.tenantId, `sysdigest:test:${Date.now()}`);
      return { ok: true, message: 'Parte en cola: te llegará por el chat de Sistema (o el principal) en unos segundos.' };
    } else if (key === 'startup') {
      body = await buildStartupText(user.tenantId, await getLastHeartbeat(user.tenantId));
    } else if (key === 'reports' || key === 'autopilot') {
      // Datos reales de hoy (el parte de la mañana o la propuesta de autonomía), con sus botones.
      let p: { text: string; buttons: { text: string; data: string }[][] };
      if (key === 'reports') {
        const { buildMorningBrief } = await import('@/lib/operaciones/reports');
        p = await buildMorningBrief(user.tenantId);
      } else {
        const { autonomyProposal } = await import('@/lib/operaciones/autopilot');
        p = (await autonomyProposal(user.tenantId)) ?? {
          text: '🤖 Ningún tipo de propuesta del agente cumple hoy el criterio para subir a autónomo (30+ decisiones en 30 días y 95 % aprobadas tal cual).',
          buttons: []
        };
      }
      await db.insert(opsNotifications).values({
        tenantId: user.tenantId,
        kind: 'test',
        dedupeKey: `test:automation:${key}:${Date.now()}`,
        forClickupUserId: owner.clickupUserId,
        forName: owner.username,
        payload: { text: clampMessage(`🧪 <b>Prueba · ${escapeHtml(def.title)}</b> <i>(datos reales de hoy)</i>\n\n${p.text}`), testMode: false, buttons: p.buttons.length ? p.buttons : undefined }
      });
      void processNotifications(user.tenantId);
      return { ok: true, message: 'Prueba en cola: te llegará a Telegram en unos segundos.' };
    } else {
      const cfg = def.fields.map((f) => `• ${escapeHtml(f.label)}: <b>${escapeHtml(String(auto.cfg[f.key]))}</b>${f.unit ? ` ${escapeHtml(f.unit)}` : ''}`);
      body = [escapeHtml(def.testNote ?? ''), `Estado: <b>${auto.enabled ? 'encendida' : 'apagada'}</b>`, ...cfg].filter(Boolean).join('\n');
    }
    await db.insert(opsNotifications).values({
      tenantId: user.tenantId,
      kind: 'test',
      dedupeKey: `test:automation:${key}:${Date.now()}`,
      forClickupUserId: owner.clickupUserId,
      forName: owner.username,
      payload: { text: clampMessage(`🧪 <b>Prueba · ${escapeHtml(def.title)}</b> <i>(datos de ejemplo)</i>\n\n${body}`), testMode: false }
    });
    void processNotifications(user.tenantId);
    return { ok: true, message: 'Prueba en cola: te llegará a Telegram en unos segundos.' };
  } catch (e) {
    return fail(e, 'No se pudo enviar la prueba');
  }
}
