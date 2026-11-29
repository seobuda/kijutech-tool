import Link from 'next/link';
import { ArrowLeft, BellRing, Medal, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, PageContainer, PageHeader, Section } from '@/components/ui/page';
import { requirePagePermission } from '@/lib/auth/permissions';
import { settingsView } from '@/lib/ads/access';
import { AjustesView } from './ajustes-view';
import { AlertasView } from './alertas-view';
import { GoldenCasesList, GoldenManualForm } from '../golden-cases';
import { goldenSummary, listGoldenCases } from '@/lib/ads/signals';
import { KIND_INFO } from '@/lib/ads/finding-rules';
import { zonedParts } from '@/lib/ads/rules';
import { EscriturasView } from './escrituras-view';
import { writesAdminView } from '@/lib/ads/writes';
import { compatView } from '@/lib/ads/compat';
import { CompatView } from './compat-view';
import { quotaView } from '@/lib/ads/quota-view';
// Tanda 3 · 3C: calibración (repetición de 90 días).
import { calibrationView } from '@/lib/ads/replay';
import { CalibracionView } from './calibracion-view';

export const dynamic = 'force-dynamic';

// Google Ads · Ajustes (solo admin): conexión (clave de la cuenta de servicio o «SIM», MCC, token de desarrollador
// opcional, versión de la API), «Probar conexión», descarga y la lista de cuentas con su cliente y su nivel. Las
// credenciales nunca llegan al navegador: solo si están guardadas y una pista enmascarada.
export default async function AdsAjustesPage() {
  const user = await requirePagePermission('admin');
  const [view, golden, summary, writes, compat, quota] = await Promise.all([settingsView(user.tenantId), listGoldenCases(user.tenantId, { limit: 50 }), goldenSummary(user.tenantId), writesAdminView(user.tenantId), compatView(user.tenantId), quotaView(user.tenantId)]);
  const calibration = await calibrationView(user.tenantId);
  const kinds = Object.entries(KIND_INFO)
    .sort((a, b) => a[1].n - b[1].n)
    .map(([key, v]) => ({ key, label: `${v.n}. ${v.label}` }));
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Settings}
        title="Ajustes de Google Ads"
        description="Conexión con la MCC de la agencia (solo lectura), descarga de los datos, cuentas que se siguen, avisos y umbrales de las reglas, y las pocas escrituras permitidas en Google Ads (apagadas por defecto)."
        actions={
          <div className="flex flex-wrap gap-2">
            {/* Avisos y tareas (29 nov 2026): quién recibe cada aviso, por dónde, y las tareas con aprobación. */}
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads/ajustes/avisos">
                <BellRing aria-hidden /> Avisos y tareas
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads">
                <ArrowLeft aria-hidden /> Volver a Google Ads
              </Link>
            </Button>
          </div>
        }
      />
      <AjustesView settings={view.settings} accounts={view.accounts} clients={view.clients} quota={quota} />
      <CompatView
        compat={compat}
        simulated={view.settings.authMode === 'sim'}
        accounts={[...view.accounts].sort((a, b) => Number(b.tracked) - Number(a.tracked)).map((a) => ({ id: a.id, label: `${a.name ?? a.customerIdLabel} (${a.customerIdLabel})` }))}
      />
      <AlertasView settings={view.settings} />
      <div id="calibracion">
        <CalibracionView view={calibration} />
      </div>
      <div id="casos-de-oro">
      <Section
        title={`Casos de oro (${summary.total})`}
        description={`Incidentes con desenlace conocido para examinar al motor antes de enviar avisos (APR-06): ${summary.byType.acierto} aciertos, ${summary.byType.falsa_alarma} falsas alarmas y ${summary.byType.se_escapo} que se escaparon; ${summary.catalogCovered} de los ${summary.catalogTotal} casos del examen tienen al menos uno. Desde un hallazgo se guardan con «Guardar como caso de oro»; aquí, lo que el motor no vio.`}
      >
        <div className="space-y-4">
          <GoldenManualForm accounts={view.accounts.map((a) => ({ id: a.id, name: a.name ?? a.customerIdLabel }))} kinds={kinds} today={zonedParts(new Date(), 'Europe/Madrid').date} />
          {golden.length ? <GoldenCasesList cases={golden} /> : <EmptyState icon={Medal} title="Aún no hay casos de oro" description="Guarda los hallazgos cuyo desenlace ya se conoce (acierto o falsa alarma) y lo que se escapó: con 27 casos cubiertos, el motor se puede examinar antes de avisar." className="py-6" />}
        </div>
      </Section>
      </div>
      <EscriturasView view={writes} simulated={view.settings.authMode === 'sim'} />
    </PageContainer>
  );
}
