'use client';

// Reseñas → responder una: se pega, Brain escribe dos respuestas y una persona copia la que le guste. No publica nada.
import { useState, type FormEvent } from 'react';
import { Caja, TituloSeccion, boton } from '@/components/ui/piezas';
import { prepararRespuestaAction } from '@/lib/seo/prepara/actions';
import { MAX_RESENA, type Estado } from '@/lib/seo/prepara/rules';
import { Copiar, Fecha, Marcha, usePreparar } from '../../_ui/preparar';
import { CAMPO } from '../vista';

export function ResponderResena({ projectId, inicial }: { projectId: string; inicial: Estado | null }) {
  const [v, setV] = useState({ texto: '', nota: '', autor: '' });
  const { pedir, ocupado, previo, resultado, error } = usePreparar(projectId, inicial);
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    pedir(() => prepararRespuestaAction(projectId, { texto: v.texto, nota: Number(v.nota), autor: v.autor }));
  };
  const r = resultado?.tipo === 'resena' ? resultado : null;
  return (
    <Caja aria-label="Responder una reseña" className="space-y-4">
      <TituloSeccion nota="Brain escribe dos respuestas. Tú eliges y la publicas en Google.">Responder una reseña</TituloSeccion>
      <form onSubmit={enviar} className="space-y-3">
        <label className="block space-y-1 text-sm font-medium"><span>Texto de la reseña</span><textarea required minLength={3} maxLength={MAX_RESENA} rows={4} value={v.texto} onChange={(e) => setV({ ...v, texto: e.target.value })} className={CAMPO} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-sm font-medium">
            <span>Estrellas</span>
            <select required value={v.nota} onChange={(e) => setV({ ...v, nota: e.target.value })} className={CAMPO}>
              <option value="">Elige</option>
              {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label className="block space-y-1 text-sm font-medium"><span>Quién la firma <span className="font-normal text-muted-foreground">(opcional: Brain borra su nombre del texto antes de leerlo)</span></span><input value={v.autor} maxLength={200} autoComplete="off" onChange={(e) => setV({ ...v, autor: e.target.value })} className={CAMPO} /></label>
        </div>
        <button type="submit" disabled={ocupado} className={boton('principal')}>{ocupado ? 'Escribiendo…' : 'Preparar respuestas'}</button>
      </form>
      <Marcha ocupado={ocupado} error={error} />
      {r && !ocupado && (
        <div className="space-y-4 border-t pt-4">
          <Fecha el={previo} />
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">Para: «{r.para}{r.para.length >= 160 ? '…' : ''}»</p>
          {r.delicada && <p role="status" className="rounded-xl border border-warning-strong/70 bg-warning-soft px-4 py-3 text-sm"><strong className="text-warning-strong">Tema delicado.</strong> Que la vea dirección antes de publicarla.</p>}
          <ul className="grid gap-4 md:grid-cols-2">
            {r.respuestas.map((t, i) => (
              <li key={t} className="space-y-3 rounded-lg bg-muted/40 p-4">
                <p className="text-sm whitespace-pre-line [overflow-wrap:anywhere]">{t}</p>
                <Copiar texto={t}>{r.respuestas.length > 1 ? `Copiar la ${i ? 'segunda' : 'primera'}` : 'Copiar'}</Copiar>
              </li>
            ))}
          </ul>
          {r.respuestas.length === 1 && <p className="text-sm text-muted-foreground">Brain descartó la otra.</p>}
        </div>
      )}
    </Caja>
  );
}
