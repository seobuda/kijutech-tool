// Módulo Google Ads · leads (paquete D; pasos 0b, 8 y 9): reglas PURAS, sin base de datos ni red. Se prueban en
// tests/ads-leads.test.ts. Diseño: docs/ads/DISENO-TECNICO-ADS.md «Paso leads» (L.2-L.8), con la auditoría Opus.
//  - Interruptores: consulta legal (cuenta) y cliente autorizado; sector sensible como límite duro de la subida.
//  - Campaña de cada lead por UTM, respuesta a la lista semanal, textos de borrador.
//  - Calidad del lead (LEAD-01..06, LEAD-08, NEG-04, NEG-06) y fuga del identificador (MED-05).
//  - Saneamiento de la medición (MED-04, MED-07, MED-09, MED-11) y su plan por tandas.
//  - Validación fila a fila de la subida a Google (MED-10) y conciliación.
// Sin IA: todo es contar, dividir y comparar (directiva de optimización de IA).

// --- Tipos y listas cerradas -----------------------------------------------------------------------------------------

export const LEAD_STAGES = ['nuevo', 'valido', 'cualificado', 'venta', 'no_valido'] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];
export const STAGE_LABEL: Record<LeadStage, string> = { nuevo: 'Sin marcar', valido: 'Válido', cualificado: 'Cualificado', venta: 'Venta', no_valido: 'No válido' };
export const INVALID_REASONS = ['spam', 'fuera_zona', 'no_ofrece', 'duplicado', 'otro'] as const;
export type InvalidReason = (typeof INVALID_REASONS)[number];
export const INVALID_LABEL: Record<InvalidReason, string> = { spam: 'Spam o falso', fuera_zona: 'Fuera de zona', no_ofrece: 'Pide algo que no ofrece', duplicado: 'Repetido', otro: 'Otro motivo' };
export type Consent = 'granted' | 'denied' | 'unknown';
/** Rango de etapa: un lead cualificado también es válido; una venta, también cualificada. */
export const STAGE_RANK: Record<LeadStage, number> = { no_valido: -1, nuevo: 0, valido: 1, cualificado: 2, venta: 3 };

export const isStage = (v: unknown): v is LeadStage => typeof v === 'string' && (LEAD_STAGES as readonly string[]).includes(v);
export const isInvalidReason = (v: unknown): v is InvalidReason => typeof v === 'string' && (INVALID_REASONS as readonly string[]).includes(v);

// --- Interruptores (L.2) ---------------------------------------------------------------------------------------------

export type LegalState = { done: boolean; by?: string | null; at?: string | null; note?: string | null };
export type LeadClientSwitches = {
  authorized: boolean;
  /** null = sin revisar: se trata como sensible (no se guarda el enlace ni se sube). */
  sensitive: boolean | null;
  /** Sector sensible: guardar el enlace solo si un admin lo permite tras la asesoría (auditoría Opus, punto 10). */
  sensitiveCaptureAllowed: boolean;
  weeklyList: boolean;
  uploadEnabled: boolean;
  /** Un admin confirmó que la acción nativa de GoHighLevel no sube a la misma acción (doble conteo, 9.3). */
  nativeOffConfirmed: boolean;
};
export type GateExtras = { accountLinked: boolean; actionReady: boolean; credentialReady: boolean };
export type LeadGate = { capture: boolean; weeklyList: boolean; quality: boolean; upload: boolean; reasons: { capture: string | null; weeklyList: string | null; upload: string | null } };

/** Una sola regla para saber qué está permitido con los leads de un cliente. */
export function leadGate(legal: LegalState | null | undefined, c: LeadClientSwitches | null | undefined, x: GateExtras = { accountLinked: false, actionReady: false, credentialReady: false }): LeadGate {
  const legalOk = Boolean(legal?.done);
  const auth = Boolean(c?.authorized);
  const base = !legalOk ? 'Falta marcar «consulta legal hecha» (Leads → Interruptores).' : !auth ? 'El cliente no ha autorizado el tratamiento (contrato de encargo).' : null;
  const sensitiveBlock = c?.sensitive === false || c?.sensitiveCaptureAllowed ? null : c?.sensitive === true ? 'Cliente de sector sensible: no se guarda el enlace lead ↔ clic sin el permiso expreso tras la asesoría.' : 'Falta revisar si el cliente es de sector sensible (ante la duda, sensible).';
  const capture = base ?? sensitiveBlock;
  // La lista semanal y la calidad no guardan identificadores: basta con los dos interruptores.
  const listReason = base ?? (c?.weeklyList ? null : 'La lista semanal está apagada para este cliente.');
  let upload: string | null = base;
  if (!upload && c?.sensitive !== false) upload = c?.sensitive === true ? 'Cliente de sector sensible: la subida a Google no se activa.' : 'Falta revisar si el cliente es de sector sensible (ante la duda, sensible).';
  if (!upload && !c?.uploadEnabled) upload = 'La subida a Google está apagada para este cliente.';
  if (!upload && !x.credentialReady) upload = 'Falta la credencial propia de la Data Manager API (cuenta de servicio aparte, decisión de Enric).';
  if (!upload && !x.accountLinked) upload = 'El cliente no tiene una cuenta de Google Ads vinculada.';
  if (!upload && !x.actionReady) upload = 'Falta elegir una acción de conversión válida para la subida.';
  if (!upload && !c?.nativeOffConfirmed) upload = 'Falta confirmar que GoHighLevel no sube por su cuenta a la misma acción (doble conteo).';
  return {
    capture: !capture,
    weeklyList: !listReason,
    quality: !base,
    upload: !upload,
    reasons: { capture, weeklyList: listReason, upload }
  };
}

const SENSITIVE_TYPES = new Set(['Dentist', 'MedicalClinic', 'Physiotherapy', 'HealthAndBeautyBusiness', 'BeautySalon', 'LegalService', 'Attorney']);
const SENSITIVE_WORDS = /(cl[ií]nic|m[eé]dic|dental|dentist|odont|fertilid|reproduc|psic[oó]log|psiquiatr|adiccion|desintox|est[eé]tic|cirug|salud|fisio|abogad|legal|jur[ií]dic|despacho|divorci|penal|deuda|insolvenc|concurso|cr[eé]dito|pr[eé]stamo|sexual|ets\b)/i;

/** Sugerencia de «sector sensible» (12.3) por el tipo de negocio y el sector de la ficha. La decide una persona. */
export function suggestSensitive(businessType: string | null | undefined, sector: string | null | undefined, extra?: string | null): { suggested: boolean; why: string | null } {
  if (businessType && SENSITIVE_TYPES.has(businessType)) return { suggested: true, why: 'por el tipo de negocio de la ficha' };
  const text = `${sector ?? ''} ${extra ?? ''}`;
  const m = text.match(SENSITIVE_WORDS);
  if (m) return { suggested: true, why: `por «${m[0]}» en el sector de la ficha` };
  return { suggested: false, why: null };
}

