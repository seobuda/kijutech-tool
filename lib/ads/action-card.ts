// Tarjeta de Acción (F1, 13 dic 2026; docs/PLAN-TARJETA-ACCION.md): la propuesta de tarea de un hallazgo de Google Ads
// explicada para decidir de un vistazo. Pura y sin IA (D4): plantilla por tipo de hallazgo (FINDING_GUIDE) rellenada con
// los datos del caso. Aplicar crea la tarea en ClickUp (clase «interno»): nunca toca la cuenta de Google Ads (D1).
import type { ActionCard } from '@/lib/core/capabilities';
import { FINDING_GUIDE } from '@/lib/ads/finding-guide';
import { KIND_INFO, type FindingKind } from '@/lib/ads/finding-rules';

export const ADS_TASK_TYPE = 'ads.tarea';

export type AdsCardInput = {
  proposalId: string;
  findingId: string;
  title: string;
  kind: string;
  severity: string;
  channel: string;
  confidence: string | null;
  exposure: number | null;
  currency: string | null;
  lines: string[];
  uncheckedSince: Date | null;
  clientName: string | null;
  accountName: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  failedMessage: string | null;
  /** Lista de ClickUp de la tarea (null: el cliente no tiene lista habitual y hay que elegirla en Hoy). */
  listId: string | null;
};

const money = (n: number, cur: string | null) => n.toLocaleString('es-ES', { style: 'currency', currency: cur || 'EUR', maximumFractionDigits: 0 });
const day = (d: string) => {
  const [y, m, dd] = d.split('-').map(Number);
  return y && m && dd ? new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : d;
};

export function adsTaskCard(i: AdsCardInput): ActionCard {
  const guide = FINDING_GUIDE[i.kind as FindingKind];
  const label = KIND_INFO[i.kind as FindingKind]?.label ?? null;
  const conf = i.confidence === 'alta' || i.confidence === 'media' || i.confidence === 'baja' ? i.confidence : 'media';
  const missing: string[] = [];
  if (i.uncheckedSince) missing.push(`No se ha podido comprobar la cuenta desde el ${i.uncheckedSince.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' })}.`);
  if (conf !== 'alta' && !missing.length) missing.push('La evidencia es parcial: confírmalo en Google Ads antes de dar la tarea por buena.');
  // Auditoría UX (13 dic): la línea de solución es dato, sin coletilla; la garantía («no toca la cuenta») va una vez por
  // sección en la bandeja.
  return {
    taskType: ADS_TASK_TYPE,
    problem: i.title,
    solution: ['Tarea ClickUp', i.listId ? null : 'sin lista', i.assigneeName, i.dueDate ? day(i.dueDate) : null].filter(Boolean).join(' · '),
    impact: i.exposure !== null && i.exposure > 0 ? { text: `${money(i.exposure, i.currency)}/día en riesgo`, eur: i.exposure } : null,
    confidence: {
      level: i.uncheckedSince ? 'baja' : conf,
      ...(missing.length ? { missing } : {}),
      ...(i.uncheckedSince ? { short: `Sin comprobar · ${i.uncheckedSince.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' })}` } : {})
    },
    severity: i.channel === 'interrupcion' || i.severity === 'alta' ? 'critico' : i.severity === 'media' ? 'alta' : 'normal',
    context: [i.clientName, i.accountName].filter(Boolean).join(' · ') || null,
    explain: {
      why: guide?.why ?? (label ? `${label}.` : 'Hallazgo de la vigilancia de la cuenta.'),
      steps: guide?.steps ?? [],
      verify: 'Se comprueba solo: el hallazgo se cierra cuando la siguiente lectura de la cuenta ya no lo detecta.',
      evidence: [...(i.failedMessage ? [`Último intento: ${i.failedMessage}`] : []), ...i.lines].slice(0, 6)
    },
    applyLabel: !i.listId ? 'Elegir lista' : i.failedMessage ? 'Reintentar la tarea' : 'Crear la tarea',
    applyHref: i.listId ? null : '/dashboard/ads#tareas',
    href: `/dashboard/ads/hallazgos/${i.findingId}`,
    // Modelo operativo §6.1: resultado esperado y cómo se mide. Crear la tarea no toca la cuenta: riesgo bajo.
    expected:
      i.exposure !== null && i.exposure > 0
        ? `Dejar de arriesgar ${money(i.exposure, i.currency)}/día: el hallazgo desaparece en la siguiente lectura de la cuenta.`
        : 'Que el hallazgo desaparezca en la siguiente lectura de la cuenta.',
    measure: 'La vigilancia vuelve a leer la cuenta cada día y cierra el hallazgo cuando ya no lo detecta.',
    risk: 'bajo'
  };
}
