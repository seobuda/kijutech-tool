// Estrategia SEO · cómo se arma la propuesta (26 dic 2026). PURO: tests/seo-estrategia-a.test.ts. Mandan los temas reales: un
// trabajo por tema, nunca un número de trabajos sin saber cuáles. Se reparten las horas entre las apuestas que caben y lo que
// no cabe queda dicho.
import type { StrategyBet, StrategyDoc, StrategyNeed, StrategyTopic } from '@/lib/db/schema';
import { keywordKey } from '@/lib/seo/demanda/rules';
import { MAX_LINES, maxUnits, mondayOf, PLAYBOOKS, spreadWeeks, weeksOf, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';

export type PoolTopic = StrategyTopic & { impressions90?: number | null; position?: number | null; volume?: number | null; /** Horas propias (arreglos ya calculados). */ hours?: number };
export type Pools = Partial<Record<PlaybookKey, PoolTopic[]>>;
export type Candidate = { playbook: PlaybookKey; topics: PoolTopic[]; masterItemId: string | null; masterTitle: string | null; carriedFrom: string | null; params: Record<string, unknown>; units: number | null };
export type Allocated = Candidate & { hours: number };

const r1 = (n: number) => Math.round(n * 10) / 10;
const DAY = 86_400_000;
export const addDaysTo = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const nf = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);

const hoursOf = (p: PlaybookKey, t: PoolTopic) => t.hours ?? PLAYBOOKS[p].hoursPerUnit;

export const REPEATED = 'Sus búsquedas ya van en otra apuesta.';
const searchOf = (t: { keyword: string | null }) => (t.keyword ? keywordKey(t.keyword) : null);

/** Menos de esto no da para otra apuesta. */
const MIN_EXTRA_HOURS = 2;
const capOf = (c: Candidate, months: number) => Math.min(c.topics.length, c.units ?? 99, Math.max(1, maxUnits(c.playbook, months)));
/** Horas que aprovecharía una apuesta con los temas que nadie ha cogido. */
function usable(c: Candidate, searches: Set<string>, left: number, months: number): number {
  const seen = new Set(searches);
  let [n, used] = [0, 0];
  for (const t of c.topics) {
    const k = searchOf(t);
    if (n >= capOf(c, months) || used + hoursOf(c.playbook, t) > left + 0.001) break;
    if (k && seen.has(k)) continue;
    if (k) seen.add(k);
    n++;
    used += hoursOf(c.playbook, t);
  }
  return used;
}

/** Los temas puestos a mano van los primeros de su apuesta, y Brain no propone esa misma búsqueda en otro sitio. */
export function withManual(pools: Pools, manual: { playbook: string; topic: StrategyTopic }[]): Pools {
  if (!manual.length) return pools;
  const mine = new Set(manual.flatMap((m) => searchOf(m.topic) ?? []));
  const out: Pools = {};
  for (const k of Object.keys(PLAYBOOKS) as PlaybookKey[]) {
    const own = manual.filter((m) => m.playbook === k).map((m) => m.topic);
    const auto = (pools[k] ?? []).filter((t) => !(t.keyword && mine.has(searchOf(t)!)));
    if (pools[k] || own.length) out[k] = [...own, ...auto];
  }
  return out;
}

/**
 * Reparto de horas: por orden, entran las que caben con al menos un trabajo; después se añaden trabajos de uno en uno a la
 * apuesta más corta de horas para su peso (la primera pesa más). Una apuesta que continúa va delante. Cada búsqueda va una sola vez,
 * aunque salga en varias apuestas.
 */
