// SEO v2 · tareas explicadas (26 dic 2026; docs/seo/SEO-V2-ESPECIFICACION.md §4). PURO: sin base de datos ni IA.
// Cada origen (plan, hallazgo, solape, enlaces, artículo, novedad, ensayo) se traduce a la misma tarea: qué pasa, qué se gana,
// cómo se hace y cómo se sabe que está bien.
import type { SeoEvidence, SeoTaskMark, SeoTaskPoint } from '@/lib/db/schema';
import { PASO_EN_PAGINA } from '@/lib/seo/tareas/guia-fichas';
import { tituloEnlaces, tituloPlan } from '@/lib/seo/tareas/guia';

export type TaskOrigin = 'plan' | 'hallazgo' | 'solape' | 'enlaces' | 'articulo' | 'novedad' | 'ensayo';
export type Confidence = 'confirmado' | 'probable' | 'por_comprobar';
export type Level = 'tu' | 'revision' | 'responsable';
export type TaskStatus = 'pendiente' | 'esperando' | 'hecha' | 'verificada' | 'no_problema' | 'cerrada';

export const CONFIDENCE_LABEL: Record<Confidence, string> = { confirmado: 'Confirmado', probable: 'Probable', por_comprobar: 'Por comprobar' };
export const LEVEL_LABEL: Record<Level, string> = { tu: 'Puedes hacerlo tú', revision: 'Con revisión', responsable: 'Solo responsable' };
export const WAIT_LABEL: Record<string, string> = { hoy_no: 'Aplazada', cliente: 'Espera al cliente', atascado: 'Ayuda pedida' };
export type WaitReason = 'hoy_no' | 'cliente' | 'atascado';

export type TaskDraft = {
  dedupeKey: string;
  origin: TaskOrigin;
  originRef: string | null;
  title: string;
  why: string;
  gain: string;
  steps: string[];
  doneWhen: string;
  evidence: SeoEvidence[];
  prepared: { label: string; href?: string | null }[];
  confidence: Confidence;
  level: Level;
  /** 1 alta · 2 media · 3 baja */
  priority: number;
  minutes: number;
  /** Artículos: responsable propio. */
  assigneeId?: string | null;
  dueOn?: string | null;
  requestRef?: string | null;
  requestUrl?: string | null;
  /** Días hasta comprobar si quedó bien. */
  verifyDays?: number;
  /** Apuesta de la estrategia a la que sirve. Nulo = Arreglos. */
  cycleLineId?: string | null;
  /** Lo que hay que entregar, punto a punto. Sin puntos, es una sola acción. */
  points?: SeoTaskPoint[];
  /** Página hacia la que van los enlaces: su título cuenta los puntos. */
  target?: { url: string; titulo: string | null };
};

