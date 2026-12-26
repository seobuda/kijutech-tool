// Navegación SEO de un proyecto. 13 dic 2026 (docs/seo/DISENO-PANEL-METODOLOGIA-2026-12-13.md): 6 pestañas por momento del
// trabajo (Resumen · Análisis · Plan · Contenido · Local · Resultados) en vez de por tipo de dato; Análisis sigue el orden de
// la metodología (Expediente → Palabras → Salud → Autoridad). Ninguna ruta cambia (hay enlaces desde lib/**). El engranaje
// del Expediente desaparece (pasa a Análisis) y en su sitio va «Editar proyecto» (web, Search Console y horas), al que
// antes no se llegaba desde dentro. Antes (27 nov): Resumen · Trabajo · Técnico · Búsquedas · Local · Resultados.
// 26 dic 2026 (SEO v2, docs/seo/SEO-V2-ESPECIFICACION.md §1): 9 pestañas del cliente; «Qué hacer», el plan único, el mapa de
// contenidos y los artículos son nuevos. Las rutas anteriores siguen.
// Registra la visita (logPageView) con las mismas claves de sección.
import Link from 'next/link';
import { unstable_cache } from 'next/cache';
import { and, asc, eq, ne } from 'drizzle-orm';
import { Activity, ClipboardList, FileText, HeartPulse, LayoutDashboard, Link2, ListChecks, MapPin, Network, Pencil } from 'lucide-react';
import { db } from '@/lib/db/drizzle';
import { clients, projects } from '@/lib/db/schema';
import { checkPermission, getUserIfAllowed } from '@/lib/auth/permissions';
import { logPageView } from '@/lib/core/usage';
import { CrumbLabel } from '@/components/app-shell/crumb-label';
import { cn } from '@/lib/utils';
import { EtiquetaDemo } from '@/components/ui/piezas';
import { isDemoTenant } from '@/lib/core/demo';
import { Pestanas } from './pestanas';
import { ProjectSwitcher } from './project-switcher';

const GROUPS = [
  { key: 'resumen', label: 'Resumen', icon: LayoutDashboard },
  { key: 'tareas', label: 'Qué hacer', icon: ListChecks },
  { key: 'plan', label: 'Plan', icon: ClipboardList },
  { key: 'contenidos', label: 'Contenidos', icon: Network },
  { key: 'articulos', label: 'Artículos', icon: FileText },
  { key: 'posiciones', label: 'Posiciones', icon: Activity },
  { key: 'salud', label: 'Salud web', icon: HeartPulse },
  { key: 'local', label: 'Ficha local', icon: MapPin },
  { key: 'autoridad', label: 'Autoridad', icon: Link2 }
] as const;
type GroupKey = (typeof GROUPS)[number]['key'];

/** Cada sección (una ruta del proyecto) y su grupo. El orden dentro del grupo es el de la segunda fila. */
export const SECTIONS = {
  resumen: { group: 'resumen', label: 'Resumen' },
  expediente: { group: 'resumen', label: 'Expediente' },
  tareas: { group: 'tareas', label: 'Qué hacer' },
  rumbo: { group: 'plan', label: 'Plan' },
  servicio: { group: 'plan', label: 'Plan de servicio' },
  estrategia: { group: 'plan', label: 'Trimestre' },
  plan: { group: 'plan', label: 'Mejoras' },
  contenidos: { group: 'contenidos', label: 'Mapa de contenidos' },
  palabras: { group: 'contenidos', label: 'Palabras y temas' },
  articulos: { group: 'articulos', label: 'Artículos' },
  briefs: { group: 'articulos', label: 'Briefs' },
  posiciones: { group: 'posiciones', label: 'Posiciones' },
  vivo: { group: 'posiciones', label: 'Leads y visitas' },
  ia: { group: 'posiciones', label: 'Asistentes de IA' },
  salud: { group: 'salud', label: 'Salud web' },
  local: { group: 'local', label: 'Ficha local' },
  autoridad: { group: 'autoridad', label: 'Autoridad' }
} as const satisfies Record<string, { group: GroupKey; label: string }>;
export const SEO_GROUPS = GROUPS.map((g) => ({ key: g.key, label: g.label }));
export type SeoSection = keyof typeof SECTIONS;

/** Proyectos SEO de la cuenta para el selector, en caché 60 s por cuenta (no se consulta en cada pantalla). */
const seoProjectsOf = (tenantId: string) =>
  unstable_cache(
    () =>
      db
        .select({ id: projects.id, name: projects.name, clientName: clients.name })
        .from(projects)
        .leftJoin(clients, eq(clients.id, projects.clientId))
        .where(and(eq(projects.tenantId, tenantId), eq(projects.service, 'seo'), ne(projects.status, 'archived')))
        .orderBy(asc(projects.name))
        .limit(300),
    ['seo-nav-projects', tenantId],
    { revalidate: 60 }
  )();

const firstOf = (g: GroupKey) => (Object.keys(SECTIONS) as SeoSection[]).find((k) => SECTIONS[k].group === g)!;

export async function ProjectSeoNav({ projectId, active }: { projectId: string; active: SeoSection }) {
  const user = await getUserIfAllowed('view');
  const group = SECTIONS[active].group;
  const base = `/dashboard/projects/${projectId}`;
  const [list, canEdit, demo] = user ? await Promise.all([seoProjectsOf(user.tenantId).catch(() => []), checkPermission('edit').then((r) => r.ok), isDemoTenant(user.tenantId).catch(() => false)]) : [[], false, false];
  if (user) logPageView(user.tenantId, user.id, 'seo', active, projectId);
  const current = list.find((p) => p.id === projectId);
  const siblings = (Object.keys(SECTIONS) as SeoSection[]).filter((k) => SECTIONS[k].group === group);

  return (
    <div className="flex flex-col gap-2">
      {current && <CrumbLabel label={SECTIONS[active].label} account={current.clientName ?? current.name} />}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ProjectSwitcher current={current ? { id: current.id, name: current.clientName ?? current.name } : null} projects={list.map((p) => ({ id: p.id, name: p.clientName ?? p.name, detail: p.clientName ? p.name : null }))} section={active} />
        {demo && <span className="mr-auto"><EtiquetaDemo /></span>}
        {canEdit && (
        <Link href={`${base}/edit`} className="inline-flex items-center min-h-11 gap-1.5 rounded-md border px-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
          <Pencil className="size-4" aria-hidden />
          Editar proyecto
        </Link>
        )}
      </div>
      <Pestanas activa={group} items={GROUPS.map((g) => ({ key: g.key, label: g.label, href: `${base}/${firstOf(g.key)}`, icon: <g.icon className="size-4" aria-hidden /> }))} />
      {siblings.length > 1 && (
        // Pestañas secundarias (texto subrayado), distintas de las pastillas de sub-vista de cada pantalla.
        <nav aria-label={`Apartados de ${GROUPS.find((g) => g.key === group)?.label ?? ''}`} className="flex flex-wrap gap-4 px-1">
          {siblings.map((k) => (
            <Link
              key={k}
              href={`${base}/${k}`}
              aria-current={k === active ? 'true' : undefined}
              className={cn('inline-flex min-h-11 items-center border-b-2 text-sm', k === active ? 'border-foreground font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
            >
              {SECTIONS[k].label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
