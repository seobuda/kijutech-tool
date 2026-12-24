// Google Ads · vistas de pantalla (Product Architect, piloto del 1 dic 2026; regla PA-PRES-01 «una vista, una pregunta»).
// Cada pantalla larga se parte en vistas con `?vista=`; cada vista declara la pregunta operativa a la que responde.
// Puro: sin base de datos ni dependencias de servidor (lo usan componentes de cliente, de servidor y las pruebas).

export type VistaDef<K extends string = string> = { key: K; label: string; question: string; adminOnly?: boolean };

/** Hoy: lo que hay que hacer, lo que espera a otros, lo que ha pasado y lo técnico (solo administración). */
export const HOY_VISTAS = [
  { key: 'hacer', label: 'Por hacer', question: '¿Qué tengo que hacer hoy, y en qué orden?' },
  { key: 'espera', label: 'En espera', question: '¿Qué está parado esperando a otros o a que se confirme?' },
  { key: 'actividad', label: 'Actividad', question: '¿Qué ha pasado en las cuentas sin que yo lo pidiera?' },
  { key: 'tecnico', label: 'Técnico', question: '¿Están funcionando nuestras descargas?', adminOnly: true }
] as const satisfies readonly VistaDef[];
export type HoyVista = (typeof HOY_VISTAS)[number]['key'];

/** Cuenta · Resumen: cómo está la cuenta, y el guion del día de revisión. */
export const RESUMEN_VISTAS = [
  { key: 'estado', label: 'Estado', question: '¿Cómo está esta cuenta y qué tengo que hacer en ella ahora?' },
  { key: 'revision', label: 'Revisión', question: 'Hoy toca la revisión: ¿qué repaso, en orden, y cómo la cierro?' }
] as const satisfies readonly VistaDef[];
export type ResumenVista = (typeof RESUMEN_VISTAS)[number]['key'];

/** Ajustes (1 dic 2026, petición de Enric: once bloques apilados). Toda la pantalla es de administración. */
export const AJUSTES_VISTAS = [
  { key: 'conexion', label: 'Conexión y cuentas', question: '¿Está conectada la herramienta y qué cuentas sigue?' },
  { key: 'descarga', label: 'Descarga y cupo', question: '¿Se están bajando los datos y cuánto cupo de la API queda hoy?' },
  { key: 'avisos', label: 'Avisos y reglas', question: '¿Cuándo salta cada regla y a quién se avisa?' },
  { key: 'calidad', label: 'Calidad de las reglas', question: '¿Acierta el motor de reglas antes de avisar a nadie?' },
  { key: 'avanzado', label: 'Avanzado', question: '¿Siguen valiendo las consultas a Google y qué escrituras están permitidas?' }
] as const satisfies readonly VistaDef[];
export type AjustesVista = (typeof AJUSTES_VISTAS)[number]['key'];

/** Dirección de una vista de Ajustes (la primera sin parámetro). */
export function ajustesHref(vista: AjustesVista): string {
  return vista === AJUSTES_VISTAS[0].key ? '/dashboard/ads/ajustes' : `/dashboard/ads/ajustes?vista=${vista}`;
}

// Tanda 2 del piloto (3 dic 2026): Términos, Mes e informe y Planificación. Mismo mecanismo; no se borra ninguna pieza.

/** Cuenta · Términos: el lote de la semana (flujo diario), los patrones que la regla no propone y lo que sabe la herramienta. */
export const TERMINOS_VISTAS = [
  { key: 'lote', label: 'Lote', question: '¿Qué búsquedas excluyo esta semana y cómo llegan a Google Ads?' },
  { key: 'explorar', label: 'Explorar', question: '¿Qué patrones hay en las búsquedas que la regla no propone?' },
  { key: 'listas', label: 'Listas y estado', question: '¿Qué sabe la herramienta de esta cuenta y de cuándo es el lote?' }
] as const satisfies readonly VistaDef[];
export type TerminosVista = (typeof TERMINOS_VISTAS)[number]['key'];

/** Cuenta · Mes e informe: el cierre frente a lo pactado, y lo que se le cuenta al cliente. */
export const MES_VISTAS = [
  { key: 'cierre', label: 'Cierre', question: '¿Cómo cerró el mes frente a lo pactado y qué presupuesto propongo?' },
  { key: 'informe', label: 'Informe al cliente', question: '¿Qué le cuento al cliente y en qué me apoyo?' }
] as const satisfies readonly VistaDef[];
export type MesVista = (typeof MES_VISTAS)[number]['key'];

/** Cuenta · Planificación: las cinco secciones del guion repartidas por pregunta, los resultados y los ajustes. */
export const PLAN_VISTAS = [
  { key: 'margen', label: 'Margen', question: '¿Dónde hay margen y se puede escalar?' },
  { key: 'dinero', label: 'Dinero y anuncios', question: '¿Dónde se va el dinero sin resultado y qué anuncios flojean?' },
  { key: 'cliente', label: 'Para el cliente', question: '¿Qué le argumento al cliente y qué espero de terceros?' },
  { key: 'resultados', label: 'Resultados', question: '¿Funcionó lo que aplicamos?' },
  { key: 'ajustes', label: 'Ajustes y datos', question: '¿Qué sabe la herramienta de esta cuenta y se descargó todo?' }
] as const satisfies readonly VistaDef[];
export type PlanVista = (typeof PLAN_VISTAS)[number]['key'];

