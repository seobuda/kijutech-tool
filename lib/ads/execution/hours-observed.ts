export type Hour = { day: string; hour: number; clicks: number; cost: string; conversions: string | null };
export type Totals = { clicks: number; spend: number; conversions: number };

const DAY_MS = 86_400_000;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDate(s: unknown, label: string): number {
  const m = typeof s === 'string' ? DATE.exec(s) : null;
  if (!m) throw new Error(`${label}: fecha con formato inválido`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d), dt = new Date(t);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) throw new Error(`${label}: fecha inexistente`);
  return t;
}

function scaled(s: unknown, decimals: number, label: string): number {
  const re = new RegExp(`^(0|[1-9]\\d*)(?:\\.(\\d{1,${decimals}}))?$`);
  const m = typeof s === 'string' ? re.exec(s) : null;
  if (!m) throw new Error(`${label}: decimal inválido o negativo`);
  const v = Number(m[1]) * 10 ** decimals + Number((m[2] ?? '').padEnd(decimals, '0'));
  if (!Number.isSafeInteger(v)) throw new Error(`${label}: valor fuera de rango`);
  return v;
}

type Acc = { clicks: number; cents: number; conv: number };
const acc = (): Acc => ({ clicks: 0, cents: 0, conv: 0 });
const add = (a: Acc, c: number, s: number, v: number) => {
  a.clicks += c; a.cents += s; a.conv += v;
  if (![a.clicks, a.cents, a.conv].every(Number.isSafeInteger)) throw new Error('Desbordamiento en la suma');
};
const out = (a: Acc): Totals => ({ clicks: a.clicks, spend: a.cents / 100, conversions: a.conv / 10_000 });

export function aggregateHours(rows: Hour[], start: string, end: string) {
  const from = parseDate(start, 'start'), to = parseDate(end, 'end');
  if (from > to) throw new Error('Rango invertido');
  const days = (to - from) / DAY_MS + 1;
  if (days > 365) throw new Error('Rango superior a 365 días');
  if (!Array.isArray(rows)) throw new Error('Filas inválidas');
  const seen = new Set<string>();
  const overnight = acc(), total = acc();
  const week = Array.from({ length: 7 }, acc), hours = Array.from({ length: 24 }, acc);
  rows.forEach((r, i) => {
    const label = `fila ${i}`;
    if (!r || typeof r !== 'object') throw new Error(`${label}: fila nula`);
    if (r.conversions === null || r.conversions === undefined) throw new Error(`${label}: conversiones nulas`);
    const t = parseDate(r.day, label);
    if (t < from || t > to) throw new Error(`${label}: fuera de rango`);
    if (!Number.isInteger(r.hour) || r.hour < 0 || r.hour > 23) throw new Error(`${label}: hora inválida`);
    if (!Number.isSafeInteger(r.clicks) || r.clicks < 0) throw new Error(`${label}: clics inválidos`);
    const key = `${r.day}:${r.hour}`;
    if (seen.has(key)) throw new Error(`${label}: duplicado ${key}`);
    seen.add(key);
    const cents = scaled(r.cost, 2, `${label} coste`), conv = scaled(r.conversions, 4, `${label} conversiones`);
    const weekday = (new Date(t).getUTCDay() + 6) % 7;
    add(total, r.clicks, cents, conv);
    add(week[weekday], r.clicks, cents, conv);
    add(hours[r.hour], r.clicks, cents, conv);
    if (r.hour <= 6) add(overnight, r.clicks, cents, conv);
  });
  return { days, overnight: out(overnight), week: week.map(out), hours: hours.map(out), total: out(total) };
}
