'use client';

// Puesta en marcha del cliente (14 dic 2026; docs/diseno/DISENO-PUESTA-EN-MARCHA-CLIENTE.md):
// - «Servicios»: qué se le hace al cliente y dónde se trabaja cada servicio, en un solo sitio (antes: la pestaña SEO,
//   y los servicios escondidos en «Más → Operaciones»; Google Ads no aparecía).
// - «Puesta en marcha»: los pasos para arrancar un cliente, sacados de sus datos, con un botón en cada uno.
// No hay datos nuevos: se reúne lo que ya existe (servicios de Operaciones, proyectos, cuentas de Ads, web, seguimiento).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, CircleCheck, CircleDashed, ExternalLink, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import type { FichaData } from './ficha-view';

export type ClientSetupView = {
  adsAccounts: { id: string; name: string; customerId: string }[];
  /** Seguimiento automático (Estrategia): nivel asignado, o null. */
  tracking: { planName: string; paused: boolean } | null;
  objectives: number;
  /** Estrategia del trimestre (Director): la última decisión. */
  direction: 'aprobada' | 'propuesta' | 'preparando' | null;
  directorOn: boolean;
  /** Su seguimiento vigila objetivos (no lo hace el nivel «Mantenimiento web»). */
  objectivesOn: boolean;
};

export type Go = (tab: 'operaciones' | 'webs' | 'estrategia' | 'servicios', sec?: string) => void;

type Step = { key: string; label: string; done: boolean; detail: string; action: { label: string; go?: () => void; href?: string } | null };

const WEB_SERVICES = new Set(['seo', 'web', 'mantenimiento']);

/**
 * Servicios que se le hacen de hecho pero no figuran como contratados (recorrido del 14 dic: CentrosDym tenía proyecto y
 * seguimiento SEO con solo «Google Ads» marcado). Se sugiere añadirlos; no se marcan solos.
 */
export function missingServices(data: FichaData): { key: string; why: string }[] {
  const keys = new Set(data.ops.services.map((x) => x.key));
  const out: { key: string; why: string }[] = [];
  const projects = data.work.projects.filter((p) => p.linkedById && p.status !== 'archived');
  if (!keys.has('seo') && projects.length) out.push({ key: 'seo', why: `tiene ${projects.length === 1 ? 'un proyecto SEO' : `${projects.length} proyectos SEO`}` });
  if (!keys.has('google_ads') && data.setup.adsAccounts.length) out.push({ key: 'google_ads', why: 'tiene una cuenta de Google Ads vinculada' });
  // WordPress conectado sin SEO: el SEO también lo usa para borradores, así que solo sugiere mantenimiento sin SEO.
  if (!keys.has('web') && !keys.has('mantenimiento') && !keys.has('seo') && !out.some((o) => o.key === 'seo') && data.connections.some((c) => c.kind === 'wordpress')) out.push({ key: 'mantenimiento', why: 'tiene su WordPress conectado' });
  return out.filter((x) => data.services.some((s) => s.key === x.key));
}

/** Horas al mes con la misma regla que el Director: la suma de los proyectos si alguno las tiene; si no, las del cliente. */
export function contractHours(data: FichaData): number | null {
  const withHours = data.work.projects.filter((p) => p.linkedById && p.monthlyHours != null);
  if (withHours.length) return withHours.reduce((n, p) => n + (p.monthlyHours ?? 0), 0);
  return data.ops.monthlyHours;
}

/**
 * Los pasos para arrancar un cliente, sacados de sus datos (también los puede leer un agente). Solo los que le aplican
 * (auditoría de Fable, 14 dic): el seguimiento, si tiene web o SEO; los objetivos, si su seguimiento los vigila; la
 * estrategia del trimestre, solo si tiene el Director encendido (no se empuja a pagar Opus).
 */
