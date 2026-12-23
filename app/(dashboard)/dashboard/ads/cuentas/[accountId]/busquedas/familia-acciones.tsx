'use client';
// Google Ads v2 · decidir una familia de búsquedas. Solo anota la decisión en Brain (lib/ads/familia-actions.ts: dejarla pide
// `edit` y excluirla `admin`, en el servidor); nada cambia en Google Ads hasta aplicarlo desde la cuenta. Una familia que da
// resultados no se puede excluir desde aquí. El aviso con «Deshacer» vive en la página, no en la tarjeta: al decidir, la
// tarjeta desaparece.
import { createContext, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { decidirFamiliaAction, deshacerFamiliaAction } from '@/lib/ads/familia-actions';
import { boton, Caja } from '../../../_ui/v2';

type Hecho = { clave: string; ids: string[]; nombre: string; excluida: boolean; aplicarHref: string };
const Avisar = createContext<(h: Hecho) => void>(() => {});

export function AvisosFamilias({ children }: { children: ReactNode }) {
  const [hechos, setHechos] = useState<Hecho[]>([]);
  return (
    <Avisar.Provider value={(h) => setHechos((v) => [...v.filter((x) => x.clave !== h.clave), h].slice(-3))}>
      <div className="flex flex-col gap-3">
        {children}
        {hechos.length > 0 && (
          <div className="sticky bottom-4 z-10 flex flex-col gap-2">
            {hechos.map((h) => <AvisoHecho key={h.clave} h={h} quitar={() => setHechos((v) => v.filter((x) => x.clave !== h.clave))} />)}
          </div>
        )}
      </div>
    </Avisar.Provider>
  );
}

export function AvisoHecho({ h, quitar }: { h: Hecho; quitar: () => void }) {
  const router = useRouter();
  const [ocupado, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const caja = useRef<HTMLDivElement>(null);
  // El botón pulsado ya no existe: el foco pasa al aviso para no perderlo con teclado o lector de pantalla.
  useEffect(() => caja.current?.focus({ preventScroll: true }), []);
  const deshacer = () =>
    start(async () => {
      const r = await deshacerFamiliaAction(h.ids);
      if (!r.ok) return setError(r.error);
      quitar();
      router.refresh();
    });
  return (
    <div ref={caja} tabIndex={-1} role="status">
      <Caja className="flex flex-wrap items-center gap-3 py-3 text-sm shadow-lg">
        <span className="min-w-0 flex-1 basis-60"><strong className="text-success">✓ {h.nombre}:</strong> {h.excluida ? 'exclusión anotada. En Google Ads aún no ha cambiado nada.' : 'se queda como está.'}</span>
        {h.excluida && <Link href={h.aplicarHref} className={boton('secundario')}>Ir a aplicarlo</Link>}
        <button type="button" disabled={ocupado} onClick={deshacer} className={boton('borde')}>Deshacer</button>
        <button type="button" disabled={ocupado} onClick={quitar} className={boton('borde')}>Cerrar</button>
        {error && <p role="alert" className="w-full text-destructive">{error}</p>}
      </Caja>
    </div>
  );
}

export function FamiliaAcciones({ accountId, ids, nombre, propuestas, recomendado, da, canEdit, esAdmin, aplicarHref }: { accountId: string; ids: string[]; nombre: string; propuestas: number; recomendado: 'excluir' | 'dejar' | null; /** Da resultados: no se ofrece excluirla. */ da: boolean; canEdit: boolean; esAdmin: boolean; aplicarHref: string }) {
  const router = useRouter();
  const avisar = useContext(Avisar);
  const [ocupado, start] = useTransition();
  const [pide, setPide] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!canEdit) return <p className="text-sm text-muted-foreground">Lo decide quien lleva la cuenta.</p>;
  const puedeExcluir = esAdmin && !da;
  const decidir = (decision: 'excluir' | 'dejar') =>
    start(async () => {
      const r = await decidirFamiliaAction(accountId, ids, decision);
      setPide(false);
      if (!r.ok) return setError(r.error);
      setError(null);
      avisar({ clave: ids.join(), ids, nombre, excluida: decision === 'excluir', aplicarHref });
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-2">
      {pide && puedeExcluir ? (
        <div role="group" aria-label={`Confirmar la exclusión de ${nombre}`} className="flex flex-col gap-3 rounded-lg border border-input p-4 text-sm">
          <p><strong>¿Excluir {nombre}?</strong> Son {propuestas} {propuestas === 1 ? 'búsqueda' : 'búsquedas'}. Aquí solo se anota: después hay que aplicarlo en la cuenta.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={ocupado} onClick={() => decidir('excluir')} className={boton('principal')}>Sí, anotar la exclusión</button>
            <button type="button" disabled={ocupado} onClick={() => setPide(false)} className={boton('borde')}>Cancelar</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {puedeExcluir && recomendado === 'excluir' && <button type="button" disabled={ocupado} onClick={() => setPide(true)} className={boton('principal')}>Excluir {nombre}</button>}
          <button type="button" disabled={ocupado} onClick={() => decidir('dejar')} className={boton(recomendado === 'dejar' ? 'principal' : 'secundario')}>{recomendado === 'excluir' ? 'No excluir' : 'Dejar como está'}</button>
          {puedeExcluir && recomendado !== 'excluir' && <button type="button" disabled={ocupado} onClick={() => setPide(true)} className={boton('borde')}>Excluir de todas formas</button>}
        </div>
      )}
      {!esAdmin && recomendado === 'excluir' && <p className="text-sm text-muted-foreground">Si estás de acuerdo con excluirla, déjala aquí: tu responsable la ve en su lista y la confirma.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
