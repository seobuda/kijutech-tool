// Estrategia SEO · lo que se enseña y a quién (26 dic 2026). PURO: sin base de datos ni pantalla.
import type { Tono } from '@/components/ui/piezas';
import type { ActiveStrategy, Answer3, DataAnswer, Falta, ProposalView, StrategyBet, StrategyDoc, StrategyFigure, StrategyGoal } from '@/lib/seo/estrategia/contrato';

/** Campos de formulario: 16 px en el móvil para que no se amplíe solo. Aquí, y no en accion.tsx, para que valga también en el servidor. */
export const CAMPO = 'block min-h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-base font-normal focus-visible:outline-2 focus-visible:outline-ring sm:text-sm';

/** El coste solo viaja al navegador de un administrador: para los demás se vacía aquí, en el servidor. */
export function docFor(doc: StrategyDoc, isAdmin: boolean): StrategyDoc {
  return isAdmin ? doc : { ...doc, cost: { aiUsd: null, dataUsd: null, note: '' } };
}
export const proposalFor = (p: ProposalView, isAdmin: boolean): ProposalView => ({ ...p, doc: docFor(p.doc, isAdmin) });
export const activeFor = (a: ActiveStrategy, isAdmin: boolean): ActiveStrategy => ({ ...a, doc: docFor(a.doc, isAdmin) });

export const nf = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
export const horas = (v: number) => `${nf(v)} h`;
export const usd = (v: number) => `${v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
/** Un día («AAAA-MM-DD») se enseña tal cual; un instante, en el día que era en España. */
export const fecha = (x: string) => new Date(x.length > 10 ? x : `${x}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: x.length > 10 ? 'Europe/Madrid' : 'UTC' });

/** Hoy en España. */
export const hoy = (now = new Date()): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(now);

/** La siguiente se puede preparar en las últimas cuatro semanas de la actual o si ya ha terminado (lo mismo que admite el servidor). */
export const tocaPreparar = (endsOn: string, now = new Date()): boolean => Date.parse(endsOn) - Date.parse(now.toISOString().slice(0, 10)) <= 28 * 86_400_000;

/** ¿Es el mismo objetivo? Las cifras guardadas pueden venir redondeadas. */
export function mismoObjetivo(a: StrategyGoal, b: StrategyGoal): boolean {
  const cifra = (x: number | null, y: number | null) => (x == null || y == null ? x === y : Math.abs(x - y) < 0.01);
  return a.objectiveId === b.objectiveId && a.title === b.title && a.kpiKey === b.kpiKey && a.dueOn === b.dueOn && a.provisional === b.provisional && cifra(a.baseline, b.baseline) && cifra(a.low, b.low) && cifra(a.target, b.target) && cifra(a.high, b.high);
}

/**
 * Con qué se rellena el formulario. En marcha, con el objetivo del cliente de hoy y no con la copia que se aprobó: guardar la copia
 * desharía un cambio hecho en otra pantalla.
 */
export const objetivoAEditar = (goal: StrategyGoal | null, vigente: StrategyGoal | null | undefined, enMarcha?: boolean): StrategyGoal | null => (enMarcha ? (vigente ?? goal) : (goal ?? vigente)) ?? null;