export function setupSteps(data: FichaData, go: Go): Step[] {
  const s = data.setup;
  const keys = data.ops.services.map((x) => x.key);
  const label = new Map(data.services.map((x) => [x.key, x.label]));
  const noResp = data.ops.services.filter((x) => !x.responsibleClickupId).map((x) => label.get(x.key) ?? x.key);
  const gsc = data.assets.some((a) => a.kind === 'search_console' && a.access === 'si');
  const needGsc = keys.some((k) => WEB_SERVICES.has(k));
  const needAds = keys.includes('google_ads');
  const googleMissing = [needGsc && !gsc ? 'Search Console' : null, needAds && !s.adsAccounts.length ? 'su cuenta de Google Ads' : null].filter(Boolean) as string[];
  const hours = contractHours(data);
  const fromProjects = data.work.projects.some((p) => p.linkedById && p.monthlyHours != null);
  const missing = missingServices(data);
  const steps: (Step | null)[] = [
    {
      key: 'servicios',
      label: 'Servicios contratados',
      // La sugerencia no reabre el paso: es un aviso, no un requisito.
      done: keys.length > 0,
      detail: missing.length
        ? `¿Falta ${missing.map((m) => label.get(m.key) ?? m.key).join(' y ')}? ${missing.map((m) => m.why).join('; ')}.`
        : keys.length
          ? keys.map((k) => label.get(k) ?? k).join(', ')
          : 'Marca qué se le hace (SEO, Google Ads, web…).',
      action: { label: missing.length ? 'Revisar servicios' : 'Elegir servicios', go: () => go('operaciones', 'servicios') }
    },
    { key: 'responsables', label: 'Un responsable por servicio', done: keys.length > 0 && noResp.length === 0, detail: noResp.length ? `Sin responsable: ${noResp.join(', ')}.` : keys.length ? 'Todos tienen responsable.' : 'Primero, los servicios.', action: { label: 'Asignar', go: () => go('operaciones', 'servicios') } },
    { key: 'horas', label: 'Horas al mes', done: hours != null, detail: hours != null ? `${hours} h/mes${fromProjects ? ' (de sus proyectos)' : ''}.` : 'Las horas que se le dedican al mes.', action: { label: 'Poner horas', go: () => go('operaciones', 'servicios') } },
    needGsc || needAds
      ? {
          key: 'google',
          label: 'Google conectado',
          done: googleMissing.length === 0,
          detail: googleMissing.length ? `Falta ${googleMissing.join(' y ')}.` : 'Datos de Google conectados.',
          action: needAds && !s.adsAccounts.length && !(needGsc && !gsc) ? { label: 'Vincular en Google Ads', href: '/dashboard/ads/cuentas' } : { label: 'Conectar', go: () => go('webs') }
        }
      : null,
    needGsc
      ? {
          key: 'seguimiento',
          label: 'Seguimiento automático',
          done: Boolean(s.tracking),
          detail: s.tracking ? `${s.tracking.planName}${s.tracking.paused ? ' (en pausa)' : ''}.` : data.isAdmin ? 'Comprobaciones gratuitas de la web y de Google, solas.' : 'Lo activa un administrador.',
          action: data.isAdmin || s.tracking ? { label: 'Activar', go: () => go('estrategia') } : null
        }
      : null,
    s.tracking && s.objectivesOn
      ? { key: 'objetivos', label: 'Objetivos medibles', done: s.objectives > 0, detail: s.objectives ? `${s.objectives} activo(s).` : 'Qué cifra queremos mover y para cuándo.', action: { label: 'Añadir', go: () => go('estrategia', 'objetivos') } }
      : null,
    s.directorOn
      ? {
          key: 'estrategia',
          label: 'Estrategia del trimestre',
          done: s.direction === 'aprobada',
          detail: s.direction === 'aprobada' ? 'Aprobada por Enric.' : s.direction === 'propuesta' ? 'Preparada: espera la aprobación de Enric.' : s.direction === 'preparando' ? 'Preparándose…' : data.isAdmin ? 'Pídela al Director de cuenta.' : 'La pide un administrador.',
          action: data.isAdmin || s.direction ? { label: s.direction ? 'Ver' : 'Preparar', go: () => go('estrategia', 'director') } : null
        }
      : null
  ];
  return steps.filter((x): x is Step => x !== null);
}

/**
 * Tarjeta «Puesta en marcha» del Resumen. Completa en los clientes en alta (onboarding); en los activos, solo si falta
 * algo; nunca en prospectos, pausados ni bajas. Se puede ocultar (se recuerda en este navegador).
 */
