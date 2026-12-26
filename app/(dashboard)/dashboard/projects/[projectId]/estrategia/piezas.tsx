// Estrategia SEO · piezas de presentación (26 dic 2026). Sin estado: valen en servidor y en cliente.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Caja, Chip, ChipBorde, Cifra, Cifras, boton } from '@/components/ui/piezas';
import type { ActiveStrategy, BetProgress, DataAnswer, StrategyBet, StrategyDoc, StrategyFigure } from '@/lib/seo/estrategia/contrato';
import { AREA, DATOS, DECISION, HECHO, SEGURIDAD, SENAL, cambio, fecha, hoy, horas, nf, resultado, retiradasAlFinal } from './vista';

const RESUMEN = 'min-h-11 cursor-pointer items-center font-semibold focus-visible:outline-2 focus-visible:outline-ring';
/** `plano`: dentro de otra caja, solo una línea que separa. */
export const Plegado = ({ titulo, n, plano, children }: { titulo: string; n?: number; plano?: boolean; children: ReactNode }) => (
  <details className={plano ? 'border-t' : 'rounded-xl border bg-card px-4'}>
    <summary className={`flex gap-2 ${RESUMEN}`}>{titulo}{n != null && n > 0 && <Chip>{n}</Chip>}</summary>
    <div className="pb-4 text-sm">{children}</div>
  </details>
);

