import Link from 'next/link';
import { ArrowLeft, BellRing, Eye, ListChecks, Medal, Plug, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, PageContainer, PageHeader, Section } from '@/components/ui/page';
import { getTenantRoleNames, requirePagePermission, roleAllows } from '@/lib/auth/permissions';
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

// Google Ads · Ajustes (solo admin): conexión (resumen y enlace a «Conexión con Google y cuentas»; la clave JSON, la MCC,
// el token de desarrollador y la versión de la API en «Avanzado»), «Probar conexión», descarga y la lista de cuentas con
// su cliente y su nivel. Las credenciales nunca llegan al navegador: solo si están guardadas y una pista enmascarada.
export default async function AdsAjustesPage() {
  const user = await requirePagePermission('admin');
  // 30 nov 2026: la conexión y las escrituras solo las cambia el superadministrador (el servidor lo comprueba igual).
  const canManage = roleAllows(await getTenantRoleNames(user.id), 'users');
  const [view, golden, summary, writes, compat, quota] = await Promise.all([settingsView(user.tenantId), listGoldenCases(user.tenantId, { limit: 50 }), goldenSummary(user.tenantId), writesAdminView(user.tenantId, user.id), compatView(user.tenantId), quotaView(user.tenantId)]);
  const calibration = await calibrationView(user.tenantId);
  const kinds = Object.entries(KIND_INFO)
    .sort((a, b) => a[1].n - b[1].n)
    .map(([key, v]) => ({ key, label: `${v.n}. ${v.label}` }));
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Settings}
        title="Ajustes de Google Ads"
        description="Conexión con Google, descarga de los datos, cuentas que se siguen, avisos y umbrales de las reglas, y las pocas escrituras permitidas en Google Ads (apagadas por defecto y siempre confirmadas por una persona)."
        actions={
          <div className="flex flex-wrap gap-2">
            {/* 30 nov 2026: «Conectar con Google» y elegir las cuentas. */}
            <Button asChild size="sm">
              <Link href="/dashboard/ads/ajustes/conexion">
                <Plug aria-hidden /> Conexión con Google
              </Link>
            </Button>
            {/* Avisos y tareas (29 nov 2026): quién recibe cada aviso, por dónde, y las tareas con aprobación. */}
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads/ajustes/avisos">
                <BellRing aria-hidden /> Avisos y tareas
              </Link>
            </Button>
            {/* Tanda 6 (6.1 y 6.3): la vista previa antes de encender avisos y la lista del día de la cuenta real. */}
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads/ajustes/previa">
                <Eye aria-hidden /> Vista previa de los avisos
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads/ajustes/dia-cero">
                <ListChecks aria-hidden /> Día de la cuenta real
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
      {/* U29 (tanda 6): índice de la página, que es larga; cada bloque tiene su ancla. */}
      <nav aria-label="Secciones de Ajustes" className="flex flex-wrap gap-x-4 gap-y-1 rounded-xl border bg-muted/40 px-4 py-2.5 text-sm">
        <span className="text-muted-foreground">Ir a:</span>
        {[
          ['#conexion', 'Conexión, descarga y cuentas'],
          ['#sonda', 'Sonda'],
          ['#avisos', 'Avisos y umbrales'],
          ['#calibracion', 'Calibración'],
          ['#casos-de-oro', 'Casos de oro'],
          ['#escrituras', 'Escrituras']
        ].map(([href, label]) => (
          <a key={href} href={href} className="underline underline-offset-2 hover:text-foreground">
            {label}
          </a>
        ))}
      </nav>
      <div id="conexion" className="scroll-mt-4">
        <AjustesView settings={view.settings} accounts={view.accounts} clients={view.clients} quota={quota} />
      </div>
      <div id="sonda" className="scroll-mt-4">
        <CompatView
          compat={compat}
          simulated={view.settings.authMode === 'sim'}
          accounts={[...view.accounts].sort((a, b) => Number(b.tracked) - Number(a.tracked)).map((a) => ({ id: a.id, label: `${a.name ?? a.customerIdLabel} (${a.customerIdLabel})` }))}
        />
      </div>
      <AlertasView settings={view.settings} />
      <div id="calibracion">
        <CalibracionView view={calibration} />
      </div>
      <div id="casos-de-oro">
      <Section
        title={`Casos de oro (${summary.total})`}
        description={`Incidentes con desenlace conocido para examinar al motor antes de enviar avisos: ${summary.byType.acierto} aciertos, ${summary.byType.falsa_alarma} falsas alarmas y ${summary.byType.se_escapo} que se escaparon; ${summary.catalogCovered} de los ${summary.catalogTotal} casos del examen tienen al menos uno. Desde un hallazgo se guardan con «Guardar como caso de oro»; aquí, lo que el motor no vio.`}
      >
        <div className="space-y-4">
          <GoldenManualForm accounts={view.accounts.map((a) => ({ id: a.id, name: a.name ?? a.customerIdLabel }))} kinds={kinds} today={zonedParts(new Date(), 'Europe/Madrid').date} />
          {golden.length ? <GoldenCasesList cases={golden} /> : <EmptyState icon={Medal} title="Aún no hay casos de oro" description="Guarda los hallazgos cuyo desenlace ya se conoce (acierto o falsa alarma) y lo que se escapó: con 27 casos cubiertos, el motor se puede examinar antes de avisar." className="py-6" />}
        </div>
      </Section>
      </div>
      <div id="escrituras" className="scroll-mt-4">
        <EscriturasView view={writes} simulated={view.settings.authMode === 'sim'} canManage={canManage} />
      </div>
    </PageContainer>
  );
}
