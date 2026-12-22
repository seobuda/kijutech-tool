'use client';
// Google Ads v2 · los 4 pasos de la revisión. Lo que Brain ya contestó viene hecho; el resto lo confirma la persona. Las
// marcas se guardan en este navegador (no hay tabla para una revisión a medias) y se borran solas al terminarla, porque la
// clave lleva la fecha de la última. Terminar usa el formulario de siempre (closeAdsReviewAction, permiso `edit`).
import { useEffect, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { plural } from '@/lib/ads/format';
import { boton, Caja } from '../../../_ui/v2';

export type Paso = { id: string; titulo: string; hecho: boolean; chip: ReactNode; contenido: ReactNode; confirmar: string };

export function RevisionPasos({ clave, pasos, canEdit, pie, children }: { clave: string; pasos: Paso[]; canEdit: boolean; pie: ReactNode; children: ReactNode }) {
  const [marcas, setMarcas] = useState<string[]>([]);
  useEffect(() => {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(clave) ?? '[]');
      setMarcas(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    } catch {
      setMarcas([]);
    }
  }, [clave]);
  const marcar = (id: string, si: boolean) => {
    const v = si ? [...new Set([...marcas, id])] : marcas.filter((x) => x !== id);
    setMarcas(v);
    try {
      localStorage.setItem(clave, JSON.stringify(v));
    } catch {
      // Sin almacenamiento (modo privado): las marcas duran lo que dure la página.
    }
  };
  const hecho = (p: Paso) => p.hecho || marcas.includes(p.id);
  const hechos = pasos.filter(hecho).length;
  const faltan = pasos.length - hechos;
  const actual = pasos.find((p) => !hecho(p))?.id;
  return (
    <>
      <div className="flex max-w-60 flex-col gap-1.5 text-sm">
        <p className="flex justify-between"><span className="text-muted-foreground">Progreso</span><strong>{hechos} de {pasos.length}</strong></p>
        <div role="progressbar" aria-label="Pasos hechos" aria-valuemin={0} aria-valuemax={pasos.length} aria-valuenow={hechos} className="h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full bg-brand" style={{ width: `${(hechos / pasos.length) * 100}%` }} /></div>
      </div>
      <ol className="flex flex-col gap-3">
        {pasos.map((p, i) => (
          <li key={p.id}>
            <Caja tono={p.id === actual ? 'foco' : 'normal'} className="flex gap-4">
              <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold', hecho(p) ? 'bg-success-soft text-success' : p.id === actual ? 'bg-brand text-brand-foreground' : 'bg-secondary')}>
                {hecho(p) ? <Check className="size-4" aria-label="Hecho" /> : i + 1}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-2"><h2 className="text-base font-semibold">{p.titulo}</h2>{p.chip}</div>
                {p.contenido}
                {canEdit && !p.hecho && (marcas.includes(p.id)
                  ? <button type="button" onClick={() => marcar(p.id, false)} className={cn(boton('borde'), 'self-start')}>Volver a mirarlo</button>
                  : <button type="button" onClick={() => marcar(p.id, true)} className={cn(boton('secundario'), 'self-start')}>{p.confirmar}</button>)}
              </div>
            </Caja>
          </li>
        ))}
      </ol>
      <section aria-label="Terminar la revisión" className="flex flex-col items-start gap-3 border-t pt-5">
        <div className="text-sm text-muted-foreground">{pie}</div>
        {!canEdit ? <p className="text-sm text-muted-foreground">La termina quien lleva la cuenta.</p> : faltan > 0 ? <button type="button" disabled className={boton('secundario', 'disabled:opacity-60')}>Terminar la revisión (faltan {plural(faltan, 'paso')})</button> : <div className="w-full">{children}</div>}
      </section>
    </>
  );
}