export function PuestaEnMarcha({ data, go }: { data: FichaData; go: Go }) {
  const steps = setupSteps(data, go);
  const done = steps.filter((x) => x.done).length;
  const storeKey = `kiju:setup-hidden:${data.client.id}`;
  const [hidden, setHidden] = useState(true);
  useEffect(() => setHidden(window.localStorage.getItem(storeKey) === '1'), [storeKey]);
  if (done === steps.length || hidden || !(data.client.status === 'activo' || data.client.status === 'onboarding')) return null;
  const next = steps.find((x) => !x.done && x.action) ?? null;
  return (
    <section className="rounded-xl border border-brand/30 bg-card p-4 shadow-xs" aria-labelledby="setup-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="setup-title" className="text-base font-semibold">
          Puesta en marcha
        </h2>
        <div className="flex items-center gap-3">
          <span className="text-sm tabular-nums text-muted-foreground">
            {done} de {steps.length}
          </span>
          <button
            type="button"
            className="text-muted-foreground hover:text-foreground"
            aria-label="Ocultar la puesta en marcha"
            onClick={() => {
              window.localStorage.setItem(storeKey, '1');
              setHidden(true);
            }}
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
        <div className="h-full rounded-full bg-brand" style={{ width: `${Math.round((done / steps.length) * 100)}%` }} />
      </div>
      <ol className="mt-3 divide-y">
        {steps.map((x) => (
          <li key={x.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            {x.done ? <CircleCheck className="size-4 shrink-0 text-success" aria-label="Hecho" /> : <CircleDashed className="size-4 shrink-0 text-muted-foreground" aria-label="Pendiente" />}
            <span className={x.done ? 'w-52 text-sm text-muted-foreground' : 'w-52 text-sm font-medium'}>{x.label}</span>
            <span className="min-w-0 flex-1 text-sm text-muted-foreground">{x.detail}</span>
            {!x.done && x.action && <StepButton action={x.action} primary={x === next} />}
          </li>
        ))}
      </ol>
    </section>
  );
}

function StepButton({ action, primary }: { action: NonNullable<Step['action']>; primary: boolean }) {
  const variant = primary ? 'default' : 'outline';
  if (action.href)
    return (
      <Button asChild size="sm" variant={variant}>
        <Link href={action.href}>
          {action.label} <ArrowRight aria-hidden />
        </Link>
      </Button>
    );
  return (
    <Button size="sm" variant={variant} onClick={action.go}>
      {action.label} <ArrowRight aria-hidden />
    </Button>
  );
}

// --- Pestaña «Servicios» ----------------------------------------------------------------------------------------

export function ServiciosTab({ data, go, seoProjects }: { data: FichaData; go: Go; seoProjects: React.ReactNode }) {
  const label = new Map(data.services.map((x) => [x.key, x.label]));
  const people = new Map(data.members.map((m) => [m.id, m.username]));
  const s = data.setup;
  const web = data.assets.find((a) => a.kind === 'web' && a.isPrimary) ?? data.assets.find((a) => a.kind === 'web');
  const wp = data.connections.find((c) => c.kind === 'wordpress');
  const ghl = data.connections.find((c) => c.kind === 'gohighlevel');
  const tracking = (
    <Row label="Seguimiento automático">
      {s.tracking ? (
        <button type="button" className="text-left hover:underline" onClick={() => go('estrategia', 'seguimiento')}>
          {s.tracking.planName}
          {s.tracking.paused ? ' · en pausa' : ''}
        </button>
      ) : (
        <button type="button" className="font-medium text-brand hover:underline" onClick={() => go('estrategia')}>
          Sin activar · Activar
        </button>
      )}
    </Row>
  );

  const where = (key: string) => {
    if (key === 'seo')
      return (
        <>
          <Row label="Proyectos SEO">
            {data.work.projects.length ? (
              <span className="flex flex-wrap gap-x-3">
                {data.work.projects.map((p) => (
                  <Link key={p.id} href={`/dashboard/projects/${p.id}`} className="text-brand hover:underline">
                    {p.name}
                    {p.monthlyHours != null ? ` · ${p.monthlyHours} h/mes` : ''}
                  </Link>
                ))}
              </span>
            ) : (
              <Link href={`/dashboard/projects/new?cliente=${encodeURIComponent(data.client.name)}`} className="font-medium text-brand hover:underline">
                Crear su proyecto SEO
              </Link>
            )}
          </Row>
          {tracking}
        </>
      );
    if (key === 'google_ads')
      return (
        <Row label="Cuentas de Google Ads">
          {s.adsAccounts.length ? (
            <span className="flex flex-wrap gap-x-3">
              {s.adsAccounts.map((a) => (
                <Link key={a.id} href={`/dashboard/ads/cuentas/${a.id}`} className="text-brand hover:underline">
                  {a.name || a.customerId}
                </Link>
              ))}
            </span>
          ) : (
            <Link href="/dashboard/ads/cuentas" className="font-medium text-brand hover:underline">
              Sin vincular · Vincular su cuenta
            </Link>
          )}
        </Row>
      );
    if (key === 'web' || key === 'mantenimiento')
      return (
        <>
          <Row label="Web">
            {web ? (
              <a href={web.value.startsWith('http') ? web.value : `https://${web.value}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand hover:underline">
                {web.value || web.label} <ExternalLink className="size-3" aria-hidden />
              </a>
            ) : (
              <button type="button" className="font-medium text-brand hover:underline" onClick={() => go('webs')}>
                Sin web · Añadirla
              </button>
            )}
          </Row>
          <Row label="Conexión WordPress">
            <button type="button" className="text-left hover:underline" onClick={() => go('webs')}>
              {wp ? (wp.status === 'ok' ? 'Conectada' : `Con problemas (${wp.status})`) : 'Sin conectar'}
            </button>
          </Row>
          {tracking}
        </>
      );
    if (key === 'gohighlevel')
      return (
        <Row label="Conexión GoHighLevel">
          <button type="button" className="text-left hover:underline" onClick={() => go('webs')}>
            {ghl ? (ghl.status === 'ok' ? 'Conectada' : `Con problemas (${ghl.status})`) : 'Sin conectar'}
          </button>
        </Row>
      );
    return (
      <Row label="Dónde se trabaja">
        <span className="text-muted-foreground">En sus encargos.</span>
      </Row>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {contractHours(data) != null ? `${contractHours(data)} h/mes contratadas en total.` : 'Sin horas al mes contratadas.'}
        </p>
        <Button size="sm" variant="outline" onClick={() => go('operaciones', 'servicios')}>
          <Plus aria-hidden /> Añadir o quitar servicios
        </Button>
      </div>
      {missingServices(data).length > 0 && (
        <p className="rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-sm">
          No figura como contratado, pero se le hace: {missingServices(data).map((m) => `${label.get(m.key) ?? m.key} (${m.why})`).join('; ')}.{' '}
          <button type="button" className="font-medium underline" onClick={() => go('operaciones', 'servicios')}>
            Añadirlo
          </button>
        </p>
      )}
      {data.ops.services.length === 0 ? (
        <div className="rounded-xl border border-dashed p-6 text-center">
          <p className="font-medium">Todavía no tiene servicios contratados</p>
          <p className="mt-1 text-sm text-muted-foreground">Marca qué se le hace (SEO, Google Ads, web…) y quién lo lleva.</p>
          <Button size="sm" className="mt-3" onClick={() => go('operaciones', 'servicios')}>
            Elegir servicios
          </Button>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.ops.services.map((x) => (
            <section key={x.key} className="rounded-xl border bg-card p-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold">{label.get(x.key) ?? x.key}</h3>
                {x.responsibleClickupId ? <Badge tone="neutral">{people.get(x.responsibleClickupId) ?? 'Responsable'}</Badge> : <Badge tone="warning">Sin responsable</Badge>}
              </div>
              <dl className="mt-2 space-y-1.5 text-sm">{where(x.key)}</dl>
            </section>
          ))}
        </div>
      )}
      <section aria-labelledby="seo-projects" className="space-y-2">
        <h3 id="seo-projects" className="text-sm font-semibold">
          Proyectos SEO
        </h3>
        {seoProjects}
      </section>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-3">
      <dt className="w-44 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}
