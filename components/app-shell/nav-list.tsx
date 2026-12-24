'use client';

// Lista de la única columna izquierda: abierta, contraída (cada espacio con secciones abre su lista a la derecha) y en el cajón del
// móvil. Igual para todos los departamentos: aquí no se nombra ninguno; lo que cambia sale de nav.ts.
import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { DropdownMenu as DM } from 'radix-ui';
import { cn } from '@/lib/utils';
import { activeChild, currentOf, hrefWith, isActive, type NavGroup, type NavItem } from './nav';

export type ParaTiCount = { count: number; urgent: number };
/** Contadores del espacio abierto: `data` es la respuesta de su countsUrl. Sin datos ni error, aún cargan. */
export type SectionCounts = { data?: Record<string, unknown>; error?: boolean };
type Mark = { text: string; spoken: string; tone: 'urgent' | 'hot' | 'plain' | 'unknown' };

/** Qué se pinta junto a una subentrada: nada con 0 o mientras carga; «!» si es un aviso; «—» si no se ha podido saber. */
export function countMark(item: NavItem, counts?: SectionCounts): Mark | null {
  if (!item.count || !counts) return null;
  const { key, label, hot } = item.count;
  const v = counts.data?.[key];
  if (typeof v === 'number') return v > 0 ? { text: String(v), spoken: `${label}: ${v}`, tone: hot ? 'hot' : 'plain' } : null;
  if (v === true) return { text: '!', spoken: label, tone: 'hot' };
  if (v === false) return null;
  return counts.data || counts.error ? { text: '—', spoken: 'contador por comprobar', tone: 'unknown' } : null;
}

function paraTiMark(item: NavItem, c?: ParaTiCount): Mark | null {
  if (item.badge !== 'paraTi' || !c || c.count <= 0) return null;
  return { text: c.count > 99 ? '99+' : String(c.count), spoken: `${c.count} pendientes${c.urgent ? `, ${c.urgent} urgentes` : ''}`, tone: c.urgent ? 'urgent' : 'hot' };
}

const TONE: Record<Mark['tone'], string> = {
  urgent: 'bg-destructive text-white',
  hot: 'bg-brand text-white',
  plain: 'border bg-muted text-sidebar-accent-foreground',
  unknown: '' // el color de su fila: en la marcada, el gris no llegaría a 4,5:1
};

function Pill({ mark }: { mark: Mark | null }) {
  if (!mark) return null;
  return (
    <span className={cn('ml-auto min-w-5 shrink-0 rounded-full px-1.5 text-center text-[11px] font-semibold leading-[18px] tabular-nums', TONE[mark.tone])}>
      <span aria-hidden>{mark.text}</span>
      <span className="sr-only">, {mark.spoken}</span>
    </span>
  );
}

/** Subentradas que lista un espacio. Si ninguna lleva a su propia portada, se añade delante para no perder ese destino. */
export function spaceEntries(item: NavItem): NavItem[] {
  const kids = item.children ?? [];
  if (kids.length < 2) return [];
  return kids.some((c) => c.href === item.href) ? kids.map((c) => (c.href === item.href && item.badge ? { ...c, badge: item.badge } : c)) : [item, ...kids];
}

/** Punto del icono contraído: lo del propio espacio o lo de su subentrada prioritaria (la primera con contador). */
function dotMark(item: NavItem, paraTi?: ParaTiCount, counts?: SectionCounts): Mark | null {
  const own = paraTiMark(item, paraTi);
  if (own) return own;
  const first = item.children?.find((c) => c.count);
  const mark = first ? countMark(first, counts) : null;
  return mark?.tone === 'unknown' ? null : mark;
}

type RowProps = { active: boolean; collapsed?: boolean; touch?: boolean };

function rowClass({ active, collapsed, touch }: RowProps) {
  return cn(
    'group relative flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors',
    'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
    active && 'bg-sidebar-accent text-sidebar-accent-foreground',
    collapsed && 'justify-center px-0',
    touch && 'h-11'
  );
}

function RowBody({ item, active, collapsed, mark }: RowProps & { item: NavItem; mark: Mark | null }) {
  return (
    <>
      {active && <span className="absolute -left-3 top-1.5 bottom-1.5 w-1 rounded-r-full bg-brand" aria-hidden />}
      <item.icon className={cn('size-[18px] shrink-0 transition-colors', active ? 'text-brand' : 'text-muted-foreground group-hover:text-foreground')} aria-hidden />
      {collapsed ? (
        <>
          <span className="sr-only">{item.label}{mark && `, ${mark.spoken}`}</span>
          {mark && <span className={cn('absolute right-2 top-1.5 size-2 rounded-full', mark.tone === 'urgent' ? 'bg-destructive' : 'bg-brand')} aria-hidden />}
        </>
      ) : (
        <span data-abierta className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate">{item.label}</span>
          <Pill mark={mark} />
        </span>
      )}
    </>
  );
}

type ListProps = {
  groups: NavGroup[];
  pathname: string;
  /** Parámetros de la dirección actual, para los enlaces que los conservan. */
  search?: string;
  collapsed?: boolean;
  /** Cajón del móvil: filas de 44 px. */
  touch?: boolean;
  onNavigate?: () => void;
  paraTi?: ParaTiCount;
  /** Contadores del espacio en el que estás. */
  counts?: SectionCounts;
};

