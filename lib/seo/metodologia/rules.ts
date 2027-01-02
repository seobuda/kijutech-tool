// SEO · La metodología como columna vertebral del proyecto (docs/seo/DISENO-PANEL-METODOLOGIA-2026-12-13.md, 13 dic 2026).
// Pedido de Enric: «al entrar a un proyecto SEO quiero ver el proceso». Siete fases del trabajo de agencia, calculadas
// SIEMPRE con los datos actuales (los Facts del análisis inicial y tres recuentos), sin guardar un «hecho» que envejezca.
// PURO: sin base de datos ni red; se prueba en tests/seo-metodologia.test.ts. «Ahora» son reglas, sin IA.
import { blockers, CONN_LABEL, connections, type Facts } from '@/lib/seo/arranque/rules';

export const PHASE_KEYS = ['negocio', 'competencia', 'palabras', 'web', 'datos', 'contenido', 'plan'] as const;
export type PhaseKey = (typeof PHASE_KEYS)[number];

export const PHASE_LABEL: Record<PhaseKey, string> = {
  negocio: 'Negocio y sector',
  competencia: 'Competencia',
  palabras: 'Palabras clave',
  web: 'Web',
  datos: 'Datos y rendimiento',
  contenido: 'Estrategia',
  plan: 'Rumbo del año'
};

/** Lo primero de la estrategia, igual en la fase, en «Ahora» y en la cartera. */
export const STRATEGY_TODO = 'Pon el objetivo y propón la estrategia';

/** Sección del proyecto donde se trabaja cada fase (rutas existentes; no se cambia ninguna dirección). */
export const PHASE_SECTION: Record<PhaseKey, string> = {
  negocio: 'expediente',
  competencia: 'palabras?vista=competencia',
  palabras: 'palabras',
  web: 'salud',
  datos: 'vivo',
  plan: 'servicio',
  contenido: 'estrategia'
};

export type PhaseStatus = 'hecho' | 'te_toca' | 'en_curso' | 'pendiente' | 'sin_datos' | 'sin_web' | 'bloqueado';
/** Lo que lee en «Ahora» quien no puede decidir la fase. */
const nowText = (p: PhaseRow): string => {
  if (!p.espera) return p.note;
  if (p.key === 'plan') return p.status === 'te_toca' ? 'Rumbo del año, pendiente de dirección' : 'Sin rumbo del año; lo pide dirección';
  return p.status === 'te_toca' ? 'Estrategia propuesta, pendiente de dirección' : 'Sin estrategia; la propone dirección';
};
export const PHASE_DONE: PhaseStatus[] = ['hecho', 'sin_datos', 'sin_web'];

export type PhaseExtras = {
  /** Rumbo del año (plan de servicio del Jefe SEO) más avanzado que exista. */
  plan: 'ninguno' | 'sombra' | 'propuesto' | 'aprobado';
  /** Estrategia (ciclos). */
  cycle: 'ninguno' | 'propuesto' | 'activo';
  /** Briefs preparados (borrador, listo o usado). */
  briefs: number;
  /** Hay posiciones medidas al menos una vez. */
  positionsMeasured: boolean;
};

/** `espera`: le toca a dirección y quien mira no puede decidirlo. */
export type PhaseRow = { key: PhaseKey; status: PhaseStatus; note: string; espera?: boolean };
/** Fases que solo decide un administrador. */
export const PHASE_ADMIN: PhaseKey[] = ['contenido', 'plan'];
export const phasesFor = (rows: PhaseRow[], isAdmin: boolean): PhaseRow[] => (isAdmin ? rows : rows.map((r) => (['te_toca', 'pendiente'].includes(r.status) && PHASE_ADMIN.includes(r.key) ? { ...r, espera: true } : r)));

