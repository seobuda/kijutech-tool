import { AdsAccountTabs } from '../../ads-tabs';

// Google Ads · sub-pestañas de una cuenta (U16): Resumen · Datos · Términos · Planificación · Mes e informe · Acuerdo. Sin consultas:
// cada página comprueba el permiso y que la cuenta exista (si no, «no encontrada» debajo de las pestañas).
export default async function AdsAccountLayout({ children, params }: { children: React.ReactNode; params: Promise<{ accountId: string }> }) {
  const { accountId } = await params;
  const id = /^[0-9a-f-]{36}$/i.test(accountId) ? accountId : null;
  return (
    <>
      {id && (
        <div className="mx-auto w-full max-w-[1400px] px-4 pt-3 lg:px-8">
          <AdsAccountTabs accountId={id} />
        </div>
      )}
      {children}
    </>
  );
}
