// Módulo Google Ads · paso 6: calendario que consulta el diagnóstico (sin base de datos ni red; lo usan también las
// pantallas). Tres piezas:
//  - GOO-04: cambios de la plataforma fechados (investigación 9.5). Los que añade el equipo van en ads_diag_events.
//  - Periodos especiales (5.5): Black Friday a Reyes, Semana Santa y agosto. Las anomalías de volumen en ellos van como
//    «para que lo sepas» y esos días no entran en la línea base.
//  - APR-08: lo que ya no vale en Google Ads, para que ningún texto del diagnóstico recomiende sabiduría vieja.
import { addDays } from '@/lib/ads/rules';

export type PlatformChange = {
  day: string;
  endDay: string | null;
  title: string;
  /** Qué cambia para el diagnóstico (texto llano). */
  effect: string;
  /** ¿Está medido su efecto en cuentas de leads? Si no, la causa sale como «posible», nunca con confianza alta (DIA-05). */
  measuredForLeads: boolean;
  /** Solo afecta a campañas con CPA o ROAS objetivo (el del 17 ago 2026). */
  onlyTargetBidding?: boolean;
};

/** Investigación 9.5 (fechas tal cual; «Mar 2024», «Abr 2026» y «Sep 2026» se fechan el día 1 del mes). */
export const PLATFORM_CHANGES: PlatformChange[] = [
  { day: '2026-02-10', endDay: null, title: 'Los dominios aparcados dejan de ser superficie en socios de búsqueda', effect: 'Cambia la calidad del tráfico de socios', measuredForLeads: false },
  { day: '2026-04-01', endDay: null, title: 'Conversiones mejoradas de web y de leads en un solo ajuste', effect: 'Puede mover lo que se mide como conversión', measuredForLeads: false },
  { day: '2026-06-01', endDay: null, title: 'Datos diarios solo 37 meses; ritmo de gasto mensual en campañas con días apagados', effect: 'Picos de gasto diario que no son anomalía', measuredForLeads: false },
  {
    day: '2026-08-17',
    endDay: null,
    title: 'CPA y ROAS objetivo limitadas por presupuesto pujan hasta el objetivo',
    effect: 'Subidas de CPC y de CPL que no son un competidor nuevo (smec, comercio electrónico: CPC +15,8 %, cuota 40 % → 31 %, perdida por presupuesto 4 % → 33 %; en leads no hay cifras)',
    measuredForLeads: false,
    onlyTargetBidding: true
  },
  { day: '2026-09-01', endDay: '2026-09-30', title: 'Migraciones a AI Max y fin de la segmentación manual de idioma en Search', effect: 'Cambios de la mezcla de consultas sin que nadie tocara nada', measuredForLeads: false },
  { day: '2026-10-15', endDay: null, title: 'Prioridad de canal (socios y Display)', effect: 'Nuevo mando que mueve el reparto entre redes', measuredForLeads: false },
  { day: '2027-02-01', endDay: '2027-02-28', title: 'DSA migra sola a AI Max; los anuncios solo de llamada dejan de servir', effect: 'Campañas con DSA o con anuncios de llamada cambian sin tocarlas', measuredForLeads: false }
];

/** Domingo de Pascua (algoritmo de Meeus/Jones/Butcher, calendario gregoriano). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Black Friday: cuarto viernes de noviembre. */
export function blackFriday(year: number): string {
  const first = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const firstFriday = 1 + ((5 - first + 7) % 7);
  return `${year}-11-${String(firstFriday + 21).padStart(2, '0')}`;
}

/** Periodo especial de un día (5.5) o null: Black Friday a Reyes, Semana Santa (Domingo de Ramos a Lunes de Pascua) y agosto. */
export function specialPeriod(day: string): string | null {
  const y = Number(day.slice(0, 4));
  const md = day.slice(5);
  if (md.startsWith('08-')) return 'agosto';
  if (day >= blackFriday(y)) return 'Black Friday a Reyes';
  if (md <= '01-06') return 'Black Friday a Reyes';
  const easter = easterSunday(y);
  if (day >= addDays(easter, -7) && day <= addDays(easter, 1)) return 'Semana Santa';
  return null;
}

/**
 * APR-08: prácticas que ya no valen (investigación 3.R; un estudio vio un 20 % de respuestas erróneas de IA generalista
 * sobre PPC). Ningún texto del diagnóstico puede recomendarlas; la prueba lo comprueba.
 */
export const OBSOLETE_PRACTICES: { pattern: RegExp; why: string }[] = [
  { pattern: /posici[oó]n media/i, why: 'La posición media desapareció en 2019; se usa la cuota de parte superior.' },
  { pattern: /audiencias? similares/i, why: 'Las audiencias similares se retiraron en 2023.' },
  { pattern: /\bSKAG\b|grupos? de una sola palabra/i, why: 'Los grupos de una sola palabra clave chocan con la concordancia actual.' },
  { pattern: /anuncios? de texto expandidos?/i, why: 'Los anuncios de texto expandidos no se pueden crear desde 2022.' },
  { pattern: /CPC mejorado|\bECPC\b/i, why: 'El CPC mejorado se retiró para Búsqueda en 2025.' }
];

/** ¿Recomienda el texto algo obsoleto? Devuelve el motivo o null. */
export function mentionsObsolete(text: string): string | null {
  for (const o of OBSOLETE_PRACTICES) if (o.pattern.test(text)) return o.why;
  return null;
}
