// Piezas comunes de pantalla (SEO v2, 26 dic 2026): las de Google Ads v2 sin nada de Ads, para que otro departamento se vea igual
// sin importar su módulo. Sin estado: valen en servidor y en cliente. Solo tokens de color de app/globals.css.
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function Pantalla({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mx-auto flex w-full max-w-[1240px] flex-col gap-5 px-4 pt-6 pb-16 lg:px-10 lg:pt-8', className)}>{children}</div>;
}

export function Titulo({ contexto, children, bajada, acciones }: { contexto?: ReactNode; children: ReactNode; bajada?: ReactNode; acciones?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {contexto && <p className="text-sm text-muted-foreground">{contexto}</p>}
        <h1 className="mt-0.5 text-3xl font-bold tracking-tight text-balance">{children}</h1>
        {bajada && <p className="mt-1.5 max-w-3xl text-base text-muted-foreground">{bajada}</p>}
      </div>
      {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
    </header>
  );
}

export type Tono = 'bien' | 'aviso' | 'mal' | 'info' | 'neutro';
const TONO: Record<Tono, string> = { bien: 'bg-success-soft text-success', aviso: 'bg-warning-soft text-warning-strong', mal: 'bg-destructive-soft text-destructive', info: 'bg-info-soft text-info', neutro: 'bg-secondary text-muted-foreground' };
export function Chip({ tono = 'neutro', children }: { tono?: Tono; children: ReactNode }) {
  return <span className={cn('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap', TONO[tono])}>{children}</span>;
}
export function ChipBorde({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center rounded-md border border-input px-1.5 py-px text-xs text-muted-foreground whitespace-nowrap">{children}</span>;
}

/** Superficies del diseño: normal, la que manda (borde naranja) y la de duda o vacío (discontinua). */
export function Caja({ tono = 'normal', className, ...rest }: ComponentProps<'section'> & { tono?: 'normal' | 'foco' | 'duda' }) {
  return <section {...rest} className={cn('rounded-xl border p-5', tono === 'foco' ? 'border-brand bg-card' : tono === 'duda' ? 'border-dashed border-input' : 'bg-card', className)} />;
}
export function TituloSeccion({ children, nota, accion }: { children: ReactNode; nota?: ReactNode; accion?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold">{children}</h2>
        {nota && <p className="text-sm text-muted-foreground">{nota}</p>}
      </div>
      {accion}
    </div>
  );
}

export function Cifra({ etiqueta, valor, nota, tono, href, sinDato }: { etiqueta: string; valor: ReactNode; nota?: ReactNode; tono?: 'bien' | 'mal' | 'neutro'; href?: string; sinDato?: boolean }) {
  const cls = cn('block rounded-xl border bg-card px-4 py-3.5', sinDato && 'border-dashed');
  const body = (
    <>
      <span className="block text-sm text-muted-foreground">{etiqueta}</span>
      <span className={cn('block text-2xl font-bold tabular-nums', sinDato && 'text-muted-foreground')}>{valor}</span>
      {nota && <span className={cn('block text-sm', tono === 'bien' ? 'text-success' : tono === 'mal' ? 'text-destructive' : 'text-muted-foreground')}>{nota}</span>}
    </>
  );
  return href ? <Link href={href} className={cn(cls, 'hover:border-input focus-visible:outline-2 focus-visible:outline-ring')}>{body}</Link> : <div className={cls}>{body}</div>;
}
/** `compacta`: dos columnas también en el móvil. */
export const Cifras = ({ children, compacta }: { children: ReactNode; compacta?: boolean }) => <div className={cn('grid gap-3 xl:grid-cols-4', compacta ? 'grid-cols-2' : 'sm:grid-cols-2')}>{children}</div>;

export function Aviso({ titulo, children }: { titulo: ReactNode; children?: ReactNode }) {
  return (
    <div role="status" className="rounded-xl border border-info/40 bg-info-soft px-4 py-3.5 text-sm">
      <strong className="text-foreground">{titulo}</strong> {children}
    </div>
  );
}

/** R12: vacío (qué significa y qué hacer) y error (es de Brain, no hace falta hacer nada). */
export function Vacio({ titulo, children, accion }: { titulo: string; children?: ReactNode; accion?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-input px-5 py-8 text-center">
      <p className="font-semibold">{titulo}</p>
      {children && <p className="max-w-md text-sm text-muted-foreground">{children}</p>}
      {accion}
    </div>
  );
}
export function Fallo({ que, href }: { que: string; href: string }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-input px-4 py-3 text-sm">
      <span>Brain no ha podido cargar {que}. Es un fallo de Brain, no de la web.</span>
      <Link href={href} className={boton('secundario')}>Reintentar</Link>
    </div>
  );
}

/** Clases de botón y enlace-botón: 44 px (R13). */
export function boton(tipo: 'principal' | 'secundario' | 'borde' = 'secundario', extra?: string): string {
  return cn(
    'inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-4 text-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
    tipo === 'principal' ? 'bg-brand text-brand-foreground hover:bg-brand/90' : tipo === 'secundario' ? 'bg-secondary text-foreground hover:bg-input' : 'border border-input hover:bg-secondary',
    extra
  );
}

/** Tabla del diseño: cabecera tenue, filas aireadas y desplazamiento propio en pantallas estrechas. */
export function Tabla({ etiqueta, columnas, children, minimo = 'min-w-[860px]' }: { etiqueta: string; columnas: { texto: string; derecha?: boolean; ancho?: string }[]; children: ReactNode; minimo?: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border" role="region" aria-label={etiqueta} tabIndex={0}>
      <table className={cn('w-full text-sm [&_td]:px-3.5 [&_td]:py-3 [&_td]:align-top [&_tbody_th]:px-3.5 [&_tbody_th]:py-3 [&_tbody_th]:text-left [&_tbody_th]:align-top [&_tbody_tr:not(:last-child)]:border-b', minimo)}>
        <thead className="border-b bg-card text-muted-foreground">
          <tr>{columnas.map((c) => <th key={c.texto} scope="col" className={cn('px-3.5 py-3 font-medium', c.derecha ? 'text-right' : 'text-left', c.ancho)}>{c.texto}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Vistas de una pantalla: enlaces normales (se comparten y «atrás» funciona). */
export function Vistas({ etiqueta, activa, items }: { etiqueta: string; activa: string; items: { key: string; label: string; href: string; n?: number | null }[] }) {
  return (
    <nav aria-label={etiqueta} className="flex w-fit max-w-full flex-wrap gap-1 rounded-xl border bg-card p-1">
      {items.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === activa ? 'true' : undefined} className={cn('inline-flex min-h-11 items-center rounded-lg px-3.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring', i.key === activa ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:bg-secondary')}>
          {i.label}
          {i.n != null && i.n > 0 && <span className="ml-1.5 tabular-nums">· {i.n}</span>}
        </Link>
      ))}
    </nav>
  );
}

/** Etiqueta de datos inventados: siempre a la vista en la cuenta DEMO. */
export function EtiquetaDemo() {
  return <span className="inline-flex items-center rounded-md border border-dashed border-input px-2 py-0.5 text-xs font-semibold text-muted-foreground">DEMO · datos inventados</span>;
}
