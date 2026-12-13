'use client';

// Proyecto sin web → web demo (13 dic 2026, diseño §4, paso A). El brief lo arma el código con lo que sabe el proyecto
// (negocio, servicios, zona, búsquedas con volumen y competidores); se copia y se lleva al agente de Desarrollo web desde
// Webs. El SEO no llama al módulo Web (barreras de arquitectura). «Seguir sin web» (admin) deja avanzar el análisis.
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Copy, Globe } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { continueWithoutWebAction } from '@/lib/seo/arranque-actions';

export function WebDemo({ projectId, brief, isAdmin, skipped }: { projectId: string; brief: string; isAdmin: boolean; skipped: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <section className="rounded-xl border bg-card p-4" aria-labelledby="demo-t" data-web-demo>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="demo-t" className="inline-flex items-center gap-2 text-sm font-semibold">
          <Globe className="size-4 text-muted-foreground" aria-hidden />
          Cliente sin web: web demo
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              navigator.clipboard.writeText(brief).then(
                () => setMsg({ ok: true, text: 'Brief copiado.' }),
                () => setMsg({ ok: false, text: 'No se pudo copiar: selecciónalo abajo.' })
              )
            }
          >
            <Copy className="size-3.5" aria-hidden />
            Copiar brief
          </Button>
          {isAdmin && !skipped && (
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await continueWithoutWebAction(projectId);
                  setMsg(r.ok ? { ok: true, text: r.message ?? 'Hecho.' } : { ok: false, text: r.error });
                  router.refresh();
                })
              }
            >
              Seguir sin web
            </Button>
          )}
        </div>
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer text-sm text-muted-foreground">Ver el brief</summary>
        <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs">{brief}</pre>
      </details>
      <Link href="/dashboard/webs" className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline">
        Llevarlo a Webs gestionadas
        <ArrowRight className="size-3.5" aria-hidden />
      </Link>
      {msg && (
        <p role="status" className={msg.ok ? 'mt-2 text-sm text-success' : 'mt-2 text-sm text-destructive'}>
          {msg.text}
        </p>
      )}
    </section>
  );
}