/** Qué secciones del guion (`PLAN_SECTIONS` de lib/ads/plan-labels.ts) pinta cada vista de Planificación, en orden. */
export const PLAN_VISTA_SECTIONS: Record<PlanVista, readonly string[]> = {
  margen: ['margen', 'planificacion'],
  dinero: ['dinero', 'anuncios'],
  cliente: ['terceros'],
  resultados: [],
  ajustes: []
};

/** Todas las pantallas con vistas, para las pruebas (CA1). La primera vista de cada lista es la de por defecto. */
export const PANTALLAS_CON_VISTAS: Record<string, readonly VistaDef[]> = { hoy: HOY_VISTAS, resumen: RESUMEN_VISTAS, ajustes: AJUSTES_VISTAS, terminos: TERMINOS_VISTAS, mes: MES_VISTAS, planificacion: PLAN_VISTAS };

/**
 * Guarda de cambios sin guardar al cambiar de vista (tanda 2): las pestañas navegan sin recargar, así que el aviso
 * `beforeunload` del navegador no salta. Si en la página hay un formulario con cambios (marcador `data-sin-guardar`), el
 * primer clic no navega y avisa; el segundo clic en la misma pestaña sí sale. Puro: lo usan `ViewTabs` y las pruebas.
 */
export const SIN_GUARDAR_ATTR = 'data-sin-guardar';
export const SIN_GUARDAR_AVISO = 'Hay cambios sin guardar: guarda o pulsa otra vez para salir.';
export function frenaPorSinGuardar(opts: { marcador: boolean; avisadoPara: string | null; destino: string }): boolean {
  return opts.marcador && opts.avisadoPara !== opts.destino;
}

/**
 * Lee `?vista=`: un valor desconocido, o una vista solo de administración sin serlo, cae en la vista por defecto (la
 * primera). Nunca lanza.
 */
export function parseVista<K extends string>(list: readonly VistaDef<K>[], raw: string | string[] | undefined | null, opts: { isAdmin?: boolean } = {}): K {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const hit = list.find((v) => v.key === value);
  if (!hit || (hit.adminOnly && !opts.isAdmin)) return list[0].key;
  return hit.key;
}

/** Las vistas que ve un rol (sin las de administración si no lo es). */
export function visibleVistas<K extends string>(list: readonly VistaDef<K>[], isAdmin: boolean): VistaDef<K>[] {
  return list.filter((v) => !v.adminOnly || isAdmin);
}

const BASE = '/dashboard/ads';

/**
 * Dirección de una vista de Hoy. Arrastra «Solo lo mío» (`mio=1`) y «Desplegar todas» (`detalle=1`); la vista por
 * defecto no lleva `vista=` (así «/dashboard/ads» y «/dashboard/ads#tareas» siguen cayendo en ella).
 */
export function hoyHref(vista: HoyVista, opts: { mio?: boolean; detalle?: boolean; hash?: string } = {}): string {
  const q = new URLSearchParams();
  if (vista !== HOY_VISTAS[0].key) q.set('vista', vista);
  if (opts.mio) q.set('mio', '1');
  if (opts.detalle) q.set('detalle', '1');
  const s = q.toString();
  return `${BASE}${s ? `?${s}` : ''}${opts.hash ? `#${opts.hash}` : ''}`;
}

/** Dirección de una vista del Resumen de la cuenta, con ancla opcional. */
export function resumenHref(accountId: string, vista: ResumenVista, hash?: string): string {
  const q = vista === RESUMEN_VISTAS[0].key ? '' : `?vista=${vista}`;
  return `${BASE}/cuentas/${accountId}${q}${hash ? `#${hash}` : ''}`;
}

/** Dirección de una vista de Términos (la de por defecto, «Lote», sin parámetro: los enlaces antiguos caen en ella). */
export function terminosHref(accountId: string, vista: TerminosVista): string {
  return `${BASE}/cuentas/${accountId}/terminos${vista === TERMINOS_VISTAS[0].key ? '' : `?vista=${vista}`}`;
}

/** Dirección de una vista de Mes e informe. El mes elegido (`mes=AAAA-MM-01`) viaja con la vista, y la vista con el mes. */
export function mesHref(accountId: string, vista: MesVista, mes?: string | null): string {
  const q = new URLSearchParams();
  if (vista !== MES_VISTAS[0].key) q.set('vista', vista);
  if (mes) q.set('mes', mes);
  const s = q.toString();
  return `${BASE}/cuentas/${accountId}/mes${s ? `?${s}` : ''}`;
}

/**
 * Dirección de una vista de «Técnicas y ensayos» (la de por defecto, «Margen», sin parámetro). `/planificacion` es la misma
 * página y sigue abierta para los enlaces antiguos (24 dic 2026: un solo nombre y una sola dirección en los enlaces nuevos).
 */
export function planHref(accountId: string, vista: PlanVista): string {
  return `${BASE}/cuentas/${accountId}/tecnicas${vista === PLAN_VISTAS[0].key ? '' : `?vista=${vista}`}`;
}

/**
 * Anclas del Resumen anterior al piloto (índice de 11 anclas) y la vista donde viven ahora. Un ancla antigua que llega a
 * la otra vista se redirige a la suya (OpenFoldOnHash) y abre el plegado que la contenga.
 */
export const LEGACY_ANCHORS: Record<string, ResumenVista> = {
  hallazgos: 'estado',
  campanas: 'estado',
  acuerdo: 'estado',
  reglas: 'estado',
  guion: 'revision',
  dinero: 'revision',
  margen: 'revision',
  visibilidad: 'revision',
  'despues-del-clic': 'revision',
  cierre: 'revision',
  cambios: 'revision'
};