// --- Campaña de cada lead (L.4) --------------------------------------------------------------------------------------

export const normName = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim();

/** Campaña de un lead por kj_cid / utm_campaign (id numérico) o por nombre exacto normalizado. */
export function resolveCampaign(utm: Record<string, string>, campaigns: { nativeId: string; name: string | null }[]): { nativeId: string; by: 'id' | 'nombre' } | null {
  const ids = new Set(campaigns.map((c) => c.nativeId));
  for (const k of ['kj_cid', 'utm_campaign']) {
    const v = (utm[k] ?? '').trim();
    if (/^\d{5,20}$/.test(v) && ids.has(v)) return { nativeId: v, by: 'id' };
  }
  const name = normName(utm.utm_campaign ?? '');
  if (name) {
    const hits = campaigns.filter((c) => c.name && normName(c.name) === name);
    if (hits.length === 1) return { nativeId: hits[0].nativeId, by: 'nombre' };
  }
  return null;
}

/** Plataforma del clic por el identificador que trae. */
export function clickPlatform(ids: { gclid: string | null; gbraid: string | null; wbraid: string | null; msclkid: string | null; fbclid: string | null }): 'google' | 'microsoft' | 'meta' | 'ninguna' {
  if (ids.gclid || ids.gbraid || ids.wbraid) return 'google';
  if (ids.msclkid) return 'microsoft';
  if (ids.fbclid) return 'meta';
  return 'ninguna';
}

/** Identificador de la prueba de instalación (L.3): «KJTEST-» + código del cliente. */
export const TEST_PREFIX = 'KJTEST';
export const isTestClick = (gclid: string | null | undefined) => Boolean(gclid && gclid.toUpperCase().startsWith(TEST_PREFIX));
export function testClickCode(clientId: string): string {
  return `${TEST_PREFIX}-${clientId.replace(/-/g, '').slice(0, 10).toUpperCase()}`;
}

// --- Lista semanal (L.5) ---------------------------------------------------------------------------------------------

export const LIST_MAX = 25;
export type ListLead = { n: number; at: Date; formName: string | null; page: string | null; channel: string };

const fmtWhen = (d: Date) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
const CHANNEL_ES: Record<string, string> = { pago: 'anuncios', organico: 'Google (orgánico)', directo: 'directo', social: 'redes', referido: 'otra web', otros: 'otros' };

