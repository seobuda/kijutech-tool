// Actividad de personas y agentes en un solo registro, como un canal de equipo: quién hizo qué y cuándo.
// 12 dic 2026: también el trabajo automático (IA de los módulos y vigilancia de Google Ads), con su propio icono, y la
// hora con «ayer» cuando la ventana es de 24 h.
import { Bot, Cog, UserRound } from 'lucide-react';
import type { ActivityItem } from '@/lib/equipo/team';

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', ...opts });
const dayKey = fmt({ year: 'numeric', month: '2-digit', day: '2-digit' });
const hhmm = fmt({ hour: '2-digit', minute: '2-digit' });

export function whenLabel(at: Date, now: Date = new Date()): string {
  const time = hhmm.format(at);
  if (dayKey.format(at) === dayKey.format(now)) return time;
  const yesterday = new Date(now.getTime() - 86_400_000);
  return dayKey.format(at) === dayKey.format(yesterday) ? `ayer ${time}` : `${fmt({ day: 'numeric', month: 'short' }).format(at)} ${time}`;
}

const ICON = { agente: Bot, persona: UserRound, sistema: Cog } as const;

export function ActivityFeed({ items, empty }: { items: ActivityItem[]; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  const now = new Date();
  return (
    <ol className="space-y-2.5" aria-label="Actividad">
      {items.map((i) => {
        const Icon = ICON[i.whoKind] ?? UserRound;
        return (
          <li key={i.key} className="flex gap-2.5 text-sm">
            <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border bg-muted text-muted-foreground" aria-hidden>
              <Icon className="size-3.5" />
            </span>
            <span className="min-w-0">
              <span className="font-medium">{i.who}</span> <span className="text-muted-foreground">{i.text}</span>
              <span className="block text-xs text-muted-foreground tabular-nums">{whenLabel(i.at, now)}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
