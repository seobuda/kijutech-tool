// Estrategia SEO · aprendizaje entre clientes de la MISMA cuenta (26 dic 2026). Reglas PURAS. Solo cuentas y porcentajes de tipos
// de apuesta: ni nombres, ni dominios, ni cifras de otro cliente. Aconseja; no cambia nada solo.
import type { Lesson, StrategyForecast, Verdict } from '@/lib/seo/estrategia/contrato';
import { againstForecast } from '@/lib/seo/estrategia/cierre-rules';

export const MIN_CASES = 5;
export const MIN_CLIENTS = 3;
/** Un cliente con muchas estrategias aporta como mucho sus dos lecturas más recientes de cada tipo. */
export const MAX_PER_CLIENT = 2;

export type Case = { clientId: string; playbook: string; verdict: Verdict; readOn: string; sector: string | null; monthlyHours: number | null };
export type Me = { sector: string | null; monthlyHours: number | null };
const JUDGED: Verdict[] = ['funciono', 'no_funciono', 'no_concluyente'];
export const sizeOf = (h: number | null): 'pequeno' | 'medio' | 'grande' | null => (h == null ? null : h <= 8 ? 'pequeno' : h <= 20 ? 'medio' : 'grande');
const norm = (s: string | null) => s?.trim().toLowerCase() || null;

export function capped(cases: Case[]): Case[] {
  const per = new Map<string, number>();
  return cases
    .filter((c) => JUDGED.includes(c.verdict))
    .sort((a, b) => b.readOn.localeCompare(a.readOn))
    .filter((c) => {
      const k = `${c.clientId}|${c.playbook}`;
      per.set(k, (per.get(k) ?? 0) + 1);
      return per.get(k)! <= MAX_PER_CLIENT;
    });
}
const enough = (cs: Case[]) => cs.length >= MIN_CASES && new Set(cs.map((c) => c.clientId)).size >= MIN_CLIENTS;

export type Lean = 'bien' | 'mal' | 'desigual';
const LEAD: Record<Lean, string> = { bien: 'Suele funcionar', mal: 'No suele funcionar', desigual: 'Resultado desigual' };
/** Qué aconsejaba un texto ya guardado, para comprobar después si acertó. */
export const leanOf = (text: string): Lean | null => (Object.keys(LEAD) as Lean[]).find((k) => text.startsWith(LEAD[k])) ?? null;

export function lessons(all: Case[], me: Me, labels: Record<string, string>): Lesson[] {
  const base = capped(all);
  const sector = norm(me.sector);
  const size = sizeOf(me.monthlyHours);
  const same = { sector: (c: Case) => sector != null && norm(c.sector) === sector, size: (c: Case) => size != null && sizeOf(c.monthlyHours) === size };
  // Del filtro más parecido al más general; se usa el primero que aún tenga casos suficientes.
  const filters: [string | null, (c: Case) => boolean][] = [['mismo sector y tamaño', (c) => same.sector(c) && same.size(c)], ['mismo sector', same.sector], ['tamaño parecido', same.size], [null, () => true]];
  const out: Lesson[] = [];
  for (const playbook of [...new Set(base.map((c) => c.playbook))].sort()) {
    const mine = base.filter((c) => c.playbook === playbook);
    const hit = filters.map(([name, f]) => ({ name, cs: mine.filter(f) })).find((x) => enough(x.cs));
    if (!hit) continue;
    const cases = hit.cs.length;
    const clients = new Set(hit.cs.map((c) => c.clientId)).size;
    const worked = hit.cs.filter((c) => c.verdict === 'funciono').length;
    const notWorked = hit.cs.filter((c) => c.verdict === 'no_funciono').length;
    const lean: Lean = worked / cases >= 0.6 ? 'bien' : notWorked / cases >= 0.6 ? 'mal' : 'desigual';
    out.push({ playbook, label: labels[playbook] ?? playbook, cases, clients, worked, notWorked, filter: hit.name, text: `${LEAD[lean]}: ${worked} de ${cases} casos de ${clients} clientes${hit.name ? ` (${hit.name})` : ''}.` });
  }
  return out;
}

export type TrackRecord = { forecast: { cases: number; within: number; above: number; below: number; text: string }; advice: { cases: number; hits: number; text: string } };
export type TrackInput = { clientId: string; verdict: Verdict; expected: StrategyForecast; real: number | null; advice: string | null };
/** Previsto frente a real, y si los consejos acertaron. Con menos de cinco casos no da porcentajes. */
export function track(rows: TrackInput[]): TrackRecord {
  const done = rows.filter((r) => r.verdict !== 'no_se_hizo' && r.verdict !== 'no_medible');
  const f = done.map((r) => againstForecast(r.expected, r.real)).filter((x) => x != null);
  const within = f.filter((x) => x === 'dentro').length;
  const above = f.filter((x) => x === 'por_encima').length;
  const judged = rows.flatMap((r) => {
    const lean = r.advice ? leanOf(r.advice) : null;
    return lean && lean !== 'desigual' && (r.verdict === 'funciono' || r.verdict === 'no_funciono') ? [(lean === 'bien') === (r.verdict === 'funciono')] : [];
  });
  const hits = judged.filter(Boolean).length;
  return {
    forecast: { cases: f.length, within, above, below: f.length - within - above, text: f.length < MIN_CASES ? `Aún pocos casos (${f.length} de ${MIN_CASES}).` : `${within} de ${f.length} previsiones quedaron dentro del rango.` },
    advice: { cases: judged.length, hits, text: judged.length < MIN_CASES ? `Aún pocos casos (${judged.length} de ${MIN_CASES}).` : `${hits} de ${judged.length} consejos acertaron.` }
  };
}
