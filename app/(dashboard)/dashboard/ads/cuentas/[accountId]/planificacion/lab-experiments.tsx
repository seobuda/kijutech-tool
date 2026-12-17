'use client';

// ADS-17-LABUI · Planificación → Resultados → «Experimentos manuales» (T42 anuncios, T48 semanas alternas, T50 experimento
// de Google). Plegado y sin pedir nada hasta abrirlo. Crear, editar el borrador, empezar, apuntar semanas o cifras,
// simular con datos inventados, ver el cuerpo de la API (vista previa, nunca se envía), cerrar y cancelar.
// Permisos en el servidor (`lib/ads/lab/actions.ts`): simular y la vista previa piden «view»; lo demás, «edit». Quien solo
// ve, ve sin botones de cambio. Nada escribe en Google Ads: el cambio lo hace una persona a mano.
// Ayudantes puros exportados: los prueba tests/ads-experiments-ui.test.ts.
import { useState } from 'react';
import { FlaskConical, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import { SIN_GUARDAR_ATTR } from '@/lib/ads/vistas';
import { day, money, num, pct } from '@/lib/ads/format';
import {
  cancelAdsLabExperimentAction,
  createAdsLabExperimentAction,
  finishAdsLabExperimentAction,
  getAdsLabPayloadAction,
  recordAdsLabArmsAction,
  recordAdsLabWeekAction,
  simulateAdsLabExperimentAction,
  startAdsLabExperimentAction,
  updateAdsLabExperimentAction
} from '@/lib/ads/lab/actions';
import { LAB_KIND_LABELS, LAB_RULES, LAB_VERDICT_LABELS, type ArmTotals, type LabExperimentKind, type LabPayloadPreview, type LabSimulation, type LabView } from '@/lib/ads/lab';
import type { LabExperimentView } from '@/lib/ads/lab';
import { Flash } from './plan-section';
import { LAB_SELECT, LAB_TEXTAREA, LabField, labDates, useLabRun, useLabView } from './lab-shared';

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';
type Campaign = { nativeId: string; name: string | null };

// --- Ayudantes puros ----------------------------------------------------------------------------------------------------

export type LabAction = 'editar' | 'empezar' | 'semana' | 'cifras' | 'simular' | 'vista_previa' | 'cerrar' | 'cancelar';

export const LAB_ACTION_LABEL: Record<LabAction, string> = {
  editar: 'Editar borrador',
  empezar: 'Empezar',
  semana: 'Apuntar semana',
  cifras: 'Apuntar cifras',
  simular: 'Simular',
  vista_previa: 'Ver cuerpo de la API',
  cerrar: 'Cerrar y evaluar',
  cancelar: 'Cancelar'
};

/** Estado de un experimento con su tono; cerrado, con el veredicto. */
export function labStatus(e: Pick<LabExperimentView, 'status' | 'evaluation'>): { label: string; tone: Tone } {
  if (e.status === 'borrador') return { label: 'borrador', tone: 'neutral' };
  if (e.status === 'en_curso') return { label: 'en curso', tone: 'warning' };
  if (e.status === 'cancelado') return { label: 'cancelado', tone: 'neutral' };
  const v = e.evaluation?.verdict ?? 'no_concluyente';
  return { label: LAB_VERDICT_LABELS[v], tone: v === 'a_favor' ? 'success' : v === 'en_contra' ? 'danger' : 'neutral' };
}

/** Semanas ya terminadas y sin leads apuntados (solo semanas alternas en curso). */
export function labPendingWeeks(e: LabExperimentView, today: string) {
  if (e.kind !== 'semanas_alternas' || e.status !== 'en_curso') return [];
  return e.calendar.filter((l) => !l.recorded && l.weekEnd < today);
}

/** Qué controles salen. Sin permiso de edición, solo lo de lectura (simular y la vista previa). */
export function labActions(e: LabExperimentView, canEdit: boolean, today: string): LabAction[] {
  const out: LabAction[] = [];
  const open = e.status === 'borrador' || e.status === 'en_curso';
  if (canEdit && e.status === 'borrador') {
    out.push('editar');
    if (e.design.reachable !== false) out.push('empezar');
  }
  if (canEdit && e.status === 'en_curso') {
    if (e.kind === 'semanas_alternas') {
      if (labPendingWeeks(e, today).length) out.push('semana');
    } else out.push('cifras');
  }
  if (open && e.design.baseline !== null && e.design.baseline > 0) out.push('simular');
  if (open && e.kind !== 'semanas_alternas') out.push('vista_previa');
  if (canEdit && e.status === 'en_curso') out.push('cerrar');
  if (canEdit && open) out.push('cancelar');
  return out;
}

/** La siguiente acción de la fila (texto y tono). Solo orienta: nada se ejecuta solo. */
export function labNextStep(e: LabExperimentView, today: string): { label: string; tone: Tone } {
  if (e.status === 'cancelado') return { label: 'Cancelado', tone: 'neutral' };
  if (e.status === 'terminado') return { label: 'Cerrado', tone: 'neutral' };
  if (e.status === 'borrador') return e.design.reachable === false ? { label: 'Revisar el diseño', tone: 'danger' } : { label: 'Empezar y hacer el cambio a mano', tone: 'info' };
  if (e.kind === 'semanas_alternas') {
    const n = labPendingWeeks(e, today).length;
    if (n) return { label: n === 1 ? 'Apuntar 1 semana' : `Apuntar ${n} semanas`, tone: 'warning' };
    if (today > e.endsOn) return { label: 'Cerrar y evaluar', tone: 'info' };
    const now = e.calendar.find((l) => l.current);
    return { label: now ? now.action : 'Esperar', tone: 'neutral' };
  }
  if (!e.arms) return { label: 'Apuntar cifras', tone: 'warning' };
  if (e.evaluationNow.verdict !== 'esperar' || today > e.endsOn) return { label: 'Cerrar y evaluar', tone: 'info' };
  return { label: 'Esperar al horizonte', tone: 'neutral' };
}

/** Cifras de la evaluación en la unidad de cada tipo, o null si aún no hay. */
export function labFigures(e: LabExperimentView, currency: string | null): string | null {
  const ev = e.evaluationNow;
  if (ev.control === null && ev.test === null) return null;
  const p = ev.p === null ? '' : ` · p = ${num(ev.p, 3)}`;
  if (e.kind === 'semanas_alternas') return `Encendida ${num(ev.test, 1)} · apagada ${num(ev.control, 1)} leads/semana${p}`;
  if (e.kind === 'anuncios') return `Conv./impr.: control ${pct(ev.control, 2)} · prueba ${pct(ev.test, 2)}${p}`;
  if (e.metric === 'cpl') return `CPL: control ${money(ev.control, currency)} · prueba ${money(ev.test, currency)}${p}`;
  return `Conv. por 1.000 impr.: control ${num(ev.control, 2)} · prueba ${num(ev.test, 2)}${p}`;
}

/** Resumen de la simulación, siempre con su advertencia de datos inventados. */
export function labSimulationText(s: LabSimulation): string {
  if (!s.runs || s.power === null) return labDates(s.note);
  return `Con un efecto del ${pct(Math.abs(s.effect))}, lo detecta ${pct(s.power)} de las veces; con ninguno, falsa alarma ${pct(s.falseAlarm)}. ${s.runs} repeticiones con datos inventados.`;
}

/** Recuento del plegado cerrado. */
export function labExperimentsSummary(list: LabExperimentView[]): string {
  if (!list.length) return 'ninguno';
  const by = (s: string) => list.filter((e) => e.status === s).length;
  return `${by('en_curso')} en curso · ${by('borrador')} borradores · ${by('terminado')} cerrados`;
}

export type LabDraft = {
  kind: LabExperimentKind;
  title: string;
  hypothesis: string;
  startsOn: string;
  campaignIds: string[];
  weeks: string;
  subject: string;
  metric: string;
  baseline: string;
  impressionsPerWeek: string;
  minEffect: string;
  nativeType: string;
  split: string;
  durationWeeks: string;
  adGroupId: string;
  headlines: string;
  descriptions: string;
  finalUrl: string;
  /** Semanas alternas: si la primera va encendida. null = al azar (lo decide el laboratorio); al editar se conserva. */
  firstOn: boolean | null;
};

export function emptyLabDraft(kind: LabExperimentKind, today: string): LabDraft {
  return {
    kind,
    title: '',
    hypothesis: '',
    startsOn: today,
    campaignIds: [],
    weeks: '6',
    subject: 'marca',
    metric: kind === 'nativo' ? 'cpl' : kind === 'anuncios' ? 'conv_por_impresion' : 'leads_totales',
    baseline: '',
    impressionsPerWeek: '',
    minEffect: num(LAB_RULES.defaultMinEffect * 100, 0),
    nativeType: 'puja',
    split: '50',
    durationWeeks: '',
    adGroupId: '',
    headlines: '',
    descriptions: '',
    finalUrl: '',
    firstOn: null
  };
}

const plain = (v: number | null | undefined, max = 4) => (v === null || v === undefined ? '' : num(v, max).replace(/\./g, ''));
const daysOf = (from: string, to: string) => Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000) + 1;

