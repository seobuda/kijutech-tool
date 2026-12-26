// SEO v2 · artículos de todos los clientes: lista con filtros y calendario.
import Link from 'next/link';
import { Chip, EtiquetaDemo, Fallo, Pantalla, Titulo, Vacio, Vistas, boton } from '@/components/ui/piezas';
import { requirePagePermission } from '@/lib/auth/permissions';
import { isDemoTenant } from '@/lib/core/demo';
import { teamPeople } from '@/lib/seo/equipo/equipo';
import { listArticles, type ArticleItem } from '@/lib/seo/articulos/articulos';
import { ARTICLE_STEPS, STEP_LABEL } from '@/lib/seo/articulos/rules';
import { cn } from '@/lib/utils';
import { fecha, hrefArticulo, PARTES, parteDe, TablaArticulos, tonoPaso, type Parte } from '../_ui/articulos';

export const metadata = { title: 'Artículos' };
const BASE = '/dashboard/seo/articulos';
const UUID = /^[0-9a-f-]{36}$/i;
const campo = 'min-h-11 rounded-lg border border-input bg-card px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-ring';

type Q = { vista?: string; quien?: string; paso?: string; mes?: string };
const con = (q: Q, cambio: Q) => {
  const p = new URLSearchParams(Object.entries({ ...q, ...cambio }).filter((x): x is [string, string] => Boolean(x[1])));
  return p.size ? `${BASE}?${p}` : BASE;
};
const mesMas = (mes: string, n: number) => {
  const [y, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

export default async function ArticulosTodosPage({ searchParams }: { searchParams: Promise<Q> }) {
  const user = await requirePagePermission('view');
  const raw = await searchParams;
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
  const q: Q = {
    vista: raw.vista === 'calendario' ? 'calendario' : undefined,
    quien: raw.quien === 'nadie' || (raw.quien && UUID.test(raw.quien)) ? raw.quien : undefined,
    paso: ARTICLE_STEPS.find((s) => s === raw.paso),
    mes: raw.mes && /^20\d{2}-(0[1-9]|1[0-2])$/.test(raw.mes) ? raw.mes : undefined
  };
  const [todos, people, demo] = await Promise.all([
    listArticles(user.tenantId, { assigneeId: q.quien === 'nadie' ? null : q.quien }).catch((e) => {
      console.error('[seo] artículos:', e);
      return null;
    }),
    teamPeople(user.tenantId),
    isDemoTenant(user.tenantId)
  ]);
  const items = (todos ?? []).filter((a) => !q.paso || a.step === q.paso);
  const filtrado = Boolean(q.quien || q.paso);
  return (
    <Pantalla>
      <Titulo contexto="SEO" acciones={demo ? <EtiquetaDemo /> : undefined}>Artículos</Titulo>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Vistas etiqueta="Vistas de Artículos" activa={q.vista ?? 'lista'} items={[{ key: 'lista', label: 'Lista', href: con(q, { vista: undefined, mes: undefined }) }, { key: 'calendario', label: 'Calendario', href: con(q, { vista: 'calendario' }) }]} />
        <form action={BASE} className="flex flex-wrap items-end gap-3">
          {q.vista && <input type="hidden" name="vista" value={q.vista} />}
          {q.mes && <input type="hidden" name="mes" value={q.mes} />}
          <label className="flex flex-col gap-1 text-sm text-muted-foreground">
            Lo lleva
            <select name="quien" defaultValue={q.quien ?? ''} className={campo}>
              <option value="">Cualquiera</option>
              <option value="nadie">Sin asignar</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-muted-foreground">
            Paso
            <select name="paso" defaultValue={q.paso ?? ''} className={campo}>
              <option value="">Todos</option>
              {ARTICLE_STEPS.map((s) => <option key={s} value={s}>{STEP_LABEL[s]}</option>)}
            </select>
          </label>
          <button type="submit" className={boton()}>Filtrar</button>
        </form>
      </div>
      {!todos ? (
        <Fallo que="los artículos" href={con(q, {})} />
      ) : q.vista === 'calendario' ? (
        <Calendario items={items} mes={q.mes ?? hoy.slice(0, 7)} hoy={hoy} q={q} />
      ) : !items.length ? (
        filtrado ? <Vacio titulo="Ningún artículo con ese filtro" accion={<Link href={BASE} className={boton()}>Quitar el filtro</Link>} /> : <Vacio titulo="Todavía no hay artículos" accion={<Link href="/dashboard/seo/clientes" className={boton()}>Ver clientes</Link>}>Nacen de las propuestas del mapa de contenidos de cada cliente.</Vacio>
      ) : (
        (['revision', 'preparar', 'publicados'] as Parte[]).map((k) => {
          const lista = items.filter((a) => parteDe(a.step) === k);
          return lista.length ? (
            <section key={k} className="space-y-3">
              <h2 className="text-lg font-semibold">{PARTES[k].label} <span className="font-normal text-muted-foreground tabular-nums">· {lista.length}</span></h2>
              <TablaArticulos items={lista} parte={k} conCliente />
            </section>
          ) : null;
        })
      )}
    </Pantalla>
  );
}

function Calendario({ items, mes, hoy, q }: { items: ArticleItem[]; mes: string; hoy: string; q: Q }) {
  const [y, m] = mes.split('-').map(Number);
  const dias = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const hueco = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const deEste = items.filter((a) => a.plannedOn?.startsWith(mes));
  const sinFecha = items.filter((a) => !a.plannedOn && a.step !== 'medicion');
  const nombre = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
  const Ficha = ({ a }: { a: ArticleItem }) => (
    <Link href={hrefArticulo(a)} className="flex min-h-11 flex-col gap-1 rounded-lg border bg-card p-2 text-sm hover:border-input focus-visible:outline-2 focus-visible:outline-ring">
      <span className="line-clamp-3 font-semibold break-words">{a.title}</span>
      <span className="text-muted-foreground">{a.projectName}{a.assigneeName ? ` · ${a.assigneeName}` : ''}</span>
      <span><Chip tono={tonoPaso(a)}>{STEP_LABEL[a.step]}</Chip></span>
    </Link>
  );
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={con(q, { mes: mesMas(mes, -1) })} className={boton('borde')}>Mes anterior</Link>
        <h2 className="px-1 text-lg font-semibold">{nombre}</h2>
        <Link href={con(q, { mes: mesMas(mes, 1) })} className={boton('borde')}>Mes siguiente</Link>
      </div>
      {!deEste.length && <Vacio titulo="Ningún artículo con fecha este mes">Pon la fecha desde la ficha de cada artículo.</Vacio>}
      {deEste.length > 0 && (
        <>
          <ul className="space-y-3 lg:hidden">
            {[...new Set(deEste.map((a) => a.plannedOn!))].sort().map((d) => (
              <li key={d} className="space-y-2">
                <h3 className="text-sm font-semibold">{fecha(d)}</h3>
                {deEste.filter((a) => a.plannedOn === d).map((a) => <Ficha key={a.id} a={a} />)}
              </li>
            ))}
          </ul>
          <div className="hidden lg:block">
            <div className="grid grid-cols-7 gap-2 pb-2 text-sm text-muted-foreground" aria-hidden>
              {['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map((d) => <span key={d}>{d}</span>)}
            </div>
            <ol className="grid grid-cols-7 gap-2">
              {Array.from({ length: hueco }, (_, i) => <li key={`h${i}`} aria-hidden />)}
              {Array.from({ length: dias }, (_, i) => {
                const d = `${mes}-${String(i + 1).padStart(2, '0')}`;
                return (
                  <li key={d} className={cn('min-h-24 min-w-0 space-y-2 rounded-xl border p-2', d === hoy && 'border-brand')}>
                    <span className="text-sm text-muted-foreground tabular-nums">{i + 1}{d === hoy && ' · hoy'}</span>
                    {deEste.filter((a) => a.plannedOn === d).map((a) => <Ficha key={a.id} a={a} />)}
                  </li>
                );
              })}
            </ol>
          </div>
        </>
      )}
      {sinFecha.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold">Sin fecha <span className="font-normal text-muted-foreground tabular-nums">· {sinFecha.length}</span></h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{sinFecha.slice(0, 20).map((a) => <Ficha key={a.id} a={a} />)}</div>
          {sinFecha.length > 20 && <p className="text-sm text-muted-foreground">y {sinFecha.length - 20} más, en la lista.</p>}
        </div>
      )}
    </section>
  );
}
