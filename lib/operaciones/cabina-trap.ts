// Tarjetas trampa (modelo operativo §6.5; docs/M1-CABINA-PILOTO.md, con la auditoría Fable del 13 dic). Puro: elegir la
// tarjeta, sembrar el error y decidir cuándo toca. El error tiene que poder detectarse con lo que enseña la propia
// tarjeta: un resultado esperado que no corresponde a esa tarea, o el cliente de otra tarjeta. Nunca en lo crítico.
export type TrapCardLike = {
  taskType: string;
  problem: string;
  expected?: string | null;
  context: string | null;
  severity: 'critico' | 'alta' | 'normal';
};
export type TrapField = 'expected' | 'context';
export type TrapSeed = { field: TrapField; original: string; seeded: string };

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Siembra un error en la tarjeta: cambia su resultado esperado por el de una tarjeta de OTRO tipo (salta a la vista para
 * quien lee: no tiene que ver con el problema) o, si no hay, su cliente por el de otra tarjeta de otro cliente.
 */
export function seedTrap(card: TrapCardLike, others: TrapCardLike[], seedKey: string): TrapSeed | null {
  if (card.severity === 'critico') return null;
  const seed = seedOf(seedKey);
  const exp = clean(card.expected);
  if (exp) {
    const pool = [...new Set(others.filter((o) => o.taskType !== card.taskType).map((o) => clean(o.expected)).filter((t) => t && t !== exp))];
    if (pool.length) return { field: 'expected', original: exp, seeded: pool[seed % pool.length] };
  }
  const ctx = clean(card.context);
  if (ctx) {
    const client = (c: string) => c.split(' · ')[0];
    const pool = [...new Set(others.map((o) => clean(o.context)).filter((t) => t && client(t) !== client(ctx)))];
    if (pool.length) return { field: 'context', original: ctx, seeded: pool[seed % pool.length] };
  }
  return null;
}

/** La tarjeta tal como la verá la persona (copia; no cambia la original). */
export function applyTrap<T extends TrapCardLike>(card: T, t: Pick<TrapSeed, 'field' | 'seeded'>): T {
  return t.field === 'expected' ? { ...card, expected: t.seeded } : { ...card, context: t.seeded };
}

/**
 * ¿Toca una trampa? Tras `every` decisiones de media desde la última (±25 %, estable por persona y tanda), para que no
 * sea predecible. `every` = 0 las apaga.
 */
export function trapDue(decisionsSinceLast: number, every: number, seedKey: string): boolean {
  if (every <= 0) return false;
  const spread = Math.max(1, Math.round(every * 0.25));
  const threshold = every - spread + (seedOf(seedKey) % (2 * spread + 1));
  return decisionsSinceLast >= threshold;
}

/** Texto de la alerta cuando la persona aprueba una trampa (§6.5). */
export function trapAlert(t: Pick<TrapSeed, 'field' | 'original' | 'seeded'>, ownerName = 'dirección'): string {
  const where = t.field === 'expected' ? `el resultado esperado decía «${t.seeded}», y lo correcto era «${t.original}»` : `el cliente era «${t.seeded}», y lo correcto era «${t.original}»`;
  return `Has aprobado una tarea que no era correcta. Era una prueba del sistema para comprobar que se revisa lo que se aprueba. El error estaba aquí: ${where}. No se ha ejecutado nada. Se ha avisado a ${ownerName}.`;
}