/** El borrador guardado, de vuelta al formulario (solo se edita un borrador). */
export function labDraftFrom(e: LabExperimentView): LabDraft {
  const d = emptyLabDraft(e.kind, e.startsOn);
  return {
    ...d,
    title: e.title,
    hypothesis: e.hypothesis ?? '',
    campaignIds: [...e.campaignIds],
    weeks: e.kind === 'semanas_alternas' ? String(e.weeks.length) : d.weeks,
    subject: e.subject ?? d.subject,
    metric: e.metric,
    baseline: e.kind === 'anuncios' ? plain(e.design.baseline === null ? null : e.design.baseline * 100) : plain(e.design.baseline),
    minEffect: plain(e.design.minEffect * 100, 1),
    nativeType: e.nativeType ?? d.nativeType,
    split: e.split === null ? d.split : String(e.split),
    durationWeeks: e.kind === 'nativo' ? String(Math.round(daysOf(e.startsOn, e.endsOn) / 7)) : '',
    // El laboratorio no guarda las impresiones por semana: se deducen del horizonte (da las mismas semanas al guardar).
    impressionsPerWeek: e.kind === 'anuncios' && e.design.unitsPerArm && e.design.weeksNeeded ? String(Math.ceil((2 * e.design.unitsPerArm) / e.design.weeksNeeded)) : '',
    adGroupId: e.adGroupId ?? '',
    headlines: e.variant?.headlines.join('\n') ?? '',
    descriptions: e.variant?.descriptions.join('\n') ?? '',
    finalUrl: e.variant?.finalUrl ?? '',
    firstOn: e.firstOn
  };
}

