// Tareas · la ficha: a la izquierda el trabajo y a la derecha la conversación. Solo coloca; vale en servidor.
// Se reparte según su propio ancho (container queries): al lado de la lista, la actividad va debajo.
import type { ReactNode } from 'react';
import { Certeza } from './certeza';
import { Direccion } from './direccion';
import { Explicacion } from './explicacion';
import type { GuiaTarea, TipoTarea } from './tipos';

type Props = { titulo: string; propiedades: { etiqueta: string; valor: ReactNode }[]; guia: GuiaTarea; avisos?: ReactNode; tipo: TipoTarea; pruebas?: ReactNode; checklist?: ReactNode; preparado?: ReactNode; acciones: ReactNode; actividad: ReactNode };

const Bloque = ({ titulo, children }: { titulo: string; children: ReactNode }) => (
  <section className="space-y-1">
    <h3 className="text-base font-semibold">{titulo}</h3>
    {children}
  </section>
);

export function FichaTarea({ titulo, propiedades, guia, avisos, tipo, pruebas, checklist, preparado, acciones, actividad }: Props) {
  return (
    <div className="@container text-sm">
      <div className="grid @4xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="flex min-w-0 flex-col">
          <div className="space-y-6 px-4 py-5 @2xl:px-6">
            <header className="space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] text-balance">{titulo}</h2>
              <p className="max-w-prose">{guia.para}</p>
            </header>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 @2xl:grid-cols-4">
              {propiedades.map((p) => (
                <div key={p.etiqueta} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{p.etiqueta}</dt>
                  <dd className="mt-0.5 font-medium [overflow-wrap:anywhere]">{p.valor}</dd>
                </div>
              ))}
              <Certeza {...guia.certeza} />
            </dl>
            {avisos}
            <Explicacion tipo={tipo} guia={guia}>{pruebas}</Explicacion>
            {guia.destino && <Bloque titulo="Dirección de destino"><Direccion url={guia.destino} /></Bloque>}
            {checklist}
            {preparado}
            <Bloque titulo="Cómo sé que está bien"><p className="max-w-prose">{guia.bien}</p></Bloque>
            {guia.error && <Bloque titulo="Error típico"><p className="max-w-prose">{guia.error}</p></Bloque>}
          </div>
          <div className="sticky bottom-0 z-10 mt-auto max-h-[60dvh] overflow-y-auto border-t bg-card px-4 py-3 @2xl:px-6">{acciones}</div>
        </div>
        <div className="min-w-0 border-t bg-background px-4 py-5 @4xl:border-t-0 @4xl:border-l">{actividad}</div>
      </div>
    </div>
  );
}
