'use server';

// Acción web de LECTURA de las oportunidades del CRM para la pantalla Leads de un cliente (ADS-17-OPPUI).
// Usa loadOpportunitySnapshot (lib/ads/opportunities/source.ts) con tres fuentes y un permiso por fuente:
//  - simulado: lector (`view`). Datos sintéticos; no lee nada del cliente.
//  - csv: editor (`edit`). El texto anonimizado se lee en memoria y no se guarda.
//  - ghl: admin (`admin`) Y una aceptación expresa en la propia petición (`optIn: true`). La aceptación no se guarda ni
//    enciende nada: vale solo para esta lectura. Sin ella, «apagado» sin leer.
// Aislamiento: el tenant sale de la sesión (nunca del navegador) y el cliente se comprueba contra ese tenant en source.ts.
// Lo que vuelve pasa por una lista blanca de campos: sin token, sin subcuenta, sin ids externos de oportunidad o contacto
// y sin nada con forma de correo o teléfono. Ninguna escritura en base de datos, CRM ni Google Ads.
// Sin exportar tipos ni funciones internas (cada función exportada de este archivo es un endpoint).
import { requirePermission, type Permission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { isStage } from '@/lib/ads/lead-rules';
import { loadOpportunitySnapshot } from '@/lib/ads/opportunities/source';
import { emptySnapshot } from '@/lib/ads/opportunities/rules';
import { CSV_MAX_BYTES } from '@/lib/ads/opportunities/csv';
import {
  OPP_STATUSES,
  PUBLIC_ROWS_MAX,
  type DateQuality,
  type MatchKind,
  type OpportunitySnapshot,
  type OppSourceKind,
  type PublicDate,
  type PublicOppRow,
  type PublicStage,
  type StageMap
} from '@/lib/ads/opportunities/contract';

type OppUiRequest = {
  source: OppSourceKind;
  /** Solo GoHighLevel: aceptación expresa del admin para esta lectura (no se guarda). */
  optIn?: boolean;
  stageMap?: StageMap | null;
  pipelineId?: string | null;
  crossWithForms?: boolean;
  csvText?: string | null;
  dateOrder?: 'dmy' | 'mdy' | null;
  months?: number | null;
};
type OppUiResult = { ok: true; snapshot: OpportunitySnapshot } | { ok: false; error: string };

const SOURCES: readonly OppSourceKind[] = ['simulado', 'csv', 'ghl'];
const NEED: Record<OppSourceKind, Permission> = { simulado: 'view', csv: 'edit', ghl: 'admin' };
const STAGE_MAP_MAX = 200;
const KEY_RE = /^[A-Za-z0-9_\-:.]{1,100}$/;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE_RE = /(?:\+\d{1,3}[\s.-]?)?\b\d{2,3}(?:[\s.-]?\d{2,3}){2,4}\b/;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const YM_RE = /^\d{4}-\d{2}$/;
const QUALITIES: readonly DateQuality[] = ['exacta', 'cota', 'desconocida'];
const MATCHES: readonly MatchKind[] = ['envio', 'ambigua', 'sin_envio', 'no_cruzado'];

const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : '');

/** Texto visible sin datos personales: si parece un correo o un teléfono, se sustituye entero. */
function clean(v: unknown, max = 200): string | null {
  if (typeof v !== 'string') return null;
  const s = v.slice(0, max);
  // Las fechas ISO (2026-11-03) no son teléfonos: se quitan antes de buscar uno.
  const probe = s.replace(/\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?/g, ' ');
  return EMAIL_RE.test(probe) || PHONE_RE.test(probe) ? '(oculto: parecía un dato personal)' : s;
}

function cleanStageMap(v: unknown): StageMap {
  const out: StageMap = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  let n = 0;
  for (const [k, s] of Object.entries(v as Record<string, unknown>)) {
    if (n >= STAGE_MAP_MAX) break;
    if (KEY_RE.test(k) && isStage(s)) {
      out[k] = s;
      n++;
    }
  }
  return out;
}

function pubDate(d: PublicDate | null | undefined): PublicDate | null {
  if (!d) return null;
  const quality = QUALITIES.includes(d.quality) ? d.quality : 'desconocida';
  return { date: typeof d.date === 'string' && YMD_RE.test(d.date) ? d.date : null, quality };
}