// --- Checklist ---------------------------------------------------------------------------------------------------------
/** Clave estable de una página: sin protocolo, «www.» ni barra final. */
export function claveUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${decodeURI(u.pathname).replace(/\/+$/, '')}${u.search}`;
  } catch {
    return url;
  }
}
type Checklist = { status: string; points: SeoTaskPoint[]; marks: Record<string, SeoTaskMark> };
const TERMINADA = new Set(['hecha', 'verificada']);
/** Una persona quitó la marca que puso Brain: sigue pendiente y Brain no la vuelve a poner. */
export const DESMARCADO = 'Desmarcado a mano: sigue pendiente';
export const puntoHecho = (t: Checklist, key: string): boolean => TERMINADA.has(t.status) || Boolean(t.marks[key] && !t.marks[key].falta);
/** Puntos sin marcar. */
export const sinMarcar = (t: Checklist): SeoTaskPoint[] => t.points.filter((p) => !puntoHecho(t, p.key));
/** El mismo avance en la lista y en la ficha. Una sola acción no tiene porcentaje hasta que está hecha. */
export function avanceDe(t: Checklist): { hechos: number; total: number } | null {
  if (t.points.length < 2) return TERMINADA.has(t.status) ? { hechos: 1, total: 1 } : null;
  return { hechos: t.points.length - sinMarcar(t).length, total: t.points.length };
}
/** Al recalcular, un enlace ya puesto deja de pedirse, pero sigue contando en el avance. */
export function mergePoints(prev: SeoTaskPoint[], marks: Record<string, SeoTaskMark>, next: SeoTaskPoint[]): SeoTaskPoint[] {
  const keys = new Set(next.map((p) => p.key));
  const kept = prev.filter((p) => !keys.has(p.key) && marks[p.key] && !marks[p.key].falta);
  const order = new Map(prev.map((p, i) => [p.key, i]));
  return [...kept, ...next].sort((a, b) => (order.get(a.key) ?? 999) - (order.get(b.key) ?? 999));
}
/**
 * Las marcas que pone y quita Brain solo, al ver que una página ya no tiene ningún aviso abierto. No toca lo que ha dicho una persona ni lo que la comprobación ha visto mal.
 * `avisos`: los del encargo, abiertos o no.
 */
export function marcasSolas(t: Pick<Checklist, 'points' | 'marks'>, avisos: { url: string | null; abierto: boolean }[], at: string): { poner: Record<string, SeoTaskMark>; quitar: string[] } {
  const quedan = new Map<string, boolean>();
  for (const a of avisos) { const k = a.url ? claveUrl(a.url) : 'toda-la-tienda'; quedan.set(k, (quedan.get(k) ?? false) || a.abierto); }
  const poner: Record<string, SeoTaskMark> = {};
  const quitar: string[] = [];
  for (const { key } of t.points) {
    const m = t.marks[key];
    if (quedan.get(key) === false && !m) poner[key] = { by: 'Brain', at, sola: true };
    if (quedan.get(key) === true && m?.sola) quitar.push(key);
  }
  return { poner, quitar };
}
/** Un punto por enlace. Dos enlaces desde la misma página son dos puntos. */
export function linkPoints(links: { url: string; anchor: string }[], tituloDe: TituloDe = () => null): SeoTaskPoint[] {
  const seen = new Map<string, number>();
  return links.map((l) => {
    const k = claveUrl(l.url);
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return { key: n > 1 ? `${k}#${n}` : k, text: `En «${tituloDe(l.url) ?? path(l.url)}»`, detail: `Texto del enlace: «${l.anchor}»`, url: l.url };
  });
}
export type TituloDe = (url: string) => string | null;
/** Con más páginas, una lista de casillas deja de ayudar. */
export const MAX_POINTS = 60;

/** Hoy en Madrid (AAAA-MM-DD). */
export const madridToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(now);

const nf = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 });
const pl = (t: string) => t.replace(/\b1 (página|servicio|tema)\(s\)/g, '1 $1').replace(/(\d+) (página|servicio|tema)\(s\)/g, '$1 $2s');

/** Parte una receta en pasos: una frase, un paso. No corta en abreviaturas, decimales ni paréntesis. */
export function stepsOf(text: string | null | undefined, max = 9): string[] {
  if (!text) return [];
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    cur += c;
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    const next = text[i + 1];
    const abbr = /(?:p\. ej|p|ej|etc|aprox|núm)\.$/i.test(cur);
    if (c === '\n' || (depth === 0 && (c === '.' || c === ';') && !abbr && (next === undefined || /\s/.test(next)))) {
      const s = cur.trim().replace(/[;.]$/, '').trim();
      if (s) out.push(s.charAt(0).toUpperCase() + s.slice(1));
      cur = '';
    }
  }
  const last = cur.trim();
  if (last) out.push(last.charAt(0).toUpperCase() + last.slice(1));
  return out.length <= max ? out : [...out.slice(0, max - 1), out.slice(max - 1).join('. ')];
}

const METRIC: Record<string, string> = { clics: 'los clics', impresiones: 'las impresiones', ctr: 'el CTR', posicion: 'la posición' };

/** Los enlaces que se encargaron, leídos del texto del encargo («- Desde URL, con el texto «…»»). */
export function enlacesDelTexto(text: string): { url: string; anchor: string }[] {
  return [...text.matchAll(/^- Desde (https?:\/\/\S+), con el texto «(.*)»\s*$/gm)].map((m) => ({ url: m[1], anchor: m[2] }));
}

