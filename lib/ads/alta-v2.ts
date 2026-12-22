// Google Ads v2 · Añadir una cuenta: los seis pasos y cuál toca. Puro. Un paso está hecho solo si hay un dato que lo dice:
// nada se da por bueno por defecto y el tipo de cuenta nunca se deduce.
import type { TipoCuenta } from '@/lib/ads/palabras-tipo';

export type EstadoAlta = {
  clientId: string | null; tipo: TipoCuenta;
  /** `null`: sin comprobar (o la cuenta no se sigue y no hay datos). */
  mideBien: boolean | null;
  objetivo: string | null; reglas: boolean; revisada: boolean;
};
export type Paso = { n: 1 | 2 | 3 | 4 | 5 | 6; hecho: boolean };

export function pasosAlta(e: EstadoAlta): { pasos: Paso[]; hechos: number; toca: Paso['n'] | null } {
  const hecho = [Boolean(e.clientId), e.tipo !== null, e.mideBien === true, e.objetivo === 'acordado', e.reglas, e.revisada];
  const pasos = hecho.map((h, i) => ({ n: (i + 1) as Paso['n'], hecho: h }));
  return { pasos, hechos: hecho.filter(Boolean).length, toca: pasos.find((p) => !p.hecho)?.n ?? null };
}

/** Lo que se comprueba en el paso 3, con las palabras de cada tipo. Sin tipo, sin elegir por nadie. */
export const PASO3: Record<'contactos' | 'tienda' | 'sin_tipo', { titulo: string; texto: string }> = {
  contactos: { titulo: 'Comprobar que se cuentan los contactos', texto: 'Envía un formulario de prueba y confirma que Google Ads lo cuenta. Hazlo antes del paso 4.' },
  tienda: { titulo: 'Comprobar que se cuentan las ventas', texto: 'Comprueba con una venta real que Google Ads la cuenta, con su importe. Hazlo antes del paso 4.' },
  sin_tipo: { titulo: 'Comprobar que se cuenta lo importante', texto: 'Cambia según el paso 2: formularios y llamadas, o ventas.' }
};

type Cuenta = { id: string; clientId: string | null; accountType?: TipoCuenta };
/** La misma definición que el contador del menú: le falta el cliente o el tipo. */
export const esperandoAlta = <T extends Cuenta>(cuentas: readonly T[]): T[] => cuentas.filter((c) => !c.clientId || !c.accountType);