/** Borrador de la lista semanal: el cliente reconoce cada lead por fecha, hora y formulario en su CRM (no tenemos nombres). */
export function weeklyListDraft(clientName: string, weekLabel: string, leads: ListLead[], omitted = 0): { subject: string; body: string } {
  const lines = leads.map((l) => `${l.n}. ${fmtWhen(l.at)} · ${l.formName ?? 'formulario'}${l.page ? ` · ${l.page.replace(/^https?:\/\//, '')}` : ''} · ${CHANNEL_ES[l.channel] ?? l.channel}`);
  return {
    subject: `${clientName}: ¿qué contactos de la semana del ${weekLabel} eran buenos?`,
    body: [
      'Hola:',
      '',
      `Estos son los ${leads.length} contactos que llegaron por la web la semana del ${weekLabel}. Para saber qué campañas os traen clientes de verdad, ¿nos dices cuáles eran buenos y cuáles no?`,
      '',
      ...lines,
      ...(omitted > 0 ? ['', `(Hay ${omitted} más; os mandamos los ${leads.length} más recientes.)`] : []),
      '',
      'Basta con responder a este correo con los números, por ejemplo: «buenos: 1, 3 y 5; el 2 era spam; el 4 ya es cliente».',
      'Si alguno pedía algo que no hacéis o era de fuera de vuestra zona, decídnoslo también.',
      '',
      'Gracias.'
    ].join('\n')
  };
}

/** Texto para copiar (WhatsApp u otro canal): lo envía la persona y marca a mano. */
export function weeklyListPlain(d: { subject: string; body: string }): string {
  return `${d.subject}\n\n${d.body}`;
}

export type ReplySuggestion = { good: number[]; bad: number[]; sale: number[]; outOfZone: number[]; ambiguous: number[] };

/** Quita las líneas citadas del correo original («> …», «El … escribió:» y lo que sigue). */
export function stripQuoted(text: string): string {
  const out: string[] = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (/^\s*(el|on)\s.+(escribi[oó]|wrote)\s*:\s*$/i.test(line) || /^-{2,}\s*(mensaje original|original message)/i.test(line)) break;
    if (/^\s*>/.test(line)) continue;
    out.push(line);
  }
  return out.join('\n');
}

function numbersIn(clause: string, n: number): number[] {
  const out = new Set<number>();
  if (/\btodos\b|\btodas\b/.test(clause)) for (let i = 1; i <= n; i++) out.add(i);
  for (const m of clause.matchAll(/(?:del\s+)?(\d{1,2})\s*(?:-|al|a)\s*(\d{1,2})\b/g)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a >= 1 && b <= n && a < b) for (let i = a; i <= b; i++) out.add(i);
  }
  for (const m of clause.matchAll(/\b(\d{1,2})\b/g)) {
    const v = Number(m[1]);
    if (v >= 1 && v <= n) out.add(v);
  }
  return [...out];
}

/**
 * Propuesta (código, sin IA) de qué números marcó el cliente como buenos, malos, venta o fuera de zona. Una persona la
 * confirma: la herramienta no marca sola. Un número que sale con dos sentidos opuestos va a «ambiguos».
 */
export function parseListReply(text: string, n: number): ReplySuggestion {
  const body = stripQuoted(String(text ?? '')).toLowerCase().slice(0, 4000);
  const clauses = body.split(/[\n;.]+|(?:,\s*(?=(?:el|la|los|las|y)?\s*(?:\d|todos|ning)))|\s+y\s+(?=el\s|la\s|los\s|las\s)/).map((c) => c.trim()).filter(Boolean);
  const tag = new Map<number, Set<string>>();
  const add = (i: number, t: string) => (tag.get(i) ?? tag.set(i, new Set()).get(i)!).add(t);
  let lastPolarity: string | null = null;
  for (const c of clauses) {
    const nums = numbersIn(c, n);
    let p: string | null = null;
    if (/fuera de (la |nuestra )?zona|de fuera|otra (ciudad|provincia)|lejos/.test(c)) p = 'zona';
    else if (/(ya es cliente|cerrad|contrat|venta|vendid|comprad|presupuesto aceptado|firmad)/.test(c)) p = 'venta';
    else if (/\b(no|ningun[oa]?|nada)\b.*\b(buen|vale|interes|sirv)|\b(spam|basura|fals|malo|malos|mala|malas|no vale|no valen|no interesa|no sirve|bot|prueba|enga[ñn]o|equivocad|no contesta)/.test(c)) p = 'malo';
    else if (/(buen|vale|valen|interesa|sirve|sirven|bien|s[ií]\b|ok\b|correct|cualificad|cita)/.test(c)) p = 'bueno';
    if (!p && nums.length && lastPolarity && /^(y\s+)?(el|la|los|las)?\s*\d/.test(c)) p = lastPolarity;
    if (!p || !nums.length) continue;
    lastPolarity = p;
    nums.forEach((i) => add(i, p as string));
  }
  const res: ReplySuggestion = { good: [], bad: [], sale: [], outOfZone: [], ambiguous: [] };
  for (const [i, set] of [...tag.entries()].sort((a, b) => a[0] - b[0])) {
    const positive = set.has('bueno') || set.has('venta');
    const negative = set.has('malo') || set.has('zona');
    if (positive && negative) res.ambiguous.push(i);
    else if (set.has('venta')) res.sale.push(i);
    else if (set.has('bueno')) res.good.push(i);
    else if (set.has('zona')) res.outOfZone.push(i);
    else res.bad.push(i);
  }
  return res;
}

// --- Calidad del lead (L.6) ------------------------------------------------------------------------------------------

export type QLead = {
  id: string;
  submittedAt: Date;
  stage: LeadStage;
  invalidReason: InvalidReason | null;
  campaignNativeId: string | null;
  formName: string | null;
  service: string | null;
  value: number | null;
  isTest: boolean;
};
export type QCampaign = { nativeId: string; name: string | null; channelType: string | null; cost: number; brand: boolean };
export type CampaignGroup = 'no_marca' | 'marca' | 'automatico';
export const GROUP_LABEL: Record<CampaignGroup, string> = { no_marca: 'No marca', marca: 'Marca', automatico: 'Automático sin desglose' };

const BRAND_NAME = /\b(marca|brand|branding)\b/i;
/** Grupo de una campaña: PMax es «automático sin desglose»; marca por la palabra en el nombre o por la marca de la ficha. */
export function campaignGroup(c: { name: string | null; channelType: string | null }, brands: string[] = []): CampaignGroup {
  if ((c.channelType ?? '').toUpperCase() === 'PERFORMANCE_MAX') return 'automatico';
  const name = normName(c.name ?? '');
  if (BRAND_NAME.test(c.name ?? '')) return 'marca';
  if (brands.some((b) => normName(b).length >= 3 && name.split(' ').join(' ').includes(normName(b)))) return 'marca';
  return 'no_marca';
}

const marked = (l: QLead) => l.stage !== 'nuevo';
const isValid = (l: QLead) => STAGE_RANK[l.stage] >= 1;
const isQualified = (l: QLead) => STAGE_RANK[l.stage] >= 2;
const isSale = (l: QLead) => l.stage === 'venta';
const div = (a: number, b: number) => (b > 0 ? a / b : null);
/** Encogimiento beta-binomial hacia la tasa de referencia (fuerza k en leads equivalentes). */
export const shrinkRate = (hits: number, n: number, prior: number, k = 10) => (hits + k * prior) / (n + k);

export type CampaignQuality = {
  nativeId: string | null;
  name: string;
  group: CampaignGroup | 'sin_campana';
  leads: number;
  marked: number;
  valid: number;
  qualified: number;
  sales: number;
  cost: number | null;
  cpl: number | null;
  qualRate: number | null;
  costPerQualified: number | null;
  closeRate: number | null;
  costPerSale: number | null;
  cheapNotClosing: boolean;
};

export const QUALITY_MIN_MARKED = 10;
export const CHEAP_MIN_MARKED = 8;
/** Sesgo de no respuesta (auditoría Opus, punto 14): sin marcar al menos el 60 % de los leads, no se calculan tasas. */
export const MIN_COVERAGE = 0.6;

function lgamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let ser = 1.000000000190015;
  for (const v of c) ser += v / ++y;
  return -t + Math.log((2.5066282746310005 * ser) / x);
}
/** P(X < x) para X ~ Beta(a, b), por integración numérica (suficiente para decidir umbrales). */
export function betaCdf(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const logB = lgamma(a) + lgamma(b) - lgamma(a + b);
  const n = 2000;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n) * x;
    sum += Math.exp((a - 1) * Math.log(u) + (b - 1) * Math.log(1 - u) - logB);
  }
  return Math.min(1, (sum * x) / n);
}

/** LEAD-01 y LEAD-02: calidad por campaña (90 días), con los tres grupos. `salesReported`: el cliente informa ventas. */
export function qualityByCampaign(leads: QLead[], campaigns: QCampaign[], opts: { brands?: string[]; salesReported: boolean }): { rows: CampaignQuality[]; account: { leads: number; marked: number; coverage: number | null; qualRate: number | null; cpl: number | null }; enough: boolean } {
  const real = leads.filter((l) => !l.isTest);
  const byCamp = new Map<string, QLead[]>();
  for (const l of real) {
    const k = l.campaignNativeId ?? '';
    byCamp.set(k, [...(byCamp.get(k) ?? []), l]);
  }
  const markedAll = real.filter(marked);
  const coverage = div(markedAll.length, real.length);
  const accQual = div(markedAll.filter(isQualified).length, markedAll.length);
  const paid = real.filter((l) => l.campaignNativeId);
  const totalCost = campaigns.reduce((s, c) => s + c.cost, 0);
  const accCpl = div(totalCost, paid.length);
  const rows: CampaignQuality[] = [];
  const seen = new Set<string>();
  for (const c of campaigns) {
    seen.add(c.nativeId);
    const ls = byCamp.get(c.nativeId) ?? [];
    if (!ls.length && c.cost <= 0) continue;
    rows.push(rowFor(c.nativeId, c.name ?? c.nativeId, campaignGroup(c, opts.brands), ls, c.cost));
  }
  for (const [k, ls] of byCamp) if (k && !seen.has(k)) rows.push(rowFor(k, `Campaña ${k}`, 'no_marca', ls, null));
  const none = byCamp.get('') ?? [];
  if (none.length) rows.push(rowFor(null, 'Sin campaña (orgánico, directo o sin UTM)', 'sin_campana', none, null));

  function rowFor(id: string | null, name: string, group: CampaignQuality['group'], ls: QLead[], cost: number | null): CampaignQuality {
    const m = ls.filter(marked);
    const q = m.filter(isQualified).length;
    const s = m.filter(isSale).length;
    const covered = ls.length > 0 && m.length / ls.length >= MIN_COVERAGE;
    const qualRate = covered ? div(q, m.length) : null;
    const cpl = cost !== null ? div(cost, ls.length) : null;
    // LEAD-02: referencia = el resto de la cuenta (sin esta campaña); P(tasa de la campaña < 0,6 × referencia) > 0,8 con
    // una beta a posteriori que parte de la referencia con fuerza 10 (auditoría Opus, punto 14).
    const restM = markedAll.length - m.length;
    const ref = restM > 0 ? (markedAll.filter(isQualified).length - q) / restM : null;
    const prob = ref !== null && ref > 0 && ref < 1 && m.length ? betaCdf(0.6 * ref, q + 10 * ref, m.length - q + 10 * (1 - ref)) : null;
    const cheapNotClosing = Boolean(group !== 'sin_campana' && covered && m.length >= CHEAP_MIN_MARKED && cpl !== null && accCpl !== null && cpl < accCpl && prob !== null && prob > 0.8);
    return {
      nativeId: id,
      name,
      group,
      leads: ls.length,
      marked: m.length,
      valid: m.filter(isValid).length,
      qualified: q,
      sales: s,
      cost,
      cpl,
      qualRate,
      costPerQualified: covered && cost !== null && q > 0 ? cost / q : null,
      closeRate: covered && opts.salesReported ? div(s, m.filter(isValid).length) : null,
      costPerSale: covered && opts.salesReported && cost !== null && s > 0 ? cost / s : null,
      cheapNotClosing
    };
  }
  return { rows, account: { leads: real.length, marked: markedAll.length, coverage, qualRate: accQual, cpl: accCpl }, enough: markedAll.length >= QUALITY_MIN_MARKED && coverage !== null && coverage >= MIN_COVERAGE };
}

