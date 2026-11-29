import { checkPermission } from '@/lib/auth/permissions';
import { AdsModuleTabs } from './ads-tabs';

// Google Ads · navegación propia del módulo (U16, 29 nov 2026). Antes solo había una entrada en la barra lateral y
// «Aprendizaje» solo se alcanzaba desde la Planificación de una cuenta. Pestañas fijas encima de cada pantalla; cada
// página sigue comprobando su permiso (este layout no lo sustituye), aquí solo se decide si se enseña «Ajustes».
export default async function AdsLayout({ children }: { children: React.ReactNode }) {
  const isAdmin = (await checkPermission('admin')).ok;
  return (
    <>
      <div className="mx-auto w-full max-w-[1400px] px-4 pt-4 lg:px-8 lg:pt-6">
        <AdsModuleTabs isAdmin={isAdmin} />
      </div>
      {children}
    </>
  );
}
