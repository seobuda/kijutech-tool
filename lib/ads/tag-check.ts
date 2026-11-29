// Módulo Google Ads · huella de etiquetas de una página de destino (mejora N3 de la revisión del plan, tanda 3). Puro y sin
// importaciones (lo usan landing.ts al guardar y las reglas del hallazgo 12 al leer; pruebas en tests/ads-calibracion.test.ts).
//
// La causa más frecuente de una medición rota en una cuenta local es que la web se rehace y desaparece el contenedor de
// etiquetas. La comprobación diaria del formulario ya descarga el HTML de la página: aquí se apuntan los identificadores de
// Google que aparecen en él (contenedor «GTM-…», etiqueta de Google Ads «AW-…» y Analytics «G-…») y desde cuándo. Si uno
// que llevaba al menos 7 días en la página deja de verse en dos comprobaciones seguidas y no queda otro del mismo tipo,
// es una señal de medición rota. Límite: solo se ve el HTML que sirve la página; una etiqueta rota DENTRO del gestor de
// etiquetas, o cargada después por otro script, no se ve.

/** Una etiqueta vista en la página: primera y última vez (ISO), comprobaciones seguidas sin verla y cuándo dejó de verse. */
export type TagSeen = { first: string; last: string; misses: number; goneAt: string | null; /** Última comprobación sin verla. */ missAt?: string | null };
export type TagHistory = Record<string, TagSeen>;

/** Días que una etiqueta tiene que llevar en la página para que su desaparición cuente. */
export const TAG_STABLE_DAYS = 7;
/** Comprobaciones seguidas sin la etiqueta para darla por desaparecida (una sola puede ser una variante de la página). */
export const TAG_MIN_MISSES = 2;
/** Horas mínimas entre la primera y la última comprobación sin verla (una página de desafío o de cookies pasa en minutos). */
export const TAG_MIN_GONE_HOURS = 12;
/** Días que se guarda una etiqueta desaparecida (después se olvida y su hallazgo se resuelve). */
export const TAG_FORGET_DAYS = 45;
const MAX_TAGS = 20;

const TAG_RE = /\b(GTM-[A-Z0-9]{4,10}|AW-\d{6,12}|G-[A-Z0-9]{6,12})\b/g;

/** Identificadores de Google en el HTML (sin comentarios). Sin HTML → null (no se sabe: no cuenta como «desaparecida»). */
export function extractTagIds(html: string | null | undefined): string[] | null {
  if (!html || !/<(html|body|head)\b/i.test(html)) return null;
  const src = html.replace(/<!--[\s\S]*?-->/g, '');
  // «G-…» suelto puede ser cualquier texto: solo cuenta si la página carga algo de Google (gtag, el gestor o Analytics).
  const google = /googletagmanager\.com|gtag\(|google-analytics\.com/i.test(src);
  const out = new Set<string>();
  for (const m of src.matchAll(TAG_RE)) {
    const id = m[1];
    if (id.startsWith('G-') && !google) continue;
    out.add(id);
  }
  return [...out].sort();
}

const dayOf = (iso: string) => iso.slice(0, 10);
const daysApart = (from: string, to: string) => Math.round((Date.parse(`${dayOf(to)}T00:00:00Z`) - Date.parse(`${dayOf(from)}T00:00:00Z`)) / 86_400_000);

/** Lee el historial guardado en `formSummary.tags` (tolerante: lo que no tenga la forma esperada se ignora). */
export function readTagHistory(summary: Record<string, unknown> | null | undefined): TagHistory {
  const raw = (summary ?? {}).tags;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: TagHistory = {};
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const e = v as Partial<TagSeen> | null;
    if (!e || typeof e.first !== 'string' || typeof e.last !== 'string') continue;
    out[id] = { first: e.first, last: e.last, misses: typeof e.misses === 'number' ? e.misses : 0, goneAt: typeof e.goneAt === 'string' ? e.goneAt : null, missAt: typeof e.missAt === 'string' ? e.missAt : null };
  }
  return out;
}