/** Totales por grupo (no marca · marca · automático), para las tres columnas de LEAD-01. */
export function groupTotals(rows: CampaignQuality[]): Record<CampaignGroup, { leads: number; qualified: number; cost: number; costPerQualified: number | null }> {
  const out = { no_marca: { leads: 0, qualified: 0, cost: 0, costPerQualified: null as number | null }, marca: { leads: 0, qualified: 0, cost: 0, costPerQualified: null as number | null }, automatico: { leads: 0, qualified: 0, cost: 0, costPerQualified: null as number | null } };
  for (const r of rows) {
    if (r.group === 'sin_campana') continue;
    const g = out[r.group];
    g.leads += r.leads;
    g.qualified += r.qualified;
    g.cost += r.cost ?? 0;
  }
  for (const g of Object.values(out)) g.costPerQualified = g.qualified > 0 ? g.cost / g.qualified : null;
  return out;
}

/** Calidad por servicio (texto puesto al marcar). */
export function qualityByService(leads: QLead[]): { service: string; marked: number; qualified: number; qualRate: number | null }[] {
  const m = new Map<string, QLead[]>();
  for (const l of leads.filter((x) => !x.isTest && marked(x) && x.service)) m.set(l.service as string, [...(m.get(l.service as string) ?? []), l]);
  return [...m.entries()].map(([service, ls]) => ({ service, marked: ls.length, qualified: ls.filter(isQualified).length, qualRate: div(ls.filter(isQualified).length, ls.length) })).sort((a, b) => b.marked - a.marked);
}

export type Band = 'madrugada' | 'dia' | 'tarde_noche';
export const BAND_LABEL: Record<Band, string> = { madrugada: 'Madrugada (0-7 h)', dia: 'Día (7-20 h)', tarde_noche: 'Tarde-noche (20-24 h)' };
export function bandOf(d: Date, tz = 'Europe/Madrid'): Band {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(d)) % 24;
  return h < 7 ? 'madrugada' : h < 20 ? 'dia' : 'tarde_noche';
}

/** LEAD-03: proporción de no válidos por franja frente al resto. «Señal» si la franja dobla al resto con ≥ 5 no válidos. */
export function spamByBand(leads: QLead[]): { enough: boolean; rows: { band: Band; marked: number; invalid: number; rate: number | null; signal: boolean }[] } {
  const m = leads.filter((l) => !l.isTest && marked(l));
  const inv = m.filter((l) => l.stage === 'no_valido');
  const rows = (['madrugada', 'dia', 'tarde_noche'] as Band[]).map((band) => {
    const inB = m.filter((l) => bandOf(l.submittedAt) === band);
    const invB = inB.filter((l) => l.stage === 'no_valido').length;
    const rest = m.length - inB.length;
    const restRate = div(inv.length - invB, rest);
    const rate = div(invB, inB.length);
    return { band, marked: inB.length, invalid: invB, rate, signal: invB >= 5 && rate !== null && (restRate === null || rate >= 2 * restRate) };
  });
  return { enough: inv.length >= 10, rows };
}

/** LEAD-04: probabilidad de venta desde cada etapa × valor medio de venta (punto de equilibrio, no máximo a pagar). */
export function stageValues(leads: QLead[]): { enough: boolean; avgSale: number | null; rows: { stage: 'valido' | 'cualificado'; n: number; pSale: number | null; value: number | null }[] } {
  const m = leads.filter((l) => !l.isTest && marked(l));
  const sales = m.filter((l) => isSale(l) && l.value !== null && l.value > 0);
  const avgSale = sales.length ? sales.reduce((s, l) => s + (l.value ?? 0), 0) / sales.length : null;
  const rows = (['valido', 'cualificado'] as const).map((stage) => {
    const reached = m.filter((l) => STAGE_RANK[l.stage] >= STAGE_RANK[stage]);
    const p = div(reached.filter(isSale).length, reached.length);
    return { stage, n: reached.length, pSale: p, value: p !== null && avgSale !== null ? p * avgSale : null };
  });
  return { enough: sales.length >= 3, avgSale, rows };
}

/** LEAD-05: escalera de qué optimizar según el volumen de 30 días. */
export function optimizationLadder(qualified30: number, sales30: number, variableValue: boolean): { step: 1 | 2 | 3; text: string } {
  if (sales30 >= 15 && variableValue) return { step: 3, text: 'Hay ≥ 15 ventas al mes con valor variable: se puede pujar por el valor real de la venta.' };
  if (qualified30 >= 15) return { step: 2, text: 'Hay ≥ 15 cualificados al mes: se puede pasar el lead cualificado a conversión principal.' };
  return { step: 1, text: `${qualified30} cualificados en 30 días (< 15): pujar por lead válido y medir el cualificado como conversión secundaria. En la mayoría de cuentas de este tamaño, este escalón es el permanente.` };
}