export function evaluatePhases(f: Facts, x: PhaseExtras): PhaseRow[] {
  const out: PhaseRow[] = [];
  const row = (key: PhaseKey, status: PhaseStatus, note: string) => out.push({ key, status, note });
  const pendingComps = f.competidores.propuestos;
  // Lo que un administrador saltó en el análisis («Continuar sin esto», «Seguir sin web») cuenta como resuelto aquí también.
  const skip = (k: string) => f.skipped.includes(k);

  // 1. Negocio y sector
  if (skip('stage:negocio') && !f.negocio.confirmado) row('negocio', 'sin_datos', 'Se sigue sin confirmar el negocio');
  else if (f.negocio.confirmado) row('negocio', 'hecho', f.negocio.porTemas ? 'Temas confirmados' : 'Servicios y zona confirmados');
  else if (f.negocio.propuesto) row('negocio', 'te_toca', f.negocio.porTemas ? 'Confirma los temas de la web' : 'Confirma servicios y zona propuestos');
  else row('negocio', f.web.url && f.crawl !== 'nunca' ? 'en_curso' : 'pendiente', f.web.url ? (f.crawl === 'nunca' ? 'Sale solo al rastrear la web' : 'Propuesta desde la web en preparación') : 'Rellena servicios y zona en el Expediente');

  // 2. Competencia
  if (f.competidores.confirmados >= 3) row('competencia', 'hecho', `${f.competidores.confirmados} competidores confirmados`);
  else if (pendingComps > 0) row('competencia', 'te_toca', `Confirma ${pendingComps} competidor${pendingComps === 1 ? '' : 'es'} propuesto${pendingComps === 1 ? '' : 's'}`);
  else if (skip('stage:mercado')) row('competencia', 'sin_datos', 'Se sigue sin buscar más');
  else if (!f.dataforseo) row('competencia', 'bloqueado', 'Falta conectar DataForSEO');
  else if (!f.negocio.confirmado) row('competencia', 'pendiente', 'Espera a confirmar el negocio');
  else row('competencia', 'en_curso', `Buscando competencia (${f.competidores.confirmados} confirmados)`);

  // 3. Palabras clave (sin historial de Search Console basta la demanda con volumen)
  if (f.temas > 0 && f.volumenes > 0) row('palabras', 'hecho', `${f.temas} temas · ${f.volumenes} búsquedas con volumen`);
  else if (f.volumenes > 0 && f.gsc !== 'con_datos' && f.gsc !== 'sin_descargar') row('palabras', 'hecho', `${f.volumenes} búsquedas con volumen; sin mapa por falta de historial`);
  else if (skip('stage:mapa')) row('palabras', 'sin_datos', 'Se sigue sin mapa de palabras');
  else if (f.temas > 0 || f.volumenes > 0) row('palabras', 'en_curso', f.temas > 0 ? `${f.temas} temas; falta la demanda` : `${f.volumenes} búsquedas con volumen; falta el mapa`);
  else row('palabras', 'pendiente', 'Sin mapa de temas ni demanda todavía');

  // 4. Web
  if (!f.web.url) row('web', 'sin_web', 'Proyecto sin web');
  else if (f.crawl === 'reciente') row('web', 'hecho', 'Auditoría al día');
  else if (f.crawl === 'antiguo') row('web', 'hecho', 'Auditoría de hace más de 30 días');
  else if (f.crawl === 'en_curso') row('web', 'en_curso', 'Rastreando la web');
  else if (skip('stage:web')) row('web', 'sin_datos', 'Se sigue sin auditar la web');
  else if (f.crawl === 'error') row('web', 'bloqueado', 'El rastreo falló');
  else row('web', 'pendiente', 'Web sin rastrear');

  // 5. Datos y rendimiento
  if ((f.gsc === 'sin_asignar' || f.gsc === 'error') && (skip('conn:search_console') || skip('stage:datos'))) row('datos', 'sin_datos', 'Se sigue sin Search Console');
  else if (f.gsc === 'sin_asignar') row('datos', 'bloqueado', 'Falta Search Console');
  else if (f.gsc === 'error') row('datos', 'bloqueado', 'Search Console sin permiso');
  else if (skip('stage:datos') && f.gsc !== 'con_datos') row('datos', 'sin_datos', 'Se sigue sin datos de Search Console');
  else if (f.gsc === 'sin_descargar') row('datos', 'en_curso', 'Descargando Search Console');
  else if (f.gsc === 'propiedad_nueva' || f.gsc === 'poco_trafico') row('datos', 'sin_datos', f.gsc === 'propiedad_nueva' ? 'Search Console con poco historial' : 'Muy poco tráfico para analizar');
  else if (!x.positionsMeasured) row('datos', 'en_curso', 'Search Console listo; faltan posiciones');
  else row('datos', 'hecho', f.analytics ? 'Search Console, posiciones y Analytics' : 'Search Console y posiciones; sin Analytics');

  // 6. Estrategia: objetivo → propuesta → aprobar. No espera al rumbo del año, que solo orienta (26 dic 2026).
  if (x.cycle === 'activo') row('contenido', 'hecho', x.briefs > 0 ? `Estrategia en marcha · ${x.briefs} brief${x.briefs === 1 ? '' : 's'}` : 'Estrategia en marcha');
  else if (x.cycle === 'propuesto') row('contenido', 'te_toca', 'Decide la estrategia propuesta');
  else row('contenido', 'pendiente', STRATEGY_TODO);

  // 7. Rumbo del año (plan de servicio del Jefe SEO)
  if (x.plan === 'aprobado') row('plan', 'hecho', 'Rumbo del año aprobado');
  else if (x.plan === 'sombra' || x.plan === 'propuesto') row('plan', 'te_toca', 'Revisa el rumbo del año');
  else row('plan', 'pendiente', 'Pide el rumbo del año');

  return out;
}

