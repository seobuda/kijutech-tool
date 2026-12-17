// Módulo Google Ads · embudo después del clic (LAN-07): diagnóstico para la revisión de planificación. Puro.
//
// Por página de destino con gasto: clics de Ads → sesiones de pago (GA4) → form_start → form_submit → conversiones de Ads.
// Cada paso solo se afirma con volumen suficiente y con el intervalo de Wilson (5.3), comparando la página con el resto de
// la cuenta. Salen tareas para el equipo web o comprobaciones de medición, en texto para hacerlas a mano: ni propuestas con
// predicción, ni cambios en Google Ads, ni envío de formularios. Si falta un dato, se dice qué falta y no se inventa.
// Este archivo solo importa TIPOS de plan-rules.ts: no hay ciclo en ejecución.
import type { PlanInput, PlanItemDraft } from '@/lib/ads/plan-rules';
import { wilson } from '@/lib/ads/plan-stats';
import { FUNNEL_RULES, type FunnelData, type FunnelPage } from '@/lib/ads/funnel/contract';
import { asFunnelData } from '@/lib/ads/funnel/report';
import { sanitizePath } from '@/lib/ads/funnel/privacy';

const CAP = 'LAN-07';
const TITLE = 'Embudo después del clic';
const pct = (v: number) => `${Math.round(v * 100)} %`;
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

function draft(status: PlanItemDraft['status'], kind: PlanItemDraft['kind'], title: string, extra: Partial<PlanItemDraft> = {}): PlanItemDraft {
  return { capability: CAP, section: 'terceros', kind, status, risk: 'R0', title, entityKey: '', lines: [], todo: [], exposure: null, prediction: null, priority: 0, actionKey: 'lan-07', campaignNativeIds: [], blockedUntil: null, data: {}, ...extra };
}
const unchecked = (reason: string, lines: string[] = []) => draft('no_comprobado', 'evidencia', `${TITLE}: sin comprobar`, { lines: [reason, ...lines] });

type AdsPage = { clicks: number; cost: number; conversions: number };
export type FunnelRow = FunnelPage & { ads: AdsPage | null };
export type FunnelStep = 'clic_sesion' | 'inicio' | 'abandono' | 'medicion';
export type FunnelFinding = { step: FunnelStep; path: string; line: string; todo: string; exposure: number | null };

/** Clics, coste y conversiones de Ads por ruta saneada (varias URL finales pueden caer en la misma ruta). */
export function adsByPath(rows: { url: string; clicks: number; cost: number; conversions: number }[]): Map<string, AdsPage> {
  const out = new Map<string, AdsPage>();
  for (const r of rows) {
    const path = sanitizePath(r.url);
    if (!path) continue;
    const p = out.get(path) ?? { clicks: 0, cost: 0, conversions: 0 };
    out.set(path, { clicks: p.clicks + (r.clicks || 0), cost: p.cost + (r.cost || 0), conversions: p.conversions + (r.conversions || 0) });
  }
  return out;
}

/** Tasa de la página frente al resto (Wilson): ¿claramente por debajo? */
function clearlyBelow(x: number, n: number, restX: number, restN: number, factor: number): boolean {
  if (n <= 0 || restN <= 0) return false;
  const w = wilson(Math.min(x, n), n);
  const restRate = Math.min(restX, restN) / restN;
  return restRate > 0 && w.high < restRate * factor;
}