/** LEAD-06: % de no válidos por estar fuera de zona sobre los marcados. Señal > 10 %. */
export function outOfZone(leads: QLead[]): { enough: boolean; marked: number; outside: number; rate: number | null; signal: boolean } {
  const m = leads.filter((l) => !l.isTest && marked(l));
  const outside = m.filter((l) => l.stage === 'no_valido' && l.invalidReason === 'fuera_zona').length;
  const rate = div(outside, m.length);
  return { enough: m.length >= QUALITY_MIN_MARKED, marked: m.length, outside, rate, signal: m.length >= QUALITY_MIN_MARKED && rate !== null && rate > 0.1 };
}

/** LEAD-08: tasa de cualificación por vía de entrada (formulario). Solo vías con ≥ 5 marcados. */
export function qualityByVia(leads: QLead[]): { via: string; marked: number; qualRate: number | null }[] {
  const m = new Map<string, QLead[]>();
  for (const l of leads.filter((x) => !x.isTest && marked(x))) {
    const k = l.formName ?? 'Formulario sin nombre';
    m.set(k, [...(m.get(k) ?? []), l]);
  }
  return [...m.entries()].filter(([, ls]) => ls.length >= 5).map(([via, ls]) => ({ via, marked: ls.length, qualRate: div(ls.filter(isQualified).length, ls.length) })).sort((a, b) => b.marked - a.marked);
}

/** NEG-04: tasa de cierre (ventas / válidos) del último trimestre frente al anterior. */
export function closeRateTrend(leads: QLead[], now: Date): { enough: boolean; current: { valid: number; sales: number; rate: number | null }; previous: { valid: number; sales: number; rate: number | null }; drop: boolean } {
  const q = 91 * 86_400_000;
  const t = now.getTime();
  const m = leads.filter((l) => !l.isTest && marked(l));
  const win = (from: number, to: number) => {
    const ls = m.filter((l) => l.submittedAt.getTime() >= from && l.submittedAt.getTime() < to);
    const valid = ls.filter(isValid).length;
    const sales = ls.filter(isSale).length;
    return { valid, sales, rate: div(sales, valid) };
  };
  const current = win(t - q, t);
  const previous = win(t - 2 * q, t - q);
  const enough = current.sales >= 3 && previous.sales >= 3;
  return { enough, current, previous, drop: enough && current.rate !== null && previous.rate !== null && current.rate < previous.rate * (2 / 3) };
}

/**
 * NEG-06: leads de FORMULARIO del negocio (todas las fuentes; client_leads no tiene llamadas ni WhatsApp) frente a las
 * conversiones de formulario de Google. Se comparan los 3 últimos meses con los 3 anteriores (un mes con ~20 leads es
 * ruido). Canibalización posible si Google sube ≥ 25 % con ≥ 30 conversiones de base y los formularios no suben.
 */
export function totalLeadsArbiter(months: { month: string; totalLeads: number; googleConversions: number | null }[]): { enough: boolean; cannibalization: boolean; detail: string | null } {
  const ms = months.filter((m) => m.googleConversions !== null);
  if (ms.length < 6) return { enough: false, cannibalization: false, detail: null };
  const last = ms.slice(-3);
  const prev = ms.slice(-6, -3);
  const sum = (xs: typeof ms, k: 'totalLeads' | 'googleConversions') => xs.reduce((s, m) => s + (m[k] ?? 0), 0);
  const gPrev = sum(prev, 'googleConversions');
  const gLast = sum(last, 'googleConversions');
  const tPrev = sum(prev, 'totalLeads');
  const tLast = sum(last, 'totalLeads');
  const can = gPrev >= 30 && gLast >= 1.25 * gPrev && tLast <= tPrev && tPrev > 0;
  return {
    enough: true,
    cannibalization: can,
    detail: can ? `Las conversiones de formulario de Google pasaron de ${fmt(gPrev)} a ${fmt(gLast)} (${prev[0].month}–${prev[2].month} frente a ${last[0].month}–${last[2].month}) y los formularios recibidos por todas las vías no subieron (${tPrev} → ${tLast}): se han movido leads de un canal a otro, no se han añadido.` : null
  };
}
const fmt = (n: number | null) => (n === null ? '—' : Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Coste de captación combinado = (inversión + cuota) ÷ ventas. Solo administradores (la cuota es del contrato). */
export function combinedAcquisitionCost(spend: number, fee: number | null, sales: number): number | null {
  if (sales <= 0 || fee === null) return null;
  return (spend + fee) / sales;
}

/** MED-05: fuga del identificador de clic. Señal si > 20 % de los leads de anuncios de 30 días llegan sin él (≥ 5 leads). */
export function clickLeak(paidLeads: number, withId: number): { rate: number | null; signal: boolean; enough: boolean } {
  const rate = paidLeads > 0 ? 1 - withId / paidLeads : null;
  return { rate, enough: paidLeads >= 5, signal: paidLeads >= 5 && rate !== null && rate > 0.2 };
}

/** MED-15 (parte automática): veredicto de una landing pedida con ?gclid=KJTEST… tras seguir sus redirecciones. */
export function landingCarryVerdict(r: { finalUrl: string | null; status: number | null; error: string | null; html: string | null; hops: number }, markers: string[], testId: string): { carries: boolean | null; script: 'visible' | 'no_visible' | null; note: string } {
  if (!r.finalUrl || r.error || !r.status || r.status >= 400) return { carries: null, script: null, note: r.error ? `No se pudo comprobar: ${r.error}` : `No se pudo comprobar (respuesta ${r.status ?? '—'}).` };
  let carries = false;
  try {
    carries = new URL(r.finalUrl).searchParams.get('gclid') === testId;
  } catch {
    carries = false;
  }
  const script = r.html === null ? null : markers.some((m) => (r.html as string).includes(m)) ? 'visible' : 'no_visible';
  const note = carries
    ? `El identificador llega a la página final${r.hops ? ` tras ${r.hops} redirección${r.hops === 1 ? '' : 'es'}` : ''}.`
    : `El identificador se pierde${r.hops ? ` en las ${r.hops} redirecciones` : ''}: la página final no lo lleva.`;
  return { carries, script, note: script === 'no_visible' ? `${note} El script no se ve en el HTML (puede ir en el contenedor de etiquetas).` : note };
}

// --- Subida a Google (L.8, MED-10) -----------------------------------------------------------------------------------

export const UPLOAD_KINDS = ['cualificado', 'venta'] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];
export type UploadCandidate = {
  linkId: string;
  stage: LeadStage;
  stageAt: Date | null;
  submittedAt: Date;
  clickAt: Date | null;
  gclid: string | null;
  gbraid: string | null;
  wbraid: string | null;
  consent: Consent;
  isTest: boolean;
  suppressed: boolean;
  value: number | null;
  currency: string | null;
  invalidReason: InvalidReason | null;
};
export type UploadVerdict = { ok: true; kind: UploadKind; eventAt: Date; value: number; currency: string } | { ok: false; status: 'rechazada_validacion' | 'sin_consentimiento' | 'filtrada_spam' | 'esperando'; reason: string };
export const UPLOAD_DELAY_H = 24;
export const UPLOAD_MAX_AGE_DAYS = 90;

