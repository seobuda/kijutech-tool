'use client';

// Google Ads · Resumen de la cuenta · campañas (3 dic 2026, pedido de Enric): por defecto solo las ACTIVAS; las que están
// en pausa no ensucian la tabla y se enseñan con un clic. Las dos tablas llegan ya pintadas desde el servidor.
import { useState } from 'react';

export function CampaignsToggle({ active, all, nActive, nOther, otherSpent }: { active: React.ReactNode; all: React.ReactNode; nActive: number; nOther: number; /** Campañas no activas con gasto en 30 días (para avisar de que hay gasto escondido). */ otherSpent: number }) {
  // Sin ninguna activa se enseñan todas (una tabla vacía no ayuda).
  const [showAll, setShowAll] = useState(nActive === 0);
  return (
    <div className="space-y-2">
      {nOther > 0 && nActive > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {showAll ? `Todas: ${nActive} activa${nActive === 1 ? '' : 's'} y ${nOther} en pausa.` : `Solo las activas. Hay ${nOther} en pausa${otherSpent > 0 ? ` (${otherSpent} con gasto en los últimos 30 días)` : ''}.`}
          </span>
          <button type="button" aria-pressed={showAll} onClick={() => setShowAll((v) => !v)} className="rounded-md border px-2.5 py-1 font-medium text-foreground hover:bg-muted">
            {showAll ? 'Ocultar las que están en pausa' : `Ver también las ${nOther} en pausa`}
          </button>
        </div>
      )}
      {showAll ? all : active}
    </div>
  );
}