/** Fase actual: la primera sin terminar (0-based) o null si las siete están hechas. */
export function phaseProgress(rows: PhaseRow[]): { done: number; total: number; current: PhaseRow | null; index: number | null } {
  const i = rows.findIndex((r) => !PHASE_DONE.includes(r.status));
  return { done: rows.filter((r) => PHASE_DONE.includes(r.status)).length, total: rows.length, current: i === -1 ? null : rows[i], index: i === -1 ? null : i };
}

export type NowLine = { key: string; text: string; tone: 'accion' | 'grave' | 'info'; href?: string; action?: 'empezar' };

export type NowInput = {
  facts: Facts;
  phases: PhaseRow[];
  /** Hay ejecución del análisis inicial (abierta o completada). */
  started: boolean;
  criticos: number;
  mesPropuestas: number;
  mesHoras: number;
  base: string;
  /** Ficha del cliente del proyecto (`/dashboard/clientes/<id>`), si tiene cliente: allí se comprueban los accesos de Google. */
  clientBase?: string | null;
};


/**
 * «Ahora»: hasta 3 líneas por prioridad (diseño §3.3). Cada una lleva enlace o botón; ninguna pasa de 14 palabras
 * (presupuesto de la skill contenido-interfaz: lo comprueba la prueba).
 */