export function allocate(cands: Candidate[], i: { hours: number; max: number; months: number }): { bets: Allocated[]; out: { playbook: PlaybookKey; reason: string }[] } {
  const out: { playbook: PlaybookKey; reason: string }[] = [];
  const chosen: { c: Candidate; topics: PoolTopic[]; cap: number; used: number }[] = [];
  const searches = new Set<string>();
  const nextOf = (c: Candidate, have: PoolTopic[] = []) => c.topics.find((t) => !have.includes(t) && !(t.keyword && searches.has(searchOf(t)!)));
  const take = (t: PoolTopic) => {
    if (t.keyword) searches.add(searchOf(t)!);
    return t;
  };
  let left = i.hours;
  const sorted = [...cands].sort((a, b) => Number(Boolean(b.carriedFrom)) - Number(Boolean(a.carriedFrom)));
  for (const c of sorted) {
    if (chosen.some((x) => x.c.playbook === c.playbook)) continue;
    if (!c.topics.length) {
      out.push({ playbook: c.playbook, reason: 'No quedan temas sin trabajar.' });
      continue;
    }
    const lead = nextOf(c);
    const first = lead ? hoursOf(c.playbook, lead) : 0;
    if (chosen.length >= Math.min(MAX_LINES, i.max)) out.push({ playbook: c.playbook, reason: i.max === 1 ? 'Con estas horas cabe una apuesta.' : `Con estas horas caben ${i.max} apuestas.` });
    else if (!lead) out.push({ playbook: c.playbook, reason: REPEATED });
    else if (first > left + 0.001) out.push({ playbook: c.playbook, reason: `Un trabajo pide ${nf(first)} h y quedan ${nf(r1(left))} h.` });
    else {
      chosen.push({ c, topics: [take(lead)], used: first, cap: capOf(c, i.months) });
      left -= first;
    }
  }
  const weight = (k: number) => (k === 0 ? 3 : 2);
  const fill = () => {
    for (;;) {
      const next = chosen
        .flatMap((x, k) => {
          const t = x.topics.length < x.cap ? nextOf(x.c, x.topics) : undefined;
          return t ? [{ x, t, need: hoursOf(x.c.playbook, t), share: x.used / weight(k) }] : [];
        })
        .filter((o) => o.need <= left + 0.001)
        .sort((a, b) => a.share - b.share)[0];
      if (!next) break;
      next.x.topics.push(take(next.t));
      next.x.used += next.need;
      left -= next.need;
    }
  };
  fill();
  // Las elegidas ya no pueden usar más horas y queda un buen rato: entra otra apuesta con motivo, la que más aproveche. A igualdad, la primera.
  while (chosen.length < MAX_LINES && left >= Math.max(MIN_EXTRA_HOURS, i.hours * 0.15)) {
    const best = sorted
      .filter((c) => !chosen.some((x) => x.c.playbook === c.playbook))
      .map((c) => ({ c, use: usable(c, searches, left, i.months) }))
      .sort((a, b) => b.use - a.use)[0];
    if (!best || best.use < Math.min(MIN_EXTRA_HOURS, left)) break;
    const lead = take(nextOf(best.c)!);
    const first = hoursOf(best.c.playbook, lead);
    chosen.push({ c: best.c, topics: [lead], used: first, cap: capOf(best.c, i.months) });
    left -= first;
    out.splice(out.findIndex((o) => o.playbook === best.c.playbook), 1);
    fill();
  }
  // Han entrado más de las previstas: el motivo de las demás no puede seguir dando el número de antes.
  const full = chosen.length === MAX_LINES;
  if (full || chosen.length > i.max) for (const o of out) if (o.reason.startsWith('Con estas horas cabe')) o.reason = full ? 'Como mucho, tres apuestas a la vez.' : 'Con estas horas no cabe otra apuesta.';
  return { bets: chosen.map(({ c, topics, used }) => ({ ...c, topics, hours: r1(used) })), out };
}

/** Pone semana a cada tema, repartidos por igual. */
export const withWeeks = (topics: PoolTopic[], startsOn: string, months: number): StrategyTopic[] => {
  const weeks = spreadWeeks(topics.length, new Date(`${startsOn}T00:00:00Z`), months);
  return topics.map((t, k) => ({ key: t.key, title: t.title, keyword: t.keyword, topicKey: t.topicKey, targetUrl: t.targetUrl, findingIds: t.findingIds, why: t.why, week: weeks[k] }));
};

