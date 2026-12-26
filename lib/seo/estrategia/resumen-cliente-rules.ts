// Estrategia SEO · texto para el cliente (26 dic 2026). PURO. Habla de lo hecho y de lo que se ve; ni costes, ni horas, ni
// problemas internos, ni promesas. Lo copia y lo envía una persona.
export type SummaryInput = {
  client: string;
  startsOn: string;
  endsOn: string;
  finished: boolean;
  goal: { title: string; provisional: boolean } | null;
  bets: { title: string; done: number; planned: number; signal: string }[];
  needs: string[];
  reviews: string | null;
};
const day = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const list = (title: string, items: string[]) => (items.length ? [`${title}\n${items.map((i) => `- ${i}`).join('\n')}`] : []);

export function composeSummary(i: SummaryInput): string {
  const started = i.bets.filter((b) => b.done > 0);
  return [
    `${i.client}: cómo va el trabajo en Google`,
    `Del ${day(i.startsOn)} al ${day(i.endsOn)}${i.finished ? ' (terminado)' : ''}.`,
    // Uno provisional es un apunte interno: no se presenta al cliente como acordado.
    ...(i.goal && !i.goal.provisional ? [`Qué buscamos\n${i.goal.title.replace(/\.$/, '')}. Es la meta, no una garantía: Google decide las posiciones.`] : []),
    ...list(i.finished ? 'En qué hemos trabajado' : 'En qué trabajamos', i.bets.map((b) => b.title)),
    ...list('Qué se ha hecho', started.map((b) => `${b.title}: ${b.done} de ${b.planned} trabajos terminados.`)),
    // «No se puede medir» es una nota nuestra: sin un dato que enseñar, no se dice nada.
    ...list('Primeras señales', started.filter((b) => !b.signal.startsWith('Su efecto')).map((b) => `${b.title}: ${b.signal.charAt(0).toLowerCase()}${b.signal.slice(1)}`)),
    ...(started.length ? [] : ['Todavía no hay trabajos terminados que contar.']),
    ...list('Qué necesitamos de ti', i.needs),
    ...(i.reviews ? [`Reseñas\n${i.reviews}`] : [])
  ].join('\n\n');
}
