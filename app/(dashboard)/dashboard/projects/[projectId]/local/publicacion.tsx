'use client';

// Ficha local → publicación: Brain la escribe desde una página de servicio y una persona la publica en Google con una foto real.
import { useState } from 'react';
import Link from 'next/link';
import { Caja, TituloSeccion, boton } from '@/components/ui/piezas';
import { prepararPublicacionAction } from '@/lib/seo/prepara/actions';
import type { Estado } from '@/lib/seo/prepara/rules';
import { Copiar, Fecha, Marcha, usePreparar } from '../_ui/preparar';
import { CAMPO } from '../estrategia/vista';

export function Publicacion({ projectId, paginas, inicial }: { projectId: string; paginas: { url: string; titulo: string }[]; inicial: Estado | null }) {
  const { pedir, ocupado, previo, resultado, error } = usePreparar(projectId, inicial);
  const r = resultado?.tipo === 'publicacion' ? resultado : null;
  // La siguiente a la última que se preparó, para no repetir.
  const [url, setUrl] = useState(() => (paginas[(paginas.findIndex((p) => p.url === r?.enlace) + 1) % (paginas.length || 1)] ?? { url: '' }).url);
  return (
    <Caja aria-label="Publicación para la ficha" className="space-y-4">
      <TituloSeccion nota="Brain la escribe desde una página de su web. Tú la publicas en la ficha, con una foto real.">Publicación para la ficha</TituloSeccion>
      {!paginas.length ? (
        <p className="text-sm text-muted-foreground">Aún no hay páginas de servicio en su mapa de contenidos. Salen al auditarla en <Link href={`/dashboard/projects/${projectId}/salud`} className="text-foreground underline underline-offset-2">Salud web</Link>.</p>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 basis-64 space-y-1 text-sm font-medium"><span>Sobre qué página</span><select value={url} onChange={(e) => setUrl(e.target.value)} className={CAMPO}>{paginas.map((p) => <option key={p.url} value={p.url}>{p.titulo}</option>)}</select></label>
          <button type="button" disabled={ocupado} onClick={() => pedir(() => prepararPublicacionAction(projectId, url))} className={boton('principal')}>{ocupado ? 'Escribiendo…' : 'Preparar publicación'}</button>
        </div>
      )}
      <Marcha ocupado={ocupado} error={error} />
      {r && !ocupado && (
        <div className="space-y-4 border-t pt-4">
          <Fecha el={previo} />
          <p className="max-w-prose rounded-lg bg-muted/40 p-4 text-sm whitespace-pre-line [overflow-wrap:anywhere]">{r.texto}</p>
          <dl className="space-y-2 text-sm">
            <div><dt className="inline text-muted-foreground">Botón: </dt><dd className="inline">{r.llamada}</dd></div>
            <div><dt className="inline text-muted-foreground">Enlace: </dt><dd className="inline [overflow-wrap:anywhere]">{r.enlace}</dd></div>
            <div><dt className="inline text-muted-foreground">Foto que hace falta: </dt><dd className="inline">{r.foto}</dd></div>
          </dl>
          <div className="flex flex-wrap gap-2"><Copiar texto={r.texto}>Copiar texto</Copiar><Copiar texto={r.enlace}>Copiar enlace</Copiar></div>
        </div>
      )}
    </Caja>
  );
}