type Copy = { why: string; how: string[]; brain: string; person: string; checked: string; signal: { metric: string; what: string; byWeek: number; min: number | null }; changeIf: string; needs: Omit<StrategyNeed, 'bet'>[] };
const need = (key: string, title: string, dueWeek: number, required = true, detail: string | null = null): Omit<StrategyNeed, 'bet'> => ({ key, title, detail, dueWeek, required });
const DRAFT = 'Brain prepara el esquema y el borrador.';
const CHECK_PAGE = 'Brain comprueba que está publicada, que Google puede leerla y cómo se mueve.';
/** Lo fijo de cada apuesta. Sin adornos: qué se hace, quién y cuándo se sabrá. */
export const COPY: Record<PlaybookKey, Copy> = {
  cimientos: { why: 'Antes de elegir dónde apostar hacen falta datos y una base sana.', how: ['Se hace por orden, de lo que más bloquea a lo que menos'], brain: 'Brain prepara cada tarea con sus pasos.', person: 'Una persona la hace o pide el acceso al cliente.', checked: 'Brain comprueba la conexión o vuelve a rastrear la web.', signal: { metric: 'trabajos', what: 'Datos entrando y problemas graves cerrados', byWeek: 4, min: null }, changeIf: 'Si en cuatro semanas faltan los accesos, se habla con el cliente.', needs: [] },
  paginas_servicio: { why: 'Sin página propia, Google no tiene qué enseñar cuando alguien busca ese servicio.', how: ['Una página por servicio: qué incluye, para quién, cómo se trabaja y cómo contactar', 'Datos reales del cliente, nunca texto de relleno', 'Enlaces desde el inicio, el menú y las páginas afines'], brain: DRAFT, person: 'Una persona completa los datos reales, revisa y publica.', checked: CHECK_PAGE, signal: { metric: 'paginas', what: 'Páginas en Google y con apariciones', byWeek: 6, min: 1 }, changeIf: 'Si publicadas no salen en Google en 12 semanas, se revisa qué busca la gente.', needs: [need('servicios_datos', 'Datos de cada servicio: qué incluye, precio orientativo y dudas habituales', 1), need('servicios_fotos', 'Fotos reales de los trabajos', 3, false)] },
  paginas_servicio_zona: { why: 'Hay búsquedas con el nombre de la zona y ninguna página que responda.', how: ['Una página por zona con trabajos y datos de esa zona', 'Si no hay nada propio que contar, no se hace'], brain: DRAFT, person: 'Una persona añade casos de la zona, revisa y publica.', checked: CHECK_PAGE, signal: { metric: 'paginas', what: 'Páginas en Google y con apariciones', byWeek: 6, min: 1 }, changeIf: 'Si publicadas no salen en Google en 12 semanas, se paran las zonas siguientes.', needs: [need('zonas_casos', 'Trabajos hechos en cada zona, con fotos si las hay', 2)] },
  contenido_cadencia: { why: 'Hay búsquedas con demanda que la web aún no responde.', how: ['Un tema por artículo, sin pisar páginas que ya existen', 'Cada artículo enlaza con la página de su servicio'], brain: DRAFT, person: 'Una persona revisa, corrige y publica.', checked: CHECK_PAGE, signal: { metric: 'paginas', what: 'Artículos en Google y con apariciones', byWeek: 6, min: 1 }, changeIf: 'Si a las 12 semanas de publicados nadie los ve, se cambia de temas.', needs: [need('experto', 'Una persona del cliente que resuelva dudas técnicas', 2, false)] },
  refuerzo_al_alcance: { why: 'Son páginas que Google ya enseña cerca de los primeros puestos: es lo que antes se nota.', how: ['Responder mejor a la búsqueda en la misma página', 'Ajustar título, primer párrafo y enlaces hacia ella'], brain: 'Brain dice qué página, qué búsqueda y qué le falta.', person: 'Una persona hace los cambios y los publica.', checked: 'Brain vuelve a leer la página y compara su posición con la del resto de la web.', signal: { metric: 'posicion', what: 'Las páginas tocadas mejoran su puesto', byWeek: 5, min: 1 }, changeIf: 'Si hechas las mejoras no suben en 10 semanas, se cambia de páginas o de apuesta.', needs: [] },
  recuperacion_contenido: { why: 'Son páginas que traían visitas y las están perdiendo.', how: ['Comparar con lo que hoy enseña Google', 'Poner al día lo que ha quedado viejo, sin cambiar la dirección'], brain: 'Brain señala la página, cuánto ha perdido y qué falta.', person: 'Una persona la actualiza y la publica.', checked: 'Brain compara sus visitas con las de antes y con el resto de la web.', signal: { metric: 'clics', what: 'Las páginas dejan de caer', byWeek: 6, min: 1 }, changeIf: 'Si siguen cayendo diez semanas después, el problema es otro.', needs: [] },
  local_ficha_resenas: { why: 'En búsquedas de la zona, la ficha se ve antes que la web.', how: ['Completar lo que falta: categorías, servicios, descripción, fotos y horario', 'Que nombre, dirección y teléfono coincidan con los de la web'], brain: 'Brain lista lo que falta y lo compara con la web.', person: 'Una persona lo cambia en la ficha de Google.', checked: 'Brain vuelve a leer la ficha y mira el puesto en el mapa.', signal: { metric: 'mapa', what: 'Mejor puesto en el mapa', byWeek: 6, min: 1 }, changeIf: 'Si completa la ficha el mapa no se mueve en 12 semanas, manda la distancia o las reseñas.', needs: [need('ficha_acceso', 'Acceso de administrador a la ficha de Google', 1), need('ficha_fotos', 'Diez fotos recientes del local, el equipo o los trabajos', 3, false)] },
  enlazado_interno: { why: 'Google da más peso a las páginas que la propia web enlaza.', how: ['Añadir enlaces desde páginas con visitas, con un texto que diga a dónde llevan'], brain: 'Brain da la página de origen, el destino y el texto del enlace.', person: 'Una persona pone los enlaces.', checked: 'Brain rastrea la web y confirma que están.', signal: { metric: 'posicion', what: 'Las páginas enlazadas mejoran su puesto', byWeek: 6, min: 1 }, changeIf: 'Si puestos los enlaces no se nota en 12 semanas, falta contenido.', needs: [] },
  conversion: { why: 'Llegan visitas y contactan pocas: es más rápido arreglar eso que traer más.', how: ['Teléfono y formulario a la vista, también en el móvil', 'Una sola llamada a la acción por página', 'Probar que el formulario llega'], brain: 'Brain ordena las páginas por visitas.', person: 'Una persona revisa cada página y hace los cambios.', checked: 'Brain compara los contactos con los del punto de partida.', signal: { metric: 'contactos', what: 'Suben los contactos con visitas parecidas', byWeek: 6, min: null }, changeIf: 'Si los contactos no se mueven en 12 semanas, se revisa a quién atraen las páginas.', needs: [need('contactos_calidad', 'Cuántos de los contactos acaban en cliente', 4, false)] },
  datos_estructurados: { why: 'Ayudan a Google a entender el negocio.', how: ['Se ponen en la plantilla, una vez'], brain: 'Brain prepara el código.', person: 'Una persona lo instala.', checked: 'Brain vuelve a leer la página.', signal: { metric: 'paginas', what: 'Páginas sin avisos', byWeek: 4, min: 1 }, changeIf: 'Si Google no lo acepta, se corrige.', needs: [] },
  autoridad_enlaces: { why: 'Hay webs que enlazan a la competencia y no al cliente.', how: ['Contactar con cada una con un motivo real para enlazar', 'Nunca se compran enlaces'], brain: 'Brain da la lista y a quién enlaza cada una.', person: 'Una persona contacta y hace el seguimiento.', checked: 'Brain mira cada mes si ha aparecido el enlace.', signal: { metric: 'enlaces', what: 'Alguna web nueva enlaza', byWeek: 6, min: 1 }, changeIf: 'Si tras contactar con la mitad no responde nadie, se cambia de webs.', needs: [need('relaciones', 'Proveedores, asociaciones y prensa con los que tiene trato', 2)] }
};

