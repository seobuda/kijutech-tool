// Módulo Google Ads · U29 (tanda 6): los umbrales de Ajustes agrupados por familia de regla. Sin más importaciones que
// thresholds.ts (que tampoco tiene ninguna): lo usa la pantalla del navegador.
import { THRESHOLD_LIMITS, type Thresholds } from '@/lib/ads/thresholds';

/** Familias de umbrales por el principio de su clave (en el orden del catálogo de reglas); lo que no encaja, «Otros». */
const FAMILY_RULES: { key: string; label: string; re: RegExp }[] = [
  { key: 'parada', label: 'Campaña parada o gasto desbocado', re: /^(parada|caida|desbocada)/ },
  { key: 'ritmo', label: 'Ritmo del gasto y presupuesto agotado', re: /^(ritmo|agotado)/ },
  { key: 'medicion', label: 'Medición de conversiones', re: /^medicion/ },
  { key: 'leads', label: 'Leads, conciliación con el CRM y llamadas', re: /^(leads|conciliacion|llamadas)/ },
  { key: 'otras', label: 'Rechazos, pausas, cambios ajenos, lanzamiento y cierres', re: /^(sueloMoneda|rechazo|pausado|cambio|lanzamiento|cierre)/ },
  { key: 'terminos', label: 'Términos de búsqueda', re: /^terminos/ },
  { key: 'auditoria', label: 'Auditoría de entrada y ficha', re: /^(audit|ficha)/ },
  { key: 'plan', label: 'Planificación y aprendizaje', re: /^(plan|eval)/ },
  { key: 'diag', label: 'Diagnóstico de caídas de leads', re: /^diag/ }
];

/** Cada umbral en una sola familia; ninguno se queda fuera (lo nuevo sin familia cae en «Otros»). */
export function thresholdFamilies(): { key: string; label: string; keys: (keyof Thresholds)[] }[] {
  const all = Object.keys(THRESHOLD_LIMITS) as (keyof Thresholds)[];
  const used = new Set<string>();
  const out = FAMILY_RULES.map((f) => {
    const keys = all.filter((k) => !used.has(k) && f.re.test(k));
    keys.forEach((k) => used.add(k));
    return { key: f.key, label: f.label, keys };
  });
  const rest = all.filter((k) => !used.has(k));
  return [...out, { key: 'resto', label: 'Otros', keys: rest }].filter((f) => f.keys.length > 0);
}