export function nowLines(i: NowInput): NowLine[] {
  const out: NowLine[] = [];
  // SEO v2 (26 dic 2026): sin ejecución del análisis pero con fases hechas, el proyecto SÍ está analizado: no se contradice.
  const analysed = i.started || i.phases.some((r) => r.status === 'hecho');
  if (!analysed) out.push({ key: 'empezar', text: 'Proyecto sin analizar', tone: 'accion', action: 'empezar' });
  for (const b of blockers(connections(i.facts))) {
    // Search Console asignado pero sin permiso no se arregla en Editar proyecto: se da acceso en Search Console y se
    // comprueba en la ficha del cliente → Webs y cuentas («Comprobar accesos»). Auditoría UX, 13 dic 2026.
    if (b.key === 'search_console' && b.status === 'error') out.push({ key: `conn:${b.key}`, text: 'Search Console sin permiso', tone: 'accion', href: i.clientBase ? `${i.clientBase}?tab=webs` : `${i.base}/edit` });
    else out.push({ key: `conn:${b.key}`, text: `Falta: ${CONN_LABEL[b.key]}`, tone: 'accion', href: `${i.base}/edit` }); // web, Search Console y horas se ponen en Editar proyecto
  }
  for (const p of i.phases.filter((r) => r.status === 'te_toca')) out.push({ key: `fase:${p.key}`, text: nowText(p), tone: p.espera ? 'info' : 'accion', href: `${i.base}/${PHASE_SECTION[p.key]}` });
  // La primera fase sin resolver, si nada de lo anterior la nombra: lo que espera a una persona (pendiente o bloqueada) o, si
  // el sistema trabaja, «En marcha». Así «Nada pendiente» solo sale con las 7 fases resueltas (auditoría UX A1).
  const cur = analysed ? i.phases.find((r) => !PHASE_DONE.includes(r.status)) : undefined;
  if (cur && !out.some((l) => l.key === `fase:${cur.key}`) && !(cur.key === 'datos' && out.some((l) => l.key === 'conn:search_console')) && !(cur.key === 'web' && out.some((l) => l.key === 'conn:web')))
    out.push(cur.status === 'en_curso' ? { key: `fase:${cur.key}`, text: `En marcha: ${cur.note}`, tone: 'info', href: `${i.base}/${PHASE_SECTION[cur.key]}` } : { key: `fase:${cur.key}`, text: nowText(cur), tone: cur.espera ? 'info' : 'accion', href: `${i.base}/${PHASE_SECTION[cur.key]}` });
  if (i.criticos > 0) out.push({ key: 'criticos', text: `${i.criticos} problema${i.criticos === 1 ? '' : 's'} grave${i.criticos === 1 ? '' : 's'} en la web`, tone: 'grave', href: `${i.base}/salud` });
  if (i.mesPropuestas > 0) out.push({ key: 'mes', text: `${i.mesPropuestas} propuesta${i.mesPropuestas === 1 ? '' : 's'} este mes · ${String(Math.round(i.mesHoras * 10) / 10).replace('.', ',')} h`, tone: 'info', href: `${i.base}/plan` });
  return out.length ? out.slice(0, 3) : [{ key: 'nada', text: 'Nada pendiente', tone: 'info' }];
}

// --- Proyecto sin web → brief de la web demo (diseño §4, paso A) ------------------------------------------------------
// Hecho por CÓDIGO (sin IA, 0 $): junta lo que el proyecto ya sabe para que el agente de Desarrollo web (o una persona)
// monte una demo. El SEO no llama al módulo Web (barreras de arquitectura): se copia el brief y se lleva a Webs.
export type DemoBriefInput = {
  name: string;
  negocio: string | null;
  servicios: string[];
  zona: string | null;
  publico: string | null;
  telefono: string | null;
  competidores: { name: string; domain: string | null }[];
  busquedas: { keyword: string; volume: number | null }[];
};

export function buildDemoBrief(i: DemoBriefInput): string {
  const lines: string[] = [`# Web demo: ${i.name}`, ''];
  lines.push(`- A qué se dedica: ${i.negocio ?? 'sin confirmar'}`);
  lines.push(`- Zona: ${i.zona ?? 'sin confirmar'}`);
  if (i.publico) lines.push(`- Público: ${i.publico}`);
  if (i.telefono) lines.push(`- Teléfono: ${i.telefono}`);
  lines.push('', '## Páginas');
  lines.push('- Inicio: propuesta de valor, servicios, zona, prueba social y llamada a contactar');
  for (const s of i.servicios.slice(0, 12)) lines.push(`- ${s}${i.zona ? ` en ${i.zona}` : ''}: una página por servicio`);
  lines.push('- Contacto: teléfono, formulario y mapa');
  if (i.busquedas.length) {
    lines.push('', '## Búsquedas que debe cubrir (volumen mensual)');
    for (const b of i.busquedas.slice(0, 15)) lines.push(`- ${b.keyword}${b.volume != null ? ` (${b.volume})` : ''}`);
  }
  if (i.competidores.length) {
    lines.push('', '## Competidores de referencia');
    for (const c of i.competidores.slice(0, 6)) lines.push(`- ${c.name}${c.domain ? ` (${c.domain})` : ''}`);
  }
  return lines.join('\n');
}
