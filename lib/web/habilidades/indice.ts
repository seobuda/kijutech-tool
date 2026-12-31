import 'server-only';

// Módulo Web · índice de lo que Brain sabe hacer en una web. Una habilidad nueva: su carpeta y una línea aquí. El orden por
// áreas es el de lib/core/areas-web.ts. tests/web-habilidades.test.ts comprueba que no falta ninguna.
import { alt } from '@/lib/web/habilidades/accesibilidad/alt/habilidad';
import { salientes } from '@/lib/web/habilidades/autoridad/salientes/habilidad';
import { aterrizaje } from '@/lib/web/habilidades/campanas/aterrizaje/habilidad';
import { encabezados } from '@/lib/web/habilidades/contenido/encabezados/habilidad';
import { mejorar } from '@/lib/web/habilidades/contenido/mejorar/habilidad';
import { meta } from '@/lib/web/habilidades/contenido/meta/habilidad';
import { pagina_servicio } from '@/lib/web/habilidades/contenido/pagina_servicio/habilidad';
import { pagina_zona } from '@/lib/web/habilidades/contenido/pagina_zona/habilidad';
import { retirar } from '@/lib/web/habilidades/contenido/retirar/habilidad';
import { unir } from '@/lib/web/habilidades/contenido/unir/habilidad';
import { negocio } from '@/lib/web/habilidades/datos_estructurados/negocio/habilidad';
import { producto } from '@/lib/web/habilidades/datos_estructurados/producto/habilidad';
import { servicio } from '@/lib/web/habilidades/datos_estructurados/servicio/habilidad';
import { anclas } from '@/lib/web/habilidades/enlaces_internos/anclas/habilidad';
import { enlaces } from '@/lib/web/habilidades/enlaces_internos/enlaces/habilidad';
import { nofollow } from '@/lib/web/habilidades/enlaces_internos/nofollow/habilidad';
import { menu } from '@/lib/web/habilidades/estructura/menu/habilidad';
import { migas } from '@/lib/web/habilidades/estructura/migas/habilidad';
import { respuesta } from '@/lib/web/habilidades/geo/respuesta/habilidad';
import { hreflang } from '@/lib/web/habilidades/idiomas/hreflang/habilidad';
import { medir_contactos } from '@/lib/web/habilidades/medicion/medir_contactos/habilidad';
import { cadenas } from '@/lib/web/habilidades/tecnico/cadenas/habilidad';
import { canonical } from '@/lib/web/habilidades/tecnico/canonical/habilidad';
import { indexacion } from '@/lib/web/habilidades/tecnico/indexacion/habilidad';
import { redirigir } from '@/lib/web/habilidades/tecnico/redirigir/habilidad';
import { rotas } from '@/lib/web/habilidades/tecnico/rotas/habilidad';
import { soft404 } from '@/lib/web/habilidades/tecnico/soft404/habilidad';
import { categoria } from '@/lib/web/habilidades/tienda/categoria/habilidad';
import { ficha_producto } from '@/lib/web/habilidades/tienda/ficha_producto/habilidad';
import type { Receta } from '@/lib/web/habilidades/tipos';

export const HABILIDADES: Receta[] = [
  rotas,
  redirigir,
  cadenas,
  canonical,
  indexacion,
  soft404,
  meta,
  encabezados,
  mejorar,
  pagina_servicio,
  pagina_zona,
  unir,
  retirar,
  enlaces,
  nofollow,
  anclas,
  negocio,
  servicio,
  producto,
  salientes,
  respuesta,
  alt,
  menu,
  migas,
  hreflang,
  medir_contactos,
  categoria,
  ficha_producto,
  aterrizaje
];