type Fact = { one: string; many: string; source: string };
/** Qué son los temas de cada apuesta, según de dónde salen (temas.ts). */
const FACT: Partial<Record<PlaybookKey, Fact>> = {
  cimientos: { one: 'trabajo de base por hacer', many: 'trabajos de base por hacer', source: 'Estado del proyecto' },
  paginas_servicio: { one: 'servicio sin página propia', many: 'servicios sin página propia', source: 'Mapa de contenidos' },
  paginas_servicio_zona: { one: 'búsqueda de la zona sin página que responda', many: 'búsquedas de la zona sin página que responda', source: 'Search Console y demanda' },
  contenido_cadencia: { one: 'búsqueda sin página propia', many: 'búsquedas sin página propia', source: 'Mapa de palabras' },
  refuerzo_al_alcance: { one: 'página cerca de los primeros puestos', many: 'páginas cerca de los primeros puestos', source: 'Search Console' },
  recuperacion_contenido: { one: 'página que pierde visitas', many: 'páginas que pierden visitas', source: 'Search Console' },
  local_ficha_resenas: { one: 'mejora pendiente en la ficha', many: 'mejoras pendientes en la ficha', source: 'Última lectura de la ficha' },
  enlazado_interno: { one: 'página que puede recibir más enlaces de la propia web', many: 'páginas que pueden recibir más enlaces de la propia web', source: 'Mapa de contenidos' },
  conversion: { one: 'página de servicio con visitas', many: 'páginas de servicio con visitas', source: 'Search Console' },
  autoridad_enlaces: { one: 'web que enlaza a la competencia y no al cliente', many: 'webs que enlazan a la competencia y no al cliente', source: 'Enlaces de la competencia' }
};
/** El dato real que justifica la apuesta: cuántas, en qué puestos y cuánta gente las ve. Solo se suma lo que se sabe de todas. */
export function betEvidence(b: Pick<Allocated, 'playbook' | 'topics'>): StrategyBet['evidence'] {
  const n = b.topics.length;
  const f = FACT[b.playbook];
  if (!n || !f) return [];
  const all = (k: 'impressions90' | 'position' | 'volume') => {
    const v = b.topics.map((t) => t[k]);
    return v.every((x): x is number => typeof x === 'number' && x > 0) ? v : null;
  };
  const [imp, pos, vol] = [all('impressions90'), all('position'), all('volume')];
  const sum = (v: number[]) => v.reduce((x, y) => x + y, 0);
  const [from, to] = pos ? [Math.round(Math.min(...pos)), Math.round(Math.max(...pos))] : [0, 0];
  const place = pos ? (from === to ? ` en el puesto ${from}` : ` entre los puestos ${from} y ${to}`) : '';
  const what = b.playbook === 'refuerzo_al_alcance' && pos ? (n === 1 ? 'página' : 'páginas') : n === 1 ? f.one : f.many;
  const people = imp ? `, ${nf(Math.round(sum(imp) / 3))} apariciones al mes` : '';
  return [
    { text: `${n} ${what}${b.playbook === 'refuerzo_al_alcance' ? place : ''}${people}.`, source: f.source },
    ...(vol ? [{ text: `${nf(sum(vol))} búsquedas al mes${n === 1 ? '' : ' entre todos los temas'}.`, source: 'Google, volumen aproximado' }] : [])
  ];
}

