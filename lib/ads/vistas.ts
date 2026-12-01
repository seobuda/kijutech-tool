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

/** Todas las pantallas con vistas, para las pruebas (CA1). La primera vista de cada lista es la de por defecto. */
export const PANTALLAS_CON_VISTAS: Record<string, readonly VistaDef[]> = { hoy: HOY_VISTAS, resumen: RESUMEN_VISTAS, ajustes: AJUSTES_VISTAS };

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
