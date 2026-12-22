'use client';

import React from 'react';
import Link from 'next/link';
import { DropdownMenu as DM, ScrollArea } from 'radix-ui';
import { cn } from '@/lib/utils';
import adsStyles from './ads-shell.module.css';
import { activeChild, isActive, type NavGroup, type NavItem } from './nav';

export type AdsRailCount = { count: number; urgent: number };

const ADS_ROOT = '/dashboard/ads';
// Google Ads y SEO: acceso directo solo si ya son hijos visibles del menú.
const SHORTCUT_HREFS = [ADS_ROOT, '/dashboard/projects'];

export function isAdsPath(pathname: string): boolean {
  return pathname === ADS_ROOT || pathname.startsWith(`${ADS_ROOT}/`);
}

function entriesOf(item: NavItem): NavItem[] {
  return [item, ...(item.children ?? [])];
}

/** Todos los destinos que ofrece la tira, en el orden del menú. */
export function flattenAdsRail(groups: NavGroup[]): NavItem[] {
  return groups.flatMap((g) => g.items.flatMap(entriesOf));
}

function accessibleName(label: string, count?: AdsRailCount) {
  if (!count || (count.count <= 0 && count.urgent <= 0)) return label;
  const urgent = count.urgent > 0 ? `, ${count.urgent} urgentes` : '';
  return `${label}, ${count.count} pendientes${urgent}`;
}

function railClass(active: boolean) {
  return cn(
    'relative flex min-h-11 w-full min-w-11 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
    active &&
      'bg-[#2a1a10] text-[#ff8a3d] before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-[#ff7a1a] hover:bg-[#2a1a10] hover:text-[#ff8a3d]'
  );
}

function CountBadge({ count, className }: { count: AdsRailCount; className?: string }) {
  if (count.count <= 0 && count.urgent <= 0) return null;
  return (
    <span
      aria-hidden
      className={cn(
        'min-w-4 rounded-full px-1 text-center text-[10px] font-semibold leading-4',
        count.urgent > 0 ? 'bg-[#ff7a1a] text-[#111]' : 'bg-[#26262b] text-[#e4e4e7]',
        className
      )}
    >
      {count.count > 99 ? '99+' : count.count}
      {count.urgent > 0 && '!'}
    </span>
  );
}

function RailLink({ item, active, count }: { item: NavItem; active: boolean; count?: AdsRailCount }) {
  const name = accessibleName(item.label, count);
  return (
    <Link
      href={item.href}
      aria-label={name}
      title={name}
      aria-current={active ? 'page' : undefined}
      className={railClass(active)}
    >
      <item.icon className="size-5" aria-hidden />
      {count && <CountBadge count={count} className="absolute right-0 top-0" />}
    </Link>
  );
}

function RailItem({ item, pathname, count }: { item: NavItem; pathname: string; count?: AdsRailCount }) {
  const entries = entriesOf(item);
  const current = isActive(item, pathname) ? (activeChild(item, pathname) ?? item) : null;
  const countFor = (e: NavItem) => (e.badge === 'paraTi' ? count : undefined);

  if (entries.length === 1) return <RailLink item={item} active={current !== null} count={countFor(item)} />;

  const shortcuts = entries.slice(1).filter((e) => SHORTCUT_HREFS.includes(e.href.split('?')[0]!));
  // El acceso directo ya lleva la marca: ni el grupo ni su lista la repiten.
  const marked = current && !shortcuts.includes(current) ? current : null;
  const groupCount = entries.some((e) => e.badge === 'paraTi') ? count : undefined;
  const name = accessibleName(item.label, groupCount);

  return (
    <>
      <DM.Root>
        <DM.Trigger
          aria-label={marked ? `${name}, sección actual` : name}
          title={name}
          className={railClass(marked !== null)}
        >
          <item.icon className="size-5" aria-hidden />
          {groupCount && <CountBadge count={groupCount} className="absolute right-0 top-0" />}
        </DM.Trigger>
        <DM.Portal>
          <DM.Content
            side="right"
            align="start"
            sideOffset={8}
            collisionPadding={8}
            className={cn(adsStyles.mode, 'z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-56 overflow-y-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg')}
          >
            {entries.map((e, i) => {
              const entryCount = countFor(e);
              return (
                <DM.Item key={`${e.href}-${i}`} asChild>
                  <Link
                    href={e.href}
                    aria-label={accessibleName(e.label, entryCount)}
                    aria-current={e === marked ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm outline-none data-[highlighted]:bg-accent',
                      e === current && 'bg-accent font-semibold'
                    )}
                  >
                    <e.icon className="size-4 text-muted-foreground" aria-hidden />
                    <span className="flex-1">{e.label}</span>
                    {entryCount && <CountBadge count={entryCount} />}
                  </Link>
                </DM.Item>
              );
            })}
          </DM.Content>
        </DM.Portal>
      </DM.Root>
      {shortcuts.map((s) => (
        <RailLink key={s.href} item={s} active={s === current} count={countFor(s)} />
      ))}
    </>
  );
}

export function AdsRail({ groups, pathname, count }: { groups: NavGroup[]; pathname: string; count?: AdsRailCount }) {
  return (
    <ScrollArea.Root type="auto" className="min-h-0 flex-1 overflow-hidden">
      <ScrollArea.Viewport className="h-full w-full">
        <nav aria-label="Menú general" className="flex flex-col gap-2 px-[7px] py-2">
          {groups.map((g, i) => (
            <div
              key={`${g.label}-${i}`}
              role="group"
              aria-label={g.label || undefined}
              className={cn('flex flex-col gap-1', i > 0 && 'border-t border-sidebar-border pt-2')}
            >
              {g.items.map((item) => (
                <RailItem key={item.href} item={item} pathname={pathname} count={count} />
              ))}
            </div>
          ))}
        </nav>
      </ScrollArea.Viewport>
      {/* Superpuesta en el margen de 7 px: no resta ancho a los controles. */}
      <ScrollArea.Scrollbar orientation="vertical" className="flex w-1.5 touch-none select-none p-px">
        <ScrollArea.Thumb className="flex-1 rounded-full bg-muted-foreground/60" />
      </ScrollArea.Scrollbar>
    </ScrollArea.Root>
  );
}