/** Validación fila a fila: un registro malo tumba el lote entero en la Data Manager API (9.3), así que no se envía. */
export function validateUpload(c: UploadCandidate, kind: UploadKind, now: Date, opts: { defaultValue: number; currency: string; clickWindowDays: number; delayHours?: number; duplicateClick?: boolean }): UploadVerdict {
  if (c.suppressed) return { ok: false, status: 'rechazada_validacion', reason: 'Lead suprimido.' };
  if (c.isTest || isTestClick(c.gclid)) return { ok: false, status: 'filtrada_spam', reason: 'Lead de prueba de instalación.' };
  if (c.stage === 'no_valido') return { ok: false, status: 'filtrada_spam', reason: `Marcado como no válido${c.invalidReason ? ` (${INVALID_LABEL[c.invalidReason]})` : ''}.` };
  if (STAGE_RANK[c.stage] < STAGE_RANK[kind === 'venta' ? 'venta' : 'cualificado']) return { ok: false, status: 'rechazada_validacion', reason: `La etapa «${STAGE_LABEL[c.stage]}» no llega a «${kind}».` };
  if (opts.duplicateClick) return { ok: false, status: 'filtrada_spam', reason: 'Identificador de clic repetido en otro lead.' };
  if (c.consent !== 'granted') return { ok: false, status: 'sin_consentimiento', reason: c.consent === 'denied' ? 'El visitante rechazó el consentimiento publicitario.' : 'Sin señal de consentimiento: no se sube.' };
  const id = c.gclid ?? c.gbraid ?? c.wbraid;
  if (!id || !/^[A-Za-z0-9_\-.~]{10,300}$/.test(id)) return { ok: false, status: 'rechazada_validacion', reason: 'Sin identificador de clic de Google válido.' };
  const delayMs = (opts.delayHours ?? UPLOAD_DELAY_H) * 3_600_000;
  if (!c.stageAt || now.getTime() - c.stageAt.getTime() < delayMs) return { ok: false, status: 'esperando', reason: `Se sube ${opts.delayHours ?? UPLOAD_DELAY_H} h después de marcarlo (margen para corregir).` };
  if (c.submittedAt.getTime() > now.getTime() + 60_000) return { ok: false, status: 'rechazada_validacion', reason: 'Fecha del lead en el futuro.' };
  // La conversión se fecha cuando se cualificó o vendió (siempre después del clic). La ventana cuenta desde el CLIC (hora
  // que guarda el script; sin ella, la del lead) y es la de la acción, con 3 días de margen (auditoría Opus, punto 3).
  const clickAt = c.clickAt && c.clickAt.getTime() <= c.submittedAt.getTime() ? c.clickAt : c.submittedAt;
  const eventAt = c.stageAt.getTime() < c.submittedAt.getTime() ? c.submittedAt : c.stageAt;
  const limitDays = Math.min(opts.clickWindowDays, UPLOAD_MAX_AGE_DAYS) - 3;
  if ((eventAt.getTime() - clickAt.getTime()) / 86_400_000 > limitDays) return { ok: false, status: 'rechazada_validacion', reason: `Entre el clic y la cualificación hay más de ${limitDays} días (ventana de la acción ${opts.clickWindowDays} días, menos 3 de margen): fuera de plazo.` };
  const value = kind === 'venta' && c.value !== null && c.value > 0 ? c.value : opts.defaultValue;
  if (!Number.isFinite(value) || value < 0 || value > 10_000_000) return { ok: false, status: 'rechazada_validacion', reason: 'Valor fuera de rango.' };
  const currency = (kind === 'venta' && c.currency ? c.currency : opts.currency).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, status: 'rechazada_validacion', reason: 'Moneda no válida.' };
  return { ok: true, kind, eventAt, value: Math.round(value * 100) / 100, currency };
}

export type ActionForUpload = { resourceName: string; nativeId: string | null; name: string | null; type: string | null; status: string | null; primaryForGoal: boolean | null; ownerCustomerId: string | null };

/**
 * ¿Sirve esta acción para subir? Debe ser de subida de clics, activa, propiedad de la cuenta que opera (riesgo de cuenta
 * equivocada, 9.3: se identifica por su id, no por su nombre) y secundaria mientras nadie haya confirmado «pasar a
 * primaria». Un nombre repetido en otra cuenta es solo un aviso (`actionNameWarning`).
 */
export function actionUploadProblem(a: ActionForUpload | null, accountCustomerId: string, primaryConfirmed: boolean): string | null {
  if (!a) return 'La acción elegida ya no existe en la cuenta.';
  if (!a.nativeId) return 'La acción no tiene id.';
  if (a.status && a.status !== 'ENABLED') return 'La acción no está activa.';
  if (a.type && !/UPLOAD/.test(a.type)) return `La acción es de tipo ${a.type}: hace falta una de «importación / subida de clics».`;
  if (a.ownerCustomerId && a.ownerCustomerId !== accountCustomerId) return 'La acción es de otra cuenta (por ejemplo, de la MCC): la cuenta que opera debe ser la dueña.';
  if (a.primaryForGoal && !primaryConfirmed) return 'La acción es principal y nadie ha confirmado pasarla a principal: empieza como secundaria unas semanas.';
  return null;
}

/** Aviso (no bloquea): otra cuenta de la MCC tiene una acción con el mismo nombre. */
export function actionNameWarning(name: string | null, namesElsewhere: string[]): string | null {
  const n = normName(name ?? '');
  return n && namesElsewhere.map(normName).includes(n) ? `Otra cuenta tiene una acción llamada igual («${name}»). La subida va por id y no se confunde, pero conviene ponerle el nombre del cliente.` : null;
}

/**
 * Conciliación: enviadas frente a contadas por Google. Alerta si < 85 % (Google no las cuenta) o > 115 % (otro sistema,
 * p. ej. la acción nativa de GoHighLevel, escribe en la misma acción). Sin alerta con menos de 10 enviadas.
 */
export function reconcile(sent: number, counted: number | null): { ratio: number | null; alert: 'baja' | 'alta' | null; text: string } {
  if (counted === null) return { ratio: null, alert: null, text: 'Sin datos de Google todavía.' };
  const ratio = sent > 0 ? counted / sent : null;
  const alert = sent >= 10 && ratio !== null ? (ratio < 0.85 ? 'baja' : ratio > 1.15 ? 'alta' : null) : null;
  const tail = alert === 'baja' ? ': por debajo del 85 %.' : alert === 'alta' ? ': por encima del 115 % (¿otro sistema sube a la misma acción?).' : sent < 10 ? ' (pocas para concluir).' : '.';
  return { ratio, alert, text: sent === 0 ? 'Nada enviado en la ventana.' : `${fmt(counted)} contadas de ${sent} enviadas (${Math.round((ratio ?? 0) * 100)} %)${tail}` };
}