/** Lo que tiene que dar el cliente, una vez cada cosa. */
export function needsOf(bets: { playbook: string; topics: { key: string }[] }[]): StrategyNeed[] {
  const out: StrategyNeed[] = [];
  for (const b of bets) for (const n of COPY[b.playbook as PlaybookKey]?.needs ?? []) if (!out.some((o) => o.key === n.key)) out.push({ ...n, bet: b.playbook });
  const keys = bets.flatMap((b) => b.topics.map((t) => t.key));
  if (keys.includes('cimientos:gsc')) out.unshift({ key: 'gsc_acceso', title: 'Acceso de propietario a Search Console', detail: 'O al dominio, para crear la propiedad.', bet: 'cimientos', dueWeek: 1, required: true });
  if (keys.includes('cimientos:contactos')) out.push({ key: 'ga4_acceso', title: 'Acceso de editor a Google Analytics', detail: null, bet: 'cimientos', dueWeek: 1, required: true });
  if (keys.includes('cimientos:expediente')) out.push({ key: 'servicios_zona', title: 'Qué servicios quiere vender más y en qué zonas', detail: null, bet: 'cimientos', dueWeek: 1, required: true });
  return out;
}

const MONTH = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function strategyName(startsOn: string, months: number): string {
  const s = new Date(`${startsOn}T00:00:00Z`);
  // El periodo se nombra por su mitad: un lunes 28 de diciembre abre el primer trimestre, no el anterior.
  const a = new Date(s.getTime() + 10 * DAY);
  const b = new Date(s.getTime() + (weeksOf(months) * 7 - 11) * DAY);
  const [x, y] = [MONTH[a.getUTCMonth()], MONTH[b.getUTCMonth()]];
  const [from, to] = [a.getUTCFullYear(), b.getUTCFullYear()];
  return x === y ? `Estrategia de ${x} de ${from}` : `Estrategia de ${x}${from === to ? '' : ` de ${from}`} a ${y} de ${to}`;
}

