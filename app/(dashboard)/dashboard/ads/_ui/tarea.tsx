// Google Ads v2 · la ÚNICA pieza que pinta una tarea (R1, R3): Mi día, Qué hacer, Cambios y la ficha de la tarea la usan con
// un modo distinto. Sin estado; los botones de respuesta llegan como `acciones` (tarea-respuestas.tsx, de cliente).
//  - foco: abierta, borde naranja, con «Cómo lo sabe Brain» y «Compruébalo tú».
//  - fila: numerada, con su impacto y un botón.   - duda: sin número, dentro de la caja discontinua.
//  - lista: tarjeta-enlace de la columna izquierda de la ficha.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { plural } from '@/lib/ads/format';
import type { Tarea } from '@/lib/ads/tareas-v2';
import { hrefTarea, verboTarea } from '@/lib/ads/tarea-respuesta';
import { boton, Caja, ChipConfianza, ChipNivel } from './v2';

const desde = (dias: number) => (dias <= 0 ? 'hoy' : plural(dias, 'día'));
const PANEL = 'rounded-lg bg-muted/40 p-4';

/** Confianza, de quién es, desde cuándo y quién puede hacerla. */
export function TareaMeta({ t, conMinutos, sinAmbito }: { t: Tarea; conMinutos?: boolean; sinAmbito?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted-foreground">
      <ChipConfianza valor={t.confianza} />
      {!sinAmbito && <span className="[overflow-wrap:anywhere]"><span className="font-medium text-foreground">{t.ambito}</span> · {desde(t.dias)}</span>}
      {t.simulada && <span className="font-medium text-warning-strong">Simulada</span>}
      <ChipNivel valor={t.nivel} />
      {conMinutos && <span>unos {t.minutos} min</span>}
    </div>
  );
}

export function TareaImpacto({ t, grande }: { t: Tarea; grande?: boolean }) {
  if (!t.impacto) return null;
  return (
    <p className="shrink-0 text-right">
      <span className={cn('block font-bold tabular-nums', grande ? 'text-xl text-warning-strong' : 'text-base')}>{t.impacto.valor}</span>
      <span className="block text-xs text-muted-foreground">{t.impacto.texto}</span>
    </p>
  );
}

/** Pruebas: lo que no está confirmado se ve distinto y lo dice (R1). */
export function TareaPruebas({ t }: { t: Pick<Tarea, 'pruebas'> }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 text-sm [overflow-wrap:anywhere]">
      {t.pruebas.map((p, i) => <li key={i} className={p.confirmada ? undefined : 'text-info'}>{p.texto}</li>)}
    </ul>
  );
}
export function TareaPasos({ t }: { t: Pick<Tarea, 'pasos'> }) {
  if (!t.pasos.length) return <p className="text-sm text-muted-foreground">Brain no tiene una guía para este aviso. Pide ayuda si te atascas.</p>;
  return <ol className="list-decimal space-y-1.5 pl-5 text-sm">{t.pasos.map((p, i) => <li key={i}>{p}</li>)}</ol>;
}

const Numero = ({ n, foco }: { n: number; foco?: boolean }) => (
  <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums', foco ? 'bg-brand text-brand-foreground' : 'bg-secondary')}>
    <span className="sr-only">Tarea </span>{n}
  </span>
);

export function TareaVista({ t, modo, numero, acciones, activa, sinAmbito, enCuenta, esResponsable }: { esResponsable?: boolean; /** «Qué hacer» de la cuenta: la tarea se abre allí, sin salir de su menú. */ enCuenta?: string; t: Tarea; modo: 'foco' | 'fila' | 'duda' | 'lista'; numero?: number; acciones?: ReactNode; activa?: boolean; sinAmbito?: boolean }) {
  const href = enCuenta ? `${enCuenta}?aviso=${t.avisoIds[0]}` : hrefTarea(t);
  const detalle = t.pruebas.find((p) => p.texto !== t.titulo)?.texto;

  if (modo === 'lista')
    return (
      <Link href={href} aria-current={activa ? 'page' : undefined} className={cn('block rounded-xl border bg-card p-3.5 hover:border-input focus-visible:outline-2 focus-visible:outline-ring', activa && 'border-brand hover:border-brand')}>
        <span className="flex flex-wrap items-center gap-1.5">
          {numero !== undefined && <span className="mr-0.5 text-sm font-bold tabular-nums">{numero}</span>}
          <ChipConfianza valor={t.confianza} />
          <ChipNivel valor={t.nivel} />
        </span>
        <span className="mt-1.5 block text-sm font-semibold text-pretty [overflow-wrap:anywhere]">{t.titulo}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{[`${t.minutos} min`, t.avisoIds.length > 1 ? `agrupa ${t.avisoIds.length} avisos` : desde(t.dias)].join(' · ')}</span>
      </Link>
    );

  if (modo === 'foco')
    return (
      <Caja tono="foco" aria-label={`Tarea: ${t.titulo}`} className="flex flex-col gap-4 sm:flex-row">
        {numero !== undefined && <Numero n={numero} foco />}
        <div className="min-w-0 flex-1 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4 sm:flex-nowrap">
            <div className="min-w-0">
              <TareaMeta t={t} conMinutos sinAmbito={sinAmbito} />
              <h3 className="mt-2 text-xl leading-snug font-bold text-pretty [overflow-wrap:anywhere]">
                <Link href={href} className="hover:underline">{t.titulo}</Link>
              </h3>
              {t.porQue && <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{t.porQue}</p>}
            </div>
            <TareaImpacto t={t} grande />
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className={PANEL}>
              <h4 className="mb-2 text-sm font-semibold">Cómo lo sabe Brain</h4>
              <TareaPruebas t={t} />
            </div>
            <div className={PANEL}>
              <h4 className="mb-2 text-sm font-semibold">{t.confianza === 'por_comprobar' ? 'Compruébalo tú' : 'Qué hacer'} · {t.minutos} min</h4>
              <TareaPasos t={t} />
            </div>
          </div>
          {acciones}
        </div>
      </Caja>
    );

  const verbo = verboTarea(t, esResponsable);
  const lado = t.esperaDatos ? (
    <p className="text-sm text-muted-foreground">Brain lo mira solo cuando lleguen los datos</p>
  ) : (
    <Link href={href} className={boton('secundario')} aria-label={`${modo === 'duda' ? 'Comprobar' : verbo}: ${t.titulo}`}>
      {modo === 'duda' ? `Comprobar · ${t.minutos} min` : verbo}
    </Link>
  );
  return (
    <article className={cn('flex flex-wrap items-center gap-4', modo === 'fila' ? 'rounded-xl border bg-card px-5 py-4' : 'py-3')}>
      {numero !== undefined && <Numero n={numero} />}
      <div className="min-w-0 flex-[1_1_18rem]">
        <TareaMeta t={t} sinAmbito={sinAmbito} />
        <h3 className={cn('mt-1 font-semibold text-pretty [overflow-wrap:anywhere]', modo === 'fila' ? 'text-base' : 'text-sm')}>
          <Link href={href} className="hover:underline">{t.titulo}</Link>
        </h3>
        {modo === 'fila' && detalle && <p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">{detalle}</p>}
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-4">
        <TareaImpacto t={t} />
        {acciones ?? lado}
      </div>
    </article>
  );
}
