import 'server-only';

// Módulo Web · índice de lo que Brain sabe hacer en una web. Una habilidad nueva: su carpeta y una línea aquí. El orden por
// áreas es el de lib/core/areas-web.ts. tests/web-habilidades.test.ts comprueba que no falta ninguna.
import { alt } from '@/lib/web/habilidades/accesibilidad/alt/habilidad';
import { encabezados } from '@/lib/web/habilidades/contenido/encabezados/habilidad';
import { mejorar } from '@/lib/web/habilidades/contenido/mejorar/habilidad';
import { meta } from '@/lib/web/habilidades/contenido/meta/habilidad';
import { retirar } from '@/lib/web/habilidades/contenido/retirar/habilidad';
import { enlaces } from '@/lib/web/habilidades/enlaces_internos/enlaces/habilidad';
import { nofollow } from '@/lib/web/habilidades/enlaces_internos/nofollow/habilidad';
import { redirigir } from '@/lib/web/habilidades/tecnico/redirigir/habilidad';
import { rotas } from '@/lib/web/habilidades/tecnico/rotas/habilidad';
import type { Receta } from '@/lib/web/habilidades/tipos';

export const HABILIDADES: Receta[] = [
  rotas,
  redirigir,
  meta,
  encabezados,
  mejorar,
  retirar,
  enlaces,
  nofollow,
  alt
];
