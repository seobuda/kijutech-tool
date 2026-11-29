'use server';

// Google Ads · G7 (lote 5B): aprobar o descartar la propuesta de umbral de un aviso ruidoso, desde Aprendizaje. De
// administración (comprobado en el servidor): es quien hace de sénior. Nunca se cambia un umbral sin esta acción.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { KIND_INFO, type FindingKind } from '@/lib/ads/finding-rules';
import { decideThresholdProposal, UsefulnessError } from '@/lib/ads/usefulness';
import { saveAlertSettings } from '@/lib/ads/settings';
import { num } from '@/lib/ads/format';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };

type AdminUser = Awaited<ReturnType<typeof requirePermission>>;

async function decide(user: AdminUser, kind: string, decision: 'aprobada' | 'descartada', expect: { key: string; to: number }, note: string | null): Promise<Ok<{ message: string }>> {
  const k = String(kind ?? '');
  if (!Object.hasOwn(KIND_INFO, k)) return { ok: false, error: 'Ese aviso no existe.' };
  const key = String(expect?.key ?? '');
  const to = Number(expect?.to);
  if (!key || !Number.isFinite(to)) return { ok: false, error: 'Propuesta no válida: recarga la página.' };
  const by = (user.name || user.email).slice(0, 120);
  const p = await decideThresholdProposal(user.tenantId, k as FindingKind, decision, { key, to }, { id: user.id, name: by }, note ? String(note).trim().slice(0, 500) || null : null, (tk, value) => saveAlertSettings(user.tenantId, { thresholds: { [tk]: value } }, by));
  revalidatePath('/dashboard/ads/aprendizaje');
  revalidatePath('/dashboard/ads/ajustes');
  return {
    ok: true,
    message:
      decision === 'aprobada'
        ? `Umbral cambiado: «${p.label}» pasa de ${num(p.from, 6)} a ${num(p.to, 6)}. La tasa de este aviso vuelve a contar desde hoy.`
        : 'Propuesta descartada: el umbral sigue igual y la tasa de este aviso vuelve a contar desde hoy.'
  };
}

/** Aprueba la propuesta de umbral de un aviso (la que vio la persona: `key` y `to`). */
export async function approveAdsThresholdProposalAction(kind: string, expect: { key: string; to: number }): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('admin');
    return await decide(user, kind, 'aprobada', expect, null);
  } catch (e) {
    return { ok: false, error: e instanceof UsefulnessError ? e.userMessage : publicError(e, 'No se pudo cambiar el umbral') };
  }
}

/** Descarta la propuesta (con un motivo opcional): el umbral no cambia y la tasa vuelve a contar. */
export async function dismissAdsThresholdProposalAction(kind: string, expect: { key: string; to: number }, note?: string | null): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('admin');
    return await decide(user, kind, 'descartada', expect, note ?? null);
  } catch (e) {
    return { ok: false, error: e instanceof UsefulnessError ? e.userMessage : publicError(e, 'No se pudo descartar la propuesta') };
  }
}