export type PlanSource = {
  id: string;
  title: string;
  technique: string;
  recipe: string | null;
  description: string;
  urls: string[];
  estHours: number;
  priority: number;
  origin: string;
  evidence: { impressions?: number; gainPerMonth?: number; valor?: number | null; severity?: string };
  hypothesis: { metric?: string; direction?: string; windowDays?: number; verify?: { check?: string; checkAfterDays?: number; how?: string } };
  requestRef: string | null;
  requestUrl?: string | null;
  dueOn?: string | null;
  cycleLineId?: string | null;
  /** El trabajo se repite en cada página. */
  perPage?: boolean;
  /** Qué pasa en cada página, si no es lo mismo en todas. */
  detalles?: Detalle[];
};

const REVIEW = new Set(['canibalizacion_resuelta', 'unificar_o_diferenciar', 'canonical_corregido', 'redireccion_corregida', 'nueva_landing_servicio', 'pagina_zona', 'retirar_pagina', 'redirigir_pagina']);
const OWNER = new Set(['limpiar_hackeo', 'https', 'quitar_staging', 'denunciar_spam']);

export type Detalle = { url: string | null; nombre?: string | null; detalle: string };
/**
 * Un aviso que toca varias páginas es un punto por página: hay que poder verlas todas. Lo que pasa se dice una vez, en la
 * primera, y como cifra del conjunto: no es lo que le pasa a cada una.
 */
export function detallesDePaginas(url: string | null, e: { nombre?: unknown; corto?: unknown; urls?: unknown }): Detalle[] | null {
  if (typeof e.corto !== 'string') return null;
  const paginas = url ? [url] : (Array.isArray(e.urls) ? e.urls : []).filter((u): u is string => typeof u === 'string');
  const nombre = typeof e.nombre === 'string' ? e.nombre : '';
  const todo = [nombre, e.corto, paginas.length > 1 ? `Pasa en estas ${paginas.length} páginas` : ''].filter(Boolean).join('. ');
  return paginas.map((u, i) => ({ url: u, detalle: i ? nombre : todo }));
}
function puntosDe(ds: Detalle[], tituloDe: TituloDe): SeoTaskPoint[] {
  const por = new Map<string, SeoTaskPoint>();
  for (const d of ds.slice(0, MAX_POINTS)) {
    const key = d.url ? claveUrl(d.url) : 'toda-la-tienda';
    const ya = por.get(key);
    por.set(key, ya ? { ...ya, detail: [(ya.detail ?? '').replace(/[.?]$/, ''), d.detalle].filter(Boolean).join('. ') } : { key, text: d.url ? (d.nombre || (tituloDe(d.url) ?? path(d.url))) : 'En toda la tienda', detail: d.detalle, url: d.url });
  }
  return [...por.values()];
}
export function planTask(p: PlanSource, projectId: string, tituloDe: TituloDe = () => null): TaskDraft {
  const ev = p.evidence ?? {};
  const h = p.hypothesis ?? {};
  const evidence: SeoEvidence[] = [];
  if (ev.impressions) evidence.push({ text: `${nf(ev.impressions)} impresiones en 90 días (Search Console)`, confirmed: true });
  for (const u of p.urls.slice(0, 5)) evidence.push({ text: u, confirmed: true });
  if (p.urls.length > 5) evidence.push({ text: `y ${p.urls.length - 5} páginas más`, confirmed: true });
  if (!ev.impressions && !ev.gainPerMonth) evidence.push({ text: 'Sin datos de Search Console de estas páginas', confirmed: false });
  const sev = ev.severity === 'critico' ? 'Es grave: afecta a que Google vea o use la web.' : ev.severity === 'importante' ? 'Es importante para que Google entienda la web.' : 'Sale de la revisión de la web.';
  // El porqué lleva el dato del caso: cuántas páginas y cuánta gente las ve.
  const enlaces = enlacesDelTexto(p.description);
  const nPag = p.urls.length;
  const caso = nPag || ev.impressions ? ` ${nPag ? `Afecta a ${nPag === 1 ? 'una página' : `${nf(nPag)} páginas`}` : 'Son páginas'}${ev.impressions ? `${nPag ? ',' : ''} con ${nf(ev.impressions)} impresiones en 90 días` : ''}.` : '';
  return {
    dedupeKey: `plan:${p.id}`,
    origin: 'plan',
    originRef: p.id,
    ...(enlaces.length && p.urls[0]
      ? { title: tituloEnlaces(enlaces.length, { url: p.urls[0], titulo: tituloDe(p.urls[0]) }), target: { url: p.urls[0], titulo: tituloDe(p.urls[0]) }, points: linkPoints(enlaces, tituloDe) }
      : { title: tituloPlan(p.technique, pl(p.title), p.urls, tituloDe), points: p.detalles?.length ? puntosDe(p.detalles, tituloDe) : p.perPage && p.urls.length > 1 && p.urls.length <= MAX_POINTS ? p.urls.map((u) => ({ key: claveUrl(u), text: tituloDe(u) ?? path(u), url: u })) : [] }),
    why: `${sev}${caso}${Number(ev.valor) >= 2 ? ' Toca un servicio que el cliente quiere vender.' : ''}`,
    gain: ev.gainPerMonth ? `Unos ${nf(ev.gainPerMonth)} clics más al mes, si sale bien.` : h.metric ? `Deberían mejorar ${METRIC[h.metric] ?? h.metric}${h.windowDays ? ` en ${h.windowDays} días` : ''}.` : 'Quita un freno. No se puede estimar en clics.',
    // Los enlaces concretos, no la receta general: es lo que se comprueba.
    steps: enlaces.length && p.urls[0] ? enlaces.map((e) => `En ${path(e.url)}, enlaza hacia ${path(p.urls[0])} con el texto «${e.anchor}»`) : stepsOf(p.recipe ?? p.description),
    doneWhen: h.verify?.how ?? 'Al marcarla hecha, Brain lo mira y te dice si falta algo.',
    evidence,
    prepared: [{ label: 'Páginas y detalle en el plan', href: `/dashboard/projects/${projectId}/plan` }],
    confidence: p.origin === 'ia' ? 'probable' : ev.impressions || ev.severity === 'critico' ? 'confirmado' : 'probable',
    level: OWNER.has(p.technique) ? 'responsable' : REVIEW.has(p.technique) ? 'revision' : 'tu',
    priority: Math.min(3, Math.max(1, p.priority)),
    minutes: Math.max(10, Math.round(p.estHours * 60)),
    dueOn: p.dueOn ?? null,
    requestRef: p.requestRef,
    requestUrl: p.requestUrl ?? null,
    verifyDays: h.verify?.checkAfterDays ?? 14,
    cycleLineId: p.cycleLineId ?? null
  };
}

