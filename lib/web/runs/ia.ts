import 'server-only';

// Módulo Web · puerta única a lo que decide la IA en las habilidades. Cada una tiene lo suyo en su carpeta; las pruebas
// simulan este archivo para no gastar.
export { repasar, type ConCoste, type Pieza, type QuienPide, type Repaso } from '@/lib/web/habilidades/ia';
export { describirImagenes } from '@/lib/web/habilidades/accesibilidad/alt/ia';
export { escribirMeta } from '@/lib/web/habilidades/contenido/meta/ia';
export { proponerMejoras } from '@/lib/web/habilidades/contenido/mejorar/ia';
export { elegirSitio, type SitioEnlace } from '@/lib/web/habilidades/enlaces_internos/enlaces/ia';
