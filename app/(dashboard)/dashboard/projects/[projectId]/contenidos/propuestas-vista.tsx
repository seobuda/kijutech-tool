'use client';

// Mapa de contenidos · vista «Propuestas»: qué artículo hacer, por qué, y aprobar o descartar.
import Link from 'next/link';
import { useState } from 'react';
import { Aviso, Caja, Chip, ChipBorde, TituloSeccion, Vacio, boton } from '@/components/ui/piezas';
import type { ArticleView } from '@/lib/seo/inventario/inventario';
import { INTENT_LABEL, KIND_CHIP, ROLE_LABEL, valueLabel } from '@/lib/seo/inventario/vista';
import { decideProposalAction } from '@/lib/seo/inventario-actions';
import { useAccion } from './usar-accion';

/** Se decide de cinco en cinco, de más a menos valor. */
const A_LA_VEZ = 5;
type Props = { projectId: string; propuestas: ArticleView[]; aprobadas: ArticleView[]; descartadas: ArticleView[]; nombres: Record<string, string>; responsable: string | null; canEdit: boolean };
export function PropuestasVista({ projectId, propuestas, aprobadas, descartadas, nombres, responsable, canEdit }: Props) {
  // Al aprobar, la tarjeta desaparece de la lista: el enlace al artículo se queda aquí.
  const [ultima, setUltima] = useState<{ id: string; title: string } | null>(null);
  const ficha = (id: string) => `/dashboard/projects/${projectId}/articulos/${id}`;
  return (
    <div className="space-y-4">
      {ultima && <Aviso titulo="Aprobada."><Link href={ficha(ultima.id)} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">Abrir «{ultima.title}»</Link></Aviso>}
      <p className="text-sm text-muted-foreground">Al aprobar, lo lleva {responsable ? <strong className="text-foreground">{responsable}</strong> : <strong className="text-foreground">nadie todavía</strong>}. Brain lo escribe y gasta IA y datos de pago.</p>
      {!propuestas.length && <Vacio titulo="No hay propuestas por decidir">Salen al actualizar el mapa, cuando hay demanda sin cubrir o artículos que caen.</Vacio>}
      <ul className="space-y-3">{propuestas.slice(0, A_LA_VEZ).map((a) => <li key={a.id}><Propuesta a={a} projectId={projectId} nombres={nombres} canEdit={canEdit} aprobada={() => setUltima({ id: a.id, title: a.title })} /></li>)}</ul>
      {propuestas.length > A_LA_VEZ && (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">Ver las otras {propuestas.length - A_LA_VEZ}, de menos valor</summary>
          <ul className="mt-2 space-y-3">{propuestas.slice(A_LA_VEZ).map((a) => <li key={a.id}><Propuesta a={a} projectId={projectId} nombres={nombres} canEdit={canEdit} aprobada={() => setUltima({ id: a.id, title: a.title })} /></li>)}</ul>
        </details>
      )}
      {aprobadas.length > 0 && (
        <section className="space-y-2">
          <TituloSeccion>Aprobadas · {aprobadas.length}</TituloSeccion>
          <ul className="divide-y rounded-xl border px-4">{aprobadas.slice(0, 50).map((a) => <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm"><Link href={ficha(a.id)} className="inline-flex min-h-11 min-w-0 items-center font-semibold break-words underline-offset-4 hover:underline">{a.title}</Link><span className="text-muted-foreground">{a.assigneeName ?? 'Sin asignar'}</span></li>)}</ul>
        </section>
      )}
      {descartadas.length > 0 && (
        <details className="rounded-xl border bg-card px-5">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Descartadas · {descartadas.length}</summary>
          <ul className="divide-y pb-2">{descartadas.map((a) => <Descartada key={a.id} a={a} projectId={projectId} canEdit={canEdit} />)}</ul>
        </details>
      )}
    </div>
  );
}

function Propuesta({ a, projectId, nombres, canEdit, aprobada }: { a: ArticleView; projectId: string; nombres: Record<string, string>; canEdit: boolean; aprobada: () => void }) {
  const { lanzar, pendiente, mensaje } = useAccion();
  const k = KIND_CHIP[a.kind] ?? KIND_CHIP.nuevo;
  const apoya = [a.pillarPageId, a.servicePageId].map((id) => (id ? nombres[id] : null)).filter(Boolean);
  return (
    <Caja className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Chip tono={k.tono}>{k.label}</Chip>
        <h2 className="text-lg font-semibold break-words">{a.title}</h2>
        <ChipBorde>Valor {valueLabel(a.value).toLowerCase()} · {a.value}</ChipBorde>
      </div>
      <p className="text-sm">{a.why}</p>
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm [&_dt]:inline [&_dt]:text-muted-foreground [&_dd]:inline [&_dd]:break-words">
        <div><dt>Búsqueda: </dt><dd>{a.keyword}</dd></div>
        <div><dt>Papel: </dt><dd>{ROLE_LABEL[a.role] ?? a.role}</dd></div>
        {a.intent && <div><dt>Intención: </dt><dd>{INTENT_LABEL[a.intent] ?? a.intent}</dd></div>}
        {apoya.length > 0 && <div><dt>Apoya a: </dt><dd>{apoya.join(' y ')}</dd></div>}
      </dl>
      <details className="text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center font-medium">Pruebas</summary>
        <ul className="space-y-1.5">{a.evidence.map((e) => <li key={e.text} className="flex flex-wrap items-start gap-2"><Chip tono={e.confirmed ? 'bien' : 'aviso'}>{e.confirmed ? 'Confirmado' : 'Por comprobar'}</Chip><span className="min-w-0 break-all">{e.text}</span></li>)}</ul>
      </details>
      <div className="flex flex-wrap items-center gap-2">
        {canEdit && (
          <>
            <button type="button" disabled={pendiente} onClick={() => lanzar(() => decideProposalAction(projectId, a.id, 'aprobada'), aprobada)} className={boton('principal')}>Aprobar y redactar</button>
            <button type="button" disabled={pendiente} onClick={() => lanzar(() => decideProposalAction(projectId, a.id, 'descartada'))} className={boton()}>Descartar</button>
          </>
        )}
        {mensaje}
      </div>
    </Caja>
  );
}

function Descartada({ a, projectId, canEdit }: { a: ArticleView; projectId: string; canEdit: boolean }) {
  const { lanzar, pendiente, mensaje } = useAccion();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
      <span className="min-w-0 break-words">{a.title}</span>
      {canEdit && <button type="button" disabled={pendiente} onClick={() => lanzar(() => decideProposalAction(projectId, a.id, 'propuesta'))} className={boton('borde')}>Recuperar</button>}
      {mensaje}
    </li>
  );
}