// --- Saneamiento de la medición (L.7) --------------------------------------------------------------------------------

export const MEAS_KINDS = ['doble_conteo', 'conversiones_como_clics', 'demasiadas_primarias', 'senal_debil', 'consentimiento', 'prueba_punta_a_punta'] as const;
export type MeasKind = (typeof MEAS_KINDS)[number];
export const MEAS_LABEL: Record<MeasKind, string> = {
  doble_conteo: 'Doble conteo (MED-04)',
  conversiones_como_clics: 'Conversiones casi iguales a los clics (MED-04)',
  demasiadas_primarias: 'Demasiadas acciones principales (MED-01)',
  senal_debil: 'WhatsApp o clic de teléfono como única señal (MED-09)',
  consentimiento: 'Modo de consentimiento y banner (MED-07)',
  prueba_punta_a_punta: 'Prueba de punta a punta (MED-11)'
};
export type MeasAction = { resourceName: string; name: string | null; category: string | null; type: string | null; primary: boolean; daily: number[] };
export type MeasCampaign = { nativeId: string; name: string | null; channelType: string | null; clicks: number; conversions: number; brand: boolean; callOnly?: boolean };
/**
 * Dos recetas (auditoría Opus, punto 15): «degradar» (doble conteo: una acción pasa a secundaria y la otra sigue de
 * principal; series en paralelo con la degradada) y «sustituir» (MED-09: la nueva acción entra como SECUNDARIA, se comparan
 * recuentos 2-4 semanas y solo después se cambia cuál es principal). «tarea» = no cambia la cuenta.
 */
export type MeasRecipe = 'degradar' | 'sustituir' | 'tarea';
export type MeasIssue = { kind: MeasKind; title: string; detail: string; oneAction: string; risk: 'R0' | 'R3'; changesReport: boolean; recipe: MeasRecipe; data?: Record<string, unknown> };

