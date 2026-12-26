'use client';

import { useState, useTransition, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { boton } from '@/components/ui/piezas';
import { createExperimentAction, matchNewsAction, moveExperimentAction, newsToTasksAction, reviewNewsAction } from '@/lib/seo/novedades-actions';
import { BotonAccion } from '../_ui/accion';

const campo = 'mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-base font-normal focus-visible:outline-2 focus-visible:outline-ring';

export const ComprobarNovedades = () => <BotonAccion accion={() => matchNewsAction()}>Comprobar a quién afecta</BotonAccion>;

export function ResponderNovedad({ id, status, impacts, canEdit }: { id: string; status: string; impacts: { projectId: string; name: string; reason: string; taskId: string | null }[]; canEdit: boolean }) {
  const [sel, setSel] = useState<string[]>(impacts.filter((i) => !i.taskId).map((i) => i.projectId));
  const libres = impacts.filter((i) => !i.taskId);
  return (
    <div className="space-y-3">
      {impacts.length === 0 ? <p className="text-sm text-muted-foreground">Brain no ve ningún cliente afectado.</p> : (
        <fieldset className="space-y-1">
          <legend className="text-sm font-semibold">{impacts.length === 1 ? 'Toca a 1 cliente' : `Toca a ${impacts.length} clientes`}</legend>
          {impacts.map((i) => (
            <div key={i.projectId} className="flex min-h-11 flex-wrap items-center gap-2 text-sm">
              {canEdit && !i.taskId ? (
                <label className="inline-flex min-h-11 items-center gap-2 font-medium"><input type="checkbox" className="size-5 accent-[var(--brand)]" checked={sel.includes(i.projectId)} onChange={(e) => setSel((s) => (e.target.checked ? [...s, i.projectId] : s.filter((x) => x !== i.projectId)))} />{i.name}</label>
              ) : <span className="font-medium">{i.name}</span>}
              <span className="text-muted-foreground">{i.reason}</span>
              {i.taskId && <Link href={`/dashboard/projects/${i.projectId}/tareas?tarea=${i.taskId}`} className="inline-flex min-h-11 items-center font-medium underline underline-offset-2">Ver la tarea</Link>}
            </div>
          ))}
        </fieldset>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-start gap-2">
          {libres.length > 0 && sel.length > 0 && <BotonAccion tipo="principal" accion={() => newsToTasksAction(id, sel)}>{sel.length === 1 ? 'Crear 1 tarea' : `Crear ${sel.length} tareas`}</BotonAccion>}
          {status === 'nueva' ? <><BotonAccion accion={() => reviewNewsAction(id, 'tratada')}>Ya la he mirado</BotonAccion><BotonAccion tipo="borde" accion={() => reviewNewsAction(id, 'no_aplica')}>No nos afecta</BotonAccion></> : <BotonAccion tipo="borde" accion={() => reviewNewsAction(id, 'nueva')}>Volver a «Por mirar»</BotonAccion>}
        </div>
      )}
    </div>
  );
}

export function NuevoEnsayo({ clientes }: { clientes: { id: string; name: string }[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState(false);
  const [pendiente, start] = useTransition();
  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const d = new FormData(form);
    const s = (k: string) => String(d.get(k) ?? '');
    start(async () => {
      const r = await createExperimentAction({ projectId: s('projectId'), title: s('title'), hypothesis: s('hypothesis'), change: s('change'), metric: s('metric'), testUrls: s('testUrls').split('\n'), controlUrls: s('controlUrls').split('\n'), days: Number(s('days')) }).catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
      setError(r.ok ? null : r.error);
      setHecho(r.ok);
      if (r.ok) {
        form.reset();
        router.refresh();
      }
    });
  };
  return (
    <details className="rounded-xl border bg-card px-5">
      <summary className="flex min-h-12 cursor-pointer items-center font-semibold">Proponer un ensayo</summary>
      <form onSubmit={enviar} className="grid gap-4 pt-1 pb-5 text-sm font-medium sm:grid-cols-2">
        <label>Cliente<select name="projectId" required className={campo} defaultValue=""><option value="" disabled>Elige uno</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>Título<input name="title" required minLength={5} maxLength={200} className={campo} /></label>
        <label>Qué crees que pasará<textarea name="hypothesis" required minLength={10} rows={3} className={campo} /></label>
        <label>Qué se cambia<textarea name="change" required minLength={5} rows={3} className={campo} /></label>
        <label>Páginas de prueba <span className="font-normal text-muted-foreground">(una por línea)</span><textarea name="testUrls" required rows={4} placeholder="https://…" className={campo} /></label>
        <label>Páginas de control <span className="font-normal text-muted-foreground">(parecidas, sin tocar)</span><textarea name="controlUrls" rows={4} placeholder="https://…" className={campo} /></label>
        <label>Se mide<select name="metric" className={campo}><option value="clics">Clics</option><option value="impresiones">Impresiones</option><option value="posicion">Posición</option></select></label>
        <label>Días<input name="days" type="number" min={14} max={120} defaultValue={28} required className={campo} /></label>
        <div className="space-y-2 sm:col-span-2"><button type="submit" disabled={pendiente} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Guardar el ensayo'}</button>{error && <p role="alert" className="text-destructive">{error}</p>}{hecho && <p role="status" className="text-success">Ensayo propuesto.</p>}</div>
      </form>
    </details>
  );
}

export function MoverEnsayo({ id, status }: { id: string; status: string }) {
  const [texto, setTexto] = useState('');
  return (
    <div className="space-y-3 border-t pt-4">
      {status === 'propuesto' && <BotonAccion tipo="principal" accion={() => moveExperimentAction(id, 'empezar')}>Empezar</BotonAccion>}
      <label className="block text-sm font-medium">{status === 'propuesto' ? 'Motivo para descartarlo' : 'Conclusión'}<textarea rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} className={campo} /></label>
      <div className="flex flex-wrap items-start gap-2">
        {status === 'en_marcha' && <BotonAccion tipo="principal" accion={() => moveExperimentAction(id, 'terminar', texto)}>Terminar y guardar</BotonAccion>}
        <BotonAccion tipo="borde" accion={() => moveExperimentAction(id, 'descartar', texto)}>Descartar</BotonAccion>
      </div>
    </div>
  );
}
