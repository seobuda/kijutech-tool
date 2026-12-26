// Estrategia SEO · piezas de presentación (26 dic 2026). Sin estado: valen en servidor y en cliente.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Chip, ChipBorde, Cifra, Cifras } from '@/components/ui/piezas';
import type { ActiveStrategy, BetProgress, StrategyBet, StrategyDoc, StrategyFigure } from '@/lib/seo/estrategia/contrato';
import { AREA, DATOS, DECISION, HECHO, RESULTADO, cambio, fecha, horas, nf } from './vista';

const RESUMEN = 'min-h-11 cursor-pointer items-center font-semibold focus-visible:outline-2 focus-visible:outline-ring';
export const Plegado = ({ titulo, n, children }: { titulo: string; n?: number; children: ReactNode }) => (
  <details className="rounded-xl border bg-card px-4">
    <summary className={`flex gap-2 ${RESUMEN}`}>{titulo}{n != null && n > 0 && <Chip>{n}</Chip>}</summary>
    <div className="pb-4 text-sm">{children}</div>
  </details>
);

/** Cuatro cifras: al proponer, la partida; en marcha, cómo están hoy y de dónde venían. */
export function Partida({ figures, now }: { figures: StrategyFigure[]; now?: StrategyFigure[] }) {
  if (!figures.length) return null;
  return (
    <Cifras>
      {figures.slice(0, 4).map((f) => {
        const v = now ? now.find((x) => x.key === f.key) : f;
        const d = now ? cambio(f, v) : null;
        return <Cifra key={f.key} etiqueta={f.label} valor={v?.value == null ? 'Sin dato' : nf(v.value)} sinDato={v?.value == null} tono={d?.tone ?? 'neutro'} nota={d?.text ?? (v?.value == null ? (v?.note ?? undefined) : v.asOf ? `a ${fecha(v.asOf)}` : undefined)} />;
      })}
    </Cifras>
  );
}

const Par = ({ titulo, children }: { titulo: string; children: ReactNode }) => (
  <div className="space-y-1"><h4 className="text-sm font-semibold">{titulo}</h4>{children}</div>
);
const Lista = ({ xs }: { xs: string[] }) => <ul className="list-disc space-y-1 pl-5 text-sm [overflow-wrap:anywhere]">{xs.map((x, i) => <li key={i}>{x}</li>)}</ul>;

function Temas({ bet }: { bet: StrategyBet }) {
  if (!bet.topics.length) return <p className="text-sm text-muted-foreground">Se eligen al empezar.</p>;
  const nombres = bet.topics.map((t) => t.title);
  return (
    <>
      <Lista xs={nombres.slice(0, 4)} />
      {nombres.length > 4 && <details className="text-sm"><summary className={`inline-flex ${RESUMEN}`}>Ver {nombres.length - 4} más</summary><Lista xs={nombres.slice(4)} /></details>}
    </>
  );
}

