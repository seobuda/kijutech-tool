// Google Ads v2 · modelo único de TAREA (22 dic 2026; ESPECIFICACION R1, R3, R4, R10, D7, D8, D12 y D15).
// Puro: sin base de datos. Convierte los avisos de la bandeja (`TodayView`) en tareas con confianza, nivel, prioridad y una
// sola causa por tarea. Mi día, Qué hacer, Todas las cuentas y los contadores del menú leen TODOS de aquí: si una pantalla
// necesita otra cuenta, se cambia aquí, no se vuelve a contar allí.
import { guiaDe } from '@/lib/ads/finding-guide';
import type { FindingKind } from '@/lib/ads/finding-rules';
import type { TipoCuenta } from '@/lib/ads/palabras-tipo';

export type Confianza = 'confirmado' | 'probable' | 'por_comprobar';
export type Nivel = 'tu' | 'revision' | 'responsable';
/** `cambios`, `busquedas` y `tecnico` tienen su propia pantalla: un asunto está en un solo sitio (R4). */
export type Bandeja = 'hacer' | 'duda' | 'espera' | 'cambios' | 'busquedas' | 'tecnico';

export const CONFIANZA_LABEL: Record<Confianza, string> = { confirmado: 'Confirmado', probable: 'Probable', por_comprobar: 'Por comprobar' };
export const NIVEL_LABEL: Record<Nivel, string> = { tu: 'Puedes hacerlo tú', revision: 'Con revisión', responsable: 'Solo responsable' };

type Perfil = { confianza: Confianza; nivel: Nivel; prioridad: 1 | 2 | 3 | 4 | 5; minutos: number };
/**
 * Perfil de partida por tipo de aviso. El reparto de niveles es la propuesta inicial del diseño (Aprender) y queda
 * PROVISIONAL hasta que Enric la confirme (§11.4). Prioridad de R3: 1 medición · 2 parado · 3 ritmo · 4 gasto sin
 * resultado · 5 ahorro pequeño.
 */
export const PERFIL: Record<FindingKind, Perfil> = {
  medicion_rota: { confianza: 'por_comprobar', nivel: 'tu', prioridad: 1, minutos: 10 },
  lead_no_llega: { confianza: 'por_comprobar', nivel: 'tu', prioridad: 1, minutos: 10 },
  llamadas: { confianza: 'por_comprobar', nivel: 'tu', prioridad: 1, minutos: 5 },
  cuenta_no_sirve: { confianza: 'confirmado', nivel: 'responsable', prioridad: 2, minutos: 5 },
  pausado_aportaba: { confianza: 'confirmado', nivel: 'responsable', prioridad: 2, minutos: 5 },
  campana_parada_desbocada: { confianza: 'confirmado', nivel: 'revision', prioridad: 2, minutos: 15 },
  rechazo_con_gasto: { confianza: 'confirmado', nivel: 'revision', prioridad: 2, minutos: 15 },
  landing_caida: { confianza: 'por_comprobar', nivel: 'tu', prioridad: 2, minutos: 1 },
  lanzamiento: { confianza: 'probable', nivel: 'revision', prioridad: 2, minutos: 15 },
  ritmo_gasto: { confianza: 'confirmado', nivel: 'revision', prioridad: 3, minutos: 10 },
  caida_leads: { confianza: 'probable', nivel: 'revision', prioridad: 4, minutos: 15 },
  termino_come_gasto: { confianza: 'probable', nivel: 'tu', prioridad: 5, minutos: 5 },
  cambio_ajeno: { confianza: 'confirmado', nivel: 'tu', prioridad: 5, minutos: 2 },
  lote_terminos: { confianza: 'probable', nivel: 'tu', prioridad: 5, minutos: 10 },
  fuente_sin_datos: { confianza: 'confirmado', nivel: 'responsable', prioridad: 5, minutos: 5 }
};
const PERFIL_DESCONOCIDO: Perfil = { confianza: 'por_comprobar', nivel: 'revision', prioridad: 5, minutos: 10 };

