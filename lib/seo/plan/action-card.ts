// Tarjeta de Acción (F1, 13 dic 2026; docs/PLAN-TARJETA-ACCION.md): una propuesta del plan de mejora SEO explicada para
// decidir de un vistazo. Pura y sin IA (D4): la receta de la técnica y los datos de la propuesta (impresiones, clics
// posibles, horas, cómo se comprobará). Aplicar crea el encargo en Operaciones (clase «interno»); publicar en la web del
// cliente lo hace una persona aparte.
import type { ActionCard, CardReason } from '@/lib/core/capabilities';
import { plural, whyLine } from '@/lib/seo/plan/rules';
import type { DiscardReason } from '@/lib/seo/plan/plan';

export const SEO_PLAN_TYPE = 'seo.plan_mejora';

export type SeoCardInput = {
  id: string;
  projectId: string;
  title: string;
  description: string;
  urls: string[];
  estHours: number;
  priority: number;
  origin: string;
  evidence: { impressions?: number; gainPerMonth?: number; valor?: number | null; severity?: string; overHours?: boolean; pages?: number; pagesTotal?: number };
  hypothesis: { metric?: string; direction?: 'sube' | 'baja'; magnitudePct?: number; windowDays?: number; verify?: { how?: string } };
  clientName: string | null;
  projectName: string | null;
};

/** El porqué del puesto sin cifras que la tarjeta ya enseña (pura). */
function whyPlain(ev: SeoCardInput['evidence']): string {
  const parts = whyLine({ severity: ev.severity, valor: ev.valor }, 0).split(' · ').slice(0, -1);
  return parts.length ? `${parts.join(' y ').replace(/^./, (c) => c.toUpperCase())}.` : 'Sale de la auditoría de la web y de los datos del proyecto.';
}

const METRIC: Record<string, string> = { clics: 'los clics', impresiones: 'las impresiones', ctr: 'el CTR', posicion: 'la posición' };
const n = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 });

export function seoPlanCard(i: SeoCardInput): ActionCard {
  const ev = i.evidence ?? {};
  const h = i.hypothesis ?? {};
  const missing: string[] = [];
  if (!ev.impressions && !ev.gainPerMonth) missing.push('Sin datos de Search Console de estas páginas: el impacto no se puede estimar.');
  const impact = ev.gainPerMonth
    ? { text: `≈ +${n(ev.gainPerMonth)} clics/mes`, eur: null }
    : ev.impressions
      ? { text: `${n(ev.impressions)} impresiones (90 días)`, eur: null }
      : null;
  const verify =
    h.verify?.how ??
    (h.metric && h.windowDays ? `Se mide a los ${h.windowDays} días: ${METRIC[h.metric] ?? h.metric} ${h.direction === 'baja' ? 'deberían bajar' : 'deberían subir'}${h.magnitudePct ? ` ≈ ${h.magnitudePct} %` : ''}.` : null);
  const more = i.urls.length > 4 ? [`y ${i.urls.length - 4} página${i.urls.length === 5 ? '' : 's'} más`] : [];
  return {
    taskType: SEO_PLAN_TYPE,
    problem: plural(i.title),
    // Auditoría UX (13 dic): dato, sin coletilla; «no cabe este mes» a la vista (es un dato conocido, no una incógnita).
    // Medición en producción (13 dic): la línea de datos se queda en menos de 8 palabras (no es prosa).
    solution: ['Encargo', `${n(i.estHours)} h`, ev.overHours ? 'supera las horas' : null].filter(Boolean).join(' · '),
    impact,
    confidence: { level: i.origin === 'ia' ? 'media' : missing.length ? 'media' : 'alta', ...(missing.length ? { missing } : {}) },
    severity: ev.severity === 'critico' ? 'critico' : ev.severity === 'importante' || i.priority === 1 ? 'alta' : 'normal',
    context: [i.clientName, i.projectName].filter(Boolean).join(' · ') || null,
    explain: {
      // Sin repetir el impacto ni las horas (ya están en la tarjeta): solo la gravedad y si toca un servicio del cliente.
      why: whyPlain(ev),
      steps: i.description ? [i.description] : [],
      verify,
      evidence: [...i.urls.slice(0, 4), ...more].map((s) => plural(s))
    },
    applyLabel: 'Crear el encargo',
    href: `/dashboard/projects/${i.projectId}/plan`,
    // Modelo operativo §6.1: resultado esperado (de la hipótesis del plan) y cómo se mide. Crear el encargo es interno.
    expected: expectedLine(h, ev),
    measure: verify,
    risk: 'bajo'
  };
}

/** «Más clics (≈ +15 %) en 56 días» a partir de la hipótesis; si falta, la ganancia estimada (pura). */
export function expectedLine(h: SeoCardInput['hypothesis'], ev: SeoCardInput['evidence']): string | null {
  if (h.metric) {
    const what = { clics: 'clics', impresiones: 'impresiones', ctr: 'CTR', posicion: 'posición' }[h.metric] ?? h.metric;
    const dir = h.direction === 'baja' ? (h.metric === 'posicion' ? 'Mejor' : 'Menos') : h.metric === 'posicion' ? 'Mejor' : 'Más';
    return `${dir} ${what}${h.magnitudePct ? ` (≈ ${h.direction === 'baja' ? '−' : '+'}${h.magnitudePct} %)` : ''}${h.windowDays ? ` en ${h.windowDays} días` : ''} en estas páginas.`;
  }
  return ev.gainPerMonth ? `≈ +${n(ev.gainPerMonth)} clics al mes en estas páginas.` : null;
}

/** El motivo común de la tarjeta, traducido a los motivos del plan (que actúan: «ya está hecho» vuelve a auditar). */
export function seoDiscardReason(r: CardReason | undefined): DiscardReason | null {
  if (r === 'ya_hecho') return 'ya_hecho';
  if (r === 'ahora_no') return 'no_prioritario';
  if (r === 'no_problema' || r === 'no_encaja' || r === 'dato_mal') return 'no_aplica';
  return null;
}
