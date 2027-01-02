import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Chip, Pantalla, Titulo } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { nombresPorUrl } from '@/lib/core/findings';
import { getSite } from '@/lib/web/store';
import { RECETAS } from '@/lib/web/runs/recetas';
import { leerItems, leerRun, muestraDe, veAntes, type Guardado, type Hecho } from '@/lib/web/runs/motor';
import { capturasDe, vistaDe, type Captura } from '@/lib/web/runs/ver';
import { enWordPress } from '@/lib/web/runs/borrador';
import { cuentaEnlaces, huellaPlan } from '@/lib/web/runs/rules';
import { cuando, ESTADO } from '../estados';
import { Trabajo, type Cambio } from './trabajo';

export const metadata = { title: 'Trabajo de Brain' };
export const dynamic = 'force-dynamic';

/** Qué es cada fila: la página, salvo que no exista todavía o el cambio sea de toda la web. */
const nombre = (receta: string, filas: number, url: string | null, label: string | null): string => {
  const ruta = url ? camino(url) : '';
  if (!ruta || (filas === 1 && RECETAS[receta]?.alcance === 'web')) return label ?? ruta;
  return ruta !== '/' ? ruta : /cabecera|pie|menú/i.test(label ?? '') ? label! : 'Portada';
};
const camino = (u: string | null) => {
  try {
    return decodeURI(new URL(u ?? '').pathname) || '/';
  } catch {
    return u ?? '';
  }
};

export default async function TrabajoPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission('view');
  const run = await leerRun(user.tenantId, (await params).id);
  if (!run) notFound();
  const [items, site, puede, capturas] = await Promise.all([leerItems(run.id), getSite(user.tenantId, run.siteId), checkPermission('seo').then((r) => r.ok), capturasDe(run.id)]);
  const nombres = run.projectId ? await nombresPorUrl(user.tenantId, run.projectId, items.flatMap((i) => i.url ?? [])) : new Map<string, string>();
  // Dos productos pueden llamarse igual: entonces la dirección los distingue.
  const suNombre = (url: string | null) => {
    const n = nombres.get(url ?? '');
    return n && items.filter((x) => nombres.get(x.url ?? '') === n).length > 1 ? `${n} · ${camino(url)}` : n;
  };
  const foto = (c?: Captura) => (c?.status === 'vista' ? { src: c.tiene ? `/api/web/captura/${c.id}` : null, ancho: c.width, alto: c.height, entera: c.metrics?.entera === true } : null);
  const muestra = new Set(muestraDe(run, items));
  const cambios: Cambio[] = items.map((i) => {
    const p = i.payload as Guardado;
    const ve = i.changes.some((c) => !c.deshecho) ? vistaDe(capturas, i) : null;
    const aspecto = ve?.despues ? { mirando: ve.mirando, sinVer: ve.sinVer, sinComparar: ve.sinComparar, avisos: ve.avisos, antes: foto(ve.antes), despues: foto(ve.despues) } : null;
    return {
      id: i.id, url: i.url && /^https?:\/\//.test(i.url) ? i.url : null, pagina: suNombre(i.url) ?? (nombre(run.recipe, items.length, i.url, i.label) || run.title), etiqueta: i.label, estado: i.status, dudoso: i.doubtful || Boolean(aspecto?.avisos.length), aspecto, muestra: muestra.has(i.id) || (i.status === 'comprobado' && Boolean(ve?.mirar)), motivo: i.reason ?? (i.status === 'aplicando' ? (run.status === 'pausada' ? 'Se cortó a medias. Pulsa «Seguir» para terminarla.' : 'Se cortó a medias: mírala en la web.') : null), nota: i.note,
      edita: site && RECETAS[run.recipe]?.borrador ? enWordPress(site.domain, i.changes as unknown as Hecho[]) : null, vista: p.vista ?? [], ya: Boolean(p.ya), elige: Boolean(p.elige), bien: i.status === 'omitido' && Boolean(p.bien), lleva: run.recipe === 'rotas' && typeof p.espera?.to === 'string' ? p.espera.to : null, tocada: i.changes.some((c) => !c.deshecho), aMedias: i.status === 'aplicando' || Boolean(p.aMedias), movida: Boolean(i.verify?.deriva)
    };
  });
  const e = ESTADO[run.status];
  const enlaces = run.recipe === 'cadenas' ? cuentaEnlaces(items) : null;
  const tarea = run.originKind === 'seo_task' && run.originRef && run.projectId ? `/dashboard/projects/${run.projectId}/tareas?tarea=${run.originRef}` : null;
  return (
    <Pantalla>
      <Titulo
        contexto={<><Link href="/dashboard/webs/trabajos" className="underline underline-offset-2">Trabajos de Brain</Link> · {site?.name}</>}
        bajada={<span className="flex flex-wrap items-center gap-2"><span role="status"><Chip tono={e?.t}>{e?.l ?? run.status}</Chip></span><span className="text-sm text-muted-foreground">Lo pidió {run.requestedBy}, {cuando(run.createdAt)}{run.reviewedBy && ` · Lo revisó ${run.reviewedBy}`}{enlaces && ` · ${enlaces}`}</span></span>}
      >
        {run.title}
      </Titulo>
      <Trabajo id={run.id} estado={run.status} error={run.error} huella={run.status === 'lista' ? huellaPlan(items) : null} antes={veAntes(run)} cambios={cambios} puede={puede} tarea={tarea} destino={run.recipe === 'rotas' ? 'pagina' : run.recipe === 'soft404' ? 'retirar' : null} borrador={Boolean(RECETAS[run.recipe]?.borrador)} />
    </Pantalla>
  );
}
