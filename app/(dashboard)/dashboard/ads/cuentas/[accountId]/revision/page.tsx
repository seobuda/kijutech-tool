import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cn } from '@/lib/utils';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { auditView, type AuditView } from '@/lib/ads/audit-views';
import { palabras } from '@/lib/ads/cuenta-v2';
import { cambiosPeriodo, type CambioLinea } from '@/lib/ads/cuenta-v2-datos';
import { REVIEW_DAYS, REVIEW_DAYS_NO_LEVEL } from '@/lib/ads/finding-rules';
import { day, num, plural } from '@/lib/ads/format';
import { marginView } from '@/lib/ads/plan-views';
import { motivoSinRitmo } from '@/lib/ads/cartera-rules';
import { cambiosAjenos, pasoDinero, pasoMedicion, type PasoBrain } from '@/lib/ads/revision-v2';
import { scriptView } from '@/lib/ads/revision-views';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { visibilityView } from '@/lib/ads/share-views';
import { accountSignalsView } from '@/lib/ads/signals';
import { accountDetail } from '@/lib/ads/views';
import { whyData } from '@/lib/ads/why-data';
import { boton, ChipConfianza, Fallo, Pantalla, Titulo } from '../../../_ui/v2';
import { Fold } from '../../../fold';
import { OpenFoldOnHash } from '../account-actions';
import { CloseReviewForm } from '../revision-ui';
import { RevisionView } from '../revision-view';
import { enlace } from '../resumen-piezas';
import { RevisionPasos, type Paso } from './revision-pasos';

export const dynamic = 'force-dynamic';

const cae = (que: string) => (e: unknown) => {
  console.error(`[ads] revisión · ${que}:`, e instanceof Error ? e.message : e);
  return null;
};
const TONO = { bien: 'text-success', mal: 'text-destructive', aviso: 'text-warning-strong' } as const;