/** Lo mínimo de un aviso (`FindingView`) y de su cuenta que necesita el modelo. */
export type AvisoIn = {
  id: string; kind: string; title: string; lines: string[]; accountId: string | null; accountName: string | null;
  campaignName: string | null; exposure: number | null; currency: string | null; confidence: string | null; daysOpen: number;
  uncheckedSince: string | null; spendingSpike?: boolean; severity: string; fyi: boolean; simulated: boolean;
  /** Qué mide `exposure` (ver `importeDe`). null o sin dato: no se enseña, porque no se sabe qué es. */
  importe?: Importe | null;
  /** Solo en `landing_caida`. */
  landing?: Landing | null;
};
/** Lo que mide el importe de un aviso. Cada regla mide una cosa: un desvío del mes rotulado «al día» sería una cifra falsa. */
export type Importe = 'gasto_dia' | 'exceso_dia' | 'exceso_mes' | 'desvio_mes';
export const IMPORTE_LABEL: Record<Importe, string> = { gasto_dia: 'de gasto al día', exceso_dia: 'de más en un día', exceso_mes: 'de más este mes', desvio_mes: 'de desvío este mes' };
export function importeDe(kind: string, causeKey: string): Importe | null {
  if (kind === 'landing_caida' || kind === 'rechazo_con_gasto') return 'gasto_dia';
  if (kind === 'ritmo_gasto') return 'desvio_mes';
  if (kind !== 'campana_parada_desbocada') return null;
  return causeKey.startsWith('desbocadames:') ? 'exceso_mes' : /^desbocada(dia)?:/.test(causeKey) ? 'exceso_dia' : null;
}
/** El importe ya formateado con su rótulo. Solo el gasto medio de un día se dice «/día»; si no se sabe qué mide, va sin unidad. */
export const importeTexto = (dinero: string, importe: Importe | null | undefined): string =>
  importe === 'gasto_dia' ? `${dinero}/día en riesgo` : importe ? `${dinero} ${IMPORTE_LABEL[importe]}` : `${dinero} en riesgo`;
/** Un aviso «Página de destino caída» son dos causas: la página no carga, o carga y le falta el formulario. */
export type Landing = { tipo: 'pagina' | 'formulario'; direccion: string };
/** De la clave de la causa (`landing:<cuenta>:<dirección>` o `formulario:<cuenta>:<dirección>`). Si no encaja, null: no se sabe. */
export function landingDe(kind: string, causeKey: string): Landing | null {
  const m = kind === 'landing_caida' ? /^(landing|formulario):[^:]+:(.+)$/.exec(causeKey) : null;
  return m ? { tipo: m[1] === 'landing' ? 'pagina' : 'formulario', direccion: m[2] } : null;
}
/** Cosas distintas que hay que mirar para dar por buena una tarea: direcciones en las páginas; en lo demás, avisos. */
export function comprobacionesDe(avisos: readonly { id: string; kind: string; landing?: Landing | null }[]): number {
  return new Set(avisos.map((a) => (a.landing ? `${a.landing.tipo}:${a.landing.direccion}` : a.id))).size;
}
export type CuentaIn = { id: string; clientId: string | null; clientName: string | null; accountType?: TipoCuenta };

export type Tarea = {
  /** Estable mientras viva la causa: `tipo:cuenta` o `tipo:grupo:cliente`. */
  id: string;
  kind: string;
  bandeja: Bandeja;
  titulo: string;
  porQue: string;
  /** Pruebas (R1). `confirmada: false` se marca a la vista como no confirmada. */
  pruebas: { texto: string; confirmada: boolean }[];
  pasos: string[];
  confianza: Confianza;
  nivel: Nivel;
  prioridad: number;
  minutos: number;
  /** null si la tarea es de un grupo de cuentas o de toda la agencia. */
  accountId: string | null;
  /** Nombre de la cuenta, o del cliente si agrupa varias. */
  ambito: string;
  accountIds: string[];
  /** Todas sus cuentas son tiendas: se habla de ventas. */
  tienda?: boolean;
  /** Avisos que agrupa; las respuestas se dan sobre ellos con el motor de siempre. */
  avisoIds: string[];
  /** Qué falla en `landing_caida`; null en los demás tipos o si no se sabe. */
  subcausa?: Landing['tipo'] | null;
  /** Cosas distintas que comprobar (ver `comprobacionesDe`). Con más de una no hay respuesta de un clic para todas. */
  comprobaciones?: number;
  /** En su unidad natural. Sin «dinero en riesgo» si no está confirmado (R3). */
  impacto: { valor: string; texto: string } | null;
  dias: number;
  /** Faltan los datos del día: Brain lo mira solo cuando lleguen (R1, D8). */
  esperaDatos: boolean;
  simulada: boolean;
};

