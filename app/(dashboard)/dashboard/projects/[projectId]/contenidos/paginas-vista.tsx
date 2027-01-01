'use client';

// Mapa de contenidos · vista «Páginas»: la tabla con filtros y la corrección de una persona, campo a campo.
import { Fragment, useMemo, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Chip, ChipBorde, Tabla, Vacio, boton } from '@/components/ui/piezas';
import type { PageView } from '@/lib/seo/inventario/inventario';
import { comoDireccion, INTENT_LABEL, pageName, ROLE_LABEL, shortUrl, TYPE_LABEL } from '@/lib/seo/inventario/vista';
import { correctPageAction } from '@/lib/seo/inventario-actions';
import { mudarPaginaAction } from '@/lib/seo/paginas-actions';
import { useAccion } from './usar-accion';

const campo = 'mt-1 block min-h-11 w-full rounded-lg border border-input bg-background px-3 text-base font-normal focus-visible:outline-2 focus-visible:outline-ring';
const nf = (n: number | null, d = 0) => (n === null ? '—' : n.toLocaleString('es-ES', { maximumFractionDigits: d }));
const Opciones = ({ de }: { de: Record<string, string> }) => Object.entries(de).map(([k, v]) => <option key={k} value={k}>{v}</option>);

export function PaginasVista({ projectId, paginas, canEdit, dirige, inicial }: { projectId: string; paginas: PageView[]; canEdit: boolean; dirige: boolean; inicial: { tipo: string; intencion: string; papel: string } }) {
  const [tipo, setTipo] = useState(inicial.tipo);
  const [intencion, setIntencion] = useState(inicial.intencion);
  const [papel, setPapel] = useState(inicial.papel);
  const [texto, setTexto] = useState('');
  const [tope, setTope] = useState(50);
  const [abierta, setAbierta] = useState<string | null>(null);
  const nombre = useMemo(() => new Map(paginas.map((p) => [p.id, pageName(p)])), [paginas]);
  const q = texto.trim().toLowerCase();
  const lista = paginas.filter((p) => (!tipo || p.pageType === tipo) && (!intencion || (intencion === 'sin' ? !p.intent : p.intent === intencion)) && (!papel || p.role === papel) && (!q || `${pageName(p)} ${shortUrl(p.url)} ${p.mainQuery ?? ''}`.toLowerCase().includes(q)));
  const filtra = Boolean(tipo || intencion || papel || q);
  const limpiar = () => {
    setTipo('');
    setIntencion('');
    setPapel('');
    setTexto('');
  };
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm font-medium">Buscar<input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} className={campo} /></label>
        <label className="text-sm font-medium">Tipo<select value={tipo} onChange={(e) => setTipo(e.target.value)} className={campo}><option value="">Todos</option><Opciones de={TYPE_LABEL} /></select></label>
        <label className="text-sm font-medium">Intención<select value={intencion} onChange={(e) => setIntencion(e.target.value)} className={campo}><option value="">Todas</option><Opciones de={INTENT_LABEL} /><option value="sin">Sin definir</option></select></label>
        <label className="text-sm font-medium">Papel<select value={papel} onChange={(e) => setPapel(e.target.value)} className={campo}><option value="">Todos</option><Opciones de={ROLE_LABEL} /></select></label>
      </div>
      <div className="flex min-h-11 flex-wrap items-center gap-3">
        <p role="status" className="text-sm text-muted-foreground">{lista.length} de {paginas.length} páginas</p>
        {filtra && <button type="button" onClick={limpiar} className={boton('borde')}>Quitar filtros</button>}
      </div>
      {!lista.length ? (
        <Vacio titulo="Ninguna página con esos filtros" />
      ) : (
        <Tabla etiqueta="Páginas de la web" columnas={[{ texto: 'Página', ancho: 'w-[34%]' }, { texto: 'Tipo e intención' }, { texto: 'Papel' }, { texto: 'Clics', derecha: true }, { texto: 'Posición', derecha: true }, { texto: 'La enlazan', derecha: true }, ...(canEdit ? [{ texto: 'Corregir' }] : [])]}>
          {lista.slice(0, tope).map((p) => (
            <Fragment key={p.id}>
              <tr>
                <th scope="row" className="font-normal">
                  <span className="block font-semibold">{pageName(p)}</span>
                  <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-block break-all text-muted-foreground underline-offset-4 hover:underline">{shortUrl(p.url)}</a>
                  <details className="text-muted-foreground"><summary className="flex min-h-11 cursor-pointer items-center">Por qué</summary><ul className="list-disc pl-5">{p.reasons.map((r) => <li key={r}>{r}</li>)}{p.publishedOn && <li>Publicada el {new Date(`${p.publishedOn}T12:00:00Z`).toLocaleDateString('es-ES')}</li>}</ul></details>
                </th>
                <td><span className="block">{TYPE_LABEL[p.pageType]}</span><span className="block text-muted-foreground">{p.intent ? INTENT_LABEL[p.intent] : 'Sin definir'}</span></td>
                <td>
                  <span className="block">{ROLE_LABEL[p.role]}</span>
                  {p.parentId && nombre.has(p.parentId) && <span className="block text-muted-foreground">de {nombre.get(p.parentId)}</span>}
                  <span className="mt-1 flex flex-wrap gap-1">{p.locked.length > 0 && <ChipBorde>Corregida</ChipBorde>}{!p.indexable && <Chip tono="aviso">Oculta a Google</Chip>}</span>
                </td>
                <td className="text-right tabular-nums">{nf(p.clicks)}{p.clicks !== null && p.clicksPrev !== null && p.clicksPrev !== p.clicks && <span className={p.clicks > p.clicksPrev ? 'block text-success' : 'block text-destructive'}>{p.clicks > p.clicksPrev ? '+' : '−'}{nf(Math.abs(p.clicks - p.clicksPrev))}</span>}</td>
                <td className="text-right tabular-nums">{nf(p.position, 1)}</td>
                <td className="text-right tabular-nums">{nf(p.inlinks)}</td>
                {canEdit && <td><button type="button" aria-expanded={abierta === p.id} aria-label={`Corregir ${pageName(p)}`} onClick={() => setAbierta(abierta === p.id ? null : p.id)} className={boton('borde')}>{abierta === p.id ? 'Cerrar' : 'Corregir'}</button></td>}
              </tr>
              {canEdit && abierta === p.id && <tr><td colSpan={7} className="bg-muted/40"><Corregir projectId={projectId} p={p} paginas={paginas} />{dirige && <Mudar projectId={projectId} p={p} />}</td></tr>}
            </Fragment>
          ))}
        </Tabla>
      )}
      {lista.length > tope && <button type="button" onClick={() => setTope(tope + 100)} className={boton()}>Ver más páginas</button>}
    </div>
  );
}

