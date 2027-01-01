'use client';

// Proyecto → Palabras → Demanda (SEO parte 7, 27 nov 2026): lo que se busca y la web todavía no capta. Ideas de Google Ads
// agrupadas por si ya tienen página o no (plegables), para decidir cuáles seguir; y la intención real de los temas.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, ChevronDown, ChevronRight, Lightbulb, Loader2, RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, Section } from '@/components/ui/page';
import type { DemandView, IdeaView } from '@/lib/seo/demanda/demanda';
import { esParaEstaWebAction, generateIdeasAction, runDemandNowAction, setIdeaStatusAction } from '@/lib/seo/demanda-actions';

const INTENT: Record<string, string> = { local: 'Local (mapa)', transaccional: 'Contratar / comprar', informacional: 'Informarse', mixta: 'Mixta' };
const fmt = (n: number | null) => (n == null ? '—' : n.toLocaleString('es-ES'));
const nBusquedas = (n: number) => `${n} búsqueda${n === 1 ? '' : 's'}`;
type Tema = { key: string; titulo: string | null; url: string | null; motivo: string | null; list: IdeaView[] };
/** Las búsquedas que se responden con la misma página, juntas y por orden de volumen. */
function porTema(list: IdeaView[]): Tema[] {
  const temas = new Map<string, Tema>();
  for (const i of list) {
    const key = i.topicName ?? i.id;
    const t = temas.get(key) ?? { key, titulo: i.topicName, url: i.topicUrl, motivo: i.noEncaja, list: [] };
    t.list.push(i);
    temas.set(key, t);
  }
  const vol = (t: Tema) => t.list.reduce((s, i) => s + (i.volume ?? 0), 0);
  return [...temas.values()].sort((a, b) => vol(b) - vol(a));
}
/** Detrás de dos puntos: minúscula inicial, salvo siglas y marcas, y sin punto final. */
const enFrase = (s: string) => (/^[A-ZÁÉÍÓÚ][a-záéíóú ]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s).replace(/\.$/, '');
const rutaDe = (u: string) => u.replace(/^https?:\/\/[^/]+/, '') || '/';