export type ArticleSource = { id: string; title: string; keyword: string; kind: string; step: string; why: string; assigneeId: string | null; plannedOn: string | null; cycleLineId?: string | null };
/** Lo que le toca a una persona en cada paso del artículo; los demás pasos los hace Brain. */
const ARTICLE_STEP: Record<string, { title: string; steps: string[]; points: SeoTaskPoint[]; done: string; minutes: number; level: Level } | undefined> = {
  control: {
    title: 'Revisa el artículo',
    steps: ['Lee el texto entero', 'Corrige los datos marcados como «sin confirmar»', 'Comprueba los enlaces y las imágenes', 'Pulsa «Crear borrador en WordPress»'],
    points: [
      { key: 'leer', text: 'Leer el texto entero', detail: 'Una vez, sin corregir' },
      { key: 'datos', text: 'Comprobar lo «sin confirmar»', detail: 'Datos, precios y nombres' },
      { key: 'enlaces', text: 'Revisar enlaces e imágenes', detail: 'Que abran y se vean bien' },
      { key: 'borrador', text: 'Crear el borrador en WordPress', detail: 'Con el botón de la ficha del artículo' }
    ],
    done: 'Los controles salen en verde y existe el borrador.',
    minutes: 30,
    level: 'tu'
  },
  borrador: {
    title: 'Publica el artículo',
    steps: ['Abre la ficha del artículo y pulsa «Publicar en la web»', 'Elige la portada y la categoría', 'Confirma', 'Abre la página publicada y mírala en el móvil'],
    points: [
      { key: 'imagenes', text: 'Elegir la portada', detail: 'Si ninguna encaja, sin portada' },
      { key: 'publicar', text: 'Publicarlo', detail: 'Con «Publicar en la web». Si no lo ves, en WordPress' },
      { key: 'movil', text: 'Mirarlo en el móvil', detail: 'Que el texto y las imágenes se vean bien' }
    ],
    done: 'Brain encuentra la página publicada y empieza a medirla.',
    minutes: 20,
    level: 'tu'
  }
};
/** El texto va a una página que ya existe: publicar el borrador dejaría dos páginas iguales. */
const EN_PAGINA: (typeof ARTICLE_STEP)[string] = {
  title: 'Pasa el texto nuevo a su página',
  steps: [PASO_EN_PAGINA, 'Guarda una copia de la página', 'Copia el texto nuevo en ella', 'Mírala en el móvil y apunta su dirección'],
  points: [
    { key: 'copia', text: 'Guardar una copia de la página' },
    { key: 'pasar', text: 'Copiar en ella el texto nuevo', detail: 'Sin publicar el borrador' },
    { key: 'movil', text: 'Mirarla en el móvil', detail: 'Que el texto y las imágenes se vean bien' },
    { key: 'publicar', text: 'Apuntar su dirección', detail: 'En la ficha del artículo' }
  ],
  done: 'Brain encuentra el texto en la página y empieza a medirla.',
  minutes: 30,
  level: 'tu'
};
export function articleTask(a: ArticleSource, projectId: string): TaskDraft | null {
  const s = a.step === 'borrador' && a.kind !== 'nuevo' ? EN_PAGINA : ARTICLE_STEP[a.step];
  if (!s) return null;
  return {
    dedupeKey: `articulo:${a.id}:${a.step}`,
    origin: 'articulo',
    originRef: a.id,
    title: `${s.title}: ${a.title}`.slice(0, 300),
    why: a.why,
    gain: a.kind === 'nuevo' ? `Salir en Google cuando buscan «${a.keyword}».` : `Recuperar visitas de «${a.keyword}».`,
    steps: s.steps,
    points: s.points,
    doneWhen: s.done,
    evidence: [],
    prepared: [{ label: 'Texto, enlaces e imágenes', href: `/dashboard/projects/${projectId}/articulos/${a.id}` }],
    confidence: 'confirmado',
    level: s.level,
    priority: 2,
    minutes: s.minutes,
    assigneeId: a.assigneeId,
    dueOn: a.plannedOn,
    verifyDays: 2,
    cycleLineId: a.cycleLineId ?? null
  };
}