const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
const opt = (s: string) => (s.trim() === '' ? undefined : s.trim());

/** Lo que se envía a la acción: solo los campos de ese tipo. El servidor valida todo (números a la española). */
export function labInputFrom(d: LabDraft): Record<string, unknown> {
  const common = { kind: d.kind, title: d.title.trim(), hypothesis: opt(d.hypothesis), startsOn: d.startsOn, campaignIds: d.campaignIds, baseline: opt(d.baseline), minEffect: opt(d.minEffect) };
  if (d.kind === 'semanas_alternas') return { ...common, weeks: opt(d.weeks), subject: d.subject, metric: d.metric, ...(typeof d.firstOn === 'boolean' ? { firstOn: d.firstOn } : {}) };
  if (d.kind === 'anuncios')
    return { ...common, campaignIds: d.campaignIds.slice(0, 1), adGroupId: d.adGroupId.trim(), impressionsPerWeek: opt(d.impressionsPerWeek), variant: { headlines: lines(d.headlines), descriptions: lines(d.descriptions), finalUrl: d.finalUrl.trim() } };
  return { ...common, campaignIds: d.campaignIds.slice(0, 1), nativeType: d.nativeType, metric: d.metric, split: opt(d.split), durationWeeks: opt(d.durationWeeks) };
}

export type ArmDraft = Record<keyof ArmTotals, string>;
export const ARM_FIELDS: { key: keyof ArmTotals; label: string }[] = [
  { key: 'impressions', label: 'Impresiones' },
  { key: 'clicks', label: 'Clics' },
  { key: 'conversions', label: 'Conversiones' },
  { key: 'cost', label: 'Coste' }
];
export function armDraftFrom(a: ArmTotals | null | undefined): ArmDraft {
  return { impressions: plain(a?.impressions), clicks: plain(a?.clicks), conversions: plain(a?.conversions), cost: plain(a?.cost, 2) };
}

const campaignName = (c: Campaign) => c.name || `Campaña ${c.nativeId}`;

// --- Formulario --------------------------------------------------------------------------------------------------------