export function DemandaPanel({ projectId, view, canEdit }: { projectId: string; view: DemandView; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ type: 'ok' | 'error'; text: string; deshacer?: string } | null>(null);
  const [open, setOpen] = useState<string | null>('sin');
  const act = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? (r.message ? { type: 'ok', text: r.message } : null) : { type: 'error', text: r.error });
      router.refresh();
    });

  const descartar = (i: IdeaView) =>
    start(async () => {
      const r = await setIdeaStatusAction(projectId, i.id, 'descartada');
      setMsg(r.ok ? { type: 'ok', text: `«${i.keyword}» descartada.`, deshacer: i.id } : { type: 'error', text: r.error });
      router.refresh();
    });

  const followed = view.ideas.filter((i) => i.status === 'seguida');
  const fresh = view.ideas.filter((i) => i.status === 'nueva');
  const groups: { key: string; title: string; hint: string; list: IdeaView[] }[] = [
    { key: 'sin', title: view.conMapa ? 'Sin página en la web' : 'Búsquedas encontradas', hint: view.conMapa ? 'Ninguna página las responde. Cada tema, una página nueva.' : 'Falta rastrear la web para saber cuáles tienen página.', list: fresh.filter((i) => !i.topicUrl && !i.noEncaja) },
    { key: 'con', title: 'Ya tienen página', hint: 'Se pueden trabajar reforzando esa página.', list: fresh.filter((i) => i.topicUrl && !i.noEncaja) },
    ...(fresh.some((i) => i.noEncaja) ? [{ key: 'no', title: 'No son para esta web', hint: 'Las ha apartado Brain. Si se equivoca, corrígelo.', list: fresh.filter((i) => i.noEncaja) }] : []),
    { key: 'seguidas', title: 'Seguidas en Posiciones', hint: 'Se comprueba su posición cada semana.', list: followed }
  ];
  const intents = Object.entries(view.intents).sort((a, b) => b[1] - a[1]);

  return (
    <Section
      title="Demanda"
      description="Lo que se busca en Google sobre sus servicios o temas. El volumen es de Google Ads."
      actions={
        canEdit ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => runDemandNowAction(projectId))}>
              {pending ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              Volumen e intención
            </Button>
            <Button size="sm" disabled={pending} onClick={() => act(() => generateIdeasAction(projectId))}>
              {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Lightbulb className="size-3.5" />}
              Buscar ideas (≈ 0,09 $)
            </Button>
          </div>
        ) : undefined
      }
    >
      {msg && (
        <p role="status" className={msg.type === 'ok' ? 'mb-2 text-sm text-success' : 'mb-2 text-sm text-destructive'}>
          {msg.text}
          {msg.deshacer && <Button size="sm" variant="link" className="h-8 px-2" disabled={pending} onClick={() => act(() => setIdeaStatusAction(projectId, msg.deshacer!, 'nueva'))}>Deshacer</Button>}
        </p>
      )}
      {view.ordenando && <p role="status" className="mb-2 text-sm text-muted-foreground">Brain las está juntando por temas. Vuelve en un minuto.</p>}
      <dl className="mb-4 grid gap-3 text-sm sm:grid-cols-3">
        <div className="rounded-md border px-3 py-2">
          <dt className="text-muted-foreground">Búsquedas con volumen</dt>
          <dd className="text-lg font-semibold">{fmt(view.volumes)}</dd>
        </div>
        <div className="rounded-md border px-3 py-2">
          <dt className="text-muted-foreground">Temas con intención (SERP real)</dt>
          <dd className="text-lg font-semibold">{fmt(view.serps)}</dd>
        </div>
        <div className="rounded-md border px-3 py-2">
          <dt className="text-muted-foreground">Intención más frecuente</dt>
          <dd className="font-medium">{intents.length ? intents.map(([k, n]) => `${INTENT[k] ?? k} (${n})`).slice(0, 2).join(' · ') : '—'}</dd>
        </div>
      </dl>
      {view.ideas.length ? (
        <div className="flex flex-col gap-2">
          {groups.map((g) => {
            const isOpen = open === g.key;
            const temas = porTema(g.list);
            const vol = g.list.reduce((s, i) => s + (i.volume ?? 0), 0);
            return (
              <div key={g.key} className="rounded-md border">
                <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : g.key)}>
                  {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                  <span className="font-medium">{g.title}</span>
                  <span className="text-muted-foreground">
                    {temas.length < g.list.length ? `${temas.length} tema${temas.length === 1 ? '' : 's'} · ` : ''}{nBusquedas(g.list.length)} · {fmt(vol)} al mes
                  </span>
                </button>
                {isOpen && (
                  <div className="border-t px-3 py-2">
                    <p className="mb-2 text-sm text-muted-foreground">{g.hint}</p>
                    {g.list.length ? (
                      <ul className="divide-y text-sm">
                        {temas.slice(0, 40).map((t) => (
                          <li key={t.key} className="py-2">
                            {(t.titulo || t.url) && (
                              <div className="flex flex-wrap items-center gap-x-3">
                                {t.titulo && <span className="font-medium">{t.titulo}</span>}
                                {t.url && <a href={t.url} target="_blank" rel="noreferrer" className="max-w-72 truncate text-muted-foreground underline underline-offset-2" title={t.url}>{rutaDe(t.url)}</a>}
                                {t.motivo && <span className="text-muted-foreground">Según Brain: {enFrase(t.motivo)}</span>}
                                {t.motivo && canEdit && <Button size="sm" variant="outline" className="ml-auto" disabled={pending} onClick={() => act(() => esParaEstaWebAction(projectId, t.list[0].id))}>Sí es para esta web</Button>}
                              </div>
                            )}
                            <ul className={t.titulo ? 'pl-3' : undefined}>
                              {t.list.map((i) => (
                                <li key={i.id} className="flex flex-wrap items-center gap-x-2">
                                  <span className={`min-w-0 basis-full sm:flex-1 sm:basis-0 ${t.titulo ? '' : 'font-medium'}`}>{i.keyword}</span>
                                  <span className="text-muted-foreground">{fmt(i.volume)}/mes</span>
                                  {i.intent && <Badge tone="outline">{INTENT[i.intent] ?? i.intent}</Badge>}
                                  {canEdit && i.status === 'nueva' && (
                                    <span className="ml-auto flex items-center gap-1 sm:ml-0">
                                      {!i.noEncaja && (
                                        <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => setIdeaStatusAction(projectId, i.id, 'seguida'))}>
                                          <Check className="size-3.5" />
                                          Seguir
                                        </Button>
                                      )}
                                      <Button size="icon" variant="ghost" className="size-8" aria-label={`Descartar «${i.keyword}»`} disabled={pending} onClick={() => descartar(i)}>
                                        <X className="size-3.5" />
                                      </Button>
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-muted-foreground">Nada aquí.</p>
                    )}
                    {temas.length > 40 && <p className="mt-1 text-sm text-muted-foreground">Y {temas.length - 40} temas más, de menos volumen.</p>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Aún no hay ideas. Confirma sus servicios o temas en el Expediente y pulsa «Buscar ideas».</p>
      )}
    </Section>
  );
}
