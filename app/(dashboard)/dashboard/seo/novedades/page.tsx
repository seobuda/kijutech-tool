// SEO v2 · novedades de Google y del sector con los clientes afectados, y ensayos pequeños (especificación §7).
import Link from 'next/link';
import { Caja, Chip, ChipBorde, EtiquetaDemo, Pantalla, Titulo, Vacio, Vistas, boton, type Tono } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { isDemoTenant } from '@/lib/core/demo';
import { listClients } from '@/lib/seo/cartera/cartera';
import { listExperiments, listNews } from '@/lib/seo/novedades/novedades';
import { RESULT_LABEL, TOPIC_LABEL } from '@/lib/seo/novedades/rules';
import { dia } from '../_ui/tarea';
import { ComprobarNovedades, MoverEnsayo, NuevoEnsayo, ResponderNovedad } from './acciones';

export const metadata = { title: 'Novedades · SEO' };
const TIPO: Record<string, { l: string; t: Tono }> = { core_update: { l: 'Cambio del buscador', t: 'mal' }, incidencia: { l: 'Incidencia de Google', t: 'mal' }, documentacion: { l: 'Documentación', t: 'info' }, novedad: { l: 'Noticia', t: 'neutro' } };
const ESTADO: Record<string, { l: string; t: Tono }> = { propuesto: { l: 'Propuesto', t: 'info' }, en_marcha: { l: 'En marcha', t: 'aviso' }, terminado: { l: 'Terminado', t: 'bien' }, descartado: { l: 'Descartado', t: 'neutro' } };
const METRICA: Record<string, string> = { clics: 'Clics', impresiones: 'Impresiones', posicion: 'Posición' };

export default async function NovedadesSeoPage({ searchParams }: { searchParams: Promise<{ vista?: string; novedad?: string }> }) {
  const user = await requirePagePermission('view');
  const q = await searchParams;
  const vista = q.vista === 'tratadas' || q.vista === 'ensayos' ? q.vista : 'nuevas';
  const [canEdit, demo, news, ens, cl] = await Promise.all([
    checkPermission('edit').then((r) => r.ok),
    isDemoTenant(user.tenantId),
    vista === 'ensayos' ? [] : listNews(user.tenantId, vista),
    vista === 'ensayos' ? listExperiments(user.tenantId) : [],
    vista === 'ensayos' ? listClients(user.tenantId) : []
  ]);
  const base = '/dashboard/seo/novedades';
  return (
    <Pantalla>
      <Titulo contexto={demo ? <EtiquetaDemo /> : 'SEO'} bajada="Qué ha cambiado, a qué clientes toca y qué hacer." acciones={canEdit && vista === 'nuevas' ? <ComprobarNovedades /> : undefined}>Novedades</Titulo>
      <Vistas etiqueta="Vistas de Novedades" activa={vista} items={[{ key: 'nuevas', label: 'Por mirar', href: base }, { key: 'tratadas', label: 'Ya miradas', href: `${base}?vista=tratadas` }, { key: 'ensayos', label: 'Ensayos', href: `${base}?vista=ensayos` }]} />
      {vista !== 'ensayos' &&
        (news.length === 0 ? (
          <Vacio titulo={vista === 'nuevas' ? 'Nada nuevo por mirar' : 'Todavía no has marcado ninguna'}>{vista === 'nuevas' ? 'Brain lee las fuentes cada tres horas.' : undefined}</Vacio>
        ) : (
          news.map((n) => (
            <Caja key={n.id} tono={n.kind === 'core_update' && n.status === 'nueva' ? 'foco' : 'normal'} className="space-y-3">
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <Chip tono={TIPO[n.kind]?.t}>{TIPO[n.kind]?.l ?? 'Noticia'}</Chip>
                <ChipBorde>{n.official ? 'Fuente oficial' : 'Opinión del sector'}</ChipBorde>
                {n.publishedAt && <span>{dia(n.publishedAt)}</span>}
                {n.topics.filter((t) => t !== 'general').map((t) => <span key={t}>{TOPIC_LABEL[t]}</span>)}
              </p>
              <h2 className="text-lg font-semibold text-pretty [overflow-wrap:anywhere]">{n.url ? <a href={n.url} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">{n.title}</a> : n.title}</h2>
              {n.summary && <details className="text-sm text-muted-foreground"><summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-foreground">Resumen de la fuente</summary><p className="max-w-prose">{n.summary.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 600)}</p></details>}
              <ResponderNovedad id={n.id} status={n.status} impacts={n.impacts} canEdit={canEdit} />
            </Caja>
          ))
        ))}
      {vista === 'ensayos' && (
        <>
          {canEdit && <NuevoEnsayo clientes={cl.map((c) => ({ id: c.projectId, name: c.name }))} />}
          {ens.length === 0 ? <Vacio titulo="Todavía no hay ensayos">Prueba un cambio en pocas páginas antes de hacerlo en todas.</Vacio> : ens.map((e) => (
            <Caja key={e.id} className="space-y-3">
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><Chip tono={ESTADO[e.status]?.t}>{ESTADO[e.status]?.l}</Chip><Link href={`/dashboard/projects/${e.projectId}/tareas`} className="font-semibold text-foreground underline-offset-2 hover:underline">{e.name}</Link>{e.startsOn && e.endsOn && <span>{dia(e.startsOn)} a {dia(e.endsOn)}</span>}</p>
              <h2 className="text-lg font-semibold">{e.title}</h2>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div><dt className="font-semibold">Hipótesis</dt><dd>{e.hypothesis}</dd></div>
                <div><dt className="font-semibold">Cambio</dt><dd>{e.change}</dd></div>
                <div><dt className="font-semibold">Páginas</dt><dd>{e.testUrls.length} de prueba · {e.controlUrls.length ? `${e.controlUrls.length} de control` : 'sin control: el resultado vale menos'}</dd></div>
                <div><dt className="font-semibold">{METRICA[e.metric]}</dt><dd>{e.result ? `${RESULT_LABEL[e.result.verdict]}${e.result.testPct != null ? ` · prueba ${signo(e.result.testPct, e.metric)}${e.result.controlPct != null ? ` · control ${signo(e.result.controlPct, e.metric)}` : ''}` : ''} (hasta el ${dia(e.result.to)})` : e.status === 'en_marcha' ? 'Aún no hay 7 días de datos' : 'Sin medir'}</dd></div>
              </dl>
              {e.conclusion && <p className="text-sm"><strong>Conclusión:</strong> {e.conclusion}</p>}
              {canEdit && (e.status === 'propuesto' || e.status === 'en_marcha') && <MoverEnsayo id={e.id} status={e.status} />}
            </Caja>
          ))}
        </>
      )}
      <p><Link href="/dashboard/seo/clientes" className={boton('borde')}>Volver a los clientes</Link></p>
    </Pantalla>
  );
}
const signo = (v: number, m: string) => `${v > 0 ? '+' : ''}${v.toLocaleString('es-ES')}${m === 'posicion' ? ' puestos' : ' %'}`;
