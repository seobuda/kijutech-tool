'use client';

import { useState } from 'react';
import { Clock3, Eye, FileChartColumn, Search } from 'lucide-react';

const samples = [
  { title: 'Horarios', icon: Clock3, heading: '¿Compensa anunciarse de madrugada?',
    labels: ['00–06', '06–12', '12–18', '18–24'], values: [0, 9, 14, 6], metric: 'Conversiones por franja horaria',
    finding: 'Entre las 00 y las 06 h se han gastado 86 € sin registrar conversiones.',
    next: 'Comprueba que se miden los formularios nocturnos antes de excluir esa franja.' },
  { title: 'Búsquedas', icon: Search, heading: '¿Qué búsquedas atraen clientes?',
    labels: ['Cursos', 'Precios', 'Matrícula', 'Empleo'], values: [13, 6, 10, 0], metric: 'Conversiones por intención de búsqueda',
    finding: 'Las búsquedas de empleo han generado 32 clics y ninguna matrícula.',
    next: 'Revisa los términos de empleo y añade como negativas las búsquedas que no encajan con el curso.' },
  { title: 'Informe', icon: FileChartColumn, heading: '¿Qué ha cambiado este mes?',
    labels: ['Semana 1', 'Semana 2', 'Semana 3', 'Semana 4'], values: [5, 6, 8, 10], metric: 'Conversiones por semana',
    finding: 'La campaña ha conseguido 29 matrículas, cinco más que en los 28 días anteriores.',
    next: 'Compara el coste por matrícula de ambos periodos y explica al cliente qué cambió en la campaña.' },
];

export function BrainDemo() {
  const [index, select] = useState(0);
  const sample = samples[index];
  return <section aria-label="Ejemplo interactivo de Google Ads" className="min-w-0 overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-xl shadow-foreground/5">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/50 px-5 py-4 text-xs">
      <span className="font-medium">Google Ads &nbsp; / &nbsp; Academia Norte</span>
      <span className="flex items-center gap-1 text-muted-foreground"><Eye size={14} aria-hidden /> Datos ficticios</span>
    </div>
    <div className="p-4 sm:p-6">
      <div role="group" aria-label="Elige un análisis" className="flex flex-wrap gap-1">
        {samples.map(({title, icon: Icon}, i) => <button key={title} type="button" aria-pressed={i===index} onClick={()=>select(i)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-2.5 text-xs font-medium hover:bg-muted aria-pressed:bg-brand-soft aria-pressed:text-brand sm:px-3 sm:text-sm">
          <Icon className="hidden size-4 sm:block" aria-hidden />{title}
        </button>)}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h2 className="mt-6 text-xl font-semibold tracking-tight">{sample.heading}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{sample.metric} · 28 días</p>
        <ul className="mt-6 grid grid-cols-4 gap-2 text-center text-xs tabular-nums">
          {sample.values.map((n,i)=><li key={sample.labels[i]}>
            <div className="flex h-28 flex-col items-center justify-end gap-1 border-b">
              <strong className="text-sm font-medium">{n}</strong>
              <svg width="100%" height={Math.max(2, n*6)} aria-hidden><rect x="20%" width="60%" height="100%" rx="3" className={n?'fill-brand':'fill-muted-foreground'}/></svg>
            </div>
            <span className="mt-2 block text-muted-foreground">{sample.labels[i]}</span>
          </li>)}
        </ul>
        <p className="mt-6 text-sm font-medium">{sample.finding}</p>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{sample.next}</p>
      </div>
    </div>
  </section>;
}
