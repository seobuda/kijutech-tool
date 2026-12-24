// Módulo Google Ads · relleno de fondo (24 dic 2026): qué tramo toca, cuándo se parte, cuándo se para. PURO (sin red ni base).
//
// Cada cuenta lleva su estado en el cursor de «métricas» (`relleno`), una etapa por tipo de dato, siempre hacia atrás:
//   - horas (28 días), grupos y anuncios (92 días): lo que necesita una cuenta recién añadida;
//   - palabras clave, búsquedas y búsquedas de Performance Max: 13 meses, para comparar con el mismo mes del año anterior.
// `siguiente` es el último día del próximo tramo y solo se mueve con el tramo guardado: un corte repite como mucho uno, y como el
// guardado sustituye el tramo entero, sin duplicar filas.
import { addDays } from '@/lib/ads/rules';

export type EtapaRelleno = 'horas' | 'grupo' | 'anuncio' | 'palabra' | 'busquedas' | 'pmax';
export type Etapa = {
  /** Primer día que se quiere tener (fijo desde que empieza la etapa). */
  objetivo: string;
  siguiente: string;
  /** Desde qué día hay datos seguidos hasta hoy. */
  desde: string;
  hecho: boolean;
  /** Filas por día del último tramo (para medir el siguiente) y tamaño forzado tras partir uno demasiado grande. */
  porDia?: number;
  dias?: number;
  fallos?: number;
  reintentar?: string;
  nota?: string;
};
export type Relleno = { creado: string; /** Hoy − 92 al empezar: lo de después es urgente en una cuenta nueva. */ corte: string; etapas: Partial<Record<EtapaRelleno, Etapa>>; /** Último intento de la primera carga de detalle. */ detalleAt?: string; hecho?: boolean };
/** Lo que este proceso lee del cursor de «métricas». */
export type CursorMetricas = { alta?: { desde?: string }; relleno?: Relleno; backfillSince?: string | null; detail?: { since?: string | null; lastOk?: Record<string, string>; errors?: Record<string, string> } };

export const DIAS_HORAS = 28;
export const DIAS_DETALLE = 92;
/** 13 meses. Por debajo de los 400 días que se guardan: lo que se baja no se borra en la misma semana. */
export const DIAS_FONDO = 396;
/** Nada anterior a esto se pide aunque el objetivo se fijara hace tiempo: la limpieza de 400 días lo borraría y no volvería. */
export const DIAS_LIMITE = 399;
export const MAX_DIAS_TRAMO = 31;
export const DIAS_TRAMO_HORAS = 14;
/** Filas a las que apunta un tramo y máximo que se acepta en memoria (la consulta lleva LIMIT máximo + 1). */
export const FILAS_TRAMO = 25_000;
export const MAX_FILAS_TRAMO = 50_000;
const MAX_FALLOS = 3;
const ESPERA_MS = 24 * 3_600_000;
/** Durante cuánto se considera «nueva» una cuenta (prioridad en el relleno y bloque de avance en pantalla). */
export const DIAS_CUENTA_NUEVA = 14;

const ORDEN: EtapaRelleno[] = ['horas', 'grupo', 'anuncio', 'palabra', 'busquedas', 'pmax'];
const max = (a: string, b: string) => (a > b ? a : b);
export const diasEntre = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;
const suelo = (e: Etapa, hoy: string) => max(e.objetivo, addDays(hoy, -DIAS_LIMITE));

export const esCuentaNueva = (c: CursorMetricas | null | undefined, now: Date): boolean => {
  const t = Date.parse(c?.alta?.desde ?? '');
  return Number.isFinite(t) && now.getTime() - t < DIAS_CUENTA_NUEVA * 86_400_000;
};

/** `desde`: primer día que ya está guardado (la etapa empieza justo antes). */
export function nuevaEtapa(desde: string, objetivo: string, porDia?: number): Etapa {
  const siguiente = addDays(desde, -1);
  return { objetivo, siguiente, desde, hecho: siguiente < objetivo, ...(porDia ? { porDia } : {}) };
}

