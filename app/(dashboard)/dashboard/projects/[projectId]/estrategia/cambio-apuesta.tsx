// Estrategia SEO · propuesta de cambiar UNA apuesta: qué pasa, qué se ha descartado, el antes y el después y qué cuesta.
import { Caja, Chip } from '@/components/ui/piezas';
import type { ProposalView } from '@/lib/seo/estrategia/contrato';
import { DecidirCambio } from './decidir';
import { Plegado } from './piezas';
import { antesDespues, horas } from './vista';

export function CambioApuesta({ projectId, p, isAdmin, foco }: { projectId: string; p: ProposalView; isAdmin: boolean; foco?: boolean }) {
  const c = p.change;
  if (!c) return null;
  const tareas = (xs: { id: string; title: string }[]) => (xs.length ? <ul className="list-disc space-y-1 pl-5 text-sm">{xs.map((t) => <li key={t.id} className="[overflow-wrap:anywhere]">{t.title}</li>)}</ul> : <p className="text-sm text-muted-foreground">Ninguna</p>);
  return (
    <Caja id="cambio" tono={foco ? 'foco' : 'normal'} aria-label="Cambio propuesto" className="space-y-4">
      <div className="space-y-1.5">
        <p><Chip tono="aviso">Cambio por decidir</Chip></p>
        <h2 className="font-semibold text-pretty [overflow-wrap:anywhere]">{c.to ? 'Cambiar' : 'Retirar'}: {c.from.title}</h2>
        <p className="max-w-prose text-sm">{c.reason || c.what}</p>
      </div>
      <dl className="divide-y border-y">
        {antesDespues(c.from, c.to).map((f) => (
          <div key={f.label} className="grid gap-x-4 gap-y-1 py-3 text-sm sm:grid-cols-[7rem_1fr_1fr]">
            <dt className="font-semibold">{f.label}</dt>
            <dd className="text-muted-foreground [overflow-wrap:anywhere]"><span className="font-medium">Antes: </span>{f.antes}</dd>
            <dd className="[overflow-wrap:anywhere]"><span className="font-medium">Después: </span>{f.despues}</dd>
          </div>
        ))}
        <div className="grid gap-x-4 gap-y-1 py-3 text-sm sm:grid-cols-[7rem_1fr]"><dt className="font-semibold">Qué cuesta</dt><dd>{c.costHours > 0 ? `${horas(c.costHours)} de trabajo` : 'Sin horas de más'}</dd></div>
      </dl>
      {isAdmin ? <DecidirCambio projectId={projectId} proposalId={p.id} /> : <p className="text-sm text-muted-foreground">Lo decide un administrador. Mientras tanto, sigue igual.</p>}
      {c.reason && c.reason !== c.what && <Plegado plano titulo="Qué pasaría"><p className="max-w-prose">{c.what}</p></Plegado>}
      <Plegado plano titulo="Qué se ha descartado antes" n={c.discarded.length}><ul className="space-y-1.5">{c.discarded.map((d, i) => <li key={i}><strong>{d.cause}:</strong> {d.result}</li>)}</ul></Plegado>
      <Plegado plano titulo="Tareas ya encargadas" n={c.tasksToFinish.length + c.tasksToCancel.length}>
        <div className="grid gap-4 md:grid-cols-2"><div className="space-y-1"><h3 className="font-semibold">Se terminan</h3>{tareas(c.tasksToFinish)}</div><div className="space-y-1"><h3 className="font-semibold">Se cancelan</h3>{tareas(c.tasksToCancel)}</div></div>
      </Plegado>
    </Caja>
  );
}
