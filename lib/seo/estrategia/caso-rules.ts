// Estrategia SEO · en qué caso está la web, qué va primero y qué no se hace (26 dic 2026). PURO: tests/seo-estrategia-a.test.ts.
import type { StrategyDoc } from '@/lib/db/schema';
import type { PlaybookKey } from '@/lib/seo/estrategia/playbooks';

export type CaseKey = StrategyDoc['caseKey'];
export type CaseInput = {
  hasWeb: boolean;
  hasSearchConsole: boolean;
  /** Clics de 28 días sin la marca y los 28 anteriores. Nulo = sin datos. */
  clicks: number | null;
  prevClicks: number | null;
  /** Los mismos 28 días de hace un año y los 28 anteriores. Nulo = sin ese histórico. */
  lastYear?: { clicks: number; prev: number } | null;
  impressions: number | null;
  /** Días de histórico en Search Console. */
  historyDays: number | null;
  contacts: number | null;
  isLocal: boolean;
  /** Lo que le falta a la ficha de Google (nulo = no hay ficha confirmada). */
  profileGaps: number | null;
  /** Hallazgo de caída ya diagnosticado y abierto. */
  dropFinding: boolean;
  /** Búsquedas con demanda a las que la web no responde, sabidas sin Search Console. */
  demanda?: number;
};
export type CaseResult = { key: CaseKey; why: string; months: number; order: PlaybookKey[]; not: { title: string; reason: string }[] };

const nf = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
/** Que Google pueda leerla y páginas de servicio, enlaces internos, zonas y artículos; los enlaces externos, al final. */
const BASE: PlaybookKey[] = ['paginas_servicio', 'refuerzo_al_alcance', 'enlazado_interno', 'local_ficha_resenas', 'paginas_servicio_zona', 'recuperacion_contenido', 'conversion', 'contenido_cadencia', 'autoridad_enlaces'];
const first = (...keys: PlaybookKey[]) => [...keys, ...BASE.filter((k) => !keys.includes(k))];
const without = (order: PlaybookKey[], ...keys: PlaybookKey[]) => order.filter((k) => !keys.includes(k));
const GEO = { title: 'Trabajo propio para las respuestas de la IA', reason: 'Se vigila. Lo útil ya está en contenido, técnico y marca.' };

export function recognizeCase(i: CaseInput): CaseResult {
  const local = (order: PlaybookKey[]) => (i.isLocal ? order : without(order, 'local_ficha_resenas'));
  const make = (key: CaseKey, why: string, months: number, order: PlaybookKey[], not: CaseResult['not'] = []): CaseResult => ({ key, why, months, order: local(order), not: [...not, GEO] });

  if (!i.hasWeb) return make('sin_datos', 'El proyecto no tiene web: sin ella no hay nada que posicionar.', 1, [], [{ title: 'Contenido y enlaces', reason: 'Primero hace falta la web.' }]);
  // Con demanda y competencia conocidas se puede apostar ya, mientras se consigue Search Console: es lo que haría una persona.
  if ((!i.hasSearchConsole || i.clicks == null) && (i.demanda ?? 0) >= 3) return make('en_frio', `Sin datos de Google todavía, pero hay ${nf(i.demanda!)} temas buscados sin página.`, 3, without(first('cimientos', 'paginas_servicio', 'contenido_cadencia', 'enlazado_interno'), 'autoridad_enlaces', 'conversion'), [{ title: 'Enlaces externos', reason: 'Antes hacen falta páginas que merezcan el enlace.' }]);
  if (!i.hasSearchConsole || i.clicks == null) return make('sin_datos', i.hasSearchConsole ? 'Search Console no tiene datos recientes: no se puede saber qué funciona.' : 'Sin Search Console no se puede saber qué funciona.', 1, [], [{ title: 'Contenido y enlaces', reason: 'Sin datos sería trabajar a ciegas. Un mes de cimientos y se decide.' }]);

  const trend = i.prevClicks != null && i.prevClicks >= 50 ? (i.clicks - i.prevClicks) / i.prevClicks : null;
  // Una bajada de temporada no es una caída: se descuenta lo que se movió el año pasado por estas fechas. Sin ese dato hace falta una bajada mayor.
  const season = i.lastYear && i.lastYear.prev >= 50 ? i.lastYear.clicks / i.lastYear.prev : null;
  const real = trend != null && season != null ? i.clicks / (i.prevClicks! * season) - 1 : null;
  const falling = trend != null && (real != null ? trend <= -0.25 && real <= -0.25 : trend <= -0.4);
  const unsure = ' Sin datos del año pasado no se sabe si es temporada.';
  if (i.dropFinding || falling) {
    const why = trend != null && trend < 0 ? `Las visitas han pasado de ${nf(i.prevClicks!)} a ${nf(i.clicks)} en un mes.${real == null ? unsure : ''}` : 'Hay una caída de visitas abierta sin resolver.';
    return make('en_caida', `${why} Antes de crear nada hay que saber la causa.`, 3, without(first('cimientos', 'recuperacion_contenido', 'refuerzo_al_alcance'), 'contenido_cadencia', 'paginas_servicio_zona', 'autoridad_enlaces'), [
      { title: 'Artículos y páginas nuevas de zona', reason: 'Primero, la causa de la caída.' },
      { title: 'Enlaces externos', reason: 'No arreglan una caída sin causa conocida.' }
    ]);
  }
  const dip = trend != null && trend <= -0.25 ? ` Han bajado de ${nf(i.prevClicks!)} a ${nf(i.clicks)} en un mes.${real != null ? ' El año pasado también bajaron por estas fechas.' : unsure}` : '';
  if (i.clicks < 30 && ((i.historyDays ?? 0) < 180 || (i.impressions ?? 0) < 1000)) return make('web_nueva', `Google trae ${nf(i.clicks)} visitas al mes sin contar la marca: apenas la conoce.`, 3, without(first('paginas_servicio', 'enlazado_interno', 'local_ficha_resenas'), 'autoridad_enlaces'), [{ title: 'Enlaces externos', reason: 'Antes hacen falta páginas que merezcan el enlace.' }]);
  if (i.isLocal && (i.profileGaps ?? 0) >= 2) return make('ficha_floja', `A la ficha de Google le faltan ${i.profileGaps} cosas, y ahí eligen los clientes de la zona.${dip}`, 3, first('local_ficha_resenas', 'paginas_servicio'));
  if (i.contacts != null && i.clicks >= 200 && i.contacts / i.clicks < 0.005) return make('visitas_sin_contactos', `De ${nf(i.clicks)} visitas al mes salen ${nf(i.contacts)} contactos.${dip}`, 3, first('conversion', 'refuerzo_al_alcance'), [{ title: 'Traer más visitas con artículos', reason: 'Antes, que las que ya llegan contacten.' }]);
  if (trend != null && Math.abs(trend) <= 0.1) return make('estancada', `Las visitas no se mueven: ${nf(i.prevClicks!)} y ${nf(i.clicks)} en los dos últimos meses.`, 3, BASE);
  return make('crecer', trend != null && trend > 0 ? `Las visitas suben: de ${nf(i.prevClicks!)} a ${nf(i.clicks)} al mes.` : `Google trae ${nf(i.clicks)} visitas al mes sin contar la marca.${dip}`, 3, BASE);
}

