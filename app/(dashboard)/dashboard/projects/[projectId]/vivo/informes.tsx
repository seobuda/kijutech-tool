'use client';

// Leads y visitas → informes para el cliente: el del mes, que puede prepararse solo, y la revisión de tres meses para copiar.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Caja, Chip, TituloSeccion, boton } from '@/components/ui/piezas';
import { informeSoloAction, prepararTrimestreAction } from '@/lib/seo/prepara/actions';
import type { Estado } from '@/lib/seo/prepara/rules';
import { Copiar, Marcha, usePreparar } from '../_ui/preparar';
import { CAMPO } from '../estrategia/vista';

export function Informes({ projectId, solo, inicial, isAdmin }: { projectId: string; solo: boolean; inicial: Estado | null; isAdmin: boolean }) {
  const router = useRouter();
  const [guardando, start] = useTransition();
  const [fallo, setFallo] = useState<string | null>(null);
  const { pedir, ocupado, resultado, error } = usePreparar(projectId, inicial);
  const r = resultado?.tipo === 'trimestre' ? resultado : null;
  const cambiar = () =>
    start(async () => {
      const x = await informeSoloAction(projectId, !solo).catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
      setFallo(x.ok ? null : x.error);
      if (x.ok) router.refresh();
    });
  return (
    <Caja aria-label="Informes para el cliente" className="space-y-4">
      <TituloSeccion nota="Brain los prepara. Nada sale sin que alguien lo apruebe.">Informes para el cliente</TituloSeccion>
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 basis-64 text-sm"><strong>Informe del mes</strong> <Chip tono={solo ? 'bien' : 'neutro'}>{solo ? 'Se prepara solo' : 'A mano'}</Chip><span className="mt-1 block text-muted-foreground">{solo ? 'El borrador llega a Para ti desde el día 5.' : 'Con el botón de arriba.'}</span></p>
        {isAdmin && <button type="button" disabled={guardando} onClick={cambiar} className={boton('borde')}>{guardando ? 'Guardando…' : solo ? 'Dejar de prepararlo solo' : 'Preparar solo cada mes'}</button>}
      </div>
      {fallo && <p role="alert" className="text-sm text-destructive">{fallo}</p>}
      <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        <p className="min-w-0 flex-1 basis-64 text-sm"><strong>Revisión de tres meses</strong><span className="mt-1 block text-muted-foreground">Qué se hizo, qué cambió y qué toca.</span></p>
        <button type="button" disabled={ocupado} onClick={() => pedir(() => prepararTrimestreAction(projectId))} className={boton('borde')}>{ocupado ? 'Escribiendo…' : r ? 'Preparar otra vez' : 'Preparar revisión'}</button>
      </div>
      <Marcha ocupado={ocupado} error={error} />
      {r && !ocupado && <Revision key={r.texto} texto={r.texto} redactado={r.redactado} />}
    </Caja>
  );
}

function Revision({ texto: inicial, redactado }: { texto: string; redactado: boolean }) {
  const [texto, setTexto] = useState(inicial);
  return (
    <div className="space-y-3">
      {!redactado && <p className="text-sm text-warning-strong">Falta parte de la redacción. Las cifras y las listas están completas.</p>}
      <label className="block space-y-1 text-sm font-medium"><span>Texto para el cliente</span><textarea rows={16} value={texto} onChange={(e) => setTexto(e.target.value)} className={CAMPO} /></label>
      <Copiar texto={texto}>Copiar texto</Copiar>
    </div>
  );
}