/** Cuatro cifras: al proponer, la partida; en marcha, cómo están hoy y cuánto han cambiado. */
export function Partida({ figures, now }: { figures: StrategyFigure[]; now?: StrategyFigure[] }) {
  if (!figures.length) return null;
  const today = hoy();
  const clics = (now ?? figures).find((x) => x.unit === 'clics')?.value ?? null;
  return (
    <Cifras compacta>
      {figures.slice(0, 4).map((f) => {
        const v = now ? now.find((x) => x.key === f.key) : f;
        const d = now ? cambio(f, v, { today, clics }) : null;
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

/** Una apuesta: por qué, con qué temas y qué se espera. El cómo y quién hace qué, plegados. `plana`: dentro de otra caja. */
export function Apuesta({ bet, n, plana, children }: { bet: StrategyBet; n: number; plana?: boolean; children?: ReactNode }) {
  return (
    <article className={plana ? 'space-y-4 border-t py-4' : 'space-y-4 rounded-xl border bg-card p-5'} aria-labelledby={`apuesta-${bet.key}`}>
      <div className="space-y-1.5">
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><span>Apuesta {n}</span><ChipBorde>{horas(bet.hours)}</ChipBorde>{bet.carriedFrom && <Chip tono="info">Sigue de la anterior</Chip>}</p>
        <h3 id={`apuesta-${bet.key}`} className="font-semibold text-pretty [overflow-wrap:anywhere]">{bet.title}</h3>
        <p className="max-w-prose text-sm">{bet.why}</p>
        {bet.evidence[0] && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{bet.evidence[0].text} · {bet.evidence[0].source}</p>}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Par titulo="Temas"><Temas bet={bet} /></Par>
        <Par titulo="Qué esperamos"><p className="text-sm">{bet.expect.text}</p><p className="text-sm text-muted-foreground">{SEGURIDAD[bet.expect.mode]}{bet.expect.byDays ? ` · se sabrá unas ${Math.round(bet.expect.byDays / 7)} semanas después de hacerlo` : ''}</p></Par>
      </div>
      <details className="border-t pt-1 text-sm">
        <summary className={`inline-flex ${RESUMEN}`}>Cómo y quién hace qué</summary>
        <div className="space-y-3 pb-2">
          <Par titulo="Cómo"><Lista xs={bet.how} /></Par>
          <dl className="grid gap-3 md:grid-cols-3">
            <div><dt className="font-semibold">Brain</dt><dd>{bet.brainDoes}</dd></div>
            <div><dt className="font-semibold">El equipo</dt><dd>{bet.personDoes}</dd></div>
            <div><dt className="font-semibold">La comprobación</dt><dd>{bet.checkedBy}</dd></div>
          </dl>
          <Par titulo="Cómo lo sabremos">{bet.signals.length ? <ul className="space-y-1 text-sm">{bet.signals.map((s, i) => <li key={i}>{s.what} <span className="text-muted-foreground">· semana {s.byWeek}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">Por el trabajo hecho.</p>}</Par>
          {bet.evidence.length > 1 && <Par titulo="Más datos"><Lista xs={bet.evidence.slice(1).map((e) => `${e.text} · ${e.source}`)} /></Par>}
          {bet.expect.assumptions.length > 0 && <Par titulo="La previsión supone"><Lista xs={bet.expect.assumptions} /></Par>}
          <Par titulo="Cambiaríamos si"><p>{bet.changeIf}</p></Par>
        </div>
      </details>
      {children}
    </article>
  );
}

/** Reseñas: se recomienda, nunca es una apuesta. También con la estrategia en marcha. */
export function Recomendado({ doc, base, breve }: { doc: StrategyDoc; base: string; breve?: boolean }) {
  return doc.recommendations.map((r) => (
    <Caja key={r.key} tono="duda" className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 space-y-1"><h2 className="flex flex-wrap items-center gap-2 font-semibold">{r.title}<Chip>Recomendado</Chip></h2>{!breve && <p className="max-w-prose text-sm text-muted-foreground">{r.why}</p>}</div>
      <Link href={`${base}/estrategia/resenas`} className={boton('borde')}>Ver reseñas</Link>
    </Caja>
  ));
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

/** ¿Hay datos fiables? Se dice una vez por proyecto, con la salida si faltan. */
export function Datos({ data, base }: { data: DataAnswer; base: string }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span className="font-semibold">Datos de Google</span><Chip tono={DATOS[data.state]?.t}>{DATOS[data.state]?.l ?? 'Sin dato'}</Chip><span className="[overflow-wrap:anywhere]">{data.text}</span>
      {data.state === 'faltan' && <Link href={`${base}/edit`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-2">Editar proyecto</Link>}
    </p>
  );
}

/** Las tres respuestas en una línea. Nunca una nota única. */
export function TresRespuestas({ b }: { b: BetProgress }) {
  const { done, signal, result } = b.answers;
  const mira = (x: { checkOn: string | null }) => (x.checkOn ? `se mira el ${fecha(x.checkOn)}` : null);
  const filas = [
    { q: 'Trabajo', c: HECHO[done.state], x: done.items ? `${done.doneItems} de ${done.items}` : null },
    { q: 'Señales', c: SENAL[signal.state], x: mira(signal) },
    { q: 'Resultado', c: resultado(result.state), x: mira(result) }
  ];
  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
      {filas.map((k) => <div key={k.q} className="flex items-start gap-1.5"><dt className="shrink-0 text-muted-foreground">{k.q}</dt><dd className="flex min-w-0 flex-wrap items-center gap-x-1.5"><Chip tono={k.c?.t}>{k.c?.l ?? 'Sin dato'}</Chip>{k.x && <span className="tabular-nums">{k.x}</span>}</dd></div>)}
    </dl>
  );
}

export function ApuestasActivas({ a, base }: { a: ActiveStrategy; base: string }) {
  return (
    <ul className="divide-y border-t">
      {retiradasAlFinal(a.bets).map((b) => (
        <li key={b.lineId} className="space-y-1 py-2.5 last:pb-0">
          <h3 className="flex flex-wrap items-center gap-2 font-semibold text-pretty"><Link href={`${base}/estrategia/seguimiento#apuesta-${b.key}`} className="inline-flex min-h-11 items-center underline-offset-2 [overflow-wrap:anywhere] hover:underline focus-visible:outline-2 focus-visible:outline-ring">{b.title}</Link>{b.status === 'cancelada' && <Chip>Retirada</Chip>}</h3>
          <TresRespuestas b={b} />
        </li>
      ))}
    </ul>
  );
}