/** Trabajos de «cimientos»: se convierten en tareas reales con estas instrucciones (ciclos.ts). La clave va en `topic_key`. */
export type Foundation = { title: string; why: string; how: string; technique: string };
export const FOUNDATIONS: Record<string, Foundation> = {
  'cimientos:gsc': { title: 'Conectar Search Console', why: 'Es la única forma de saber qué trae Google.', how: '1. Pide al cliente acceso de propietario a la propiedad de dominio.\n2. Asígnala al proyecto en Fuentes de datos.\n3. Comprueba al día siguiente que llegan datos.', technique: 'otra' },
  'cimientos:web': { title: 'Tener la web en marcha', why: 'Sin web no hay nada que posicionar.', how: '1. Confirma con el cliente qué web va a usar y para cuándo.\n2. Apúntala en el proyecto en cuanto exista.', technique: 'web_cambio' },
  'cimientos:expediente': { title: 'Confirmar servicios y zona con el cliente', why: 'De ahí salen las páginas y las búsquedas.', how: '1. Abre el Expediente.\n2. Repasa con el cliente qué servicios quiere vender y dónde.\n3. Confírmalos.', technique: 'otra' },
  'cimientos:contactos': { title: 'Medir los contactos de la web', why: 'Hoy no se sabe cuántas visitas acaban en contacto.', how: '1. Manda a Analytics, desde Tag Manager, cada llamada, WhatsApp y formulario.\n2. Márcalos en Analytics como evento clave.\n3. Haz una prueba de cada uno.\n4. Comprueba que aparecen en Rendimiento.', technique: 'web_cambio' },
  'cimientos:revision': { title: 'Revisar la web con un rastreo completo', why: 'Hay que saber si Google puede leerla.', how: '1. Lanza el rastreo en Salud.\n2. Repasa lo crítico.\n3. Aprueba en Arreglos lo que impida que Google la lea.', technique: 'otra' },
  'cimientos:caida': { title: 'Encontrar la causa de la caída', why: 'Sin saberla, cualquier otra cosa es a ciegas.', how: '1. Mira si cae todo el sector (temporada) o solo esta web.\n2. Descarta fallos técnicos y de indexación.\n3. Repasa los cambios en la web y las actualizaciones de Google de esas semanas.\n4. Apunta la causa y qué páginas la sufren.', technique: 'investigar_caida' },
  'cimientos:plan': { title: 'Preparar la estrategia siguiente', why: 'Con los datos del mes ya se puede elegir dónde apostar.', how: '1. Repasa visitas, búsquedas y páginas.\n2. Confirma con el cliente qué servicios le interesan más.\n3. Avisa a quien aprueba de lo que has visto.', technique: 'otra' }
};
