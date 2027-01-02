import 'server-only';

// Módulo Web · una foto de la biblioteca de WordPress. Su texto vale en todos los sitios donde sale.
import type { Ctx } from '@/lib/web/habilidades/tipos';
import { ConectorError, leer, type Leido } from '@/lib/web/runs/protocolo';

/** Null: ya no está en la biblioteca, o no se puede leer. Un fallo de red sí se cuenta: se reintenta. */
export const fotoDe = async (ctx: Ctx, id: number): Promise<Leido['imagenes'][number] | null> => {
  try {
    return (await leer(ctx.http, ctx.sitio, { tipo: 'medio', id })).imagenes[0] ?? null;
  } catch (e) {
    if (e instanceof ConectorError && !e.red) return null;
    throw e;
  }
};