/** Lunes de la semana de una fecha «AAAA-MM-DD». */
export function lunes(ymd: string): string {
  const d = new Date(`${ymd.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Coste previsto: nulo si no se conoce ninguno de los dos (nunca «0 $» por no saberlo). */
export function costeTotal(doc: StrategyDoc): number | null {
  const { aiUsd, dataUsd } = doc.cost;
  return aiUsd == null && dataUsd == null ? null : (aiUsd ?? 0) + (dataUsd ?? 0);
}

/** Las que siguen, primero; las retiradas, al final. */
export const retiradasAlFinal = <T extends { status: string }>(bets: T[]): T[] => [...bets].sort((x, y) => Number(x.status === 'cancelada') - Number(y.status === 'cancelada'));
/** La bajada de lo que está en marcha: si se ha cambiado una apuesta, el resumen aprobado ya no vale y se cuentan las activas. */
export function resumenActiva(a: Pick<ActiveStrategy, 'bets' | 'doc'>): string {
  if (!a.bets.some((b) => b.status === 'cancelada')) return a.doc.summary;
  const xs = a.bets.filter((b) => b.status === 'activa').map((b) => b.title.charAt(0).toLowerCase() + b.title.slice(1));
  return !xs.length ? 'No queda ninguna apuesta activa.' : `${xs.length === 1 ? 'Una apuesta' : `${xs.length} apuestas`}: ${enumera(xs)}.`;
}

/** Qué cuenta cada cifra, dicho con la meta. */
const MIDE: Record<string, string> = { gsc_clicks: 'clics al mes', gsc_impressions: 'impresiones al mes', gsc_ctr: '% de CTR', gsc_position: 'de posición media', ga4_organic: 'visitas orgánicas al mes', ga4_sessions: 'visitas al mes', ga4_keyEvents: 'contactos al mes', ga4_engagement: '% de interacción', ga4_ai: 'visitas al mes desde asistentes de IA', ga4_users: 'usuarios al mes', gbp_views: 'vistas de la ficha al mes', gbp_calls: 'llamadas al mes', gbp_website: 'clics a la web al mes', gbp_directions: 'rutas pedidas al mes', gbp_messages: 'mensajes al mes', gbp_bookings: 'reservas al mes' };
/** Cifras que no son un recuento: llevan decimales y cambian en unidades pequeñas. */
const PROPORCION = ['gsc_ctr', 'gsc_position', 'ga4_engagement'];
/** Un recuento se enseña sin decimales («1.404 clics», no «1.403,7»). */
export const cifraDe = (kpiKey: string | null, v: number): string => nf(kpiKey && !PROPORCION.includes(kpiKey) ? Math.round(v) : v);

/** ¿La cifra de partida ya no es la de hoy? Cuenta desde un 10 %, y desde 10 unidades para no avisar por casualidades. */
export function partidaVieja(g: StrategyGoal | null | undefined, ahora: { value: number } | null | undefined): boolean {
  if (!g?.kpiKey || g.baseline == null || !ahora) return false;
  const d = Math.abs(ahora.value - g.baseline);
  return d >= Math.abs(g.baseline) * 0.1 && d >= (PROPORCION.includes(g.kpiKey) ? 1 : 10);
}

/** Meta que sale de lo que prevén las apuestas, solo cuando se mide en clics y alguna los prevé. */
export function metaPrevista(kpiKey: string | null | undefined, hoy: number, bets: Pick<StrategyBet, 'expect'>[]): { low: number; target: number; high: number } | null {
  const xs = bets.map((b) => b.expect).filter((e) => e.mode === 'clics' && e.low != null && e.high != null);
  if (kpiKey !== 'gsc_clicks' || !xs.length) return null;
  const con = (f: (e: (typeof xs)[number]) => number) => Math.round(hoy + xs.reduce((a, e) => a + f(e), 0));
  return { low: con((e) => e.low!), target: con((e) => e.mid ?? (e.low! + e.high!) / 2), high: con((e) => e.high!) };
}

/** «De 9 a entre 11 y 16 contactos al mes». Sin cifra de partida, solo la meta. */
export function metaTexto(g: StrategyGoal): string | null {
  if (g.target == null) return null;
  const n = (v: number) => cifraDe(g.kpiKey, v);
  const meta = g.low != null && g.high != null && g.low !== g.high ? `entre ${n(Math.min(g.low, g.high))} y ${n(Math.max(g.low, g.high))}` : n(g.target);
  const que = g.kpiKey && MIDE[g.kpiKey] ? ` ${MIDE[g.kpiKey]}` : '';
  return g.baseline == null ? `Meta: ${meta}${que}` : `De ${n(g.baseline)} a ${meta}${que}`;
}

/** Por debajo de esto, un cambio puede ser casualidad y no se colorea. */
const MINIMO: Record<StrategyFigure['unit'], number> = { clics: 30, impresiones: 300, posicion: 0, contactos: 10, resenas: 10, paginas: 10, numero: 10 };
/** Días de antigüedad con los que una cifra sigue al día: Google, cinco; lo que se lee una vez al mes, 35. */
const FRESCO: Record<StrategyFigure['unit'], number> = { clics: 5, impresiones: 5, posicion: 5, contactos: 35, resenas: 35, paginas: 35, numero: 35 };

/** Cambio escrito frente al inicio. Color solo si cambia al menos un 10 %, hay volumen y el dato está al día. En posición, bajar es mejorar. */
export function cambio(start: StrategyFigure, now: StrategyFigure | undefined, i: { today: string; clics: number | null }): { text: string; tone: 'bien' | 'mal' | 'neutro' } | null {
  if (start.value == null || now?.value == null) return null;
  const d = now.value - start.value;
  const viejo = !now.asOf || (Date.parse(i.today) - Date.parse(now.asOf.slice(0, 10))) / 86_400_000 > FRESCO[start.unit];
  const cola = viejo && now.asOf ? ` · a ${fecha(now.asOf)}` : '';
  if (Math.abs(d) < 0.05) return { text: `igual que al inicio${cola}`, tone: 'neutro' };
  const pos = start.unit === 'posicion';
  const mejor = pos ? d < 0 : d > 0;
  const n = nf(Math.abs(d));
  const volumen = pos ? (i.clics ?? 0) >= MINIMO.clics : Math.max(start.value, now.value) >= MINIMO[start.unit];
  const fuerte = Math.abs(d) >= Math.abs(start.value) * 0.1;
  return { text: `${pos ? `${n} ${n === '1' ? 'puesto' : 'puestos'} ${mejor ? 'mejor' : 'peor'}` : `${n} ${d > 0 ? 'más' : 'menos'}`} que al inicio${cola}`, tone: !viejo && volumen && fuerte ? (mejor ? 'bien' : 'mal') : 'neutro' };
}

/** Cuánto hay detrás de una previsión, en pocas palabras. */
export const SEGURIDAD: Record<StrategyBet['expect']['mode'], string> = { clics: 'Calculado con datos de la web', posiciones: 'Orientativo: hay poco tráfico', sin_base: 'Sin base para prever visitas', propio: 'Se mide el trabajo, no las visitas' };

/** Dónde se pone lo que falta para aprobar. */
export const FALTA: Record<Falta, { text: string; donde: string; href: (projectId: string) => string }> = {
  objetivo: { text: 'el objetivo del cliente', donde: 'Poner el objetivo', href: () => '#objetivo' },
  horas: { text: 'las horas al mes', donde: 'Editar proyecto', href: (p) => `/dashboard/projects/${p}/edit` },
  cliente: { text: 'el cliente', donde: 'Editar proyecto', href: (p) => `/dashboard/projects/${p}/edit` },
  web: { text: 'conectar la web', donde: 'Conectar la web', href: (p) => `/dashboard/webs/conectar?proyecto=${p}` }
};

type Etiqueta = { l: string; t: Tono };
export const DATOS: Record<DataAnswer['state'], Etiqueta> = { bien: { l: 'Fiables', t: 'neutro' }, faltan: { l: 'Faltan', t: 'aviso' }, tarde: { l: 'Llegan tarde', t: 'aviso' } };
export const HECHO: Record<Answer3['done']['state'], Etiqueta> = { sin_empezar: { l: 'Sin empezar', t: 'neutro' }, en_marcha: { l: 'En marcha', t: 'info' }, retraso: { l: 'Con retraso', t: 'aviso' }, no_se_hace: { l: 'No se está haciendo', t: 'mal' }, terminado: { l: 'Terminado', t: 'neutro' } };
/** Azul: es una pista, todavía no un resultado. El verde queda para lo medido. */
export const SENAL: Record<Answer3['signal']['state'], Etiqueta> = {
  pronto: { l: 'Aún es pronto', t: 'neutro' },
  buena_senal: { l: 'Buena señal', t: 'info' },
  sin_senal: { l: 'Sin señal todavía', t: 'aviso' },
  pocos_datos: { l: 'Pocos datos', t: 'neutro' },
  no_medible: { l: 'No se puede medir', t: 'neutro' },
  sin_juzgar: { l: 'Sin juzgar', t: 'neutro' }
};
export const RESULTADO: Record<Exclude<Answer3['result']['state'], 'buena_senal' | 'sin_senal'>, Etiqueta> = {
  pronto: { l: 'Aún es pronto', t: 'neutro' },
  funciona: { l: 'Funciona', t: 'bien' },
  no_funciona: { l: 'No funciona', t: 'mal' },
  no_concluyente: { l: 'No concluyente', t: 'neutro' },
  no_medible: { l: 'No se puede medir', t: 'neutro' },
  sin_juzgar: { l: 'Sin juzgar', t: 'neutro' }
};
export const resultado = (s: Answer3['result']['state']): Etiqueta | undefined => (RESULTADO as Record<string, Etiqueta>)[s];
export const TRABAJO: Record<string, Etiqueta> = { previsto: { l: 'Previsto', t: 'neutro' }, aprobado: { l: 'Previsto', t: 'neutro' }, encargado: { l: 'En marcha', t: 'info' }, hecho: { l: 'Hecho', t: 'neutro' }, saltado: { l: 'Retirado', t: 'neutro' } };
export const AREA: Record<string, Etiqueta> = { bien: { l: 'Bien', t: 'neutro' }, flojo: { l: 'Flojo', t: 'aviso' }, mal: { l: 'Mal', t: 'mal' }, sin_dato: { l: 'Sin dato', t: 'neutro' } };
export const DECISION: Record<string, string> = { atacar: 'Trabajar ahora', mantener: 'Mantener', aplazar: 'Más adelante' };

export type PorPoner = { key: 'cliente' | 'horas' | 'web' | 'search_console'; text: string };
/** Lo que conviene tener antes de proponer; todo se pone en Editar proyecto. */
export function faltaPara(p: { client: boolean; monthlyHours: number | null; web: boolean; searchConsole: boolean }): PorPoner[] {
  const out: PorPoner[] = [];
  if (!p.client) out.push({ key: 'cliente', text: 'el cliente' });
  if (p.monthlyHours == null) out.push({ key: 'horas', text: 'las horas al mes' });
  if (!p.web) out.push({ key: 'web', text: 'la web' });
  if (!p.searchConsole) out.push({ key: 'search_console', text: 'Search Console' });
  return out;
}
/** «Falta el cliente», «Faltan las horas al mes», «Faltan el cliente y la web». */
export const loQueFalta = (xs: string[]) => `${xs.length > 1 || /^l[ao]s /.test(xs[0] ?? '') ? 'Faltan' : 'Falta'} ${enumera(xs)}`;
export const enumera = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);

/** Horas que ni son de una apuesta ni de Arreglos ni de reseñas: sin ellas, la suma no da el total. */
export function sinRepartir(h: StrategyDoc['hours']): number {
  return h.total == null ? 0 : Math.max(0, Math.round((h.total - h.bets - h.reserve - h.recommendations) * 10) / 10);
}

const TEMAS: Record<string, string> = { cimientos: 'trabajos de base', contenido_cadencia: 'artículos', refuerzo_al_alcance: 'páginas que reforzar', paginas_servicio_zona: 'páginas de zona', local_ficha_resenas: 'mejoras en la ficha', autoridad_enlaces: 'webs que contactar', datos_estructurados: 'plantillas', recuperacion_contenido: 'páginas que poner al día', paginas_servicio: 'páginas de servicio', enlazado_interno: 'enlaces internos', conversion: 'páginas que revisar' };
/** «8 enlaces internos: a, b y 6 más». Hasta dos temas, sus nombres. */
export function resumeTemas(b: Pick<StrategyBet, 'playbook' | 'topics'>): string {
  const xs = b.topics.map((t) => t.title);
  if (!xs.length) return 'Sin temas';
  if (xs.length <= 2) return xs.join(' y ');
  // «Enlazar: Implantes» → «Implantes»: el tipo de trabajo ya lo dice la cuenta.
  const corto = (x: string) => { const y = x.replace(/^\p{L}{3,14}: +/u, ''); return y.length > 48 ? `${y.slice(0, 47).trimEnd()}…` : y; };
  return `${xs.length} ${TEMAS[b.playbook] ?? 'temas'}: ${xs.slice(0, 2).map(corto).join(', ')} y ${xs.length - 2} más`;
}

/** Antes y después de una apuesta: solo lo que cambia. */
export function antesDespues(from: StrategyBet, to: StrategyBet | null): { label: string; antes: string; despues: string }[] {
  const temas = (b: StrategyBet) => b.topics.map((t) => t.title).join('|');
  return [
    { label: 'Apuesta', antes: from.title, despues: to?.title ?? 'Se retira' },
    { label: 'Horas', antes: horas(from.hours), despues: to ? horas(to.hours) : 'Pasan a otra apuesta o a Arreglos' },
    ...(to ? [...(temas(from) === temas(to) ? [] : [{ label: 'Temas', antes: resumeTemas(from), despues: resumeTemas(to) }]), { label: 'Qué esperamos', antes: from.expect.text, despues: to.expect.text }] : [])
  ].filter((f) => f.antes !== f.despues);
}
