'use client';

import { Suspense, useCallback, useEffect, useLayoutEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import useSWR, { mutate } from 'swr';
import { Dialog as DialogPrimitive, DropdownMenu as DM } from 'radix-ui';
import {
  BookOpen,
  CircleHelp,
  Compass,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Plus,
  Search,
  Sun,
  X
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { signOut } from '@/app/(login)/actions';
import type { SafeUser } from '@/lib/db/queries';
import { ACCOUNT_LINKS, breadcrumbs, isActive, visibleActions, visibleNav, type NavItem } from './nav';
import { NavScroll, type ParaTiCount, type SectionCounts } from './nav-list';
import { SIDEBAR_SCRIPT, useSidebar } from './sidebar-state';
import { CommandPalette } from './command-palette';
import { useCrumbState } from './crumb-label';
import { useRoles } from './use-roles';
import { GuideProvider, useGuide } from '@/components/guia/guide';

const fetcher = (url: string) => fetch(url).then((r) => r.json());

// --- Tema ---------------------------------------------------------------------

type Theme = 'light' | 'dark' | 'system';

const readTheme = (): Theme => {
  try {
    const t = localStorage.getItem('theme');
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system'; // sin almacenamiento: tema del sistema
  }
};
const applyTheme = (t: Theme) => {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
};

export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setThemeState] = useState<Theme>('system');
  useEffect(() => setThemeState(readTheme()), []);
  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    try {
      if (t === 'system') localStorage.removeItem('theme');
      else localStorage.setItem('theme', t);
    } catch {
      /* sin almacenamiento */
    }
    applyTheme(t);
  }, []);
  return [theme, setTheme];
}

// --- Marca ----------------------------------------------------------------------

function Logo({ collapsed, touch }: { collapsed?: boolean; touch?: boolean }) {
  return (
    <Link
      href="/dashboard"
      className={cn('group flex items-center gap-2.5 px-1', touch && 'min-h-11')}
      aria-label="Kijutech, inicio"
    >
      <span className="relative grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand to-[oklch(0.6_0.2_25)] text-brand-foreground shadow-sm ring-1 ring-black/5">
        <span className="text-[15px] font-bold tracking-tight">K</span>
      </span>
      {!collapsed && (
        <span data-abierta className="flex flex-col leading-none">
          <span className="text-[15px] font-semibold tracking-tight">Kijutech</span>
          <span className="text-[11px] text-muted-foreground">Centro de operaciones</span>
        </span>
      )}
    </Link>
  );
}

// --- Contadores de la columna --------------------------------------------------

// Número de Para ti (solo admin): se refresca cada minuto. Rojo si hay algo urgente.
function useParaTiCount(enabled: boolean): ParaTiCount {
  const { data } = useSWR<ParaTiCount>(enabled ? '/api/para-ti' : null, fetcher, { refreshInterval: 60_000 });
  return data ?? { count: 0, urgent: 0 };
}

const countsFetcher = async (url: string): Promise<Record<string, unknown>> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error('contadores');
  return r.json();
};

/** Contadores del espacio en el que estás (null fuera): cada 5 minutos y al cambiar de pantalla. */
function useSectionCounts(url: string | null): SectionCounts {
  // Al entrar en el espacio y cada 5 minutos. Tras una acción los vuelve a pedir el propio módulo (mutate de esta clave), no cada clic.
  const { data, error } = useSWR(url, countsFetcher, { refreshInterval: 300_000, dedupingInterval: 10_000 });
  return { data, error: Boolean(error) };
}

/** Lee los parámetros de la dirección aparte: useSearchParams exige Suspense y así la columna no se vuelve a montar. */
function SearchReader({ onChange }: { onChange: (search: string) => void }) {
  const search = useSearchParams()?.toString() ?? '';
  useEffect(() => onChange(search), [search, onChange]);
  return null;
}

// --- Botón «＋ Nuevo» ------------------------------------------------------------

function NewMenu({ actions, collapsed, touch, onNavigate }: { actions: NavItem[]; collapsed?: boolean; touch?: boolean; onNavigate?: () => void }) {
  if (actions.length === 0) return null;
  return (
    <DM.Root>
      <DM.Trigger
        className={cn(
          'flex h-9 w-full items-center gap-2 rounded-lg bg-brand px-2.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-brand/90 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          collapsed && 'justify-center px-0',
          touch && 'h-11'
        )}
        aria-label="Crear algo nuevo"
        data-testid="nuevo-menu"
        data-tour="nuevo"
      >
        <Plus className="size-4 shrink-0" aria-hidden />
        {!collapsed && <span data-abierta>Nuevo</span>}
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          side={collapsed ? 'right' : 'bottom'}
          align="start"
          sideOffset={6}
          className="z-50 min-w-56 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          {actions.map((a) => (
            <DM.Item key={a.href} asChild>
              <Link
                href={a.href}
                onClick={onNavigate}
                className={cn('flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent', touch && 'min-h-11')}
              >
                <a.icon className="size-4 text-muted-foreground" aria-hidden />
                {a.label}
              </Link>
            </DM.Item>
          ))}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

// --- Menú de usuario ---------------------------------------------------------

