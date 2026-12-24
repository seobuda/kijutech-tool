// Tarjeta de Acción (F1, 13 dic 2026; docs/PLAN-TARJETA-ACCION.md): la propuesta de tarea de un hallazgo de Google Ads
// explicada para decidir de un vistazo. Pura y sin IA (D4): plantilla por tipo de hallazgo y de cuenta (guiaDe) rellenada con
// los datos del caso. Aplicar crea la tarea en ClickUp (clase «interno»): nunca toca la cuenta de Google Ads (D1).
import type { ActionCard } from '@/lib/core/capabilities';
import { guiaDe } from '@/lib/ads/finding-guide';
import { KIND_INFO, type FindingKind } from '@/lib/ads/finding-rules';
import { importeDe, importeTexto } from '@/lib/ads/tareas-v2';
import type { TipoCuenta } from '@/lib/ads/palabras-tipo';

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
  /** Obligatorio a propósito: sin él, una tienda leería «rellena el formulario». */
  accountType: TipoCuenta;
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
  const guide = guiaDe(i.kind, i.accountType);
  const label = KIND_INFO[i.kind as FindingKind]?.label ?? null;
  const conf = i.confidence === 'alta' || i.confidence === 'media' || i.confidence === 'baja' ? i.confidence : 'media';
  // Sin la clave de la causa: en «campaña desbocada» (un día o el mes) no se sabe qué mide y el importe va sin unidad.
  const importe = importeDe(i.kind, '');
  const missing: string[] = [];
  if (i.uncheckedSince) missing.push(`No se ha podido comprobar la cuenta desde el ${i.uncheckedSince.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' })}.`);
  if (conf !== 'alta' && !missing.length) missing.push('La evidencia es parcial: confírmalo en Google Ads antes de dar la tarea por buena.');
  // Auditoría UX (13 dic): la línea de solución es dato, sin coletilla; la garantía («no toca la cuenta») va una vez por
  // sección en la bandeja.
  return {
    taskType: ADS_TASK_TYPE,
    problem: i.title,
    solution: ['Tarea ClickUp', i.listId ? null : 'sin lista', i.assigneeName, i.dueDate ? day(i.dueDate) : null].filter(Boolean).join(' · '),
    impact: i.exposure !== null && i.exposure > 0 ? { text: importeTexto(money(i.exposure, i.currency), importe), eur: i.exposure } : null,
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
        ? `Dejar de arriesgar ${money(i.exposure, i.currency)}${importe === 'gasto_dia' ? '/día' : ''}: el hallazgo desaparece en la siguiente lectura de la cuenta.`
        : 'Que el hallazgo desaparezca en la siguiente lectura de la cuenta.',
    measure: 'La vigilancia vuelve a leer la cuenta cada día y cierra el hallazgo cuando ya no lo detecta.',
    risk: 'bajo'
  };
}

// --- Modelo operativo M1, tanda 2 (13 dic 2026): negativas seguras del lote como tarjeta del piloto de Ads ------------

export const ADS_NEGATIVES_TYPE = 'ads.negativas';

export type NegativesCardInput = {
  batchId: string;
  accountId: string;
  accountName: string | null;
  currency: string | null;
  periodFrom: string;
  periodTo: string;
  proposals: { text: string; matchType: string; motive: string; cost: number; clicks: number }[];
  /** Etiqueta del motivo (term-labels), para no importar textos aquí. */
  motiveLabel: (m: string) => string;
};

const daysBetween = (from: string, to: string) => Math.max(1, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1);
const matchLabel = (m: string) => (m === 'EXACT' ? 'exacta' : 'frase');

/**
 * La tarjeta de las negativas seguras (riesgo R1) pendientes de un lote: aprobar = aprobarlas en el lote; la escritura en
 * Google Ads sigue en Términos con su plan y su confirmación (G2) o se pegan a mano. Riesgo medio: pide la pregunta.
 */
export function adsNegativesCard(i: NegativesCardInput): ActionCard {
  const n = i.proposals.length;
  const cost = i.proposals.reduce((s, p) => s + p.cost, 0);
  const days = daysBetween(i.periodFrom, i.periodTo);
  const month = (cost / days) * 30;
  const motives = [...new Set(i.proposals.map((p) => i.motiveLabel(p.motive)))];
  const first = i.proposals.slice(0, 4).map((p) => `«${p.text}»`).join(', ');
  const href = `/dashboard/ads/cuentas/${i.accountId}/terminos`;
  return {
    taskType: ADS_NEGATIVES_TYPE,
    problem: `${n} búsqueda${n === 1 ? '' : 's'} sin ventas ${n === 1 ? 'ha' : 'han'} gastado ${money(cost, i.currency)} en ${days} días`,
    solution: `Aprobar ${n} negativa${n === 1 ? '' : 's'}: ${first}${n > 4 ? ` y ${n - 4} más` : ''}`,
    impact: { text: `${money(month, i.currency)}/mes sin ventas`, eur: cost / days },
    confidence: { level: 'alta' },
    severity: 'normal',
    context: i.accountName,
    explain: {
      why: `En ${days} días estas búsquedas han costado ${money(cost, i.currency)} sin ninguna conversión, y las reglas las marcan como seguras (${motives.join(', ')}).`,
      steps: [
        'Aprobar estas negativas en el lote de términos.',
        'Aplicarlas en Términos (la herramienta prepara el cambio y lo confirmas) o pegarlas a mano en Google Ads.',
        'A los 14 y 28 días, mirar el gasto en esas búsquedas y las conversiones de la cuenta.'
      ],
      verify: null,
      evidence: i.proposals.slice(0, 12).map((p) => `${p.text} [${matchLabel(p.matchType)}] · ${money(p.cost, i.currency)} · ${p.clicks} clic${p.clicks === 1 ? '' : 's'} · ${i.motiveLabel(p.motive)}`)
    },
    applyLabel: 'Aprobar las negativas',
    href,
    expected: `Unos ${money(month, i.currency)} menos al mes en búsquedas que no venden, sin bajar las conversiones.`,
    measure: 'Gasto en esas búsquedas a 14 y 28 días (debe quedar en 0) y conversiones de la cuenta iguales o mejores.',
    risk: 'medio'
  };
}
