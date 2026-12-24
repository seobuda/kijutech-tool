// Google Ads v2 · Objetivo rápido: tres respuestas del cliente y el acuerdo que sale de ellas. Puro. Usa la misma fórmula que
// el acuerdo completo (`agreementCpl`), con lo que aquí no se pregunta en su valor neutro: el margen al 100 % porque la
// pregunta 3 ya habla de «todo lo que deja», y en una tienda la tasa de compra al 100 % porque cada venta ya es una compra.
import { agreementCpl, type AgreementForm, type Quality } from '@/lib/ads/revision-rules';

export type TipoObjetivo = 'contactos' | 'tienda';
/** `parte` en tanto por ciento (1-100). En una tienda, `dos` son pedidos por cliente; con contactos, cuántos de cada 10 compran. */
export type Respuestas = { uno: number | null; dos: number | null; parte: number | null; fuente: Quality };

export type Pregunta = { clave: 'uno' | 'dos' | 'parte'; titulo: string; ayuda: string; unidad: string };
export const PREGUNTAS: Record<TipoObjetivo, Pregunta[]> = {
  tienda: [
    { clave: 'uno', titulo: '¿Cuánto paga un cliente en su primer pedido?', ayuda: 'Pregúntalo así: «¿De cuánto es un pedido normal?»', unidad: 'dinero' },
    { clave: 'dos', titulo: '¿Cuántos pedidos hace de media un cliente?', ayuda: 'Cuenta un año. Si no lo sabe, pon 1.', unidad: 'pedidos' },
    { clave: 'parte', titulo: 'De todo eso, ¿qué parte acepta gastar en conseguir al cliente?', ayuda: 'Pregúntalo así: «De cada 100 € que te deja un cliente, ¿cuántos pondrías para conseguirlo?»', unidad: '%' }
  ],
  contactos: [
    { clave: 'uno', titulo: '¿Cuánto te deja un cliente?', ayuda: 'Pregúntalo así: «¿Cuánto se gasta contigo un cliente normal en un año?»', unidad: 'dinero' },
    { clave: 'dos', titulo: 'De cada 10 contactos, ¿cuántos acaban comprando?', ayuda: 'Si no lo sabe, pregúntale por los últimos 10 que le escribieron.', unidad: 'de cada 10' },
    { clave: 'parte', titulo: 'De todo eso, ¿qué parte acepta gastar en conseguir al cliente?', ayuda: 'Pregúntalo así: «De cada 100 € que te deja un cliente, ¿cuántos pondrías para conseguirlo?»', unidad: '%' }
  ]
};
export const FUENTES = (tipo: TipoObjetivo): { valor: Quality; texto: string }[] => [
  { valor: 'cliente', texto: 'Me lo ha dicho el cliente' },
  { valor: 'crm', texto: tipo === 'tienda' ? 'De los datos de su tienda' : 'De su programa de clientes' },
  { valor: 'sector', texto: 'Es una suposición' }
];
export const FORMULA: Record<TipoObjetivo, { texto: string; ejemplo: string }> = {
  tienda: { texto: 'Primer pedido × número de pedidos × la parte que acepta gastar.', ejemplo: '60 € × 4 pedidos × 25 % = 60 € como máximo por venta.' },
  contactos: { texto: 'Lo que deja un cliente × los que compran de cada 10 × la parte que acepta gastar.', ejemplo: '600 € × 2 de cada 10 × 25 % = 30 € como máximo por contacto.' }
};

/**
 * Lo que la fórmula rápida no descuenta. En una tienda, «lo que paga» no es «lo que gana»: el producto y el envío salen de ahí.
 * La cuota de la agencia solo se nombra si la hay: a quien no la ve le falta por restar; a administración ya se le resta.
 */
export function faltaRestar(tipo: TipoObjetivo, cuota: { hay: boolean; oculta: boolean }): string[] {
  return [
    ...(tipo === 'tienda' ? ['No descuenta el producto, los envíos ni las devoluciones: tenlo en cuenta en la tercera respuesta.'] : []),
    ...(cuota.hay ? [cuota.oculta ? 'Falta restar la cuota de la agencia: el máximo pactado será menor.' : 'La cuota de la agencia ya está restada.'] : [])
  ];
}