function CampaignPicker({ d, set, campaigns }: { d: LabDraft; set: (p: Partial<LabDraft>) => void; campaigns: Campaign[] }) {
  if (!campaigns.length) return <p className="text-xs text-muted-foreground">Sin campañas descargadas en esta cuenta.</p>;
  if (d.kind !== 'semanas_alternas')
    return (
      <LabField label="Campaña" required>
        <select className={LAB_SELECT} value={d.campaignIds[0] ?? ''} onChange={(e) => set({ campaignIds: e.target.value ? [e.target.value] : [] })} required>
          <option value="">Elige una</option>
          {campaigns.map((c) => (
            <option key={c.nativeId} value={c.nativeId}>
              {campaignName(c)}
            </option>
          ))}
        </select>
      </LabField>
    );
  return (
    <fieldset className="text-xs">
      <legend>Campañas que se encienden y apagan *</legend>
      <div className="mt-1 max-h-32 space-y-1 overflow-auto rounded-md border p-2">
        {campaigns.map((c) => (
          <label key={c.nativeId} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={d.campaignIds.includes(c.nativeId)}
              onChange={(e) => set({ campaignIds: e.target.checked ? [...d.campaignIds, c.nativeId].slice(0, LAB_RULES.maxCampaigns) : d.campaignIds.filter((x) => x !== c.nativeId) })}
            />
            {campaignName(c)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function LabExperimentForm({ initial, campaigns, pending, submitLabel, onSubmit, onCancel, lockKind = false }: { initial: LabDraft; campaigns: Campaign[]; pending: boolean; submitLabel: string; onSubmit: (d: LabDraft) => void; onCancel: () => void; lockKind?: boolean }) {
  const [d, setD] = useState<LabDraft>(initial);
  const [dirty, setDirty] = useState(false);
  const set = (p: Partial<LabDraft>) => {
    setD((x) => ({ ...x, ...p }));
    setDirty(true);
  };
  const dirtyAttr = dirty ? { [SIN_GUARDAR_ATTR]: '' } : {};
  return (
    <form
      {...dirtyAttr}
      className="space-y-3 rounded-lg border bg-muted/30 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(d);
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <LabField label="Tipo" required>
          <select className={LAB_SELECT} value={d.kind} disabled={lockKind} onChange={(e) => set({ ...emptyLabDraft(e.target.value as LabExperimentKind, d.startsOn), title: d.title, hypothesis: d.hypothesis })}>
            {(Object.keys(LAB_KIND_LABELS) as LabExperimentKind[]).map((k) => (
              <option key={k} value={k}>
                {LAB_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </LabField>
        <LabField label="Título" required className="min-w-56 flex-1">
          <Input value={d.title} onChange={(e) => set({ title: e.target.value })} maxLength={LAB_RULES.titleMax} required />
        </LabField>
        <LabField label="Inicio" required>
          <Input type="date" value={d.startsOn} onChange={(e) => set({ startsOn: e.target.value })} required />
        </LabField>
      </div>
      <LabField label="Hipótesis">
        <textarea className={LAB_TEXTAREA} value={d.hypothesis} onChange={(e) => set({ hypothesis: e.target.value })} maxLength={LAB_RULES.hypothesisMax} />
      </LabField>
      <CampaignPicker d={d} set={set} campaigns={campaigns} />

      <div className="flex flex-wrap items-end gap-3">
        {d.kind === 'semanas_alternas' && (
          <>
            <LabField label="Qué se apaga">
              <select className={LAB_SELECT} value={d.subject} onChange={(e) => set({ subject: e.target.value })}>
                <option value="marca">Marca</option>
                <option value="socios">Socios de búsqueda</option>
                <option value="remarketing">Remarketing</option>
                <option value="otro">Otro</option>
              </select>
            </LabField>
            <LabField label={`Semanas (par, ${LAB_RULES.alternateMinWeeks}-${LAB_RULES.alternateMaxWeeks})`} required>
              <Input inputMode="numeric" className="w-24" value={d.weeks} onChange={(e) => set({ weeks: e.target.value })} required />
            </LabField>
            <LabField label="Métrica">
              <select className={LAB_SELECT} value={d.metric} onChange={(e) => set({ metric: e.target.value })}>
                <option value="leads_totales">Leads totales del CRM</option>
                <option value="leads_cualificados">Leads cualificados</option>
              </select>
            </LabField>
            <LabField label="Leads por semana hoy">
              <Input inputMode="decimal" className="w-28" value={d.baseline} onChange={(e) => set({ baseline: e.target.value })} />
            </LabField>
          </>
        )}
        {d.kind === 'anuncios' && (
          <>
            <LabField label="Grupo de anuncios (ID)" required>
              <Input inputMode="numeric" className="w-40" value={d.adGroupId} onChange={(e) => set({ adGroupId: e.target.value })} required />
            </LabField>
            <LabField label="Conv./impr. hoy (%)" required>
              <Input inputMode="decimal" className="w-28" value={d.baseline} onChange={(e) => set({ baseline: e.target.value })} required />
            </LabField>
            <LabField label="Impresiones por semana">
              <Input inputMode="numeric" className="w-32" value={d.impressionsPerWeek} onChange={(e) => set({ impressionsPerWeek: e.target.value })} />
            </LabField>
          </>
        )}
        {d.kind === 'nativo' && (
          <>
            <LabField label="Qué se prueba">
              <select className={LAB_SELECT} value={d.nativeType} onChange={(e) => set({ nativeType: e.target.value })}>
                <option value="puja">Estrategia de puja</option>
                <option value="ai_max">AI Max</option>
                <option value="concordancia">Concordancias</option>
                <option value="otro">Otro</option>
              </select>
            </LabField>
            <LabField label="Métrica">
              <select className={LAB_SELECT} value={d.metric} onChange={(e) => set({ metric: e.target.value })}>
                <option value="cpl">CPL</option>
                <option value="conversiones">Conversiones</option>
              </select>
            </LabField>
            <LabField label={`Tráfico a la prueba (%, ${LAB_RULES.nativeSplitMin}-${LAB_RULES.nativeSplitMax})`}>
              <Input inputMode="numeric" className="w-24" value={d.split} onChange={(e) => set({ split: e.target.value })} />
            </LabField>
            <LabField label="Conversiones por semana hoy">
              <Input inputMode="decimal" className="w-28" value={d.baseline} onChange={(e) => set({ baseline: e.target.value })} />
            </LabField>
            <LabField label="Semanas">
              <Input inputMode="numeric" className="w-20" value={d.durationWeeks} onChange={(e) => set({ durationWeeks: e.target.value })} placeholder="auto" />
            </LabField>
          </>
        )}
        <LabField label="Efecto mínimo (%)">
          <Input inputMode="decimal" className="w-24" value={d.minEffect} onChange={(e) => set({ minEffect: e.target.value })} />
        </LabField>
      </div>

      {d.kind === 'anuncios' && (
        <div className="grid gap-3 md:grid-cols-2">
          <LabField label="Títulos (3-15, uno por línea, ≤ 30 caracteres)" required>
            <textarea className={LAB_TEXTAREA} value={d.headlines} onChange={(e) => set({ headlines: e.target.value })} required />
          </LabField>
          <LabField label="Descripciones (2-4, una por línea, ≤ 90)" required>
            <textarea className={LAB_TEXTAREA} value={d.descriptions} onChange={(e) => set({ descriptions: e.target.value })} required />
          </LabField>
          <LabField label="URL final (https://)" required className="md:col-span-2">
            <Input type="url" value={d.finalUrl} onChange={(e) => set({ finalUrl: e.target.value })} required />
          </LabField>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={pending || d.title.trim().length < 3}>
          {submitLabel}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={pending}>
          {dirty ? 'Descartar cambios' : 'Cerrar'}
        </Button>
      </div>
    </form>
  );
}

// --- Una fila ----------------------------------------------------------------------------------------------------------

function WeekForm({ e, today, pending, onSubmit }: { e: LabExperimentView; today: string; pending: boolean; onSubmit: (input: Record<string, string>) => void }) {
  const weeks = labPendingWeeks(e, today);
  const [f, setF] = useState({ weekStart: weeks[0]?.weekStart ?? '', leads: '', organicClicks: '', profileCalls: '', note: '' });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  return (
    <form
      {...(f.leads ? { [SIN_GUARDAR_ATTR]: '' } : {})}
      className="flex flex-wrap items-end gap-3"
      onSubmit={(ev) => {
        ev.preventDefault();
        onSubmit(f);
      }}
    >
      <LabField label="Semana" required>
        <select className={LAB_SELECT} value={f.weekStart} onChange={(ev) => set({ weekStart: ev.target.value })} required>
          {weeks.map((w) => (
            <option key={w.weekStart} value={w.weekStart}>
              {`${day(w.weekStart)} – ${day(w.weekEnd)} · ${w.on ? 'encendida' : 'apagada'}`}
            </option>
          ))}
        </select>
      </LabField>
      <LabField label="Leads del CRM" required>
        <Input inputMode="numeric" className="w-24" value={f.leads} onChange={(ev) => set({ leads: ev.target.value })} required />
      </LabField>
      <LabField label="Clics orgánicos">
        <Input inputMode="numeric" className="w-24" value={f.organicClicks} onChange={(ev) => set({ organicClicks: ev.target.value })} />
      </LabField>
      <LabField label="Llamadas de la ficha">
        <Input inputMode="numeric" className="w-24" value={f.profileCalls} onChange={(ev) => set({ profileCalls: ev.target.value })} />
      </LabField>
      <LabField label="Nota" className="min-w-40 flex-1">
        <Input value={f.note} onChange={(ev) => set({ note: ev.target.value })} maxLength={LAB_RULES.noteMax} />
      </LabField>
      <Button type="submit" size="sm" disabled={pending || !f.weekStart || f.leads.trim() === ''}>
        Guardar semana
      </Button>
    </form>
  );
}

function ArmsForm({ e, pending, onSubmit }: { e: LabExperimentView; pending: boolean; onSubmit: (input: { control: ArmDraft; test: ArmDraft }) => void }) {
  const [arms, setArms] = useState({ control: armDraftFrom(e.arms?.control), test: armDraftFrom(e.arms?.test) });
  const [dirty, setDirty] = useState(false);
  const filled = (['control', 'test'] as const).every((k) => ARM_FIELDS.every((f) => arms[k][f.key].trim() !== ''));
  return (
    <form
      {...(dirty ? { [SIN_GUARDAR_ATTR]: '' } : {})}
      className="space-y-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        onSubmit(arms);
      }}
    >
      <p className="text-xs text-muted-foreground">Totales acumulados de cada brazo, copiados del informe de Google Ads. Sustituyen a los anteriores.</p>
      {(['control', 'test'] as const).map((k) => (
        <fieldset key={k} className="flex flex-wrap items-end gap-3">
          <legend className="mb-1 text-xs font-medium">{k === 'control' ? 'Control' : 'Prueba'}</legend>
          {ARM_FIELDS.map((f) => (
            <LabField key={f.key} label={f.label} required>
              <Input
                inputMode="decimal"
                className="w-28"
                value={arms[k][f.key]}
                onChange={(ev) => {
                  setArms((x) => ({ ...x, [k]: { ...x[k], [f.key]: ev.target.value } }));
                  setDirty(true);
                }}
                required
              />
            </LabField>
          ))}
        </fieldset>
      ))}
      <Button type="submit" size="sm" disabled={pending || !filled}>
        Guardar cifras
      </Button>
    </form>
  );
}

function Calendar({ e }: { e: LabExperimentView }) {
  if (!e.calendar.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-xs">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="py-1 pr-2 font-medium">Semana</th>
            <th className="pr-2 font-medium">Estado</th>
            <th className="pr-2 font-medium">Qué hacer</th>
            <th className="text-right font-medium">Leads</th>
          </tr>
        </thead>
        <tbody>
          {e.calendar.map((l, i) => (
            <tr key={l.weekStart} className={`border-t ${l.current ? 'font-medium' : ''}`}>
              <td className="py-1 pr-2">{`${day(l.weekStart)} – ${day(l.weekEnd)}`}</td>
              <td className="pr-2">{l.on ? 'encendida' : 'apagada'}</td>
              <td className="pr-2">{l.action}</td>
              <td className="text-right tabular-nums">{num(e.weeks[i]?.leads ?? null, 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LabExperimentRow({ accountId, e, today, currency, canEdit, campaigns, onReplace }: { accountId: string; e: LabExperimentView; today: string; currency: string | null; canEdit: boolean; campaigns: Campaign[]; onReplace: (x: LabExperimentView) => void }) {
  const { pending, msg, setMsg, run } = useLabRun();
  const [panel, setPanel] = useState<LabAction | null>(null);
  const [reason, setReason] = useState('');
  const [effect, setEffect] = useState('');
  const [sim, setSim] = useState<LabSimulation | null>(null);
  const [payload, setPayload] = useState<LabPayloadPreview | null | undefined>(undefined);
  const st = labStatus(e);
  const next = labNextStep(e, today);
  const actions = labActions(e, canEdit, today);
  const figures = labFigures(e, currency);
  const done = (x: { experiment: LabExperimentView }) => {
    onReplace(x.experiment);
    setPanel(null);
    setReason('');
  };
  const open = (a: LabAction) => {
    setMsg(null);
    if (a === 'empezar') return run(() => startAdsLabExperimentAction(accountId, e.id), done);
    if (a === 'vista_previa') {
      setPanel(panel === a ? null : a);
      if (payload === undefined) run(() => getAdsLabPayloadAction(accountId, e.id), (r) => setPayload(r.payload), 'Vista previa preparada. No se envía.');
      return;
    }
    setPanel(panel === a ? null : a);
  };

  return (
    <li id={`lab-${e.id}`} className="border-b last:border-b-0">
      <details>
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="font-medium">{e.title}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {LAB_KIND_LABELS[e.kind]} · {day(e.startsOn)} – {day(e.endsOn)}
            </span>
          </span>
          <Badge tone={st.tone}>{st.label}</Badge>
          <Badge tone={next.tone}>{next.label}</Badge>
        </summary>
        <div className="space-y-3 border-t bg-muted/20 px-3 py-3 text-sm">
          {e.hypothesis && <p>{e.hypothesis}</p>}
          <p className="text-xs text-muted-foreground">Campañas: {e.campaignNames.join(', ') || '—'}</p>
          <div>
            <p>{labDates(e.evaluationNow.text)}</p>
            {figures && <p className="text-xs tabular-nums text-muted-foreground">{figures}</p>}
            {e.cancelReason && <p className="text-xs text-muted-foreground">Motivo: {e.cancelReason}</p>}
          </div>
          {e.design.notes.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
              {e.design.notes.map((n) => (
                <li key={n}>{labDates(n)}</li>
              ))}
            </ul>
          )}
          <Calendar e={e} />

          {actions.length > 0 && (
            <div role="group" aria-label="Acciones del experimento" className="flex flex-wrap gap-1.5">
              {actions.map((a) => (
                <Button key={a} type="button" size="sm" variant={a === 'cancelar' ? 'ghost' : panel === a ? 'default' : 'outline'} disabled={pending} aria-expanded={a === 'empezar' ? undefined : panel === a} onClick={() => open(a)}>
                  {LAB_ACTION_LABEL[a]}
                </Button>
              ))}
            </div>
          )}

          {panel === 'editar' && (
            <LabExperimentForm
              initial={labDraftFrom(e)}
              campaigns={campaigns}
              pending={pending}
              submitLabel="Guardar borrador"
              onCancel={() => setPanel(null)}
              onSubmit={(d) => run(() => updateAdsLabExperimentAction(accountId, e.id, labInputFrom(d)), done)}
            />
          )}
          {panel === 'semana' && <WeekForm e={e} today={today} pending={pending} onSubmit={(input) => run(() => recordAdsLabWeekAction(accountId, e.id, input), done)} />}
          {panel === 'cifras' && <ArmsForm e={e} pending={pending} onSubmit={(input) => run(() => recordAdsLabArmsAction(accountId, e.id, input), done)} />}
          {panel === 'simular' && (
            <form
              className="space-y-2"
              onSubmit={(ev) => {
                ev.preventDefault();
                const n = effect.trim() === '' ? undefined : Number(effect.replace(',', '.'));
                run(() => simulateAdsLabExperimentAction(accountId, e.id, { effectPct: n }), (r) => setSim(r.simulation), 'Simulación hecha. No se guarda.');
              }}
            >
              <div className="flex flex-wrap items-end gap-2">
                <LabField label="Efecto supuesto (%)">
                  <Input inputMode="decimal" className="w-24" value={effect} onChange={(ev) => setEffect(ev.target.value)} placeholder={num(e.design.minEffect * 100, 0)} />
                </LabField>
                <Button type="submit" size="sm" disabled={pending}>
                  Simular
                </Button>
                <Badge tone="neutral">datos inventados</Badge>
              </div>
              {sim && <p className="text-xs">{labSimulationText(sim)}</p>}
            </form>
          )}
          {panel === 'vista_previa' && payload !== undefined && (
            <div className="space-y-1">
              <Badge tone="info">vista previa · no se envía</Badge>
              {payload ? (
                <>
                  <p className="text-xs text-muted-foreground">
                    {payload.note} {payload.verify}
                  </p>
                  <pre className="max-h-64 overflow-auto rounded-md bg-muted/50 p-2 text-xs">{JSON.stringify(payload.steps, null, 2)}</pre>
                </>
              ) : (
                <p className="text-xs text-muted-foreground">Este tipo no tiene cuerpo de la API.</p>
              )}
            </div>
          )}
          {panel === 'cerrar' && (
            <div role="group" aria-label="Confirmar cerrar el experimento" className="space-y-2 rounded-lg border bg-muted/40 p-3">
              <p>{e.evaluationNow.verdict === 'esperar' ? 'Aún no llega al horizonte: al cerrarlo saldrá «no concluyente».' : 'Se guarda el veredicto y ya no se apuntan más cifras.'}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" disabled={pending} onClick={() => run(() => finishAdsLabExperimentAction(accountId, e.id), done)}>
                  Cerrar el experimento
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setPanel(null)}>
                  Volver
                </Button>
              </div>
            </div>
          )}
          {panel === 'cancelar' && (
            <div role="group" aria-label="Confirmar cancelar el experimento" className="space-y-2 rounded-lg border bg-muted/40 p-3">
              <p>Se cancela sin veredicto. Si cambiaste algo en Google Ads, déjalo como estaba a mano.</p>
              <div className="flex flex-wrap items-end gap-2">
                <LabField label="Motivo" className="min-w-56 flex-1">
                  <Input value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={LAB_RULES.noteMax} />
                </LabField>
                <Button type="button" size="sm" variant="destructive" disabled={pending} onClick={() => run(() => cancelAdsLabExperimentAction(accountId, e.id, reason.trim() || null), done)}>
                  Cancelar el experimento
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setPanel(null)}>
                  Volver
                </Button>
              </div>
            </div>
          )}
          <Flash msg={msg} />
        </div>
      </details>
    </li>
  );
}

// --- Panel -------------------------------------------------------------------------------------------------------------

/** Plegado de la vista Resultados. `initialView` solo para pruebas: en la página se carga al abrir. */
export function LabExperimentsPanel({ accountId, canEdit, initialView = null }: { accountId: string; canEdit: boolean; initialView?: LabView | null }) {
  const { view, setView, error, loading, load, onToggle } = useLabView(accountId, initialView);
  const { pending, msg, run } = useLabRun();
  const [creating, setCreating] = useState(false);
  const replace = (x: LabExperimentView) => setView((v) => (v ? { ...v, experiments: v.experiments.map((e) => (e.id === x.id ? x : e)) } : v));
  return (
    <details className="mt-4 rounded-lg border p-3 text-sm" onToggle={(ev) => onToggle(ev.currentTarget.open)}>
      <summary className="cursor-pointer font-medium">
        <FlaskConical className="mr-1 inline size-4 align-text-bottom" aria-hidden />
        Experimentos manuales · {view ? labExperimentsSummary(view.experiments) : 'abrir para cargar'}
      </summary>
      <div className="mt-3 space-y-3">
        {loading && !view && <p role="status" className="text-xs text-muted-foreground">Cargando…</p>}
        {error && (
          <div className="flex flex-wrap items-center gap-2">
            <Flash msg={{ ok: false, text: error }} />
            <Button type="button" size="sm" variant="outline" onClick={load} disabled={loading}>
              Reintentar
            </Button>
          </div>
        )}
        {view && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && !creating && (
                <Button type="button" size="sm" variant="outline" onClick={() => setCreating(true)}>
                  <Plus aria-hidden /> Nuevo experimento
                </Button>
              )}
              {view.simulated && <Badge tone="neutral">cuenta simulada</Badge>}
              <span className="text-xs text-muted-foreground">Nada se envía a Google Ads: el cambio lo haces tú.</span>
            </div>
            {canEdit && creating && (
              <LabExperimentForm
                initial={emptyLabDraft('semanas_alternas', view.today)}
                campaigns={view.campaigns}
                pending={pending}
                submitLabel="Guardar borrador"
                onCancel={() => setCreating(false)}
                onSubmit={(d) =>
                  run(
                    () => createAdsLabExperimentAction(accountId, labInputFrom(d)),
                    (r) => {
                      setView((v) => (v ? { ...v, experiments: [r.experiment, ...v.experiments] } : v));
                      setCreating(false);
                    }
                  )
                }
              />
            )}
            <Flash msg={msg} />
            {view.experiments.length ? (
              <ul aria-label="Experimentos manuales" className="max-h-[70vh] overflow-auto rounded-lg border">
                {view.experiments.map((e) => (
                  <LabExperimentRow key={e.id} accountId={accountId} e={e} today={view.today} currency={view.currency} canEdit={canEdit} campaigns={view.campaigns} onReplace={replace} />
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Ninguno todavía.{canEdit ? ' Crea uno con «Nuevo experimento».' : ''}</p>
            )}
          </>
        )}
      </div>
    </details>
  );
}