export function pearson(a: number[], b: number[]): number | null {
  const n = Math.min(a.length, b.length);
  if (n < 7) return null;
  const ma = a.slice(0, n).reduce((s, x) => s + x, 0) / n;
  const mb = b.slice(0, n).reduce((s, x) => s + x, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : null;
}

const isWeakSignal = (a: MeasAction) => a.category === 'PHONE_CALL_LEAD' ? /clic|click|tel[eé]fono|llamar/i.test(a.name ?? '') && a.type !== 'AD_CALL' : /whats ?app|wa\.me|clic.*(tel|whats)|click.*(phone|whats)/i.test(a.name ?? '') || a.category === 'CONTACT';

/** Lo que hay que sanear en una cuenta (28 días de series diarias por acción primaria). Se ordena por gravedad. */
export function measurementIssues(actions: MeasAction[], campaigns: MeasCampaign[], tienda = false): MeasIssue[] {
  const out: MeasIssue[] = [];
  const primary = actions.filter((a) => a.primary);
  // MED-04 (a): dos primarias que suben y bajan juntas con cociente ≈ 1.
  for (let i = 0; i < primary.length; i++) {
    for (let j = i + 1; j < primary.length; j++) {
      const a = primary[i];
      const b = primary[j];
      const sa = a.daily.reduce((s, x) => s + x, 0);
      const sb = b.daily.reduce((s, x) => s + x, 0);
      if (sa < 10 || sb < 10) continue;
      const r = pearson(a.daily, b.daily);
      const ratio = sa / sb;
      if (r !== null && r > 0.9 && ratio >= 0.8 && ratio <= 1.25) {
        out.push({
          kind: 'doble_conteo',
          title: `«${a.name ?? a.resourceName}» y «${b.name ?? b.resourceName}» parecen contar ${tienda ? 'la misma venta' : 'el mismo lead'}`,
          detail: `Correlación diaria ${r.toFixed(2)} y cociente ${ratio.toFixed(2)} en 28 días (${Math.round(sa)} y ${Math.round(sb)} conversiones).`,
          oneAction: tienda ? 'Comprobar con un pedido real cuál trae el importe y el identificador de transacción: esa sigue de principal y la otra pasa a secundaria.' : `Pasar una de las dos a secundaria (normalmente la menos fiable: la de la página de gracias o la importada de GA4), con la otra como única principal.`,
          risk: 'R3',
          changesReport: true,
          recipe: 'degradar',
          data: { a: a.resourceName, b: b.resourceName, r, ratio }
        });
      }
    }
  }
  // MED-04 (b): conversiones ≈ clics en búsqueda que no es de marca ni de llamada.
  for (const c of campaigns) {
    if (c.brand || c.callOnly || (c.channelType ?? '').toUpperCase() !== 'SEARCH' || c.clicks < 30) continue;
    if (c.conversions >= 0.9 * c.clicks) {
      out.push({ kind: 'conversiones_como_clics', title: `«${c.name ?? c.nativeId}»: casi una conversión por clic`, detail: `${Math.round(c.conversions)} conversiones con ${c.clicks} clics en 28 días: probablemente cuenta visitas o cargas de página.`, oneAction: 'Revisar qué dispara la acción principal (etiqueta en todas las páginas, evento de carga) y corregirla.', risk: 'R3', changesReport: true, recipe: 'degradar', data: { campaign: c.nativeId } });
    }
  }
  if (primary.length > 4) {
    out.push({ kind: 'demasiadas_primarias', title: `${primary.length} acciones principales`, detail: `Principales: ${primary.map((p) => p.name ?? p.resourceName).slice(0, 8).join(', ')}.`, oneAction: tienda ? 'Dejar como principal la compra (una sola acción que cuente cada pedido); las demás, secundarias, de una en una.' : 'Dejar como principales solo las que son un lead distinto (formulario, llamada, WhatsApp con señal propia); las demás, secundarias, de una en una.', risk: 'R3', changesReport: true, recipe: 'degradar' });
  }
  // MED-09: la única señal es un clic (WhatsApp o teléfono): construir una mejor; nunca degradar sin sustituto.
  if (primary.length && primary.every(isWeakSignal)) {
    out.push({ kind: 'senal_debil', title: 'La puja aprende solo de clics (WhatsApp o teléfono)', detail: `Principales: ${primary.map((p) => p.name ?? p.resourceName).join(', ')}. Mientras no haya una señal mejor, el clic se mantiene como principal.`, oneAction: 'Construir la señal mejor (conversación o lead cualificado del CRM como nueva acción, 2-4 semanas en secundaria para comparar recuentos) y solo después cambiar la principal.', risk: 'R3', changesReport: false, recipe: 'sustituir' });
  }
  return out;
}

/** Tareas fijas de cada cuenta en su tanda (MED-07 y MED-11): no cambian la cuenta, las hace una persona. */
export function standingTasks(): MeasIssue[] {
  return [
    { kind: 'consentimiento', title: 'Comprobar el modo de consentimiento y el banner', detail: 'Mirar si la web usa el modo básico o avanzado, si se dispara algo antes de aceptar y si «Rechazar» está al mismo nivel que «Aceptar». Pasar de básico a avanzado es una decisión legal del cliente, no un arreglo.', oneAction: 'Informar al cliente del coste en datos de cada opción; la decisión es suya.', risk: 'R0', changesReport: false, recipe: 'tarea' },
    { kind: 'prueba_punta_a_punta', title: 'Prueba de punta a punta', detail: 'Pasos: 1) abrir la landing desde un anuncio (o con ?gclid=KJTEST…); 2) enviar el formulario de prueba con el permiso del cliente; 3) comprobar que la página de gracias dispara la conversión una sola vez (Asistente de etiquetas); 4) hacer una llamada de prueba desde el anuncio; 5) comprobar que el lead llega al CRM con el identificador; 6) borrar el contacto de prueba.', oneAction: 'Hacer la prueba y apuntar el resultado.', risk: 'R0', changesReport: false, recipe: 'tarea' }
  ];
}

export type PlanAccount = { accountId: string; level: string | null; cost30: number; issues: MeasIssue[] };
export type PlanRow = { accountId: string; week: string; position: number; issue: MeasIssue };
const LEVEL_ORDER: Record<string, number> = { A: 0, B: 1, C: 2 };

/** Lunes (AAAA-MM-DD, UTC) de la semana de una fecha. */
export function mondayOf(d: Date): string {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = (x.getUTCDay() + 6) % 7;
  x.setUTCDate(x.getUTCDate() - dow);
  return x.toISOString().slice(0, 10);
}
const addWeeks = (ymd: string, n: number) => {
  const x = new Date(`${ymd}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + 7 * n);
  return x.toISOString().slice(0, 10);
};

/**
 * Plan por tandas (decisión 13): cuentas con algo que arreglar, por nivel (A, B, C, sin nivel) y gasto; como mucho
 * `perWeek` cuentas por semana; UNA acción cada vez por cuenta (la primera de su lista; las demás esperan a que esa se
 * cierre). Las cuentas que ya tienen una acción abierta en el plan no se vuelven a programar; sus semanas cuentan.
 */
export function buildPlan(accounts: PlanAccount[], busy: { accountId: string; week: string }[], perWeek: number, start: Date): PlanRow[] {
  const cap = Math.max(1, Math.min(3, Math.round(perWeek)));
  const busyAcc = new Set(busy.map((b) => b.accountId));
  const used = new Map<string, number>();
  for (const b of busy) used.set(b.week, (used.get(b.week) ?? 0) + 1);
  const queue = accounts
    .filter((a) => a.issues.some((i) => i.risk === 'R3') && !busyAcc.has(a.accountId))
    .sort((a, b) => (LEVEL_ORDER[a.level ?? ''] ?? 3) - (LEVEL_ORDER[b.level ?? ''] ?? 3) || b.cost30 - a.cost30);
  const out: PlanRow[] = [];
  let week = mondayOf(start);
  for (const a of queue) {
    while ((used.get(week) ?? 0) >= cap) week = addWeeks(week, 1);
    used.set(week, (used.get(week) ?? 0) + 1);
    const first = a.issues.find((i) => i.risk === 'R3') as MeasIssue;
    out.push({ accountId: a.accountId, week, position: used.get(week) as number, issue: first });
  }
  return out;
}

/** Borrador del aviso al cliente ANTES del cambio (lo envía una persona). */
export function clientNoticeDraft(clientName: string, issue: MeasIssue, changeDate: string): { subject: string; body: string } {
  const what: Record<MeasKind, string> = {
    doble_conteo: 'algunos contactos se estaban contando dos veces',
    conversiones_como_clics: 'se estaban contando como contactos visitas a la web que no lo eran',
    demasiadas_primarias: 'se estaban contando como contacto acciones que no lo son',
    senal_debil: 'vamos a medir también qué conversaciones acaban siendo un contacto real',
    consentimiento: 'revisamos cómo se mide con el aviso de cookies',
    prueba_punta_a_punta: 'comprobamos que cada contacto se mide una sola vez'
  };
  const fecha = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long' }).format(new Date(`${changeDate}T12:00:00Z`));
  return {
    subject: `${clientName}: cambio en cómo medimos los contactos de Google Ads a partir del ${fecha}`,
    body: [
      'Hola:',
      '',
      `A partir del ${fecha} vamos a corregir la medición de vuestras campañas de Google Ads: ${what[issue.kind]}.`,
      issue.changesReport
        ? 'Es posible que en los informes veáis menos conversiones que antes. No significa que lleguen menos contactos: significa que dejamos de contar lo que no lo era. Durante unas semanas mediremos de las dos formas a la vez para que podáis comparar.'
        : 'No debería cambiar lo que veis en los informes; os avisamos para que lo sepáis.',
      '',
      'Si tenéis cualquier duda, respondednos a este correo.',
      '',
      'Gracias.'
    ].join('\n')
  };
}

/** Comparación de las dos series en paralelo: conversiones por semana de la acción antigua y de la nueva. */
export function parallelSeries(oldDaily: { day: string; n: number }[], newDaily: { day: string; n: number }[]): { week: string; old: number; neu: number }[] {
  const m = new Map<string, { old: number; neu: number }>();
  for (const r of oldDaily) {
    const w = mondayOf(new Date(`${r.day}T12:00:00Z`));
    const v = m.get(w) ?? { old: 0, neu: 0 };
    v.old += r.n;
    m.set(w, v);
  }
  for (const r of newDaily) {
    const w = mondayOf(new Date(`${r.day}T12:00:00Z`));
    const v = m.get(w) ?? { old: 0, neu: 0 };
    v.neu += r.n;
    m.set(w, v);
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([week, v]) => ({ week, old: Math.round(v.old * 10) / 10, neu: Math.round(v.neu * 10) / 10 }));
}

// --- Conservación (L.4) ----------------------------------------------------------------------------------------------

export const RETENTION = { min: 3, max: 25, default: 13 };
export function expiresAt(submittedAt: Date, months: number): Date {
  const m = Math.max(RETENTION.min, Math.min(RETENTION.max, Math.round(months)));
  const d = new Date(submittedAt.getTime());
  d.setUTCMonth(d.getUTCMonth() + m);
  return d;
}
