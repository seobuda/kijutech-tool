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
