// Mapa de contenidos · vista «Mapa»: cada servicio con su pilar, sus satélites y lo que falta.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Caja, Chip, Vacio, boton } from '@/components/ui/piezas';
import { cn } from '@/lib/utils';
import type { ContentMap, PageView } from '@/lib/seo/inventario/inventario';
import { clusters, count, pageName, pageStats } from '@/lib/seo/inventario/vista';

function Ficha({ p, tono = 'normal', children }: { p: PageView; tono?: 'normal' | 'servicio' | 'pilar' | 'falta' | 'pisa'; children?: ReactNode }) {
  return (
    <a
      href={p.url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn('block min-h-11 rounded-lg border px-3 py-2 text-sm hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring', tono === 'servicio' && 'border-foreground', tono === 'pilar' && 'border-brand bg-brand-soft', tono === 'falta' && 'border-brand', tono === 'pisa' && 'border-destructive bg-destructive-soft')}
    >
      <span className="block font-semibold break-words">{pageName(p)}</span>
      <span className="block text-xs text-muted-foreground">{pageStats(p)}</span>
      {children && <span className="mt-1 flex flex-wrap gap-1">{children}</span>}
    </a>
  );
}
const Hueco = ({ children, nota }: { children: ReactNode; nota: string }) => (
  <div className="rounded-lg border border-dashed border-input px-3 py-2 text-sm">
    <span className="block font-semibold break-words">{children}</span>
    <span className="block text-xs text-muted-foreground">{nota}</span>
  </div>
);
const Columna = ({ titulo, children }: { titulo: string; children: ReactNode }) => (
  <div className="min-w-0 space-y-2">
    <h3 className="text-xs font-semibold text-muted-foreground">{titulo}</h3>
    {children}
  </div>
);

export function MapaVista({ mapa, base }: { mapa: ContentMap; base: string }) {
  const { groups, bare, loose } = clusters(mapa);
  return (
    <div className="space-y-4">
      {!groups.length && <Vacio titulo="Todavía no hay temas agrupados">Hace falta un servicio o una guía con artículos alrededor.</Vacio>}
      {groups.slice(0, 40).map((g) => (
        <Caja key={g.key} aria-label={g.name} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold">{g.name}</h2>
            {g.missingLinks > 0 && <Link href={`${base}?vista=enlaces`} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"><Chip tono="aviso">{count(g.missingLinks, 'enlace por poner', 'enlaces por poner')}</Chip></Link>}
          </div>
          <div className="grid items-start gap-4 lg:grid-cols-[1fr_1fr_1.4fr]">
            <Columna titulo="Página de servicio">{g.service ? <Ficha p={g.service} tono="servicio">{g.service.inlinks === 0 && <Chip tono="aviso">Aislada</Chip>}</Ficha> : <Hueco nota="Este tema no apoya a ningún servicio">Sin página de servicio</Hueco>}</Columna>
            <Columna titulo="Pilar">{g.pillar ? <Ficha p={g.pillar} tono="pilar" /> : g.gaps.filter((a) => a.role === 'pilar').map((a) => <Hueco key={a.id} nota="Hueco: hay propuesta">{a.title}</Hueco>)[0] ?? <Hueco nota="Ningún artículo reúne el tema">Falta el pilar</Hueco>}</Columna>
            <Columna titulo={`Satélites · ${g.satellites.length}`}>
              {g.satellites.map((s) => (
                <Ficha key={s.page.id} p={s.page} tono={s.overlaps ? 'pisa' : s.missingLink ? 'falta' : 'normal'}>
                  {(s.overlaps || s.missingLink) && (
                    <>
                      {s.overlaps && <Chip tono="mal">Se pisa con otra</Chip>}
                      {s.missingLink && <Chip tono="aviso">Falta un enlace</Chip>}
                    </>
                  )}
                </Ficha>
              ))}
              {g.gaps.filter((a) => a.role !== 'pilar').slice(0, 6).map((a) => <Hueco key={a.id} nota="Hueco: hay propuesta">{a.title}</Hueco>)}
              {!g.satellites.length && !g.gaps.some((a) => a.role !== 'pilar') && <p className="text-sm text-muted-foreground">Ningún artículo de apoyo.</p>}
            </Columna>
          </div>
        </Caja>
      ))}
      {groups.length > 40 && <p className="text-sm text-muted-foreground">Se ven los 40 temas más grandes de {groups.length}.</p>}
      {bare.length > 0 && (
        <Caja tono="duda" className="space-y-3">
          <h2 className="text-lg font-semibold">Servicios sin artículos de apoyo</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{bare.slice(0, 12).map((p) => <Ficha key={p.id} p={p} />)}</div>
          {bare.length > 12 && <Link href={`${base}?vista=paginas&papel=servicio`} className={boton('borde')}>Ver los {bare.length}</Link>}
        </Caja>
      )}
      <div className="flex flex-wrap gap-2">
        {mapa.proposals.length > 0 && <Link href={`${base}?vista=propuestas`} className={boton('principal')}>Decidir {count(mapa.proposals.length, 'propuesta', 'propuestas')}</Link>}
        {loose > 0 && <Link href={`${base}?vista=paginas&tipo=articulo&papel=suelta`} className={boton()}>Ver {count(loose, 'artículo suelto', 'artículos sueltos')}</Link>}
      </div>
    </div>
  );
}
