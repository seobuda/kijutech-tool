// SEO v2 · ficha de un artículo: ocho pasos, texto, enlaces, imágenes, control, borrador y publicación.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Check, ChevronRight, OctagonX, TriangleAlert } from 'lucide-react';
import { AutoRefresh } from '@/components/ui/auto-refresh';
import { Aviso, Caja, ChipBorde, Fallo, Pantalla, Titulo, TituloSeccion, Vacio, boton } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { getArticle, type ArticleDetail } from '@/lib/seo/articulos/articulos';
import { ARTICLE_STEPS, blockers, KIND_LABEL, STEP_LABEL, type ArticleStep } from '@/lib/seo/articulos/rules';
import { cn } from '@/lib/utils';
import { ProjectSeoNav } from '../../seo-nav';
import { BotonAccion, Editor, FormPublicar, Imagen, PonerPortada, PublicarEnWeb, QuitarDeLaWeb, Reparto, Retirar } from './piezas-articulo';

export const metadata = { title: 'Artículo' };
const UUID = /^[0-9a-f-]{36}$/i;
const ruta = (u: string) => {
  try {
    return decodeURIComponent(new URL(u).pathname) || '/';
  } catch {
    return u;
  }
};
/** Solo se enlaza lo que es http(s): la dirección viene de la base. */
const segura = (u: string | null) => (u && /^https?:\/\//i.test(u) ? u : null);
const usd = (n: number) => `${n.toFixed(2).replace('.', ',')} $`;

export default async function ArticuloPage({ params }: { params: Promise<{ projectId: string; articleId: string }> }) {
  const user = await requirePagePermission('view');
  const { projectId, articleId } = await params;
  if (!UUID.test(projectId) || !UUID.test(articleId)) notFound();
  const base = `/dashboard/projects/${projectId}/articulos`;
  const [a, canEdit, canPublish] = await Promise.all([
    getArticle(user.tenantId, articleId, projectId).catch((e) => {
      console.error('[seo] artículo:', e);
      return 'fallo' as const;
    }),
    checkPermission('edit').then((r) => r.ok),
    checkPermission('seo').then((r) => r.ok)
  ]);
  if (a === null) notFound();
  if (a === 'fallo') {
    return (
      <Pantalla>
        <Titulo>Artículo</Titulo>
        <Fallo que="el artículo" href={`${base}/${articleId}`} />
      </Pantalla>
    );
  }
  const faltan = blockers(a.checks);
  const apoya = a.pages.pillar ?? a.pages.service;
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="articulos" />
      <Link href={base} className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Artículos de {a.projectName}</Link>
      <Titulo
        contexto={<span className="flex flex-wrap items-center gap-2"><ChipBorde>{KIND_LABEL[a.kind] ?? a.kind}</ChipBorde>«{a.keyword}»{a.volume ? ` · ${a.volume} búsquedas al mes` : ''}{apoya ? ` · apoya a ${ruta(apoya)}` : ''}</span>}
        acciones={<><Reparto articleId={a.id} actual={a.assigneeId} fecha={a.plannedOn} personas={a.people.map((p) => ({ id: p.id, name: p.name }))} canEdit={canEdit} /></>}
      >
        {a.title}
      </Titulo>
      <Pasos actual={a.step} controlado={Boolean(a.checkedAt)} />
      <Siguiente a={a} canEdit={canEdit} canPublish={canPublish} faltan={faltan} />
      {a.kind !== 'nuevo' && a.pages.target && a.step !== 'medicion' && (
        <Aviso titulo={`Va en la página actual: ${ruta(a.pages.target)}.`}>Copia el texto allí; no publiques una segunda página.{a.pages.merge ? ` Después, redirige ${ruta(a.pages.merge)} a ella.` : ''}</Aviso>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <Texto a={a} canEdit={canEdit} />
          {a.text && <Imagenes a={a} canEdit={canEdit} />}
        </div>
        <div className="min-w-0 space-y-4">
          {a.checks.length > 0 && (
            <Caja className="space-y-3">
              <TituloSeccion>Control</TituloSeccion>
              <ul className="space-y-3">
                {[...a.checks].sort((x, y) => Number(x.ok) - Number(y.ok) || Number(y.blocking) - Number(x.blocking)).map((c) => (
                  <li key={c.key} className="flex gap-2.5 text-sm">
                    {c.ok ? <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="Bien" /> : c.blocking ? <OctagonX className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Impide el borrador" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning-strong" aria-label="Aviso" />}
                    <span className="min-w-0"><span className="font-medium">{c.label}</span><span className="block break-words text-muted-foreground">{c.detail}</span></span>
                  </li>
                ))}
              </ul>
              {canEdit && a.step === 'control' && <BotonAccion accion="comprobar" id={a.id}>Comprobar otra vez</BotonAccion>}
            </Caja>
          )}
          {a.finalHtml && (
            <Caja className="space-y-3">
              <TituloSeccion>Enlaces puestos</TituloSeccion>
              {a.links.length ? (
                <ul className="space-y-2.5 text-sm">
                  {a.links.map((l) => <li key={l.url} className="min-w-0"><span className="font-medium">{l.anchor}</span><span className="block break-words text-muted-foreground">{ruta(l.url)} · {l.reason}</span></li>)}
                </ul>
              ) : <p className="text-sm text-muted-foreground">Ninguno: Brain no ha encontrado páginas cercanas en la web.</p>}
              {canEdit && a.step === 'control' && <BotonAccion accion="enlazar" id={a.id}>Rehacer los enlaces</BotonAccion>}
            </Caja>
          )}
          <Caja className="space-y-2">
            <TituloSeccion>Para qué</TituloSeccion>
            <p className="text-sm break-words">{a.why}</p>
            {a.evidence.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">{a.evidence.slice(0, 5).map((e, i) => <li key={i}>{e.text}{e.confirmed ? '' : ' (probable)'}</li>)}</ul>}
            {canEdit && a.decision === 'aprobada' && !['propuesta', 'borrador', 'medicion'].includes(a.step) && <Retirar articleId={a.id} vuelta={`/dashboard/projects/${projectId}/contenidos?vista=propuestas`} />}
          </Caja>
        </div>
      </div>
    </Pantalla>
  );
}

/** Un borrador pedido a mano puede saltarse estos pasos: no se dan por hechos. */
const SIN_CONTROL: ArticleStep[] = ['enlaces', 'imagenes', 'control'];
function Pasos({ actual, controlado }: { actual: ArticleStep; controlado: boolean }) {
  const k = ARTICLE_STEPS.indexOf(actual);
  const hecho = (s: ArticleStep, i: number) => i < k && (controlado || !['borrador', 'medicion'].includes(actual) || !SIN_CONTROL.includes(s));
  return (
    <ol aria-label="Pasos del artículo" className="grid grid-cols-4 gap-x-2 gap-y-3 lg:grid-cols-8">
      {ARTICLE_STEPS.map((s, i) => (
        <li key={s} aria-current={i === k ? 'step' : undefined} className={cn('min-w-0 space-y-1.5 text-sm', i === k ? 'font-semibold' : hecho(s, i) ? '' : 'text-muted-foreground')}>
          <span aria-hidden className={cn('block h-1 rounded-full', i === k ? 'bg-brand' : hecho(s, i) ? 'bg-success' : 'bg-border')} />
          <span className="flex items-center gap-1">{hecho(s, i) && <Check className="size-3.5 shrink-0 text-success" aria-label="Hecho" />}<span className="truncate">{STEP_LABEL[s]}</span></span>
        </li>
      ))}
    </ol>
  );
}

/** Una sola cosa que hacer, según el paso. */
function Siguiente({ a, canEdit, canPublish, faltan }: { a: ArticleDetail; canEdit: boolean; canPublish: boolean; faltan: { label: string }[] }) {
  if (a.working) return <Caja className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm"><strong>{a.step === 'brief' ? 'Preparando el brief.' : 'Escribiendo el texto.'}</strong> Tarda unos minutos y sigue solo.</p><AutoRefresh everyMs={15_000} /></Caja>;
  if (a.step === 'propuesta') return <Caja tono="duda" className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm">Es una propuesta: falta aprobarla.</p><Link href={`/dashboard/projects/${a.projectId}/contenidos?vista=propuestas`} className={boton('principal')}>Decidir en el mapa</Link></Caja>;
  if (a.step === 'medicion') {
    const url = segura(a.publishedUrl);
    return <Caja className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm"><strong>Publicado.</strong> Brain compara clics y posición con los de antes.</p><div className="flex flex-wrap items-start gap-2">{url && <a href={url} target="_blank" rel="noopener noreferrer" className={boton()}>Abrir la página</a>}{canPublish && a.wpPlugin && <PonerPortada id={a.id} />}{canPublish && a.wpPlugin && <QuitarDeLaWeb id={a.id} />}</div></Caja>;
  }
  if (a.step === 'borrador') {
    const url = segura(a.wpEditUrl);
    // Lo ha puesto Brain y no va dentro de otra página: también lo publica él.
    if (canPublish && a.wpPlugin && !a.pages.target) {
      const pega = a.wpPlugin.pega;
      return (
        <Caja tono={pega || !a.checkedAt ? 'duda' : 'foco'} className="space-y-4">
          <p className="text-sm break-words">{pega ? <><strong>Está publicado, pero no se ve bien.</strong> {pega}</> : a.checkedAt ? <><strong>El borrador está en WordPress.</strong> Revísalo allí, cierra el editor y publícalo.</> : <><strong>El borrador no lleva enlaces internos ni ha pasado el control.</strong> Puedes publicarlo así. Si los quieres, bórralo antes en WordPress y pulsa «Publicar en la web»: Brain los prepara y podrás crear otro.</>}</p>
          <div className="flex flex-wrap items-start gap-2">
            <PublicarEnWeb id={a.id} publicado={Boolean(pega)} />
            {url && <a href={url} target="_blank" rel="noopener noreferrer" className={boton()}>Abrir en WordPress</a>}
            {pega && <QuitarDeLaWeb id={a.id} />}
          </div>
          <details className="group/d text-sm"><summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"><ChevronRight className="size-4 transition-transform group-open/d:rotate-90" aria-hidden />Ya lo he publicado a mano</summary><FormPublicar articleId={a.id} sugerida={null} /></details>
        </Caja>
      );
    }
    return (
      <Caja tono="foco" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm"><strong>El borrador está en WordPress.</strong> {a.pages.target ? 'Guarda una copia de la página actual, pasa a ella el texto nuevo y apunta su dirección.' : a.images.some((i) => i.status === 'lista') ? 'Sube allí las imágenes, revísalo y publícalo.' : 'Pon una portada, revísalo y publícalo.'}</p>
          {url && <a href={url} target="_blank" rel="noopener noreferrer" className={boton('principal')}>Abrir el borrador</a>}
        </div>
        {canEdit && <FormPublicar articleId={a.id} sugerida={a.pages.target} />}
      </Caja>
    );
  }
  if (a.problem) return <Caja tono="duda" className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm break-words"><strong>Se ha parado.</strong> {a.problem}</p>{canEdit && <BotonAccion accion={a.step === 'brief' ? 'avanzar' : 'redactar'} id={a.id} principal>Volver a intentarlo</BotonAccion>}</Caja>;
  if (a.step === 'control' && a.checkedAt) {
    return (
      <Caja tono="foco" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">{faltan.length ? <><strong>Antes del borrador:</strong> {faltan.map((c) => c.label.toLowerCase()).join(', ')}.</> : <><strong>Listo para revisar.</strong> Léelo entero y crea el borrador.</>}</p>
          {canEdit && <BotonAccion accion="borrador" id={a.id} principal apagado={faltan.length > 0}>Crear borrador en WordPress</BotonAccion>}
        </div>
        {canEdit && !faltan.length && <details className="group/d text-sm"><summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"><ChevronRight className="size-4 transition-transform group-open/d:rotate-90" aria-hidden />Ya lo he publicado a mano</summary><FormPublicar articleId={a.id} sugerida={a.pages.target} /></details>}
      </Caja>
    );
  }
  return <Caja className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm">Aprobado. Brain lo prepara en la próxima pasada.</p>{canEdit && <BotonAccion accion="avanzar" id={a.id} principal>Prepararlo ahora</BotonAccion>}</Caja>;
}

function Texto({ a, canEdit }: { a: ArticleDetail; canEdit: boolean }) {
  if (!a.text) return <Vacio titulo="Todavía no hay texto">Aparece aquí en cuanto Brain lo escribe.</Vacio>;
  const editable = canEdit && !a.working && !a.wpEditUrl && a.step !== 'medicion';
  return (
    <Caja className="space-y-4">
      <TituloSeccion nota={`${a.text.words} palabras · ${Math.max(1, Math.round(a.text.words / 200))} min de lectura`}>Texto</TituloSeccion>
      {/* Las dos versiones llegan saneadas del servidor (lib/seo/articulos/rules.ts). */}
      <Editor articleId={a.id} titulo={a.text.title} html={a.text.html} version={a.text.version} editable={editable} final={a.finalHtml ?? a.text.html} />
      {a.text.meta && <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">Descripción en Google:</span> {a.text.meta}</p>}
    </Caja>
  );
}

function Imagenes({ a, canEdit }: { a: ArticleDetail; canEdit: boolean }) {
  const { ok, reason, spentUsd, budgetUsd } = a.imagePermit;
  const editable = canEdit && a.step !== 'medicion' && a.decision === 'aprobada';
  const pendientes = a.images.some((i) => i.status === 'pendiente') || !a.images.length;
  return (
    <Caja className="space-y-4">
      <TituloSeccion nota={ok && budgetUsd > 0 ? `${usd(spentUsd)} de ${usd(budgetUsd)} este mes` : undefined} accion={editable && ok && pendientes && !a.working ? <BotonAccion accion="imagenes" id={a.id}>Generar las que faltan</BotonAccion> : undefined}>Imágenes</TituloSeccion>
      {!ok && <p className="text-sm text-muted-foreground">{reason} Puedes poner las tuyas en WordPress.</p>}
      {a.images.length > 0 && <div className="grid gap-4 sm:grid-cols-2">{a.images.map((i) => <Imagen key={i.id} imagen={i} editable={editable} puedeGenerar={ok} />)}</div>}
      {a.images.some((i) => i.status === 'lista') && <p className="text-sm text-muted-foreground">El borrador va sin imágenes: descárgalas y súbelas en WordPress.</p>}
    </Caja>
  );
}
