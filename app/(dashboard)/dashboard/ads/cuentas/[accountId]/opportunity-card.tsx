'use client';

import { useEffect, useRef, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

export type CardRow = {
  id: string;
  state: 'ready' | 'review' | 'manual';
  title: string;
  source: string;
  period?: string;
  details: ReactNode;
  action: ReactNode;
};

type State = CardRow['state'];

const PAGE_SIZE = 3;
const STATES: readonly State[] = ['ready', 'review', 'manual'];

const STATE_LABEL: Record<State, string> = {
  ready: 'Para preparar',
  review: 'Por revisar',
  manual: 'Manual',
};

const STATE_TONE: Record<State, string> = {
  ready: 'text-brand',
  review: 'text-warning-strong',
  manual: 'text-muted-foreground',
};

const ALL = 'all';

function matches(row: CardRow, filter: string): boolean {
  if (filter === ALL) return true;
  if (filter.startsWith('state:')) return row.state === filter.slice(6);
  if (filter.startsWith('source:')) return row.source === filter.slice(7);
  return true;
}

export function OpportunityCard({
  rows,
  notice,
  coverage,
  compact,
  pageSize=PAGE_SIZE,
}: {
  rows: CardRow[];
  notice: string;
  coverage: ReactNode;
  compact?:ReactNode;
  pageSize?:number;
}) {
  const isCompact=!!compact;
  const card = useRef<HTMLElement>(null);
  const [warning,setWarning]=useState('');
  const titleId = useId();
  const selectId = useId();
  const [filter, setFilter] = useState<string>(ALL);
  const [page, setPage] = useState(0);

  const counts = useMemo(() => {
    const c: Record<State, number> = { ready: 0, review: 0, manual: 0 };
    for (const r of rows) c[r.state] += 1;
    return c;
  }, [rows]);

  const sources = useMemo(
    () => Array.from(new Set(rows.map((r) => r.source))),
    [rows],
  );

  // Si el filtro elegido deja de existir en los datos, se vuelve a "Todas".
  const filterExists =
    filter === ALL ||
    (filter.startsWith('state:') && STATES.includes(filter.slice(6) as State)) ||
    (filter.startsWith('source:') && sources.includes(filter.slice(7)));
  const activeFilter = filterExists ? filter : ALL;

  const filtered = useMemo(
    () => rows.filter((r) => matches(r, activeFilter)),
    [rows, activeFilter],
  );


  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  // Evita páginas vacías si los datos se reducen.
  const current = Math.min(page, pageCount - 1);
  const visible = filtered.slice(current * pageSize, current * pageSize + pageSize);

  useEffect(()=>{
    if(isCompact)return;
    const params=new URLSearchParams(location.search);
    const saved=params.get('oportunidades');
    if(saved) setFilter(saved);
    const n=Number(params.get('paginaMejoras'));
    if(Number.isSafeInteger(n)&&n>=1)setPage(n-1);
    const clear=()=>setWarning('');
    document.addEventListener('ads:open-change',clear);
    return ()=>document.removeEventListener('ads:open-change',clear);
  },[isCompact]);
  const navigate=(value:string,index:number)=>{
    // El panel se desmontaría al cambiar la lista. Requiere cierre explícito incluso tras la respuesta.
    const editor=card.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]');
    if(!document.dispatchEvent(new Event('ads:before-change',{cancelable:true}))){
      setWarning('Consulta el resultado en la revisión antes de cambiar la lista.');
      return;
    }
    if(editor){
      setWarning('Cierra la revisión abierta antes de cambiar la lista.');
      editor.focus();
      return;
    }
    setWarning('');
    const url=new URL(location.href);
    if(value===ALL)url.searchParams.delete('oportunidades');
    else url.searchParams.set('oportunidades',value);
    if(index===0)url.searchParams.delete('paginaMejoras');
    else url.searchParams.set('paginaMejoras',String(index+1));
    window.history.replaceState(null,'',url);
    setFilter(value);
    setPage(index);
  };
  const changeFilter = (value: string) => {
    navigate(value,0);
  };

  return (
    <section
      ref={card}
      aria-labelledby={titleId}
      className="w-full min-w-0 rounded-lg border bg-card p-4"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="text-sm font-semibold [overflow-wrap:anywhere]">
            Oportunidades de mejora · Brain
          </h2>
          {(rows.length > 0 || !notice) && <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Recuento por estado">
            {STATES.map((s) => (
              <li key={s} className={STATE_TONE[s]}>
                <span className="font-semibold tabular-nums">{counts[s]}</span> {s==='manual'&&counts[s]!==1?'Manuales':STATE_LABEL[s]}
              </li>
            ))}
          </ul>}
        </div>

        {compact || rows.length > 0 && (
          <div className="flex min-w-0 max-w-full flex-col gap-1">
            <label htmlFor={selectId} className="sr-only">
              Filtrar
            </label>
            <select
              id={selectId}
              value={activeFilter}
              onChange={(e) => changeFilter(e.target.value)}
              className="max-w-full rounded-md border bg-card px-2 py-1 min-h-9 text-sm"
            >
              <option value={ALL}>Todas ({rows.length})</option>
              <optgroup label="Estado">
                {STATES.map((s) => (
                  <option key={s} value={`state:${s}`}>
                    {STATE_LABEL[s]} ({counts[s]})
                  </option>
                ))}
              </optgroup>
              {sources.length > 0 && (
                <optgroup label="Origen">
                  {sources.map((src) => (
                    <option key={src} value={`source:${src}`}>
                      {src}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        )}
      </header>

      {warning && <p role="alert" className="mt-2 text-sm text-warning-strong">{warning}</p>}
      {notice.trim() !== '' && (
        <p role="note" className="mt-3 text-sm text-warning-strong [overflow-wrap:anywhere]">
          {notice}
        </p>
      )}

      {rows.length === 0 ? notice ? null : (
        <p className="mt-4 text-sm text-muted-foreground">
          Sin oportunidades pendientes en las fuentes revisadas.
        </p>
      ) : filtered.length === 0 ? (
        <div className="mt-4 text-sm text-muted-foreground">
          <p>Ninguna oportunidad coincide con este filtro.</p>
          <button
            type="button"
            onClick={() => changeFilter(ALL)}
            className="mt-2 text-brand underline underline-offset-2"
          >
            Ver todas
          </button>
        </div>
      ) : (
        <>
          <ul className="mt-2 divide-y" aria-live="polite">
            {visible.map((row) => (
              <li key={row.id} className="flex flex-wrap items-start gap-2 py-1.5">
                <div className="min-w-0 flex-1 basis-60">
                  <details className="group">
                    <summary className="cursor-pointer list-none text-sm font-medium [overflow-wrap:anywhere] [&::-webkit-details-marker]:hidden">
                      <span aria-hidden="true" className="mr-1 inline-block text-muted-foreground transition-transform group-open:rotate-90">
                        ›
                      </span>
                      {row.title}
                    </summary>
                    <div className="mt-2 min-w-0 text-sm [overflow-wrap:anywhere]">{row.details}</div>
                  </details>
                  <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                    <span className={STATE_TONE[row.state]}>{STATE_LABEL[row.state]}</span>
                    <span aria-hidden="true">·</span>
                    <span className="break-words">{row.source}</span>
                    {row.period && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{row.period}</span>
                      </>
                    )}
                  </p>
                </div>
                {/* Sin overflow-hidden: el formulario de preparación puede crecer a ancho completo. */}
                <div className="min-w-0 max-w-full has-[[aria-expanded=true]]:basis-full">{row.action}</div>
              </li>
            ))}
          </ul>

          {!compact && pageCount > 1 && (
            <nav
              aria-label="Paginación de oportunidades"
              className="mt-1 flex flex-wrap items-center justify-between gap-2 text-sm"
            >
              <button
                type="button"
                onClick={() => navigate(activeFilter,current - 1)}
                disabled={current === 0}
                className="rounded-md border px-3 min-h-9 py-1 disabled:opacity-50"
              >
                Anterior
              </button>
              <span aria-live="polite" className="text-muted-foreground">
                Página {current + 1} de {pageCount}
              </span>
              <button
                type="button"
                onClick={() => navigate(activeFilter,current + 1)}
                disabled={current >= pageCount - 1}
                className="rounded-md border px-3 min-h-9 py-1 disabled:opacity-50"
              >
                Siguiente
              </button>
            </nav>
          )}
        </>
      )}

      {coverage && <details className="mt-2 border-t pt-2 text-sm">
        <summary className="cursor-pointer text-muted-foreground">Cobertura del análisis</summary>
        <div className="mt-2 min-w-0 [overflow-wrap:anywhere]">{coverage}</div>
      </details>}
    </section>
  );
}
