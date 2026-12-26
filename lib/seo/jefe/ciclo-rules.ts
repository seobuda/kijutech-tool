// SEO · Jefe SEO: fechas del plan de servicio (en qué trimestre cae un día y qué lunes empieza la estrategia siguiente). PURO.
// La estrategia la reparte lib/seo/estrategia/propuesta-rules.ts, que da preferencia a los frentes del plan aprobado.
const DAY = 86_400_000;
const utcDay = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);

/** Trimestre del plan (1, 2, …) en el que cae una fecha. Antes del inicio del plan, el 1. */
export function quarterAt(planStartsOn: string, date: Date): number {
  const s = utcDay(planStartsOn);
  const months = (date.getUTCFullYear() - s.getUTCFullYear()) * 12 + (date.getUTCMonth() - s.getUTCMonth()) - (date.getUTCDate() < s.getUTCDate() ? 1 : 0);
  return Math.max(1, Math.floor(Math.max(0, months) / 3) + 1);
}

/** Lunes en que empezaría el ciclo siguiente: el de después del final del activo o, sin ciclo activo, el de esta semana (o el próximo si hoy ya no es lunes). */
export function nextCycleStart(now: Date, activeEndsOn: string | null): Date {
  const base = activeEndsOn ? new Date(utcDay(activeEndsOn).getTime() + DAY) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dow = (base.getUTCDay() + 6) % 7; // 0 = lunes
  return dow === 0 ? base : new Date(base.getTime() + (7 - dow) * DAY);
}