/** Contenido de la lista que se abre a la derecha de un espacio con la columna contraída. */
export function SpaceMenuItems({ item, pathname, search = '', paraTi, counts }: Pick<ListProps, 'pathname' | 'search' | 'paraTi' | 'counts'> & { item: NavItem }) {
  const inside = isActive(item, pathname);
  const current = activeChild(item, pathname);
  return (
    <>
      <DM.Label className="px-3 py-1.5 text-sm font-semibold">{item.label}</DM.Label>
      {spaceEntries(item).map((c) => {
        const on = current !== null && c.href === current.href && c.label === current.label;
        return (
          <DM.Item key={`${c.href}-${c.label}`} asChild>
            <Link
              href={hrefWith(c, search, inside)}
              aria-current={on ? currentOf(c, pathname) : undefined}
              className={cn(
                'relative flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 pl-3 text-sm outline-none data-[highlighted]:bg-accent [@media(pointer:coarse)]:min-h-11',
                on && 'font-semibold'
              )}
            >
              {on && <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-full bg-brand" aria-hidden />}
              <span className="min-w-0 flex-1">{c.label}</span>
              <Pill mark={paraTiMark(c, paraTi) ?? countMark(c, inside ? counts : undefined)} />
            </Link>
          </DM.Item>
        );
      })}
    </>
  );
}

function Space({ item, pathname, search = '', collapsed, touch, onNavigate, paraTi, counts: open }: Omit<ListProps, 'groups'> & { item: NavItem }) {
  const active = isActive(item, pathname);
  const counts = active ? open : undefined;
  const entries = spaceEntries(item);

  if (collapsed && entries.length) {
    return (
      <DM.Root>
        <DM.Trigger
          title={item.label}
          data-tour={`nav:${item.href}`}
          aria-current={active ? 'true' : undefined}
          className={cn(rowClass({ active, collapsed }), 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-sidebar-accent')}
        >
          <RowBody item={item} active={active} collapsed mark={dotMark(item, paraTi, counts)} />
        </DM.Trigger>
        <DM.Portal>
          <DM.Content
            side="right"
            align="start"
            sideOffset={8}
            collisionPadding={8}
            className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-60 overflow-y-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
          >
            <SpaceMenuItems item={item} pathname={pathname} search={search} paraTi={paraTi} counts={counts} />
          </DM.Content>
        </DM.Portal>
      </DM.Root>
    );
  }

  // Las subentradas se despliegan solo dentro del espacio (y si hay más de una), para que la columna sea corta. Con una marcada,
  // la página actual es esa: el espacio solo indica la sección (aria-current «true») y no hay dos «page».
  const kids = !collapsed && active ? entries : [];
  const current = kids.length ? activeChild(item, pathname) : null;
  return (
    <>
      <Link
        href={item.href}
        onClick={onNavigate}
        data-tour={`nav:${item.href}`}
        title={collapsed ? item.label : undefined}
        aria-current={!active ? undefined : current ? 'true' : currentOf(item, pathname)}
        className={rowClass({ active, collapsed, touch })}
      >
        <RowBody item={item} active={active} collapsed={collapsed} mark={collapsed ? dotMark(item, paraTi, counts) : paraTiMark(item, paraTi)} />
      </Link>
      {kids.length > 0 && (
        <ul data-abierta className="mb-1 mt-0.5 ml-[21px] flex flex-col gap-0.5 border-l border-sidebar-border pl-2" aria-label={`Dentro de ${item.label}`}>
          {kids.map((c) => {
            const on = current?.href === c.href && current?.label === c.label;
            return (
              <li key={`${c.href}-${c.label}`}>
                <Link
                  href={hrefWith(c, search, active)}
                  onClick={onNavigate}
                  aria-current={on ? currentOf(c, pathname) : undefined}
                  className={cn(
                    'flex h-8 items-center gap-2 rounded-md px-2 text-[13px] transition-colors',
                    'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                    on && 'bg-sidebar-accent font-medium text-sidebar-accent-foreground',
                    touch && 'h-11'
                  )}
                >
                  <span className="truncate">{c.label}</span>
                  <Pill mark={countMark(c, counts)} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export function NavList({ groups, collapsed, ...rest }: ListProps) {
  return (
    <nav className="flex flex-col gap-5" aria-label="Navegación principal">
      {groups.map((g) => (
        <div key={g.label} className="flex flex-col gap-0.5" role="group" aria-label={g.label}>
          {!collapsed && (
            <div data-abierta aria-hidden className="px-2.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              {g.label}
            </div>
          )}
          {g.items.map((item) => (
            <div key={item.href}>
              <Space item={item} collapsed={collapsed} {...rest} />
            </div>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** Cuánto hay que desplazar una caja para que se vea una fila (0 si ya se ve). */
export function revealDelta(box: { top: number; bottom: number }, row: { top: number; bottom: number }, margin = 8): number {
  if (row.top < box.top) return row.top - box.top - margin;
  if (row.bottom > box.bottom) return row.bottom - box.bottom + margin;
  return 0;
}

/** La lista con su desplazamiento propio: al cargar o cambiar de pantalla enseña la entrada marcada, sin mover la página. */
export function NavScroll(props: ListProps) {
  const ref = useRef<HTMLDivElement>(null);
  const size = props.groups.reduce((n, g) => n + g.items.reduce((m, i) => m + 1 + (i.children?.length ?? 0), 0), 0); // cambia al llegar los roles
  useEffect(() => {
    const box = ref.current;
    const row = Array.from(box?.querySelectorAll('[aria-current]') ?? []).at(-1); // la subentrada va después de su espacio
    if (box && row) box.scrollTop += revealDelta(box.getBoundingClientRect(), row.getBoundingClientRect());
  }, [props.pathname, props.collapsed, size]);
  return (
    <div ref={ref} className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
      <NavList {...props} />
    </div>
  );
}