export type OverlapSource = { id: string; urlA: string; urlB: string; score: number; suggestion: string; decision: string | null; queries: string[]; sharedImpressions: number };
/** Solo se convierte en tarea lo que ya decidió una persona: unir y redirigir no se manda sin decisión. */
export function overlapTask(o: OverlapSource, projectId: string): TaskDraft | null {
  if (o.decision !== 'unir' && o.decision !== 'diferenciar') return null;
  const unir = o.decision === 'unir';
  return {
    dedupeKey: `solape:${o.id}:${o.decision}`,
    origin: 'solape',
    originRef: o.id,
    title: unir ? 'Une dos páginas que compiten entre sí' : 'Diferencia dos páginas que compiten entre sí',
    why: `Google duda entre las dos${o.queries.length ? ` en ${o.queries.length === 1 ? 'una búsqueda' : `${o.queries.length} búsquedas`}` : ''}. Ninguna sube todo lo que podría.`,
    gain: 'Una sola página fuerte en vez de dos a medias.',
    steps: unir
      ? ['Haz una copia de las dos páginas', 'Pasa a la página buena lo que solo tenga la otra', 'Redirige la otra con un 301', 'Cambia los enlaces internos hacia la buena']
      : ['Elige una búsqueda distinta para cada página', 'Cambia título, H1 y primer apartado de cada una', 'Quita los bloques repetidos', 'Enlaza una con otra'],
    points: unir
      ? [
          { key: 'copia', text: 'Guardar una copia de las dos páginas' },
          { key: 'pasar', text: 'Pasar a la página buena lo que solo tenga la otra' },
          { key: 'redirigir', text: 'Redirigir la otra con un 301', detail: 'Es lo que Brain comprueba' },
          { key: 'enlaces', text: 'Cambiar los enlaces internos hacia la buena' }
        ]
      : [
          { key: 'busqueda', text: 'Elegir una búsqueda distinta para cada página' },
          { key: 'titulos', text: 'Cambiar título, H1 y primer apartado', detail: 'En las dos páginas' },
          { key: 'bloques', text: 'Quitar los bloques repetidos' },
          { key: 'enlazar', text: 'Enlazar una con otra' }
        ],
    doneWhen: unir ? 'La página que sobra redirige a la buena.' : 'Dejan de salir juntas en las mismas búsquedas.',
    evidence: [{ text: o.urlA, confirmed: true }, { text: o.urlB, confirmed: true }, ...o.queries.slice(0, 3).map((q) => ({ text: `Comparten «${q}»`, confirmed: true }))],
    prepared: [{ label: 'Comparación de las dos páginas', href: `/dashboard/projects/${projectId}/contenidos?vista=solapes` }],
    confidence: o.sharedImpressions > 0 ? 'confirmado' : 'probable',
    level: 'revision',
    priority: o.score >= 75 ? 1 : 2,
    minutes: unir ? 60 : 45,
    verifyDays: unir ? 7 : 28
  };
}

