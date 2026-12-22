'use client';

// Google Ads v2 · un enlace antiguo con ancla (`#hallazgos`, `#cambios`…) sigue llegando a su sitio: lo que era del guion de
// revisión, a la Revisión quincenal; lo demás, al Resumen de antes. Sin pintar nada.
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LEGACY_ANCHORS } from '@/lib/ads/vistas';

export function AnclasAnteriores({ base }: { base: string }) {
  const router = useRouter();
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    const vista = LEGACY_ANCHORS[id];
    if (vista && !document.getElementById(id)) router.replace(vista === 'revision' ? `${base}/revision#${id}` : `${base}?vista=estado#${id}`);
  }, [base, router]);
  return null;
}
