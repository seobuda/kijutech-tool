// Google Ads v2 · Practicar y mi progreso. Puro: temas de los 65 casos, qué caso recomendar y el reparto «tú / con revisión /
// responsable». El reparto sale de `PERFIL` (lib/ads/tareas-v2.ts): si allí cambia un nivel, aquí se mueve solo.
import type { FindingKind } from '@/lib/ads/finding-rules';
import { PERFIL, type Nivel, type Tarea } from '@/lib/ads/tareas-v2';

export const TEMAS = ['medicion', 'paginas', 'busquedas', 'palabras', 'campanas', 'presupuesto', 'pmax', 'anuncios'] as const;
export type Tema = (typeof TEMAS)[number];
export const TEMA_LABEL: Record<Tema, string> = { medicion: 'Medición', paginas: 'Páginas de destino', busquedas: 'Búsquedas', palabras: 'Palabras clave', campanas: 'Campañas', presupuesto: 'Presupuesto y horarios', pmax: 'Pmax', anuncios: 'Anuncios' };

/** Cada caso (1-65) está en un tema y solo en uno. «Anuncios» no salía en el diseño: sin él, 8 casos quedarían sin sitio. */
export function temaDeCaso(id: number): Tema {
  if (id === 31) return 'pmax';
  if (id <= 6 || (id >= 33 && id <= 39)) return 'presupuesto';
  if (id >= 12 && id <= 18) return 'busquedas';
  if ((id >= 19 && id <= 22) || id === 40 || id === 41 || id === 45) return 'palabras';
  if (id >= 59) return 'medicion';
  if (id >= 54) return 'paginas';
  if (id >= 46) return 'anuncios';
  return 'campanas';
}
export const esTema = (v: unknown): v is Tema => typeof v === 'string' && (TEMAS as readonly string[]).includes(v);

type Uso = { accion: string; tema: Tema; motivo: string };
/** Qué se hace con cada aviso, qué se practica para él y cómo se nombra en «Recomendado hoy». */
const USO: Record<FindingKind, Uso> = {
  medicion_rota: { accion: 'Comprobar si algo se cuenta mal', tema: 'medicion', motivo: 'algo que puede no estar contándose' },
  lead_no_llega: { accion: 'Comprobar si los formularios llegan', tema: 'medicion', motivo: 'un formulario que puede no llegar' },
  llamadas: { accion: 'Comprobar las llamadas', tema: 'medicion', motivo: 'las llamadas de una cuenta' },
  landing_caida: { accion: 'Comprobar si una página funciona', tema: 'paginas', motivo: 'una página que puede fallar' },
  cambio_ajeno: { accion: 'Responder si un cambio estaba previsto', tema: 'campanas', motivo: 'un cambio que hizo otra persona' },
  termino_come_gasto: { accion: 'Excluir una búsqueda ya decidida', tema: 'busquedas', motivo: 'una búsqueda que se lleva el gasto' },
  lote_terminos: { accion: 'Excluir una familia de búsquedas ya decidida', tema: 'busquedas', motivo: 'búsquedas por revisar' },
  ritmo_gasto: { accion: 'Cambiar un presupuesto diario', tema: 'presupuesto', motivo: 'el ritmo de gasto de una cuenta' },
  rechazo_con_gasto: { accion: 'Cambiar un anuncio', tema: 'anuncios', motivo: 'un anuncio rechazado' },
  campana_parada_desbocada: { accion: 'Arreglar una campaña parada', tema: 'campanas', motivo: 'una campaña parada o con gasto de más' },
  lanzamiento: { accion: 'Hacer que arranque una campaña nueva', tema: 'campanas', motivo: 'una campaña nueva que no arranca' },
  caida_leads: { accion: 'Buscar por qué bajan los resultados', tema: 'campanas', motivo: 'una bajada de resultados' },
  pausado_aportaba: { accion: 'Pausar o reactivar una campaña', tema: 'campanas', motivo: 'algo en pausa que traía resultados' },
  cuenta_no_sirve: { accion: 'Desbloquear una cuenta que no anuncia', tema: 'campanas', motivo: 'una cuenta que no puede anunciar' },
  fuente_sin_datos: { accion: 'Arreglar una conexión de Brain', tema: 'medicion', motivo: 'una conexión sin datos' }
};
/** Lo que no nace de un aviso. PROVISIONAL, como `PERFIL` (§11.4). */
const FIJAS: Record<Nivel, string[]> = {
  tu: ['Preparar el informe del mes'],
  revision: ['Pausar una palabra clave', 'Tocar algo en Pmax'],
  responsable: ['Cambiar cómo puja Google', 'Cerrar el mes y enviar el informe', 'Pactar el objetivo con el cliente']
};
export function reparto(): Record<Nivel, string[]> {
  const out: Record<Nivel, string[]> = { tu: [], revision: [], responsable: [] };
  for (const [kind, p] of Object.entries(PERFIL)) out[p.nivel].push(USO[kind as FindingKind].accion);
  for (const n of ['tu', 'revision', 'responsable'] as const) out[n].push(...FIJAS[n]);
  return out;
}

/** Caso para hoy según la primera tarea de Mi día. Sin tareas, se empieza por la medición, que va antes que todo. */
export function recomendado(tareas: readonly Pick<Tarea, 'kind'>[]): { tema: Tema; porque: string } {
  const uso = tareas[0] ? USO[tareas[0].kind as FindingKind] : undefined;
  return uso ? { tema: uso.tema, porque: `porque tu primera tarea va de ${uso.motivo}` } : { tema: 'medicion', porque: 'porque sin medir bien, todo lo demás falla' };
}
