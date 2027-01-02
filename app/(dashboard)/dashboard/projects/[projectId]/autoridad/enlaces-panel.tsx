'use client';

// Proyecto → Autoridad: webs que pueden enlazar al cliente (2 ene 2027). Brain las mira, escribe el mensaje y comprueba si el
// enlace aparece. Lo envía siempre una persona.
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy, ExternalLink, Loader2, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge, Section } from '@/components/ui/page';
import { anadirWebAction, buscarWebsAction, pasoWebAction } from '@/lib/seo/enlaces/actions';
import type { EnlaceVista } from '@/lib/seo/enlaces/enlaces';

type Aviso = { ok: boolean; text: string };
type Res = { ok: true; message?: string } | { ok: false; error: string };
const ESTADO: Record<string, { label: string; tone: 'info' | 'success' | 'warning' | 'neutral' | 'danger' }> = {
  mirando: { label: 'Brain la está mirando', tone: 'info' },
  lista: { label: 'Mensaje listo', tone: 'warning' },
  enviada: { label: 'Enviado', tone: 'info' },
  conseguida: { label: 'Ya enlaza', tone: 'success' },
  perdida: { label: 'Ha quitado el enlace', tone: 'danger' },
  descartada: { label: 'Descartada', tone: 'neutral' }
};
const DE: Record<string, string> = { competencia: 'Enlaza a la competencia', ia: 'La citan los asistentes de IA', mano: 'Añadida a mano' };
const ruta = (u: string) => (URL.canParse(u) ? decodeURI(new URL(u).pathname) : u);
const dia = (s: string) => new Date(s).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });

function Copiar({ texto, variante, children }: { texto: string; variante?: 'outline'; children: string }) {
  const [como, setComo] = useState<'nada' | 'si' | 'no'>('nada');
  useEffect(() => {
    if (como !== 'si') return;
    const t = setTimeout(() => setComo('nada'), 4000);
    return () => clearTimeout(t);
  }, [como]);
  return (
    <>
      <Button type="button" size="sm" variant={variante} onClick={async () => { try { await navigator.clipboard.writeText(texto); setComo('si'); } catch { setComo('no'); } }}>
        {como === 'si' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        {children}
      </Button>
      <span role="status" className="text-sm text-muted-foreground empty:hidden">{como === 'si' ? 'Copiado.' : como === 'no' ? 'No se ha podido copiar. Selecciona el texto.' : ''}</span>
    </>
  );
}
function Fuera({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
      {children}
      <ExternalLink aria-hidden className="size-3" />
      <span className="sr-only">(pestaña nueva)</span>
    </a>
  );
}

function Web({ t, aviso, canEdit, pending, paso }: { t: EnlaceVista; aviso: Aviso | null; canEdit: boolean; pending: boolean; paso: (p: Parameters<typeof pasoWebAction>[2], donde?: string) => void }) {
  const [donde, setDonde] = useState('');
  const e = ESTADO[t.status] ?? ESTADO.descartada;
  const boton = (p: Parameters<typeof pasoWebAction>[2], label: string, variant: 'outline' | 'ghost' = 'outline') => (
    <Button size="sm" variant={variant} disabled={pending} onClick={() => paso(p)}>{label}</Button>
  );
  return (
    <li className="flex flex-col gap-2 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{t.domain}</h3>
        <Badge tone={e.tone}>{e.label}</Badge>
        {t.nofollow && t.status === 'conseguida' && <Badge tone="neutral">No cuenta para Google</Badge>}
        <span className="text-sm text-muted-foreground">{DE[t.origin]}</span>
      </div>
      {t.reason && <p className="text-sm">{t.reason}</p>}
      {t.status === 'conseguida' && t.foundUrl && <p className="text-sm"><Fuera href={t.foundUrl}>Ver dónde enlaza</Fuera></p>}
      {t.status === 'lista' && t.draft && (
        <>
          <p className="text-sm text-muted-foreground">Página que se pide enlazar: {t.ourUrl ? ruta(t.ourUrl) : 'la portada'}</p>
          <div className="rounded-md bg-muted/50 p-3 text-sm">
            <p className="font-medium">{t.draft.asunto}</p>
            <p className="mt-2 whitespace-pre-line break-words">{t.draft.texto}</p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <Copiar texto={t.draft.asunto} variante="outline">Copiar asunto</Copiar>
              <Copiar texto={t.draft.texto}>Copiar mensaje</Copiar>
              {boton('enviada', 'Ya lo he enviado')}
              {boton('descartar', 'Descartar', 'ghost')}
              <span className="text-sm"><Fuera href={t.contactUrl ?? t.theirUrl}>{t.contactUrl ? 'Su página de contacto' : 'Abrir la página que leyó Brain'}</Fuera></span>
            </div>
          )}
        </>
      )}
      {t.status === 'enviada' && (
        <>
          {t.enviadaEl && <p className="text-sm text-muted-foreground">Enviado el {dia(t.enviadaEl)}</p>}
          {t.recordatorio && canEdit && (
            <div className="flex flex-col items-start gap-2 rounded-md bg-muted/50 p-3 text-sm">
              <p className="font-medium">Toca recordárselo, una sola vez</p>
              <p className="whitespace-pre-line break-words">{t.recordatorio}</p>
              <div className="flex flex-wrap items-center gap-2"><Copiar texto={t.recordatorio}>Copiar recordatorio</Copiar>{boton('recordada', 'Ya lo he recordado')}</div>
            </div>
          )}
          {canEdit && (
            <form className="flex flex-wrap items-end gap-2" onSubmit={(ev) => { ev.preventDefault(); paso('comprobar', donde); }}>
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm sm:max-w-sm">
                ¿En qué página lo han puesto? (opcional)
                <Input value={donde} onChange={(ev) => setDonde(ev.target.value)} placeholder={`https://${t.domain}/…`} inputMode="url" maxLength={2000} />
              </label>
              <Button type="submit" size="sm" variant="outline" disabled={pending}>Comprobar ahora</Button>
              {boton('descartar', 'Descartar', 'ghost')}
            </form>
          )}
        </>
      )}
      {canEdit && t.status === 'mirando' && <div>{boton('descartar', 'Descartar', 'ghost')}</div>}
      {canEdit && (t.status === 'perdida' || (t.status === 'descartada' && !t.enviadaEl)) && <div>{boton('repetir', t.status === 'perdida' ? 'Preparar otro mensaje' : 'Mirarla otra vez')}</div>}
      <p role="status" className={`text-sm empty:hidden ${aviso?.ok ? 'text-success' : 'text-destructive'}`}>{aviso?.text}</p>
    </li>
  );
}

