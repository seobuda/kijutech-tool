// Estrategia SEO · previsión honesta (26 dic 2026). PURO: tests/seo-estrategia-a.test.ts. El tráfico sin marca decide qué se
// puede prometer: con 200 clics o más, visitas; de 30 a 199, posiciones; con menos, solo que Google las encuentre. Siempre un
// rango con sus supuestos. La cuenta de clics es la de jefe/forecast.ts.
import type { StrategyForecast } from '@/lib/db/schema';
import { forecastNewContent, forecastStriking } from '@/lib/seo/jefe/forecast';
import { PLAYBOOKS, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';

export const MIN_CLICKS_FOR_VISITS = 200;
export const MIN_CLICKS_FOR_POSITIONS = 30;
export const trafficMode = (clicks: number | null): StrategyForecast['mode'] => (clicks == null || clicks < MIN_CLICKS_FOR_POSITIONS ? 'sin_base' : clicks < MIN_CLICKS_FOR_VISITS ? 'posiciones' : 'clics');

export type TopicFacts = { impressions90?: number | null; position?: number | null; volume?: number | null };
const NEW_PAGES: PlaybookKey[] = ['paginas_servicio', 'paginas_servicio_zona', 'contenido_cadencia'];
const nf = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);

/** Rango en trabajos: la mitad en el peor caso, dos tercios en el normal y todos en el mejor. */
const share = (n: number) => ({ low: Math.floor(n / 2), mid: Math.round((n * 2) / 3), high: n });

export function forecastBet(i: { playbook: PlaybookKey; clicks: number | null; brandSplit: boolean; topics: TopicFacts[]; curve?: number[]; curveSource?: string }): StrategyForecast {
  const { playbook, topics } = i;
  const n = topics.length;
  const byDays = PLAYBOOKS[playbook].readDays;
  const brand = i.clicks != null && !i.brandSplit ? ['Las visitas llevan dentro la marca: no se ha podido separar.'] : [];
  const own = (metric: string, unit: string, r: { low: number; mid: number; high: number }, text: string, assumptions: string[]): StrategyForecast => ({ mode: 'propio', metric, ...r, unit, byDays, text, assumptions });

  if (playbook === 'cimientos') return own('Trabajos de base terminados', 'trabajos', { low: Math.max(0, n - 1), mid: n, high: n }, 'Datos fiables para decidir la estrategia siguiente. Aún no trae visitas.', ['Depende de los accesos del cliente.']);
  if (playbook === 'local_ficha_resenas') return own('Mejoras puestas en la ficha', 'mejoras', { ...share(n), high: n }, 'Una ficha completa. Se seguirá el puesto en el mapa; no se puede demostrar cuántas visitas trae.', ['El mapa depende también de la distancia y de las reseñas.']);
  if (playbook === 'autoridad_enlaces') return own('Webs nuevas que enlazan', 'webs', { low: 0, mid: Math.max(1, Math.round(n * 0.15)), high: Math.max(1, Math.round(n * 0.3)) }, `De ${n} webs contactadas, hasta ${Math.max(1, Math.round(n * 0.3))} pueden enlazar.`, ['Criterio de la agencia, sin casos propios medidos.', 'Decide cada web: puede no contestar ninguna.']);
  if (playbook === 'datos_estructurados') return own('Páginas corregidas', 'páginas', share(n), 'Google entiende mejor el negocio. No se espera un cambio de visitas.', ['Google decide si muestra el resultado ampliado.']);
  if (playbook === 'conversion') return own('Páginas de servicio revisadas', 'páginas', share(n), 'Más contactos con las mismas visitas. Se comparará con el punto de partida.', ['No se promete una cifra: aún no hay casos propios medidos.']);

  const fresh = NEW_PAGES.includes(playbook);
  const mode = trafficMode(i.clicks);
  if (mode === 'clics') {
    const parts = topics.map((t) => (fresh ? forecastNewContent({ monthlyVolume: t.volume ?? null, curve: i.curve }) : forecastStriking({ impressions90: t.impressions90 ?? 0, position: t.position ?? 0, curve: i.curve, curveSource: i.curveSource })));
    const ok = parts.flatMap((p) => (p.kind === 'rango' ? [p] : []));
    // Con menos de la mitad de los temas con base, un total engañaría.
    if (ok.length && ok.length * 2 >= n) {
      const sum = (k: 'lowClicksMonth' | 'midClicksMonth' | 'highClicksMonth') => ok.reduce((a, p) => a + p[k], 0);
      const [low, mid, high] = [sum('lowClicksMonth'), sum('midClicksMonth'), sum('highClicksMonth')];
      if (high > 0) return { mode, metric: 'Visitas de más al mes', low, mid, high, unit: 'clics', byDays, text: `Entre ${nf(low)} y ${nf(high)} visitas más al mes.`, assumptions: [`Calculado con ${ok.length} de ${n} temas.`, ...new Set(ok.flatMap((p) => p.assumptions.filter((a) => !/^(Impresiones|Volumen|De la posición)/.test(a)))), ...brand] };
    }
  }
  if (fresh) {
    const r = share(n);
    return { mode: mode === 'sin_base' ? 'sin_base' : 'posiciones', metric: 'Páginas nuevas que salen en Google', ...r, unit: 'páginas', byDays, text: `Entre ${r.low} y ${r.high} páginas nuevas saliendo en Google.`, assumptions: [mode === 'sin_base' ? 'Con menos de 30 visitas al mes no se pueden prever visitas.' : 'Las visitas son solo orientativas con este tráfico.', 'Una página nueva puede tardar 12 semanas o no posicionar.', ...brand] };
  }
  const r = share(n);
  return { mode: mode === 'sin_base' ? 'sin_base' : 'posiciones', metric: 'Páginas que mejoran su puesto', ...r, unit: 'páginas', byDays, text: `Entre ${r.low} y ${r.high} páginas subiendo de posición.`, assumptions: [mode === 'sin_base' ? 'Con menos de 30 visitas al mes no se pueden prever visitas.' : 'Las visitas son solo orientativas con este tráfico.', 'Sin actualizaciones fuertes de Google en el periodo.', ...brand] };
}