/** Hallazgos por página. Pura y determinista (orden por gasto y luego por ruta). */
export function funnelFindings(data: FunnelData, ads: Map<string, AdsPage> | null): FunnelFinding[] {
  const R = FUNNEL_RULES;
  const rows: FunnelRow[] = data.pages.map((p) => ({ ...p, ads: ads?.get(p.path) ?? null }));
  const sum = (f: (r: FunnelRow) => number, skip?: FunnelRow) => rows.reduce((s, r) => s + (r === skip ? 0 : f(r)), 0);
  const out: FunnelFinding[] = [];
  const order = [...rows].sort((a, b) => (b.ads?.cost ?? 0) - (a.ads?.cost ?? 0) || b.sessions - a.sessions || a.path.localeCompare(b.path));
  for (const r of order) {
    const cost = r.ads ? round(r.ads.cost) : null;
    // 1. Clics → sesiones: la visita se pierde antes de medirse (redirección, página caída, consentimiento, etiqueta).
    if (r.ads && r.ads.clicks >= R.minClicks && r.sessions / r.ads.clicks < R.sessionsPerClickLow) {
      out.push({ step: 'clic_sesion', path: r.path, exposure: cost, line: `${r.path}: ${Math.round(r.ads.clicks)} clics de Ads y ${Math.round(r.sessions)} sesiones de pago en Analytics (${pct(r.sessions / r.ads.clicks)}).`, todo: 'Comprobar que la URL final no redirige ni pierde el gclid, que la etiqueta de Analytics carga y cómo cuenta el banner de cookies.' });
      continue; // con la base rota, los pasos siguientes no se pueden leer
    }
    // 2. Sesiones → form_start: la página no invita a empezar el formulario.
    if (data.seen.form_start && r.sessions >= R.minSessions && clearlyBelow(r.formStart, r.sessions, sum((x) => x.formStart, r), sum((x) => x.sessions, r), 0.5)) {
      out.push({ step: 'inicio', path: r.path, exposure: cost, line: `${r.path}: ${Math.round(r.sessions)} sesiones de pago y ${Math.round(r.formStart)} empiezan el formulario (${pct(r.formStart / r.sessions)}; el resto de páginas, ${pct(sum((x) => x.formStart, r) / Math.max(1, sum((x) => x.sessions, r)))}).`, todo: 'Tarea web: formulario visible sin bajar en móvil, oferta del anuncio repetida arriba y llamada a la acción clara.' });
      continue;
    }
    // 3. form_start → form_submit: lo empiezan y no lo envían (campos, validación, errores).
    if (data.seen.form_start && data.seen.form_submit && r.formStart >= R.minStarts && r.formSubmit / r.formStart < R.completionLow) {
      out.push({ step: 'abandono', path: r.path, exposure: cost, line: `${r.path}: ${Math.round(r.formStart)} empiezan el formulario y ${Math.round(r.formSubmit)} lo envían (${pct(r.formSubmit / r.formStart)}).`, todo: 'Tarea web: menos campos, revisar mensajes de error y validación en móvil, y probar el envío de punta a punta en un entorno de pruebas.' });
      continue;
    }
    // 4. form_submit → conversión de Ads: envíos que Google Ads no cuenta (medición).
    if (r.ads && data.seen.form_submit && r.formSubmit >= R.minSubmits && r.ads.conversions < r.formSubmit * R.conversionsPerSubmitLow) {
      out.push({ step: 'medicion', path: r.path, exposure: null, line: `${r.path}: ${Math.round(r.formSubmit)} envíos de formulario en Analytics y ${round(r.ads.conversions, 1)} conversiones en Ads.`, todo: 'Revisar la acción de conversión del formulario en Google Ads (importada de Analytics o etiqueta propia) antes de tocar pujas: Smart Bidding aprende de lo que Ads cuenta.' });
    }
  }
  return out;
}

const STEP_TITLE: Record<FunnelStep, string> = {
  clic_sesion: 'clics que no llegan a sesión',
  inicio: 'formulario que no se empieza',
  abandono: 'formulario que se abandona',
  medicion: 'envíos que Ads no cuenta'
};