export function diasSegunFilas(porDia: number | undefined, tope: number): number {
  return porDia && porDia > 0 ? Math.max(1, Math.min(tope, Math.floor(FILAS_TRAMO / porDia))) : tope;
}

/** El tramo que toca, o null si ya no queda nada que pedir. Con `corte`, un tramo no mezcla lo urgente con lo de fondo. */
export function tramoDe(key: EtapaRelleno, e: Etapa, hoy: string, corte: string): { from: string; to: string } | null {
  const min = suelo(e, hoy);
  if (e.hecho || e.siguiente < min) return null;
  const tope = key === 'horas' ? DIAS_TRAMO_HORAS : MAX_DIAS_TRAMO;
  const dias = Math.max(1, Math.min(tope, e.dias ?? tope, diasSegunFilas(e.porDia, tope)));
  let from = max(min, addDays(e.siguiente, 1 - dias));
  if (e.siguiente >= corte && from < corte) from = corte;
  return { from, to: e.siguiente };
}

/** ¿Es de lo que una cuenta nueva necesita el primer día (horas y 92 días de detalle)? */
export const esUrgente = (key: EtapaRelleno, e: Etapa, corte: string): boolean => key !== 'busquedas' && key !== 'pmax' && !e.hecho && e.siguiente >= corte;

/** La etapa que toca: primero lo urgente y después lo de fondo; las que fallaron esperan su hora. */
export function siguienteEtapa(r: Relleno, now: Date): EtapaRelleno | null {
  const lista = ORDEN.filter((k) => {
    const e = r.etapas[k];
    return e && !e.hecho && !(e.reintentar && Date.parse(e.reintentar) > now.getTime());
  });
  return lista.find((k) => esUrgente(k, r.etapas[k]!, r.corte)) ?? lista[0] ?? null;
}

/** ¿Queda algo urgente en esta cuenta? Sin empezar, sí. */
export const quedaUrgente = (r: Relleno | undefined): boolean => !r || (['horas', 'grupo', 'anuncio', 'palabra'] as const).some((k) => !r.etapas[k] || esUrgente(k, r.etapas[k]!, r.corte));
export const todoHecho = (r: Relleno): boolean => ORDEN.every((k) => r.etapas[k]?.hecho);

/** Tramo guardado: el cursor avanza. Tras haberlo partido, el tamaño vuelve a crecer al doble cada vez. */
export function avanzar(e: Etapa, t: { from: string; to: string }, filas: number, hoy: string): Etapa {
  const siguiente = addDays(t.from, -1);
  const n = diasEntre(t.from, t.to);
  return { objetivo: e.objetivo, siguiente, desde: t.from, hecho: siguiente < suelo(e, hoy), porDia: Math.round((filas / n) * 10) / 10, ...(e.dias && n * 2 < MAX_DIAS_TRAMO ? { dias: n * 2 } : {}) };
}

/** Tramo con más filas de las que se aceptan: nada guardado, se repite con la mitad de días. Un solo día ya no se parte: se para ahí. */
export function partir(e: Etapa, t: { from: string; to: string }): Etapa {
  const dias = diasEntre(t.from, t.to);
  if (dias <= 1) return { ...e, hecho: true, nota: `El ${t.to} pasa de ${MAX_FILAS_TRAMO.toLocaleString('es-ES')} filas: el relleno se para aquí.` };
  return { ...e, dias: Math.floor(dias / 2) };
}

/** Fallo que no es de cupo: a la tercera, espera un día. `menor`: el tramo pudo ser demasiado pesado (se agotó el tiempo). */
export function fallar(e: Etapa, nota: string, now: Date, menor?: { from: string; to: string }): Etapa {
  const fallos = (e.fallos ?? 0) + 1;
  const dias = menor ? Math.max(1, Math.floor(diasEntre(menor.from, menor.to) / 2)) : e.dias;
  return { ...e, nota: nota.slice(0, 300), ...(dias ? { dias } : {}), ...(fallos >= MAX_FALLOS ? { fallos: 0, reintentar: new Date(now.getTime() + ESPERA_MS).toISOString() } : { fallos }) };
}