export type LinkSource = { id: string; from: string; to: string; anchor: string; reason: string; priority: number };
/** Los enlaces se agrupan por página de destino: una tarea, varios enlaces. */
/** Todos los destinos con enlaces por poner, por orden. Cuántos se abren a la vez lo decide quien llama. */
export function linkTasks(links: LinkSource[], projectId: string, tituloDe: TituloDe = () => null): TaskDraft[] {
  const by = new Map<string, LinkSource[]>();
  for (const l of links) by.set(l.to, [...(by.get(l.to) ?? []), l]);
  return [...by.entries()]
    .sort((a, b) => Math.min(...a[1].map((l) => l.priority)) - Math.min(...b[1].map((l) => l.priority)) || b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([to, ls]) => ({
      dedupeKey: `enlaces:${to}`.slice(0, 200),
      origin: 'enlaces' as const,
      originRef: null,
      title: tituloEnlaces(ls.length, { url: to, titulo: tituloDe(to) }),
      target: { url: to, titulo: tituloDe(to) },
      points: linkPoints(ls.map((l) => ({ url: l.from, anchor: l.anchor })), tituloDe),
      why: ls[0].reason,
      gain: 'Google entiende mejor qué página es la importante.',
      steps: ls.map((l) => `En ${path(l.from)}, enlaza con el texto «${l.anchor}»`),
      doneWhen: 'Brain abre cada página y encuentra su enlace.',
      evidence: ls.map((l) => ({ text: l.from, confirmed: true })),
      prepared: [{ label: 'Textos y direcciones para copiar', href: `/dashboard/projects/${projectId}/contenidos?vista=enlaces` }],
      confidence: 'confirmado' as const,
      level: 'tu' as const,
      // Un enlace nunca es urgente: detrás de los errores graves de la web.
      priority: Math.max(2, Math.min(...ls.map((l) => l.priority))),
      minutes: Math.max(10, ls.length * 5),
      verifyDays: 14
    }));
}
export function path(url: string): string {
  try {
    return decodeURI(new URL(url).pathname) || '/';
  } catch {
    return url;
  }
}

