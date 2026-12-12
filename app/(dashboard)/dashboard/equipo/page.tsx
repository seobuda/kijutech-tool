import Link from 'next/link';
import { Suspense } from 'react';
import { Activity, Crown, Settings2, UsersRound } from 'lucide-react';
import { requirePagePermission, getTenantRoleNames } from '@/lib/auth/permissions';
import { Button } from '@/components/ui/button';
import { PageContainer, PageHeader, Section } from '@/components/ui/page';
import { getActivityToday, getTeamOrg, type OrgDept } from '@/lib/equipo/team';
import { getMyProfile, safeBlock } from '@/lib/inicio/panel';
import { Loading, Unavailable } from '../_inicio/parts';
import { ActivityFeed } from './activity-feed';
import { MemberCard } from './member-card';

export const dynamic = 'force-dynamic';

// Equipo (fase 3 de la reorganización UX, 21 nov 2026): personas y agentes de IA como un solo equipo. Portada con el
// organigrama (Dirección → departamentos con su jefe → personas y agentes), el estado de cada uno y, para administración,
// la actividad de hoy en un solo registro. El resto del equipo ve el organigrama y entra solo en su propia ficha.
// 12 dic 2026 (lo aprendido en Google Ads, docs/diseno/APLICAR-AL-RESTO.md): departamentos en rejilla y cada persona en una
// fila, para no bajar hasta el final; la actividad, de las últimas 24 h y con el trabajo automático, en su columna con su
// propio desplazamiento.
export default async function EquipoPage() {
  const user = await requirePagePermission('view');
  const roles = await getTenantRoleNames(user.id);
  const isAdmin = roles.includes('admin') || roles.includes('super_admin');
  const [org, me] = await Promise.all([
    safeBlock(user.tenantId, 'organigrama', () => getTeamOrg(user.tenantId, { withDetail: isAdmin })),
    safeBlock(user.tenantId, 'ficha propia', () => getMyProfile(user.tenantId, user.id))
  ]);
  const myId = me?.id;
  const linkable = (id: string) => isAdmin || id === myId;

  const people = org?.all.filter((m) => m.kind === 'persona').length ?? 0;
  const agents = org?.all.filter((m) => m.kind === 'agente' && m.active).length ?? 0;
  const working = org?.all.filter((m) => m.status.label === 'Trabajando').length ?? 0;

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={UsersRound}
        title="Equipo"
        actions={
          isAdmin && (
            <>
              <Button asChild size="sm" variant="outline">
                <Link href="/dashboard/operaciones/equipo-hoy">
                  <Activity aria-hidden /> Tareas de hoy
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/dashboard/agentes/departamentos">
                  <Settings2 aria-hidden /> Departamentos
                </Link>
              </Button>
            </>
          )
        }
      >
        {org && (
          <p className="text-sm text-muted-foreground">
            {people} {people === 1 ? 'persona' : 'personas'} · {agents} {agents === 1 ? 'agente activo' : 'agentes activos'} · <span className="text-foreground">{working} trabajando ahora</span>
          </p>
        )}
      </PageHeader>

      {!org ? (
        <Section>
          <div className="p-5">
            <Unavailable what="el organigrama" />
          </div>
        </Section>
      ) : (
        <div className={isAdmin ? 'grid gap-6 xl:grid-cols-3' : ''}>
          <div className="space-y-4 xl:col-span-2" data-testid="organigrama">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Crown className="size-4 text-brand" aria-hidden />
              <span>
                <span className="font-medium text-foreground">Dirección</span> · {direccionLine(org.depts)}
              </span>
            </p>
            {/* Sin departamento, primero: es lo que hay que arreglar. */}
            {org.unassigned.length > 0 && (
              <DeptCard title={`Sin departamento (${org.unassigned.length})`} note={isAdmin ? 'Asígnalo desde su ficha' : undefined} warn wide>
                {org.unassigned.map((m) => (
                  <MemberCard key={`${m.kind}-${m.id}`} m={m} linkable={linkable(m.id)} />
                ))}
              </DeptCard>
            )}
            <div className="grid items-start gap-4 md:grid-cols-2">
              {sortDepts(org.depts).map((d) => (
                <DeptCard key={d.key} title={d.name} note={d.reportsTo === 'gabinete' ? 'de Gabinete' : 'de Dirección'}>
                  {d.head ? <MemberCard m={d.head} head linkable={linkable(d.head.id)} /> : <p className="px-3 py-2 text-sm text-muted-foreground">Sin jefe todavía</p>}
                  {d.members.map((m) => (
                    <MemberCard key={`${m.kind}-${m.id}`} m={m} linkable={linkable(m.id)} />
                  ))}
                </DeptCard>
              ))}
            </div>
          </div>
          {isAdmin && (
            <Section title="Últimas 24 horas" className="self-start xl:sticky xl:top-20">
              <div className="-m-1 max-h-[70dvh] overflow-y-auto p-1" tabIndex={0} aria-label="Actividad de las últimas 24 horas">
                <Suspense fallback={<Loading text="Cargando la actividad…" />}>
                  <TodayFeed tenantId={user.tenantId} />
                </Suspense>
              </div>
            </Section>
          )}
        </div>
      )}
    </PageContainer>
  );
}

function direccionLine(depts: OrgDept[]): string {
  const list = (xs: OrgDept[]) => xs.map((d) => d.name).join(', ');
  const top = depts.filter((d) => d.reportsTo !== 'gabinete');
  const under = depts.filter((d) => d.reportsTo === 'gabinete');
  return `${list(top) || 'nadie todavía'}${under.length ? ` · Gabinete: ${list(under)}` : ''}`;
}

/** Primero lo que reporta a Dirección; Gabinete seguido de sus departamentos. */
function sortDepts(depts: OrgDept[]): OrgDept[] {
  const top = depts.filter((d) => d.reportsTo !== 'gabinete');
  const under = depts.filter((d) => d.reportsTo === 'gabinete');
  return top.flatMap((d) => (d.key === 'gabinete' ? [d, ...under] : [d])).concat(top.some((d) => d.key === 'gabinete') ? [] : under);
}

function DeptCard({ title, note, warn, wide, children }: { title: string; note?: string; warn?: boolean; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className={warn ? 'rounded-xl border border-warning/50 bg-card shadow-xs' : 'rounded-xl border bg-card shadow-xs'}>
      <h2 className="flex items-baseline justify-between gap-2 border-b px-3 py-2">
        <span className="text-[15px] font-semibold">{title}</span>
        {note && <span className="text-xs font-normal text-muted-foreground">{note}</span>}
      </h2>
      <div className={wide ? 'grid divide-y md:grid-cols-2 md:divide-y-0 md:[&>*]:border-b' : 'divide-y'}>{children}</div>
    </section>
  );
}

async function TodayFeed({ tenantId }: { tenantId: string }) {
  const items = await safeBlock(tenantId, 'actividad de hoy', () => getActivityToday(tenantId, { limit: 30, hours: 24 }));
  if (!items) return <Unavailable what="la actividad" />;
  return <ActivityFeed items={items} empty="Nada en las últimas 24 horas." />;
}
