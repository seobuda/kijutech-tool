// Google Ads · bloque de primer nivel de una vista (piloto PA-PRES-01). Sustituye a `Band` (Hoy) y `Anchor` (ficha):
// ancla con sitio para la cabecera fija y `data-bloque`, que las pruebas cuentan (presupuesto de 5 por vista) y con el
// que comprueban que ningún bloque va dentro de otro. Sin estado: sirve en servidor y en cliente.
import type { ReactNode } from 'react';

export function Block({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div id={id} data-bloque={id} className="scroll-mt-20">
      {children}
    </div>
  );
}
