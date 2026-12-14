'use client';

// «Ahora», el punto focal del Resumen SEO (13 dic 2026, diseño §3.3): de 1 a 3 líneas calculadas por reglas
// (lib/seo/metodologia/rules.ts → nowLines), cada una con su enlace o botón. Sin IA.
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Check, Hand, Info, Play, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { NowLine } from '@/lib/seo/metodologia/rules';
import { startAnalysisAction } from '@/lib/seo/arranque-actions';

const TONE = {
  accion: { icon: Hand, cls: 'text-warning-strong' },
  grave: { icon: TriangleAlert, cls: 'text-destructive' },
  info: { icon: Info, cls: 'text-muted-foreground' }
} as const;

export function Ahora({ projectId, lines, canEdit }: { projectId: string; lines: NowLine[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const nothing = lines.length === 1 && lines[0].key === 'nada';

  return (
    <section className="flex flex-col rounded-xl border bg-card p-4" aria-labelledby="ahora-t" data-ahora>
      <h2 id="ahora-t" className="text-sm font-semibold">
        Ahora
      </h2>
      {nothing ? (
        <p className="mt-3 inline-flex items-center gap-2 text-sm text-muted-foreground">
          <Check className="size-4 text-success" aria-hidden />
          Nada pendiente
        </p>
      ) : (
        <ul className="mt-2 flex flex-col divide-y">
          {lines.map((l) => {
            const t = TONE[l.tone];
            const Icon = t.icon;
            return (
              <li key={l.key} className="flex items-center gap-3 py-2.5 text-sm">
                <Icon className={cn('size-4 shrink-0', t.cls)} aria-hidden />
                <span className="min-w-0 flex-1">{l.text}</span>
                {l.action === 'empezar' ? (
                  canEdit ? (
                    <Button
                      size="sm"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const r = await startAnalysisAction(projectId);
                          setMsg(r.ok ? null : r.error);
                          router.refresh();
                        })
                      }
                    >
                      <Play className="size-3.5" aria-hidden />
                      Empezar análisis
                    </Button>
                  ) : null
                ) : l.href && (canEdit || !(l.href.endsWith('/edit') || l.href.startsWith('/dashboard/clientes/'))) ? ( // Editar proyecto y la ficha del cliente piden permiso de edición
                  <Link href={l.href} className="inline-flex shrink-0 items-center gap-1 text-brand hover:underline" aria-label={`${l.href.startsWith('/dashboard/clientes/') ? 'Revisar accesos' : l.href.endsWith('/edit') ? 'Editar proyecto' : 'Abrir'}: ${l.text}`}>
                    {l.href.startsWith('/dashboard/clientes/') ? 'Revisar accesos' : l.href.endsWith('/edit') ? 'Editar proyecto' : 'Abrir'}
                    <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {msg && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {msg}
        </p>
      )}
    </section>
  );
}