/** Qué respuesta no vale, dicho para quien la escribe. `null` si está vacía o es correcta. */
export function problemaRespuesta(tipo: TipoObjetivo, clave: Pregunta['clave'], v: number | null): string | null {
  if (v === null) return null;
  if (clave === 'uno') return v > 0 ? null : 'Tiene que ser más de 0.';
  if (clave === 'parte') return v > 0 && v <= 100 ? null : 'Tiene que estar entre 1 y 100.';
  if (tipo === 'tienda') return v >= 1 ? null : 'Como mínimo, 1 pedido.';
  return v > 0 && v <= 10 ? null : 'Tiene que estar entre 0 y 10.';
}

/** Lo que compra el cliente según el tipo: es lo único que saben preguntar las tres respuestas. */
const COMPRA: Record<TipoObjetivo, AgreementForm['outcome']> = { tienda: 'ventas', contactos: 'leads' };

/** `hoy` es la fecha de la cuenta: un pacto nuevo empieza hoy, nunca en la fecha del acuerdo que sustituye. */
export function acuerdoRapido(base: AgreementForm, tipo: TipoObjetivo, r: Respuestas, hoy: string): AgreementForm {
  const s = base.services[0];
  const calidad = { ticket: r.fuente, margin: r.fuente, closeRate: r.fuente, recurrence: r.fuente };
  return {
    ...base,
    agreedOn: hoy,
    outcome: COMPRA[tipo],
    leadType: 'bruto',
    services: [{ name: s?.name.trim() || 'General', ticket: r.uno, margin: 1, closeRate: tipo === 'tienda' ? 1 : r.dos === null ? null : r.dos / 10, recurrence: tipo === 'tienda' ? r.dos : 1, share: null, capacityPerWeek: s?.capacityPerWeek ?? null, quality: calidad }],
    investShare: r.parte === null ? null : r.parte / 100,
    investShareQuality: r.fuente
  };
}

/** Las tres respuestas de un acuerdo hecho así; de uno completo (varios servicios, margen propio, citas o leads cualificados), `null`. */
export function respuestasDe(f: AgreementForm, tipo: TipoObjetivo): Respuestas | null {
  const s = f.services[0];
  if (f.outcome !== COMPRA[tipo] || f.leadType !== 'bruto') return null;
  if (!s || f.services.length !== 1 || s.margin !== 1 || (tipo === 'tienda' ? s.closeRate !== 1 : (s.recurrence ?? 1) !== 1)) return null;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const dos = tipo === 'tienda' ? s.recurrence : s.closeRate === null ? null : r2(s.closeRate * 10);
  return { uno: s.ticket, dos, parte: f.investShare === null ? null : r2(f.investShare * 100), fuente: f.investShareQuality };
}

/** Coste máximo con las tres respuestas; `null` mientras falte alguna o no valga. */
export function maximo(base: AgreementForm, tipo: TipoObjetivo, r: Respuestas, leadsPorMes: number | null): { valor: number | null; error: string | null } {
  if (r.uno === null || r.dos === null || r.parte === null || (['uno', 'dos', 'parte'] as const).some((k) => problemaRespuesta(tipo, k, r[k]))) return { valor: null, error: null };
  const c = agreementCpl(acuerdoRapido(base, tipo, r, base.agreedOn), leadsPorMes, tipo === 'tienda');
  return { valor: c.cplMax, error: c.ok ? null : c.error };
}

/** ¿Sirven los objetivos provisionales? Solo se dice con cifras de la cartera y si suspende la mayoría de tres o más. */
export function provisionales(filas: readonly { target: { value: number; kind: string } | null; cpl30: number | null }[]): { total: number; incumplen: number } | null {
  const con = filas.filter((f) => f.target?.kind === 'provisional' && f.cpl30 !== null);
  const incumplen = con.filter((f) => f.cpl30! > f.target!.value).length;
  return con.length >= 3 && incumplen > con.length / 2 ? { total: con.length, incumplen } : null;
}