const euros = (n: number, currency: string | null) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', currency: currency ?? 'EUR', maximumFractionDigits: n < 10 ? 2 : 0 }).format(n);

function perfilDe(a: AvisoIn): Perfil {
  const base = PERFIL[a.kind as FindingKind] ?? PERFIL_DESCONOCIDO;
  // Un gasto desbocado no es algo parado: es ritmo (R3, grupo 3).
  return a.kind === 'campana_parada_desbocada' && a.spendingSpike ? { ...base, prioridad: 3 } : base;
}

export function bandejaDe(a: AvisoIn, origen: 'abierto' | 'espera' | 'tecnico'): Bandeja {
  if (origen === 'tecnico' || a.kind === 'fuente_sin_datos') return 'tecnico';
  if (origen === 'espera') return 'espera';
  if (a.kind === 'cambio_ajeno') return 'cambios';
  if (a.kind === 'lote_terminos') return 'busquedas';
  if (a.uncheckedSince || a.kind === 'landing_caida' || a.fyi) return 'duda';
  if (a.kind === 'caida_leads' && (a.confidence === 'posible' || a.confidence === 'baja')) return 'duda';
  return 'hacer';
}

/** Los pasos de una página que carga pero ha perdido el formulario no son los de una página caída. */
const GUIA_FORMULARIO = {
  why: 'Si el formulario no está o no envía, el visitante no puede dejar sus datos y ese clic se pierde.',
  steps: [
    'Abre la página en el navegador y en el móvil y busca el formulario.',
    'Envía una prueba y comprueba que llega al CRM o al correo del cliente.',
    'Si no está o no envía, avisa a quien lleva la web con la dirección y la hora de la prueba.'
  ]
};
const tipoDe = (a: AvisoIn) => (a.landing?.tipo === 'formulario' ? `${a.kind}:formulario` : a.kind);

/** Avisos → tareas, con una sola causa por tarea. */
export function agrupa(avisos: AvisoIn[], cuentas: ReadonlyMap<string, CuentaIn>, bandeja: Bandeja): Tarea[] {
  const grupos = new Map<string, AvisoIn[]>();
  for (const a of avisos) {
    // Campañas distintas en pausa son causas distintas; páginas caídas o medición de una cuenta, la misma.
    const propia = ['pausado_aportaba', 'campana_parada_desbocada', 'lanzamiento', 'termino_come_gasto', 'cambio_ajeno'].includes(a.kind);
    const key = `${tipoDe(a)}:${a.accountId ?? 'agencia'}${propia ? `:${a.campaignName ?? a.id}` : ''}`;
    grupos.set(key, [...(grupos.get(key) ?? []), a]);
  }
  // Entre cuentas del mismo cliente solo se unen los avisos que pueden tener una causa común (la medición y la web).
  const COMUN = new Set(['medicion_rota', 'lead_no_llega', 'landing_caida']);
  const porCliente = new Map<string, string[]>();
  for (const [key, list] of grupos) {
    const c = list[0].accountId ? cuentas.get(list[0].accountId) : undefined;
    if (!c?.clientId || !COMUN.has(list[0].kind)) continue;
    const grupo = `${tipoDe(list[0])}:grupo:${c.clientId}`;
    porCliente.set(grupo, [...(porCliente.get(grupo) ?? []), key]);
  }
  for (const [key, partes] of porCliente) {
    if (partes.length < 2) continue;
    grupos.set(key, partes.flatMap((p) => grupos.get(p) ?? []));
    for (const p of partes) grupos.delete(p);
  }
  return [...grupos].map(([id, list]) => tareaDe(id, list, cuentas, bandeja));
}

