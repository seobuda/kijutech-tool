// Google Ads · el ancho y los márgenes de página, en un solo sitio: la cabecera (barra, pestañas, línea de datos) y todas las pantallas
// comparten borde izquierdo y derecho. Una pantalla no fija el suyo: usa `Pantalla` (v2.tsx) o `PaginaAds` (pagina.tsx).
// Lo comprueba tests/ads-ux-anchos.test.ts.
export const ANCHO_ADS = 'mx-auto w-full max-w-[1240px] px-4 lg:px-10';

/** Pantallas de leer y contestar: columna más estrecha, pegada al mismo borde izquierdo que la cabecera (nunca centrada). */
export const LECTURA_ADS = 'max-w-[940px]';
