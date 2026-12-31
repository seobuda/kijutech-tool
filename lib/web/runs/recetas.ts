import 'server-only';

// Módulo Web · las habilidades que el motor sabe ejecutar. Cada una vive en lib/web/habilidades/<área>/<habilidad>/ y se
// apunta en su índice; aquí solo se juntan por su clave.
import { HABILIDADES } from '@/lib/web/habilidades/indice';
import type { Receta } from '@/lib/web/habilidades/tipos';

export type { Ctx, Entrada, Peticion, Plan, Publica, Receta, Vista } from '@/lib/web/habilidades/tipos';
export const RECETAS: Record<string, Receta> = Object.fromEntries(HABILIDADES.map((h) => [h.key, h]));
