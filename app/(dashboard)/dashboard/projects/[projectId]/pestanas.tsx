'use client';

// Pestañas del proyecto SEO: si no caben, la activa queda a la vista y salen flechas (como en una cuenta de Google Ads).
import Link from 'next/link';
import type { ReactNode } from 'react';
import { TabRowFrame, useTabRow } from '@/components/ui/tab-row';
import { cn } from '@/lib/utils';

export function Pestanas({ items, activa }: { items: { key: string; label: string; href: string; icon: ReactNode }[]; activa: string }) {
  const { rowRef, activeRef, edges, move, onFocus } = useTabRow(activa);
  return (
    <TabRowFrame edges={edges} onMove={move}>
      <nav ref={rowRef} onFocus={onFocus} aria-label="Secciones del proyecto" className="relative flex gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain border-b">
        {items.map((i) => (
          <Link
            key={i.key}
            ref={i.key === activa ? activeRef : undefined}
            href={i.href}
            aria-current={i.key === activa ? 'page' : undefined}
            className={cn('inline-flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring', i.key === activa ? 'border-brand font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
          >
            {i.icon}
            {i.label}
          </Link>
        ))}
      </nav>
    </TabRowFrame>
  );
}
