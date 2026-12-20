'use client';

import { MeasurementHelp } from '../measurement-help';
import Link from 'next/link';
import { useId, useMemo, useState } from 'react';

import type { TechniqueRow,TechniqueStatus } from '@/lib/ads/technique-types';

const STATUSES: TechniqueStatus[] = ['Revisar', 'Preparar', 'Faltan datos', 'Datos parciales', 'Bloqueada', 'Sin comprobar', 'No aplica'];
const SIGNAL = new Set<TechniqueStatus>(['Revisar', 'Preparar']);

const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
type Stats = { total: number; signals: number; applicable: number; covered: number };

export function TechniqueExplorer({ rows,measurementNote,initial='' }: { rows: TechniqueRow[];measurementNote?:string|null;initial?:string }) {
  const saved=new URLSearchParams(initial);
  const [query, setQuery] = useState(saved.get('buscar')??'');
  const [status, setStatus] = useState<TechniqueStatus | ''>(STATUSES.find(s=>s===saved.get('estado'))??'');
  const [limit,setLimit]=useState(Math.min(100,Math.max(10,Number(saved.get('limite'))||10)));
  const [family, setFamily] = useState<string | null>(rows.find(r=>r.family===saved.get('grupo'))?.family??null);
  const route=(href:string)=>{
    if(!href.includes('?tecnica='))return href;
    const params=new URLSearchParams();
    if(query.trim())params.set('buscar',query.trim().slice(0,100));
    if(status)params.set('estado',status);
    if(family)params.set('grupo',family);
    if(limit>10)params.set('limite',String(limit));
    return href+(params.size?'&'+params.toString():'');
  };
  const searchId = useId();
  const statusId = useId();

  const families = useMemo(() => {
    const map = new Map<string, Stats>();
    for (const r of rows) {
      const f = map.get(r.family) ?? { total: 0, signals: 0, applicable: 0, covered: 0 };
      f.total++;
      if (SIGNAL.has(r.status)) f.signals++;
      if (r.status !== 'No aplica') { f.applicable++; if (r.covered) f.covered++; }
      map.set(r.family, f);
    }
    return [...map].sort(([a], [b]) => a.localeCompare(b, 'es'));
  }, [rows]);

  const visible = useMemo(() => {
    const q = norm(query.trim());
    return rows.filter((r) => (!family || r.family === family) && (!status || r.status === status)
      && (!q || norm(`${r.id} ${r.title} ${r.family} ${r.reason}`).includes(q)));
  }, [rows, query, status, family]);

  const filtered = query !== '' || status !== '' || family !== null;

  return (
    <section aria-labelledby="techniques-heading" className="space-y-4">
      <header className="space-y-1">
        <h2 id="techniques-heading" className="text-base font-semibold">Técnicas</h2>
        <p className="text-sm text-muted-foreground">
          Abre una técnica para ver los requisitos. «Datos parciales» indica que falta confirmar el diagnóstico.
        </p>
      </header>

      <form role="search" onSubmit={(e) => e.preventDefault()} className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <label htmlFor={searchId} className="text-sm text-muted-foreground">Buscar técnica</label>
          <input id={searchId} maxLength={100} type="search" value={query} onChange={(e) => {setLimit(10);setQuery(e.target.value)}}
            placeholder="Nombre, número o motivo" className="rounded-md border bg-card min-h-10 px-2 py-1 text-sm" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={statusId} className="text-sm text-muted-foreground">Estado</label>
          <select id={statusId} value={status} onChange={(e) => {setLimit(10);setStatus(e.target.value as TechniqueStatus | '')}}
            className="rounded-md border bg-card min-h-10 px-2 py-1 text-sm">
            <option value="">Todos</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        {filtered && (
          <button type="button" onClick={() => { setLimit(10); setQuery(''); setStatus(''); setFamily(null); }}
            className="rounded-md border px-2 py-1 text-sm hover:bg-muted">Limpiar filtros</button>
        )}
      </form>

      <ul aria-label="Familias de técnicas" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-3">
        {families.map(([name, f]) => {

          const active = family === name;
          return (
            <li key={name}>
              <button type="button" aria-pressed={active} onClick={() => {setLimit(10);setFamily(active ? null : name)}}
                className={`w-full rounded-lg border p-2 text-left text-sm ${active ? 'border-current text-brand bg-muted' : 'bg-card hover:bg-muted'}`}>
                <span className="block font-medium">{name}</span>
                <span className="block text-sm text-muted-foreground">
                  {f.signals} {f.signals === 1 ? 'señal' : 'señales'} · {f.covered}/{f.total} con datos
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <p aria-live="polite" className="text-sm text-muted-foreground">
        {visible.length} de {rows.length} técnicas{family ? ` · familia ${family}` : ''}
      </p>

      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Técnicas filtradas; despliega cada una para ver criterios y límites</caption>
          <thead className="bg-muted text-sm text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2">#</th>
              <th scope="col" className="px-3 py-2">Técnica</th>
              <th scope="col" className="px-3 py-2">Estado</th>
              <th scope="col" className="hidden px-3 py-2 sm:table-cell">Periodo</th>
              <th scope="col" className="hidden px-3 py-2 md:table-cell">Qué se revisa</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr><td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">Ninguna técnica coincide con los filtros.</td></tr>
            )}
            {visible.slice(0,limit).map((r) => (
              <tr key={r.id} className="border-t align-top">
                <td className="px-3 py-2 tabular-nums text-muted-foreground">{r.id}</td>
                <td className="px-3 py-2">
                  <details>
                    <summary className="cursor-pointer font-medium">{r.title}</summary>
                    <dl className="mt-2 space-y-1 text-sm">
                      <div className="md:hidden"><dt className="block font-semibold">Motivo </dt><dd className="inline">{r.reason}</dd></div>
                      <div className="sm:hidden"><dt className="block font-semibold">Periodo </dt><dd className="inline">{r.period}</dd></div>
                      <div><dt className="block font-semibold">Qué comprobar </dt><dd className="inline">{r.detail}</dd></div>
                      <div><dt className="block font-semibold">Antes de actuar </dt><dd className="inline">{r.guard}</dd></div>
                    </dl>

                    <Link prefetch={false} href={r.practice} className="inline-flex min-h-9 items-center text-sm text-brand underline">Practicar con un ejemplo ficticio</Link>
                  </details>
                    {r.href.endsWith('#medicion') ? <MeasurementHelp note={measurementNote} /> : <Link prefetch={false} href={route(r.href)} className="inline-flex min-h-9 items-center text-sm font-medium text-brand underline">{r.action}</Link>}
                </td>
                <td className="px-3 py-2">
                  <span className={`whitespace-nowrap rounded border px-2 py-0.5 text-sm ${SIGNAL.has(r.status) ? 'text-brand border-current' : 'text-muted-foreground'}`}>{r.status}</span>
                </td>
                <td className="hidden px-3 py-2 text-muted-foreground sm:table-cell">{r.period}</td>
                <td className="hidden px-3 py-2 md:table-cell">{r.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {visible.length>limit&&<button type="button" className="min-h-10 rounded-md border px-4 text-sm" onClick={()=>setLimit(n=>n+10)}>Ver más técnicas ({visible.length-limit} restantes)</button>}
    </section>
  );
}