function tareaDe(id: string, list: AvisoIn[], cuentas: ReadonlyMap<string, CuentaIn>, bandeja: Bandeja): Tarea {
  const first = [...list].sort((a, b) => (b.exposure ?? 0) - (a.exposure ?? 0) || b.daysOpen - a.daysOpen)[0];
  const perfil = perfilDe(first);
  const accountIds = [...new Set(list.map((a) => a.accountId).filter((x): x is string => Boolean(x)))];
  const varias = accountIds.length > 1;
  const cliente = first.accountId ? cuentas.get(first.accountId)?.clientName : null;
  // Con cuentas de tipos distintos en la misma tarea, la explicación general.
  const tienda = accountIds.length > 0 && accountIds.every((x) => cuentas.get(x)?.accountType === 'tienda');
  const guia = first.landing?.tipo === 'formulario' ? GUIA_FORMULARIO : guiaDe(first.kind, tienda ? 'tienda' : null);
  const esperaDatos = list.every((a) => Boolean(a.uncheckedSince));
  const confianza: Confianza = list.some((a) => a.uncheckedSince) ? 'por_comprobar' : perfil.confianza;
  const lineas = varias ? list.map((a) => `${a.accountName ?? 'Cuenta'}: ${a.title}`) : list.length > 1 ? list.map((a) => a.title) : first.lines;
  const pruebas = (lineas.length ? lineas : [first.title]).map((texto) => ({ texto, confirmada: true }));
  if (varias) pruebas.push({ texto: 'Sin confirmar: que en todas las cuentas sea la misma causa.', confirmada: false });
  if (esperaDatos) pruebas.push({ texto: 'Sin confirmar: faltan datos del día en Brain.', confirmada: false });
  // El exceso de hoy y el del peor día no se suman: son días distintos y el rótulo dice «en un día».
  const exposicion = first.importe === 'exceso_dia' ? (first.exposure ?? 0) : list.reduce((s, a) => s + (a.exposure ?? 0), 0);
  // Solo se suma lo que está en la misma moneda y mide lo mismo.
  const sumable = new Set(list.map((a) => `${a.currency}:${a.importe ?? ''}`)).size === 1;
  return {
    id, kind: first.kind, bandeja, titulo: varias ? `${accountIds.length} cuentas con el mismo aviso: ${first.title}` : first.title,
    // R1: si los datos son de otro día no se afirma lo que supondría el aviso; solo se dice que falta comprobarlo.
    porQue: confianza === 'por_comprobar' && perfil.confianza !== 'por_comprobar' ? 'Brain lo vio antes, pero hoy no ha podido comprobarlo.' : guia?.why ?? '', pasos: guia?.steps ?? [], pruebas, confianza,
    nivel: perfil.nivel, prioridad: perfil.prioridad, minutos: perfil.minutos,
    accountId: varias ? null : first.accountId, ambito: varias ? (cliente ?? 'Varias cuentas') : (first.accountName ?? 'Toda la agencia'),
    accountIds, tienda, avisoIds: list.map((a) => a.id), subcausa: first.landing?.tipo ?? null, comprobaciones: comprobacionesDe(list),
    impacto: varias
      ? { valor: String(accountIds.length), texto: 'cuentas con este aviso' }
      : confianza !== 'por_comprobar' && exposicion > 0 && sumable && first.importe ? { valor: euros(exposicion, first.currency), texto: IMPORTE_LABEL[first.importe] } : null,
    dias: Math.max(...list.map((a) => a.daysOpen)), esperaDatos, simulada: list.some((a) => a.simulated)
  };
}

/**
 * Tareas de «hacer» que se han respondido hoy, contadas igual que las pendientes. Lo deshecho o respondido a medias sigue
 * en la lista: no cuenta también como hecho.
 */
