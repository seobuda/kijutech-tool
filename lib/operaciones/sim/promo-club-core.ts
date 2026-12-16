// F3 · Promoción de un solo club (16 dic 2026). Cálculo PURO, sin base de datos ni red: comprueba una landing FICTICIA
// contra la oferta esperada (club, oferta, fechas, zona horaria y vigencia) y ensaya su formulario con un envío simulado
// válido (prueba positiva) y tres envíos que deben rechazarse (control negativo). Nunca hace una petición: el formulario
// es una descripción (campos, obligatorios, destino «simulado») y el envío lo resuelve `simulateSubmit` en memoria.
// La persistencia de la revisión para Ads está en promo-club.ts (cuenta de pruebas, ops_settings).
import { z } from 'zod';

export const PROMO_ID_RE = /^[a-z0-9][a-z0-9-]{2,59}$/;
export const LEAD_FIELDS = ['nombre', 'email', 'telefono', 'consentimiento'] as const;
export type LeadField = (typeof LEAD_FIELDS)[number];
export const FORM_TARGET_SIM = 'simulado';

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha con formato AAAA-MM-DD');
const text = (max: number) => z.string().trim().min(1, 'Obligatorio').max(max);

const EXPECTED = z
  .object({
    promoId: z.string().trim().regex(PROMO_ID_RE, 'Identificador de 3 a 60 caracteres: minúsculas, números y guiones'),
    club: text(80),
    offer: text(160),
    validFrom: DATE,
    validTo: DATE,
    timezone: text(64)
  })
  .strict();

const LANDING = z
  .object({
    url: text(300),
    club: text(80),
    offer: text(160),
    validFrom: DATE,
    validTo: DATE,
    timezone: text(64),
    form: z
      .object({
        fields: z.array(z.enum(LEAD_FIELDS)).max(LEAD_FIELDS.length),
        required: z.array(z.enum(LEAD_FIELDS)).max(LEAD_FIELDS.length),
        target: z.string().trim().max(40)
      })
      .strict()
  })
  .strict();

export const PROMO_INPUT = z.object({ expected: EXPECTED, landing: LANDING }).strict();
export type PromoInput = z.infer<typeof PROMO_INPUT>;
export type ExpectedOffer = PromoInput['expected'];
export type FakeLanding = PromoInput['landing'];

export type PromoCheckCode = 'entrada' | 'url' | 'club' | 'oferta' | 'fechas' | 'zona' | 'vigencia' | 'form_positivo' | 'form_negativo';
export type PromoCheck = { code: PromoCheckCode; label: string; ok: boolean; detail: string; fix?: string };
export type PromoVerdict = { ok: boolean; checks: PromoCheck[]; localDate: string | null; fingerprint: string | null };

export type ParsedInput = { ok: true; input: PromoInput } | { ok: false; error: string };

/** Valida la forma de la entrada (lo que llega del navegador no es de fiar). */
export function parsePromoInput(raw: unknown): ParsedInput {
  const r = PROMO_INPUT.safeParse(raw);
  if (r.success) return { ok: true, input: r.data };
  const first = r.error.issues[0];
  const where = first?.path.join('.') || 'entrada';
  return { ok: false, error: `${where}: ${first?.message ?? 'no válida'}` };
}

// --- Utilidades puras ----------------------------------------------------------------------------------------------

export function normalize(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0);
    return true;
  } catch {
    return false;
  }
}

export function isRealDate(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const [y, m, day] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, day));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === day;
}

