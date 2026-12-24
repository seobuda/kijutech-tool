// Módulo Google Ads · avance de la descarga de una cuenta recién añadida (24 dic 2026). Contrato entre el relleno (que lo calcula a
// partir de los cursores ya guardados) y las pantallas (que solo lo pintan). Sin porcentajes ni hora estimada: no los sabemos.
import 'server-only';

export type PasoDescarga = 'campanas' | 'busquedas' | 'detalle' | 'cambios' | 'revision';
export type EstadoPaso = 'hecho' | 'descargando' | 'en_cola' | 'sin_cupo' | 'fallo';
export type AvanceDescarga = {
  /** Los cinco pasos, siempre en este orden. */
  pasos: { paso: PasoDescarga; estado: EstadoPaso; /** Meses (o días en `cambios`) ya descargados y objetivo; null si no aplica. */ hecho: number | null; objetivo: number | null }[];
  hechos: number;
  /** Con las campañas del periodo ya descargadas las pantallas enseñan cifras. */
  campanasListas: boolean;
  /** Todo hecho, o cuenta antigua que solo rellena de fondo: el bloque no se enseña. */
  terminado: boolean;
};

/** Pendiente de la pieza B. Mientras, ninguna cuenta enseña el bloque. */
export async function avanceDescarga(_tenantId: string, _accountId: string): Promise<AvanceDescarga | null> {
  return null;
}
