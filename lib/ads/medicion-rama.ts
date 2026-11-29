// Módulo Google Ads · rama del hallazgo 12 (mejora D9). Sin importaciones: lo usan también los textos puros de
// lib/ads/revision-rules.ts, que corren en el navegador.
//
// El hallazgo 12 «medicion_rota» tiene dos ramas con sentidos opuestos: «cero» (los contactos dejaron de contarse) e
// «inflada» (se cuentan contactos de más). Los textos al cliente, el informe y el diagnóstico tienen que distinguirlas.

/** ¿Es la rama «inflada»? Mira `data.branch` (en la fila guardada, `evidence.data.branch`) y, si no llega, el título. */
export function isInflatedMeasurement(f: { kind: string; title?: string | null; data?: unknown; evidence?: unknown }): boolean {
  if (f.kind !== 'medicion_rota') return false;
  const ev = (f.evidence ?? {}) as { data?: { branch?: unknown } };
  const branch = (f.data as { branch?: unknown } | undefined)?.branch ?? ev.data?.branch;
  if (branch !== undefined && branch !== null) return branch === 'inflada';
  return /medición inflada/i.test(f.title ?? '');
}

/**
 * Mejora N5 (tanda 3): ¿es un aviso de medición sin certeza? Sospecha (con segunda señal pero p por encima de la alarma),
 * alarma sin segunda señal («alarma_sola») o la etiqueta que desaparece de la página (rama «etiqueta»). Los textos al
 * cliente lo dicen como posibilidad. También cualquier hallazgo con confianza «media» (así la vista, que no tiene los
 * datos, y el envío, que sí, dicen lo mismo).
 */
export function isTentativeMeasurement(f: { kind: string; data?: unknown; evidence?: unknown; confidence?: string | null }): boolean {
  if (f.kind !== 'medicion_rota') return false;
  const ev = (f.evidence ?? {}) as { data?: { level?: unknown; branch?: unknown } };
  const d = (f.data as { level?: unknown; branch?: unknown } | undefined) ?? ev.data;
  if (f.confidence === 'media') return true;
  if (!d) return false;
  return d.level === 'sospecha' || d.level === 'alarma_sola' || d.branch === 'etiqueta';
}