/** Otra dirección para la página. Aquí solo se prepara: se aprueba en el trabajo de Brain. */
function Mudar({ projectId, p }: { projectId: string; p: PageView }) {
  const router = useRouter();
  const ruta = decodeURI(new URL(p.url).pathname).replace(/\/+$/, '');
  const ahora = ruta.split('/').pop() ?? '';
  const [final, setFinal] = useState(ahora);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();
  if (!ahora) return null;
  const quedara = comoDireccion(final);
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await mudarPaginaAction(projectId, p.id, final).catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
      if (r.ok) router.push(`/dashboard/webs/trabajos/${r.id}`);
      else setError(r.error);
    });
  };
  return (
    <form onSubmit={enviar} className="mt-4 max-w-[820px] space-y-3 border-t pt-4">
      <label className="block text-sm font-medium">Dirección de la página
        <span className="mt-1 flex flex-wrap items-center gap-2 font-normal"><span className="break-all text-muted-foreground">{ruta.slice(0, ruta.length - ahora.length)}</span><input value={final} onChange={(e) => setFinal(e.target.value)} maxLength={120} className={`${campo} mt-0 min-w-0 flex-1 basis-60`} /></span>
      </label>
      <p role="status" className="break-all text-sm empty:hidden">{quedara !== ahora && quedara !== final.trim() && `Quedará así: ${ruta.slice(0, ruta.length - ahora.length)}${quedara}`}</p>
      <p className="text-sm text-muted-foreground">La antigua llevará a la nueva. Cambiarla no mejora puestos. Si hay anuncios que llevan a ella, cámbiala también allí.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pendiente || !quedara || quedara === ahora} className={boton()}>{pendiente ? 'Preparando…' : 'Preparar el cambio'}</button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    </form>
  );
}

