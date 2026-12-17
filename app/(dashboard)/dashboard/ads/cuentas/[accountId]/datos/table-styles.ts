// Google Ads · Datos: clases de las tablas largas (ADS-17-DATOS). Archivo neutro (ni servidor ni cliente) para que lo usen la
// página y las piezas de cliente: un valor exportado desde un archivo 'use client' llega al servidor como referencia, no como texto.

/** Encabezado fijo: fondo opaco para que las filas no se vean por debajo al desplazar. */
export const STICKY_HEAD = 'sticky top-0 z-10 bg-muted text-xs text-muted-foreground';
/** Contenedor: altura acotada con desplazamiento propio (el encabezado queda fijo) y horizontal en móvil. */
export const TABLE_BOX = 'max-h-[70vh] overflow-auto overscroll-contain rounded-lg border';
/** Primera columna fija al desplazar en horizontal (móvil). */
export const STICKY_COL = 'sticky left-0 z-[1] bg-card';
