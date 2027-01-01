// Tareas en Brain · lo que enseñan la lista y la ficha, sea cual sea el departamento (docs/tareas/ESPECIFICACION-TAREAS.md).
// Solo tipos y cuentas puras: cada módulo traduce sus tareas a esto. Aquí no se importa ningún módulo.

export type TipoTarea = 'enlaces' | 'contenido' | 'error' | 'estructura' | 'diseno' | 'otro';
export const TIPO_LABEL: Record<TipoTarea, string> = { enlaces: 'Enlaces', contenido: 'Contenido', error: 'Error de la web', estructura: 'Estructura', diseno: 'Diseño', otro: 'Otra' };
export const PRIORIDAD_LABEL: Record<number, string> = { 1: 'Alta', 2: 'Normal', 3: 'Baja' };
export type TonoTarea = 'bien' | 'aviso' | 'mal' | 'info' | 'neutro';

/** Cuántos puntos del checklist están hechos. Nulo: tarea de una sola acción sin terminar. */
export type Avance = { hechos: number; total: number } | null;
export const porcentaje = (a: Avance): number | null => (a && a.total > 0 ? Math.round((a.hechos / a.total) * 100) : null);

export type FilaTarea = {
  id: string;
  titulo: string;
  cliente: string;
  tipo: TipoTarea;
  quien: string | null;
  /** AAAA-MM-DD */
  fecha: string | null;
  vencida: boolean;
  prioridad: number;
  avance: Avance;
  /** Lo que no dice el grupo: «Falta algo», «Ayuda pedida», «Comprobando», «Comprobada»… */
  estado: { texto: string; tono: TonoTarea } | null;
  /** Dirección que abre su ficha. */
  href: string;
  lista: boolean;
  /** Minutos previstos, para preguntar el tiempo real al marcarla. */
  minutos: number;
};
export type GrupoTareas = { clave: string; titulo: string; tono: 'neutro' | 'aviso' | 'bien'; filas: FilaTarea[]; plegado?: boolean; /** Una frase corta junto al número. */ nota?: string };

export type PuntoTarea = { clave: string; texto: string; detalle: string | null; url: string | null; hecho: boolean; /** Lo que Brain vio que falta en este punto. */ falta: string | null; /** Quién lo marcó o desmarcó, cuando se sale de lo normal. */ nota?: string | null };
export type EntradaActividad = { id: string; quien: string; texto: string; /** ISO */ cuando: string; comentario: boolean };

/** Respuesta de toda acción. `faltanPuntos`: quedan puntos sin marcar y hay que decidir antes de terminar. */
export type RespuestaTarea = { ok: true; message: string } | { ok: false; error: string; faltanPuntos?: number };

/** La explicación de una tarea, ya redactada para quien empieza. */
export type GuiaTarea = {
  /** Una frase: para qué se hace. */
  para: string;
  que: string;
  gana: string;
  certeza: { nivel: 'Alta' | 'Media' | 'Baja'; texto: string };
  concepto: { pregunta: string; respuesta: string } | null;
  pasos: string[];
  /** Dirección que hay que pegar o abrir. */
  destino: string | null;
  bien: string;
  error: string | null;
};