export function hechasDe(respondidos: readonly AvisoIn[], cuentas: readonly CuentaIn[], hacer: readonly Tarea[]): number {
  const pendiente = new Set(hacer.flatMap((t) => t.avisoIds));
  const causas = new Set(hacer.flatMap((t) => [t.id, ...t.accountIds.filter(() => t.id.includes(':grupo:')).map((id) => `${t.id.split(':grupo:')[0]}:${id}`)]));
  const suyos = respondidos.filter((a) => bandejaDe(a, 'abierto') === 'hacer');
  return agrupa(suyos, new Map(cuentas.map((c) => [c.id, c])), 'hacer').filter((t) => !causas.has(t.id) && !t.avisoIds.some((id) => pendiente.has(id))).length;
}

export type Tablero = Record<Bandeja, Tarea[]>;
export type BandejasIn<A extends AvisoIn = AvisoIn> = {
  urgent: A[]; overdue: A[]; decide: { decisions: A[]; fyi: A[]; below: A[] }; waiting: A[]; following: A[]; technical: A[]; lots: A[];
};

/** Orden de R3 y, dentro del grupo, por cuentas afectadas y antigüedad. El importe no ordena: hay monedas distintas y avisos sin importe. */
export function ordena(a: Tarea, b: Tarea): number {
  return a.prioridad - b.prioridad || b.accountIds.length - a.accountIds.length || b.dias - a.dias || a.titulo.localeCompare(b.titulo, 'es');
}

export function tablero(v: BandejasIn, cuentas: readonly CuentaIn[]): Tablero {
  const mapa = new Map(cuentas.map((c) => [c.id, c]));
  const cubos: Record<Bandeja, AvisoIn[]> = { hacer: [], duda: [], espera: [], cambios: [], busquedas: [], tecnico: [] };
  const mete = (list: AvisoIn[], origen: 'abierto' | 'espera' | 'tecnico') => list.forEach((a) => cubos[bandejaDe(a, origen)].push(a));
  mete([...v.urgent, ...v.overdue, ...v.decide.decisions, ...v.decide.fyi, ...v.decide.below, ...v.lots], 'abierto');
  mete([...v.waiting, ...v.following], 'espera');
  mete(v.technical, 'tecnico');
  const out = {} as Tablero;
  for (const b of Object.keys(cubos) as Bandeja[]) out[b] = agrupa(cubos[b], mapa, b).sort(ordena);
  return out;
}

/** Tareas de una cuenta, incluidas las de grupo que la afectan. */
export const deCuenta = (tareas: readonly Tarea[], accountId: string): Tarea[] => tareas.filter((t) => t.accountIds.includes(accountId));

/** Estado de una cuenta por tareas (R7): nunca por el objetivo provisional. */
export type EstadoCuenta = { estado: 'con_tarea' | 'por_comprobar' | 'sin_novedad'; tareas: number; principal: Tarea | null };
export function estadoCuenta(t: Pick<Tablero, 'hacer' | 'duda'>, accountId: string): EstadoCuenta {
  const hacer = deCuenta(t.hacer, accountId);
  if (hacer.length) return { estado: hacer.every((x) => x.confianza === 'por_comprobar') ? 'por_comprobar' : 'con_tarea', tareas: hacer.length, principal: hacer[0] };
  const duda = deCuenta(t.duda, accountId);
  return duda.length ? { estado: 'por_comprobar', tareas: 0, principal: duda[0] } : { estado: 'sin_novedad', tareas: 0, principal: null };
}

/** Por qué una cuenta no tiene tareas. Solo se dice que está bien si Brain la sigue y la ha comprobado hoy (R1). */
export function sinTareas(seguida: boolean, comprobada: boolean): string {
  if (!seguida) return 'Brain no sigue esta cuenta, así que no la comprueba ni sabe si está bien.';
  return comprobada ? 'Brain la ha comprobado y no ha visto nada que hacer.' : 'Brain no ha podido comprobarla hoy, así que no sabe si está bien.';
}