/**
 * Historial nuevo tras una comprobación. `found` null (no se pudo leer la página) deja el historial como estaba. Lo visto
 * se renueva; lo que ya no está suma una comprobación sin verlo y apunta cuándo dejó de verse. Lo desaparecido hace más de
 * `TAG_FORGET_DAYS` se olvida.
 */
export function updateTagHistory(prev: TagHistory, found: string[] | null, now: Date): TagHistory {
  if (found === null) return prev;
  const at = now.toISOString();
  const next: TagHistory = {};
  const seen = new Set(found);
  for (const id of found) {
    const p = prev[id];
    next[id] = { first: p?.first ?? at, last: at, misses: 0, goneAt: null, missAt: null };
  }
  for (const [id, p] of Object.entries(prev)) {
    if (seen.has(id)) continue;
    const goneAt = p.goneAt ?? at;
    if (daysApart(goneAt, at) > TAG_FORGET_DAYS) continue;
    next[id] = { ...p, misses: p.misses + 1, goneAt, missAt: at };
  }
  // Tope de tamaño: primero las que siguen en la página, luego las desaparecidas más recientes.
  const ids = Object.keys(next).sort((x, y) => Number(next[x].goneAt !== null) - Number(next[y].goneAt !== null) || (next[y].goneAt ?? '').localeCompare(next[x].goneAt ?? ''));
  return Object.fromEntries(ids.slice(0, MAX_TAGS).map((id) => [id, next[id]]));
}

const prefixOf = (id: string) => id.slice(0, id.indexOf('-') + 1);

export type TagLoss = { url: string; id: string; goneDay: string; firstDay: string; cost7d: number };

/**
 * Etiquetas desaparecidas de páginas con gasto «a fecha de» `asOf` (YYYY-MM-DD; la repetición de 90 días la usa con días
 * pasados): llevaban al menos `TAG_STABLE_DAYS` en la página, dejaron de verse ese día o antes, en dos comprobaciones
 * seguidas, y no queda en la página otra del mismo tipo (un cambio de contenedor GTM-A → GTM-B no es una pérdida).
 */
export function tagLosses(landing: { urlNormalized: string; cost7d: number; formSummary?: Record<string, unknown> }[], asOf: string): TagLoss[] {
  const out: TagLoss[] = [];
  for (const l of landing) {
    if (!(l.cost7d > 0)) continue;
    const h = readTagHistory(l.formSummary);
    const entries = Object.entries(h).filter(([, e]) => dayOf(e.first) <= asOf);
    const present = new Set(entries.filter(([, e]) => !e.goneAt || dayOf(e.goneAt) > asOf).map(([id]) => prefixOf(id)));
    for (const [id, e] of entries) {
      if (!e.goneAt || dayOf(e.goneAt) > asOf || e.misses < TAG_MIN_MISSES) continue;
      if (daysApart(e.first, e.goneAt) < TAG_STABLE_DAYS) continue;
      if (!e.missAt || Date.parse(e.missAt) - Date.parse(e.goneAt) < TAG_MIN_GONE_HOURS * 3_600_000) continue;
      if (present.has(prefixOf(id))) continue;
      // E5 (revisión de la tanda 3): pasar AW- o G- del HTML al gestor de etiquetas (lo habitual al ordenar una web) hace
      // desaparecer el identificador mientras hay un contenedor GTM- en la página: entonces no se afirma la pérdida.
      if (!id.startsWith('GTM-') && present.has('GTM-')) continue;
      out.push({ url: l.urlNormalized, id, goneDay: dayOf(e.goneAt), firstDay: dayOf(e.first), cost7d: l.cost7d });
    }
  }
  return out.sort((x, y) => y.cost7d - x.cost7d || x.url.localeCompare(y.url) || x.id.localeCompare(y.id));
}

/** Nombre legible del tipo de etiqueta. */
export function tagKindLabel(id: string): string {
  return id.startsWith('GTM-') ? 'el contenedor de etiquetas' : id.startsWith('AW-') ? 'la etiqueta de Google Ads' : 'la etiqueta de Analytics';
}