function UserMenu({ collapsed, touch }: { collapsed?: boolean; touch?: boolean }) {
  const { data: user } = useSWR<SafeUser | null>('/api/user', fetcher);
  const router = useRouter();
  const [theme, setTheme] = useTheme();
  const name = user?.name || user?.email?.split('@')[0] || '';
  const initials = (name || '?')
    .split(/[\s.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join('');

  async function handleSignOut() {
    await signOut();
    mutate('/api/user');
    router.push('/sign-in');
  }

  return (
    <DM.Root>
      <DM.Trigger
        aria-label={collapsed ? 'Menú de usuario' : undefined}
        className={cn(
          'flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-sidebar-accent outline-none focus-visible:ring-2 focus-visible:ring-ring',
          collapsed && 'justify-center',
          touch && 'min-h-11'
        )}
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-muted to-secondary text-xs font-semibold text-foreground ring-1 ring-border">
          {initials}
        </span>
        {!collapsed && (
          <span data-abierta className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium">{name}</span>
            <span className="truncate text-xs text-muted-foreground">{user?.email}</span>
          </span>
        )}
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          side="top"
          align="start"
          sideOffset={8}
          className="z-50 min-w-60 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <div className="px-2 py-1.5 text-xs text-muted-foreground">Tema</div>
          <div className="mb-1 grid grid-cols-3 gap-1 px-1">
            {(
              [
                ['light', Sun, 'Claro'],
                ['dark', Moon, 'Oscuro'],
                ['system', Monitor, 'Sistema']
              ] as const
            ).map(([value, Icon, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setTheme(value)}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-[11px] transition-colors hover:bg-accent',
                  theme === value ? 'border-brand/60 bg-brand-soft text-foreground' : 'border-transparent text-muted-foreground'
                )}
              >
                <Icon className="size-4" />
                {label}
              </button>
            ))}
          </div>
          <DM.Separator className="my-1 h-px bg-border" />
          {ACCOUNT_LINKS.map((l) => (
            <DM.Item key={l.href} asChild>
              <Link
                href={l.href}
                className={cn('flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent', touch && 'min-h-11')}
              >
                <l.icon className="size-4 text-muted-foreground" aria-hidden />
                {l.label}
              </Link>
            </DM.Item>
          ))}
          <DM.Item
            onSelect={() => void handleSignOut()}
            className={cn('flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-destructive outline-none data-[highlighted]:bg-destructive-soft', touch && 'min-h-11')}
          >
            <LogOut className="size-4" />
            Cerrar sesión
          </DM.Item>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

// --- Migas ---------------------------------------------------------------------

function Breadcrumbs({ pathname }: { pathname: string }) {
  const named = useCrumbState(pathname);
  const crumbs = breadcrumbs(pathname, named).map((c, i, all) => (named && !named.account && i === all.length - 1 ? { ...c, label: named.label } : c));
  return (
    <ol className="flex min-w-0 items-center gap-1 text-sm" aria-label="Estás aquí">
      {crumbs.map((c, i) => {
        const last = i === crumbs.length - 1;
        return (
          <li key={`${c.href}-${i}`} className={cn('flex min-w-0 items-center gap-1', !last && 'hidden sm:flex')}>
            {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden />}
            {last ? (
              <span className="truncate font-medium text-foreground" aria-current="page">
                {named?.account && named.label !== c.label ? (
                  <><span className="sm:hidden">{named.label}</span><span className="hidden sm:inline">{c.label}</span></>
                ) : c.label}
              </span>
            ) : (
              <Link href={c.href} className="truncate text-muted-foreground transition-colors hover:text-foreground">
                {c.label}
              </Link>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// --- Ayuda (siempre a mano) --------------------------------------------------------

function HelpMenu({ pageLabel, onSearch }: { pageLabel: string; onSearch: () => void }) {
  const { start } = useGuide();
  const item = 'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent max-md:min-h-11';
  return (
    <DM.Root>
      <DM.Trigger
        data-tour="ayuda"
        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:min-w-11"
        aria-label="Ayuda"
      >
        <CircleHelp className="size-[18px]" aria-hidden />
        <span className="hidden sm:inline">Ayuda</span>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={6} className="z-50 min-w-64 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg">
          <DM.Item className={item} onSelect={() => start()}>
            <Compass className="size-4 text-muted-foreground" aria-hidden />
            Ver la guía de la herramienta
          </DM.Item>
          <DM.Item asChild>
            <Link href={`/dashboard/conocimiento?q=${encodeURIComponent(pageLabel)}`} className={item}>
              <BookOpen className="size-4 text-muted-foreground" aria-hidden />
              Ayuda sobre «{pageLabel}»
            </Link>
          </DM.Item>
          <DM.Item asChild>
            <Link href="/dashboard/ayuda" className={item}>
              <CircleHelp className="size-4 text-muted-foreground" aria-hidden />
              Glosario: qué significa cada cosa
            </Link>
          </DM.Item>
          <DM.Separator className="my-1 h-px bg-border" />
          <DM.Item className={item} onSelect={() => onSearch()}>
            <Search className="size-4 text-muted-foreground" aria-hidden />
            <span className="flex-1">Buscar en la herramienta</span>
            <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px]">Ctrl K</kbd>
          </DM.Item>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

// --- Armazón ---------------------------------------------------------------------

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const roles = useRoles();
  const groups = visibleNav(roles);
  const actions = visibleActions(roles);
  const paraTi = useParaTiCount(roles.isAdmin);
  const { collapsed, toggle } = useSidebar();
  // app/layout.tsx ya lo pone antes de pintar, pero si la página se repinta entera (una dirección que no existe) se pierde la marca.
  useLayoutEffect(() => applyTheme(readTheme()), []);
  const [search, setSearch] = useState('');
  const here = groups.flatMap((g) => g.items).find((i) => i.countsUrl && isActive(i, pathname));
  const counts = useSectionCounts(here?.countsUrl ?? null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // ⌘K / Ctrl+K abre la paleta desde cualquier pantalla.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const crumbs = breadcrumbs(pathname);
  const pageLabel = crumbs.length ? crumbs[crumbs.length - 1].label : 'Inicio';

  return (
    <GuideProvider isAdmin={roles.isAdmin}>
    <div id="app-root" className="flex min-h-[100dvh] w-full bg-background">
      <Suspense fallback={null}>
        <SearchReader onChange={setSearch} />
      </Suspense>
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-lg focus:ring-2 focus:ring-ring"
      >
        Saltar al contenido
      </a>
      {/* La única columna izquierda (escritorio): igual en todas las secciones, siempre con su botón de abrir y contraer. */}
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_SCRIPT }} />
      <aside
        data-columna
        className={cn(
          'sticky top-0 hidden h-[100dvh] shrink-0 flex-col overflow-hidden border-r border-sidebar-border bg-sidebar transition-[width] duration-200 ease-out md:flex',
          collapsed ? 'w-[68px]' : 'w-64'
        )}
      >
        <div className={cn('flex h-16 items-center px-4', collapsed && 'justify-center px-0')}>
          <Logo collapsed={collapsed} />
        </div>
        <div className="px-3 pb-3">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className={cn(
              'flex h-9 w-full items-center gap-2 rounded-lg border bg-card px-2.5 text-sm text-muted-foreground shadow-xs transition-colors hover:border-foreground/20 hover:text-foreground',
              collapsed && 'justify-center px-0'
            )}
            aria-label="Buscar (Ctrl+K)"
            data-tour="buscar"
          >
            <Search className="size-4 shrink-0" />
            {!collapsed && (
              <>
                <span data-abierta className="flex-1 text-left">Buscar…</span>
                <kbd data-abierta className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px]">Ctrl K</kbd>
              </>
            )}
          </button>
          <div className="mt-2">
            <NewMenu actions={actions} collapsed={collapsed} />
          </div>
        </div>
        <NavScroll groups={groups} pathname={pathname} search={search} collapsed={collapsed} paraTi={paraTi} counts={counts} />
        <div className="flex flex-col gap-1 border-t border-sidebar-border p-3">
          <UserMenu collapsed={collapsed} />
          <button
            type="button"
            onClick={toggle}
            title={collapsed ? 'Expandir menú' : undefined}
            className="flex h-8 items-center justify-center gap-2 rounded-lg text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
            aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}
          >
            {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
            {!collapsed && <span data-abierta>Contraer</span>}
          </button>
        </div>
      </aside>

      {/* Menú móvil */}
      <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in-0 md:hidden" />
          <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 flex w-72 flex-col bg-sidebar shadow-lg data-[state=open]:animate-in data-[state=open]:slide-in-from-left md:hidden">
            <DialogPrimitive.Title className="sr-only">Menú</DialogPrimitive.Title>
            <div className="flex h-16 items-center justify-between px-4">
              <Logo touch />
              <DialogPrimitive.Close className="grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-sidebar-accent" aria-label="Cerrar menú">
                <X className="size-5" />
              </DialogPrimitive.Close>
            </div>
            <div className="px-3 pb-2">
              <NewMenu actions={actions} touch onNavigate={() => setMobileOpen(false)} />
            </div>
            <NavScroll groups={groups} pathname={pathname} search={search} touch onNavigate={() => setMobileOpen(false)} paraTi={paraTi} counts={counts} />
            <div className="border-t border-sidebar-border p-3">
              <UserMenu touch />
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Barra superior */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur-md supports-[backdrop-filter]:bg-background/70 lg:px-8">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="-ml-1 grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-accent md:hidden"
            aria-label="Abrir menú"
          >
            <Menu className="size-5" />
          </button>
          <Breadcrumbs pathname={pathname} />
          <div className="ml-auto flex items-center gap-1">
            <HelpMenu pageLabel={pageLabel} onSearch={() => setPaletteOpen(true)} />
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-accent md:hidden"
              aria-label="Buscar"
            >
              <Search className="size-5" />
            </button>
          </div>
        </header>

        <main id="contenido" tabIndex={-1} className="flex-1 animate-fade-up focus:outline-none">{children}</main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} groups={groups} roles={roles} />
    </div>
    </GuideProvider>
  );
}