/** Una apuesta: el porqué con su dato, qué se hace, qué se espera y cómo se sabrá. */
export function Apuesta({ bet, n, children }: { bet: StrategyBet; n: number; children?: ReactNode }) {
  return (
    <article className="space-y-4 rounded-xl border bg-card p-5" aria-labelledby={`apuesta-${bet.key}`}>
      <div className="space-y-1.5">
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><span>Apuesta {n}</span><ChipBorde>{horas(bet.hours)}</ChipBorde>{bet.carriedFrom && <Chip tono="info">Sigue de la anterior</Chip>}</p>
        <h3 id={`apuesta-${bet.key}`} className="text-lg font-semibold text-pretty [overflow-wrap:anywhere]">{bet.title}</h3>
        <p className="max-w-prose text-sm">{bet.why}</p>
        {bet.evidence[0] && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{bet.evidence[0].text} · {bet.evidence[0].source}</p>}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Par titulo="Cómo"><Lista xs={bet.how.slice(0, 3)} /></Par>
        <Par titulo="Temas"><Temas bet={bet} /></Par>
        <Par titulo="Qué esperamos"><p className="text-sm">{bet.expect.text}</p></Par>
        <Par titulo="Cómo lo sabremos">{bet.signals.length ? <ul className="space-y-1 text-sm">{bet.signals.slice(0, 3).map((s, i) => <li key={i}>{s.what} <span className="text-muted-foreground">· semana {s.byWeek}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">Por el trabajo hecho.</p>}</Par>
      </div>
      <details className="border-t pt-1 text-sm">
        <summary className={`inline-flex ${RESUMEN}`}>Quién hace qué</summary>
        <div className="space-y-3 pb-2">
          <dl className="grid gap-3 md:grid-cols-3">
            <div><dt className="font-semibold">Brain</dt><dd>{bet.brainDoes}</dd></div>
            <div><dt className="font-semibold">El equipo</dt><dd>{bet.personDoes}</dd></div>
            <div><dt className="font-semibold">La comprobación</dt><dd>{bet.checkedBy}</dd></div>
          </dl>
          {bet.how.length > 3 && <Par titulo="Más pasos"><Lista xs={bet.how.slice(3)} /></Par>}
          {bet.evidence.length > 1 && <Par titulo="Más datos"><Lista xs={bet.evidence.slice(1).map((e) => `${e.text} · ${e.source}`)} /></Par>}
          {bet.expect.assumptions.length > 0 && <Par titulo="La previsión supone"><Lista xs={bet.expect.assumptions} /></Par>}
          <Par titulo="Cambiaríamos si"><p>{bet.changeIf}</p></Par>
        </div>
      </details>
      {children}
    </article>
  );
}

/** Lo que no hace falta para decidir, plegado. */
export function Detalles({ doc }: { doc: StrategyDoc }) {
  return (
    <section aria-label="Más detalle" className="grid gap-2.5">
      {doc.areas.length > 0 && (
        <Plegado titulo="Áreas revisadas" n={doc.areas.length}>
          <ul className="divide-y">
            {doc.areas.map((a) => (
              <li key={a.key} className="space-y-1 py-2.5">
                <p className="flex flex-wrap items-center gap-2"><strong>{a.label}</strong><Chip tono={AREA[a.state]?.t}>{AREA[a.state]?.l ?? 'Sin dato'}</Chip><span className="text-muted-foreground">{DECISION[a.decision]}</span></p>
                <p>{a.reason}</p>
                {a.decision !== 'atacar' && a.reopen && <p className="text-muted-foreground">Se reabre si: {a.reopen}</p>}
              </li>
            ))}
          </ul>
        </Plegado>
      )}
      {doc.not.length > 0 && <Plegado titulo="Lo que no hacemos" n={doc.not.length}><ul className="space-y-2">{doc.not.map((x, i) => <li key={i}><strong>{x.title}.</strong> {x.reason}</li>)}</ul></Plegado>}
      {doc.risks.length > 0 && <Plegado titulo="Riesgos" n={doc.risks.length}><Lista xs={doc.risks} /></Plegado>}
      {doc.needs.length > 0 && <Plegado titulo="Lo que necesitamos del cliente" n={doc.needs.length}><ul className="space-y-2">{doc.needs.map((x) => <li key={x.key}><strong>{x.title}</strong> <span className="text-muted-foreground">· semana {x.dueWeek}{x.required ? '' : ' · recomendado'}</span>{x.detail && <span className="block">{x.detail}</span>}</li>)}</ul></Plegado>}
      {doc.changeIf.length > 0 && <Plegado titulo="Qué nos haría cambiar" n={doc.changeIf.length}><Lista xs={doc.changeIf} /></Plegado>}
      {doc.spare.length > 0 && <Plegado titulo="Si sobran horas" n={doc.spare.length}><Lista xs={doc.spare.map((x) => `${x.title} · ${horas(x.hours)}`)} /></Plegado>}
      {doc.learning.length > 0 && <Plegado titulo="Lo aprendido antes" n={doc.learning.length}><Lista xs={doc.learning.map((x) => x.text)} /></Plegado>}
    </section>
  );
}

/** Las tres respuestas en una línea. Nunca una nota única. */
export function TresRespuestas({ b }: { b: BetProgress }) {
  const { data, done, result } = b.answers;
  const filas = [
    { q: 'Datos', c: DATOS[data.state], x: null },
    { q: 'Trabajo', c: HECHO[done.state], x: done.items ? `${done.doneItems} de ${done.items}` : null },
    { q: 'Resultado', c: RESULTADO[result.state], x: result.checkOn ? `se mira el ${fecha(result.checkOn)}` : null }
  ];
  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
      {filas.map((k) => <div key={k.q} className="flex flex-wrap items-center gap-1.5"><dt className="text-muted-foreground">{k.q}</dt><dd className="flex flex-wrap items-center gap-1.5"><Chip tono={k.c?.t}>{k.c?.l ?? 'Sin dato'}</Chip>{k.x && <span className="tabular-nums">{k.x}</span>}</dd></div>)}
    </dl>
  );
}

export function ApuestasActivas({ a, base }: { a: ActiveStrategy; base: string }) {
  return (
    <ul className="grid gap-3">
      {a.bets.map((b) => (
        <li key={b.lineId} className="space-y-2 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <h3 className="flex flex-wrap items-center gap-2 font-semibold text-pretty [overflow-wrap:anywhere]">{b.title}{b.status === 'cancelada' && <Chip>Retirada</Chip>}</h3>
            <Link href={`${base}/estrategia/seguimiento#apuesta-${b.key}`} aria-label={`Ver el seguimiento: ${b.title}`} className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-2">Ver seguimiento</Link>
          </div>
          <TresRespuestas b={b} />
        </li>
      ))}
    </ul>
  );
}
