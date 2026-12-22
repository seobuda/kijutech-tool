// Google Ads v2 · las palabras de cada tipo de cuenta (R9). Sin tipo elegido no se dice ni «leads» ni «ventas». Puro.
export type TipoCuenta = 'contactos' | 'tienda' | null;
export type Palabras = { uno: string; varios: string; Varios: string; coste: string; costeUno: string };

const PALABRAS: Record<'contactos' | 'tienda' | 'sin_tipo', Palabras> = {
  contactos: { uno: 'lead', varios: 'leads', Varios: 'Leads', coste: 'Coste por lead', costeUno: 'un lead' },
  tienda: { uno: 'venta', varios: 'ventas', Varios: 'Ventas', coste: 'Coste por venta', costeUno: 'una venta' },
  sin_tipo: { uno: 'conversión', varios: 'conversiones', Varios: 'Conversiones', coste: 'Coste por conversión', costeUno: 'una conversión' }
};
export const palabras = (tipo: TipoCuenta): Palabras => PALABRAS[tipo ?? 'sin_tipo'];
