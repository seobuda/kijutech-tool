'use client';

// Vista de Webs gestionadas (11 dic 2026). Regla de UX mínima: crear, editar, eliminar con confirmación, estado vacío,
// cambiar de estado (crear/reanudar, comprobar), guardar sin aplicar (simular antes de aplicar) y mensajes tras cada paso.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, ExternalLink, Globe, KeyRound, Mail, Pencil, Plus, RefreshCw, RotateCcw, Search, Settings2, Trash2, Wand2 } from 'lucide-react';
import { Badge, EmptyState, Section } from '@/components/ui/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  applyPatchAction,
  checkWebSiteAction,
  createWebSiteAction,
  deleteWebSiteAction,
  deleteWebTokenAction,
  listBackupsAction,
  previewPatchAction,
  probarCorreoAction,
  provisionWebSiteAction,
  readPageSchemaAction,
  restoreBackupAction,
  revisarWebAction,
  rotateConnectorAction,
  saveWebSettingsAction,
  saveWebTokenAction,
  testConnectorAction,
  testWebTokenAction,
  updateWebSiteAction
} from '@/lib/web/actions';

export type SiteRow = {
  id: string;
  name: string;
  kind: 'astro' | 'wordpress';
  ownership: 'propia' | 'cliente';
  domain: string;
  status: string;
  clientId: string | null;
  clientName: string | null;
  notes: string;
  repo: string | null;
  hasConnector: boolean;
  correo: { puede: boolean; estado: { tono: 'success' | 'danger' | 'neutral'; texto: string } | null };
  connectorKeyId: string | null;
  lastError: string | null;
  humanTasks: { title: string; steps: string[] }[];
  urls: { site: string; keystatic: string; repo: string | null } | null;
  brief: { tagline: string; email: string; heroTitle: string; heroText: string };
  operations: { id: string; kind: string; status: string; summary: string; by: string; at: string }[];
};
type Settings = { enabled: boolean; mode: string; githubOwner: string; templateRepo: string; cloudflareAccountId: string };
type Credential = { provider: 'github' | 'cloudflare'; hint: string; status: string; lastError: string | null; lastOkAt: string | null };
type Msg = { tone: 'ok' | 'error'; text: string } | null;

const STATUS_TONE: Record<string, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = { borrador: 'neutral', creando: 'info', desplegando: 'info', activa: 'success', error: 'danger', pausada: 'warning' };
const selectCls = 'h-9 w-full rounded-md border bg-background px-3 text-sm';

function Notice({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" className={`whitespace-pre-line rounded-md px-3 py-2 text-sm ${msg.tone === 'ok' ? 'bg-success-soft text-success' : 'bg-destructive-soft text-destructive'}`}>
      {msg.text}
    </p>
  );
}

export function WebsView({ isAdmin, settings, credentials, clients, sites }: { isAdmin: boolean; settings: Settings; credentials: Credential[]; clients: { id: string; name: string }[]; sites: SiteRow[] }) {
  const [editing, setEditing] = useState<SiteRow | 'new' | null>(null);
  return (
    <div className="space-y-6">
      {!settings.enabled && (
        <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning-strong">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          El módulo está apagado: el agente no ofrece sus herramientas. {isAdmin ? 'Enciéndelo en Ajustes (abajo).' : 'Lo enciende un administrador.'} Desde aquí se puede registrar y probar igualmente.
        </p>
      )}
      {settings.mode !== 'real' && <p className="text-sm text-muted-foreground">Modo <b>simulado</b>: GitHub, Cloudflare y WordPress son un simulador; no se crea ni se cambia nada real.</p>}

      <Section
        title={`Webs (${sites.length})`}
        description="Astro: se crean desde la plantilla. WordPress: se editan con el plugin Kijutech Connector."
        actions={
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus /> Nueva web
          </Button>
        }
      >
        {sites.length === 0 ? (
          <EmptyState
            icon={Globe}
            title="Aún no hay webs"
            description="Registra una web Astro nueva (se crea con la plantilla) o una web WordPress que tenga instalado el conector. También se pueden pedir por Telegram al agente."
            action={
              <Button onClick={() => setEditing('new')}>
                <Plus /> Nueva web
              </Button>
            }
          />
        ) : (
          <div className="space-y-4">
            {sites.map((s) => (
              <SiteCard key={s.id} site={s} isAdmin={isAdmin} onEdit={() => setEditing(s)} />
            ))}
          </div>
        )}
      </Section>

      {isAdmin && <SettingsPanel settings={settings} credentials={credentials} />}

      <SiteDialog key={editing === 'new' ? 'new' : (editing?.id ?? 'none')} site={editing} clients={clients} onClose={() => setEditing(null)} />
    </div>
  );
}

