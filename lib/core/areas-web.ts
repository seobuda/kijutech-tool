// Núcleo: las áreas de una web que Brain cuida (31 dic 2026; docs/web/habilidades/PLAN.md). PURO, sin imports. Cada habilidad
// pertenece a una. Las 11 primeras claves son las que ya guardan las estrategias de SEO: no se renombran.
export const AREAS = {
  tecnico: 'Técnico e indexación',
  rendimiento: 'Velocidad',
  contenido: 'Contenido y páginas',
  enlaces_internos: 'Enlaces internos',
  datos_estructurados: 'Datos para Google',
  ficha: 'Ficha de Google',
  resenas: 'Reseñas',
  autoridad: 'Enlaces de otras webs',
  geo: 'Asistentes de IA',
  conversion: 'Contactos y ventas',
  marca: 'Marca y confianza',
  estructura: 'Menús y estructura',
  diseno: 'Diseño',
  accesibilidad: 'Móvil, accesibilidad y legal',
  mantenimiento: 'Mantenimiento y seguridad',
  idiomas: 'Idiomas',
  medicion: 'Medición',
  tienda: 'Tienda',
  informes: 'Informes',
  campanas: 'Páginas para campañas'
} as const;
export type Area = keyof typeof AREAS;
