// Estrategia SEO · lo que se enseña y a quién (26 dic 2026). PURO: sin base de datos ni pantalla.
import type { Tono } from '@/components/ui/piezas';
import type { ActiveStrategy, Answer3, ProposalView, StrategyBet, StrategyDoc, StrategyFigure, StrategyGoal } from '@/lib/seo/estrategia/contrato';

/** El coste solo viaja al navegador de un administrador: para los demás se vacía aquí, en el servidor. */
export function docFor(doc: StrategyDoc, isAdmin: boolean): StrategyDoc {
  return isAdmin ? doc : { ...doc, cost: { aiUsd: null, dataUsd: null, note: '' } };
}
export const proposalFor = (p: ProposalView, isAdmin: boolean): ProposalView => ({ ...p, doc: docFor(p.doc, isAdmin) });
export const activeFor = (a: ActiveStrategy, isAdmin: boolean): ActiveStrategy => ({ ...a, doc: docFor(a.doc, isAdmin) });

export const nf = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 });
export const horas = (v: number) => `${nf(v)} h`;
export const usd = (v: number) => `${v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
export const fecha = (ymd: string) => new Date(`${ymd.slice(0, 10)}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Lunes de la semana de una fecha «AAAA-MM-DD». */
export function lunes(ymd: string): string {
  const d = new Date(`${ymd.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Coste previsto: nulo si no se conoce ninguno de los dos (nunca «0 $» por no saberlo). */
export function costeTotal(doc: StrategyDoc): number | null {
  const { aiUsd, dataUsd } = doc.cost;
  return aiUsd == null && dataUsd == null ? null : (aiUsd ?? 0) + (dataUsd ?? 0);
}

/** «De 14 a 18-22». Sin cifra de partida, solo la meta. */
export function metaTexto(g: StrategyGoal): string | null {
  if (g.target == null) return null;
  const meta = g.low != null && g.high != null && g.low !== g.high ? `${nf(Math.min(g.low, g.high))}-${nf(Math.max(g.low, g.high))}` : nf(g.target);
  return g.baseline == null ? `Meta: ${meta}` : `De ${nf(g.baseline)} a ${meta}`;
}

/** Cambio frente al punto de partida. En posición, bajar es mejorar. */
export function cambio(start: StrategyFigure, now: StrategyFigure | undefined): { text: string; tone: 'bien' | 'mal' | 'neutro' } | null {
  if (start.value == null || now?.value == null) return null;
  const d = now.value - start.value;
  if (Math.abs(d) < 0.05) return { text: 'igual que al empezar', tone: 'neutro' };
  return { text: `empezó en ${nf(start.value)}`, tone: (start.unit === 'posicion' ? d < 0 : d > 0) ? 'bien' : 'mal' };
}

type Etiqueta = { l: string; t: Tono };
export const DATOS: Record<Answer3['data']['state'], Etiqueta> = { bien: { l: 'Fiables', t: 'neutro' }, faltan: { l: 'Faltan', t: 'aviso' }, tarde: { l: 'Llegan tarde', t: 'aviso' } };
export const HECHO: Record<Answer3['done']['state'], Etiqueta> = { sin_empezar: { l: 'Sin empezar', t: 'neutro' }, en_marcha: { l: 'En marcha', t: 'info' }, retraso: { l: 'Con retraso', t: 'aviso' }, no_se_hace: { l: 'No se está haciendo', t: 'mal' }, terminado: { l: 'Terminado', t: 'bien' } };
export const RESULTADO: Record<Answer3['result']['state'], Etiqueta> = {
  pronto: { l: 'Aún es pronto', t: 'neutro' },
  buena_senal: { l: 'Buena señal', t: 'bien' },
  sin_senal: { l: 'Sin señal todavía', t: 'aviso' },
  funciona: { l: 'Funciona', t: 'bien' },
  no_funciona: { l: 'No funciona', t: 'mal' },
  no_concluyente: { l: 'No concluyente', t: 'neutro' },
  no_medible: { l: 'No se puede medir', t: 'neutro' },
  sin_juzgar: { l: 'Sin juzgar', t: 'neutro' }
};
export const TRABAJO: Record<string, Etiqueta> = { previsto: { l: 'Previsto', t: 'neutro' }, aprobado: { l: 'Previsto', t: 'neutro' }, encargado: { l: 'En marcha', t: 'info' }, hecho: { l: 'Hecho', t: 'bien' }, saltado: { l: 'Retirado', t: 'neutro' } };
export const AREA: Record<string, Etiqueta> = { bien: { l: 'Bien', t: 'neutro' }, flojo: { l: 'Flojo', t: 'aviso' }, mal: { l: 'Mal', t: 'mal' }, sin_dato: { l: 'Sin dato', t: 'neutro' } };
export const DECISION: Record<string, string> = { atacar: 'Trabajar ahora', mantener: 'Mantener', aplazar: 'Más adelante' };

export type Falta = { key: 'cliente' | 'horas' | 'web' | 'search_console'; text: string };
/** Lo que conviene tener antes de proponer; todo se pone en Editar proyecto. */
export function faltaPara(p: { client: boolean; monthlyHours: number | null; web: boolean; searchConsole: boolean }): Falta[] {
  const out: Falta[] = [];
  if (!p.client) out.push({ key: 'cliente', text: 'el cliente' });
  if (p.monthlyHours == null) out.push({ key: 'horas', text: 'las horas al mes' });
  if (!p.web) out.push({ key: 'web', text: 'la web' });
  if (!p.searchConsole) out.push({ key: 'search_console', text: 'Search Console' });
  return out;
}
export const enumera = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);

/** Antes y después de una apuesta: solo lo que cambia. */
export function antesDespues(from: StrategyBet, to: StrategyBet | null): { label: string; antes: string; despues: string }[] {
  const temas = (b: StrategyBet) => b.topics.map((t) => t.title).join(', ') || 'Sin temas';
  return [
    { label: 'Apuesta', antes: from.title, despues: to?.title ?? 'Se retira' },
    { label: 'Horas', antes: horas(from.hours), despues: to ? horas(to.hours) : 'Pasan a otra apuesta o a Arreglos' },
    ...(to ? [{ label: 'Temas', antes: temas(from), despues: temas(to) }, { label: 'Qué esperamos', antes: from.expect.text, despues: to.expect.text }] : [])
  ].filter((f) => f.antes !== f.despues);
}