/** LAN-07 para la revisión: datos del embudo (GA4) cruzados con las páginas de Ads. Nunca rompe la planificación. */
export function funnelDiagnosis(a: Pick<PlanInput, 'data'>): PlanItemDraft[] {
  const slot = a.data.embudo;
  if (!slot || (slot.ok && slot.rows === null)) return [unchecked('aún no se ha descargado el embudo de Analytics por página de destino')];
  if (!slot.ok) return [unchecked(`no se pudo leer el embudo de Analytics: ${(slot.error ?? 'sin detalle').slice(0, 200)}`)];
  const data = asFunnelData(slot.rows);
  if (!data) return [unchecked('el embudo guardado no tiene el formato esperado; se rehará en la próxima descarga')];
  const pg = a.data.paginas;
  const adsRows = pg?.ok && Array.isArray(pg.rows) ? pg.rows : null;
  const ads = adsRows ? adsByPath(adsRows) : null;
  const adsClicks = adsRows ? adsRows.reduce((s, r) => s + (r.clicks || 0), 0) : 0;
  const caveats: string[] = [];
  if (!ads) caveats.push('Sin las páginas de destino de Ads: no se comparan clics con sesiones ni envíos con conversiones.');
  if (data.quality.thresholded) caveats.push('Analytics aplicó umbrales de privacidad: las cifras pequeñas pueden faltar.');
  if (data.quality.sampled) caveats.push('Analytics devolvió datos muestreados.');
  if (data.quality.truncated || data.quality.otherRow) caveats.push('Informe incompleto (tope de filas o fila «(other)» de Analytics): solo se leen las páginas con más sesiones.');
  if (data.otherSessions > 0) caveats.push(`${Math.round(data.otherSessions)} sesiones de pago en páginas pequeñas o sin ruta útil, agrupadas aparte.`);
  caveats.push(`Periodo ${data.from} a ${data.to}; Analytics y Ads cuentan distinto (consentimiento, bloqueadores): se miran diferencias grandes, no exactas.`);
  const base = { data: { from: data.from, to: data.to, pages: data.pages.length, totalSessions: Math.round(data.totalSessions), seen: data.seen, quality: data.quality } };

  // Ausencia de datos: sin sesiones de pago, el problema es de vinculación o etiquetado, no de la página.
  if (data.totalSessions <= 0) {
    if (adsClicks >= FUNNEL_RULES.minClicks)
      return [draft('mal', 'evidencia', `${TITLE}: Analytics no ve sesiones de Búsqueda de pago`, { risk: 'R1', actionKey: 'embudo_vinculacion', lines: [`${Math.round(adsClicks)} clics de Ads en el periodo y ninguna sesión de pago en Analytics.`, ...caveats], todo: ['Comprobar la vinculación de Google Ads con Analytics y el etiquetado automático (gclid); hasta entonces el embudo no se puede leer.'], priority: 4, ...base })];
    return [unchecked('Analytics no tiene sesiones de Búsqueda de pago en el periodo', caveats)];
  }
  const items: PlanItemDraft[] = [];
  if (!data.seen.form_start && !data.seen.form_submit)
    items.push(draft('no_comprobado', 'evidencia', `${TITLE}: Analytics no registra form_start ni form_submit`, { lines: ['Sin eventos de formulario no se sabe dónde se pierde el lead dentro de la página. Se comparan solo clics y sesiones.'], todo: ['Activar la medición mejorada de formularios en Analytics (o enviar esos eventos desde la web) y comprobarlo con un envío de prueba en un entorno de pruebas.'], ...base }));
  else if (!data.seen.form_start || !data.seen.form_submit)
    items.push(draft('info', 'evidencia', `${TITLE}: solo llega ${data.seen.form_start ? 'form_start' : 'form_submit'}`, { lines: [`Falta ${data.seen.form_start ? 'form_submit' : 'form_start'}: el abandono del formulario no se puede medir.`], ...base }));

  const findings = funnelFindings(data, ads);
  const byPath = new Map<string, FunnelFinding[]>();
  for (const f of findings) (byPath.get(f.path) ?? byPath.set(f.path, []).get(f.path)!).push(f);
  for (const [path, fs] of [...byPath].slice(0, FUNNEL_RULES.maxItems)) {
    const web = fs.some((f) => f.step === 'inicio' || f.step === 'abandono');
    const exposure = fs.map((f) => f.exposure).find((x): x is number => x !== null) ?? null;
    items.push(
      draft('mal', web ? 'tarea' : 'evidencia', `Embudo de ${path}: ${fs.map((f) => STEP_TITLE[f.step]).join(' y ')}`, {
        risk: 'R1',
        entityKey: `embudo:${path}`.slice(0, 160),
        actionKey: `embudo_${fs[0].step}`,
        exposure,
        lines: [...fs.map((f) => f.line), ...caveats],
        todo: [...fs.map((f) => f.todo), 'La herramienta no envía formularios ni toca la web: es una tarea para hacerla a mano.'],
        priority: web ? 4 : 3,
        data: { ...base.data, steps: fs.map((f) => f.step) }
      })
    );
  }
  if (byPath.size > FUNNEL_RULES.maxItems) items.push(draft('info', 'evidencia', `${TITLE}: ${byPath.size - FUNNEL_RULES.maxItems} página(s) más con señales`, { lines: ['Se enseñan las de más gasto; el resto, cuando estas se resuelvan.'], ...base }));
  const scope = data.seen.form_start || data.seen.form_submit ? '' : ' entre clic y sesión';
  if (!findings.length) items.push(draft('bien', 'evidencia', `${TITLE}: sin cortes claros${scope} en ${data.pages.length} página(s) con tráfico de pago`, { lines: caveats, ...base }));
  return items;
}
