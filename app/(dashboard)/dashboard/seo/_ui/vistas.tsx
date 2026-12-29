import { Vistas } from '@/components/ui/piezas';

/** Las tres vistas de las tareas del departamento. Quien no está en el equipo no tiene día propio. */
export const VistasSeo = ({ activa, sinDia }: { activa: string; sinDia?: boolean }) => (
  <Vistas
    etiqueta="Vistas de las tareas"
    activa={activa}
    items={[
      ...(sinDia ? [] : [{ key: 'dia', label: 'Mi día', href: '/dashboard/seo' }]),
      { key: 'departamento', label: 'Departamento', href: '/dashboard/seo?vista=departamento' },
      { key: 'historial', label: 'Historial', href: '/dashboard/seo/historial' }
    ]}
  />
);
