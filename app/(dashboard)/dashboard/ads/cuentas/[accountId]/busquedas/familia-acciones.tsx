'use client';
// Google Ads v2 · decidir una familia de búsquedas. Solo anota la decisión en Brain (decideAdsTermsAction, permiso `edit` en
// el servidor); nada cambia en Google Ads hasta aplicarlo desde la cuenta. Excluir es del responsable y pide confirmación.
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { decideAdsTermsAction } from '@/lib/ads/actions';
import { boton } from '../../../_ui/v2';

export function FamiliaAcciones({ ids, nombre, propuestas, recomendado, canEdit, esAdmin, aplicarHref }: { ids: string[]; nombre: string; propuestas: number; recomendado: 'excluir' | 'dejar' | null; canEdit: boolean; esAdmin: boolean; aplicarHref: string }) {
  const router = useRouter();
  const [ocupado, start] = useTransition();
  const [pide, setPide] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string; deshacer?: boolean; aplicar?: boolean } | null>(null);
  if (!canEdit) return <p className="text-sm text-muted-foreground">Lo decide quien lleva la cuenta.</p>;
  const decidir = (decision: 'aprobada' | 'excluida' | 'pendiente') =>
    start(async () => {
      const r = await decideAdsTermsAction(ids, decision, decision === 'excluida' ? 'Familia revisada: se deja como está' : null);
      setPide(false);
      if (!r.ok) return setAviso({ ok: false, texto: r.error });
      setAviso(decision === 'pendiente' ? null : decision === 'aprobada' ? { ok: true, texto: 'Anotado. En Google Ads aún no ha cambiado nada.', deshacer: true, aplicar: true } : { ok: true, texto: 'Se queda como está.', deshacer: true });
      if (decision === 'pendiente') router.refresh();
    });
  if (aviso?.ok) {
    return (
      <p role="status" className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-success">✓ {aviso.texto}</span>
        {aviso.aplicar && <Link href={aplicarHref} className={boton('secundario')}>Ir a aplicarlo</Link>}
        <button type="button" disabled={ocupado} onClick={() => decidir('pendiente')} className={boton('borde')}>Deshacer</button>
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {pide ? (
        <div role="group" aria-label={`Confirmar la exclusión de ${nombre}`} className="flex flex-col gap-3 rounded-lg border border-input p-4 text-sm">
          <p><strong>¿Excluir {nombre}?</strong> Son {propuestas} {propuestas === 1 ? 'búsqueda' : 'búsquedas'}. Aquí solo se anota: después hay que aplicarlo en la cuenta.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={ocupado} onClick={() => decidir('aprobada')} className={boton('principal')}>Sí, anotar la exclusión</button>
            <button type="button" disabled={ocupado} onClick={() => setPide(false)} className={boton('borde')}>Cancelar</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {esAdmin && recomendado === 'excluir' && <button type="button" disabled={ocupado} onClick={() => setPide(true)} className={boton('principal')}>Excluir {nombre}</button>}
          <button type="button" disabled={ocupado} onClick={() => decidir('excluida')} className={boton(recomendado === 'dejar' ? 'principal' : 'secundario')}>{recomendado === 'excluir' ? 'No excluir' : 'Dejar como está'}</button>
          {esAdmin && recomendado !== 'excluir' && <button type="button" disabled={ocupado} onClick={() => setPide(true)} className={boton('borde')}>Excluir de todas formas</button>}
        </div>
      )}
      {aviso && !aviso.ok && <p role="alert" className="text-sm text-destructive">{aviso.texto}</p>}
    </div>
  );
}