function SiteDialog({ site, clients, onClose }: { site: SiteRow | 'new' | null; clients: { id: string; name: string }[]; onClose: () => void }) {
  const router = useRouter();
  const isNew = site === 'new';
  const cur = site && site !== 'new' ? site : null;
  const [form, setForm] = useState({
    name: cur?.name ?? '',
    kind: cur?.kind ?? 'astro',
    ownership: cur?.ownership ?? 'cliente',
    domain: cur?.domain ?? '',
    clientId: cur?.clientId ?? '',
    notes: cur?.notes ?? '',
    ...(cur?.brief ?? { tagline: '', email: '', heroTitle: '', heroText: '' })
  });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  const locked = Boolean(cur?.repo);
  const save = () =>
    start(async () => {
      const input = { name: form.name, kind: form.kind, ownership: form.ownership, domain: form.domain, clientId: form.ownership === 'cliente' ? form.clientId || null : null, notes: form.notes, brief: { tagline: form.tagline, email: form.email, heroTitle: form.heroTitle, heroText: form.heroText } };
      const r = isNew ? await createWebSiteAction(input) : await updateWebSiteAction(cur!.id, input);
      if (!r.ok) return setMsg({ tone: 'error', text: r.error });
      router.refresh();
      onClose();
    });
  return (
    <Dialog open={site !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isNew ? 'Nueva web' : `Editar ${cur?.name}`}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Los campos con * son obligatorios. Registrar no crea nada todavía: la web Astro se crea después con «Crear la web».</p>
          <div className="space-y-1">
            <Label htmlFor="w-name">Nombre *</Label>
            <Input id="w-name" value={form.name} onChange={set('name')} placeholder="Fisioterapia Sabadell" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="w-kind">Tipo *</Label>
              <select id="w-kind" className={selectCls} value={form.kind} onChange={set('kind')} disabled={locked}>
                <option value="astro">Astro nueva (plantilla)</option>
                <option value="wordpress">WordPress (conector)</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="w-own">De quién es *</Label>
              <select id="w-own" className={selectCls} value={form.ownership} onChange={set('ownership')}>
                <option value="propia">Propia de la agencia</option>
                <option value="cliente">De un cliente</option>
              </select>
            </div>
          </div>
          {form.ownership === 'cliente' && (
            <div className="space-y-1">
              <Label htmlFor="w-client">Cliente *</Label>
              <select id="w-client" className={selectCls} value={form.clientId} onChange={set('clientId')}>
                <option value="">— Elige el cliente —</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="w-domain">Dominio *</Label>
            <Input id="w-domain" value={form.domain} onChange={set('domain')} placeholder="fisio.kijutech.com" disabled={locked} />
            {locked && <p className="text-xs text-muted-foreground">El dominio de una web ya creada no se cambia desde aquí.</p>}
          </div>
          {form.kind === 'astro' && (
            <fieldset className="space-y-2 rounded-md border p-3">
              <legend className="px-1 text-xs text-muted-foreground">Textos base de la plantilla (opcionales)</legend>
              <Input aria-label="Eslogan" value={form.tagline} onChange={set('tagline')} placeholder="Eslogan" />
              <Input aria-label="Email de contacto" value={form.email} onChange={set('email')} placeholder="Email de contacto" />
              <Input aria-label="Título de la portada" value={form.heroTitle} onChange={set('heroTitle')} placeholder="Título de la portada" />
              <Input aria-label="Texto de la portada" value={form.heroText} onChange={set('heroText')} placeholder="Texto de la portada" />
            </fieldset>
          )}
          <div className="space-y-1">
            <Label htmlFor="w-notes">Notas</Label>
            <textarea id="w-notes" className="min-h-16 w-full rounded-md border bg-background px-3 py-2 text-sm" value={form.notes} onChange={set('notes')} />
          </div>
          <Notice msg={msg} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button onClick={save} disabled={pending}>
              {pending ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SiteCard({ site, isAdmin, onEdit }: { site: SiteRow; isAdmin: boolean; onEdit: () => void }) {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [secret, setSecret] = useState<{ keyId: string; secret: string } | null>(null);
  const [showOps, setShowOps] = useState(false);
  const needsAdmin = site.ownership === 'cliente' && !isAdmin;
  const run = (fn: () => Promise<{ ok: true; text?: string } | { ok: false; error: string }>, okText?: string) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { tone: 'ok', text: ('text' in r && r.text) || okText || 'Hecho.' } : { tone: 'error', text: r.error });
      router.refresh();
    });
  return (
    <article className="rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold">{site.name}</h3>
          <a href={`https://${site.domain}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
            {site.domain} <ExternalLink className="size-3" />
          </a>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <Badge tone="outline">{site.kind === 'astro' ? 'Astro' : 'WordPress'}</Badge>
            <Badge tone={site.ownership === 'propia' ? 'brand' : 'info'}>{site.ownership === 'propia' ? 'Propia' : `Cliente: ${site.clientName}`}</Badge>
            <Badge tone={STATUS_TONE[site.status] ?? 'neutral'} dot>
              {site.status}
            </Badge>
            {site.kind === 'wordpress' && <Badge tone={site.hasConnector ? 'success' : 'warning'}>{site.hasConnector ? `Conector ${site.connectorKeyId}` : 'Sin clave del conector'}</Badge>}
            {site.correo.estado && <Badge tone={site.correo.estado.tono}>{site.correo.estado.texto}</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={onEdit}>
            <Pencil /> Editar
          </Button>
          {isAdmin &&
            (confirmDelete ? (
              <>
                <Button size="sm" variant="destructive" disabled={pending} onClick={() => run(() => deleteWebSiteAction(site.id), 'Web quitada de la herramienta.')}>
                  Sí, quitarla
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                  No
                </Button>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)} aria-label={`Eliminar ${site.name}`}>
                <Trash2 /> Eliminar
              </Button>
            ))}
        </div>
      </div>
      {confirmDelete && <p className="mt-2 text-sm text-muted-foreground">Se quita de la herramienta con su historial. No se borra el repositorio, el Worker ni la web real.</p>}
      {site.lastError && <p className="mt-2 text-sm text-destructive">Último error: {site.lastError}</p>}

      {site.kind === 'astro' && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            {['borrador', 'error', 'creando'].includes(site.status) && (
              <Button size="sm" disabled={pending || needsAdmin} onClick={() => run(() => provisionWebSiteAction(site.id))} title={needsAdmin ? 'En webs de cliente lo aprueba un administrador' : undefined}>
                <Wand2 /> {site.status === 'borrador' ? 'Crear la web' : 'Reanudar la creación'}
              </Button>
            )}
            {site.repo && (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => checkWebSiteAction(site.id))}>
                <RefreshCw /> Comprobar si está publicada
              </Button>
            )}
            {site.urls && (
              <a className="inline-flex items-center gap-1 text-sm text-brand hover:underline" href={site.urls.keystatic} target="_blank" rel="noopener noreferrer">
                Keystatic <ExternalLink className="size-3" />
              </a>
            )}
          </div>
          {needsAdmin && site.status === 'borrador' && <p className="text-xs text-muted-foreground">Web de cliente: la creación la aprueba un administrador.</p>}
          {site.humanTasks.length > 0 && (
            <div className="rounded-md bg-muted/50 p-3">
              <p className="text-sm font-medium">Tareas para una persona</p>
              {site.humanTasks.map((t) => (
                <details key={t.title} className="mt-2 text-sm">
                  <summary className="cursor-pointer">{t.title}</summary>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-muted-foreground">
                    {t.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                </details>
              ))}
            </div>
          )}
        </div>
      )}

      {site.kind === 'wordpress' && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            {isAdmin && (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => {
                const r = await rotateConnectorAction(site.id);
                if (r.ok) setSecret({ keyId: r.keyId, secret: r.secret });
                else setMsg({ tone: 'error', text: r.error });
                router.refresh();
              })}>
                <KeyRound /> {site.hasConnector ? 'Cambiar la clave del conector' : 'Generar clave del conector'}
              </Button>
            )}
            {site.hasConnector && (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => testConnectorAction(site.id))}>
                <CheckCircle2 /> Probar conexión
              </Button>
            )}
            {site.hasConnector && (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => revisarWebAction(site.id))}>
                <Search /> Revisar la web
              </Button>
            )}
            {site.correo.puede && (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => probarCorreoAction(site.id))}>
                <Mail /> Probar el correo
              </Button>
            )}
          </div>
          {secret && (
            <div className="rounded-md border border-warning/40 bg-warning-soft p-3 text-sm">
              <p className="font-medium">Cópialo ahora: el secreto no se vuelve a enseñar.</p>
              <p className="mt-1">Clave: <code className="select-all">{secret.keyId}</code></p>
              <p>Secreto: <code className="select-all break-all">{secret.secret}</code></p>
              <p className="mt-1 text-muted-foreground">Pégalos en WordPress → Ajustes → Kijutech Connector y elige el usuario con el rol «Kijutech Connector».</p>
              <Button size="sm" variant="ghost" className="mt-1" onClick={() => setSecret(null)}>Ya lo he copiado</Button>
            </div>
          )}
          {site.hasConnector && <WpEditor site={site} isAdmin={isAdmin} />}
        </div>
      )}

      <div className="mt-3"><Notice msg={msg} /></div>
      <div className="mt-3">
        <button type="button" className="text-sm text-muted-foreground hover:underline" onClick={() => setShowOps(!showOps)}>
          {showOps ? 'Ocultar historial' : `Ver historial (${site.operations.length})`}
        </button>
        {showOps && (
          <ul className="mt-2 space-y-1 text-sm">
            {site.operations.length === 0 && <li className="text-muted-foreground">Sin operaciones todavía.</li>}
            {site.operations.map((o) => (
              <li key={o.id} className="flex gap-2">
                <Badge tone={o.status === 'ok' ? 'success' : o.status === 'error' ? 'danger' : o.status === 'aviso' ? 'warning' : 'neutral'}>{o.status}</Badge>
                <span className="min-w-0 flex-1">
                  <b>{o.kind}</b> · {o.summary} <span className="text-muted-foreground">· {o.by} · {new Date(o.at).toLocaleString('es-ES')}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

type Node = { id: string; tipo: string; campo: string; texto: string; hash: string };

function WpEditor({ site, isAdmin }: { site: SiteRow; isAdmin: boolean }) {
  const router = useRouter();
  const [pageId, setPageId] = useState('');
  const [nodes, setNodes] = useState<Node[] | null>(null);
  const [title, setTitle] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [previewOk, setPreviewOk] = useState(false);
  const [backups, setBackups] = useState<{ id: string; fecha: string; builder: string }[] | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const needsAdmin = site.ownership === 'cliente' && !isAdmin;
  const key = (n: Node) => `${n.id}|${n.campo}`;
  const ops = () => (nodes ?? []).filter((n) => edits[key(n)] !== undefined && edits[key(n)] !== n.texto).map((n) => ({ id: n.id, campo: n.campo, hash_anterior: n.hash, valor_nuevo: edits[key(n)] }));
  const load = () =>
    start(async () => {
      setMsg(null);
      setPreviewOk(false);
      setEdits({});
      setBackups(null);
      const r = await readPageSchemaAction(site.id, Number(pageId));
      if (!r.ok) return setMsg({ tone: 'error', text: r.error });
      setNodes(r.schema.nodes);
      setTitle(`${r.schema.title} (${r.schema.builder})`);
    });
  return (
    <div className="rounded-md border p-3">
      <p className="text-sm font-medium">Editar textos de una página</p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor={`pg-${site.id}`}>Id de la página en WordPress</Label>
          <Input id={`pg-${site.id}`} className="w-40" inputMode="numeric" value={pageId} onChange={(e) => setPageId(e.target.value.replace(/\D/g, ''))} placeholder="p. ej. 10" />
        </div>
        <Button size="sm" variant="outline" disabled={pending || !pageId} onClick={load}>Leer textos</Button>
        {nodes && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => {
            const r = await listBackupsAction(site.id, Number(pageId));
            if (r.ok) setBackups(r.backups);
            else setMsg({ tone: 'error', text: r.error });
          })}>
            <RotateCcw /> Copias
          </Button>
        )}
      </div>
      {nodes && (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-muted-foreground">{title} · {nodes.length} textos editables. Cambia los que quieras, simula y después aplica.</p>
          {nodes.map((n) => (
            <div key={key(n)} className="space-y-1">
              <Label htmlFor={`n-${site.id}-${key(n)}`} className="text-xs text-muted-foreground">{n.tipo} · {n.campo}</Label>
              <textarea
                id={`n-${site.id}-${key(n)}`}
                className="min-h-10 w-full rounded-md border bg-background px-3 py-1.5 text-sm"
                value={edits[key(n)] ?? n.texto}
                onChange={(e) => {
                  setPreviewOk(false);
                  setEdits({ ...edits, [key(n)]: e.target.value });
                }}
              />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={pending || ops().length === 0} onClick={() => start(async () => {
              const r = await previewPatchAction(site.id, Number(pageId), ops());
              if (!r.ok) return setMsg({ tone: 'error', text: r.error });
              setPreviewOk(r.result.ok);
              setMsg(r.result.ok ? { tone: 'ok', text: `Simulación correcta: ${r.result.cambios.length} cambio(s). Nada guardado todavía.` } : { tone: 'error', text: (r.result.errores ?? []).join(' ') });
            })}>
              Simular
            </Button>
            <Button size="sm" disabled={pending || !previewOk || needsAdmin} title={needsAdmin ? 'En webs de cliente lo aprueba un administrador' : undefined} onClick={() => start(async () => {
              const r = await applyPatchAction(site.id, Number(pageId), ops());
              setMsg(r.ok ? { tone: 'ok', text: r.text } : { tone: 'error', text: r.error });
              if (r.ok) {
                setNodes(null);
                setPreviewOk(false);
              }
              router.refresh();
            })}>
              Aplicar los cambios
            </Button>
            {ops().length > 0 && <Button size="sm" variant="ghost" onClick={() => { setEdits({}); setPreviewOk(false); }}>Descartar cambios</Button>}
          </div>
          {needsAdmin && <p className="text-xs text-muted-foreground">Web de cliente: puedes simular; aplicar lo aprueba un administrador.</p>}
        </div>
      )}
      {backups && (
        <ul className="mt-3 space-y-1 text-sm">
          {backups.length === 0 && <li className="text-muted-foreground">Esta página no tiene copias todavía.</li>}
          {backups.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-2">
              <code>{b.id}</code> <span className="text-muted-foreground">{new Date(b.fecha).toLocaleString('es-ES')} · {b.builder}</span>
              {confirmRestore === b.id ? (
                <>
                  <Button size="sm" variant="destructive" disabled={pending || needsAdmin} onClick={() => start(async () => {
                    const r = await restoreBackupAction(site.id, Number(pageId), b.id);
                    setMsg(r.ok ? { tone: 'ok', text: r.text } : { tone: 'error', text: r.error });
                    setConfirmRestore(null);
                    setNodes(null);
                    router.refresh();
                  })}>Sí, restaurar</Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmRestore(null)}>No</Button>
                </>
              ) : (
                <Button size="sm" variant="ghost" disabled={needsAdmin} onClick={() => setConfirmRestore(b.id)}>Restaurar</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2"><Notice msg={msg} /></div>
    </div>
  );
}

function SettingsPanel({ settings, credentials }: { settings: Settings; credentials: Credential[] }) {
  const router = useRouter();
  const [s, setS] = useState(settings);
  const [tokens, setTokens] = useState({ github: '', cloudflare: '' });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: true; text?: string } | { ok: false; error: string }>, okText: string) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { tone: 'ok', text: ('text' in r && r.text) || okText } : { tone: 'error', text: r.error });
      router.refresh();
    });
  return (
    <Section title={<span className="inline-flex items-center gap-2"><Settings2 className="size-4" /> Ajustes y conexiones</span>} description="Solo administradores. Los tokens se guardan cifrados y solo se enseñan enmascarados.">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="web-enabled">Módulo encendido (el agente ofrece sus herramientas)</Label>
            <Switch id="web-enabled" checked={s.enabled} onCheckedChange={(v) => setS({ ...s, enabled: v })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="web-mode">Modo</Label>
            <select id="web-mode" className={selectCls} value={s.mode} onChange={(e) => setS({ ...s, mode: e.target.value })}>
              <option value="simulado">Simulado (no toca nada real)</option>
              <option value="real">Real (GitHub y Cloudflare de verdad)</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="web-owner">Usuario u organización de GitHub</Label>
            <Input id="web-owner" value={s.githubOwner} onChange={(e) => setS({ ...s, githubOwner: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="web-tpl">Repositorio plantilla</Label>
            <Input id="web-tpl" value={s.templateRepo} onChange={(e) => setS({ ...s, templateRepo: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="web-acc">Id de la cuenta de Cloudflare</Label>
            <Input id="web-acc" value={s.cloudflareAccountId} onChange={(e) => setS({ ...s, cloudflareAccountId: e.target.value })} placeholder="32 caracteres" />
          </div>
          <Button size="sm" disabled={pending} onClick={() => run(() => saveWebSettingsAction({ ...s, cloudflareAccountId: s.cloudflareAccountId || null }), 'Ajustes guardados.')}>
            Guardar ajustes
          </Button>
        </div>
        <div className="space-y-4">
          {(['github', 'cloudflare'] as const).map((p) => {
            const c = credentials.find((x) => x.provider === p);
            return (
              <div key={p} className="space-y-2 rounded-md border p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">{p === 'github' ? 'GitHub' : 'Cloudflare'}</p>
                  {c ? <Badge tone={c.status === 'conectada' ? 'success' : c.status === 'error' ? 'danger' : 'neutral'}>{c.hint} · {c.status}</Badge> : <Badge tone="neutral">Sin token</Badge>}
                </div>
                {c?.lastError && <p className="text-xs text-destructive">{c.lastError}</p>}
                <p className="text-xs text-muted-foreground">
                  {p === 'github' ? 'Token de grano fino con acceso a la plantilla y permiso para crear repositorios (Administration y Contents: escritura).' : 'Token con Zona: leer y DNS: leer (y Workers Builds si se activa la conexión por API). Nunca se borran registros DNS.'}
                </p>
                <div className="flex gap-2">
                  <Input type="password" autoComplete="off" aria-label={`Token de ${p}`} value={tokens[p]} onChange={(e) => setTokens({ ...tokens, [p]: e.target.value })} placeholder={c ? 'Pega uno nuevo para cambiarlo' : 'Pega el token'} />
                  <Button size="sm" disabled={pending || !tokens[p]} onClick={() => { const t = tokens[p]; setTokens({ ...tokens, [p]: '' }); run(() => saveWebTokenAction(p, t), 'Token guardado.'); }}>Guardar</Button>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => testWebTokenAction(p), 'Prueba correcta.')}>Probar</Button>
                  {c && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => deleteWebTokenAction(p), 'Token quitado.')}>Quitar</Button>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-3"><Notice msg={msg} /></div>
    </Section>
  );
}