// --- Orden del día -----------------------------------------------------------------------------------------------------
export type Sortable = { priority: number; dueOn: string | null; returns: number; confidence: string; minutes: number; createdAt: string; betActive?: boolean };
/** Urgencias (ha vuelto, ha vencido o es de prioridad alta), después las apuestas activas y luego prioridad, fecha, lo confirmado y lo más corto. */
export function sortTasks<T extends Sortable>(tasks: T[], today: string): T[] {
  const late = (t: T) => (t.dueOn && t.dueOn < today ? 0 : 1);
  const conf = (t: T) => ['confirmado', 'probable', 'por_comprobar'].indexOf(t.confidence);
  return [...tasks].sort(
    (a, b) => Number(b.returns > 0) - Number(a.returns > 0) || late(a) - late(b) || Number(b.priority === 1) - Number(a.priority === 1) || Number(b.betActive ?? false) - Number(a.betActive ?? false) || a.priority - b.priority || (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || conf(a) - conf(b) || a.minutes - b.minutes || a.createdAt.localeCompare(b.createdAt)
  );
}

/** Cuánto cabe hoy: la lista del día se corta por minutos (siempre al menos una). */
export function dayList<T extends { minutes: number }>(tasks: T[], minutes = 360): { today: T[]; later: T[] } {
  let used = 0;
  let i = 0;
  for (; i < tasks.length; i++) {
    if (i > 0 && used + tasks[i].minutes > minutes) break;
    used += tasks[i].minutes;
  }
  return { today: tasks.slice(0, i), later: tasks.slice(i) };
}

/** El día de una persona: como mucho tres tareas por cliente, salvo lo urgente, contando lo ya hecho hoy. El resto espera a que lo pida. */
export function shortDay<T extends { minutes: number; projectId: string; priority: number; returns: number; dueOn: string | null }>(tasks: T[], today: string, doneToday: { projectId: string }[] = [], perClient = 3): { today: T[]; later: T[] } {
  const n = new Map<string, number>();
  for (const d of doneToday) n.set(d.projectId, (n.get(d.projectId) ?? 0) + 1);
  const mine: T[] = [];
  const rest: T[] = [];
  for (const t of tasks) {
    const urgent = t.returns > 0 || t.priority === 1 || Boolean(t.dueOn && t.dueOn < today);
    const used = n.get(t.projectId) ?? 0;
    if (!urgent && used >= perClient) rest.push(t);
    else {
      mine.push(t);
      n.set(t.projectId, used + 1);
    }
  }
  const cut = dayList(mine);
  return { today: cut.today, later: [...cut.later, ...rest] };
}

/** Cuánto se tarda de verdad por minuto previsto. Hasta 8 tareas con tiempo apuntado no se corrige nada; nunca menos de la cuarta parte ni más del doble. */
export function paceFactor(rows: { real: number; planned: number }[]): number {
  const r = rows.filter((x) => x.real > 0 && x.planned > 0).map((x) => x.real / x.planned).sort((a, b) => a - b);
  if (r.length < 8) return 1;
  const m = r.length % 2 ? r[(r.length - 1) / 2] : (r[r.length / 2 - 1] + r[r.length / 2]) / 2;
  return Math.min(2, Math.max(0.25, m));
}
export const pacedMinutes = (planned: number, factor: number): number => (factor === 1 ? planned : Math.max(10, Math.round((planned * factor) / 5) * 5));

/** Tiempo real apuntado: entero entre 1 minuto y 24 horas. */
export const validMinutes = (m: unknown): m is number => typeof m === 'number' && Number.isInteger(m) && m >= 1 && m <= 1440;

/** ¿Se ha empezado? Alguien la trabajó o pidió algo por ella. Aplazarla o cambiar de responsable no es empezar. */
export function isStarted(t: { origin: string; status: string; waitReason: string | null; returns: number; actualMinutes: number | null; marks?: Record<string, SeoTaskMark> }, events: string[]): boolean {
  // El texto de un artículo ya está escrito cuando nace su tarea.
  if (t.origin === 'articulo' || t.status === 'hecha' || t.returns > 0 || t.actualMinutes || Object.values(t.marks ?? {}).some((m) => !m.sola)) return true;
  if (t.status === 'esperando' && t.waitReason !== 'hoy_no') return true;
  return events.some((e) => ['hecha', 'cliente', 'atascado', 'respondida', 'reabierta'].includes(e));
}

/** Días hasta comprobar una tarea hecha. Los del plan los dice su técnica (`planDays`). */
export function verifyDaysOf(t: { origin: string; dedupeKey: string }, planDays?: number | null): number {
  if (t.origin === 'articulo') return 2;
  if (t.origin === 'solape') return t.dedupeKey.endsWith(':unir') ? 7 : 28;
  if (t.origin === 'plan') return planDays && planDays > 0 ? Math.min(120, Math.round(planDays)) : 14;
  return t.origin === 'enlaces' ? 14 : 7;
}

/** Resultado de comprobar una tarea hecha: `sin_dato` = no hay rastreo posterior; `no_comprobable` = Brain no puede saberlo. */
export type Verdict = 'bien' | 'mal' | 'sin_dato' | 'no_comprobable';
export type Move = { status: TaskStatus; returned?: boolean; verifyOn?: string; event: string };

export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Qué pasa con una tarea guardada al recalcular. `alive`: su origen sigue pidiendo trabajo. `requestDone`: su encargo está
 * cerrado en la herramienta de tareas.
 */
export function nextMove(t: { origin: string; status: string; verifyOn: string | null; waitUntil: string | null; waitReason?: string | null }, i: { alive: boolean; requestDone?: boolean; verdict?: Verdict; /** Su apuesta se retiró o su hueco se saltó, y nadie la había empezado. */ retired?: boolean }, today: string): Move | null {
  if (t.status === 'pendiente' || t.status === 'esperando') {
    if (i.requestDone) return { status: 'hecha', event: 'encargo_cerrado' };
    if (i.retired) return { status: 'cerrada', event: 'apuesta_retirada' };
    if (!i.alive) return { status: 'cerrada', event: 'cerrada_sola' };
    // Quien pide ayuda espera a que alguien conteste: no caduca.
    if (t.status === 'esperando' && t.waitReason !== 'atascado' && t.waitUntil && t.waitUntil <= today) return { status: 'pendiente', event: 'fin_espera' };
    return null;
  }
  if (t.status === 'hecha') {
    if (!t.verifyOn || t.verifyOn > today) return null;
    const v = i.verdict ?? 'sin_dato';
    if (v === 'bien') return { status: 'verificada', event: 'verificada' };
    if (v === 'mal') return { status: 'pendiente', returned: true, event: 'sigue_mal' };
    if (v === 'no_comprobable') return { status: 'cerrada', event: 'sin_comprobacion' };
    return { status: 'hecha', verifyOn: addDays(today, 7), event: 'sin_dato_nuevo' };
  }
  // «No es un problema» lo decidió una persona: se respeta hasta su fecha.
  if (t.status === 'no_problema') return i.alive && t.waitUntil && t.waitUntil <= today ? { status: 'pendiente', returned: true, event: 'reaparece' } : null;
  // Un artículo que se vuelve a redactar vuelve a pedir su revisión: no es un problema que haya vuelto.
  if ((t.status === 'cerrada' || t.status === 'verificada') && i.alive && t.origin === 'articulo') return { status: 'pendiente', event: 'toca_otra_vez' };
  // Lo cerrado o verificado que reaparece. El plan crea otra propuesta: su tarea vieja no se reabre.
  if ((t.status === 'cerrada' || t.status === 'verificada') && i.alive && t.origin !== 'plan') return { status: 'pendiente', returned: true, event: 'reaparece' };
  return null;
}

export const EVENT_LABEL: Record<string, string> = {
  creada: 'Brain creó la tarea',
  hecha: 'Marcada como hecha',
  hoy_no: 'Aplazada',
  cliente: 'Espera al cliente',
  atascado: 'Pidió ayuda',
  respondida: 'Contestó a la duda',
  tiempo: 'Apuntó el tiempo',
  comentario: 'Comentó',
  no_problema: 'Marcada como «no es un problema»',
  reabierta: 'Reabierta',
  asignada: 'Cambió de responsable',
  brain_encargada: 'Pidió a Brain que lo haga',
  brain_por_revisar: 'Brain ha terminado: falta mirarlo',
  brain_parada: 'Brain se ha parado',
  brain_aceptada: 'Revisó lo que hizo Brain',
  brain_deshecha: 'Se deshizo lo que hizo Brain',
  brain_cancelada: 'Canceló el trabajo de Brain',
  brain_caducada: 'Nadie lo aprobó en siete días',
  encargo_cerrado: 'Se cerró su encargo',
  apuesta_retirada: 'Cerrada: ya no está en la estrategia',
  programa_parado: 'Cerrada: se pausó el programa de reseñas',
  cerrada_sola: 'Brain dejó de verlo y la cerró',
  fin_espera: 'Terminó la espera',
  verificada: 'Brain comprobó que está bien',
  falta: 'Brain comprobó que falta algo',
  sin_ver: 'Brain no puede verlo',
  sin_leer: 'La web no respondió',
  dada_por_buena: 'Dada por buena',
  pasa_estrategia: 'Cerrada: la lleva la estrategia',
  sigue_mal: 'Brain comprobó que sigue mal',
  sin_comprobacion: 'Cerrada: Brain no puede comprobarla',
  sin_dato_nuevo: 'Sin rastreo nuevo: se comprueba más tarde',
  toca_otra_vez: 'El artículo cambió: vuelve a tocar',
  reaparece: 'El problema ha vuelto'
};
