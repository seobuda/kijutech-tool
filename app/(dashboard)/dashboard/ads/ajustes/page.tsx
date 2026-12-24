import Link from 'next/link';
import type { ReactNode } from 'react';
import { BellRing, ClipboardList, Eye, ListChecks, Medal, Plug, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/page';
import { PaginaAds } from '../_ui/pagina';
import { PageHeader, Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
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
import { ViewTabs } from '../view-tabs';
import { AJUSTES_VISTAS, ajustesHref, parseVista } from '@/lib/ads/vistas';

export const dynamic = 'force-dynamic';

// Google Ads · Ajustes (solo admin). 1 dic 2026 (petición de Enric: once bloques apilados a lo ancho): cinco vistas con
// `?vista=` (lib/ads/vistas.ts, regla «una vista, una pregunta»): Conexión y cuentas · Descarga y cupo · Avisos y reglas ·
// Calidad de las reglas · Avanzado. Cada vista pide solo sus datos. Las credenciales nunca llegan al navegador.
export default async function AdsAjustesPage({ searchParams }: { searchParams?: Promise<{ vista?: string }> }) {
  const user = await requirePagePermission('admin');
  const sp = (await searchParams) ?? {};
  const vista = parseVista(AJUSTES_VISTAS, sp.vista, { isAdmin: true });
  // 30 nov 2026: la conexión y las escrituras solo las cambia el superadministrador (el servidor lo comprueba igual).
  const canManage = roleAllows(await getTenantRoleNames(user.id), 'users');
  const view = await settingsView(user.tenantId);
  const simulated = view.settings.authMode === 'sim';
  const tabs = AJUSTES_VISTAS.map((v) => ({ key: v.key, label: v.label, href: ajustesHref(v.key) }));
  const question = AJUSTES_VISTAS.find((v) => v.key === vista)!.question;

  let body: ReactNode = null;
  if (vista === 'conexion' || vista === 'descarga') {
    const quota = await quotaView(user.tenantId);
    body = (
      <div id="conexion" className="scroll-mt-4 space-y-3">
        {vista === 'conexion' && (
          // Alta en bloque (11 dic 2026): cliente, gestor, código postal y CPL de muchas cuentas de una vez.
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/ads/ajustes/cuentas">
              <ClipboardList aria-hidden /> Completar las fichas de las cuentas en bloque
            </Link>
          </Button>
        )}
        <AjustesView key={vista} settings={view.settings} accounts={view.accounts} clients={view.clients} quota={quota} part={vista} />
      </div>
    );
  } else if (vista === 'avisos') {
    body = (
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {/* Avisos y tareas (29 nov 2026): quién recibe cada aviso, por dónde, y las tareas con aprobación. */}
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/ads/ajustes/avisos">
              <BellRing aria-hidden /> Quién recibe cada aviso
            </Link>
          </Button>
          {/* Tanda 6 (6.1): la vista previa antes de encender avisos. */}
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/ads/ajustes/previa">
              <Eye aria-hidden /> Vista previa de los avisos
            </Link>
          </Button>
        </div>
        <AlertasView settings={view.settings} />
      </div>
    );
  } else if (vista === 'calidad') {
    const [golden, summary, calibration] = await Promise.all([listGoldenCases(user.tenantId, { limit: 50 }), goldenSummary(user.tenantId), calibrationView(user.tenantId)]);
    const kinds = Object.entries(KIND_INFO)
      .sort((a, b) => a[1].n - b[1].n)
      .map(([key, v]) => ({ key, label: `${v.n}. ${v.label}` }));
    body = (
      <div className="space-y-6">
        <div id="calibracion" className="scroll-mt-4">
          <CalibracionView view={calibration} />
        </div>
        <div id="casos-de-oro" className="scroll-mt-4">
          <Section
            title={`Casos de oro (${summary.total})`}
            summary={`${summary.byType.acierto} aciertos · ${summary.byType.falsa_alarma} falsas alarmas · ${summary.byType.se_escapo} se escaparon · ${summary.catalogCovered} de ${summary.catalogTotal} casos del examen cubiertos`}
            description="Incidentes con desenlace conocido para examinar al motor antes de enviar avisos. Desde un hallazgo se guardan con «Guardar como caso de oro»; aquí se añade a mano lo que el motor no vio."
          >
            <div className="space-y-4">
              <GoldenManualForm accounts={view.accounts.map((a) => ({ id: a.id, name: a.name ?? a.customerIdLabel }))} kinds={kinds} today={zonedParts(new Date(), 'Europe/Madrid').date} />
              {golden.length ? <GoldenCasesList cases={golden} /> : <EmptyState icon={Medal} title="Aún no hay casos de oro" description="Guarda los hallazgos cuyo desenlace ya se conoce (acierto o falsa alarma) y lo que se escapó: con 27 casos cubiertos, el motor se puede examinar antes de avisar." className="py-6" />}
            </div>
          </Section>
        </div>
      </div>
    );
  } else {
    const [writes, compat] = await Promise.all([writesAdminView(user.tenantId, user.id), compatView(user.tenantId)]);
    body = (
      <div className="space-y-6">
        <div id="sonda" className="scroll-mt-4">
          <CompatView
            compat={compat}
            simulated={simulated}
            accounts={[...view.accounts].sort((a, b) => Number(b.tracked) - Number(a.tracked)).map((a) => ({ id: a.id, label: `${a.name ?? a.customerIdLabel} (${a.customerIdLabel})` }))}
          />
        </div>
        <div id="escrituras" className="scroll-mt-4">
          <EscriturasView view={writes} simulated={simulated} canManage={canManage} />
        </div>
      </div>
    );
  }

  return (
    <PaginaAds className="space-y-5">
      <PageHeader
        icon={Settings}
        title="Ajustes de Google Ads"
        description="Conexión con Google, descarga de los datos, cuentas que se siguen, avisos y umbrales de las reglas, calidad del motor y las pocas escrituras permitidas en Google Ads (apagadas por defecto y siempre confirmadas por una persona)."
        actions={
          <div className="flex flex-wrap gap-2">
            {/* 30 nov 2026: «Conectar con Google» y elegir las cuentas. */}
            <Button asChild size="sm">
              <Link href="/dashboard/ads/ajustes/conexion">
                <Plug aria-hidden /> Conexión con Google
              </Link>
            </Button>
            {/* Tanda 6 (6.3): la lista del día de la cuenta real. */}
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads/ajustes/dia-cero">
                <ListChecks aria-hidden /> Día de la cuenta real
              </Link>
            </Button>
          </div>
        }
      />
      <div className="space-y-2">
        <ViewTabs tabs={tabs} active={vista} label="Vistas de Ajustes" />
        <p className="text-sm text-muted-foreground">{question}</p>
      </div>
      {body}
    </PaginaAds>
  );
}