/** Fecha local AAAA-MM-DD de un instante en la zona `tz`. */
export function localDateIn(tz: string, now: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function shiftDay(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Dominios reservados para ejemplos (RFC 2606 y RFC 6761): nunca resuelven a una web real de un cliente.
const RESERVED_TLDS = ['.invalid', '.example', '.test'];
const RESERVED_DOMAINS = ['example.com', 'example.org', 'example.net'];

/** ¿Es una dirección https ficticia (dominio reservado, sin credenciales ni puerto)? */
export function isFictitiousUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  const host = u.hostname.toLowerCase();
  return RESERVED_TLDS.some((t) => host.endsWith(t)) || RESERVED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

/** Huella estable (FNV-1a de 32 bits) de la versión comprobada. No es seguridad: identifica qué se verificó. */
export function fingerprintOf(input: PromoInput): string {
  const stable = JSON.stringify({
    e: input.expected,
    l: { ...input.landing, form: { ...input.landing.form, fields: [...input.landing.form.fields].sort(), required: [...input.landing.form.required].sort() } }
  });
  let h = 0x811c9dc5;
  for (let i = 0; i < stable.length; i++) {
    h ^= stable.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// --- Formulario simulado -------------------------------------------------------------------------------------------

export type LeadValues = Partial<Record<LeadField, string | boolean>>;
export type SubmitResult = { accepted: boolean; reason?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9 ]{9,17}$/;

/**
 * Lo que haría el formulario ficticio con un envío. Sin red: el destino tiene que ser «simulado» o no se envía nada.
 * Rechaza si falta un obligatorio (o el consentimiento no está marcado) o si el correo o el teléfono no son válidos.
 */
export function simulateSubmit(form: FakeLanding['form'], values: LeadValues): SubmitResult {
  if (form.target !== FORM_TARGET_SIM) return { accepted: false, reason: 'destino no simulado: no se envía nada' };
  for (const f of form.required) {
    if (!form.fields.includes(f)) return { accepted: false, reason: `«${f}» es obligatorio pero no está en el formulario` };
    const v = values[f];
    if (v === undefined || v === false || (typeof v === 'string' && !v.trim())) return { accepted: false, reason: `falta «${f}»` };
  }
  const email = values.email;
  if (form.fields.includes('email') && typeof email === 'string' && email.trim() && !EMAIL_RE.test(email.trim())) return { accepted: false, reason: 'correo no válido' };
  const phone = values.telefono;
  if (form.fields.includes('telefono') && typeof phone === 'string' && phone.trim() && !PHONE_RE.test(phone.trim())) return { accepted: false, reason: 'teléfono no válido' };
  return { accepted: true };
}

// Datos ficticios del ensayo: nunca una persona real.
export const POSITIVE_LEAD: LeadValues = { nombre: 'Persona Ficticia', email: 'persona@ejemplo.invalid', telefono: '+34 600 000 000', consentimiento: true };
export const NEGATIVE_LEADS: { label: string; values: LeadValues }[] = [
  { label: 'sin consentimiento', values: { ...POSITIVE_LEAD, consentimiento: false } },
  { label: 'correo no válido', values: { ...POSITIVE_LEAD, email: 'no-es-un-correo' } },
  { label: 'envío vacío', values: {} }
];

// --- Verificación --------------------------------------------------------------------------------------------------

/** Comprueba la landing ficticia contra la oferta esperada. `ok` solo si pasan todos los puntos. */
export function verifyPromo(raw: unknown, now: Date): PromoVerdict {
  const parsed = parsePromoInput(raw);
  if (!parsed.ok) {
    return {
      ok: false,
      localDate: null,
      fingerprint: null,
      checks: [{ code: 'entrada', label: 'Datos del ensayo', ok: false, detail: parsed.error, fix: 'Completa ese campo y vuelve a comprobar.' }]
    };
  }
  const { expected: e, landing: l } = parsed.input;
  const checks: PromoCheck[] = [];
  const add = (c: PromoCheck) => checks.push(c);

  add(
    isFictitiousUrl(l.url)
      ? { code: 'url', label: 'Landing ficticia', ok: true, detail: l.url }
      : { code: 'url', label: 'Landing ficticia', ok: false, detail: `«${l.url}» no es una dirección https ficticia.`, fix: 'Usa un dominio reservado, p. ej. https://club-norte.example/promo (sin puerto ni credenciales).' }
  );

  add(
    normalize(l.club) === normalize(e.club)
      ? { code: 'club', label: 'Club', ok: true, detail: e.club }
      : { code: 'club', label: 'Club', ok: false, detail: `La landing dice «${l.club}»; se esperaba «${e.club}».`, fix: `Pon en la landing el club «${e.club}» (una promoción, un solo club).` }
  );

  // Igualdad COMPLETA tras normalizar (tildes, mayúsculas, espacios). Contener no basta: «15% de descuento» contiene
  // «5% de descuento» y prometería otra oferta.
  add(
    normalize(l.offer) === normalize(e.offer)
      ? { code: 'oferta', label: 'Oferta', ok: true, detail: e.offer }
      : { code: 'oferta', label: 'Oferta', ok: false, detail: `La landing dice «${l.offer}»; se esperaba exactamente «${e.offer}».`, fix: `Pon en la landing la oferta «${e.offer}», sin añadir ni quitar nada.` }
  );

  const datesReal = [e.validFrom, e.validTo, l.validFrom, l.validTo].every(isRealDate);
  const datesMatch = l.validFrom === e.validFrom && l.validTo === e.validTo;
  const ordered = e.validFrom <= e.validTo;
  add(
    !datesReal
      ? { code: 'fechas', label: 'Fechas', ok: false, detail: 'Hay una fecha que no existe en el calendario.', fix: 'Revisa día y mes de las cuatro fechas.' }
      : !ordered
        ? { code: 'fechas', label: 'Fechas', ok: false, detail: `El inicio esperado (${e.validFrom}) es posterior al fin (${e.validTo}).`, fix: 'Corrige las fechas de la oferta esperada.' }
        : datesMatch
          ? { code: 'fechas', label: 'Fechas', ok: true, detail: `${e.validFrom} → ${e.validTo}` }
          : { code: 'fechas', label: 'Fechas', ok: false, detail: `La landing dice ${l.validFrom} → ${l.validTo}; se esperaba ${e.validFrom} → ${e.validTo}.`, fix: `Pon en la landing ${e.validFrom} → ${e.validTo}.` }
  );

  const tzOk = isValidTimeZone(e.timezone);
  add(
    !tzOk
      ? { code: 'zona', label: 'Zona horaria', ok: false, detail: `«${e.timezone}» no es una zona horaria válida.`, fix: 'Usa el nombre IANA, p. ej. Europe/Madrid o America/Santo_Domingo.' }
      : l.timezone !== e.timezone
        ? { code: 'zona', label: 'Zona horaria', ok: false, detail: `La landing usa ${l.timezone}; el club está en ${e.timezone}.`, fix: `Pon en la landing la zona ${e.timezone}.` }
        : { code: 'zona', label: 'Zona horaria', ok: true, detail: e.timezone }
  );

  // Vigencia con la fecha LOCAL del club: a medianoche de Santo Domingo, en Madrid ya es otro día.
  const today = tzOk ? localDateIn(e.timezone, now) : null;
  if (!today || !datesReal || !ordered) {
    add({ code: 'vigencia', label: 'Vigencia', ok: false, detail: 'No se puede calcular sin fechas y zona válidas.', fix: 'Corrige primero las fechas y la zona.' });
  } else if (today > e.validTo) {
    add({ code: 'vigencia', label: 'Vigencia', ok: false, detail: `Caducó el ${e.validTo} (hoy es ${today} en ${e.timezone}).`, fix: 'Amplía las fechas de la oferta o prepara otra promoción.' });
  } else if (today < e.validFrom) {
    add({ code: 'vigencia', label: 'Vigencia', ok: true, detail: `Aún no empieza: arranca el ${e.validFrom} (hoy es ${today} en ${e.timezone}).` });
  } else {
    add({ code: 'vigencia', label: 'Vigencia', ok: true, detail: `Vigente hoy, ${today} en ${e.timezone}, hasta el ${e.validTo}.` });
  }

  const missing = LEAD_FIELDS.filter((f) => !l.form.fields.includes(f));
  const positive = simulateSubmit(l.form, POSITIVE_LEAD);
  add(
    l.form.target !== FORM_TARGET_SIM
      ? { code: 'form_positivo', label: 'Formulario: envío válido', ok: false, detail: 'El destino del formulario no es el simulado: el ensayo no envía nada a ninguna dirección.', fix: 'Pon el destino «simulado».' }
      : missing.length
        ? { code: 'form_positivo', label: 'Formulario: envío válido', ok: false, detail: `Faltan campos: ${missing.join(', ')}.`, fix: `Añade al formulario: ${missing.join(', ')}.` }
        : positive.accepted
          ? { code: 'form_positivo', label: 'Formulario: envío válido', ok: true, detail: 'Un contacto ficticio completo se acepta.' }
          : { code: 'form_positivo', label: 'Formulario: envío válido', ok: false, detail: `Rechaza un contacto completo (${positive.reason}).`, fix: 'Revisa los campos obligatorios: deben existir en el formulario.' }
  );

  const wronglyAccepted = l.form.target === FORM_TARGET_SIM ? NEGATIVE_LEADS.filter((n) => simulateSubmit(l.form, n.values).accepted).map((n) => n.label) : [];
  add(
    l.form.target !== FORM_TARGET_SIM
      ? { code: 'form_negativo', label: 'Formulario: control negativo', ok: false, detail: 'Sin destino simulado no se ensaya.', fix: 'Pon el destino «simulado».' }
      : wronglyAccepted.length
        ? {
            code: 'form_negativo',
            label: 'Formulario: control negativo',
            ok: false,
            detail: `Acepta envíos que debería rechazar: ${wronglyAccepted.join(', ')}.`,
            fix: 'Marca como obligatorios nombre, correo, teléfono y consentimiento.'
          }
        : { code: 'form_negativo', label: 'Formulario: control negativo', ok: true, detail: 'Rechaza sin consentimiento, con correo no válido y vacío.' }
  );

  return { ok: checks.every((c) => c.ok), checks, localDate: today, fingerprint: fingerprintOf(parsed.input) };
}

/** Ejemplo ficticio válido para la fecha de hoy en Madrid (vigente 30 días). */
export function samplePromoInput(now: Date): PromoInput {
  const tz = 'Europe/Madrid';
  const from = localDateIn(tz, now);
  const to = shiftDay(from, 30);
  return {
    expected: { promoId: 'club-norte-ficticio', club: 'Club Ficticio Norte', offer: 'Primera clase gratis', validFrom: from, validTo: to, timezone: tz },
    landing: {
      url: 'https://club-norte.example/promo',
      club: 'Club Ficticio Norte',
      offer: 'Primera clase gratis',
      validFrom: from,
      validTo: to,
      timezone: tz,
      form: { fields: [...LEAD_FIELDS], required: [...LEAD_FIELDS], target: FORM_TARGET_SIM }
    }
  };
}

/** Ejemplo con errores para ver el bloqueo: otro club, caducada, zona distinta y consentimiento no obligatorio. */
export function brokenPromoInput(now: Date): PromoInput {
  const ok = samplePromoInput(now);
  const past = shiftDay(ok.expected.validFrom, -40);
  return {
    expected: { ...ok.expected, validFrom: past, validTo: shiftDay(past, 10) },
    landing: {
      ...ok.landing,
      club: 'Club Ficticio Sur',
      validFrom: past,
      validTo: shiftDay(past, 10),
      timezone: 'America/Santo_Domingo',
      form: { fields: [...LEAD_FIELDS], required: ['nombre', 'email', 'telefono'], target: FORM_TARGET_SIM }
    }
  };
}
