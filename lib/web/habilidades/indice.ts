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
import { restos } from '@/lib/web/habilidades/contenido/restos/habilidad';
import { retirar } from '@/lib/web/habilidades/contenido/retirar/habilidad';
import { unir } from '@/lib/web/habilidades/contenido/unir/habilidad';
import { negocio } from '@/lib/web/habilidades/datos_estructurados/negocio/habilidad';
import { producto } from '@/lib/web/habilidades/datos_estructurados/producto/habilidad';
import { servicio } from '@/lib/web/habilidades/datos_estructurados/servicio/habilidad';
import { anclas } from '@/lib/web/habilidades/enlaces_internos/anclas/habilidad';
import { enlaces } from '@/lib/web/habilidades/enlaces_internos/enlaces/habilidad';
import { nofollow } from '@/lib/web/habilidades/enlaces_internos/nofollow/habilidad';
import { contacto } from '@/lib/web/habilidades/marca/contacto/habilidad';
import { menu } from '@/lib/web/habilidades/estructura/menu/habilidad';
import { migas } from '@/lib/web/habilidades/estructura/migas/habilidad';
import { respuesta } from '@/lib/web/habilidades/geo/respuesta/habilidad';
import { hreflang } from '@/lib/web/habilidades/idiomas/hreflang/habilidad';
import { traducir } from '@/lib/web/habilidades/idiomas/traducir/habilidad';
import { medir_contactos } from '@/lib/web/habilidades/medicion/medir_contactos/habilidad';
import { cadenas } from '@/lib/web/habilidades/tecnico/cadenas/habilidad';
import { canonical } from '@/lib/web/habilidades/tecnico/canonical/habilidad';
import { indexacion } from '@/lib/web/habilidades/tecnico/indexacion/habilidad';
import { ocultar } from '@/lib/web/habilidades/tecnico/ocultar/habilidad';
import { mapa_sitio } from '@/lib/web/habilidades/tecnico/mapa_sitio/habilidad';
import { mudar } from '@/lib/web/habilidades/tecnico/mudar/habilidad';
import { redirigir } from '@/lib/web/habilidades/tecnico/redirigir/habilidad';
import { rotas } from '@/lib/web/habilidades/tecnico/rotas/habilidad';
import { soft404 } from '@/lib/web/habilidades/tecnico/soft404/habilidad';
import { agotados } from '@/lib/web/habilidades/tienda/agotados/habilidad';
import { categoria } from '@/lib/web/habilidades/tienda/categoria/habilidad';
import { ficha_producto } from '@/lib/web/habilidades/tienda/ficha_producto/habilidad';
import { nombres } from '@/lib/web/habilidades/accesibilidad/nombres/habilidad';
import { llamada } from '@/lib/web/habilidades/conversion/llamada/habilidad';
import { al_dia } from '@/lib/web/habilidades/contenido/al_dia/habilidad';
import { botones } from '@/lib/web/habilidades/conversion/botones/habilidad';
import { telefono } from '@/lib/web/habilidades/conversion/telefono/habilidad';
import { coletilla } from '@/lib/web/habilidades/contenido/coletilla/habilidad';
import { comentarios } from '@/lib/web/habilidades/contenido/comentarios/habilidad';
import { boton_contacto } from '@/lib/web/habilidades/conversion/boton_contacto/habilidad';
import { actualizar } from '@/lib/web/habilidades/mantenimiento/actualizar/habilidad';
import { pie } from '@/lib/web/habilidades/marca/pie/habilidad';
import { imagen_principal } from '@/lib/web/habilidades/rendimiento/imagen_principal/habilidad';
import { imagenes } from '@/lib/web/habilidades/rendimiento/imagenes/habilidad';
import { seccion } from '@/lib/web/habilidades/diseno/seccion/habilidad';
import { equipo_casos } from '@/lib/web/habilidades/marca/equipo_casos/habilidad';
import { bloque } from '@/lib/web/habilidades/resenas/bloque/habilidad';
import { recuperar } from '@/lib/web/habilidades/tecnico/recuperar/habilidad';
import type { Receta } from '@/lib/web/habilidades/tipos';

export const HABILIDADES: Receta[] = [
  rotas,
  redirigir,
  mudar,
  cadenas,
  canonical,
  indexacion,
  mapa_sitio,
  ocultar,
  soft404,
  recuperar,
  imagen_principal,
  imagenes,
  meta,
  encabezados,
  mejorar,
  pagina_servicio,
  pagina_zona,
  unir,
  retirar,
  restos,
  enlaces,
  nofollow,
  anclas,
  negocio,
  servicio,
  producto,
  bloque,
  salientes,
  respuesta,
  al_dia,
  telefono,
  botones,
  llamada,
  seccion,
  alt,
  nombres,
  contacto,
  pie,
  equipo_casos,
  menu,
  migas,
  hreflang,
  traducir,
  actualizar,
  medir_contactos,
  boton_contacto,
  coletilla,
  comentarios,
  categoria,
  ficha_producto,
  agotados,
  aterrizaje
];