export function EnlacesPanel({ projectId, webs, canEdit }: { projectId: string; webs: EnlaceVista[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<(Aviso & { id: string }) | null>(null);
  const [url, setUrl] = useState('');
  const [relacion, setRelacion] = useState('');
  const [buscando, setBuscando] = useState(false);
  const mirando = webs.some((w) => w.status === 'mirando');
  useEffect(() => {
    if (!mirando) return;
    const t = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [mirando, router]);
  const act = (id: string, fn: () => Promise<Res>, bien?: () => void) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? (r.message ? { id, ok: true, text: r.message } : null) : { id, ok: false, text: r.error });
      if (r.ok) bien?.();
      setBuscando(false);
      router.refresh();
    });
  const orden = ['lista', 'enviada', 'perdida', 'mirando', 'conseguida'];
  const vivas = webs.filter((w) => w.status !== 'descartada').sort((a, b) => Number(Boolean(b.recordatorio)) - Number(Boolean(a.recordatorio)) || orden.indexOf(a.status) - orden.indexOf(b.status));
  const fuera = webs.filter((w) => w.status === 'descartada');
  const fila = (t: EnlaceVista) => <Web key={t.id} t={t} canEdit={canEdit} aviso={msg?.id === t.id ? msg : null} pending={pending} paso={(p, donde) => act(t.id, () => pasoWebAction(projectId, t.id, p, donde))} />;

  return (
    <Section
      title="Webs que pueden enlazar"
      description="Brain elige pocas, escribe el mensaje y comprueba si el enlace aparece. Lo envías tú, desde tu correo."
      actions={canEdit ? <Button size="sm" className="max-sm:h-11" disabled={pending} onClick={() => { setBuscando(true); act('', () => buscarWebsAction(projectId)); }}>{pending && buscando ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}Buscar webs</Button> : undefined}
    >
      <div className="flex flex-col gap-4 max-sm:[&_button]:min-h-11">
        <p role="status" className={`text-sm empty:hidden ${msg?.ok ? 'text-success' : 'text-destructive'}`}>{msg?.id === '' ? msg.text : ''}</p>
        {canEdit && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act('', () => anadirWebAction(projectId, url, relacion), () => { setUrl(''); setRelacion(''); }); }}>
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm sm:max-w-xs">
              Web que puede enlazar
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="gremiodepintores.es" inputMode="url" maxLength={2000} />
            </label>
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm sm:max-w-xs">
              Qué relación hay (opcional)
              <Input value={relacion} onChange={(e) => setRelacion(e.target.value)} placeholder="Es su proveedor de pintura" maxLength={300} />
            </label>
            <Button type="submit" size="sm" variant="outline" disabled={pending || !url.trim()}><Plus className="size-3.5" />Añadir</Button>
          </form>
        )}
        {vivas.length ? <ul className="flex flex-col gap-3">{vivas.map(fila)}</ul> : <p className="text-sm text-muted-foreground">Aún no hay ninguna en marcha.</p>}
        {fuera.length > 0 && (
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm">Descartadas ({fuera.length})</summary>
            <ul className="mt-3 flex flex-col gap-3">{fuera.map(fila)}</ul>
          </details>
        )}
      </div>
    </Section>
  );
}
