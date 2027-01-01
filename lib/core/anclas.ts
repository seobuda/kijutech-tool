// Núcleo · textos de enlace que no dicen nada de la página de destino (español, catalán e inglés). PURO. Lo usan SEO, que los
// detecta, y Web, que los cambia: si cada uno tuviera su lista, uno pediría lo que el otro no ve.
const GENERIC = new Set(
  [
    'aquí', 'aqui', 'esto', 'este enlace', 'clic aquí', 'click aquí', 'haz clic aquí', 'pincha aquí', 'pulsa aquí', 'leer más', 'leer mas', 'ver más', 'ver mas', 'más información',
    'mas informacion', 'más info', '+ info', '+info', 'info', 'saber más', 'saber mas', 'ver', 'enlace', 'link', 'más', 'mas', 'continuar', 'continuar leyendo',
    'descubre más', 'descubrir', 'ver detalles', 'detalles', 'acceder', 'entrar', 'ir', 'siguiente', 'anterior',
    'més informació', 'mes informacio', 'llegir més', 'llegir mes', 'veure més', 'veure mes', 'aquí mateix', 'clica aquí', 'saber-ne més',
    'read more', 'click here', 'here', 'more', 'learn more', 'more info', 'see more', 'details'
  ].map((x) => x.normalize('NFC'))
);
export const isGenericAnchor = (a: string | null): boolean => {
  const t = (a ?? '').normalize('NFC').toLowerCase().replace(/[»›→>.…:!¡]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t === '' || GENERIC.has(t);
};