function Corregir({ projectId, p, paginas }: { projectId: string; p: PageView; paginas: PageView[] }) {
  const { lanzar, pendiente, mensaje } = useAccion();
  const [tipo, setTipo] = useState(p.pageType);
  const [papel, setPapel] = useState(p.role);
  // El papel solo se fija si se elige aquí: al cambiar el tipo, lo sigue calculando Brain.
  const [elegido, setElegido] = useState(false);
  const [intencion, setIntencion] = useState<string>(p.intent ?? '');
  const [padre, setPadre] = useState(p.parentId ?? '');
  const papeles = tipo === 'transaccional' ? ['servicio', 'suelta'] : tipo === 'articulo' ? ['pilar', 'satelite', 'suelta'] : ['suelta'];
  const padres = paginas.filter((x) => x.id !== p.id && (x.role === 'servicio' || (papel === 'satelite' && x.role === 'pilar')));
  const conPadre = papel === 'satelite' || papel === 'pilar';
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    lanzar(() => correctPageAction(projectId, p.id, { ...(tipo !== p.pageType && { pageType: tipo }), ...(elegido && papel !== p.role && { role: papel }), ...(intencion !== (p.intent ?? '') && { intent: (intencion || null) as PageView['intent'] }), ...(conPadre && padre !== (p.parentId ?? '') && { parentId: padre || null }) }));
  };
  const cambia = tipo !== p.pageType || papel !== p.role || intencion !== (p.intent ?? '') || (conPadre && padre !== (p.parentId ?? ''));
  return (
    <form onSubmit={enviar} className="max-w-[820px] space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">Tipo
          <select value={tipo} onChange={(e) => { const t = e.target.value as PageView['pageType']; setTipo(t); setElegido(false); setPadre(''); setPapel(t === p.pageType ? p.role : t === 'transaccional' ? 'servicio' : 'suelta'); }} className={campo}><Opciones de={TYPE_LABEL} /></select>
        </label>
        <label className="text-sm font-medium">Intención<select value={intencion} onChange={(e) => setIntencion(e.target.value)} className={campo}><option value="">Sin definir</option><Opciones de={INTENT_LABEL} /></select></label>
        <label className="text-sm font-medium">Papel<select value={papel} onChange={(e) => { setPapel(e.target.value as PageView['role']); setElegido(true); setPadre(''); }} className={campo}>{papeles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></label>
        {conPadre && <label className="text-sm font-medium">{papel === 'pilar' ? 'Servicio al que apoya' : 'Pilar o servicio al que apoya'}<select value={padre} onChange={(e) => setPadre(e.target.value)} className={campo}><option value="">Ninguno</option>{padres.map((x) => <option key={x.id} value={x.id}>{ROLE_LABEL[x.role]}: {pageName(x)}</option>)}</select></label>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pendiente || !cambia} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Guardar'}</button>
        {p.locked.length > 0 && <button type="button" disabled={pendiente} onClick={() => lanzar(() => correctPageAction(projectId, p.id, { automatic: true }))} className={boton()}>Volver a lo automático</button>}
        {mensaje}
      </div>
    </form>
  );
}
