import Link from 'next/link';
import { Globe } from 'lucide-react';
import { boton } from '@/components/ui/piezas';
import { PageContainer, PageHeader } from '@/components/ui/page';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { listCoreClients } from '@/lib/core/clients';
import { getWebSettings, listCredentialViews, listOperations, listSites } from '@/lib/web/store';
import { correoDe, puedeProbar } from '@/lib/web/correo/prueba';
import { resumen } from '@/lib/web/correo/reglas';
import { WebsView, type SiteRow } from './webs-view';

export const dynamic = 'force-dynamic';

// Webs gestionadas (módulo Web, 11 dic 2026): webs Astro creadas con la plantilla y webs WordPress con el conector propio.
// Lectura para editores; ajustes, tokens, clave del conector y borrar, solo administradores (lo comprueban las acciones).
export default async function WebsPage() {
  const user = await requirePagePermission('edit');
  const isAdmin = (await checkPermission('admin')).ok;
  const [settings, sites, clients, credentials] = await Promise.all([
    getWebSettings(user.tenantId),
    listSites(user.tenantId),
    listCoreClients(user.tenantId),
    isAdmin ? listCredentialViews(user.tenantId) : Promise.resolve([])
  ]);
  const ops = await Promise.all(sites.map((s) => listOperations(user.tenantId, s.id, 15)));
  const clientName = new Map(clients.map((c) => [c.id, c.name]));
  const rows: SiteRow[] = sites.map((s, i) => {
    const prov = (s.provision ?? {}) as { humanTasks?: { title: string; steps: string[] }[]; urls?: { site: string; keystatic: string; repo: string | null } };
    const brief = (s.brief ?? {}) as Record<string, string | undefined>;
    return {
      id: s.id,
      name: s.name,
      kind: s.kind as SiteRow['kind'],
      ownership: s.ownership as SiteRow['ownership'],
      domain: s.domain,
      status: s.status,
      clientId: s.clientId,
      clientName: s.clientId ? (clientName.get(s.clientId) ?? '—') : null,
      notes: s.notes ?? '',
      repo: s.repo,
      hasConnector: Boolean(s.connectorKeyId),
      correo: { puede: Boolean(s.connectorKeyId) && puedeProbar(s), estado: resumen(correoDe(s)) },
      connectorKeyId: s.connectorKeyId,
      lastError: s.lastError,
      humanTasks: prov.humanTasks ?? [],
      urls: prov.urls ?? null,
      brief: { tagline: brief.tagline ?? '', email: brief.email ?? '', heroTitle: brief.heroTitle ?? '', heroText: brief.heroText ?? '' },
      operations: ops[i].map((o) => ({ id: o.id, kind: o.kind, status: o.status, summary: o.summary, by: o.by, at: o.createdAt.toISOString() }))
    };
  });
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Globe}
        title="Webs gestionadas"
        description="Webs nuevas con la plantilla Astro + Keystatic + Cloudflare y cambios de textos en webs WordPress con el conector propio. En webs de clientes, el responsable de SEO aprueba o revisa cada cambio."
      />
      <div className="flex flex-wrap gap-2">
        <Link href="/dashboard/webs/trabajos" className={boton('principal')}>Trabajos de Brain</Link>
        <Link href="/dashboard/webs/conectar" className={boton()}>Conectar una web</Link>
      </div>
      <WebsView
        isAdmin={isAdmin}
        settings={{ enabled: settings.enabled, mode: settings.mode, githubOwner: settings.githubOwner, templateRepo: settings.templateRepo, cloudflareAccountId: settings.cloudflareAccountId ?? '' }}
        credentials={credentials}
        clients={clients.map((c) => ({ id: c.id, name: c.name }))}
        sites={rows}
      />
    </PageContainer>
  );
}