/** Mueve la estrategia entera a otro lunes, sin tocar su duración. */
export function shiftDoc(doc: StrategyDoc, startsOn: string): StrategyDoc {
  const days = Math.round((Date.parse(startsOn) - Date.parse(doc.startsOn)) / DAY);
  if (!days) return doc;
  return { ...doc, name: doc.name === strategyName(doc.startsOn, doc.months) ? strategyName(startsOn, doc.months) : doc.name, startsOn, endsOn: addDaysTo(doc.endsOn, days), bets: doc.bets.map((b) => ({ ...b, topics: b.topics.map((t) => ({ ...t, week: t.week ? addDaysTo(t.week, days) : null })) })) };
}

/** Lunes de una fecha, dentro del periodo. */
export function weekWithin(day: string, startsOn: string, endsOn: string): string {
  const w = mondayOf(new Date(`${day}T00:00:00Z`)).toISOString().slice(0, 10);
  const first = mondayOf(new Date(`${startsOn}T00:00:00Z`)).toISOString().slice(0, 10);
  const last = mondayOf(new Date(`${endsOn}T00:00:00Z`)).toISOString().slice(0, 10);
  return w < first ? first : w > last ? last : w;
}

/** Por qué quedan horas del contrato sin repartir: las apuestas elegidas no tienen más trabajo y las demás no se pueden hacer. */
export function whyUnassigned(bets: { title: string }[], others: { title: string; reason: string }[]): string {
  const names = bets.map((b) => `«${b.title}»`);
  const first = names.length ? `${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`} ${names.length === 1 ? 'no puede' : 'no pueden'} usar más horas con motivo.` : '';
  return [first, ...others.slice(0, 3).map((o) => `${o.title}: ${o.reason.charAt(0).toLowerCase()}${o.reason.slice(1)}`)].filter(Boolean).join(' ');
}
/** Título dentro de una frase, sin perder las mayúsculas de «Google». */
export const inline = (title: string) => title.charAt(0).toLowerCase() + title.slice(1);
