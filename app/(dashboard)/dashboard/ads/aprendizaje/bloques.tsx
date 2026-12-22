// Google Ads · bloques de aprendizaje de la agencia: los usan la pantalla antigua (aprendizaje) y las de Ads v2 (Practicar y
// Equipo). Solo pintan; los datos los carga cada página.
import { Badge } from '@/components/ui/page';
import type { ExpertUsage } from '@/lib/ads/expert';
import { day as fmtDay, num, pct as fmtPct } from '@/lib/ads/format';
import { VERDICT_LABEL } from '@/lib/ads/plan-labels';
import type { AgencyView } from '@/lib/ads/plan-views';

const pct = (v: number | null) => fmtPct(v, 1);
const eur = (v: number | null) => num(v, 2);
// Tablas largas: altura acotada con su propio scroll y la cabecera fija (patrón de la Cartera, PA-12).
const SCROLL = '-mx-5 max-h-[55dvh] overflow-auto';
const HEAD = 'sticky top-0 z-10 bg-card text-left text-xs text-muted-foreground';

export function Memoria({ v }: { v: AgencyView }) {
  return (
    <>
      {v.memory.length ? (
        <div className={SCROLL}>
          <table className="w-full text-sm">
            <caption className="sr-only">Resultados medidos por tipo de acción</caption>
            <thead className={HEAD}>
              <tr className="border-b">
                <th scope="col" className="px-5 py-2 font-medium">Acción</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Funcionó</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">No concluyente</th>
                <th scope="col" className="px-5 py-2 text-right font-medium">Perjudicó</th>
              </tr>
            </thead>
            <tbody>
              {v.memory.map((m) => (
                <tr key={m.actionKey} className="border-b last:border-b-0">
                  <td className="px-5 py-1.5">{m.actionKey.replace(/_/g, ' ')}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{m.funciono}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{m.no_concluyente}</td>
                  <td className={`px-5 py-1.5 text-right tabular-nums ${m.perjudico ? 'text-destructive' : ''}`}>{m.perjudico}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Aún no hay nada medido. Cada propuesta de riesgo medio o alto aplicada se evalúa al cerrar su ventana (28 días por defecto, más 3 de madurez).</p>
      )}
    </>
  );
}

export function Sectores({ v }: { v: AgencyView }) {
  return (
    <>
      {v.sectors.length ? (
        <div className={SCROLL}>
          <table className="w-full text-sm">
            <caption className="sr-only">Medianas por sector</caption>
            <thead className={HEAD}>
              <tr className="border-b">
                <th scope="col" className="px-5 py-2 font-medium">Sector</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Cuentas</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">CPC</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">CTR</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Tasa de conv.</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">CPL</th>
                <th scope="col" className="px-5 py-2 font-medium">Punto de partida</th>
              </tr>
            </thead>
            <tbody>
              {v.sectors.map((s) => (
                <tr key={`${s.sector}-${s.campaignType}`} className="border-b last:border-b-0">
                  <td className="px-5 py-1.5">{s.sector}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{s.nAccounts}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{eur(s.cpc)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{pct(s.ctr)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{pct(s.cr)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{eur(s.cpl)}</td>
                  <td className="px-5 py-1.5">{s.prior ? `${pct(s.prior.mu)} · fuerza ${s.prior.m}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Ningún sector llega a 3 cuentas con datos.</p>
      )}
      {Object.keys(v.sectorCounts).length > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          Cuentas por sector: {Object.entries(v.sectorCounts).map(([k, n]) => `${k} ${n}`).join(' · ')}.
        </p>
      )}
    </>
  );
}

export function Aplicado({ v }: { v: AgencyView }) {
  return (
    <>
      <p className="mb-3 text-xs text-muted-foreground">De planificación, de la auditoría y del lote de términos. Control: experimento, campañas no tocadas de la cuenta o, si no hay, antes y después.</p>
      {v.outcomes.length ? (
        <ul className="-mx-5 max-h-[55dvh] divide-y overflow-auto border-y text-sm">
          {v.outcomes.map((o) => (
            <li key={o.id} className="px-5 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {o.account} · {o.title}
                </span>
                <Badge tone={o.verdict === 'funciono' ? 'success' : o.verdict === 'perjudico' ? 'danger' : 'neutral'}>{o.verdict ? (VERDICT_LABEL[o.verdict] ?? o.verdict) : o.status === 'sin_datos' ? 'sin datos' : `se mide el ${o.evalOn}`}</Badge>
              </div>
              <div className="text-xs text-muted-foreground">
                {o.capability} · aplicado el {o.appliedOn}. {o.note ?? ''}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Nada aplicado con predicción todavía.</p>
      )}
    </>
  );
}

export function Experimentos({ v }: { v: AgencyView }) {
  return (
    <>
      <p className="mb-3 text-xs text-muted-foreground">Siempre dentro de una cuenta: entre cuentas no hay potencia y no se puede explicar a un cliente por qué no recibió una mejora.</p>
      {v.experiments.length ? (
        <ul className="-mx-5 max-h-[55dvh] divide-y overflow-auto border-y text-sm">
          {v.experiments.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2">
              <span>
                {e.account} · {e.title}
              </span>
              <span className="text-xs text-muted-foreground">
                {e.startsOn} → {e.endsOn} · {e.verdict ? (VERDICT_LABEL[e.verdict] ?? e.verdict) : e.status}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Ninguno todavía.</p>
      )}
    </>
  );
}

export function UsoIA({ expert }: { expert: ExpertUsage | null }) {
  return (
    <>
      {!expert ? (
        <p className="text-sm text-destructive">No se pudo leer el uso del chat ahora mismo (detalle en el registro). Recarga en un momento.</p>
      ) : (
        <div className="space-y-4 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            {expert.gate.mode === 'real' ? <Badge tone="success">IA encendida</Badge> : <Badge tone="warning">Sin IA: responde la plantilla</Badge>}
            {expert.gate.reason && <span className="text-muted-foreground">{expert.gate.reason}.</span>}
          </p>
          <p className="text-xs text-muted-foreground">
            El chat puede gastar como mucho {eur(expert.month.chatCapUsd)} $ al mes: su parte de los {eur(expert.month.capUsd)} $ del tope de IA de Google Ads (el resto queda para el juez de términos y el redactor).
          </p>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {[
              ['Preguntas', String(expert.month.total)],
              ['Redactadas por IA', String(expert.month.ia)],
              ['Sin IA (plantilla)', String(expert.month.plantilla)],
              ['Sin vista', String(expert.month.sinVista)],
              ['Con error', String(expert.month.error)],
              ['En curso', String(expert.month.enCurso)],
              ['Gasto del chat', `${eur(expert.month.costUsd)} $ de ${eur(expert.month.chatCapUsd)} $`]
            ].map(([k, val]) => (
              <div key={k} className="rounded-lg border px-3 py-2">
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="text-base font-semibold tabular-nums">{val}</dd>
              </div>
            ))}
          </dl>
          {expert.topPresets.length > 0 && (
            <div>
              <h3 className="mb-1 text-xs font-medium text-muted-foreground">Preguntas preestablecidas más usadas</h3>
              <ul className="space-y-0.5">
                {expert.topPresets.map((q) => (
                  <li key={q.text} className="flex justify-between gap-3">
                    <span>{q.text}</span>
                    <span className="tabular-nums text-muted-foreground">{q.n}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <h3 className="mb-1 text-xs font-medium text-muted-foreground">Lo que no supo responder (últimos 30 días){expert.unanswered.length ? ` · ${expert.unanswered.length}` : ''}</h3>
            {expert.unanswered.length ? (
              <ul className="max-h-72 divide-y overflow-auto rounded-lg border">
                {expert.unanswered.map((q, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-x-3 px-3 py-2">
                    <span className="min-w-0">«{q.text}»</span>
                    <span className="text-xs text-muted-foreground">
                      {q.account ?? 'cuenta'} · {q.section} · {fmtDay(q.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Nada todavía: todas las preguntas han encontrado su vista.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

export function Rentabilidad({ filas }: { filas: NonNullable<AgencyView['profitability']> }) {
  return (
    <>
      {filas.length ? (
        <div className={SCROLL}>
          <table className="w-full text-sm">
            <caption className="sr-only">Cuota frente a horas por cliente</caption>
            <thead className={HEAD}>
              <tr className="border-b">
                <th scope="col" className="px-5 py-2 font-medium">Cliente</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Cuota al mes</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Horas del mes</th>
                <th scope="col" className="px-5 py-2 text-right font-medium">Ingreso por hora</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((p) => (
                <tr key={p.client} className="border-b last:border-b-0">
                  <td className="px-5 py-1.5">{p.client}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{eur(p.fee)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{num(p.hoursMonth, 1)}</td>
                  <td className="px-5 py-1.5 text-right tabular-nums">{eur(p.perHour)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Ninguna cuenta de Ads vinculada a un cliente (las simuladas nunca se vinculan).</p>
      )}
    </>
  );
}
