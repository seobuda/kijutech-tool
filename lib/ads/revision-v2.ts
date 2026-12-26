// Google Ads v2 · las 4 preguntas de la revisión de cuenta (ESPECIFICACION §5.16; Revision.dc.html). PURO. Brain contesta lo
// que mide; lo que no puede contestar lo tiene que mirar una persona. Sin medición o sin ritmo no se da por contestado.
import type { Confianza } from '@/lib/ads/tareas-v2';
import { palabras, type TipoCuenta } from '@/lib/ads/cuenta-v2';
import { conDatosHasta, contraQue, money, num, pct } from '@/lib/ads/format';

export type Respuesta = { texto: string; tono: 'bien' | 'mal' | 'aviso'; detalle: string };
export type PasoBrain = { contestado: boolean; confianza: Confianza; respuestas: Respuesta[] };

export type MedicionIn = { estado: 'rota' | 'sana' | 'sin_datos' | 'no_comprobado' | 'sin_evaluar'; nota: string | null; diasCon: number | null; dias: number };
/** Las notas de las reglas vienen en minúscula y sin punto: sueltas en la pantalla se pegarían a la frase siguiente. */
const frase = (t: string | null) => (t?.trim() ? `${t.trim()[0].toUpperCase()}${t.trim().slice(1).replace(/[.\s]+$/, '')}.` : null);

export function pasoMedicion(m: MedicionIn, tipo: TipoCuenta): PasoBrain {
  const p = palabras(tipo);
  const como = m.diasCon === null ? '' : `${num(m.diasCon)} de los últimos ${num(m.dias)} días que cuentan tuvieron alguna.`;
  if (m.estado === 'sana') return { contestado: true, confianza: 'confirmado', respuestas: [{ texto: 'Sí.', tono: 'bien', detalle: `Siguen llegando ${p.muchas} como siempre. ${como}`.trim() }] };
  if (m.estado === 'rota') return { contestado: false, confianza: 'por_comprobar', respuestas: [{ texto: 'Puede que no.', tono: 'mal', detalle: [`Puede haber un fallo al contar ${p.muchas}: compruébalo antes de seguir.`, como].filter(Boolean).join(' ') }] };
  return { contestado: false, confianza: 'por_comprobar', respuestas: [{ texto: 'Brain no lo sabe.', tono: 'aviso', detalle: [frase(m.nota) ?? 'La medición está sin comprobar.', como].filter(Boolean).join(' ') }] };
}

export type DineroIn = { proyeccion: number | null; previsto: number | null; modo?: 'acuerdo' | 'presupuestos'; ratio: number | null; banda: number; /** Por qué no se afirma (`motivoSinRitmo`); `null` si se puede. */ motivo: string | null; /** Último día que incluye la previsión, si aún falta ayer (`paceHasta`). */ hasta?: string | null; coste: number | null; objetivo: { valor: number; pactado: boolean } | null };
export function pasoDinero(d: DineroIn, tipo: TipoCuenta, moneda: string | null): PasoBrain {
  const p = palabras(tipo);
  const gasto = ((): Respuesta & { ok: boolean } => {
    if (d.ratio === null || d.motivo !== null || d.proyeccion === null || d.previsto === null) return { ok: false, texto: 'Gasto: no se puede decir.', tono: 'aviso', detalle: d.motivo ?? 'Todavía no se puede decir cómo acabará el mes.' };
    const dif = d.ratio - 1;
    const fin = `Acabará en unos ${money(d.proyeccion, moneda)}, ${Math.abs(dif) < 0.005 ? `igual que ${contraQue(d.modo)}` : `un ${pct(Math.abs(dif))} ${dif > 0 ? 'sobre' : 'por debajo de'} ${contraQue(d.modo)}`}${conDatosHasta(d.hasta)}.`;
    return Math.abs(dif) <= d.banda ? { ok: true, texto: 'Gasto: bien.', tono: 'bien', detalle: fin } : { ok: true, texto: dif > 0 ? 'Gasto: se pasa.' : 'Gasto: no llega.', tono: 'mal', detalle: fin };
  })();
  const coste = ((): Respuesta & { ok: boolean } => {
    if (d.coste === null) return { ok: false, texto: `${p.coste}: sin datos.`, tono: 'aviso', detalle: `No hay ${p.muchas} o faltan días en el periodo.` };
    if (!d.objetivo?.pactado) return { ok: true, texto: `${p.coste}: no se puede decir.`, tono: 'aviso', detalle: `Sin objetivo pactado no hay con qué comparar.${d.objetivo ? ` Como orientación: ${money(d.coste, moneda)} frente a ${money(d.objetivo.valor, moneda)}.` : ` Ahora cuesta ${money(d.coste, moneda)}.`}` };
    const ok = d.coste <= d.objetivo.valor;
    return { ok: true, texto: `${p.coste}: ${ok ? 'bien' : 'por encima'}.`, tono: ok ? 'bien' : 'mal', detalle: `${money(d.coste, moneda)}, con un máximo pactado de ${money(d.objetivo.valor, moneda)}.` };
  })();
  const contestado = gasto.ok && coste.ok;
  const limpia = ({ texto, tono, detalle }: Respuesta): Respuesta => ({ texto, tono, detalle });
  return { contestado, confianza: contestado ? 'confirmado' : 'por_comprobar', respuestas: [limpia(gasto), limpia(coste)] };
}

/** Los cambios que la agencia no hizo: de esos hay que enterarse. */
export function cambiosAjenos<C extends { actor: string }>(cambios: readonly C[]): C[] {
  return cambios.filter((c) => c.actor !== 'agencia' && c.actor !== 'herramienta');
}