// Google Ads v2 · Revisión de la cuenta (ESPECIFICACION §5.16; Revision.dc.html): 4 preguntas. Brain contesta lo que mide y
// dice cómo lo sabe; la persona confirma el resto. El guion completo de antes va plegado al final, con sus anclas. Solo
// lectura al abrir; terminar anota la revisión en Brain y no toca Google Ads.
export default async function RevisionPage({ params }: { params: Promise<{ accountId: string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) notFound();
  const now = new Date();
  const d = await accountDetail(user.tenantId, accountId);
  if (!d) notFound();
  const a = d.account;
  const today = zonedParts(now, a.timeZone || 'Europe/Madrid').date;
  const ultima = d.reviews[0]?.at.slice(0, 10) ?? null;
  const desde = ultima ?? addDays(today, -30);
  const [canEdit, why, audit, cambios, margin, signals, script, visibility] = await Promise.all([
    checkPermission('edit').then((r) => r.ok),
    whyData(user.tenantId, accountId, 'conversiones', 30, now).catch(cae('cifras')),
    auditView(user.tenantId, accountId, now).catch(cae('comprobaciones')),
    cambiosPeriodo(user.tenantId, accountId, { from: desde, to: today }).catch(cae('cambios')),
    marginView(user.tenantId, accountId).catch(cae('margen')),
    accountSignalsView(user.tenantId, accountId).catch(cae('después del clic')),
    scriptView(user.tenantId, accountId, d).catch(cae('guion')),
    visibilityView(user.tenantId, accountId, now).catch(cae('visibilidad'))
  ]);
  const p = palabras(a.accountType);
  const base = `/dashboard/ads/cuentas/${accountId}`;
  const r = d.row;
  const cur = why?.status === 'ready' ? why.cur : null;
  // Solo días maduros y descargados: un día sin datos no cuenta como día sin resultados.
  const ultimos = (cur?.days ?? []).filter((x) => x.m).slice(-13);
  const medicion = pasoMedicion({ estado: r?.measurement ?? 'sin_evaluar', nota: r?.measurementNote ?? null, diasCon: ultimos.length ? ultimos.filter((x) => x.m!.conversions > 0).length : null, dias: ultimos.length }, a.accountType);
  const dinero = pasoDinero({ proyeccion: r?.projection ?? null, previsto: r?.reference?.amount ?? null, ratio: r?.paceRatio ?? null, banda: r?.paceBand ?? 0, modo: r?.reference?.mode, hasta: r?.paceHasta, motivo: r ? (motivoSinRitmo(r)?.frase ?? null) : 'No hay datos de gasto de este mes.', coste: cur && !cur.totals.daysGap ? (cur.totals.m?.cpl ?? null) : null, objetivo: r?.target ? { valor: r.target.value, pactado: r.target.kind === 'acordado' } : null }, a.accountType, a.currency);
  const cada = (a.level && REVIEW_DAYS[a.level]) || REVIEW_DAYS_NO_LEVEL;
  const pasos: Paso[] = [
    { id: 'medicion', titulo: `¿Se cuentan bien ${a.accountType === 'contactos' ? 'los leads' : a.accountType === 'tienda' ? 'las ventas' : 'las conversiones'}?`, hecho: medicion.contestado, chip: <ChipConfianza valor={medicion.confianza} />, confirmar: 'Lo he comprobado', contenido: <Respuestas p={medicion} /> },
    {
      id: 'dinero', titulo: `¿Vamos bien de gasto y de ${p.coste.toLowerCase()}?`, hecho: dinero.contestado, chip: <ChipConfianza valor={dinero.confianza} />, confirmar: 'Lo he mirado',
      contenido: <><Respuestas p={dinero} />{r?.target?.kind !== 'acordado' && <p className="text-sm text-muted-foreground">Para poder contestar la próxima vez: <Link href={`${base}/objetivo`} className="font-medium text-brand underline underline-offset-4">objetivo rápido</Link>.</p>}</>
    },
    { id: 'cambios', titulo: '¿Ha cambiado algo que no sepamos?', hecho: cambios !== null && d.changes.length > 0 && cambiosAjenos(cambios).length === 0, chip: null, confirmar: 'Los he mirado: todo previsto', contenido: <Cambios cambios={cambios} desde={desde} hayHistorial={d.changes.length > 0} reintentar={`${base}/revision`} /> },
    { id: 'gasto', titulo: '¿Dónde se va dinero sin resultado?', hecho: false, chip: null, confirmar: 'Lo he mirado', contenido: <Comprobaciones audit={audit} base={base} /> }
  ];
  const nivel = a.level ? `nivel ${a.level}: cada ${cada} días` : `sin nivel: cada ${cada} días`;

  return (
    <Pantalla lectura>
      <OpenFoldOnHash accountId={accountId} vista="revision" />
      <Titulo contexto={[a.name ?? a.customerIdLabel, `toca cada ${cada} días`, ultima ? `última el ${day(ultima)}` : 'nunca se ha hecho'].join(' · ')} bajada="4 preguntas. Brain contesta lo que puede y te enseña cómo lo sabe. Tú confirmas el resto.">
        {cada === 14 ? 'Revisión quincenal' : cada === 7 ? 'Revisión semanal' : 'Revisión mensual'}
      </Titulo>
      <RevisionPasos clave={`ads-revision:${accountId}:${ultima ?? 'primera'}`} pasos={pasos} canEdit={canEdit} pie={`Al terminar, la próxima revisión queda para el ${day(d.suggestedNextReview)}.`}>
        <CloseReviewForm accountId={accountId} suggestedNext={d.suggestedNextReview} levelLabel={nivel} unread={{ audit: Boolean(audit?.audit && !audit.audit.readAt), plan: Boolean(margin?.reviewAt && !margin.reviewReadAt) }} />
      </RevisionPasos>
      <Fold id="comprobaciones" title="La revisión completa de Brain" summary={`${audit?.audit ? `${plural(audit.items.length, 'comprobación', 'comprobaciones')}, ` : ''}historial de cambios, margen, visibilidad, después del clic y pendientes de terceros.`}>
        {audit && signals && script ? <RevisionView d={d} canEdit={canEdit} audit={audit} signals={signals} script={script} margin={margin} visibility={visibility} today={today} cierreFuera /> : <Fallo que="la revisión completa" href={`${base}/revision`} />}
      </Fold>
    </Pantalla>
  );
}

const Respuestas = ({ p }: { p: PasoBrain }) => (
  <ul className="flex flex-col gap-1.5">
    {p.respuestas.map((r) => <li key={r.texto}><strong className={cn(TONO[r.tono])}>{r.texto}</strong> {r.detalle}</li>)}
  </ul>
);

const QUIEN: Record<string, string> = { google: 'Google', cliente: 'El cliente' };
function Cambios({ cambios, desde, hayHistorial, reintentar }: { cambios: CambioLinea[] | null; desde: string; hayHistorial: boolean; reintentar: string }) {
  if (!cambios) return <Fallo que="los cambios" href={reintentar} />;
  if (!hayHistorial && !cambios.length) return <p>Brain aún no ha descargado el historial de cambios. Míralo en Google Ads.</p>;
  const ajenos = cambiosAjenos(cambios);
  const de = (q: string) => cambios.filter((c) => c.actor === q).length;
  const otros = cambios.length - de('agencia') - de('cliente') - de('google');
  if (!ajenos.length) return <p>{cambios.length ? `${plural(cambios.length, 'cambio')} desde el ${day(desde)}, todos de la agencia.` : `Ningún cambio desde el ${day(desde)}.`}</p>;
  const partes = [`${num(de('agencia'))} de la agencia`, `${num(de('cliente'))} del cliente`, `${num(de('google'))} de Google`, ...(otros ? [`${num(otros)} sin identificar`] : [])];
  return (
    <>
      <p>{plural(cambios.length, 'cambio')} desde el {day(desde)}: {partes.join(', ')}. Mira solo los que no son de la agencia.</p>
      <ul className="flex flex-col gap-1.5 text-sm">
        {ajenos.slice(0, 5).map((c, i) => <li key={i} className="rounded-lg bg-secondary/50 px-3.5 py-2.5">{day(c.at.slice(0, 10))} · <strong>{QUIEN[c.actor] ?? 'Sin identificar'}</strong>: {c.texto}</li>)}
      </ul>
      <a href="#cambios" className={cn(enlace, 'self-start text-sm')}>{ajenos.length > 5 ? `Ver los ${num(ajenos.length)} y quién los hizo` : 'Ver el historial completo'}</a>
      <p className="text-sm text-muted-foreground">¿Hay algo raro? Apúntalo en <a href="#cierre" className="font-medium text-brand underline underline-offset-4">pendientes</a> antes de seguir.</p>
    </>
  );
}

function Comprobaciones({ audit, base }: { audit: AuditView | null; base: string }) {
  if (!audit) return <Fallo que="las comprobaciones" href={`${base}/revision`} />;
  if (!audit.audit) return <p>Brain aún no ha hecho la revisión completa de esta cuenta. <a href="#dinero" className={enlace}>Ver cómo hacerla</a></p>;
  const mal = audit.items.filter((i) => i.status === 'mal').length;
  return (
    <>
      <p>La revisión completa del {day(audit.audit.createdAt.slice(0, 10))} dio por buenas {num(audit.counts.bien)} de {num(audit.items.length)} comprobaciones.{audit.counts.noComprobado > 0 && ` ${num(audit.counts.noComprobado)} están sin comprobar.`}{mal > 0 && ' De las que fallan, estas importan más:'}</p>
      {mal > 0 && (
        <ul className="flex flex-col gap-1.5 text-sm">
          {audit.top.slice(0, 3).map((i) => (
            <li key={i.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-secondary/50 px-3.5 py-2.5">
              <span className="min-w-0 flex-1 basis-60"><strong className="block">{i.title}</strong>{i.lines[0] && <span className="text-muted-foreground">{i.lines[0]}</span>}</span>
              <ChipConfianza valor={i.needsConfirmation ? 'por_comprobar' : 'confirmado'} />
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2"><a href="#dinero" className={boton('borde')}>Ver las {num(audit.items.length)} comprobaciones</a><Link href={`${base}/busquedas`} className={boton('borde')}>Ver las búsquedas</Link></div>
    </>
  );
}
