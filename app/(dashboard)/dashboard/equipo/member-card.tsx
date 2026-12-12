// Un miembro del equipo (persona o agente) en el organigrama. 12 dic 2026 (lecciones de Google Ads): por defecto es una
// fila dentro de su departamento (foto, nombre, estado y, debajo, en qué está o su cargo), sin tarjeta dentro de tarjeta
// ni insignia «Humano»; la IA se distingue por su avatar (robot y marca «IA»).
import Link from 'next/link';
import { Badge } from '@/components/ui/page';
import { MemberAvatar } from '@/components/equipo/member-avatar';
import { cn } from '@/lib/utils';
import type { Member } from '@/lib/equipo/team';

const DOT: Record<Member['status']['tone'], string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  info: 'bg-info',
  brand: 'bg-brand',
  neutral: 'bg-muted-foreground/40'
};

export const memberHref = (m: Pick<Member, 'kind' | 'id'>) => `/dashboard/equipo/${m.kind}/${m.id}`;

export function MemberCard({ m, linkable, head }: { m: Member; linkable: boolean; head?: boolean }) {
  const body = (
    <>
      <MemberAvatar name={m.name} kind={m.kind} avatarUrl={m.avatarUrl} initials={m.initials} hue={m.hue} size="sm" decorative />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{m.name}</span>
        {(m.status.detail || m.role) && <span className="block truncate text-xs text-muted-foreground">{m.status.detail || m.role}</span>}
      </span>
      {head && <Badge tone="brand">Jefe</Badge>}
      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
        <span className={cn('size-1.5 rounded-full', DOT[m.status.tone])} aria-hidden />
        {m.status.label}
      </span>
    </>
  );
  const cls = cn('flex items-center gap-2.5 px-3 py-2 text-sm', !m.active && 'opacity-60');
  return linkable ? (
    <Link href={memberHref(m)} className={cn(cls, 'transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