/** Lista blanca de lo que sale hacia el navegador (aunque el adaptador ya lo cumple: defensa en profundidad). */
function toPublic(s: OpportunitySnapshot): OpportunitySnapshot {
  const rows: PublicOppRow[] = (s.rows ?? []).slice(0, PUBLIC_ROWS_MAX).map((r, i) => ({
    ref: typeof r.ref === 'string' && /^O\d{1,6}$/.test(r.ref) ? r.ref : `O${i + 1}`,
    cohortMonth: YM_RE.test(r.cohortMonth) ? r.cohortMonth : '',
    leadDate: YMD_RE.test(r.leadDate) ? r.leadDate : '',
    leadDateFrom: r.leadDateFrom === 'envio' ? 'envio' : 'alta',
    stageLabel: clean(r.stageLabel, 120),
    stage: isStage(r.stage) ? r.stage : null,
    status: OPP_STATUSES.includes(r.status) ? r.status : 'abierta',
    stageSince: pubDate(r.stageSince) ?? { date: null, quality: 'desconocida' },
    qualifiedAt: pubDate(r.qualifiedAt),
    wonAt: pubDate(r.wonAt),
    match: MATCHES.includes(r.match) ? r.match : 'no_cruzado',
    value: typeof r.value === 'number' && Number.isFinite(r.value) ? r.value : null
  }));
  const stages: PublicStage[] = (s.stages ?? [])
    .filter((st) => KEY_RE.test(st.stageId))
    .slice(0, STAGE_MAP_MAX)
    .map((st) => ({
      stageId: st.stageId,
      label: clean(st.label, 120) ?? 'Etapa sin nombre',
      mappedTo: isStage(st.mappedTo) ? st.mappedTo : null,
      suggested: isStage(st.suggested) ? st.suggested : null,
      count: Number.isFinite(st.count) ? st.count : 0
    }));
  return {
    state: s.state,
    source: s.source,
    message: clean(s.message, 240),
    fetchedAt: s.fetchedAt,
    truncated: Boolean(s.truncated),
    totals: { ...s.totals },
    stages,
    rows,
    qualificationLag: s.qualificationLag,
    saleLag: s.saleLag,
    businessLeads: s.businessLeads ?? [],
    closeRate: s.closeRate,
    warnings: (s.warnings ?? []).slice(0, 20).map((w) => clean(w, 240) ?? '')
  };
}

/** Lee las oportunidades del cliente con la fuente pedida. Solo lectura; el permiso depende de la fuente. */
export async function readOpportunitiesAction(clientId: string, req: OppUiRequest): Promise<OppUiResult> {
  try {
    const source: OppSourceKind | null = req && SOURCES.includes(req.source) ? req.source : null;
    if (!source) {
      await requirePermission('view');
      return { ok: false, error: 'Fuente no válida.' };
    }
    const user = await requirePermission(NEED[source]);
    const id = uuid(clientId);
    if (!id) return { ok: false, error: 'Cliente no encontrado.' };
    if (source === 'ghl' && req.optIn !== true) {
      return { ok: true, snapshot: toPublic(emptySnapshot('apagado', 'Lectura de GoHighLevel sin aceptar: no se ha leído nada.', 'ghl')) };
    }
    const csvText = typeof req.csvText === 'string' ? req.csvText : '';
    if (source === 'csv') {
      if (!csvText.trim()) return { ok: false, error: 'Pega o elige un CSV.' };
      if (csvText.length > CSV_MAX_BYTES) return { ok: false, error: 'El CSV es demasiado grande.' };
    }
    const pipelineId = typeof req.pipelineId === 'string' && KEY_RE.test(req.pipelineId) ? req.pipelineId : null;
    const months = typeof req.months === 'number' && Number.isInteger(req.months) ? req.months : undefined;
    const stageMap = cleanStageMap(req.stageMap);
    const snapshot = await loadOpportunitySnapshot(user.tenantId, id, {
      enabled: true,
      source,
      // Sin mapa enviado, el simulado usa su propio mapa sintético; GHL y CSV, ninguno (solo cuentan las ganadas).
      stageMap: source === 'simulado' && !Object.keys(stageMap).length ? undefined : stageMap,
      pipelineId: source === 'ghl' ? pipelineId : null,
      crossWithForms: source === 'ghl' ? req.crossWithForms === true : false,
      csvText: source === 'csv' ? csvText : undefined,
      dateOrder: req.dateOrder === 'dmy' || req.dateOrder === 'mdy' ? req.dateOrder : null,
      months
    });
    return { ok: true, snapshot: toPublic(snapshot) };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudieron leer las oportunidades') };
  }
}
